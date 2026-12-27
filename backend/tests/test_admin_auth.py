"""Tests for the admin sign-in. No network or database needed."""
import pytest
from fastapi.testclient import TestClient

from app.config import settings
from app.main import app
from app.routers import admin
from app.services import auth, usage

PASSWORD = "correct horse battery"


@pytest.fixture
def api(monkeypatch):
    monkeypatch.setattr(usage, "_recent", type(usage._recent)(usage.deque))
    monkeypatch.setattr(settings, "client_ip_header", "")
    monkeypatch.setattr(settings, "admin_password_hash", auth.hash_password(PASSWORD))
    return TestClient(app)


def sign_in(api, password=PASSWORD):
    return api.post("/api/v1/admin/login", json={"password": password})


def test_password_hashes():
    stored = auth.hash_password(PASSWORD)
    assert PASSWORD not in stored
    assert stored != auth.hash_password(PASSWORD)  # salted
    assert auth.verify_password(PASSWORD, stored)
    assert not auth.verify_password("wrong", stored)


@pytest.mark.parametrize("stored", ["", "plain", "scrypt.a", "md5.YWJj.YWJj", "scrypt.!.!"])
def test_a_malformed_hash_never_matches(stored):
    assert not auth.verify_password(PASSWORD, stored)


def test_sign_in(api):
    response = sign_in(api)
    assert response.status_code == 200
    assert auth.token_is_valid(response.json()["token"])
    assert response.headers["cache-control"] == "no-store"
    assert sign_in(api, "wrong").status_code == 401


def test_sign_in_is_off_until_a_password_is_set(api, monkeypatch):
    token = sign_in(api).json()["token"]
    monkeypatch.setattr(settings, "admin_password_hash", "")
    assert sign_in(api).status_code == 503
    assert not auth.token_is_valid(token)


def test_sign_in_attempts_are_limited(api):
    codes = [sign_in(api, "wrong").status_code for _ in range(admin.LOGIN_ATTEMPTS_PER_HOUR + 1)]
    assert codes == [401] * admin.LOGIN_ATTEMPTS_PER_HOUR + [429]


def test_tokens_expire_and_cannot_be_changed(api, monkeypatch):
    token, expires = auth.create_token(now=1000)
    assert auth.token_is_valid(token, now=expires - 1)
    assert not auth.token_is_valid(token, now=expires)
    _, rest = token.split(".", 1)
    assert not auth.token_is_valid(f"{expires + 9999}.{rest}", now=1000)
    for bad in ("", ".", "..", "é.é.é"):
        assert not auth.token_is_valid(bad)
    monkeypatch.setattr(settings, "admin_password_hash", auth.hash_password("a new password"))
    assert not auth.token_is_valid(token, now=1000)  # a new password ends old sessions


def test_every_admin_route_needs_a_token(api):
    """Walks the real routes, so a new admin route cannot be added without protection."""
    operations = [
        (method.upper(), path)
        for path, methods in app.openapi()["paths"].items()
        for method in methods
        if path.startswith("/api/v1/admin/")
    ]
    assert len(operations) == 5
    for method, path in operations:
        if path.endswith("/login"):
            continue
        url = path.replace("{report_id}", "00000000-0000-0000-0000-000000000000")
        for headers in ({}, {"Authorization": "Bearer nope"}, {"Authorization": "Basic YTpi"}):
            assert api.request(method, url, headers=headers).status_code == 401, (method, path)
