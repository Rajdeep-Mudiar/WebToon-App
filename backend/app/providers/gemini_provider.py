"""Official Google Gemini API provider (dynamic Flash model discovery + structured JSON)."""

from __future__ import annotations

import json
import re
from typing import Any, Dict, List, Optional, Tuple

import httpx

from app.core.config import settings
from app.core.security import scrub_secrets
from app.providers.base import (
    BaseAIProvider,
    ClassifiedError,
    ProviderAPIError,
    ProviderModelInfo,
    ProviderTranslationResult,
    TranslationBubbleInput,
    UsageInfoResult,
    build_comic_translation_prompt,
    parse_and_validate_translations,
)

GEMINI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta"

# Fallback catalog used only when listing models without a key yet;
# actual compatibility is always verified via /v1beta/models when a key is provided.
_FALLBACK_GEMINI_MODELS = [
    ProviderModelInfo(
        id="gemini-2.5-flash",
        display_name="Gemini 2.5 Flash",
        description="Fast multimodal Flash model ideal for comic dialogue localization.",
        context_window=1048576,
        supports_vision=True,
        supports_json=True,
        free_tier_note="Free-tier availability & RPM/RPD depend on your Google AI Studio project.",
        is_recommended=True,
    ),
    ProviderModelInfo(
        id="gemini-2.0-flash",
        display_name="Gemini 2.0 Flash",
        description="Low-latency Flash model for high-throughput page batching.",
        context_window=1048576,
        supports_vision=True,
        supports_json=True,
        free_tier_note="Subject to Google AI Studio project rate limits.",
    ),
    ProviderModelInfo(
        id="gemini-2.5-flash-lite",
        display_name="Gemini 2.5 Flash-Lite",
        description="Lightweight Flash-Lite model tuned for cost-efficient bulk translation.",
        context_window=1048576,
        supports_vision=True,
        supports_json=True,
        free_tier_note="Subject to Google AI Studio project rate limits.",
    ),
]


def _extract_retry_after(body: str) -> int:
    m = re.search(r'"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"', body)
    if m:
        return max(5, min(600, int(float(m.group(1))) + 1))
    return 60


class GeminiProvider(BaseAIProvider):
    provider_id = "gemini"
    display_name = "Google Gemini"
    description = "Primary AI translation engine using official Gemini Flash models."
    docs_url = "https://ai.google.dev/gemini-api/docs/models"
    key_prefix_hint = "AIza..."

    def _client(self) -> httpx.Client:
        return httpx.Client(timeout=settings.request_timeout_seconds)

    def classify_error(
        self,
        status_code: Optional[int],
        body: str = "",
        exc: Optional[Exception] = None,
    ) -> ClassifiedError:
        safe_body = scrub_secrets(body)[:500]
        lower = safe_body.lower()

        if isinstance(exc, httpx.TimeoutException):
            return ClassifiedError(
                category="timeout",
                status_code=None,
                user_message="Gemini took too long to respond. Retrying safely.",
                technical_detail=scrub_secrets(str(exc)),
                retryable_same_key=True,
                should_rotate_quota_group=False,
                cooldown_seconds=15,
            )
        if exc is not None and status_code is None:
            return ClassifiedError(
                category="network",
                status_code=None,
                user_message="Could not reach Google Gemini right now. Please check your connection.",
                technical_detail=scrub_secrets(str(exc)),
                retryable_same_key=True,
                should_rotate_quota_group=False,
                cooldown_seconds=20,
            )

        if status_code == 401 or "api_key_invalid" in lower or "api key not valid" in lower:
            return ClassifiedError(
                category="unauthorized",
                status_code=status_code or 401,
                user_message="Your Gemini API key is invalid. Please update it.",
                technical_detail=safe_body,
                retryable_same_key=False,
                should_rotate_quota_group=True,
                mark_key_status="invalid",
            )
        if status_code == 403:
            return ClassifiedError(
                category="forbidden",
                status_code=403,
                user_message="Your Gemini API key lacks permission for this model or region.",
                technical_detail=safe_body,
                retryable_same_key=False,
                should_rotate_quota_group=True,
                mark_key_status="forbidden",
            )
        if status_code == 429:
            is_daily = any(
                token in lower for token in ["perday", "per day", "daily", "rpd", "quota exceeded for metric"]
            ) and "perminute" not in lower
            if is_daily:
                return ClassifiedError(
                    category="daily_quota",
                    status_code=429,
                    user_message="Gemini's daily quota for this project is exhausted. Another eligible provider will be tried.",
                    technical_detail=safe_body,
                    retryable_same_key=False,
                    should_rotate_quota_group=True,
                    mark_key_status="daily_exhausted",
                    cooldown_seconds=3600 * 12,
                )
            delay = _extract_retry_after(safe_body)
            return ClassifiedError(
                category="rate_limit",
                status_code=429,
                user_message="Gemini has temporarily reached its request limit. Another eligible provider will be tried.",
                technical_detail=safe_body,
                retryable_same_key=False,
                should_rotate_quota_group=True,
                mark_key_status="rate_limited",
                cooldown_seconds=delay,
            )
        if status_code == 404:
            return ClassifiedError(
                category="model_not_found",
                status_code=404,
                user_message="The selected Gemini model is unavailable or deprecated. Try Automatic model selection.",
                technical_detail=safe_body,
                retryable_same_key=False,
                should_rotate_quota_group=False,
            )
        if status_code == 400:
            return ClassifiedError(
                category="bad_request",
                status_code=400,
                user_message="The Gemini translation request was rejected. Please verify your model settings.",
                technical_detail=safe_body,
                retryable_same_key=False,
                should_rotate_quota_group=False,
            )
        if status_code and status_code >= 500:
            return ClassifiedError(
                category="server_error",
                status_code=status_code,
                user_message="Google Gemini is experiencing a temporary server issue.",
                technical_detail=safe_body,
                retryable_same_key=True,
                should_rotate_quota_group=True,
                cooldown_seconds=30,
            )
        return ClassifiedError(
            category="unknown",
            status_code=status_code,
            user_message="Gemini could not complete the translation request.",
            technical_detail=safe_body,
            retryable_same_key=False,
            should_rotate_quota_group=True,
            mark_key_status="error",
            cooldown_seconds=30,
        )

    def list_models(self, api_key: Optional[str] = None) -> List[ProviderModelInfo]:
        if not api_key:
            return list(_FALLBACK_GEMINI_MODELS)
        try:
            with self._client() as client:
                resp = client.get(
                    f"{GEMINI_BASE_URL}/models",
                    headers={"x-goog-api-key": api_key},
                    params={"pageSize": 100},
                )
            if resp.status_code != 200:
                return list(_FALLBACK_GEMINI_MODELS)
            data = resp.json()
            models: List[ProviderModelInfo] = []
            for item in data.get("models", []):
                methods = item.get("supportedGenerationMethods") or []
                if "generateContent" not in methods:
                    continue
                raw_name = item.get("name", "")
                model_id = raw_name.replace("models/", "").strip()
                if not model_id or "embedding" in model_id or "imagen" in model_id:
                    continue
                if "gemini" not in model_id.lower():
                    continue
                is_flash = "flash" in model_id.lower()
                is_deprecated = "1.0" in model_id or "vision-only" in model_id
                models.append(
                    ProviderModelInfo(
                        id=model_id,
                        display_name=item.get("displayName") or model_id,
                        description=item.get("description", "")[:220],
                        context_window=item.get("inputTokenLimit"),
                        supports_vision=True,
                        supports_json=True,
                        free_tier_note="Check Google AI Studio for current free-tier availability.",
                        is_recommended=is_flash and ("2.5-flash" in model_id and "lite" not in model_id),
                        is_deprecated=is_deprecated,
                    )
                )
            # Prioritize Flash models first
            models.sort(
                key=lambda m: (
                    not m.is_recommended,
                    m.is_deprecated,
                    "flash" not in m.id.lower(),
                    m.id,
                )
            )
            return models or list(_FALLBACK_GEMINI_MODELS)
        except Exception:
            return list(_FALLBACK_GEMINI_MODELS)

    def validate_key(self, api_key: str) -> Tuple[bool, str, Optional[ClassifiedError]]:
        try:
            with self._client() as client:
                resp = client.get(
                    f"{GEMINI_BASE_URL}/models",
                    headers={"x-goog-api-key": api_key},
                    params={"pageSize": 5},
                )
            if resp.status_code == 200:
                return True, "Gemini API key verified and ready.", None
            classified = self.classify_error(resp.status_code, resp.text)
            return False, classified.user_message, classified
        except Exception as exc:
            classified = self.classify_error(None, "", exc)
            return False, classified.user_message, classified

    def check_availability(self, api_key: str, model: Optional[str] = None) -> Tuple[bool, str]:
        if not model or model == "auto":
            ok, msg, _ = self.validate_key(api_key)
            return ok, msg
        try:
            with self._client() as client:
                resp = client.get(
                    f"{GEMINI_BASE_URL}/models/{model}",
                    headers={"x-goog-api-key": api_key},
                )
            if resp.status_code == 200:
                return True, f"Model {model} is available."
            classified = self.classify_error(resp.status_code, resp.text)
            return False, classified.user_message
        except Exception as exc:
            return False, self.classify_error(None, "", exc).user_message

    def translate(
        self,
        api_key: str,
        model: str,
        bubbles: List[TranslationBubbleInput],
        source_language: str,
        target_language: str,
        glossary: Optional[List[Dict[str, str]]] = None,
        context_summary: str = "",
        previous_dialogue: Optional[List[str]] = None,
    ) -> ProviderTranslationResult:
        selected_model = model if model and model != "auto" else self.resolve_auto_model(api_key)
        sys_prompt, user_prompt = build_comic_translation_prompt(
            bubbles=bubbles,
            source_language=source_language,
            target_language=target_language,
            glossary=glossary,
            context_summary=context_summary,
            previous_dialogue=previous_dialogue,
        )
        payload = {
            "systemInstruction": {"parts": [{"text": sys_prompt}]},
            "contents": [{"role": "user", "parts": [{"text": user_prompt}]}],
            "generationConfig": {
                "temperature": 0.35,
                "responseMimeType": "application/json",
            },
        }
        try:
            with self._client() as client:
                resp = client.post(
                    f"{GEMINI_BASE_URL}/models/{selected_model}:generateContent",
                    headers={"x-goog-api-key": api_key, "Content-Type": "application/json"},
                    json=payload,
                )
        except Exception as exc:
            raise ProviderAPIError(self.classify_error(None, "", exc)) from exc

        if resp.status_code != 200:
            raise ProviderAPIError(self.classify_error(resp.status_code, resp.text))

        data = resp.json()
        candidates = data.get("candidates") or []
        if not candidates:
            raise ProviderAPIError(
                ClassifiedError(
                    category="bad_request",
                    status_code=200,
                    user_message="Gemini returned an empty response (possibly filtered).",
                    technical_detail=scrub_secrets(json.dumps(data))[:400],
                    should_rotate_quota_group=False,
                )
            )
        parts = candidates[0].get("content", {}).get("parts", [])
        raw_text = "".join(p.get("text", "") for p in parts if isinstance(p, dict))
        translations = parse_and_validate_translations(raw_text, bubbles)
        usage = data.get("usageMetadata") or {}
        return ProviderTranslationResult(
            translations=translations,
            provider=self.provider_id,
            model=selected_model,
            input_tokens=int(usage.get("promptTokenCount") or 0),
            output_tokens=int(usage.get("candidatesTokenCount") or 0),
            raw_metadata={"finish_reason": candidates[0].get("finishReason")},
        )

    def get_usage_information(self, api_key: str) -> UsageInfoResult:
        # Gemini API keys do not expose remaining quota counts via REST API.
        return UsageInfoResult(
            status="unavailable",
            message="Quota information unavailable — Google Gemini API does not expose remaining project quotas programmatically. Locally observed usage is shown instead.",
        )
