"""Provider-compliant intelligent API key rotation with exponential backoff + jitter."""

from __future__ import annotations

import random
import time
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Dict, List, Optional, Set, Tuple

from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.logging_utils import logger
from app.core.security import scrub_secrets
from app.db.models import UserAIProvider, UserAPIKey
from app.providers.base import (
    ClassifiedError,
    ProviderAPIError,
    ProviderTranslationResult,
    TranslationBubbleInput,
)
from app.providers.registry import get_provider
from app.services.ai_provider_manager import ai_provider_manager
from app.services.api_key_manager import api_key_manager
from app.services.quota_tracker import quota_tracker


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _as_utc(dt: Optional[datetime]) -> Optional[datetime]:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


@dataclass
class RotationAttempt:
    provider: str
    key_id: str
    key_name: str
    status: str  # success | failed | skipped
    error_message: Optional[str] = None
    error_code: Optional[int] = None


@dataclass
class RotationOutcome:
    success: bool
    result: Optional[ProviderTranslationResult] = None
    key_used: Optional[UserAPIKey] = None
    attempts: List[RotationAttempt] = None  # type: ignore[assignment]
    user_error: Optional[str] = None
    technical_error: Optional[str] = None

    def __post_init__(self) -> None:
        if self.attempts is None:
            self.attempts = []


class APIKeyRotationService:
    """
    Selects eligible keys strictly obeying:
    1. User preferred provider order
    2. Highest-priority enabled key per provider
    3. Project-aware quota groups (if a quota group is rate-limited/daily-exhausted,
       DO NOT rotate into another key sharing the same exhausted quota group!)
    4. Permanent invalid keys (401/403) are skipped until user updates them
    5. Controlled exponential backoff + jitter for transient 5xx / timeout errors
    """

    def __init__(self, sleep_fn=time.sleep) -> None:
        # Injectable sleep for deterministic fast unit tests
        self._sleep = sleep_fn

    def _is_key_eligible(
        self,
        key: UserAPIKey,
        respect_quota_groups: bool,
        exhausted_groups: Set[str],
    ) -> Tuple[bool, str]:
        if not key.is_enabled or key.status == "disabled":
            return False, "disabled"
        if key.status in ("invalid", "forbidden"):
            return False, f"key marked {key.status}"
        now = _utcnow()
        cooldown = _as_utc(key.cooldown_until)
        if cooldown and now < cooldown:
            return False, f"cooling down until {cooldown.isoformat()}"
        if key.status == "daily_exhausted" and cooldown and now < cooldown:
            return False, "daily quota exhausted"
        if respect_quota_groups and key.quota_group_id:
            if key.quota_group_id in exhausted_groups:
                return False, "quota group already exhausted during this request"
            if not quota_tracker.is_group_available(key.quota_group):
                return False, f"quota group {key.quota_group.quota_status}"
        return True, "eligible"

    def _resolve_model(
        self,
        provider_id: str,
        provider_cfg: UserAIProvider,
        key: UserAPIKey,
        raw_api_key: str,
    ) -> str:
        if key.preferred_model and key.preferred_model != "auto":
            return key.preferred_model
        if not provider_cfg.auto_select_model and provider_cfg.preferred_model and provider_cfg.preferred_model != "auto":
            return provider_cfg.preferred_model
        return get_provider(provider_id).resolve_auto_model(raw_api_key)

    def _record_failure(
        self,
        db: Session,
        key: UserAPIKey,
        err: ClassifiedError,
        exhausted_groups: Set[str],
    ) -> None:
        now = _utcnow()
        key.failure_count = (key.failure_count or 0) + 1
        key.consecutive_failures = (key.consecutive_failures or 0) + 1
        key.last_error = scrub_secrets(err.user_message)
        key.last_error_code = err.status_code

        if err.category == "unauthorized":
            key.status = "invalid"
        elif err.category == "forbidden":
            key.status = "forbidden"
        elif err.category == "daily_quota":
            key.status = "daily_exhausted"
            cooldown_secs = max(300, err.cooldown_seconds or 3600 * 12)
            key.cooldown_until = now + timedelta(seconds=cooldown_secs)
            quota_tracker.mark_group_daily_exhausted(db, key.quota_group, cooldown_secs, err.status_code)
            if key.quota_group_id:
                exhausted_groups.add(key.quota_group_id)
        elif err.category == "rate_limit":
            key.status = "rate_limited"
            jitter = random.uniform(1.0, 5.0)
            cooldown_secs = int(max(5, err.cooldown_seconds or 60) + jitter)
            key.cooldown_until = now + timedelta(seconds=cooldown_secs)
            quota_tracker.mark_group_rate_limited(db, key.quota_group, cooldown_secs, err.status_code)
            if key.quota_group_id:
                exhausted_groups.add(key.quota_group_id)
        elif err.category in ("server_error", "timeout", "network"):
            backoff = min(120, (2 ** min(key.consecutive_failures, 5)) * 5)
            key.cooldown_until = now + timedelta(seconds=backoff)
        elif err.mark_key_status:
            key.status = err.mark_key_status
        db.commit()

    def _record_success(self, db: Session, key: UserAPIKey) -> None:
        key.status = "active"
        key.last_used_at = _utcnow()
        key.last_error = None
        key.last_error_code = None
        key.cooldown_until = None
        key.consecutive_failures = 0
        key.success_count = (key.success_count or 0) + 1
        quota_tracker.mark_group_healthy(db, key.quota_group)
        db.commit()

    def execute_translation_with_rotation(
        self,
        db: Session,
        user_id: str,
        bubbles: List[TranslationBubbleInput],
        source_language: str,
        target_language: str,
        glossary: Optional[List[Dict[str, str]]] = None,
        context_summary: str = "",
        previous_dialogue: Optional[List[str]] = None,
        preferred_provider_override: Optional[str] = None,
        max_attempts: Optional[int] = None,
    ) -> RotationOutcome:
        pref = ai_provider_manager.ensure_user_defaults(db, user_id)
        provider_order = ai_provider_manager.get_provider_order(db, user_id)
        if preferred_provider_override and preferred_provider_override in provider_order:
            provider_order.remove(preferred_provider_override)
            provider_order.insert(0, preferred_provider_override)

        rotation_enabled = pref.rotation_enabled
        respect_groups = pref.respect_quota_groups
        attempt_budget = max_attempts or settings.max_rotation_attempts

        exhausted_groups: Set[str] = set()
        attempts: List[RotationAttempt] = []
        last_user_err = "No configured AI API keys are currently available."
        last_tech_err: Optional[str] = None
        total_tries = 0

        for pid in provider_order:
            if total_tries >= attempt_budget:
                break
            provider_cfg = (
                db.query(UserAIProvider)
                .filter(UserAIProvider.user_id == user_id, UserAIProvider.provider == pid)
                .first()
            )
            if not provider_cfg or not provider_cfg.is_enabled:
                continue

            keys = (
                db.query(UserAPIKey)
                .filter(
                    UserAPIKey.user_id == user_id,
                    UserAPIKey.provider_id == provider_cfg.id,
                )
                .order_by(UserAPIKey.priority.asc(), UserAPIKey.created_at.asc())
                .all()
            )
            if not keys:
                continue

            provider = get_provider(pid)
            for key in keys:
                if total_tries >= attempt_budget:
                    break
                eligible, reason = self._is_key_eligible(key, respect_groups, exhausted_groups)
                if not eligible:
                    attempts.append(
                        RotationAttempt(
                            provider=pid,
                            key_id=key.id,
                            key_name=key.key_name,
                            status="skipped",
                            error_message=reason,
                        )
                    )
                    continue

                total_tries += 1
                try:
                    raw_key = api_key_manager.decrypt_key(key)
                except ValueError as exc:
                    key.status = "error"
                    key.last_error = str(exc)
                    db.commit()
                    attempts.append(
                        RotationAttempt(pid, key.id, key.key_name, "failed", str(exc))
                    )
                    last_user_err = "A stored API key could not be decrypted. Please re-save it."
                    continue

                model = self._resolve_model(pid, provider_cfg, key, raw_key)

                # Controlled transient retry on the same key with exponential backoff + jitter
                for retry_idx in range(2):
                    key.requests_count = (key.requests_count or 0) + 1
                    db.commit()
                    try:
                        result = provider.translate(
                            api_key=raw_key,
                            model=model,
                            bubbles=bubbles,
                            source_language=source_language,
                            target_language=target_language,
                            glossary=glossary,
                            context_summary=context_summary,
                            previous_dialogue=previous_dialogue,
                        )
                        self._record_success(db, key)
                        attempts.append(RotationAttempt(pid, key.id, key.key_name, "success"))
                        logger.info(
                            "Translation succeeded provider=%s model=%s key=%s",
                            pid,
                            result.model,
                            key.id,
                        )
                        return RotationOutcome(
                            success=True,
                            result=result,
                            key_used=key,
                            attempts=attempts,
                        )
                    except ProviderAPIError as exc:
                        err = exc.classified
                        last_user_err = err.user_message
                        last_tech_err = scrub_secrets(err.technical_detail)
                        if err.retryable_same_key and retry_idx == 0:
                            delay = min(1.5, 0.25 * (2 ** retry_idx)) + random.uniform(0.05, 0.2)
                            self._sleep(delay)
                            continue
                        self._record_failure(db, key, err, exhausted_groups)
                        attempts.append(
                            RotationAttempt(
                                pid, key.id, key.key_name, "failed", err.user_message, err.status_code
                            )
                        )
                        # Bad request (400) should NOT blindly rotate across keys!
                        if err.category == "bad_request":
                            return RotationOutcome(
                                success=False,
                                attempts=attempts,
                                user_error=err.user_message,
                                technical_error=last_tech_err,
                            )
                        break
                    except ValueError as exc:
                        # Malformed/incomplete JSON from model
                        last_user_err = "The AI returned an incomplete or invalid translation format. Please retry."
                        last_tech_err = scrub_secrets(str(exc))
                        key.failure_count = (key.failure_count or 0) + 1
                        key.last_error = last_user_err
                        db.commit()
                        attempts.append(
                            RotationAttempt(pid, key.id, key.key_name, "failed", last_user_err)
                        )
                        break

                if not rotation_enabled:
                    return RotationOutcome(
                        success=False,
                        attempts=attempts,
                        user_error=last_user_err,
                        technical_error=last_tech_err,
                    )

        return RotationOutcome(
            success=False,
            attempts=attempts,
            user_error=last_user_err,
            technical_error=last_tech_err,
        )


api_key_rotation_service = APIKeyRotationService()
