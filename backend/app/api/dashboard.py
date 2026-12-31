"""Usage analytics dashboard and modular local model manager endpoints."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.db.database import get_db
from app.db.models import User
from app.services.local_translation_service import local_translation_service
from app.services.usage_analytics_service import usage_analytics_service

router = APIRouter(tags=["dashboard"])


@router.get("/dashboard/usage")
def get_usage_dashboard(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return usage_analytics_service.build_dashboard(db, user.id)


@router.get("/local-models")
def list_local_models(
    _user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    records = local_translation_service.sync_runtime_availability(db)
    return {
        "models": [
            {
                "id": r.id,
                "name": r.name,
                "model_type": r.model_type,
                "engine": r.engine,
                "source_language": r.source_language,
                "target_language": r.target_language,
                "size_mb": r.size_mb,
                "required_storage_mb": r.required_storage_mb,
                "description": r.description,
                "install_command": r.install_command,
                "status": r.status,
                "progress": r.progress,
            }
            for r in records
        ]
    }


@router.get("/local-models/{model_id}/install-info")
def get_local_model_install_info(
    model_id: str,
    _user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    info = local_translation_service.get_install_instructions(db, model_id)
    if not info:
        raise HTTPException(status_code=404, detail="Local model not found.")
    return info


@router.post("/local-models/refresh")
def refresh_local_models(
    _user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    records = local_translation_service.sync_runtime_availability(db)
    return {
        "installed_count": sum(1 for r in records if r.status == "installed"),
        "total_count": len(records),
    }
