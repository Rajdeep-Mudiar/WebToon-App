"""Comic glossary & compact chapter-level context memory service."""

from __future__ import annotations

import json
from typing import Dict, List, Optional, Tuple

from sqlalchemy.orm import Session

from app.db.models import Comic, ComicContextMemory, ComicGlossary


class GlossaryService:
    def list_entries(self, db: Session, comic_id: str) -> List[ComicGlossary]:
        return (
            db.query(ComicGlossary)
            .filter(ComicGlossary.comic_id == comic_id)
            .order_by(ComicGlossary.term_type.asc(), ComicGlossary.original_term.asc())
            .all()
        )

    def get_prompt_constraints(self, db: Session, comic_id: str) -> List[Dict[str, str]]:
        return [
            {
                "original_term": g.original_term,
                "translated_term": g.translated_term,
                "term_type": g.term_type,
                "description": g.description,
            }
            for g in self.list_entries(db, comic_id)
        ]

    def upsert_entry(
        self,
        db: Session,
        comic_id: str,
        original_term: str,
        translated_term: str,
        term_type: str = "character",
        description: str = "",
        created_by: Optional[str] = None,
    ) -> ComicGlossary:
        comic = db.query(Comic).filter(Comic.id == comic_id).first()
        if not comic:
            raise KeyError("Comic not found.")

        existing = (
            db.query(ComicGlossary)
            .filter(
                ComicGlossary.comic_id == comic_id,
                ComicGlossary.original_term == original_term.strip(),
            )
            .first()
        )
        if existing:
            existing.translated_term = translated_term.strip()
            existing.term_type = term_type.strip() or "term"
            existing.description = description.strip()
            existing.version = (existing.version or 1) + 1
            entry = existing
        else:
            entry = ComicGlossary(
                comic_id=comic_id,
                original_term=original_term.strip(),
                translated_term=translated_term.strip(),
                term_type=term_type.strip() or "term",
                description=description.strip(),
                created_by=created_by,
                version=1,
            )
            db.add(entry)

        # Bump comic glossary version so stale cached translations automatically invalidate
        comic.glossary_version = (comic.glossary_version or 1) + 1
        db.commit()
        db.refresh(entry)
        return entry

    def delete_entry(self, db: Session, comic_id: str, entry_id: str) -> bool:
        entry = (
            db.query(ComicGlossary)
            .filter(ComicGlossary.id == entry_id, ComicGlossary.comic_id == comic_id)
            .first()
        )
        if not entry:
            return False
        comic = db.query(Comic).filter(Comic.id == comic_id).first()
        db.delete(entry)
        if comic:
            comic.glossary_version = (comic.glossary_version or 1) + 1
        db.commit()
        return True

    def get_chapter_context(
        self, db: Session, comic_id: str, chapter_id: str
    ) -> Tuple[str, List[str]]:
        ctx = (
            db.query(ComicContextMemory)
            .filter(
                ComicContextMemory.comic_id == comic_id,
                ComicContextMemory.chapter_id == chapter_id,
            )
            .first()
        )
        if not ctx:
            return "", []
        try:
            recent = json.loads(ctx.recent_dialogue_json or "[]")
        except json.JSONDecodeError:
            recent = []
        return ctx.summary or "", list(recent)[-8:]

    def update_chapter_context(
        self,
        db: Session,
        comic_id: str,
        chapter_id: str,
        new_lines: List[str],
        summary_hint: Optional[str] = None,
    ) -> None:
        ctx = (
            db.query(ComicContextMemory)
            .filter(
                ComicContextMemory.comic_id == comic_id,
                ComicContextMemory.chapter_id == chapter_id,
            )
            .first()
        )
        if not ctx:
            ctx = ComicContextMemory(comic_id=comic_id, chapter_id=chapter_id)
            db.add(ctx)
        try:
            recent = json.loads(ctx.recent_dialogue_json or "[]")
        except json.JSONDecodeError:
            recent = []
        merged = (list(recent) + [ln for ln in new_lines if ln.strip()])[-12:]
        ctx.recent_dialogue_json = json.dumps(merged, ensure_ascii=False)
        if summary_hint:
            ctx.summary = summary_hint[:600]
        db.commit()


glossary_service = GlossaryService()
