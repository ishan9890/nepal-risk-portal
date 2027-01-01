import json
from pathlib import Path
from typing import Annotated

from pydantic import field_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=BACKEND_DIR / ".env", extra="ignore")

    database_url: str
    # Comma-separated in the environment: https://example.com,https://www.example.com
    cors_origins: Annotated[list[str], NoDecode] = ["http://localhost:3000"]
    gemini_api_key: str = ""
    embed_model: str = "gemini-embedding-001"
    embed_dim: int = 1536
    gen_model: str = "gemini-3.8-flash"
    min_similarity: float = 0.5
    retrieval_k: int = 4
    gen_fallback_model: str = ""
    # Limits on the endpoints that call Gemini. 0 means no limit.
    ai_daily_limit: int = 0
    ai_hourly_limit_per_client: int = 0
    # Header in which the hosting proxy passes the visitor's address.
    client_ip_header: str = ""
    # Citizen reports accepted per visitor and hour, and from everyone in 24 hours.
    report_hourly_limit_per_client: int = 5
    report_daily_limit: int = 200
    # Made by "python -m app.hash_password". Empty turns the admin dashboard off.
    admin_password_hash: str = ""
    # Lets the admin send a report's text to Gemini for a suggested category and severity.
    report_ai_triage: bool = False
    # Second rainfall source, used when Open-Meteo fails. MET Norway requires a website or
    # contact address here; empty turns it off.
    met_norway_user_agent: str = ""

    @field_validator("cors_origins", mode="before")
    @classmethod
    def split_origins(cls, value: object) -> object:
        """Accept a comma-separated list or a JSON list, with or without trailing slashes."""
        if not isinstance(value, str):
            return value
        origins = json.loads(value) if value.lstrip().startswith("[") else value.split(",")
        return [o.strip().rstrip("/") for o in origins if o.strip()]


settings = Settings()