import asyncio
import logging

import httpx

from app.config import settings

log = logging.getLogger(__name__)
BASE = "https://generativelanguage.googleapis.com/v1beta"


class EmbeddingError(RuntimeError):
    pass


def to_pgvector(values: list[float]) -> str:
    """[0.1, 0.2] -> '[0.10000000,0.20000000]', the text format pgvector accepts."""
    return "[" + ",".join(f"{v:.8f}" for v in values) + "]"


async def embed_text(text: str, task_type: str = "RETRIEVAL_QUERY") -> list[float]:
    """task_type: RETRIEVAL_DOCUMENT for stored paragraphs, RETRIEVAL_QUERY for questions."""
    if not settings.gemini_api_key:
        raise EmbeddingError("GEMINI_API_KEY is not set")

    url = f"{BASE}/models/{settings.embed_model}:embedContent"
    body = {
        "model": f"models/{settings.embed_model}",
        "content": {"parts": [{"text": text}]},
        "taskType": task_type,
        "outputDimensionality": settings.embed_dim,
    }
    headers = {"x-goog-api-key": settings.gemini_api_key}

    for attempt in range(4):
        async with httpx.AsyncClient(timeout=30) as client:
            resp = await client.post(url, json=body, headers=headers)
        if resp.status_code == 429:  # rate limited: wait, then retry
            await asyncio.sleep(2 * 2**attempt)
            continue
        if resp.status_code != 200:
            log.error("Embedding API error %s: %s", resp.status_code, resp.text[:300])
            raise EmbeddingError(f"Embedding API returned {resp.status_code}")
        values = resp.json()["embedding"]["values"]
        if len(values) != settings.embed_dim:
            raise EmbeddingError(
                f"Expected {settings.embed_dim} numbers, got {len(values)}"
            )
        return values

    raise EmbeddingError("Embedding API rate limit: please retry shortly")