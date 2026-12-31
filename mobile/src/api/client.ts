/**
 * Typed REST API client for KawaiiToon backend.
 * SECURITY: Only the session JWT token is stored locally — AI provider API keys are NEVER stored in frontend storage.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

import type {
  APIKeyItem,
  ChapterDetail,
  Comic,
  DashboardData,
  GlossaryEntry,
  LanguageOption,
  LocalModelItem,
  PageTranslationResult,
  ProviderConfig,
  ProviderModel,
  TranslationJob,
  TranslationPreferences,
  User,
} from './types';

const TOKEN_STORAGE_KEY = 'kawaiitoon_auth_jwt';
const BASE_URL_STORAGE_KEY = 'kawaiitoon_api_base_url';

function defaultBaseUrl(): string {
  if (Platform.OS === 'android') {
    return 'http://10.0.2.2:8000';
  }
  return 'http://localhost:8000';
}

let cachedBaseUrl = defaultBaseUrl();
let cachedToken: string | null = null;

export async function initApiClient(): Promise<void> {
  try {
    const [savedUrl, savedToken] = await Promise.all([
      AsyncStorage.getItem(BASE_URL_STORAGE_KEY),
      AsyncStorage.getItem(TOKEN_STORAGE_KEY),
    ]);
    if (savedUrl) cachedBaseUrl = savedUrl.replace(/\/+$/, '');
    if (savedToken) cachedToken = savedToken;
  } catch {
    // Keep defaults
  }
}

export function getApiBaseUrl(): string {
  return cachedBaseUrl;
}

export async function setApiBaseUrl(url: string): Promise<void> {
  const cleaned = url.trim().replace(/\/+$/, '');
  cachedBaseUrl = cleaned || defaultBaseUrl();
  await AsyncStorage.setItem(BASE_URL_STORAGE_KEY, cachedBaseUrl);
}

export function getStoredToken(): string | null {
  return cachedToken;
}

export async function setStoredToken(token: string | null): Promise<void> {
  cachedToken = token;
  if (token) {
    await AsyncStorage.setItem(TOKEN_STORAGE_KEY, token);
  } else {
    await AsyncStorage.removeItem(TOKEN_STORAGE_KEY);
  }
}

export function resolveMediaUrl(relativeOrAbsolute?: string | null): string {
  if (!relativeOrAbsolute) return '';
  if (relativeOrAbsolute.startsWith('http://') || relativeOrAbsolute.startsWith('https://')) {
    return relativeOrAbsolute;
  }
  return `${cachedBaseUrl}${relativeOrAbsolute.startsWith('/') ? '' : '/'}${relativeOrAbsolute}`;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function request<T>(
  path: string,
  options: { method?: string; body?: unknown; auth?: boolean } = {}
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (options.auth !== false && cachedToken) {
    headers.Authorization = `Bearer ${cachedToken}`;
  }

  let resp: Response;
  try {
    resp = await fetch(`${cachedBaseUrl}/api/v1${path}`, {
      method: options.method || 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new ApiError(
      `Cannot connect to backend at ${cachedBaseUrl}. Make sure the FastAPI server is running.`,
      0
    );
  }

  let data: any = null;
  try {
    data = await resp.json();
  } catch {
    data = null;
  }

  if (!resp.ok) {
    const msg =
      (data && (data.detail || data.message || data.error_message)) ||
      `Request failed (${resp.status})`;
    throw new ApiError(typeof msg === 'string' ? msg : JSON.stringify(msg), resp.status);
  }

  return data as T;
}

export const api = {
  // Auth
  login: (email: string, password: string) =>
    request<{ access_token: string; user: User }>('/auth/login', {
      method: 'POST',
      body: { email, password },
      auth: false,
    }),
  register: (payload: {
    email: string;
    username: string;
    display_name: string;
    password: string;
    avatar_key?: string;
  }) =>
    request<{ access_token: string; user: User }>('/auth/register', {
      method: 'POST',
      body: payload,
      auth: false,
    }),
  me: () => request<{ user: User }>('/auth/me'),
  updateProfile: (payload: { display_name?: string; avatar_key?: string }) =>
    request<{ user: User }>('/auth/profile', { method: 'PATCH', body: payload }),

  // Comics
  listComics: (params?: { q?: string; comic_type?: string; genre?: string; featured?: boolean }) => {
    const qs = new URLSearchParams();
    if (params?.q) qs.set('q', params.q);
    if (params?.comic_type) qs.set('comic_type', params.comic_type);
    if (params?.genre) qs.set('genre', params.genre);
    if (params?.featured) qs.set('featured_only', 'true');
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<{ comics: Comic[] }>(`/comics${suffix}`);
  },
  getComicDetail: (comicId: string) => request<{ comic: Comic }>(`/comics/${comicId}`),
  getChapter: (chapterId: string) => request<{ chapter: ChapterDetail }>(`/chapters/${chapterId}`),
  toggleBookmark: (comicId: string, body?: { last_chapter_id?: string; last_page_number?: number }) =>
    request<{ bookmarked: boolean }>(`/comics/${comicId}/bookmark`, { method: 'POST', body }),
  listBookmarks: () => request<{ bookmarks: Comic[] }>('/bookmarks'),

  // AI Settings & Key Management
  listProviders: () => request<{ providers: ProviderConfig[] }>('/ai/providers'),
  updateProvider: (
    providerId: string,
    payload: { preferred_model?: string; auto_select_model?: boolean; is_enabled?: boolean; priority?: number }
  ) => request<{ provider: Partial<ProviderConfig> }>(`/ai/providers/${providerId}`, { method: 'PATCH', body: payload }),
  listProviderModels: (providerId: string) =>
    request<{ provider: string; models: ProviderModel[] }>(`/ai/providers/${providerId}/models`),
  listKeys: (provider?: string) =>
    request<{ keys: APIKeyItem[] }>(`/ai/keys${provider ? `?provider=${provider}` : ''}`),
  createKey: (payload: {
    provider: string;
    key_name: string;
    api_key: string;
    preferred_model?: string;
    project_group_label?: string;
    is_enabled?: boolean;
  }) => request<{ key: APIKeyItem }>('/ai/keys', { method: 'POST', body: payload }),
  updateKey: (
    keyId: string,
    payload: {
      key_name?: string;
      api_key?: string;
      preferred_model?: string;
      project_group_label?: string;
      priority?: number;
      is_enabled?: boolean;
    }
  ) => request<{ key: APIKeyItem }>(`/ai/keys/${keyId}`, { method: 'PATCH', body: payload }),
  deleteKey: (keyId: string) =>
    request<{ deleted: boolean }>(`/ai/keys/${keyId}`, { method: 'DELETE' }),
  reorderKeys: (ordered_key_ids: string[]) =>
    request<{ keys: APIKeyItem[] }>('/ai/keys/reorder', {
      method: 'POST',
      body: { ordered_key_ids },
    }),
  testUnsavedKey: (provider: string, api_key: string) =>
    request<{ ok: boolean; message: string; technical_detail?: string | null }>('/ai/keys/test', {
      method: 'POST',
      body: { provider, api_key },
    }),
  testSavedKey: (keyId: string) =>
    request<{ ok: boolean; message: string; technical_detail?: string | null; key: APIKeyItem }>(
      `/ai/keys/${keyId}/test`,
      { method: 'POST' }
    ),
  getKeyUsage: (keyId: string) =>
    request<{ status: string; message: string; limit?: number; usage?: number; remaining?: number }>(
      `/ai/keys/${keyId}/usage`
    ),
  getPreferences: () =>
    request<{ preferences: TranslationPreferences; ocr_engines_available: Record<string, boolean> }>(
      '/ai/preferences'
    ),
  updatePreferences: (payload: Partial<TranslationPreferences>) =>
    request<{ preferences: TranslationPreferences }>('/ai/preferences', {
      method: 'PATCH',
      body: payload,
    }),

  // Translation & Queue
  listLanguages: () => request<{ languages: LanguageOption[] }>('/translate/languages', { auth: false }),
  translatePage: (payload: {
    page_id: string;
    target_language: string;
    source_language?: string;
    mode?: string;
    force_refresh?: boolean;
  }) => request<PageTranslationResult>('/translate/page', { method: 'POST', body: payload }),
  translateChapter: (payload: {
    chapter_id: string;
    current_page_number?: number;
    target_language: string;
    source_language?: string;
    mode?: string;
  }) => request<{ queued: number; jobs: TranslationJob[] }>('/translate/chapter', { method: 'POST', body: payload }),
  listJobs: (chapterId?: string) =>
    request<{ jobs: TranslationJob[] }>(`/translate/jobs${chapterId ? `?chapter_id=${chapterId}` : ''}`),
  retryJob: (jobId: string) =>
    request<{ job: TranslationJob }>(`/translate/jobs/${jobId}/retry`, { method: 'POST' }),
  cancelJob: (jobId: string) =>
    request<{ job: TranslationJob }>(`/translate/jobs/${jobId}/cancel`, { method: 'POST' }),
  pauseChapter: (chapterId: string) =>
    request<{ paused: number }>(`/translate/chapter/${chapterId}/pause`, { method: 'POST' }),
  resumeChapter: (chapterId: string) =>
    request<{ resumed: number }>(`/translate/chapter/${chapterId}/resume`, { method: 'POST' }),
  reportTranslation: (payload: {
    comic_id: string;
    page_id: string;
    bubble_id?: string;
    target_language: string;
    current_translation: string;
    suggested_translation?: string;
    reason: string;
  }) => request<{ ok: boolean; message: string }>('/translate/report', { method: 'POST', body: payload }),

  // Glossary
  listGlossary: (comicId: string) =>
    request<{ entries: GlossaryEntry[] }>(`/comics/${comicId}/glossary`),
  upsertGlossary: (
    comicId: string,
    payload: { original_term: string; translated_term: string; term_type: string; description?: string }
  ) => request<{ entry: GlossaryEntry }>(`/comics/${comicId}/glossary`, { method: 'POST', body: payload }),
  deleteGlossary: (comicId: string, entryId: string) =>
    request<{ deleted: boolean }>(`/comics/${comicId}/glossary/${entryId}`, { method: 'DELETE' }),

  // Dashboard & Local Models
  getDashboard: () => request<DashboardData>('/dashboard/usage'),
  listLocalModels: () => request<{ models: LocalModelItem[] }>('/local-models'),
  getLocalModelInstallInfo: (modelId: string) =>
    request<{ id: string; name: string; size_mb: number; required_storage_mb: number; install_command: string; message: string }>(
      `/local-models/${modelId}/install-info`
    ),
  refreshLocalModels: () =>
    request<{ installed_count: number; total_count: number }>('/local-models/refresh', {
      method: 'POST',
    }),
};
