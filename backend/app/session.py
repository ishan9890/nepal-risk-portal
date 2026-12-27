from collections.abc import AsyncIterator

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.config import settings

_url = settings.database_url.replace("postgresql://", "postgresql+asyncpg://", 1)

# Supabase's session pooler allows 15 connections in total, so leave room for a
# second process such as a local server or a migration.
engine = create_async_engine(_url, pool_pre_ping=True, pool_size=5, max_overflow=2)
SessionLocal = async_sessionmaker(engine, expire_on_commit=False)


async def get_session() -> AsyncIterator[AsyncSession]:
    """FastAPI dependency: one database session per request."""
    async with SessionLocal() as session:
        yield session