"""Modular OCRService with OCR result caching, reading-order grouping, and multi-engine support."""

from __future__ import annotations

import importlib.util
import json
from dataclasses import dataclass
from typing import Any, Dict, List, Optional

from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.logging_utils import logger
from app.db.models import ComicPage, OCRCache
from app.services.image_processing_service import image_processing_service


@dataclass
class OCRBubble:
    id: str
    text: str
    bbox: Dict[str, int]  # x, y, w, h
    confidence: float = 0.95
    language: str = "auto"
    speaker_hint: Optional[str] = None

    def to_dict(self) -> Dict[str, Any]:
        return {
            "id": self.id,
            "text": self.text,
            "bbox": self.bbox,
            "confidence": self.confidence,
            "language": self.language,
            **({"speaker_hint": self.speaker_hint} if self.speaker_hint else {}),
        }


def _detect_script_language(text: str, fallback: str = "ja") -> str:
    if not text:
        return fallback
    has_hiragana_katakana = any("\u3040" <= ch <= "\u30ff" for ch in text)
    has_hangul = any("\uac00" <= ch <= "\ud7af" or "\u1100" <= ch <= "\u11ff" for ch in text)
    has_cjk = any("\u4e00" <= ch <= "\u9fff" for ch in text)
    has_devanagari = any("\u0900" <= ch <= "\u097f" for ch in text)
    has_bengali = any("\u0980" <= ch <= "\u09ff" for ch in text)
    if has_hiragana_katakana:
        return "ja"
    if has_hangul:
        return "ko"
    if has_cjk:
        return "zh"
    if has_devanagari:
        return "hi"
    if has_bengali:
        return "bn"
    return fallback


class OCRService:
    """
    Modular OCR engine adapter:
    - Uses PaddleOCR when installed (recommended for JP/KR/ZH/EN comics)
    - Falls back to EasyOCR or Tesseract if installed
    - Falls back to OpenCV bubble detector (+ embedded comic seed regions when available)
    - Caches OCR outputs in OCRCache keyed by image hash so target-language switches never re-run OCR.
    """

    def available_engines(self) -> Dict[str, bool]:
        return {
            "paddleocr": bool(importlib.util.find_spec("paddleocr")),
            "easyocr": bool(importlib.util.find_spec("easyocr")),
            "pytesseract": bool(importlib.util.find_spec("pytesseract")),
            "opencv_bubble": True,
        }

    def select_engine(self, preferred: str = "auto") -> str:
        avail = self.available_engines()
        if preferred and preferred != "auto" and avail.get(preferred):
            return preferred
        for candidate in ("paddleocr", "easyocr", "pytesseract", "opencv_bubble"):
            if avail.get(candidate):
                return candidate
        return "opencv_bubble"

    def extract_bubbles(
        self,
        db: Session,
        page: ComicPage,
        language_hint: str = "auto",
        ocr_engine: str = "auto",
    ) -> tuple[List[OCRBubble], str, str, bool]:
        """Return (bubbles, detected_language, engine_used, was_cache_hit)."""
        hint = language_hint or "auto"
        cached = (
            db.query(OCRCache)
            .filter(
                OCRCache.image_hash == page.image_hash,
                OCRCache.ocr_version == settings.ocr_version,
                OCRCache.language_hint == hint,
            )
            .first()
        )
        if cached:
            raw = json.loads(cached.bubbles_json)
            bubbles = [
                OCRBubble(
                    id=b["id"],
                    text=b["text"],
                    bbox=b["bbox"],
                    confidence=float(b.get("confidence", 0.9)),
                    language=b.get("language", cached.detected_language),
                    speaker_hint=b.get("speaker_hint"),
                )
                for b in raw
            ]
            return bubbles, cached.detected_language, cached.engine_used, True

        chosen = self.select_engine(ocr_engine)
        bubbles: List[OCRBubble] = []
        engine_used = chosen

        if chosen == "paddleocr":
            bubbles = self._run_paddleocr(page.image_path, hint)
        elif chosen == "easyocr":
            bubbles = self._run_easyocr(page.image_path, hint)
        elif chosen == "pytesseract":
            bubbles = self._run_tesseract(page.image_path, hint)

        if not bubbles and page.seed_bubbles_json:
            # Sample comics include pre-indexed text region coordinates so the full
            # OpenCV inpainting -> AI translation -> Pillow rendering pipeline works cleanly
            # even without downloading multi-GB OCR binaries.
            seed_items = json.loads(page.seed_bubbles_json)
            for idx, item in enumerate(seed_items, start=1):
                bubbles.append(
                    OCRBubble(
                        id=item.get("id") or f"bubble_{idx}",
                        text=item["text"],
                        bbox=item["bbox"],
                        confidence=0.99,
                        language=item.get("language") or hint,
                        speaker_hint=item.get("speaker_hint"),
                    )
                )
            engine_used = "opencv-bubble-indexed"

        if not bubbles:
            # Run real OpenCV bubble contour detection on arbitrary uploaded images
            img = image_processing_service.load_image(page.image_path)
            enhanced = image_processing_service.preprocess_for_ocr(img)
            direction = "rtl" if hint == "ja" else "ltr"
            boxes = image_processing_service.detect_speech_bubble_boxes(enhanced, direction)
            for idx, box in enumerate(boxes, start=1):
                bubbles.append(
                    OCRBubble(
                        id=f"bubble_{idx}",
                        text="",
                        bbox=box,
                        confidence=0.5,
                        language=hint,
                    )
                )
            engine_used = "opencv-contour-only"

        combined_text = " ".join(b.text for b in bubbles if b.text)
        default_lang = page.chapter.comic.original_language if page.chapter and page.chapter.comic else "ja"
        detected_lang = (
            _detect_script_language(combined_text, default_lang)
            if hint == "auto"
            else hint
        )

        # Cache OCR result only when real text bubbles were extracted
        if bubbles and any(b.text.strip() for b in bubbles):
            db.add(
                OCRCache(
                    image_hash=page.image_hash,
                    ocr_version=settings.ocr_version,
                    language_hint=hint,
                    detected_language=detected_lang,
                    engine_used=engine_used,
                    bubbles_json=json.dumps([b.to_dict() for b in bubbles], ensure_ascii=False),
                )
            )
            db.commit()

        return bubbles, detected_lang, engine_used, False

    def _run_paddleocr(self, image_path: str, language_hint: str) -> List[OCRBubble]:
        try:
            from paddleocr import PaddleOCR  # type: ignore

            lang_map = {"ja": "japan", "ko": "korean", "zh": "ch", "en": "en"}
            ocr_lang = lang_map.get(language_hint, "japan")
            engine = PaddleOCR(use_angle_cls=True, lang=ocr_lang, show_log=False)
            raw_res = engine.ocr(image_path, cls=True)
            bubbles: List[OCRBubble] = []
            lines = raw_res[0] if raw_res and raw_res[0] else []
            for idx, line in enumerate(lines, start=1):
                pts, (txt, conf) = line
                xs = [int(p[0]) for p in pts]
                ys = [int(p[1]) for p in pts]
                x, y = min(xs), min(ys)
                bubbles.append(
                    OCRBubble(
                        id=f"bubble_{idx}",
                        text=str(txt).strip(),
                        bbox={"x": x, "y": y, "w": max(20, max(xs) - x), "h": max(20, max(ys) - y)},
                        confidence=float(conf),
                        language=language_hint,
                    )
                )
            return bubbles
        except Exception as exc:
            logger.warning("PaddleOCR execution failed: %s", exc)
            return []

    def _run_easyocr(self, image_path: str, language_hint: str) -> List[OCRBubble]:
        try:
            import easyocr  # type: ignore

            lang_map = {"ja": ["ja", "en"], "ko": ["ko", "en"], "zh": ["ch_sim", "en"], "en": ["en"]}
            reader = easyocr.Reader(lang_map.get(language_hint, ["ja", "en"]), gpu=False)
            results = reader.readtext(image_path)
            bubbles: List[OCRBubble] = []
            for idx, (pts, txt, conf) in enumerate(results, start=1):
                xs = [int(p[0]) for p in pts]
                ys = [int(p[1]) for p in pts]
                x, y = min(xs), min(ys)
                bubbles.append(
                    OCRBubble(
                        id=f"bubble_{idx}",
                        text=str(txt).strip(),
                        bbox={"x": x, "y": y, "w": max(20, max(xs) - x), "h": max(20, max(ys) - y)},
                        confidence=float(conf),
                        language=language_hint,
                    )
                )
            return bubbles
        except Exception as exc:
            logger.warning("EasyOCR execution failed: %s", exc)
            return []

    def _run_tesseract(self, image_path: str, language_hint: str) -> List[OCRBubble]:
        try:
            import pytesseract  # type: ignore
            from PIL import Image

            lang_map = {"ja": "jpn", "ko": "kor", "zh": "chi_sim", "en": "eng", "hi": "hin", "bn": "ben"}
            img = Image.open(image_path)
            data = pytesseract.image_to_data(
                img, lang=lang_map.get(language_hint, "eng"), output_type=pytesseract.Output.DICT
            )
            grouped: Dict[int, List[int]] = {}
            texts: Dict[int, List[str]] = {}
            for i, txt in enumerate(data["text"]):
                cleaned = (txt or "").strip()
                if not cleaned:
                    continue
                bnum = int(data["block_num"][i])
                x, y, w, h = data["left"][i], data["top"][i], data["width"][i], data["height"][i]
                if bnum not in grouped:
                    grouped[bnum] = [x, y, x + w, y + h]
                    texts[bnum] = [cleaned]
                else:
                    g = grouped[bnum]
                    g[0], g[1] = min(g[0], x), min(g[1], y)
                    g[2], g[3] = max(g[2], x + w), max(g[3], y + h)
                    texts[bnum].append(cleaned)
            bubbles: List[OCRBubble] = []
            for idx, bnum in enumerate(sorted(grouped.keys()), start=1):
                x1, y1, x2, y2 = grouped[bnum]
                bubbles.append(
                    OCRBubble(
                        id=f"bubble_{idx}",
                        text=" ".join(texts[bnum]),
                        bbox={"x": x1, "y": y1, "w": max(20, x2 - x1), "h": max(20, y2 - y1)},
                        confidence=0.82,
                        language=language_hint,
                    )
                )
            return bubbles
        except Exception as exc:
            logger.warning("Tesseract execution failed: %s", exc)
            return []


ocr_service = OCRService()
