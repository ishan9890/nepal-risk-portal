import time
import uuid
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from pydantic import BaseModel, Field, StringConstraints
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.routers.reports import NO_NUL
from app.services.auth import check_password, create_token, require_admin
from app.services.hazards import HazardType
from app.services.llm import LLMError
from app.services.triage import suggest
from app.services.usage import allow_client, client_address, limit_ai_usage
from app.session import get_session

LOGIN_ATTEMPTS_PER_HOUR = 10


def no_store(response: Response) -> None:
    response.headers["Cache-Control"] = "no-store"


router = APIRouter(prefix="/admin", tags=["admin"], dependencies=[Depends(no_store)])
# Every route below except the sign-in goes on this router, so none can miss the check.
protected = APIRouter(dependencies=[Depends(require_admin)])

Status = Literal["pending", "verified", "resolved", "rejected"]


# --- 1. Sign in ----------------------------------------------------------------
class Login(BaseModel):
    password: str = Field(min_length=1, max_length=200)


@router.post("/login")
async def login(body: Login, request: Request):
    if not settings.admin_password_hash:
        raise HTTPException(503, "The admin sign-in is not set up yet")
    if not allow_client(f"login:{client_address(request)}", LOGIN_ATTEMPTS_PER_HOUR, time.monotonic()):
        raise HTTPException(429, "Too many attempts. Please try again in an hour.")
    if not await check_password(body.password):
        raise HTTPException(401, "Wrong password")
    token, expires_at = create_token()
    return {"token": token, "expires_at": expires_at}


# --- 2. Review reports -----------------------------------------------------------
REPORT_COLUMNS = """
    r.id, r.hazard_type, r.description, r.public_summary, r.status, r.created_at, r.reviewed_at,
    r.unit_code, a.name_en AS area, ST_Y(r.location) AS lat, ST_X(r.location) AS lon,
    r.ai_hazard_category, r.ai_severity, r.ai_confidence, r.ai_reasoning,
    (SELECT count(*) FROM citizen_reports s
      WHERE s.cluster_id = r.cluster_id AND s.id <> r.id AND s.status <> 'rejected') AS similar_reports
"""
LIST_SQL = text(f"""
    SELECT {REPORT_COLUMNS}
    FROM citizen_reports r LEFT JOIN admin_units a ON a.unit_code = r.unit_code
    WHERE r.status = :status
    ORDER BY r.created_at DESC, r.id
    LIMIT :limit OFFSET :offset
""")
ONE_SQL = text(f"""
    SELECT {REPORT_COLUMNS}
    FROM citizen_reports r LEFT JOIN admin_units a ON a.unit_code = r.unit_code
    WHERE r.id = :id
""")
COUNTS_SQL = text("SELECT status, count(*) AS n FROM citizen_reports GROUP BY status")


async def load(session: AsyncSession, report_id: uuid.UUID) -> dict:
    row = (await session.execute(ONE_SQL, {"id": report_id})).mappings().first()
    if row is None:
        raise HTTPException(404, "This report no longer exists")
    return dict(row)


@protected.get("/reports")
async def list_reports(
    status: Status = "pending",
    limit: int = Query(50, ge=1, le=100),
    offset: int = Query(0, ge=0, le=100_000),
    session: AsyncSession = Depends(get_session),
):
    params = {"status": status, "limit": limit, "offset": offset}
    rows = (await session.execute(LIST_SQL, params)).mappings().all()
    counts = {r["status"]: r["n"] for r in (await session.execute(COUNTS_SQL)).mappings()}
    return {
        "reports": [dict(r) for r in rows],
        "counts": counts,
        "ai_triage": settings.report_ai_triage,
    }


class Review(BaseModel):
    status: Status
    hazard_type: HazardType
    # What the public sees. Required to publish.
    public_summary: Annotated[
        str, StringConstraints(strip_whitespace=True, max_length=1000, pattern=NO_NUL)
    ] = ""


UPDATE_SQL = text("""
    UPDATE citizen_reports
    SET status = :status, hazard_type = :hazard_type, public_summary = :public_summary,
        reviewed_at = now()
    WHERE id = :id
""")


@protected.patch("/reports/{report_id}")
async def review_report(
    report_id: uuid.UUID, review: Review, session: AsyncSession = Depends(get_session)
):
    if review.status in ("verified", "resolved") and not review.public_summary:
        raise HTTPException(422, "Write the text the public will see before publishing")
    await session.execute(UPDATE_SQL, {
        "id": report_id,
        "status": review.status,
        "hazard_type": review.hazard_type,
        "public_summary": review.public_summary or None,
    })
    report = await load(session, report_id)
    await session.commit()
    return report


DELETE_SQL = text("DELETE FROM citizen_reports WHERE id = :id AND status = 'rejected' RETURNING id")


@protected.delete("/reports/{report_id}", status_code=204)
async def delete_report(report_id: uuid.UUID, session: AsyncSession = Depends(get_session)):
    """Permanently delete a report. Only rejected ones, so a report cannot vanish in one click."""
    if (await session.execute(DELETE_SQL, {"id": report_id})).first() is None:
        await load(session, report_id)  # 404 when it does not exist
        raise HTTPException(409, "Reject the report before deleting it")
    await session.commit()


# --- 3. AI suggestion ------------------------------------------------------------
TRIAGE_SQL = text("""
    UPDATE citizen_reports
    SET ai_hazard_category = :category, ai_severity = :severity,
        ai_confidence = :confidence, ai_reasoning = :reasoning
    WHERE id = :id
""")


def triage_enabled() -> None:
    if not settings.report_ai_triage:
        raise HTTPException(404, "AI suggestions are turned off")


@protected.post(
    "/reports/{report_id}/triage",
    dependencies=[Depends(triage_enabled), Depends(limit_ai_usage)],
)
async def triage_report(report_id: uuid.UUID, session: AsyncSession = Depends(get_session)):
    """Ask Gemini for a category and severity. It only ever changes the suggestion."""
    report = await load(session, report_id)
    try:
        result = await suggest(report["description"], report["hazard_type"])
    except LLMError:
        raise HTTPException(503, "The AI service is temporarily unavailable")
    await session.execute(TRIAGE_SQL, {"id": report_id, **result.model_dump()})
    await session.commit()
    return await load(session, report_id)


router.include_router(protected)
