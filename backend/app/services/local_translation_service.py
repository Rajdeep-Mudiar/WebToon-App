"""Modular offline local OCR & translation model registry and Argos/OPUS-MT runner."""

from __future__ import annotations

import importlib.util
from typing import Dict, List, Optional, Tuple

from sqlalchemy.orm import Session

from app.db.models import LocalModelRecord
from app.providers.base import (
    ProviderTranslationResult,
    TranslationBubbleInput,
    TranslationBubbleOutput,
)

# Catalog of supported modular local models (never downloaded automatically without user consent)
DEFAULT_LOCAL_MODEL_CATALOG: List[Dict[str, object]] = [
    {
        "id": "paddleocr-multilingual",
        "name": "PaddleOCR (JP/KR/ZH/EN)",
        "model_type": "ocr",
        "engine": "paddleocr",
        "source_language": "auto",
        "target_language": "text",
        "size_mb": 190,
        "required_storage_mb": 420,
        "description": "High-accuracy comic text detection & OCR for Japanese, Korean, Chinese, and English.",
        "install_command": "pip install paddleocr paddlepaddle",
    },
    {
        "id": "easyocr-cjk",
        "name": "EasyOCR Manga Pack",
        "model_type": "ocr",
        "engine": "easyocr",
        "source_language": "auto",
        "target_language": "text",
        "size_mb": 260,
        "required_storage_mb": 600,
        "description": "Lightweight PyTorch OCR fallback supporting Japanese, Korean, and Chinese scripts.",
        "install_command": "pip install easyocr",
    },
    {
        "id": "argos-ja-en",
        "name": "Argos Translate: JA → EN",
        "model_type": "translation",
        "engine": "argostranslate",
        "source_language": "ja",
        "target_language": "en",
        "size_mb": 115,
        "required_storage_mb": 240,
        "description": "Offline Japanese to English neural machine translation (no API key required).",
        "install_command": "pip install argostranslate",
    },
    {
        "id": "argos-ko-en",
        "name": "Argos Translate: KO → EN",
        "model_type": "translation",
        "engine": "argostranslate",
        "source_language": "ko",
        "target_language": "en",
        "size_mb": 110,
        "required_storage_mb": 230,
        "description": "Offline Korean to English translation for manhwa dialogue.",
        "install_command": "pip install argostranslate",
    },
    {
        "id": "argos-zh-en",
        "name": "Argos Translate: ZH → EN",
        "model_type": "translation",
        "engine": "argostranslate",
        "source_language": "zh",
        "target_language": "en",
        "size_mb": 108,
        "required_storage_mb": 225,
        "description": "Offline Chinese to English translation for manhua dialogue.",
        "install_command": "pip install argostranslate",
    },
    {
        "id": "opus-mt-en-hi",
        "name": "OPUS-MT: EN → HI (Hindi)",
        "model_type": "translation",
        "engine": "opus_mt",
        "source_language": "en",
        "target_language": "hi",
        "size_mb": 295,
        "required_storage_mb": 650,
        "description": "Helsinki-NLP offline English to Hindi model (requires transformers + sentencepiece).",
        "install_command": "pip install transformers sentencepiece torch",
    },
    {
        "id": "argos-en-es",
        "name": "Argos Translate: EN → ES",
        "model_type": "translation",
        "engine": "argostranslate",
        "source_language": "en",
        "target_language": "es",
        "size_mb": 95,
        "required_storage_mb": 200,
        "description": "Offline English to Spanish translation pack.",
        "install_command": "pip install argostranslate",
    },
]


class LocalTranslationService:
    def seed_catalog(self, db: Session) -> None:
        existing_ids = {r.id for r in db.query(LocalModelRecord.id).all()}
        changed = False
        for item in DEFAULT_LOCAL_MODEL_CATALOG:
            if item["id"] not in existing_ids:
                db.add(LocalModelRecord(**item, status="not_installed", progress=0))
                changed = True
        if changed:
            db.commit()

    def sync_runtime_availability(self, db: Session) -> List[LocalModelRecord]:
        self.seed_catalog(db)
        has_paddle = bool(importlib.util.find_spec("paddleocr"))
        has_easy = bool(importlib.util.find_spec("easyocr"))
        has_argos = bool(importlib.util.find_spec("argostranslate"))
        installed_argos_pairs = set()
        if has_argos:
            try:
                import argostranslate.translate  # type: ignore

                for lang in argostranslate.translate.get_installed_languages():
                    for tr in lang.translations_to:
                        installed_argos_pairs.add((lang.code, tr.to_lang.code))
            except Exception:
                pass

        records = db.query(LocalModelRecord).order_by(LocalModelRecord.model_type.asc(), LocalModelRecord.name.asc()).all()
        for rec in records:
            if rec.engine == "paddleocr" and has_paddle:
                rec.status = "installed"
                rec.progress = 100
            elif rec.engine == "easyocr" and has_easy:
                rec.status = "installed"
                rec.progress = 100
            elif rec.engine == "argostranslate" and (rec.source_language, rec.target_language) in installed_argos_pairs:
                rec.status = "installed"
                rec.progress = 100
        db.commit()
        return records

    def is_pair_supported(self, source_language: str, target_language: str) -> Tuple[bool, str]:
        if not importlib.util.find_spec("argostranslate"):
            return (
                False,
                "Offline translation engine (Argos Translate) is not installed on the server. "
                "Install it via `pip install argostranslate` or configure a Gemini/OpenRouter/Groq API key.",
            )
        try:
            import argostranslate.translate  # type: ignore

            installed = argostranslate.translate.get_installed_languages()
            from_lang = next((l for l in installed if l.code == source_language), None)
            to_lang = next((l for l in installed if l.code == target_language), None)
            if not from_lang or not to_lang:
                return (
                    False,
                    f"Your local translation model does not support {source_language.upper()} → {target_language.upper()}.",
                )
            translation = from_lang.get_translation(to_lang)
            if translation is None:
                return (
                    False,
                    f"No local translation pack installed for {source_language.upper()} → {target_language.upper()}.",
                )
            return True, "Ready"
        except Exception as exc:
            return False, f"Local translation engine error: {exc}"

    def translate(
        self,
        bubbles: List[TranslationBubbleInput],
        source_language: str,
        target_language: str,
    ) -> ProviderTranslationResult:
        supported, reason = self.is_pair_supported(source_language, target_language)
        if not supported:
            raise RuntimeError(reason)

        import argostranslate.translate  # type: ignore

        installed = argostranslate.translate.get_installed_languages()
        from_lang = next(l for l in installed if l.code == source_language)
        to_lang = next(l for l in installed if l.code == target_language)
        translator = from_lang.get_translation(to_lang)

        outputs: List[TranslationBubbleOutput] = []
        for b in bubbles:
            translated = translator.translate(b.text)
            outputs.append(
                TranslationBubbleOutput(
                    id=b.id,
                    original=b.text,
                    translated=translated.strip() or b.text,
                    character=b.speaker_hint or "Unknown",
                    tone="neutral",
                )
            )
        return ProviderTranslationResult(
            translations=outputs,
            provider="local",
            model=f"argostranslate-{source_language}-{target_language}",
            input_tokens=0,
            output_tokens=0,
            raw_metadata={"offline": True},
        )

    def get_install_instructions(self, db: Session, model_id: str) -> Optional[Dict[str, object]]:
        self.seed_catalog(db)
        rec = db.query(LocalModelRecord).filter(LocalModelRecord.id == model_id).first()
        if not rec:
            return None
        return {
            "id": rec.id,
            "name": rec.name,
            "status": rec.status,
            "size_mb": rec.size_mb,
            "required_storage_mb": rec.required_storage_mb,
            "install_command": rec.install_command,
            "message": (
                f"To protect disk space, KawaiiToon does not force-download {rec.size_mb} MB automatically. "
                f"Run `{rec.install_command}` on the backend server to enable {rec.name}, then refresh status."
            ),
        }


local_translation_service = LocalTranslationService()
