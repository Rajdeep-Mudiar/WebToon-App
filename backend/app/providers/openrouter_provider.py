"""OpenRouter provider implementation (OpenAI-compatible REST API + /auth/key usage)."""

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

OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1"

_FALLBACK_OPENROUTER_MODELS = [
    ProviderModelInfo(
        id="google/gemini-2.0-flash-exp:free",
        display_name="Gemini 2.0 Flash (Free Route)",
        description="Free-routed Flash model via OpenRouter when available.",
        supports_vision=True,
        supports_json=True,
        free_tier_note="Free route availability fluctuates based on OpenRouter capacity.",
        is_recommended=True,
    ),
    ProviderModelInfo(
        id="meta-llama/llama-3.3-70b-instruct:free",
        display_name="Llama 3.3 70B Instruct (Free)",
        description="Strong multilingual instruction model for comic dialogue.",
        supports_json=True,
        free_tier_note="Subject to OpenRouter free-tier rate limits.",
    ),
    ProviderModelInfo(
        id="deepseek/deepseek-chat-v3-0324:free",
        display_name="DeepSeek Chat V3 (Free)",
        description="High-quality Asian language translation & localization.",
        supports_json=True,
        free_tier_note="Subject to OpenRouter free-tier rate limits.",
    ),
]


class OpenRouterProvider(BaseAIProvider):
    provider_id = "openrouter"
    display_name = "OpenRouter"
    description = "Multi-model gateway with free and paid translation model options."
    docs_url = "https://openrouter.ai/docs"
    key_prefix_hint = "sk-or-v1-..."

    def _headers(self, api_key: str) -> Dict[str, str]:
        return {
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
            "HTTP-Referer": settings.public_base_url,
            "X-Title": settings.app_name,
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
                user_message="OpenRouter timed out. Retrying safely.",
                technical_detail=scrub_secrets(str(exc)),
                retryable_same_key=True,
                cooldown_seconds=15,
            )
        if exc is not None and status_code is None:
            return ClassifiedError(
                category="network",
                status_code=None,
                user_message="Could not reach OpenRouter. Please check your network.",
                technical_detail=scrub_secrets(str(exc)),
                retryable_same_key=True,
                cooldown_seconds=20,
            )
        if status_code == 401:
            return ClassifiedError(
                category="unauthorized",
                status_code=401,
                user_message="Your OpenRouter API key is invalid. Please update it.",
                technical_detail=safe_body,
                should_rotate_quota_group=True,
                mark_key_status="invalid",
            )
        if status_code == 402:
            return ClassifiedError(
                category="daily_quota",
                status_code=402,
                user_message="Your OpenRouter account credits are exhausted. Switching to another eligible provider.",
                technical_detail=safe_body,
                should_rotate_quota_group=True,
                mark_key_status="daily_exhausted",
                cooldown_seconds=3600,
            )
        if status_code == 403:
            return ClassifiedError(
                category="forbidden",
                status_code=403,
                user_message="Your OpenRouter API key is restricted from accessing this model.",
                technical_detail=safe_body,
                should_rotate_quota_group=True,
                mark_key_status="forbidden",
            )
        if status_code == 429:
            is_daily = "daily" in lower or "per day" in lower
            return ClassifiedError(
                category="daily_quota" if is_daily else "rate_limit",
                status_code=429,
                user_message="OpenRouter temporarily rate-limited this key. Evaluating another eligible provider.",
                technical_detail=safe_body,
                should_rotate_quota_group=True,
                mark_key_status="daily_exhausted" if is_daily else "rate_limited",
                cooldown_seconds=3600 * 6 if is_daily else 60,
            )
        if status_code == 400:
            return ClassifiedError(
                category="bad_request",
                status_code=400,
                user_message="OpenRouter rejected the request parameters. Check your selected model.",
                technical_detail=safe_body,
                should_rotate_quota_group=False,
            )
        if status_code and status_code >= 500:
            return ClassifiedError(
                category="server_error",
                status_code=status_code,
                user_message="OpenRouter is temporarily unavailable.",
                technical_detail=safe_body,
                retryable_same_key=True,
                should_rotate_quota_group=True,
                cooldown_seconds=30,
            )
        return ClassifiedError(
            category="unknown",
            status_code=status_code,
            user_message="OpenRouter could not complete the request.",
            technical_detail=safe_body,
            should_rotate_quota_group=True,
            mark_key_status="error",
            cooldown_seconds=30,
        )

    def list_models(self, api_key: Optional[str] = None) -> List[ProviderModelInfo]:
        try:
            with httpx.Client(timeout=settings.request_timeout_seconds) as client:
                headers = self._headers(api_key) if api_key else {}
                resp = client.get(f"{OPENROUTER_BASE_URL}/models", headers=headers)
            if resp.status_code != 200:
                return list(_FALLBACK_OPENROUTER_MODELS)
            data = resp.json().get("data", [])
            models: List[ProviderModelInfo] = []
            for item in data:
                mid = item.get("id", "")
                if not mid:
                    continue
                is_free = mid.endswith(":free")
                if not is_free and not any(
                    k in mid for k in ("gemini", "deepseek", "llama-3.3", "qwen", "gpt-4o-mini")
                ):
                    continue
                models.append(
                    ProviderModelInfo(
                        id=mid,
                        display_name=item.get("name") or mid,
                        description=(item.get("description") or "")[:200],
                        context_window=item.get("context_length"),
                        supports_vision="vision" in mid or "gemini" in mid or "gpt-4o" in mid,
                        supports_json=True,
                        free_tier_note=(
                            "Free-routed model; subject to OpenRouter rate limits."
                            if is_free
                            else "Uses your OpenRouter credit balance."
                        ),
                        is_recommended=is_free and "gemini" in mid,
                    )
                )
            models.sort(key=lambda m: (not m.is_recommended, not m.id.endswith(":free"), m.id))
            return models[:40] or list(_FALLBACK_OPENROUTER_MODELS)
        except Exception:
            return list(_FALLBACK_OPENROUTER_MODELS)

    def validate_key(self, api_key: str) -> Tuple[bool, str, Optional[ClassifiedError]]:
        try:
            with httpx.Client(timeout=settings.request_timeout_seconds) as client:
                resp = client.get(f"{OPENROUTER_BASE_URL}/auth/key", headers=self._headers(api_key))
            if resp.status_code == 200:
                return True, "OpenRouter API key verified.", None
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
                    f"{OPENROUTER_BASE_URL}/chat/completions",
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
        try:
            with httpx.Client(timeout=10.0) as client:
                resp = client.get(f"{OPENROUTER_BASE_URL}/auth/key", headers=self._headers(api_key))
            if resp.status_code != 200:
                return UsageInfoResult(status="unavailable", message="Quota information unavailable.")
            d = resp.json().get("data") or {}
            limit = d.get("limit")
            usage = d.get("usage")
            remaining = d.get("limit_remaining")
            if limit is None and usage is None:
                return UsageInfoResult(status="unavailable", message="Quota information unavailable.")
            return UsageInfoResult(
                status="official",
                message="Official OpenRouter key usage reported by provider.",
                limit=float(limit) if limit is not None else None,
                usage=float(usage) if usage is not None else None,
                remaining=float(remaining) if remaining is not None else None,
                details={"is_free_tier": d.get("is_free_tier")},
            )
        except Exception:
            return UsageInfoResult(status="unavailable", message="Quota information unavailable.")
