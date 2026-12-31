"""Settings -> AI & Translation: provider configs, encrypted multi-key management, reorder, test, preferences."""

from __future__ import annotations

import json
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.db.database import get_db
from app.db.models import User, UserAIProvider, UserAPIKey
from app.providers.registry import get_provider
from app.schemas import (
    CreateAPIKeyRequest,
    PreferencesUpdateRequest,
    ProviderUpdateRequest,
    ReorderKeysRequest,
    TestUnsavedKeyRequest,
    UpdateAPIKeyRequest,
)
from app.services.ai_provider_manager import ai_provider_manager
from app.services.api_key_manager import api_key_manager
from app.services.ocr_service import ocr_service

router = APIRouter(prefix="/ai", tags=["ai-settings"])


def _serialize_key(k: UserAPIKey) -> dict:
    # NEVER return encrypted_key or plaintext API key!
    return {
        "id": k.id,
        "provider": k.provider_config.provider,
        "provider_id": k.provider_id,
        "key_name": k.key_name,
        "masked_key": k.masked_key,
        "preferred_model": k.preferred_model,
        "project_group_label": k.project_group_label,
        "quota_group_status": k.quota_group.quota_status if k.quota_group else "unknown",
        "priority": k.priority,
        "is_enabled": k.is_enabled,
        "status": k.status,
        "last_used_at": k.last_used_at.isoformat() if k.last_used_at else None,
        "last_tested_at": k.last_tested_at.isoformat() if k.last_tested_at else None,
        "last_error": k.last_error,
        "last_error_code": k.last_error_code,
        "cooldown_until": k.cooldown_until.isoformat() if k.cooldown_until else None,
        "requests_count": k.requests_count,
        "success_count": k.success_count,
        "failure_count": k.failure_count,
        "created_at": k.created_at.isoformat() if k.created_at else None,
    }


@router.get("/providers")
def list_providers(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ai_provider_manager.ensure_user_defaults(db, user.id)
    catalog = {p["id"]: p for p in ai_provider_manager.list_provider_catalog()}
    rows = (
        db.query(UserAIProvider)
        .filter(UserAIProvider.user_id == user.id)
        .order_by(UserAIProvider.priority.asc())
        .all()
    )
    items = []
    for row in rows:
        meta = catalog.get(row.provider, {})
        key_count = len(row.api_keys)
        active_count = sum(1 for k in row.api_keys if k.is_enabled and k.status == "active")
        items.append(
            {
                "id": row.provider,
                "config_id": row.id,
                "display_name": meta.get("display_name", row.provider.title()),
                "description": meta.get("description", ""),
                "docs_url": meta.get("docs_url", ""),
                "key_prefix_hint": meta.get("key_prefix_hint", ""),
                "preferred_model": row.preferred_model,
                "auto_select_model": row.auto_select_model,
                "is_enabled": row.is_enabled,
                "priority": row.priority,
                "key_count": key_count,
                "active_key_count": active_count,
            }
        )
    return {"providers": items}


@router.patch("/providers/{provider_id}")
def update_provider(
    provider_id: str,
    payload: ProviderUpdateRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ai_provider_manager.ensure_user_defaults(db, user.id)
    row = (
        db.query(UserAIProvider)
        .filter(UserAIProvider.user_id == user.id, UserAIProvider.provider == provider_id.lower())
        .first()
    )
    if not row:
        raise HTTPException(status_code=404, detail="Provider not found.")
    if payload.preferred_model is not None:
        row.preferred_model = payload.preferred_model
    if payload.auto_select_model is not None:
        row.auto_select_model = payload.auto_select_model
    if payload.is_enabled is not None:
        row.is_enabled = payload.is_enabled
    if payload.priority is not None:
        row.priority = payload.priority
    db.commit()
    db.refresh(row)
    return {
        "provider": {
            "id": row.provider,
            "preferred_model": row.preferred_model,
            "auto_select_model": row.auto_select_model,
            "is_enabled": row.is_enabled,
            "priority": row.priority,
        }
    }


@router.get("/providers/{provider_id}/models")
def list_provider_models(
    provider_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        models = ai_provider_manager.list_models_for_user(db, user.id, provider_id)
    except KeyError:
        raise HTTPException(status_code=404, detail="Unsupported provider.")
    return {
        "provider": provider_id,
        "models": [
            {
                "id": m.id,
                "display_name": m.display_name,
                "description": m.description,
                "context_window": m.context_window,
                "supports_vision": m.supports_vision,
                "supports_json": m.supports_json,
                "free_tier_note": m.free_tier_note,
                "is_recommended": m.is_recommended,
                "is_deprecated": m.is_deprecated,
            }
            for m in models
        ],
    }


@router.get("/keys")
def list_keys(
    provider: Optional[str] = Query(None),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    keys = api_key_manager.list_keys(db, user.id, provider)
    return {"keys": [_serialize_key(k) for k in keys]}


@router.post("/keys", status_code=status.HTTP_201_CREATED)
def create_key(
    payload: CreateAPIKeyRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        record = api_key_manager.create_key(
            db=db,
            user_id=user.id,
            provider=payload.provider,
            key_name=payload.key_name,
            raw_api_key=payload.api_key,
            preferred_model=payload.preferred_model,
            project_group_label=payload.project_group_label,
            priority=payload.priority,
            is_enabled=payload.is_enabled,
        )
    except KeyError:
        raise HTTPException(status_code=400, detail=f"Unsupported AI provider: {payload.provider}")
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    return {"key": _serialize_key(record)}


@router.patch("/keys/{key_id}")
def update_key(
    key_id: str,
    payload: UpdateAPIKeyRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    record = api_key_manager.update_key(
        db=db,
        user_id=user.id,
        key_id=key_id,
        key_name=payload.key_name,
        raw_api_key=payload.api_key,
        preferred_model=payload.preferred_model,
        project_group_label=payload.project_group_label,
        priority=payload.priority,
        is_enabled=payload.is_enabled,
    )
    if not record:
        raise HTTPException(status_code=404, detail="API key not found.")
    return {"key": _serialize_key(record)}


@router.delete("/keys/{key_id}")
def delete_key(
    key_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    deleted = api_key_manager.delete_key(db, user.id, key_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="API key not found.")
    return {"deleted": True, "id": key_id}


@router.post("/keys/reorder")
def reorder_keys(
    payload: ReorderKeysRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    updated = api_key_manager.reorder_keys(db, user.id, payload.ordered_key_ids)
    return {"keys": [_serialize_key(k) for k in updated]}


@router.post("/keys/test")
def test_unsaved_key(
    payload: TestUnsavedKeyRequest,
    _user: User = Depends(get_current_user),
):
    try:
        ok, msg, detail = api_key_manager.test_unsaved_key(payload.provider, payload.api_key)
    except KeyError:
        raise HTTPException(status_code=400, detail=f"Unsupported provider: {payload.provider}")
    return {"ok": ok, "message": msg, "technical_detail": detail}


@router.post("/keys/{key_id}/test")
def test_saved_key(
    key_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ok, msg, detail = api_key_manager.test_saved_key(db, user.id, key_id)
    key = api_key_manager.get_key_owned(db, user.id, key_id)
    if not key:
        raise HTTPException(status_code=404, detail="API key not found.")
    return {
        "ok": ok,
        "message": msg,
        "technical_detail": detail,
        "key": _serialize_key(key),
    }


@router.get("/keys/{key_id}/usage")
def get_key_usage(
    key_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    key = api_key_manager.get_key_owned(db, user.id, key_id)
    if not key:
        raise HTTPException(status_code=404, detail="API key not found.")
    try:
        raw = api_key_manager.decrypt_key(key)
        info = get_provider(key.provider_config.provider).get_usage_information(raw)
        return {
            "status": info.status,
            "message": info.message,
            "limit": info.limit,
            "usage": info.usage,
            "remaining": info.remaining,
            "details": info.details,
        }
    except Exception:
        return {"status": "unavailable", "message": "Quota information unavailable."}


@router.get("/preferences")
def get_preferences(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    pref = ai_provider_manager.ensure_user_defaults(db, user.id)
    return {
        "preferences": {
            "preferred_provider": pref.preferred_provider,
            "provider_order": json.loads(pref.provider_order_json or '["gemini","openrouter","groq"]'),
            "translation_mode": pref.translation_mode,
            "source_language": pref.source_language,
            "target_language": pref.target_language,
            "display_mode": pref.display_mode,
            "ocr_engine": pref.ocr_engine,
            "auto_translate_next": pref.auto_translate_next,
            "rotation_enabled": pref.rotation_enabled,
            "respect_quota_groups": pref.respect_quota_groups,
            "allow_local_fallback": pref.allow_local_fallback,
        },
        "ocr_engines_available": ocr_service.available_engines(),
    }


@router.patch("/preferences")
def update_preferences(
    payload: PreferencesUpdateRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    pref = ai_provider_manager.ensure_user_defaults(db, user.id)
    if payload.preferred_provider is not None:
        pref.preferred_provider = payload.preferred_provider.lower()
    if payload.provider_order is not None:
        pref.provider_order_json = json.dumps(payload.provider_order)
    if payload.translation_mode is not None:
        pref.translation_mode = payload.translation_mode
    if payload.source_language is not None:
        pref.source_language = payload.source_language
    if payload.target_language is not None:
        pref.target_language = payload.target_language
    if payload.display_mode is not None:
        pref.display_mode = payload.display_mode
    if payload.ocr_engine is not None:
        pref.ocr_engine = payload.ocr_engine
    if payload.auto_translate_next is not None:
        pref.auto_translate_next = payload.auto_translate_next
    if payload.rotation_enabled is not None:
        pref.rotation_enabled = payload.rotation_enabled
    if payload.respect_quota_groups is not None:
        pref.respect_quota_groups = payload.respect_quota_groups
    if payload.allow_local_fallback is not None:
        pref.allow_local_fallback = payload.allow_local_fallback
    db.commit()
    db.refresh(pref)
    return {
        "preferences": {
            "preferred_provider": pref.preferred_provider,
            "provider_order": json.loads(pref.provider_order_json or '["gemini","openrouter","groq"]'),
            "translation_mode": pref.translation_mode,
            "source_language": pref.source_language,
            "target_language": pref.target_language,
            "display_mode": pref.display_mode,
            "ocr_engine": pref.ocr_engine,
            "auto_translate_next": pref.auto_translate_next,
            "rotation_enabled": pref.rotation_enabled,
            "respect_quota_groups": pref.respect_quota_groups,
            "allow_local_fallback": pref.allow_local_fallback,
        }
    }
