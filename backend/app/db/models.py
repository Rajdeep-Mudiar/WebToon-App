"""Database ORM models for users, comics, AI providers, keys, quotas, cache, jobs, glossary, and analytics."""

from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Optional

from sqlalchemy import (
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.database import Base


def _uuid() -> str:
    return str(uuid.uuid4())


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


class User(Base):
    __tablename__ = "users"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True, nullable=False)
    username: Mapped[str] = mapped_column(String(80), unique=True, index=True, nullable=False)
    display_name: Mapped[str] = mapped_column(String(120), nullable=False)
    avatar_key: Mapped[str] = mapped_column(String(64), default="avatar_lavender_girl.png")
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    role: Mapped[str] = mapped_column(String(32), default="reader")  # reader | creator | admin
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)

    ai_providers: Mapped[list["UserAIProvider"]] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )
    api_keys: Mapped[list["UserAPIKey"]] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )


class Comic(Base):
    __tablename__ = "comics"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    slug: Mapped[str] = mapped_column(String(120), unique=True, index=True, nullable=False)
    title: Mapped[str] = mapped_column(String(200), nullable=False, index=True)
    authors: Mapped[str] = mapped_column(String(200), default="KawaiiToon Studio")
    comic_type: Mapped[str] = mapped_column(String(32), default="Manga", index=True)  # Manga | Manhwa | Manhua
    genres_json: Mapped[str] = mapped_column(Text, default="[]")
    synopsis: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String(32), default="Ongoing")
    original_language: Mapped[str] = mapped_column(String(16), default="ja")
    cover_url: Mapped[str] = mapped_column(String(500), default="")
    banner_url: Mapped[str] = mapped_column(String(500), default="")
    rating: Mapped[float] = mapped_column(Float, default=4.8)
    views: Mapped[int] = mapped_column(Integer, default=12400)
    is_featured: Mapped[bool] = mapped_column(Boolean, default=False)
    is_public: Mapped[bool] = mapped_column(Boolean, default=True)
    allow_shared_cache: Mapped[bool] = mapped_column(Boolean, default=True)
    creator_id: Mapped[Optional[str]] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    glossary_version: Mapped[int] = mapped_column(Integer, default=1)
    updated_label: Mapped[str] = mapped_column(String(64), default="2h ago")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)

    chapters: Mapped[list["Chapter"]] = relationship(
        back_populates="comic", cascade="all, delete-orphan", order_by="Chapter.chapter_number"
    )


class Chapter(Base):
    __tablename__ = "chapters"
    __table_args__ = (
        UniqueConstraint("comic_id", "chapter_number", name="uq_comic_chapter_number"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    comic_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("comics.id", ondelete="CASCADE"), index=True, nullable=False
    )
    chapter_number: Mapped[int] = mapped_column(Integer, nullable=False)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    is_released: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)

    comic: Mapped["Comic"] = relationship(back_populates="chapters")
    pages: Mapped[list["ComicPage"]] = relationship(
        back_populates="chapter", cascade="all, delete-orphan", order_by="ComicPage.page_number"
    )


class ComicPage(Base):
    __tablename__ = "comic_pages"
    __table_args__ = (
        UniqueConstraint("chapter_id", "page_number", name="uq_chapter_page_number"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    chapter_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("chapters.id", ondelete="CASCADE"), index=True, nullable=False
    )
    page_number: Mapped[int] = mapped_column(Integer, nullable=False)
    image_path: Mapped[str] = mapped_column(String(500), nullable=False)
    image_url: Mapped[str] = mapped_column(String(500), nullable=False)
    image_hash: Mapped[str] = mapped_column(String(64), index=True, nullable=False)
    width: Mapped[int] = mapped_column(Integer, default=800)
    height: Mapped[int] = mapped_column(Integer, default=1200)
    # Optional embedded ground-truth bubble metadata for sample pages when no external OCR engine is installed
    seed_bubbles_json: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)

    chapter: Mapped["Chapter"] = relationship(back_populates="pages")


class Bookmark(Base):
    __tablename__ = "bookmarks"
    __table_args__ = (
        UniqueConstraint("user_id", "comic_id", name="uq_user_comic_bookmark"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    comic_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("comics.id", ondelete="CASCADE"), index=True, nullable=False
    )
    last_chapter_id: Mapped[Optional[str]] = mapped_column(String(36), nullable=True)
    last_page_number: Mapped[int] = mapped_column(Integer, default=1)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)


class UserTranslationPreference(Base):
    __tablename__ = "user_translation_preferences"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), unique=True, nullable=False
    )
    preferred_provider: Mapped[str] = mapped_column(String(48), default="gemini")
    provider_order_json: Mapped[str] = mapped_column(
        Text, default='["gemini","openrouter","groq"]'
    )
    translation_mode: Mapped[str] = mapped_column(String(32), default="auto")  # auto | my_keys | local
    source_language: Mapped[str] = mapped_column(String(16), default="auto")
    target_language: Mapped[str] = mapped_column(String(16), default="en")
    display_mode: Mapped[str] = mapped_column(String(32), default="bubble_overlay")
    ocr_engine: Mapped[str] = mapped_column(String(32), default="auto")
    auto_translate_next: Mapped[bool] = mapped_column(Boolean, default=True)
    rotation_enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    respect_quota_groups: Mapped[bool] = mapped_column(Boolean, default=True)
    allow_local_fallback: Mapped[bool] = mapped_column(Boolean, default=True)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utcnow, onupdate=_utcnow
    )


class UserAIProvider(Base):
    __tablename__ = "user_ai_providers"
    __table_args__ = (
        UniqueConstraint("user_id", "provider", name="uq_user_provider"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    provider: Mapped[str] = mapped_column(String(48), nullable=False)  # gemini | openrouter | groq | ...
    preferred_model: Mapped[str] = mapped_column(String(120), default="auto")
    auto_select_model: Mapped[bool] = mapped_column(Boolean, default=True)
    is_enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    priority: Mapped[int] = mapped_column(Integer, default=1)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utcnow, onupdate=_utcnow
    )

    user: Mapped["User"] = relationship(back_populates="ai_providers")
    api_keys: Mapped[list["UserAPIKey"]] = relationship(
        back_populates="provider_config", cascade="all, delete-orphan"
    )


class APIQuotaGroup(Base):
    __tablename__ = "api_quota_groups"
    __table_args__ = (
        UniqueConstraint("provider", "project_fingerprint", name="uq_provider_project_fp"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    provider: Mapped[str] = mapped_column(String(48), nullable=False, index=True)
    project_fingerprint: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    display_label: Mapped[str] = mapped_column(String(120), default="Default Quota Group")
    quota_status: Mapped[str] = mapped_column(
        String(32), default="available"
    )  # available | rate_limited | daily_exhausted | unknown
    cooldown_until: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    daily_reset_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    last_error_code: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    last_checked_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)


class UserAPIKey(Base):
    __tablename__ = "user_api_keys"
    __table_args__ = (
        Index("ix_user_api_keys_user_provider_prio", "user_id", "provider_id", "priority"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    provider_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("user_ai_providers.id", ondelete="CASCADE"), index=True, nullable=False
    )
    quota_group_id: Mapped[Optional[str]] = mapped_column(
        String(36), ForeignKey("api_quota_groups.id", ondelete="SET NULL"), nullable=True
    )
    key_name: Mapped[str] = mapped_column(String(120), nullable=False)
    encrypted_key: Mapped[str] = mapped_column(Text, nullable=False)
    key_fingerprint: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    masked_key: Mapped[str] = mapped_column(String(64), nullable=False)
    preferred_model: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    project_group_label: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    priority: Mapped[int] = mapped_column(Integer, default=1)
    is_enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    # active | disabled | rate_limited | invalid | forbidden | daily_exhausted | error
    status: Mapped[str] = mapped_column(String(32), default="active")
    last_used_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    last_tested_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    last_error: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    last_error_code: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    cooldown_until: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    consecutive_failures: Mapped[int] = mapped_column(Integer, default=0)
    requests_count: Mapped[int] = mapped_column(Integer, default=0)
    success_count: Mapped[int] = mapped_column(Integer, default=0)
    failure_count: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utcnow, onupdate=_utcnow
    )

    user: Mapped["User"] = relationship(back_populates="api_keys")
    provider_config: Mapped["UserAIProvider"] = relationship(back_populates="api_keys")
    quota_group: Mapped[Optional["APIQuotaGroup"]] = relationship()


class OCRCache(Base):
    __tablename__ = "ocr_cache"
    __table_args__ = (
        UniqueConstraint("image_hash", "ocr_version", "language_hint", name="uq_ocr_cache_key"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    image_hash: Mapped[str] = mapped_column(String(64), index=True, nullable=False)
    ocr_version: Mapped[str] = mapped_column(String(64), nullable=False)
    language_hint: Mapped[str] = mapped_column(String(16), default="auto")
    detected_language: Mapped[str] = mapped_column(String(16), default="ja")
    engine_used: Mapped[str] = mapped_column(String(64), default="opencv-bubble")
    bubbles_json: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)


class TranslationCache(Base):
    __tablename__ = "translation_cache"
    __table_args__ = (
        Index("ix_translation_cache_page_lang", "page_id", "target_language", "cache_scope"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    cache_key: Mapped[str] = mapped_column(String(128), unique=True, index=True, nullable=False)
    comic_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("comics.id", ondelete="CASCADE"), index=True, nullable=False
    )
    chapter_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("chapters.id", ondelete="CASCADE"), index=True, nullable=False
    )
    page_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("comic_pages.id", ondelete="CASCADE"), index=True, nullable=False
    )
    image_hash: Mapped[str] = mapped_column(String(64), index=True, nullable=False)
    source_language: Mapped[str] = mapped_column(String(16), nullable=False)
    target_language: Mapped[str] = mapped_column(String(16), nullable=False)
    ocr_version: Mapped[str] = mapped_column(String(64), nullable=False)
    engine_version: Mapped[str] = mapped_column(String(96), nullable=False)
    glossary_version: Mapped[int] = mapped_column(Integer, default=1)
    render_version: Mapped[str] = mapped_column(String(64), nullable=False)
    translated_text: Mapped[str] = mapped_column(Text, nullable=False)  # JSON array of bubbles
    translation_metadata: Mapped[str] = mapped_column(Text, default="{}")
    rendered_image_path: Mapped[Optional[str]] = mapped_column(String(500), nullable=True)
    rendered_image_url: Mapped[Optional[str]] = mapped_column(String(500), nullable=True)
    # public | creator_authorized | private
    cache_scope: Mapped[str] = mapped_column(String(32), default="public", index=True)
    owner_user_id: Mapped[Optional[str]] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True
    )
    hit_count: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)
    expires_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)


class TranslationJob(Base):
    __tablename__ = "translation_jobs"
    __table_args__ = (
        Index("ix_translation_jobs_status_prio", "status", "priority", "created_at"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    comic_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("comics.id", ondelete="CASCADE"), index=True, nullable=False
    )
    chapter_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("chapters.id", ondelete="CASCADE"), index=True, nullable=False
    )
    page_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("comic_pages.id", ondelete="CASCADE"), index=True, nullable=False
    )
    cache_key: Mapped[str] = mapped_column(String(128), index=True, nullable=False)
    source_language: Mapped[str] = mapped_column(String(16), default="auto")
    target_language: Mapped[str] = mapped_column(String(16), default="en")
    mode: Mapped[str] = mapped_column(String(32), default="auto")
    provider: Mapped[Optional[str]] = mapped_column(String(48), nullable=True)
    model: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    # 1 = current page, 2 = next page, 3 = chapter remaining, 4 = future chapter
    priority: Mapped[int] = mapped_column(Integer, default=1)
    # queued | running | completed | failed | cancelled | paused
    status: Mapped[str] = mapped_column(String(32), default="queued", index=True)
    progress: Mapped[int] = mapped_column(Integer, default=0)
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    error_message: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    technical_error: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)
    started_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    completed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)


class TranslationUsage(Base):
    __tablename__ = "translation_usage"
    __table_args__ = (
        Index("ix_usage_user_created", "user_id", "created_at"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    provider: Mapped[str] = mapped_column(String(48), index=True, nullable=False)
    model: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    key_id: Mapped[Optional[str]] = mapped_column(
        String(36), ForeignKey("user_api_keys.id", ondelete="SET NULL"), nullable=True
    )
    request_count: Mapped[int] = mapped_column(Integer, default=1)
    input_tokens: Mapped[int] = mapped_column(Integer, default=0)
    output_tokens: Mapped[int] = mapped_column(Integer, default=0)
    translated_pages: Mapped[int] = mapped_column(Integer, default=0)
    cache_hit: Mapped[bool] = mapped_column(Boolean, default=False)
    is_local: Mapped[bool] = mapped_column(Boolean, default=False)
    latency_ms: Mapped[int] = mapped_column(Integer, default=0)
    status: Mapped[str] = mapped_column(String(32), default="success")  # success | failed | cache_hit
    error_code: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)


class ComicGlossary(Base):
    __tablename__ = "comic_glossary"
    __table_args__ = (
        UniqueConstraint("comic_id", "original_term", name="uq_comic_glossary_term"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    comic_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("comics.id", ondelete="CASCADE"), index=True, nullable=False
    )
    original_term: Mapped[str] = mapped_column(String(200), nullable=False)
    translated_term: Mapped[str] = mapped_column(String(200), nullable=False)
    term_type: Mapped[str] = mapped_column(String(48), default="character")  # character | attack | honorific | term
    description: Mapped[str] = mapped_column(Text, default="")
    created_by: Mapped[Optional[str]] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    version: Mapped[int] = mapped_column(Integer, default=1)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utcnow, onupdate=_utcnow
    )


class ComicContextMemory(Base):
    __tablename__ = "comic_context_memory"
    __table_args__ = (
        UniqueConstraint("comic_id", "chapter_id", name="uq_comic_chapter_context"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    comic_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("comics.id", ondelete="CASCADE"), index=True, nullable=False
    )
    chapter_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("chapters.id", ondelete="CASCADE"), index=True, nullable=False
    )
    summary: Mapped[str] = mapped_column(Text, default="")
    recent_dialogue_json: Mapped[str] = mapped_column(Text, default="[]")
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utcnow, onupdate=_utcnow
    )


class TranslationReport(Base):
    __tablename__ = "translation_reports"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    comic_id: Mapped[str] = mapped_column(String(36), ForeignKey("comics.id", ondelete="CASCADE"))
    page_id: Mapped[str] = mapped_column(String(36), ForeignKey("comic_pages.id", ondelete="CASCADE"))
    bubble_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    target_language: Mapped[str] = mapped_column(String(16), default="en")
    current_translation: Mapped[str] = mapped_column(Text, default="")
    suggested_translation: Mapped[str] = mapped_column(Text, default="")
    reason: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String(32), default="open")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)


class LocalModelRecord(Base):
    __tablename__ = "local_models"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    model_type: Mapped[str] = mapped_column(String(32), nullable=False)  # ocr | translation
    engine: Mapped[str] = mapped_column(String(48), nullable=False)  # paddleocr | easyocr | argostranslate | opus_mt
    source_language: Mapped[str] = mapped_column(String(16), default="auto")
    target_language: Mapped[str] = mapped_column(String(16), default="en")
    size_mb: Mapped[int] = mapped_column(Integer, nullable=False)
    required_storage_mb: Mapped[int] = mapped_column(Integer, nullable=False)
    description: Mapped[str] = mapped_column(Text, default="")
    install_command: Mapped[str] = mapped_column(String(255), default="")
    status: Mapped[str] = mapped_column(String(32), default="not_installed")  # not_installed | downloading | installed | error
    progress: Mapped[int] = mapped_column(Integer, default=0)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utcnow, onupdate=_utcnow
    )
