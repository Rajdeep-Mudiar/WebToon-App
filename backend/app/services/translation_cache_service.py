"""Shared & permission-scoped translation cache with deterministic composite cache keys."""

from __future__ import annotations

import hashlib
import json
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Optional

from sqlalchemy.orm import Session

from app.core.config import settings
from app.db.models import Comic, ComicPage, TranslationCache


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _as_utc(dt: Optional[datetime]) -> Optional[datetime]:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


class TranslationCacheService:
    def build_cache_key(
        self,
        comic_id: str,
        chapter_id: str,
        page_id: str,
        image_hash: str,
        source_language: str,
        target_language: str,
        glossary_version: int,
        engine_version: str = "cloud-ai-v1",
        ocr_version: Optional[str] = None,
        render_version: Optional[str] = None,
    ) -> str:
        raw = "|".join(
            [
                comic_id,
                chapter_id,
                page_id,
                image_hash,
                source_language or "auto",
                target_language,
                ocr_version or settings.ocr_version,
                engine_version,
                str(glossary_version),
                render_version or settings.render_version,
            ]
        )
        return hashlib.sha256(raw.encode("utf-8")).hexdigest()

    def determine_cache_scope(self, comic: Comic) -> str:
        if comic.is_public and comic.allow_shared_cache:
            return "public"
        if comic.allow_shared_cache and not comic.is_public:
            return "creator_authorized"
        return "private"

    def is_authorized(
        self, entry: TranslationCache, user_id: str, comic: Comic
    ) -> bool:
        if entry.cache_scope == "public":
            return comic.is_public and comic.allow_shared_cache
        if entry.cache_scope == "creator_authorized":
            return comic.allow_shared_cache or comic.creator_id == user_id or entry.owner_user_id == user_id
        # Private cache is strictly isolated to its owner or the comic creator
        return entry.owner_user_id == user_id or comic.creator_id == user_id

    def get_authorized(
        self,
        db: Session,
        user_id: str,
        comic: Comic,
        page: ComicPage,
        source_language: str,
        target_language: str,
        cache_key: Optional[str] = None,
    ) -> Optional[TranslationCache]:
        now = _utcnow()
        candidates = []
        if cache_key:
            row = (
                db.query(TranslationCache)
                .filter(TranslationCache.cache_key == cache_key)
                .first()
            )
            if row:
                candidates.append(row)
        else:
            # Match current image hash + glossary version + target language
            q = (
                db.query(TranslationCache)
                .filter(
                    TranslationCache.page_id == page.id,
                    TranslationCache.image_hash == page.image_hash,
                    TranslationCache.target_language == target_language,
                    TranslationCache.glossary_version == comic.glossary_version,
                    TranslationCache.render_version == settings.render_version,
                )
                .order_by(TranslationCache.created_at.desc())
            )
            if source_language and source_language != "auto":
                q = q.filter(TranslationCache.source_language == source_language)
            candidates = q.all()

        for entry in candidates:
            exp = _as_utc(entry.expires_at)
            if exp and now > exp:
                continue
            if entry.image_hash != page.image_hash:
                continue
            if not self.is_authorized(entry, user_id, comic):
                continue
            entry.hit_count = (entry.hit_count or 0) + 1
            db.commit()
            return entry
        return None

    def store(
        self,
        db: Session,
        cache_key: str,
        comic: Comic,
        chapter_id: str,
        page: ComicPage,
        source_language: str,
        target_language: str,
        engine_version: str,
        translated_bubbles: list[Dict[str, Any]],
        metadata: Dict[str, Any],
        rendered_image_path: Optional[str],
        rendered_image_url: Optional[str],
        owner_user_id: str,
    ) -> TranslationCache:
        # Never cache incomplete or empty translations
        if not translated_bubbles or any(
            not str(b.get("translated", "")).strip() for b in translated_bubbles
        ):
            raise ValueError("Refusing to cache incomplete or empty translation.")

        scope = self.determine_cache_scope(comic)
        existing = (
            db.query(TranslationCache)
            .filter(TranslationCache.cache_key == cache_key)
            .first()
        )
        expires = _utcnow() + timedelta(days=settings.default_cache_ttl_days)
        if existing:
            existing.translated_text = json.dumps(translated_bubbles, ensure_ascii=False)
            existing.translation_metadata = json.dumps(metadata, ensure_ascii=False)
            existing.rendered_image_path = rendered_image_path
            existing.rendered_image_url = rendered_image_url
            existing.cache_scope = scope
            existing.expires_at = expires
            db.commit()
            db.refresh(existing)
            return existing

        entry = TranslationCache(
            cache_key=cache_key,
            comic_id=comic.id,
            chapter_id=chapter_id,
            page_id=page.id,
            image_hash=page.image_hash,
            source_language=source_language,
            target_language=target_language,
            ocr_version=settings.ocr_version,
            engine_version=engine_version,
            glossary_version=comic.glossary_version,
            render_version=settings.render_version,
            translated_text=json.dumps(translated_bubbles, ensure_ascii=False),
            translation_metadata=json.dumps(metadata, ensure_ascii=False),
            rendered_image_path=rendered_image_path,
            rendered_image_url=rendered_image_url,
            cache_scope=scope,
            owner_user_id=owner_user_id,
            expires_at=expires,
        )
        db.add(entry)
        db.commit()
        db.refresh(entry)
        return entry

    def invalidate_for_comic(self, db: Session, comic_id: str) -> int:
        deleted = (
            db.query(TranslationCache)
            .filter(TranslationCache.comic_id == comic_id)
            .delete()
        )
        db.commit()
        return int(deleted)


translation_cache_service = TranslationCacheService()
