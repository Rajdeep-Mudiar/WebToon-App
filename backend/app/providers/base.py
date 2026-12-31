"""Base interface, shared comic translation prompt builder, JSON validator, and error classifier."""

from __future__ import annotations

import json
import re
from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional, Tuple


SUPPORTED_LANGUAGES: List[Dict[str, str]] = [
    {"code": "auto", "name": "Auto Detect", "native": "Auto"},
    {"code": "en", "name": "English", "native": "English"},
    {"code": "hi", "name": "Hindi", "native": "हिन्दी"},
    {"code": "as", "name": "Assamese", "native": "অসমীয়া"},
    {"code": "bn", "name": "Bengali", "native": "বাংলা"},
    {"code": "ja", "name": "Japanese", "native": "日本語"},
    {"code": "ko", "name": "Korean", "native": "한국어"},
    {"code": "zh", "name": "Chinese", "native": "中文"},
    {"code": "es", "name": "Spanish", "native": "Español"},
    {"code": "fr", "name": "French", "native": "Français"},
    {"code": "de", "name": "German", "native": "Deutsch"},
    {"code": "pt", "name": "Portuguese", "native": "Português"},
    {"code": "id", "name": "Indonesian", "native": "Bahasa Indonesia"},
    {"code": "th", "name": "Thai", "native": "ไทย"},
    {"code": "vi", "name": "Vietnamese", "native": "Tiếng Việt"},
]

LANGUAGE_NAME_MAP: Dict[str, str] = {item["code"]: item["name"] for item in SUPPORTED_LANGUAGES}


@dataclass
class ProviderModelInfo:
    id: str
    display_name: str
    description: str = ""
    context_window: Optional[int] = None
    supports_vision: bool = False
    supports_json: bool = True
    free_tier_note: str = "Quota depends on your provider account tier."
    is_recommended: bool = False
    is_deprecated: bool = False


@dataclass
class ClassifiedError:
    category: str  # rate_limit | daily_quota | unauthorized | forbidden | bad_request | server_error | timeout | network | model_not_found | unknown
    status_code: Optional[int]
    user_message: str
    technical_detail: str
    retryable_same_key: bool = False
    should_rotate_quota_group: bool = False
    mark_key_status: Optional[str] = None  # invalid | forbidden | rate_limited | daily_exhausted | error
    cooldown_seconds: int = 0


@dataclass
class TranslationBubbleInput:
    id: str
    text: str
    speaker_hint: Optional[str] = None


@dataclass
class TranslationBubbleOutput:
    id: str
    original: str
    translated: str
    character: str = "Unknown"
    tone: str = "neutral"


@dataclass
class ProviderTranslationResult:
    translations: List[TranslationBubbleOutput]
    provider: str
    model: str
    input_tokens: int = 0
    output_tokens: int = 0
    raw_metadata: Dict[str, Any] = field(default_factory=dict)


@dataclass
class UsageInfoResult:
    status: str  # official | unavailable
    message: str
    limit: Optional[float] = None
    usage: Optional[float] = None
    remaining: Optional[float] = None
    reset_at: Optional[str] = None
    details: Dict[str, Any] = field(default_factory=dict)


class ProviderAPIError(Exception):
    def __init__(self, classified: ClassifiedError) -> None:
        super().__init__(classified.user_message)
        self.classified = classified


def build_comic_translation_prompt(
    bubbles: List[TranslationBubbleInput],
    source_language: str,
    target_language: str,
    glossary: Optional[List[Dict[str, str]]] = None,
    context_summary: str = "",
    previous_dialogue: Optional[List[str]] = None,
) -> Tuple[str, str]:
    """Return (system_instruction, user_prompt) optimized for comic/manga localization."""
    src_name = (
        "Auto-detected source language"
        if source_language == "auto"
        else LANGUAGE_NAME_MAP.get(source_language, source_language)
    )
    tgt_name = LANGUAGE_NAME_MAP.get(target_language, target_language)

    system_instruction = (
        "You are a senior comic, manga, manhwa, and manhua localization translator.\n"
        f"Translate dialogue from {src_name} into natural, expressive {tgt_name}.\n"
        "Requirements:\n"
        "- Preserve original meaning, character personalities, emotions, humor, and sarcasm.\n"
        "- Preserve cultural context, relationships, and honorifics where appropriate (e.g., -san, -kun, -senpai, oppa, hyung).\n"
        "- Keep character names and glossary terminology strictly consistent.\n"
        "- Avoid stiff literal translations; produce concise, punchy dialogue that fits inside comic speech bubbles.\n"
        "- Translate ALL bubbles in one batch and keep every `id` identical to the input.\n"
        "- Return ONLY strict valid JSON with no markdown commentary.\n"
        'Output schema:\n{"translations":[{"id":"bubble_1","original":"...","translated":"...","character":"...","tone":"..."}]}'
    )

    payload: Dict[str, Any] = {
        "source_language": source_language,
        "target_language": target_language,
        "bubbles": [
            {"id": b.id, "text": b.text, **({"speaker_hint": b.speaker_hint} if b.speaker_hint else {})}
            for b in bubbles
        ],
    }
    if glossary:
        payload["glossary_constraints"] = [
            {
                "original": g["original_term"],
                "translated": g["translated_term"],
                "type": g.get("term_type", "term"),
            }
            for g in glossary[:60]
        ]
    if context_summary:
        payload["chapter_context"] = context_summary[:600]
    if previous_dialogue:
        payload["recent_dialogue"] = previous_dialogue[-8:]

    user_prompt = (
        "Localize every speech bubble below according to the glossary and context.\n"
        f"{json.dumps(payload, ensure_ascii=False)}"
    )
    return system_instruction, user_prompt


def _extract_json_block(raw_text: str) -> str:
    text = (raw_text or "").strip()
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?\s*", "", text, flags=re.IGNORECASE)
        text = re.sub(r"\s*```$", "", text)
    start = text.find("{")
    end = text.rfind("}")
    if start != -1 and end != -1 and end > start:
        return text[start : end + 1]
    return text


def parse_and_validate_translations(
    raw_text: str,
    input_bubbles: List[TranslationBubbleInput],
) -> List[TranslationBubbleOutput]:
    """Validate structured JSON output from an AI provider against input bubble IDs."""
    json_str = _extract_json_block(raw_text)
    try:
        parsed = json.loads(json_str)
    except json.JSONDecodeError as exc:
        raise ValueError(f"AI returned malformed JSON: {exc}") from exc

    if not isinstance(parsed, dict) or not isinstance(parsed.get("translations"), list):
        raise ValueError("AI JSON missing required 'translations' list.")

    input_map = {b.id: b.text for b in input_bubbles}
    output_map: Dict[str, TranslationBubbleOutput] = {}

    for item in parsed["translations"]:
        if not isinstance(item, dict):
            continue
        bid = str(item.get("id", "")).strip()
        if bid not in input_map:
            continue
        translated = str(item.get("translated", "")).strip()
        if not translated:
            continue
        output_map[bid] = TranslationBubbleOutput(
            id=bid,
            original=str(item.get("original") or input_map[bid]),
            translated=translated,
            character=str(item.get("character") or "Unknown").strip()[:80],
            tone=str(item.get("tone") or "neutral").strip()[:40],
        )

    missing = [b.id for b in input_bubbles if b.id not in output_map]
    if missing:
        raise ValueError(f"AI response incomplete; missing translations for bubbles: {', '.join(missing)}")

    # Preserve exact input ordering
    return [output_map[b.id] for b in input_bubbles]


class BaseAIProvider(ABC):
    """Modular contract implemented by every AI translation provider."""

    provider_id: str
    display_name: str
    description: str
    docs_url: str
    key_prefix_hint: str

    @abstractmethod
    def validate_key(self, api_key: str) -> Tuple[bool, str, Optional[ClassifiedError]]:
        """Verify that an API key works with the provider."""

    @abstractmethod
    def list_models(self, api_key: Optional[str] = None) -> List[ProviderModelInfo]:
        """List currently compatible models for this provider."""

    @abstractmethod
    def check_availability(self, api_key: str, model: Optional[str] = None) -> Tuple[bool, str]:
        """Verify provider and model availability."""

    @abstractmethod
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
        """Translate a batched list of speech bubbles for one comic page."""

    @abstractmethod
    def get_usage_information(self, api_key: str) -> UsageInfoResult:
        """Fetch official usage info if exposed by the provider; otherwise return unavailable."""

    @abstractmethod
    def classify_error(
        self,
        status_code: Optional[int],
        body: str = "",
        exc: Optional[Exception] = None,
    ) -> ClassifiedError:
        """Translate raw HTTP/provider errors into compliant rotation & user-safe messages."""

    def resolve_auto_model(self, api_key: Optional[str] = None) -> str:
        """Select the best available compatible model without hardcoding deprecated IDs."""
        models = self.list_models(api_key)
        for m in models:
            if m.is_recommended and not m.is_deprecated:
                return m.id
        for m in models:
            if not m.is_deprecated:
                return m.id
        if models:
            return models[0].id
        raise ValueError(f"No compatible models found for provider {self.display_name}.")
