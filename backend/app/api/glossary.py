"""Comic glossary & chapter context memory endpoints."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.db.database import get_db
from app.db.models import User
from app.schemas import GlossaryEntryRequest
from app.services.glossary_service import glossary_service

router = APIRouter(prefix="/comics/{comic_id}/glossary", tags=["glossary"])


@router.get("")
def list_glossary(
    comic_id: str,
    _user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    entries = glossary_service.list_entries(db, comic_id)
    return {
        "entries": [
            {
                "id": e.id,
                "comic_id": e.comic_id,
                "original_term": e.original_term,
                "translated_term": e.translated_term,
                "term_type": e.term_type,
                "description": e.description,
                "version": e.version,
                "updated_at": e.updated_at.isoformat() if e.updated_at else None,
            }
            for e in entries
        ]
    }


@router.post("")
def upsert_glossary_entry(
    comic_id: str,
    payload: GlossaryEntryRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        e = glossary_service.upsert_entry(
            db=db,
            comic_id=comic_id,
            original_term=payload.original_term,
            translated_term=payload.translated_term,
            term_type=payload.term_type,
            description=payload.description,
            created_by=user.id,
        )
    except KeyError:
        raise HTTPException(status_code=404, detail="Comic not found.")
    return {
        "entry": {
            "id": e.id,
            "comic_id": e.comic_id,
            "original_term": e.original_term,
            "translated_term": e.translated_term,
            "term_type": e.term_type,
            "description": e.description,
            "version": e.version,
        }
    }


@router.delete("/{entry_id}")
def delete_glossary_entry(
    comic_id: str,
    entry_id: str,
    _user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ok = glossary_service.delete_entry(db, comic_id, entry_id)
    if not ok:
        raise HTTPException(status_code=404, detail="Glossary entry not found.")
    return {"deleted": True, "id": entry_id}
