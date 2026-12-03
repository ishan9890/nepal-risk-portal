import asyncio
import logging

import httpx

from app.config import settings

log = logging.getLogger(__name__)
BASE = "https://generativelanguage.googleapis.com/v1beta"
TIMEOUT = httpx.Timeout(120.0, connect=15.0)
ATTEMPTS_PER_MODEL = 3


class LLMError(RuntimeError):
    pass


class _ModelBusy(Exception):
    """This model is overloaded or rate-limited. Another model may work."""


async def _call(model: str, body: dict, headers: dict) -> str:
    url = f"{BASE}/models/{model}:generateContent"
    for attempt in range(ATTEMPTS_PER_MODEL):
        try:
            async with httpx.AsyncClient(timeout=TIMEOUT) as client:
                resp = await client.post(url, json=body, headers=headers)
        except httpx.TimeoutException as exc:
            log.warning("LLM %s: timeout (%s), attempt %s", model, type(exc).__name__, attempt + 1)
            if attempt < ATTEMPTS_PER_MODEL - 1:
                continue
            raise _ModelBusy() from exc
        except httpx.HTTPError as exc:
            log.error("LLM %s: network error (%s): %r", model, type(exc).__name__, exc)
            raise LLMError("Could not reach the language model") from exc

        if resp.status_code in (429, 503):
            log.warning("LLM %s: HTTP %s, attempt %s", model, resp.status_code, attempt + 1)
            if attempt < ATTEMPTS_PER_MODEL - 1:
                await asyncio.sleep(3 * 2**attempt)  # waits 3 s, then 6 s
                continue
            raise _ModelBusy()

        if resp.status_code != 200:
            log.error("LLM %s: API error %s: %s", model, resp.status_code, resp.text[:300])
            raise LLMError(f"Language model returned {resp.status_code}")

        try:
            parts = resp.json()["candidates"][0]["content"]["parts"]
            return "".join(p.get("text", "") for p in parts)
        except (KeyError, IndexError, TypeError) as exc:
            log.error("LLM %s: no usable content: %s", model, resp.text[:300])
            raise LLMError("Language model returned no content") from exc

    raise _ModelBusy()


async def generate_json(system: str, user: str, schema: dict) -> str:
    """Ask Gemini for JSON matching `schema`. Tries the main model, then the fallback."""
    if not settings.gemini_api_key:
        raise LLMError("GEMINI_API_KEY is not set")

    body = {
        "systemInstruction": {"parts": [{"text": system}]},
        "contents": [{"role": "user", "parts": [{"text": user}]}],
        "generationConfig": {
            "responseMimeType": "application/json",
            "responseSchema": schema,
            "temperature": 0.2,
        },
    }
    headers = {"x-goog-api-key": settings.gemini_api_key}

    models = [settings.gen_model]
    if settings.gen_fallback_model and settings.gen_fallback_model != settings.gen_model:
        models.append(settings.gen_fallback_model)

    for model in models:
        try:
            return await _call(model, body, headers)
        except _ModelBusy:
            log.warning("Model %s is busy; %s", model,
                        "trying fallback" if model != models[-1] else "no fallback left")

    raise LLMError("All language models are busy, please retry shortly")