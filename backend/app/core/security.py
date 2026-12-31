"""Security helpers: password hashing, JWT tokens, API key encryption & masking."""

from __future__ import annotations

import base64
import hashlib
import hmac
import re
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Optional

import bcrypt
import jwt
from cryptography.fernet import Fernet, InvalidToken

from app.core.config import settings

# Patterns used to scrub any accidentally echoed secret keys from logs/errors
_SECRET_PATTERNS = [
    re.compile(r"AIza[0-9A-Za-z_\-]{20,}"),
    re.compile(r"sk-or-v1-[0-9A-Za-z_\-]{16,}"),
    re.compile(r"sk-[0-9A-Za-z_\-]{16,}"),
    re.compile(r"gsk_[0-9A-Za-z_\-]{16,}"),
    re.compile(r"Bearer\s+[0-9A-Za-z_\-\.]{16,}", re.IGNORECASE),
]


def hash_password(password: str) -> str:
    salt = bcrypt.gensalt(rounds=12)
    return bcrypt.hashpw(password.encode("utf-8"), salt).decode("utf-8")


def verify_password(plain_password: str, password_hash: str) -> bool:
    try:
        return bcrypt.checkpw(
            plain_password.encode("utf-8"), password_hash.encode("utf-8")
        )
    except (ValueError, TypeError):
        return False


def create_access_token(
    subject: str,
    email: str,
    role: str = "reader",
    expires_minutes: Optional[int] = None,
) -> str:
    now = datetime.now(timezone.utc)
    expire = now + timedelta(minutes=expires_minutes or settings.jwt_expire_minutes)
    payload: Dict[str, Any] = {
        "sub": subject,
        "email": email,
        "role": role,
        "iat": int(now.timestamp()),
        "exp": int(expire.timestamp()),
    }
    return jwt.encode(payload, settings.jwt_secret_key, algorithm=settings.jwt_algorithm)


def decode_access_token(token: str) -> Optional[Dict[str, Any]]:
    try:
        return jwt.decode(
            token, settings.jwt_secret_key, algorithms=[settings.jwt_algorithm]
        )
    except jwt.PyJWTError:
        return None


class KeyCipher:
    """Encrypts/decrypts user AI API keys using Fernet (AES-128-CBC + HMAC-SHA256)."""

    def __init__(self, key_material: Optional[str] = None) -> None:
        raw_material = key_material or settings.resolve_encryption_key_material()
        self._raw_secret = raw_material.encode("utf-8")
        try:
            # Accept a valid pre-generated Fernet key directly
            self._fernet = Fernet(self._raw_secret)
        except (ValueError, TypeError):
            derived = base64.urlsafe_b64encode(hashlib.sha256(self._raw_secret).digest())
            self._fernet = Fernet(derived)

    def encrypt(self, plaintext: str) -> str:
        if not plaintext or not plaintext.strip():
            raise ValueError("API key cannot be empty.")
        token = self._fernet.encrypt(plaintext.strip().encode("utf-8"))
        return token.decode("utf-8")

    def decrypt(self, ciphertext: str) -> str:
        try:
            return self._fernet.decrypt(ciphertext.encode("utf-8")).decode("utf-8")
        except InvalidToken as exc:
            raise ValueError("Stored API key could not be decrypted.") from exc

    def fingerprint(self, api_key: str) -> str:
        """Deterministic non-reversible HMAC fingerprint for duplicate/quota tracking."""
        return hmac.new(
            self._raw_secret, api_key.strip().encode("utf-8"), hashlib.sha256
        ).hexdigest()[:24]


_cipher_singleton: Optional[KeyCipher] = None


def get_key_cipher() -> KeyCipher:
    global _cipher_singleton
    if _cipher_singleton is None:
        _cipher_singleton = KeyCipher()
    return _cipher_singleton


def reset_key_cipher_cache() -> None:
    """Used by tests when rotating ENCRYPTION_MASTER_KEY."""
    global _cipher_singleton
    _cipher_singleton = None


def mask_api_key(api_key: str) -> str:
    """Return safe display form such as `AIzaSy***************82X`."""
    cleaned = (api_key or "").strip()
    if len(cleaned) <= 8:
        return "*" * max(4, len(cleaned))
    prefix_len = 6 if len(cleaned) >= 16 else 3
    suffix_len = 3 if len(cleaned) >= 12 else 2
    stars = "*" * min(15, max(6, len(cleaned) - prefix_len - suffix_len))
    return f"{cleaned[:prefix_len]}{stars}{cleaned[-suffix_len:]}"


def scrub_secrets(text: str) -> str:
    """Remove anything that looks like an API key or Bearer token from text/logs."""
    if not text:
        return ""
    sanitized = str(text)
    for pattern in _SECRET_PATTERNS:
        sanitized = pattern.sub("[REDACTED_SECRET]", sanitized)
    return sanitized
