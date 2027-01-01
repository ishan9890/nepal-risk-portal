"""Sign-in for the one admin account: a password hash from the environment and signed tokens.

The signing key is derived from the password hash, so changing the password also ends
every open session.
"""
import asyncio
import base64
import binascii
import hashlib
import hmac
import secrets
import time

from fastapi import Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.config import settings

SESSION_SECONDS = 8 * 60 * 60
MIN_PASSWORD_LENGTH = 12

# About 16 MB and a few dozen milliseconds per check.
_N, _R, _P = 2**14, 8, 1

# One check at a time, so many sign-in attempts cannot exhaust a small server.
_checking = asyncio.Semaphore(1)
_bearer = HTTPBearer(auto_error=False, description="Token from POST /admin/login")


def _b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).decode().rstrip("=")


def _unb64(value: str) -> bytes:
    return base64.urlsafe_b64decode(value + "=" * (-len(value) % 4))


def _derive(password: str, salt: bytes) -> bytes:
    return hashlib.scrypt(password.encode(), salt=salt, n=_N, r=_R, p=_P, dklen=32)


def hash_password(password: str) -> str:
    """Text for ADMIN_PASSWORD_HASH. It has no "$", which some hosts would expand."""
    salt = secrets.token_bytes(16)
    return f"scrypt.{_b64(salt)}.{_b64(_derive(password, salt))}"


def verify_password(password: str, stored: str) -> bool:
    try:
        scheme, salt, expected = stored.strip().split(".")
        if scheme != "scrypt":
            return False
        return hmac.compare_digest(_derive(password, _unb64(salt)), _unb64(expected))
    except (ValueError, binascii.Error):
        return False


async def check_password(password: str) -> bool:
    async with _checking:
        return await asyncio.to_thread(verify_password, password, settings.admin_password_hash)


def _sign(payload: str) -> str:
    key = hashlib.sha256(b"admin-session:" + settings.admin_password_hash.strip().encode()).digest()
    return _b64(hmac.new(key, payload.encode(), hashlib.sha256).digest())


def create_token(now: float | None = None) -> tuple[str, int]:
    """A token and the time it expires, in Unix seconds."""
    expires = int(time.time() if now is None else now) + SESSION_SECONDS
    payload = f"{expires}.{secrets.token_urlsafe(8)}"
    return f"{payload}.{_sign(payload)}", expires


def token_is_valid(token: str, now: float | None = None) -> bool:
    if not settings.admin_password_hash:
        return False
    payload, _, signature = token.rpartition(".")
    if not hmac.compare_digest(signature.encode(), _sign(payload).encode()):
        return False
    return int(payload.split(".")[0]) > (time.time() if now is None else now)


async def require_admin(credentials: HTTPAuthorizationCredentials | None = Depends(_bearer)) -> None:
    """FastAPI dependency: raises 401 unless the request carries a valid admin token."""
    if credentials is None or not token_is_valid(credentials.credentials):
        raise HTTPException(401, "Please sign in", headers={"WWW-Authenticate": "Bearer"})
