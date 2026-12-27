import time
import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field, StringConstraints
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.routers.admin_units import LOCATE_SQL
from app.services.hazards import HazardType
from app.services.usage import allow_client, client_address
from app.session import get_session

router = APIRouter(prefix="/reports", tags=["reports"])

# Older reports say little about the situation now, so they leave the public map.
PUBLIC_DAYS = 30
# PostgreSQL cannot store the NUL character in text.
NO_NUL = r"^[^\x00]*$"


class NewReport(BaseModel):
    hazard_type: HazardType
    description: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=10, max_length=1000, pattern=NO_NUL)
    ]
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)
    # Hidden in the form, so people leave it empty and simple bots fill it in.
    website: str = Field(default="", max_length=200)


# --- 1. Send a report --------------------------------------------------------
RECENT_COUNT_SQL = text("""
    SELECT count(*) FROM citizen_reports WHERE created_at > now() - interval '24 hours'
""")

# Reports of the same hazard within 500 m and 24 hours share a cluster_id.
INSERT_SQL = text("""
    INSERT INTO citizen_reports (id, unit_code, hazard_type, description, location, cluster_id)
    VALUES (
        CAST(:id AS uuid), :unit_code, CAST(:hazard_type AS varchar), :description, ST_SetSRID(ST_MakePoint(:lon, :lat), 4326),
        COALESCE((
            SELECT cluster_id FROM citizen_reports
            WHERE hazard_type = CAST(:hazard_type AS varchar)
              AND status <> 'rejected'
              AND created_at > now() - interval '24 hours'
              AND ST_DWithin(location::geography,
                             ST_SetSRID(ST_MakePoint(:lon, :lat), 4326)::geography, 500)
            ORDER BY created_at LIMIT 1
        ), CAST(:id AS uuid))
    )
""")


@router.post("", status_code=201)
async def create_report(
    report: NewReport, request: Request, session: AsyncSession = Depends(get_session)
):
    """Store a report for review. Nothing is public until an admin approves it."""
    unit = (await session.execute(LOCATE_SQL, {"lat": report.lat, "lon": report.lon})).mappings().first()
    if unit is None:
        raise HTTPException(422, "The pin is outside Nepal")
    received = {"status": "pending", "area": unit["name_en"]}
    if report.website:
        return received  # a bot learns nothing from the answer

    hourly = settings.report_hourly_limit_per_client
    if hourly > 0 and not allow_client(f"report:{client_address(request)}", hourly, time.monotonic()):
        raise HTTPException(429, "Too many reports from this connection. Please try again in an hour.")
    daily = settings.report_daily_limit
    if daily > 0 and (await session.execute(RECENT_COUNT_SQL)).scalar_one() >= daily:
        raise HTTPException(429, "The portal cannot take more reports today. Please try again tomorrow.")

    await session.execute(INSERT_SQL, {
        "id": uuid.uuid4(),
        "unit_code": unit["unit_code"],
        **report.model_dump(include={"hazard_type", "description", "lat", "lon"}),
    })
    await session.commit()
    return received


# --- 2. Approved reports for the public map ------------------------------------
# Only the text approved by the admin, and the place rounded to about 100 m, so that
# a pin on somebody's home is not published.
PUBLIC_SQL = text(f"""
    SELECT r.id, r.hazard_type, r.public_summary, r.status, r.created_at, r.unit_code,
           a.name_en AS area,
           round(ST_X(r.location)::numeric, 3)::float8 AS lon,
           round(ST_Y(r.location)::numeric, 3)::float8 AS lat
    FROM citizen_reports r
    LEFT JOIN admin_units a ON a.unit_code = r.unit_code
    WHERE r.status IN ('verified', 'resolved')
      AND r.public_summary IS NOT NULL
      AND r.created_at > now() - interval '{PUBLIC_DAYS} days'
    ORDER BY r.created_at DESC
    LIMIT 500
""")


@router.get("")
async def public_reports(session: AsyncSession = Depends(get_session)):
    """Approved reports from the last 30 days, as GeoJSON."""
    rows = (await session.execute(PUBLIC_SQL)).mappings().all()
    return {
        "type": "FeatureCollection",
        "features": [
            {
                "type": "Feature",
                "geometry": {"type": "Point", "coordinates": [r["lon"], r["lat"]]},
                "properties": {k: v for k, v in r.items() if k not in ("lat", "lon")},
            }
            for r in rows
        ],
    }
