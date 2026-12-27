"""Tests for the rainfall forecast and its second source. No network needed."""
import asyncio
from datetime import datetime, timedelta, timezone

import httpx
import pytest

from app.config import settings
from app.services import weather

START = datetime(2026, 7, 1, 5, tzinfo=timezone.utc)


def met_series(hourly_steps: int, six_hour_steps: int, mm_per_hour: float = 1.0) -> list[dict]:
    """Hourly entries (which also carry an overlapping six-hour sum), then six-hour entries."""
    def entry(offset: int, *steps: int) -> dict:
        return {
            "time": (START + timedelta(hours=offset)).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "data": {f"next_{s}_hours": {"details": {"precipitation_amount": s * mm_per_hour}} for s in steps},
        }

    return [entry(h, 1, 6) for h in range(hourly_steps)] + [
        entry(hourly_steps + 6 * i, 6) for i in range(six_hour_steps)
    ]


@pytest.mark.parametrize("hours", weather.HORIZONS)
def test_met_norway_counts_every_hour_once(hours):
    # 50 hourly steps, so the 72 h total ends inside a six-hour step
    assert weather.sum_met_norway(met_series(50, 10), hours) == pytest.approx(hours)


@pytest.fixture
def services(monkeypatch):
    """Fake weather services. Set the status codes to simulate an outage."""
    state = {"open_meteo": 200, "met_norway": 200, "requests": []}

    def handler(request: httpx.Request) -> httpx.Response:
        state["requests"].append(request)
        if request.url.host == "api.open-meteo.com":
            return httpx.Response(state["open_meteo"], json={"hourly": {"precipitation": [None] + [2.0] * 71}})
        return httpx.Response(
            state["met_norway"],
            json={"properties": {"timeseries": met_series(60, 5)}},
            headers={"Expires": "Wed, 01 Jan 2070 00:00:00 GMT"},
        )

    real_client = httpx.AsyncClient
    monkeypatch.setattr(
        weather.httpx, "AsyncClient",
        lambda **kwargs: real_client(transport=httpx.MockTransport(handler), **kwargs),
    )
    monkeypatch.setattr(weather, "_cache", {})
    monkeypatch.setattr(settings, "met_norway_user_agent", "example.com/contact")
    return state


def fetch() -> dict:
    return asyncio.run(weather.fetch_rainfall(27.70977305, 85.313626088879))


def test_open_meteo_is_used_first(services):
    data = fetch()
    assert (data["rain_24h_mm"], data["rain_72h_mm"], data["source"]) == (46.0, 142.0, "Open-Meteo")
    assert len(services["requests"]) == 1


def test_met_norway_is_used_when_open_meteo_refuses(services):
    services["open_meteo"] = 429
    data = fetch()
    assert data["source"] == "MET Norway"
    assert [data[f"rain_{h}h_mm"] for h in weather.HORIZONS] == [24.0, 48.0, 72.0]
    request = services["requests"][-1]
    assert request.headers["User-Agent"] == "example.com/contact"
    assert dict(request.url.params) == {"lat": "27.7098", "lon": "85.3136"}


def test_met_norway_result_is_reused_until_it_expires(services, monkeypatch):
    services["open_meteo"] = 429
    fetch()
    later = weather.time.time() + 2 * weather.CACHE_TTL_SECONDS
    monkeypatch.setattr(weather.time, "time", lambda: later)
    assert fetch()["cached"] is True
    assert len(services["requests"]) == 2


def test_both_services_down_raises(services):
    services.update(open_meteo=429, met_norway=503)
    with pytest.raises(httpx.HTTPError):
        fetch()


def test_second_source_is_off_without_identification(services, monkeypatch):
    monkeypatch.setattr(settings, "met_norway_user_agent", "")
    services["open_meteo"] = 429
    with pytest.raises(httpx.HTTPError):
        fetch()
    assert len(services["requests"]) == 1
