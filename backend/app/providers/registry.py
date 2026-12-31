"""Extensible provider registry so new AI services plug in without rewriting the engine."""

from __future__ import annotations

from typing import Dict, List, Type

from app.providers.base import BaseAIProvider
from app.providers.gemini_provider import GeminiProvider
from app.providers.groq_provider import GroqProvider
from app.providers.openrouter_provider import OpenRouterProvider

_REGISTRY: Dict[str, BaseAIProvider] = {}


def register_provider(provider: BaseAIProvider) -> None:
    _REGISTRY[provider.provider_id.lower()] = provider


def get_provider(provider_id: str) -> BaseAIProvider:
    key = (provider_id or "").lower()
    if key not in _REGISTRY:
        raise KeyError(f"Unsupported AI provider: {provider_id}")
    return _REGISTRY[key]


def list_registered_providers() -> List[BaseAIProvider]:
    return list(_REGISTRY.values())


def register_provider_class(provider_cls: Type[BaseAIProvider]) -> None:
    register_provider(provider_cls())


# Register built-in providers
register_provider(GeminiProvider())
register_provider(OpenRouterProvider())
register_provider(GroqProvider())
