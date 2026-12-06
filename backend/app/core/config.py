from __future__ import annotations

import logging
import re
from functools import lru_cache
from pathlib import Path

from pydantic import AliasChoices, Field
from pydantic_settings import BaseSettings, SettingsConfigDict

PROJECT_ROOT = Path(__file__).resolve().parents[3]
BACKEND_DIR = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    """Application settings loaded from project root .env and environment."""

    model_config = SettingsConfigDict(
        env_file=(str(PROJECT_ROOT / ".env"), str(BACKEND_DIR / ".env")),
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    app_name: str = Field(
        default="Kinodoc",
        validation_alias=AliasChoices("KINODOC_APP_NAME"),
    )
    environment: str = Field(
        default="development",
        validation_alias=AliasChoices("KINODOC_ENV", "ENVIRONMENT"),
    )
    api_v1_prefix: str = "/api/v1"
    cors_origins: str = "*"

    # PostgreSQL
    database_url: str = "postgresql+asyncpg://kinodoc:kinodoc@localhost:5432/kinodoc"
    test_database_url: str = "postgresql+asyncpg://kinodoc:kinodoc@localhost:5432/kinodoc_test"

    # JWT
    jwt_secret_key: str = "kinodoc-dev-secret-change-in-production-32bytes"
    jwt_algorithm: str = "HS256"
    jwt_expiration_minutes: int = 1440

    # Private Storage (local or s3)
    storage_backend: str = "local"
    local_storage_dir: str = str(PROJECT_ROOT / "storage" / "vault")
    aws_s3_bucket: str | None = None
    aws_region: str = "ap-south-1"
    max_upload_bytes: int = 10 * 1024 * 1024  # 10 MB per SRS 4.4

    # Google Antigravity SDK — 3 separate account keys & strict model policy
    gemini_key_1: str | None = None
    gemini_key_2: str | None = None
    gemini_key_3: str | None = None
    gemini_api_key: str | None = None
    extraction_model: str = "gemini-3.1-flash-lite"
    assistant_model: str = "gemini-3.5-flash-lite"
    copilot_model: str = "gemini-3.5-flash-lite"
    agy_state_dir: str = str(PROJECT_ROOT / "storage" / "agent_sessions")

    # External integrations
    olostep_api_key: str | None = Field(
        default=None,
        validation_alias=AliasChoices("OLOSTEP_API_KEY", "OLOSTEP"),
    )
    n8n_webhook_base_url: str = "http://localhost:5678/webhook"
    n8n_webhook_secret: str = "kinodoc-dev-webhook-secret"
    tesseract_cmd: str | None = None
    heartbeat_interval_seconds: int = 30

    @property
    def cors_origin_list(self) -> list[str]:
        if self.cors_origins.strip() == "*":
            return ["*"]
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def gemini_account_keys(self) -> list[str]:
        keys = [self.gemini_key_1, self.gemini_key_2, self.gemini_key_3, self.gemini_api_key]
        seen: list[str] = []
        for k in keys:
            if k and k.strip() and k.strip() not in seen:
                seen.append(k.strip())
        return seen


class PiiRedactingFilter(logging.Filter):
    """Masks bearer tokens, emails, and potential credential strings in logs (NFR-014)."""

    _EMAIL_RE = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
    _SECRET_RE = re.compile(r"(Bearer\s+|AIza)[A-Za-z0-9_\-\.]+", re.IGNORECASE)

    def filter(self, record: logging.LogRecord) -> bool:
        if isinstance(record.msg, str):
            msg = self._EMAIL_RE.sub("[REDACTED_EMAIL]", record.msg)
            msg = self._SECRET_RE.sub("[REDACTED_SECRET]", msg)
            record.msg = msg
        return True


def configure_logging() -> None:
    root = logging.getLogger()
    if not root.handlers:
        logging.basicConfig(
            level=logging.INFO,
            format="%(asctime)s %(levelname)s [%(name)s] %(message)s",
        )
    redactor = PiiRedactingFilter()
    for handler in root.handlers:
        handler.addFilter(redactor)


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()
