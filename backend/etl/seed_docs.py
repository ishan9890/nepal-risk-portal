"""
Embed the sample DRR documents and store them in drr_documents.

Run from backend:  python -m etl.seed_docs
Idempotent: removes the previous sample rows first, then inserts fresh ones.
"""
import asyncio
import json

from sqlalchemy import text

from app.services.embeddings import embed_text, to_pgvector
from etl.seed import SEED_DIR, get_engine

SAMPLE_PREFIXES = ("[SAMPLE]%", "[नमूना]%")

DELETE = text("DELETE FROM drr_documents WHERE source_title LIKE ANY(:prefixes)")
INSERT = text("""
    INSERT INTO drr_documents
        (unit_code, source_title, section_ref, language, chunk_text, embedding)
    VALUES
        (NULL, :source_title, :section_ref, :language, :chunk_text,
         CAST(CAST(:embedding AS text) AS vector))
""")


async def embed_all(chunks: list[dict]) -> list[dict]:
    rows = []
    for i, c in enumerate(chunks, 1):
        vec = await embed_text(c["chunk_text"], "RETRIEVAL_DOCUMENT")
        rows.append({**c, "embedding": to_pgvector(vec)})
        print(f"  embedded {i}/{len(chunks)}")
        await asyncio.sleep(0.7)  # stay under free-tier rate limits
    return rows


def main() -> None:
    chunks = json.loads((SEED_DIR / "drr_documents.json").read_text(encoding="utf-8"))
    print(f"Embedding {len(chunks)} chunks...")
    rows = asyncio.run(embed_all(chunks))  # all network calls BEFORE touching the DB

    with get_engine().begin() as conn:
        conn.execute(DELETE, {"prefixes": list(SAMPLE_PREFIXES)})
        conn.execute(INSERT, rows)
        n = conn.execute(text("SELECT count(*) FROM drr_documents")).scalar()
        print(f"drr_documents now has {n} rows")


if __name__ == "__main__":
    main()