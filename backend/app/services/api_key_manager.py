"""APIKeyManager: encrypted CRUD, strict user isolation, masking, reorder, and key health testing."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Dict, List, Optional, Tuple

from sqlalchemy.orm import Session

from app.core.logging_utils import logger
from app.core.security import get_key_cipher, mask_api_key, scrub_secrets
from app.db.models import UserAIProvider, UserAPIKey
from app.providers.registry import get_provider
from app.services.ai_provider_manager import ai_provider_manager
from app.services.quota_tracker import quota_tracker


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


class APIKeyManager:
    def _ensure_provider_row(self, db: Session, user_id: str, provider: str) -> UserAIProvider:
        # Validates provider is registered
        get_provider(provider)
        ai_provider_manager.ensure_user_defaults(db, user_id)
        row = (
            db.query(UserAIProvider)
            .filter(UserAIProvider.user_id == user_id, UserAIProvider.provider == provider.lower())
            .first()
        )
        if not row:
            row = UserAIProvider(user_id=user_id, provider=provider.lower(), is_enabled=True)
            db.add(row)
            db.flush()
        return row

    def list_keys(
        self, db: Session, user_id: str, provider: Optional[str] = None
    ) -> List[UserAPIKey]:
        q = (
            db.query(UserAPIKey)
            .join(UserAIProvider, UserAPIKey.provider_id == UserAIProvider.id)
            .filter(UserAPIKey.user_id == user_id)
        )
        if provider:
            q = q.filter(UserAIProvider.provider == provider.lower())
        return q.order_by(UserAIProvider.priority.asc(), UserAPIKey.priority.asc(), UserAPIKey.created_at.asc()).all()

    def get_key_owned(self, db: Session, user_id: str, key_id: str) -> Optional[UserAPIKey]:
        return (
            db.query(UserAPIKey)
            .filter(UserAPIKey.id == key_id, UserAPIKey.user_id == user_id)
            .first()
        )

    def create_key(
        self,
        db: Session,
        user_id: str,
        provider: str,
        key_name: str,
        raw_api_key: str,
        preferred_model: Optional[str] = None,
        project_group_label: Optional[str] = None,
        priority: Optional[int] = None,
        is_enabled: bool = True,
    ) -> UserAPIKey:
        cleaned_key = (raw_api_key or "").strip()
        if len(cleaned_key) < 8:
            raise ValueError("API key appears too short. Please enter a valid provider key.")

        provider_row = self._ensure_provider_row(db, user_id, provider)
        cipher = get_key_cipher()
        fp = cipher.fingerprint(cleaned_key)

        duplicate = (
            db.query(UserAPIKey)
            .filter(
                UserAPIKey.user_id == user_id,
                UserAPIKey.provider_id == provider_row.id,
                UserAPIKey.key_fingerprint == fp,
            )
            .first()
        )
        if duplicate:
            raise ValueError("This API key is already saved under your account for this provider.")

        quota_group = quota_tracker.get_or_create_group(
            db, user_id, provider_row.provider, fp, project_group_label
        )

        if priority is None:
            existing_count = (
                db.query(UserAPIKey)
                .filter(
                    UserAPIKey.user_id == user_id,
                    UserAPIKey.provider_id == provider_row.id,
                )
                .count()
            )
            priority = existing_count + 1

        record = UserAPIKey(
            user_id=user_id,
            provider_id=provider_row.id,
            quota_group_id=quota_group.id,
            key_name=key_name.strip()[:120],
            encrypted_key=cipher.encrypt(cleaned_key),
            key_fingerprint=fp,
            masked_key=mask_api_key(cleaned_key),
            preferred_model=preferred_model.strip() if preferred_model else None,
            project_group_label=project_group_label.strip()[:120] if project_group_label else None,
            priority=max(1, int(priority)),
            is_enabled=is_enabled,
            status="active" if is_enabled else "disabled",
        )
        db.add(record)
        db.commit()
        db.refresh(record)
        logger.info("Stored encrypted API key id=%s provider=%s user=%s", record.id, provider_row.provider, user_id)
        return record

    def update_key(
        self,
        db: Session,
        user_id: str,
        key_id: str,
        key_name: Optional[str] = None,
        raw_api_key: Optional[str] = None,
        preferred_model: Optional[str] = None,
        project_group_label: Optional[str] = None,
        priority: Optional[int] = None,
        is_enabled: Optional[bool] = None,
    ) -> Optional[UserAPIKey]:
        record = self.get_key_owned(db, user_id, key_id)
        if not record:
            return None

        if key_name is not None:
            record.key_name = key_name.strip()[:120]
        if preferred_model is not None:
            record.preferred_model = preferred_model.strip() or None
        if priority is not None:
            record.priority = max(1, int(priority))
        if project_group_label is not None:
            record.project_group_label = project_group_label.strip()[:120] or None
            qg = quota_tracker.get_or_create_group(
                db, user_id, record.provider_config.provider, record.key_fingerprint, record.project_group_label
            )
            record.quota_group_id = qg.id
        if raw_api_key is not None and raw_api_key.strip():
            cleaned = raw_api_key.strip()
            cipher = get_key_cipher()
            record.encrypted_key = cipher.encrypt(cleaned)
            record.key_fingerprint = cipher.fingerprint(cleaned)
            record.masked_key = mask_api_key(cleaned)
            record.status = "active" if (record.is_enabled if is_enabled is None else is_enabled) else "disabled"
            record.last_error = None
            record.last_error_code = None
            record.cooldown_until = None
            record.consecutive_failures = 0
            qg = quota_tracker.get_or_create_group(
                db, user_id, record.provider_config.provider, record.key_fingerprint, record.project_group_label
            )
            record.quota_group_id = qg.id
        if is_enabled is not None:
            record.is_enabled = is_enabled
            if not is_enabled:
                record.status = "disabled"
            elif record.status == "disabled":
                record.status = "active"

        db.commit()
        db.refresh(record)
        return record

    def delete_key(self, db: Session, user_id: str, key_id: str) -> bool:
        record = self.get_key_owned(db, user_id, key_id)
        if not record:
            return False
        db.delete(record)
        db.commit()
        logger.info("Deleted API key id=%s user=%s", key_id, user_id)
        return True

    def reorder_keys(self, db: Session, user_id: str, ordered_key_ids: List[str]) -> List[UserAPIKey]:
        owned = {k.id: k for k in self.list_keys(db, user_id)}
        # Group by provider so priorities stay clean 1..N per provider
        provider_counters: Dict[str, int] = {}
        for kid in ordered_key_ids:
            key = owned.get(kid)
            if not key:
                continue
            pid = key.provider_id
            provider_counters[pid] = provider_counters.get(pid, 0) + 1
            key.priority = provider_counters[pid]
        db.commit()
        return self.list_keys(db, user_id)

    def decrypt_key(self, record: UserAPIKey) -> str:
        """Decrypt strictly inside trusted backend memory."""
        return get_key_cipher().decrypt(record.encrypted_key)

    def test_saved_key(self, db: Session, user_id: str, key_id: str) -> Tuple[bool, str, Optional[str]]:
        record = self.get_key_owned(db, user_id, key_id)
        if not record:
            return False, "API key not found.", None

        provider = get_provider(record.provider_config.provider)
        try:
            raw_key = self.decrypt_key(record)
        except ValueError:
            record.status = "error"
            record.last_error = "Stored credential could not be decrypted. Please re-enter it."
            record.last_tested_at = _utcnow()
            db.commit()
            return False, record.last_error, "Encryption mismatch"

        ok, msg, classified = provider.validate_key(raw_key)
        record.last_tested_at = _utcnow()
        if ok:
            record.status = "active" if record.is_enabled else "disabled"
            record.last_error = None
            record.last_error_code = None
            record.cooldown_until = None
            record.consecutive_failures = 0
            quota_tracker.mark_group_healthy(db, record.quota_group)
            db.commit()
            return True, msg, None

        detail = scrub_secrets(classified.technical_detail) if classified else None
        record.last_error = msg
        record.last_error_code = classified.status_code if classified else None
        if classified and classified.mark_key_status:
            record.status = classified.mark_key_status
        db.commit()
        return False, msg, detail

    def test_unsaved_key(self, provider_id: str, raw_api_key: str) -> Tuple[bool, str, Optional[str]]:
        provider = get_provider(provider_id)
        ok, msg, classified = provider.validate_key(raw_api_key.strip())
        detail = scrub_secrets(classified.technical_detail) if classified else None
        return ok, msg, detail


api_key_manager = APIKeyManager()
