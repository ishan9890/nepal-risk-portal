from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.services.embeddings import EmbeddingError, embed_text, to_pgvector
from app.services.usage import limit_ai_usage
from app.session import get_session

router = APIRouter(prefix="/documents", tags=["documents"])

SEARCH_SQL = text("""
    SELECT id, source_title, section_ref, language, chunk_text,
           1 - (embedding <=> CAST(CAST(:q AS text) AS vector)) AS similarity
    FROM drr_documents
    WHERE (CAST(:lang AS text) IS NULL OR language = CAST(:lang AS text))
    ORDER BY embedding <=> CAST(CAST(:q AS text) AS vector)
    LIMIT :limit
""")


@router.get("/search", dependencies=[Depends(limit_ai_usage)])
async def search_documents(
    q: str = Query(..., min_length=2, max_length=500, description="Question or topic"),
    language: Literal["en", "ne"] | None = Query(None, description="Restrict to one language"),
    limit: int = Query(5, ge=1, le=20),
    session: AsyncSession = Depends(get_session),
):
    try:
        vec = await embed_text(q, "RETRIEVAL_QUERY")
    except EmbeddingError:
        raise HTTPException(503, "Search is temporarily unavailable")

    rows = (
        await session.execute(
            SEARCH_SQL, {"q": to_pgvector(vec), "lang": language, "limit": limit}
        )
    ).mappings().all()
    return {
        "query": q,
        "results": [{**r, "similarity": round(float(r["similarity"]), 4)} for r in rows],
    }