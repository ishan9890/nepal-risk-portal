import logging
import time
from datetime import datetime, timedelta
from email.utils import parsedate_to_datetime
from typing import Any

import httpx

from app.config import settings

log = logging.getLogger(__name__)

OPEN_METEO_URL = "https://api.open-meteo.com/v1/forecast"
MET_NORWAY_URL = "https://api.met.no/weatherapi/locationforecast/2.0/compact"
CACHE_TTL_SECONDS = 30 * 60  # reuse a result for at least 30 minutes
HORIZONS = (24, 48, 72)  # hours

# in-memory cache: {(lat, lon): (time it expires, data)}
_cache: dict[tuple[float, float], tuple[float, dict[str, Any]]] = {}


def classify_rainfall(mm_48h: float) -> str:
    """Turn cumulative rainfall into a simple alert level."""
    if mm_48h >= 200:
        return "extreme"
    if mm_48h >= 100:
        return "high"
    if mm_48h >= 50:
        return "moderate"
    return "low"


async def _open_meteo(lat: float, lon: float) -> list[float]:
    """Rainfall totals for each horizon."""
    params = {
        "latitude": lat,
        "longitude": lon,
        "hourly": "precipitation",
        "forecast_days": 3,
        "timezone": "Asia/Kathmandu",
    }
    async with httpx.AsyncClient(timeout=10) as client:
        resp = await client.get(OPEN_METEO_URL, params=params)
        resp.raise_for_status()
    hourly = resp.json()["hourly"]["precipitation"]
    values = [v or 0.0 for v in hourly]  # None -> 0
    return [sum(values[:hours]) for hours in HORIZONS]


def sum_met_norway(timeseries: list[dict[str, Any]], hours: int) -> float:
    """Add up a forecast that has hourly steps for about two days, then six-hour steps."""
    covered = datetime.fromisoformat(timeseries[0]["time"])
    end = covered + timedelta(hours=hours)
    total = 0.0
    for entry in timeseries:
        start = datetime.fromisoformat(entry["time"])
        if start >= end:
            break
        if start < covered:
            continue  # already counted in a six-hour step
        for step in (1, 6):
            period = entry["data"].get(f"next_{step}_hours")
            if period:
                length = timedelta(hours=step)
                covered = start + length
                # Count only the part of a step that lies before the end
                total += period["details"]["precipitation_amount"] * min(1.0, (end - start) / length)
                break
    return total


async def _met_norway(lat: float, lon: float) -> tuple[list[float], float]:
    """Rainfall totals for each horizon, and the time until which they must be reused."""
    # The terms of service require an identifying User-Agent and at most four decimals.
    async with httpx.AsyncClient(timeout=10, follow_redirects=True) as client:
        resp = await client.get(
            MET_NORWAY_URL,
            params={"lat": round(lat, 4), "lon": round(lon, 4)},
            headers={"User-Agent": settings.met_norway_user_agent},
        )
        resp.raise_for_status()
    timeseries = resp.json()["properties"]["timeseries"]
    expires = resp.headers.get("Expires")
    return (
        [sum_met_norway(timeseries, hours) for hours in HORIZONS],
        parsedate_to_datetime(expires).timestamp() if expires else 0.0,
    )


async def fetch_rainfall(lat: float, lon: float) -> dict[str, Any]:
    # Round the coordinates so nearby wards share one cached result.
    key = (round(lat, 2), round(lon, 2))
    now = time.time()
    hit = _cache.get(key)
    if hit and now < hit[0]:
        return {**hit[1], "cached": True}

    expires = now + CACHE_TTL_SECONDS
    try:
        totals = await _open_meteo(lat, lon)
        source = "Open-Meteo"
    except httpx.HTTPError as exc:
        # Open-Meteo's free limit is per address, and a hosted API shares its address.
        if not settings.met_norway_user_agent:
            raise
        log.warning("Open-Meteo failed, trying MET Norway: %r", exc)
        totals, reuse_until = await _met_norway(lat, lon)
        source = "MET Norway"
        expires = max(expires, reuse_until)

    rain_24h, rain_48h, rain_72h = (round(total, 1) for total in totals)
    data = {
        "rain_24h_mm": rain_24h,
        "rain_48h_mm": rain_48h,
        "rain_72h_mm": rain_72h,
        "alert_level": classify_rainfall(rain_48h),
        "source": source,
    }
    _cache[key] = (expires, data)
    return {**data, "cached": False}
