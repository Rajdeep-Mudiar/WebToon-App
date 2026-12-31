"""Project-aware API quota group tracker to prevent non-compliant quota bypass."""

from __future__ import annotations

import hashlib
from datetime import datetime, timedelta, timezone
from typing import Optional

from sqlalchemy.orm import Session

from app.db.models import APIQuotaGroup


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _as_utc(dt: Optional[datetime]) -> Optional[datetime]:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


class QuotaTracker:
    """Tracks quota status and cooldown windows at the project/quota-group level."""

    def build_project_fingerprint(
        self,
        user_id: str,
        provider: str,
        key_fingerprint: str,
        project_group_label: Optional[str] = None,
    ) -> str:
        """
        Compute a non-sensitive quota group fingerprint.
        If the user declares a shared project label (e.g. 'GCP Project A'),
        multiple keys in that project intentionally share ONE quota group.
        Otherwise each key defaults to its own isolated group.
        """
        if project_group_label and project_group_label.strip():
            raw = f"{user_id}:{provider}:project:{project_group_label.strip().lower()}"
        else:
            raw = f"{user_id}:{provider}:key:{key_fingerprint}"
        return hashlib.sha256(raw.encode("utf-8")).hexdigest()[:28]

    def get_or_create_group(
        self,
        db: Session,
        user_id: str,
        provider: str,
        key_fingerprint: str,
        project_group_label: Optional[str] = None,
    ) -> APIQuotaGroup:
        fp = self.build_project_fingerprint(user_id, provider, key_fingerprint, project_group_label)
        group = (
            db.query(APIQuotaGroup)
            .filter(
                APIQuotaGroup.provider == provider,
                APIQuotaGroup.project_fingerprint == fp,
            )
            .first()
        )
        if not group:
            label = (project_group_label or "Standalone Key Group").strip()[:120]
            group = APIQuotaGroup(
                provider=provider,
                project_fingerprint=fp,
                display_label=label,
                quota_status="available",
                last_checked_at=_utcnow(),
            )
            db.add(group)
            db.flush()
        return group

    def is_group_available(self, group: Optional[APIQuotaGroup]) -> bool:
        if group is None:
            return True
        now = _utcnow()
        cooldown = _as_utc(group.cooldown_until)
        daily_reset = _as_utc(group.daily_reset_at)
        if group.quota_status == "daily_exhausted":
            if daily_reset and now >= daily_reset:
                return True
            if cooldown and now >= cooldown:
                return True
            return False
        if group.quota_status == "rate_limited":
            if cooldown and now < cooldown:
                return False
            return True
        return True

    def mark_group_rate_limited(
        self,
        db: Session,
        group: Optional[APIQuotaGroup],
        cooldown_seconds: int,
        error_code: Optional[int] = 429,
    ) -> None:
        if not group:
            return
        now = _utcnow()
        group.quota_status = "rate_limited"
        group.cooldown_until = now + timedelta(seconds=max(5, cooldown_seconds))
        group.last_error_code = error_code
        group.last_checked_at = now
        db.flush()

    def mark_group_daily_exhausted(
        self,
        db: Session,
        group: Optional[APIQuotaGroup],
        cooldown_seconds: int = 3600 * 12,
        error_code: Optional[int] = 429,
    ) -> None:
        if not group:
            return
        now = _utcnow()
        # Next UTC midnight or configured cooldown, whichever is safer
        next_midnight = (now + timedelta(days=1)).replace(hour=0, minute=5, second=0, microsecond=0)
        cooldown_target = now + timedelta(seconds=max(300, cooldown_seconds))
        group.quota_status = "daily_exhausted"
        group.daily_reset_at = min(next_midnight, cooldown_target) if cooldown_seconds < 86400 else next_midnight
        group.cooldown_until = group.daily_reset_at
        group.last_error_code = error_code
        group.last_checked_at = now
        db.flush()

    def mark_group_healthy(self, db: Session, group: Optional[APIQuotaGroup]) -> None:
        if not group:
            return
        group.quota_status = "available"
        group.cooldown_until = None
        group.daily_reset_at = None
        group.last_error_code = None
        group.last_checked_at = _utcnow()
        db.flush()


quota_tracker = QuotaTracker()
