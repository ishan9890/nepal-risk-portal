"""Tests for the limits on Gemini usage and the CORS setting. No network or database needed."""
import pytest
from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient

from app.config import Settings, settings
from app.main import app as real_app
from app.services import usage
from app.session import get_session


class FakeSession:
    """Counts like the ai_usage table: no row once the limit is reached."""

    def __init__(self):
        self.requests = 0
        self.commits = 0

    async def execute(self, statement, params):
        assert statement is usage.COUNT_SQL
        allowed = self.requests < params["limit"]
        self.requests += allowed
        value = self.requests if allowed else None
        return type("Result", (), {"scalar": lambda self: value})()

    async def commit(self):
        self.commits += 1


@pytest.fixture
def db():
    return FakeSession()


@pytest.fixture
def api(db, monkeypatch):
    monkeypatch.setattr(usage, "_recent", type(usage._recent)(usage.deque))
    monkeypatch.setattr(settings, "client_ip_header", "X-Test-IP")
    app = FastAPI()
    app.get("/ai", dependencies=[Depends(usage.limit_ai_usage)])(lambda: "ok")
    app.dependency_overrides[get_session] = lambda: db
    return TestClient(app)


def call(api: TestClient, ip: str = "1.1.1.1") -> int:
    return api.get("/ai", headers={"X-Test-IP": ip}).status_code


def test_no_limits_by_default(api, db):
    assert [call(api) for _ in range(5)] == [200] * 5
    assert db.requests == 0


def test_daily_limit_covers_all_visitors(api, db, monkeypatch):
    monkeypatch.setattr(settings, "ai_daily_limit", 2)
    assert [call(api, ip) for ip in ("1.1.1.1", "2.2.2.2", "3.3.3.3")] == [200, 200, 429]
    assert db.commits == 3


def test_hourly_limit_is_per_visitor(api, db, monkeypatch):
    monkeypatch.setattr(settings, "ai_hourly_limit_per_client", 1)
    monkeypatch.setattr(settings, "ai_daily_limit", 10)
    assert [call(api), call(api), call(api, "2.2.2.2")] == [200, 429, 200]
    assert db.requests == 2  # a blocked visitor does not use up the daily limit


def test_hourly_limit_expires(api):
    assert usage.allow_client("a", 1, now=0)
    assert not usage.allow_client("a", 1, now=usage.HOUR_SECONDS - 1)
    assert usage.allow_client("a", 1, now=usage.HOUR_SECONDS)


@pytest.mark.parametrize("path", ["/api/v1/documents/search?q=flood", "/api/v1/ai/ward-brief"])
def test_every_gemini_endpoint_is_limited(path, monkeypatch):
    def blocked():
        raise usage.HTTPException(429)

    monkeypatch.setitem(real_app.dependency_overrides, usage.limit_ai_usage, blocked)
    client = TestClient(real_app)
    body = {"unit_code": "NP01"}
    response = client.post(path, json=body) if path.endswith("brief") else client.get(path)
    assert response.status_code == 429


@pytest.mark.parametrize("value", [
    "https://a.example/, https://b.example",
    '["https://a.example", "https://b.example/"]',
])
def test_cors_origins_formats(monkeypatch, value):
    monkeypatch.setenv("CORS_ORIGINS", value)
    assert Settings().cors_origins == ["https://a.example", "https://b.example"]
