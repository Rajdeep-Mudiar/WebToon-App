"""Groq provider implementation (ultra-fast OpenAI-compatible inference)."""

from __future__ import annotations

from typing import Dict, List, Optional, Tuple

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

GROQ_BASE_URL = "https://api.groq.com/openai/v1"

_FALLBACK_GROQ_MODELS = [
    ProviderModelInfo(
        id="llama-3.3-70b-versatile",
        display_name="Llama 3.3 70B Versatile",
        description="Fast high-quality multilingual model on Groq LPUs.",
        context_window=131072,
        supports_json=True,
        free_tier_note="Rate limits depend on your Groq Cloud organization tier.",
        is_recommended=True,
    ),
    ProviderModelInfo(
        id="llama-3.1-8b-instant",
        display_name="Llama 3.1 8B Instant",
        description="Ultra-fast lightweight model for rapid dialogue translation.",
        context_window=131072,
        supports_json=True,
        free_tier_note="Rate limits depend on your Groq Cloud organization tier.",
    ),
]


class GroqProvider(BaseAIProvider):
    provider_id = "groq"
    display_name = "Groq"
    description = "Ultra-fast LPU inference provider for low-latency text translation."
    docs_url = "https://console.groq.com/docs/models"
    key_prefix_hint = "gsk_..."

    def _headers(self, api_key: str) -> Dict[str, str]:
        return {
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
        }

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
                user_message="Groq took too long to respond. Retrying safely.",
                technical_detail=scrub_secrets(str(exc)),
                retryable_same_key=True,
                cooldown_seconds=15,
            )
        if exc is not None and status_code is None:
            return ClassifiedError(
                category="network",
                status_code=None,
                user_message="Could not reach Groq right now.",
                technical_detail=scrub_secrets(str(exc)),
                retryable_same_key=True,
                cooldown_seconds=20,
            )
        if status_code == 401:
            return ClassifiedError(
                category="unauthorized",
                status_code=401,
                user_message="Your Groq API key is invalid. Please update it.",
                technical_detail=safe_body,
                should_rotate_quota_group=True,
                mark_key_status="invalid",
            )
        if status_code == 403:
            return ClassifiedError(
                category="forbidden",
                status_code=403,
                user_message="Your Groq API key lacks permission for this model.",
                technical_detail=safe_body,
                should_rotate_quota_group=True,
                mark_key_status="forbidden",
            )
        if status_code == 429:
            is_daily = "tokens per day" in lower or "requests per day" in lower or "tpd" in lower or "rpd" in lower
            return ClassifiedError(
                category="daily_quota" if is_daily else "rate_limit",
                status_code=429,
                user_message="Groq has temporarily reached its request limit. Another eligible provider will be tried.",
                technical_detail=safe_body,
                should_rotate_quota_group=True,
                mark_key_status="daily_exhausted" if is_daily else "rate_limited",
                cooldown_seconds=3600 * 12 if is_daily else 60,
            )
        if status_code == 400:
            return ClassifiedError(
                category="bad_request",
                status_code=400,
                user_message="Groq rejected the translation request. Check the selected model.",
                technical_detail=safe_body,
                should_rotate_quota_group=False,
            )
        if status_code and status_code >= 500:
            return ClassifiedError(
                category="server_error",
                status_code=status_code,
                user_message="Groq is experiencing a temporary server issue.",
                technical_detail=safe_body,
                retryable_same_key=True,
                should_rotate_quota_group=True,
                cooldown_seconds=30,
            )
        return ClassifiedError(
            category="unknown",
            status_code=status_code,
            user_message="Groq could not complete the request.",
            technical_detail=safe_body,
            should_rotate_quota_group=True,
            mark_key_status="error",
            cooldown_seconds=30,
        )

    def list_models(self, api_key: Optional[str] = None) -> List[ProviderModelInfo]:
        if not api_key:
            return list(_FALLBACK_GROQ_MODELS)
        try:
            with httpx.Client(timeout=settings.request_timeout_seconds) as client:
                resp = client.get(f"{GROQ_BASE_URL}/models", headers=self._headers(api_key))
            if resp.status_code != 200:
                return list(_FALLBACK_GROQ_MODELS)
            models: List[ProviderModelInfo] = []
            for item in resp.json().get("data", []):
                mid = item.get("id", "")
                if not mid or any(bad in mid.lower() for bad in ("whisper", "tts", "guard", "embed")):
                    continue
                if item.get("active") is False:
                    continue
                models.append(
                    ProviderModelInfo(
                        id=mid,
                        display_name=mid,
                        description=f"Hosted on Groq (context: {item.get('context_window', 'varies')}).",
                        context_window=item.get("context_window"),
                        supports_json=True,
                        free_tier_note="Subject to Groq Cloud organization limits.",
                        is_recommended="70b-versatile" in mid,
                    )
                )
            models.sort(key=lambda m: (not m.is_recommended, m.id))
            return models or list(_FALLBACK_GROQ_MODELS)
        except Exception:
            return list(_FALLBACK_GROQ_MODELS)

    def validate_key(self, api_key: str) -> Tuple[bool, str, Optional[ClassifiedError]]:
        try:
            with httpx.Client(timeout=settings.request_timeout_seconds) as client:
                resp = client.get(f"{GROQ_BASE_URL}/models", headers=self._headers(api_key))
            if resp.status_code == 200:
                return True, "Groq API key verified.", None
            classified = self.classify_error(resp.status_code, resp.text)
            return False, classified.user_message, classified
        except Exception as exc:
            classified = self.classify_error(None, "", exc)
            return False, classified.user_message, classified

    def check_availability(self, api_key: str, model: Optional[str] = None) -> Tuple[bool, str]:
        ok, msg, _ = self.validate_key(api_key)
        return ok, msg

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
            bubbles, source_language, target_language, glossary, context_summary, previous_dialogue
        )
        payload = {
            "model": selected_model,
            "temperature": 0.35,
            "response_format": {"type": "json_object"},
            "messages": [
                {"role": "system", "content": sys_prompt},
                {"role": "user", "content": user_prompt},
            ],
        }
        try:
            with httpx.Client(timeout=settings.request_timeout_seconds) as client:
                resp = client.post(
                    f"{GROQ_BASE_URL}/chat/completions",
                    headers=self._headers(api_key),
                    json=payload,
                )
        except Exception as exc:
            raise ProviderAPIError(self.classify_error(None, "", exc)) from exc

        if resp.status_code != 200:
            raise ProviderAPIError(self.classify_error(resp.status_code, resp.text))

        data = resp.json()
        raw_text = (data.get("choices") or [{}])[0].get("message", {}).get("content", "")
        translations = parse_and_validate_translations(raw_text, bubbles)
        usage = data.get("usage") or {}
        return ProviderTranslationResult(
            translations=translations,
            provider=self.provider_id,
            model=selected_model,
            input_tokens=int(usage.get("prompt_tokens") or 0),
            output_tokens=int(usage.get("completion_tokens") or 0),
            raw_metadata={"response_model": data.get("model")},
        )

    def get_usage_information(self, api_key: str) -> UsageInfoResult:
        return UsageInfoResult(
            status="unavailable",
            message="Quota information unavailable — Groq does not expose remaining account quota via a standalone endpoint. Locally observed usage is shown instead.",
        )
