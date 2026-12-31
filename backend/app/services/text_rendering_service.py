"""Pillow comic lettering engine with auto-sizing, smart wrapping, padding, and script-aware fonts."""

from __future__ import annotations

from pathlib import Path
from typing import Dict, List, Optional, Tuple

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

# Candidate system font paths across Windows / Linux / macOS for Latin, Indic, and CJK scripts
_FONT_CANDIDATES: Dict[str, List[str]] = {
    "latin": [
        r"C:\Windows\Fonts\segoeuib.ttf",
        r"C:\Windows\Fonts\comicbd.ttf",
        r"C:\Windows\Fonts\arialbd.ttf",
        r"C:\Windows\Fonts\calibrib.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
    ],
    "hi": [
        r"C:\Windows\Fonts\Nirmala.ttf",
        r"C:\Windows\Fonts\NirmalaB.ttf",
        r"C:\Windows\Fonts\mangalb.ttf",
        "/usr/share/fonts/truetype/noto/NotoSansDevanagari-Bold.ttf",
    ],
    "bn": [
        r"C:\Windows\Fonts\Nirmala.ttf",
        r"C:\Windows\Fonts\vrindab.ttf",
        "/usr/share/fonts/truetype/noto/NotoSansBengali-Bold.ttf",
    ],
    "as": [
        r"C:\Windows\Fonts\Nirmala.ttf",
        r"C:\Windows\Fonts\vrindab.ttf",
        "/usr/share/fonts/truetype/noto/NotoSansBengali-Bold.ttf",
    ],
    "ja": [
        r"C:\Windows\Fonts\msgothic.ttc",
        r"C:\Windows\Fonts\YuGothB.ttc",
        r"C:\Windows\Fonts\meiryob.ttc",
        "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc",
    ],
    "ko": [
        r"C:\Windows\Fonts\malgunbd.ttf",
        r"C:\Windows\Fonts\malgun.ttf",
        "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc",
    ],
    "zh": [
        r"C:\Windows\Fonts\msyhbd.ttc",
        r"C:\Windows\Fonts\msyh.ttc",
        r"C:\Windows\Fonts\simhei.ttf",
        "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc",
    ],
}


def find_font_path(target_language: str) -> Optional[str]:
    script = target_language if target_language in _FONT_CANDIDATES else "latin"
    for path in _FONT_CANDIDATES[script] + _FONT_CANDIDATES["latin"]:
        if Path(path).exists():
            return path
    return None


def _wrap_text(
    draw: ImageDraw.ImageDraw,
    text: str,
    font: ImageFont.FreeTypeFont | ImageFont.ImageFont,
    max_width: int,
) -> List[str]:
    cleaned = " ".join(text.split())
    if not cleaned:
        return []
    words = cleaned.split(" ")
    if len(words) == 1:
        # CJK or single long word wrapping by character
        lines: List[str] = []
        current = ""
        for ch in cleaned:
            test = current + ch
            bbox = draw.textbbox((0, 0), test, font=font)
            if bbox[2] - bbox[0] <= max_width or not current:
                current = test
            else:
                lines.append(current)
                current = ch
        if current:
            lines.append(current)
        return lines

    lines = []
    current = words[0]
    for word in words[1:]:
        test = f"{current} {word}"
        bbox = draw.textbbox((0, 0), test, font=font)
        if bbox[2] - bbox[0] <= max_width:
            current = test
        else:
            lines.append(current)
            current = word
    lines.append(current)
    return lines


class TextRenderingService:
    def render_translated_page(
        self,
        cleaned_bgr_img: np.ndarray,
        bubbles: List[Dict[str, object]],
        region_styles: List[Dict[str, object]],
        target_language: str,
        output_path: str | Path,
    ) -> Path:
        """Render translated comic dialogue cleanly inside each original speech bubble region."""
        rgb = cv2.cvtColor(cleaned_bgr_img, cv2.COLOR_BGR2RGB)
        pil_img = Image.fromarray(rgb)
        draw = ImageDraw.Draw(pil_img)
        font_path = find_font_path(target_language)

        for idx, bubble in enumerate(bubbles):
            text = str(bubble.get("translated") or "").strip()
            bbox = bubble.get("bbox") or {}
            if not text or not isinstance(bbox, dict):
                continue

            x = int(bbox.get("x", 0))
            y = int(bbox.get("y", 0))
            w = max(40, int(bbox.get("w", 120)))
            h = max(30, int(bbox.get("h", 60)))

            pad_x = max(8, int(w * 0.08))
            pad_y = max(6, int(h * 0.08))
            inner_w = max(24, w - pad_x * 2)
            inner_h = max(20, h - pad_y * 2)

            style = region_styles[idx] if idx < len(region_styles) else {}
            is_dark = bool(style.get("is_dark", False))
            text_color = (255, 250, 253) if is_dark else (38, 30, 62)
            stroke_color = (25, 18, 42) if is_dark else (255, 255, 255)
            stroke_width = 2 if style.get("method") == "telea_inpaint" else 0

            # Auto-fit largest readable font size that fits comfortably inside bubble box
            best_font: ImageFont.FreeTypeFont | ImageFont.ImageFont = ImageFont.load_default()
            best_lines: List[str] = [text]
            best_line_h = 14
            max_font = min(30, max(14, int(min(w, h) * 0.24)))
            for size in range(max_font, 10, -1):
                if font_path:
                    try:
                        font = ImageFont.truetype(font_path, size)
                    except OSError:
                        font = ImageFont.load_default()
                else:
                    font = ImageFont.load_default()
                lines = _wrap_text(draw, text, font, inner_w)
                if not lines:
                    continue
                sample_bbox = draw.textbbox((0, 0), "Ag", font=font)
                line_h = int((sample_bbox[3] - sample_bbox[1]) * 1.28)
                total_h = line_h * len(lines)
                max_line_w = max(draw.textbbox((0, 0), ln, font=font)[2] for ln in lines)
                if total_h <= inner_h and max_line_w <= inner_w:
                    best_font = font
                    best_lines = lines
                    best_line_h = line_h
                    break
            else:
                if font_path:
                    try:
                        best_font = ImageFont.truetype(font_path, 11)
                    except OSError:
                        best_font = ImageFont.load_default()
                best_lines = _wrap_text(draw, text, best_font, inner_w)
                sample_bbox = draw.textbbox((0, 0), "Ag", font=best_font)
                best_line_h = max(12, int((sample_bbox[3] - sample_bbox[1]) * 1.2))

            total_text_h = best_line_h * len(best_lines)
            cursor_y = y + pad_y + max(0, (inner_h - total_text_h) // 2)

            for line in best_lines:
                lw = draw.textbbox((0, 0), line, font=best_font)[2]
                cursor_x = x + pad_x + max(0, (inner_w - lw) // 2)
                draw.text(
                    (cursor_x, cursor_y),
                    line,
                    font=best_font,
                    fill=text_color,
                    stroke_width=stroke_width,
                    stroke_fill=stroke_color if stroke_width else None,
                )
                cursor_y += best_line_h

        out = Path(output_path)
        out.parent.mkdir(parents=True, exist_ok=True)
        pil_img.save(str(out), format="PNG", optimize=True)
        return out


text_rendering_service = TextRenderingService()
