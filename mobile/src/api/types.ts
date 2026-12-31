export type TranslationMode = 'auto' | 'my_keys' | 'local';
export type DisplayMode =
  | 'original'
  | 'translated'
  | 'bilingual'
  | 'translated_bubbles'
  | 'bubble_overlay';

export interface User {
  id: string;
  email: string;
  username: string;
  display_name: string;
  avatar_key: string;
  role: string;
  created_at?: string;
}

export interface Comic {
  id: string;
  slug: string;
  title: string;
  authors: string;
  comic_type: string;
  genres: string[];
  synopsis: string;
  status: string;
  original_language: string;
  cover_url: string;
  banner_url: string;
  rating: number;
  views: number;
  is_featured: boolean;
  is_public: boolean;
  allow_shared_cache: boolean;
  chapter_count: number;
  updated_label: string;
  bookmarked: boolean;
  last_chapter_id?: string | null;
  last_page_number?: number;
  glossary_version?: number;
  chapters?: ChapterSummary[];
}

export interface ChapterSummary {
  id: string;
  chapter_number: number;
  title: string;
  page_count: number;
  is_released: boolean;
}

export interface ComicPage {
  id: string;
  page_number: number;
  image_url: string;
  width: number;
  height: number;
  image_hash: string;
}

export interface ChapterDetail {
  id: string;
  comic_id: string;
  comic_title: string;
  original_language: string;
  chapter_number: number;
  title: string;
  prev_chapter_id?: string | null;
  next_chapter_id?: string | null;
  pages: ComicPage[];
}

export interface ProviderConfig {
  id: string;
  config_id: string;
  display_name: string;
  description: string;
  docs_url: string;
  key_prefix_hint: string;
  preferred_model: string;
  auto_select_model: boolean;
  is_enabled: boolean;
  priority: number;
  key_count: number;
  active_key_count: number;
}

export interface ProviderModel {
  id: string;
  display_name: string;
  description: string;
  context_window?: number | null;
  supports_vision: boolean;
  supports_json: boolean;
  free_tier_note: string;
  is_recommended: boolean;
  is_deprecated: boolean;
}

export interface APIKeyItem {
  id: string;
  provider: string;
  provider_id: string;
  key_name: string;
  masked_key: string;
  preferred_model?: string | null;
  project_group_label?: string | null;
  quota_group_status: string;
  priority: number;
  is_enabled: boolean;
  status: string;
  last_used_at?: string | null;
  last_tested_at?: string | null;
  last_error?: string | null;
  last_error_code?: number | null;
  cooldown_until?: string | null;
  requests_count: number;
  success_count: number;
  failure_count: number;
  created_at?: string | null;
}

export interface TranslationPreferences {
  preferred_provider: string;
  provider_order: string[];
  translation_mode: TranslationMode;
  source_language: string;
  target_language: string;
  display_mode: DisplayMode;
  ocr_engine: string;
  auto_translate_next: boolean;
  rotation_enabled: boolean;
  respect_quota_groups: boolean;
  allow_local_fallback: boolean;
}

export interface TranslatedBubble {
  id: string;
  original: string;
  translated: string;
  character: string;
  tone: string;
  bbox: { x: number; y: number; w: number; h: number };
}

export interface PageTranslationResult {
  success: boolean;
  page_id: string;
  comic_id: string;
  chapter_id: string;
  source_language: string;
  target_language: string;
  cache_hit: boolean;
  cache_scope: string;
  provider?: string | null;
  model?: string | null;
  ocr_engine?: string | null;
  bubbles: TranslatedBubble[];
  coord_space?: string;
  original_image_url: string;
  translated_image_url?: string | null;
  error_message?: string | null;
  technical_error?: string | null;
}

export interface TranslationJob {
  id: string;
  comic_id: string;
  chapter_id: string;
  page_id: string;
  source_language: string;
  target_language: string;
  mode: string;
  provider?: string | null;
  model?: string | null;
  priority: number;
  status: string;
  progress: number;
  attempts: number;
  error_message?: string | null;
  technical_error?: string | null;
  created_at?: string | null;
  completed_at?: string | null;
}

export interface GlossaryEntry {
  id: string;
  comic_id: string;
  original_term: string;
  translated_term: string;
  term_type: 'character' | 'attack' | 'honorific' | 'term';
  description: string;
  version: number;
  updated_at?: string | null;
}

export interface LocalModelItem {
  id: string;
  name: string;
  model_type: 'ocr' | 'translation';
  engine: string;
  source_language: string;
  target_language: string;
  size_mb: number;
  required_storage_mb: number;
  description: string;
  install_command: string;
  status: 'not_installed' | 'downloading' | 'installed' | 'error';
  progress: number;
}

export interface LocalModelProbeResult {
  models: LocalModelItem[];
  installed_count: number;
  total_count: number;
  sidecar_connected: boolean;
  environment_label: string;
  checked_at: string;
  ocr_ready: boolean;
  translation_ready: boolean;
}

export interface ServerHealthResult {
  ok: boolean;
  status_code?: number;
  latency_ms: number;
  message: string;
  url: string;
  checked_at: string;
}

export interface PromptEnhanceResult {
  ok: boolean;
  enhanced_prompt: string;
  negative_prompt: string;
  style_tags: string[];
  composition_note: string;
  provider?: string;
  model?: string;
  error_message?: string;
}

export interface DashboardData {
  summary: {
    total_translated_pages: number;
    total_requests: number;
    successful_requests: number;
    failed_requests: number;
    cache_hits: number;
    cache_misses: number;
    cache_hit_rate: number;
    estimated_input_tokens: number;
    estimated_output_tokens: number;
    estimated_total_tokens: number;
    local_translations_completed: number;
    shared_cache_entries: number;
  };
  quota_transparency: {
    has_official_quota: boolean;
    label: string;
    message: string;
  };
  providers: Array<{
    provider: string;
    display_name: string;
    requests: number;
    successful: number;
    failed: number;
    input_tokens: number;
    output_tokens: number;
    translated_pages: number;
    last_error?: string | null;
    quota_source: string;
    quota_note: string;
  }>;
  keys: Array<{
    id: string;
    provider: string;
    key_name: string;
    masked_key: string;
    status: string;
    priority: number;
    requests_made: number;
    successful_requests: number;
    failed_requests: number;
    last_used_at?: string | null;
    last_error?: string | null;
    cooldown_active: boolean;
    cooldown_until?: string | null;
    quota_group_label?: string | null;
    quota_group_status: string;
    quota_source: string;
    quota_note: string;
  }>;
  daily_trend: Array<{
    day: string;
    pages: number;
    cache_hits: number;
    failed?: number;
    tokens: number;
  }>;
}

export interface LanguageOption {
  code: string;
  name: string;
  native: string;
}
