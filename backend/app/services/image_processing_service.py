"""OpenCV image preprocessing, hashing, and background-aware comic text removal."""

from __future__ import annotations

import hashlib
from pathlib import Path
from typing import Dict, List, Tuple

import cv2
import numpy as np


class ImageProcessingService:
    def compute_file_hash(self, image_path: str | Path) -> str:
        h = hashlib.sha256()
        with open(image_path, "rb") as f:
            for chunk in iter(lambda: f.read(65536), b""):
                h.update(chunk)
        return h.hexdigest()

    def load_image(self, image_path: str | Path) -> np.ndarray:
        data = np.fromfile(str(image_path), dtype=np.uint8)
        img = cv2.imdecode(data, cv2.IMREAD_COLOR)
        if img is None:
            raise ValueError(f"Could not decode image: {image_path}")
        return img

    def save_image(self, img: np.ndarray, output_path: str | Path) -> None:
        out = Path(output_path)
        out.parent.mkdir(parents=True, exist_ok=True)
        ext = out.suffix or ".png"
        ok, buf = cv2.imencode(ext, img)
        if not ok:
            raise RuntimeError(f"Failed to encode image: {output_path}")
        buf.tofile(str(out))

    def preprocess_for_ocr(self, img: np.ndarray) -> np.ndarray:
        """Enhance comic page for OCR: denoise + CLAHE local contrast + gentle sharpening."""
        denoised = cv2.fastNlMeansDenoisingColored(img, None, 5, 5, 7, 15)
        lab = cv2.cvtColor(denoised, cv2.COLOR_BGR2LAB)
        l_ch, a_ch, b_ch = cv2.split(lab)
        clahe = cv2.createCLAHE(clipLimit=1.8, tileGridSize=(8, 8))
        l_ch = clahe.apply(l_ch)
        enhanced = cv2.cvtColor(cv2.merge((l_ch, a_ch, b_ch)), cv2.COLOR_LAB2BGR)
        return enhanced

    def detect_speech_bubble_boxes(
        self, img: np.ndarray, reading_direction: str = "rtl"
    ) -> List[Dict[str, int]]:
        """Detect bright closed speech bubble regions via OpenCV contours."""
        h, w = img.shape[:2]
        gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
        blurred = cv2.GaussianBlur(gray, (5, 5), 0)
        _, thresh = cv2.threshold(blurred, 232, 255, cv2.THRESH_BINARY)
        contours, _ = cv2.findContours(thresh, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)

        boxes: List[Dict[str, int]] = []
        min_area = max(3500, int(w * h * 0.006))
        max_area = int(w * h * 0.35)
        for cnt in contours:
            area = cv2.contourArea(cnt)
            if area < min_area or area > max_area:
                continue
            x, y, bw, bh = cv2.boundingRect(cnt)
            if bw < 60 or bh < 40:
                continue
            aspect = bw / max(1, bh)
            if aspect > 5.0 or aspect < 0.2:
                continue
            # Slight inner margin so bubble border strokes remain untouched
            pad_x = max(8, int(bw * 0.09))
            pad_y = max(8, int(bh * 0.11))
            boxes.append(
                {
                    "x": min(w - 10, x + pad_x),
                    "y": min(h - 10, y + pad_y),
                    "w": max(30, bw - pad_x * 2),
                    "h": max(24, bh - pad_y * 2),
                }
            )

        # Sort in comic reading order: top-to-bottom bands, then RTL (manga) or LTR (manhwa/manhua)
        def _sort_key(b: Dict[str, int]) -> Tuple[int, int]:
            row_band = b["y"] // max(120, h // 8)
            x_key = -b["x"] if reading_direction == "rtl" else b["x"]
            return (row_band, x_key)

        boxes.sort(key=_sort_key)
        return boxes

    def _sample_region_background(
        self, img: np.ndarray, x1: int, y1: int, x2: int, y2: int
    ) -> Tuple[np.ndarray, float]:
        """Sample border ring pixels to measure dominant background color and variance."""
        roi = img[y1:y2, x1:x2]
        rh, rw = roi.shape[:2]
        border_pixels = []
        strip = max(2, min(6, min(rh, rw) // 10))
        border_pixels.append(roi[:strip, :].reshape(-1, 3))
        border_pixels.append(roi[-strip:, :].reshape(-1, 3))
        border_pixels.append(roi[:, :strip].reshape(-1, 3))
        border_pixels.append(roi[:, -strip:].reshape(-1, 3))
        all_border = np.vstack(border_pixels)
        median_bgr = np.median(all_border, axis=0).astype(np.uint8)
        std_val = float(np.mean(np.std(all_border.astype(np.float32), axis=0)))
        return median_bgr, std_val

    def remove_text_regions(
        self,
        img: np.ndarray,
        boxes: List[Dict[str, int]],
    ) -> Tuple[np.ndarray, List[Dict[str, object]]]:
        """
        Smart background-aware text removal:
        - Uniform white or colored bubbles: soft-feathered fill matching sampled border color
          (only over non-border dark text strokes + small dilation so bubble outlines stay crisp).
        - Gradients or detailed illustrations: Telea inpainting on detected text stroke mask.
        Returns (cleaned_image, region_styles) where region_styles carries avg background brightness.
        """
        result = img.copy()
        h, w = result.shape[:2]
        styles: List[Dict[str, object]] = []

        for box in boxes:
            x = max(0, int(box["x"]))
            y = max(0, int(box["y"]))
            bw = max(1, int(box["w"]))
            bh = max(1, int(box["h"]))
            x2 = min(w, x + bw)
            y2 = min(h, y + bh)
            if x2 <= x + 4 or y2 <= y + 4:
                styles.append({"bg_bgr": (255, 255, 255), "is_dark": False, "method": "none"})
                continue

            median_bgr, border_std = self._sample_region_background(result, x, y, x2, y2)
            brightness = 0.114 * median_bgr[0] + 0.587 * median_bgr[1] + 0.299 * median_bgr[2]
            is_dark = brightness < 125

            # Build precise mask of pixels contrasting with the local background (i.e. text strokes)
            roi = result[y:y2, x:x2].astype(np.float32)
            diff = np.linalg.norm(roi - median_bgr.astype(np.float32), axis=2)

            if border_std < 18.0:
                # Solid white or solid colored speech bubble -> clean interior fill preserving edges
                text_mask = (diff > 24.0).astype(np.uint8) * 255
                kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))
                text_mask = cv2.dilate(text_mask, kernel, iterations=2)
                # Keep outermost 2px ring untouched so bubble border never gets clipped
                inner_mask = np.zeros_like(text_mask)
                inner_mask[2:-2, 2:-2] = text_mask[2:-2, 2:-2]
                alpha = cv2.GaussianBlur(inner_mask.astype(np.float32) / 255.0, (5, 5), 0)[..., None]
                fill = np.full_like(roi, median_bgr.astype(np.float32))
                blended = roi * (1.0 - alpha) + fill * alpha
                result[y:y2, x:x2] = blended.astype(np.uint8)
                method = "sampled_fill"
            else:
                # Gradient or detailed illustration -> OpenCV Telea inpainting on text strokes
                gray = cv2.cvtColor(result[y:y2, x:x2], cv2.COLOR_BGR2GRAY)
                if is_dark:
                    _, stroke_mask = cv2.threshold(gray, 185, 255, cv2.THRESH_BINARY)
                else:
                    _, stroke_mask = cv2.threshold(gray, 120, 255, cv2.THRESH_BINARY_INV)
                kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3))
                stroke_mask = cv2.dilate(stroke_mask, kernel, iterations=2)
                # Pad ROI for cleaner border inpainting
                inpainted = cv2.inpaint(result[y:y2, x:x2], stroke_mask, 4, cv2.INPAINT_TELEA)
                result[y:y2, x:x2] = inpainted
                method = "telea_inpaint"

            styles.append(
                {
                    "bg_bgr": tuple(int(c) for c in median_bgr),
                    "is_dark": bool(is_dark),
                    "method": method,
                }
            )

        return result, styles


image_processing_service = ImageProcessingService()
