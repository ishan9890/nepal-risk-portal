from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=BACKEND_DIR / ".env", extra="ignore")

    database_url: str
    cors_origins: list[str] = ["http://localhost:3000"]
    gemini_api_key: str = ""
    embed_model: str = "gemini-embedding-001"
    embed_dim: int = 1536
    gen_model: str = "gemini-3.8-flash"
    min_similarity: float = 0.5
    retrieval_k: int = 4
    gen_fallback_model: str = ""


settings = Settings()