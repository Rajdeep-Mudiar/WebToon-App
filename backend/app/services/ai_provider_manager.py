"""AIProviderManager: central facade over registered providers and user provider configs."""

from __future__ import annotations

import json
from typing import Any, Dict, List, Optional

from sqlalchemy.orm import Session

from app.core.security import get_key_cipher
from app.db.models import UserAIProvider, UserAPIKey, UserTranslationPreference
from app.providers.base import ProviderModelInfo, UsageInfoResult
from app.providers.registry import get_provider, list_registered_providers


class AIProviderManager:
    def list_provider_catalog(self) -> List[Dict[str, Any]]:
        return [
            {
                "id": p.provider_id,
                "display_name": p.display_name,
                "description": p.description,
                "docs_url": p.docs_url,
                "key_prefix_hint": p.key_prefix_hint,
            }
            for p in list_registered_providers()
        ]

    def ensure_user_defaults(self, db: Session, user_id: str) -> UserTranslationPreference:
        pref = (
            db.query(UserTranslationPreference)
            .filter(UserTranslationPreference.user_id == user_id)
            .first()
        )
        if not pref:
            pref = UserTranslationPreference(user_id=user_id)
            db.add(pref)

        existing = {
            row.provider: row
            for row in db.query(UserAIProvider)
            .filter(UserAIProvider.user_id == user_id)
            .all()
        }
        for idx, p in enumerate(list_registered_providers(), start=1):
            if p.provider_id not in existing:
                db.add(
                    UserAIProvider(
                        user_id=user_id,
                        provider=p.provider_id,
                        preferred_model="auto",
                        auto_select_model=True,
                        is_enabled=True,
                        priority=idx,
                    )
                )
        db.commit()
        db.refresh(pref)
        return pref

    def get_provider_order(self, db: Session, user_id: str) -> List[str]:
        pref = self.ensure_user_defaults(db, user_id)
        try:
            configured = json.loads(pref.provider_order_json or "[]")
        except json.JSONDecodeError:
            configured = []
        registered_ids = [p.provider_id for p in list_registered_providers()]
        ordered: List[str] = []
        if pref.preferred_provider in registered_ids:
            ordered.append(pref.preferred_provider)
        for pid in configured:
            if pid in registered_ids and pid not in ordered:
                ordered.append(pid)
        for pid in registered_ids:
            if pid not in ordered:
                ordered.append(pid)
        return ordered

    def list_models_for_user(
        self, db: Session, user_id: str, provider_id: str
    ) -> List[ProviderModelInfo]:
        provider = get_provider(provider_id)
        user_provider = (
            db.query(UserAIProvider)
            .filter(
                UserAIProvider.user_id == user_id,
                UserAIProvider.provider == provider_id,
            )
            .first()
        )
        api_key: Optional[str] = None
        if user_provider:
            active_key = (
                db.query(UserAPIKey)
                .filter(
                    UserAPIKey.user_id == user_id,
                    UserAPIKey.provider_id == user_provider.id,
                    UserAPIKey.is_enabled.is_(True),
                    UserAPIKey.status.notin_(["invalid", "forbidden"]),
                )
                .order_by(UserAPIKey.priority.asc())
                .first()
            )
            if active_key:
                try:
                    api_key = get_key_cipher().decrypt(active_key.encrypted_key)
                except ValueError:
                    api_key = None
        return provider.list_models(api_key)

    def get_key_usage_info(self, provider_id: str, api_key: str) -> UsageInfoResult:
        return get_provider(provider_id).get_usage_information(api_key)


ai_provider_manager = AIProviderManager()
