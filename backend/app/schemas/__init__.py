"""Pydantic request/response schemas for all API endpoints."""

from __future__ import annotations

from typing import Any, Dict, List, Optional

from pydantic import BaseModel, Field


class RegisterRequest(BaseModel):
    email: str = Field(..., min_length=5, max_length=255)
    username: str = Field(..., min_length=2, max_length=60)
    display_name: str = Field(..., min_length=1, max_length=100)
    password: str = Field(..., min_length=6, max_length=128)
    avatar_key: str = "avatar_lavender_girl.png"


class LoginRequest(BaseModel):
    email: str
    password: str


class ProfileUpdateRequest(BaseModel):
    display_name: Optional[str] = Field(None, min_length=1, max_length=100)
    avatar_key: Optional[str] = None


class ProviderUpdateRequest(BaseModel):
    preferred_model: Optional[str] = None
    auto_select_model: Optional[bool] = None
    is_enabled: Optional[bool] = None
    priority: Optional[int] = Field(None, ge=1, le=20)


class CreateAPIKeyRequest(BaseModel):
    provider: str = Field(..., min_length=2, max_length=48)
    key_name: str = Field(..., min_length=1, max_length=120)
    api_key: str = Field(..., min_length=8, max_length=500)
    preferred_model: Optional[str] = None
    project_group_label: Optional[str] = Field(None, max_length=120)
    priority: Optional[int] = Field(None, ge=1, le=100)
    is_enabled: bool = True


class UpdateAPIKeyRequest(BaseModel):
    key_name: Optional[str] = Field(None, min_length=1, max_length=120)
    api_key: Optional[str] = Field(None, min_length=8, max_length=500)
    preferred_model: Optional[str] = None
    project_group_label: Optional[str] = Field(None, max_length=120)
    priority: Optional[int] = Field(None, ge=1, le=100)
    is_enabled: Optional[bool] = None


class ReorderKeysRequest(BaseModel):
    ordered_key_ids: List[str] = Field(..., min_length=1)


class TestUnsavedKeyRequest(BaseModel):
    provider: str
    api_key: str = Field(..., min_length=8)


class PreferencesUpdateRequest(BaseModel):
    preferred_provider: Optional[str] = None
    provider_order: Optional[List[str]] = None
    translation_mode: Optional[str] = Field(None, pattern="^(auto|my_keys|local)$")
    source_language: Optional[str] = None
    target_language: Optional[str] = None
    display_mode: Optional[str] = Field(
        None, pattern="^(original|translated|bilingual|translated_bubbles|bubble_overlay)$"
    )
    ocr_engine: Optional[str] = None
    auto_translate_next: Optional[bool] = None
    rotation_enabled: Optional[bool] = None
    respect_quota_groups: Optional[bool] = None
    allow_local_fallback: Optional[bool] = None


class TranslatePageRequest(BaseModel):
    page_id: str
    target_language: str = "en"
    source_language: str = "auto"
    mode: Optional[str] = Field(None, pattern="^(auto|my_keys|local)$")
    preferred_provider: Optional[str] = None
    ocr_engine: str = "auto"
    force_refresh: bool = False


class TranslateChapterRequest(BaseModel):
    chapter_id: str
    current_page_number: int = 1
    target_language: str = "en"
    source_language: str = "auto"
    mode: str = Field("auto", pattern="^(auto|my_keys|local)$")


class TranslationReportRequest(BaseModel):
    comic_id: str
    page_id: str
    bubble_id: Optional[str] = None
    target_language: str = "en"
    current_translation: str = ""
    suggested_translation: str = ""
    reason: str = Field(..., min_length=3, max_length=600)


class GlossaryEntryRequest(BaseModel):
    original_term: str = Field(..., min_length=1, max_length=200)
    translated_term: str = Field(..., min_length=1, max_length=200)
    term_type: str = Field("character", pattern="^(character|attack|honorific|term)$")
    description: str = Field("", max_length=500)


class BookmarkUpdateRequest(BaseModel):
    last_chapter_id: Optional[str] = None
    last_page_number: int = 1


class APIResponse(BaseModel):
    ok: bool = True
    data: Any = None
    message: Optional[str] = None
    meta: Dict[str, Any] = Field(default_factory=dict)
