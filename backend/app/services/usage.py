"""Limits on the endpoints that call Gemini, so strangers cannot run up the usage."""
import time
from collections import defaultdict, deque

from fastapi import Depends, HTTPException, Request
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.session import get_session

HOUR_SECONDS = 60 * 60
MAX_CLIENTS = 10_000

# Recent request times per visitor. Kept in memory only, so addresses are never stored.
_recent: dict[str, deque[float]] = defaultdict(deque)

# Adds one to today's count, or returns no row once the limit is reached. The count
# lives in the database because a free host restarts often, which would reset it.
COUNT_SQL = text("""
    INSERT INTO ai_usage AS u (day, requests)
    VALUES ((now() AT TIME ZONE 'UTC')::date, 1)
    ON CONFLICT (day) DO UPDATE SET requests = u.requests + 1
    WHERE u.requests < :limit
    RETURNING requests
""")


def client_address(request: Request) -> str:
    """The visitor's address, from the hosting proxy's header when one is configured."""
    forwarded = request.headers.get(settings.client_ip_header) if settings.client_ip_header else None
    return forwarded or (request.client.host if request.client else "unknown")


def allow_client(client: str, limit: int, now: float) -> bool:
    if len(_recent) > MAX_CLIENTS:
        for key in [k for k, times in _recent.items() if not times or now - times[-1] >= HOUR_SECONDS]:
            del _recent[key]
    times = _recent[client]
    while times and now - times[0] >= HOUR_SECONDS:
        times.popleft()
    if len(times) >= limit:
        return False
    times.append(now)
    return True


async def limit_ai_usage(request: Request, session: AsyncSession = Depends(get_session)) -> None:
    """FastAPI dependency: raises 429 when a visitor or the whole site is over its limit."""
    per_client = settings.ai_hourly_limit_per_client
    if per_client > 0 and not allow_client(client_address(request), per_client, time.monotonic()):
        raise HTTPException(429, "Too many AI requests from this address. Please try again in an hour.")

    daily = settings.ai_daily_limit
    if daily > 0:
        counted = (await session.execute(COUNT_SQL, {"limit": daily})).scalar()
        await session.commit()
        if counted is None:
            raise HTTPException(429, "The daily limit for AI requests is reached. Please try again tomorrow.")
