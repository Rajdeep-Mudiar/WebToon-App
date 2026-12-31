"""Application configuration loaded from environment variables."""

from __future__ import annotations

import os
import secrets
from dataclasses import dataclass, field
from pathlib import Path
from typing import List

from dotenv import load_dotenv

BACKEND_ROOT = Path(__file__).resolve().parents[2]
load_dotenv(BACKEND_ROOT / ".env")


def _parse_csv(value: str) -> List[str]:
    return [item.strip() for item in value.split(",") if item.strip()]


@dataclass(frozen=True)
class Settings:
    app_name: str = os.getenv("APP_NAME", "KawaiiToon AI Translation API")
    environment: str = os.getenv("ENVIRONMENT", "development")
    api_v1_prefix: str = os.getenv("API_V1_PREFIX", "/api/v1")
    public_base_url: str = os.getenv("PUBLIC_BASE_URL", "http://localhost:8000").rstrip("/")

    database_url: str = os.getenv(
        "DATABASE_URL", f"sqlite:///{(BACKEND_ROOT / 'kawaiitoon.db').as_posix()}"
    )

    jwt_secret_key: str = os.getenv("JWT_SECRET_KEY", "") or "dev-only-jwt-secret-change-me-in-production-32bytes"
    jwt_algorithm: str = os.getenv("JWT_ALGORITHM", "HS256")
    jwt_expire_minutes: int = int(os.getenv("JWT_EXPIRE_MINUTES", str(60 * 24 * 7)))

    # Master key for envelope/Fernet encryption of user API keys.
    # In production ENCRYPTION_MASTER_KEY MUST be explicitly set.
    encryption_master_key: str = os.getenv("ENCRYPTION_MASTER_KEY", "")

    cors_origins: List[str] = field(
        default_factory=lambda: _parse_csv(
            os.getenv(
                "CORS_ORIGINS",
                "http://localhost:8081,http://localhost:19006,http://localhost:3000,http://127.0.0.1:8081,http://localhost:5173,*",
            )
        )
    )

    default_cache_ttl_days: int = int(os.getenv("DEFAULT_CACHE_TTL_DAYS", "30"))
    max_rotation_attempts: int = int(os.getenv("MAX_ROTATION_ATTEMPTS", "4"))
    request_timeout_seconds: float = float(os.getenv("REQUEST_TIMEOUT_SECONDS", "30"))
    ocr_version: str = os.getenv("OCR_VERSION", "opencv-bubble-v1")
    render_version: str = os.getenv("RENDER_VERSION", "pillow-comic-v1")
    preferred_ocr_engine: str = os.getenv("PREFERRED_OCR_ENGINE", "auto")
    enable_local_fallback: bool = os.getenv("ENABLE_LOCAL_FALLBACK", "true").lower() == "true"

    static_dir: Path = BACKEND_ROOT / "static"
    comics_dir: Path = BACKEND_ROOT / "static" / "comics"
    cache_dir: Path = BACKEND_ROOT / "static" / "cache"
    covers_dir: Path = BACKEND_ROOT / "static" / "covers"
    local_models_dir: Path = Path(
        os.getenv("LOCAL_MODELS_DIR", str(BACKEND_ROOT / "local_models"))
    )

    # Persistent local dev key file (ignored by git) so keys survive restarts in dev
    # when ENCRYPTION_MASTER_KEY isn't exported in the shell.
    _dev_key_file: Path = BACKEND_ROOT / ".dev_encryption.key"

    def resolve_encryption_key_material(self) -> str:
        if self.encryption_master_key:
            return self.encryption_master_key
        if self.environment.lower() == "production":
            raise RuntimeError(
                "ENCRYPTION_MASTER_KEY must be configured in production environment."
            )
        if self._dev_key_file.exists():
            return self._dev_key_file.read_text(encoding="utf-8").strip()
        generated = secrets.token_urlsafe(48)
        self._dev_key_file.write_text(generated, encoding="utf-8")
        try:
            os.chmod(self._dev_key_file, 0o600)
        except OSError:
            pass
        return generated


settings = Settings()
