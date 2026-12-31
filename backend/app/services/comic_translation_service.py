"""Complete 9-step comic OCR, translation, inpainting, rendering, and caching orchestrator."""

from __future__ import annotations

import json
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Dict, List, Optional

from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.logging_utils import logger
from app.db.models import Comic, ComicPage
from app.providers.base import TranslationBubbleInput
from app.services.ai_provider_manager import ai_provider_manager
from app.services.api_key_rotation_service import api_key_rotation_service
from app.services.glossary_service import glossary_service
from app.services.image_processing_service import image_processing_service
from app.services.local_translation_service import local_translation_service
from app.services.ocr_service import ocr_service
from app.services.text_rendering_service import text_rendering_service
from app.services.translation_cache_service import translation_cache_service
from app.services.usage_analytics_service import usage_analytics_service


@dataclass
class PageTranslationOutcome:
    success: bool
    page_id: str
    comic_id: str
    chapter_id: str
    source_language: str
    target_language: str
    cache_hit: bool = False
    cache_scope: str = "private"
    provider: Optional[str] = None
    model: Optional[str] = None
    ocr_engine: Optional[str] = None
    bubbles: List[Dict[str, Any]] = None  # type: ignore[assignment]
    original_image_url: str = ""
    translated_image_url: Optional[str] = None
    error_message: Optional[str] = None
    technical_error: Optional[str] = None
    attempts: List[Dict[str, Any]] = None  # type: ignore[assignment]

    def __post_init__(self) -> None:
        if self.bubbles is None:
            self.bubbles = []
        if self.attempts is None:
            self.attempts = []

    def to_dict(self) -> Dict[str, Any]:
        return {
            "success": self.success,
            "page_id": self.page_id,
            "comic_id": self.comic_id,
            "chapter_id": self.chapter_id,
            "source_language": self.source_language,
            "target_language": self.target_language,
            "cache_hit": self.cache_hit,
            "cache_scope": self.cache_scope,
            "provider": self.provider,
            "model": self.model,
            "ocr_engine": self.ocr_engine,
            "bubbles": self.bubbles,
            "original_image_url": self.original_image_url,
            "translated_image_url": self.translated_image_url,
            "error_message": self.error_message,
            "technical_error": self.technical_error,
            "attempts": self.attempts,
        }


class ComicTranslationService:
    def translate_page(
        self,
        db: Session,
        user_id: str,
        page_id: str,
        target_language: str = "en",
        source_language: str = "auto",
        mode: Optional[str] = None,
        preferred_provider: Optional[str] = None,
        ocr_engine: str = "auto",
        force_refresh: bool = False,
    ) -> PageTranslationOutcome:
        started = time.perf_counter()
        page = db.query(ComicPage).filter(ComicPage.id == page_id).first()
        if not page or not page.chapter or not page.chapter.comic:
            return PageTranslationOutcome(
                success=False,
                page_id=page_id,
                comic_id="",
                chapter_id="",
                source_language=source_language,
                target_language=target_language,
                error_message="Comic page could not be found.",
            )

        chapter = page.chapter
        comic: Comic = chapter.comic
        pref = ai_provider_manager.ensure_user_defaults(db, user_id)
        active_mode = (mode or pref.translation_mode or "auto").lower()

        # Check access to private creator comics
        if not comic.is_public and comic.creator_id and comic.creator_id != user_id:
            return PageTranslationOutcome(
                success=False,
                page_id=page.id,
                comic_id=comic.id,
                chapter_id=chapter.id,
                source_language=source_language,
                target_language=target_language,
                error_message="You do not have permission to access this private comic.",
            )

        # STEP 1: Check authorized translation cache first (saves cost!)
        if not force_refresh:
            cached = translation_cache_service.get_authorized(
                db=db,
                user_id=user_id,
                comic=comic,
                page=page,
                source_language=source_language,
                target_language=target_language,
            )
            if cached:
                meta = json.loads(cached.translation_metadata or "{}")
                bubbles = json.loads(cached.translated_text)
                usage_analytics_service.record_usage(
                    db=db,
                    user_id=user_id,
                    provider=meta.get("provider", "cache"),
                    model=meta.get("model"),
                    key_id=None,
                    status="cache_hit",
                    cache_hit=True,
                    translated_pages=1,
                    latency_ms=int((time.perf_counter() - started) * 1000),
                )
                return PageTranslationOutcome(
                    success=True,
                    page_id=page.id,
                    comic_id=comic.id,
                    chapter_id=chapter.id,
                    source_language=cached.source_language,
                    target_language=cached.target_language,
                    cache_hit=True,
                    cache_scope=cached.cache_scope,
                    provider=meta.get("provider"),
                    model=meta.get("model"),
                    ocr_engine=meta.get("ocr_engine"),
                    bubbles=bubbles,
                    original_image_url=page.image_url,
                    translated_image_url=cached.rendered_image_url,
                )

        # STEP 2–4: OCR extraction & reading-order grouping (uses OCRCache)
        try:
            ocr_bubbles, detected_lang, used_ocr_engine, _ocr_hit = ocr_service.extract_bubbles(
                db=db,
                page=page,
                language_hint=source_language,
                ocr_engine=ocr_engine or pref.ocr_engine,
            )
        except Exception as exc:
            logger.exception("OCR failed for page=%s", page.id)
            return PageTranslationOutcome(
                success=False,
                page_id=page.id,
                comic_id=comic.id,
                chapter_id=chapter.id,
                source_language=source_language,
                target_language=target_language,
                original_image_url=page.image_url,
                error_message="Could not extract text regions from this comic page.",
                technical_error=str(exc),
            )

        text_bubbles = [b for b in ocr_bubbles if b.text.strip()]
        if not text_bubbles:
            return PageTranslationOutcome(
                success=False,
                page_id=page.id,
                comic_id=comic.id,
                chapter_id=chapter.id,
                source_language=detected_lang,
                target_language=target_language,
                ocr_engine=used_ocr_engine,
                original_image_url=page.image_url,
                error_message=(
                    "No readable dialogue text was detected on this page. "
                    "For uploaded raw images, install PaddleOCR (`pip install paddleocr paddlepaddle`) or EasyOCR."
                ),
            )

        # Load glossary constraints & compact chapter context
        glossary_entries = glossary_service.get_prompt_constraints(db, comic.id)
        ctx_summary, prev_dialogue = glossary_service.get_chapter_context(db, comic.id, chapter.id)

        bubble_inputs = [
            TranslationBubbleInput(id=b.id, text=b.text, speaker_hint=b.speaker_hint)
            for b in text_bubbles
        ]

        # STEP 5: Batched translation via selected mode (A: Auto, B: My Keys, C: Local)
        provider_result = None
        key_used = None
        attempt_dicts: List[Dict[str, Any]] = []
        is_local = False

        if active_mode == "local":
            is_local = True
            try:
                provider_result = local_translation_service.translate(
                    bubble_inputs, detected_lang, target_language
                )
            except Exception as exc:
                usage_analytics_service.record_usage(
                    db=db,
                    user_id=user_id,
                    provider="local",
                    model=None,
                    key_id=None,
                    status="failed",
                    is_local=True,
                    error_code="LOCAL_UNAVAILABLE",
                )
                return PageTranslationOutcome(
                    success=False,
                    page_id=page.id,
                    comic_id=comic.id,
                    chapter_id=chapter.id,
                    source_language=detected_lang,
                    target_language=target_language,
                    ocr_engine=used_ocr_engine,
                    original_image_url=page.image_url,
                    error_message=str(exc),
                )
        else:
            # Mode A (auto) or Mode B (my_keys)
            rotation = api_key_rotation_service.execute_translation_with_rotation(
                db=db,
                user_id=user_id,
                bubbles=bubble_inputs,
                source_language=detected_lang,
                target_language=target_language,
                glossary=glossary_entries,
                context_summary=ctx_summary,
                previous_dialogue=prev_dialogue,
                preferred_provider_override=preferred_provider,
            )
            attempt_dicts = [
                {
                    "provider": a.provider,
                    "key_id": a.key_id,
                    "key_name": a.key_name,
                    "status": a.status,
                    "error_message": a.error_message,
                    "error_code": a.error_code,
                }
                for a in rotation.attempts
            ]
            if rotation.success and rotation.result:
                provider_result = rotation.result
                key_used = rotation.key_used
            elif active_mode == "auto" and pref.allow_local_fallback and settings.enable_local_fallback:
                supported, local_reason = local_translation_service.is_pair_supported(
                    detected_lang, target_language
                )
                if supported:
                    is_local = True
                    provider_result = local_translation_service.translate(
                        bubble_inputs, detected_lang, target_language
                    )
                else:
                    usage_analytics_service.record_usage(
                        db=db,
                        user_id=user_id,
                        provider=preferred_provider or pref.preferred_provider,
                        model=None,
                        key_id=None,
                        status="failed",
                        error_code="NO_ELIGIBLE_KEY",
                    )
                    return PageTranslationOutcome(
                        success=False,
                        page_id=page.id,
                        comic_id=comic.id,
                        chapter_id=chapter.id,
                        source_language=detected_lang,
                        target_language=target_language,
                        ocr_engine=used_ocr_engine,
                        original_image_url=page.image_url,
                        error_message=(
                            rotation.user_error
                            or "Your configured providers are currently unavailable. Add an API key in Settings → AI & Translation."
                        ),
                        technical_error=rotation.technical_error or local_reason,
                        attempts=attempt_dicts,
                    )
            else:
                usage_analytics_service.record_usage(
                    db=db,
                    user_id=user_id,
                    provider=preferred_provider or pref.preferred_provider,
                    model=None,
                    key_id=None,
                    status="failed",
                    error_code="MY_KEYS_UNAVAILABLE",
                )
                return PageTranslationOutcome(
                    success=False,
                    page_id=page.id,
                    comic_id=comic.id,
                    chapter_id=chapter.id,
                    source_language=detected_lang,
                    target_language=target_language,
                    ocr_engine=used_ocr_engine,
                    original_image_url=page.image_url,
                    error_message=rotation.user_error
                    or "Your configured providers are currently unavailable.",
                    technical_error=rotation.technical_error,
                    attempts=attempt_dicts,
                )

        # STEP 6: Merge OCR geometry with validated translations
        ocr_map = {b.id: b for b in text_bubbles}
        merged_bubbles: List[Dict[str, Any]] = []
        for tr in provider_result.translations:
            src_b = ocr_map[tr.id]
            merged_bubbles.append(
                {
                    "id": tr.id,
                    "original": tr.original,
                    "translated": tr.translated,
                    "character": tr.character,
                    "tone": tr.tone,
                    "bbox": src_b.bbox,
                }
            )

        # STEP 7–8: Background-aware text removal + Pillow translated text rendering
        cache_key = translation_cache_service.build_cache_key(
            comic_id=comic.id,
            chapter_id=chapter.id,
            page_id=page.id,
            image_hash=page.image_hash,
            source_language=detected_lang,
            target_language=target_language,
            glossary_version=comic.glossary_version,
            engine_version=f"{provider_result.provider}:{provider_result.model}",
        )
        rendered_filename = f"{cache_key[:24]}.png"
        rendered_path = settings.cache_dir / rendered_filename
        rendered_url = f"/static/cache/{rendered_filename}"

        try:
            img = image_processing_service.load_image(page.image_path)
            boxes = [b["bbox"] for b in merged_bubbles]
            cleaned, styles = image_processing_service.remove_text_regions(img, boxes)
            text_rendering_service.render_translated_page(
                cleaned_bgr_img=cleaned,
                bubbles=merged_bubbles,
                region_styles=styles,
                target_language=target_language,
                output_path=rendered_path,
            )
        except Exception as exc:
            logger.exception("Image rendering failed for page=%s", page.id)
            rendered_url = None

        # STEP 9: Save to authorized cache, update compact context memory, record usage
        entry = translation_cache_service.store(
            db=db,
            cache_key=cache_key,
            comic=comic,
            chapter_id=chapter.id,
            page=page,
            source_language=detected_lang,
            target_language=target_language,
            engine_version=f"{provider_result.provider}:{provider_result.model}",
            translated_bubbles=merged_bubbles,
            metadata={
                "provider": provider_result.provider,
                "model": provider_result.model,
                "ocr_engine": used_ocr_engine,
                "is_local": is_local,
                "input_tokens": provider_result.input_tokens,
                "output_tokens": provider_result.output_tokens,
            },
            rendered_image_path=str(rendered_path) if rendered_url else None,
            rendered_image_url=rendered_url,
            owner_user_id=user_id,
        )

        # Update compact chapter context memory (never sends whole chapter repeatedly!)
        glossary_service.update_chapter_context(
            db=db,
            comic_id=comic.id,
            chapter_id=chapter.id,
            new_lines=[f"{b['character']}: {b['translated']}" for b in merged_bubbles],
        )

        usage_analytics_service.record_usage(
            db=db,
            user_id=user_id,
            provider=provider_result.provider,
            model=provider_result.model,
            key_id=key_used.id if key_used else None,
            status="success",
            input_tokens=provider_result.input_tokens,
            output_tokens=provider_result.output_tokens,
            translated_pages=1,
            cache_hit=False,
            is_local=is_local,
            latency_ms=int((time.perf_counter() - started) * 1000),
        )

        return PageTranslationOutcome(
            success=True,
            page_id=page.id,
            comic_id=comic.id,
            chapter_id=chapter.id,
            source_language=detected_lang,
            target_language=target_language,
            cache_hit=False,
            cache_scope=entry.cache_scope,
            provider=provider_result.provider,
            model=provider_result.model,
            ocr_engine=used_ocr_engine,
            bubbles=merged_bubbles,
            original_image_url=page.image_url,
            translated_image_url=rendered_url,
            attempts=attempt_dicts,
        )


comic_translation_service = ComicTranslationService()
