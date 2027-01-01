"""Tests for citizen reports and their review, against a throwaway PostGIS database.

They write to the database, so they only run when TEST_DATABASE_URL names a separate,
migrated one (see docs/setup.md), and never use DATABASE_URL.
"""
import os

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine
from sqlalchemy.pool import NullPool

from app.config import settings
from app.main import app
from app.services import auth, triage, usage
from app.services.llm import LLMError
from app.session import get_session

URL = os.environ.get("TEST_DATABASE_URL", "")
pytestmark = pytest.mark.skipif(not URL, reason="TEST_DATABASE_URL is not set")

WARD = "TEST-WARD"
REPORT = {
    "hazard_type": "flood",
    "description": "Water is over the road. Call Ram on 9800000000.",
    "lat": 27.123456,
    "lon": 85.123456,
}


@pytest.fixture
def db():
    assert URL != settings.database_url, "TEST_DATABASE_URL must not be the real database"
    engine = create_engine(URL.replace("postgresql://", "postgresql+psycopg2://", 1), poolclass=NullPool)
    with engine.begin() as conn:
        conn.execute(text("DELETE FROM citizen_reports"))
        conn.execute(text("DELETE FROM admin_units WHERE unit_code = :code"), {"code": WARD})
        conn.execute(text("""
            INSERT INTO admin_units (unit_code, name_en, admin_level, geom)
            VALUES (:code, 'Test ward', 'ward',
                    ST_Multi(ST_MakeEnvelope(85.1, 27.1, 85.2, 27.2, 4326)))
        """), {"code": WARD})
    return engine


@pytest.fixture
def api(db, monkeypatch):
    engine = create_async_engine(
        URL.replace("postgresql://", "postgresql+asyncpg://", 1), poolclass=NullPool
    )

    async def session():
        async with AsyncSession(engine, expire_on_commit=False) as s:
            yield s

    monkeypatch.setattr(usage, "_recent", type(usage._recent)(usage.deque))
    monkeypatch.setattr(settings, "client_ip_header", "X-Test-IP")
    monkeypatch.setattr(settings, "report_hourly_limit_per_client", 0)
    monkeypatch.setattr(settings, "report_daily_limit", 0)
    monkeypatch.setattr(settings, "report_ai_triage", False)
    monkeypatch.setattr(settings, "ai_daily_limit", 0)
    monkeypatch.setattr(settings, "admin_password_hash", "scrypt.test.test")
    monkeypatch.setitem(app.dependency_overrides, get_session, session)
    return TestClient(app)


@pytest.fixture
def admin(api):
    return {"Authorization": f"Bearer {auth.create_token()[0]}"}


def send(api, ip="1.1.1.1", **changes):
    return api.post("/api/v1/reports", json={**REPORT, **changes}, headers={"X-Test-IP": ip})


def listed(api, admin, status="pending"):
    response = api.get("/api/v1/admin/reports", params={"status": status}, headers=admin)
    assert response.status_code == 200
    return response.json()["reports"]


def review(api, admin, report, **body):
    body = {"hazard_type": "flood", **body}
    return api.patch(f"/api/v1/admin/reports/{report['id']}", json=body, headers=admin)


def public(api):
    return api.get("/api/v1/reports").json()["features"]


def test_a_report_stays_private_until_approved(api, admin):
    response = send(api)
    assert response.status_code == 201
    assert response.json() == {"status": "pending", "area": "Test ward"}
    assert public(api) == []

    [report] = listed(api, admin)
    assert report["description"] == REPORT["description"]
    assert report["unit_code"] == WARD

    assert review(api, admin, report, status="verified").status_code == 422  # no public text
    assert review(api, admin, report, status="verified", public_summary=" ").status_code == 422
    assert public(api) == []

    assert review(api, admin, report, status="verified", public_summary="Road flooded").status_code == 200
    response = api.get("/api/v1/reports")
    assert "9800000000" not in response.text
    [feature] = response.json()["features"]
    assert feature["geometry"]["coordinates"] == [85.123, 27.123]  # rounded
    assert feature["properties"]["public_summary"] == "Road flooded"
    assert set(feature["properties"]) == {
        "id", "hazard_type", "public_summary", "status", "created_at", "unit_code", "area",
    }


def test_rejecting_hides_a_published_report_and_allows_deletion(api, admin):
    send(api)
    [report] = listed(api, admin)
    url = f"/api/v1/admin/reports/{report['id']}"
    review(api, admin, report, status="verified", public_summary="Road flooded")
    assert api.delete(url, headers=admin).status_code == 409
    review(api, admin, report, status="rejected")
    assert public(api) == []
    assert api.delete(url, headers=admin).status_code == 204
    assert api.delete(url, headers=admin).status_code == 404
    assert listed(api, admin, "rejected") == []


def test_old_reports_leave_the_public_map(api, admin, db):
    send(api)
    [report] = listed(api, admin)
    review(api, admin, report, status="resolved", public_summary="Road flooded")
    assert len(public(api)) == 1
    with db.begin() as conn:
        conn.execute(text("UPDATE citizen_reports SET created_at = now() - interval '31 days'"))
    assert public(api) == []


@pytest.mark.parametrize("changes", [
    {"description": "short"},
    {"description": " " * 50},
    {"description": "x" * 1001},
    {"description": "a null \x00 character"},
    {"hazard_type": "aliens"},
    {"lat": 91},
    {"lat": 0, "lon": 0},  # outside Nepal
])
def test_invalid_reports_are_refused(api, admin, changes):
    assert send(api, **changes).status_code == 422
    assert listed(api, admin) == []


def test_a_filled_hidden_field_is_dropped_silently(api, admin):
    assert send(api, website="http://spam.example").json() == send(api).json()
    assert len(listed(api, admin)) == 1


def test_limits(api, monkeypatch):
    monkeypatch.setattr(settings, "report_hourly_limit_per_client", 1)
    monkeypatch.setattr(settings, "report_daily_limit", 2)
    ips = ("1.1.1.1", "1.1.1.1", "2.2.2.2", "3.3.3.3")
    assert [send(api, ip).status_code for ip in ips] == [201, 429, 201, 429]


def test_nearby_reports_are_linked(api, admin):
    send(api)
    send(api, lat=REPORT["lat"] + 0.001)  # about 110 m away
    send(api, lat=REPORT["lat"] + 0.02)  # about 2 km away
    send(api, hazard_type="fire")
    assert sorted(r["similar_reports"] for r in listed(api, admin)) == [0, 0, 1, 1]


def test_ai_suggestions_are_off_by_default(api, admin):
    send(api)
    [report] = listed(api, admin)
    url = f"/api/v1/admin/reports/{report['id']}/triage"
    assert api.post(url, headers=admin).status_code == 404


def test_ai_suggestion_changes_only_the_suggestion(api, admin, monkeypatch):
    async def answer(system, user, schema):
        assert REPORT["description"] in user
        return '{"category": "landslide", "severity": "high", "confidence": 0.7, "reasoning": "Road."}'

    monkeypatch.setattr(settings, "report_ai_triage", True)
    monkeypatch.setattr(triage, "generate_json", answer)
    send(api)
    [before] = listed(api, admin)
    after = api.post(f"/api/v1/admin/reports/{before['id']}/triage", headers=admin).json()
    assert after["ai_severity"] == "high"
    changed = {k for k in before if before[k] != after[k]}
    assert changed == {"ai_hazard_category", "ai_severity", "ai_confidence", "ai_reasoning"}

    async def broken(*_):
        raise LLMError("busy")

    for fake in (broken, lambda *_: invalid()):
        monkeypatch.setattr(triage, "generate_json", fake)
        url = f"/api/v1/admin/reports/{before['id']}/triage"
        assert api.post(url, headers=admin).status_code == 503


async def invalid():
    return '{"category": "aliens"}'
