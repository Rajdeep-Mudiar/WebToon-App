/**
 * Desktop REST API client.
 * Security: AI provider API keys are NEVER stored in localStorage or frontend state after saving.
 * Only the session token and server URL are persisted locally.
 */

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
  TranslationPreferences,
  User,
} from './types';

const TOKEN_KEY = 'kawaiitoon_desktop_token';
const URL_KEY = 'kawaiitoon_desktop_backend_url';
const DEFAULT_URL = 'http://localhost:8000';

export function getBackendUrl(): string {
  try {
    return (localStorage.getItem(URL_KEY) || DEFAULT_URL).replace(/\/+$/, '');
  } catch {
    return DEFAULT_URL;
  }
}

export function setBackendUrl(url: string): void {
  const cleaned = url.trim().replace(/\/+$/, '') || DEFAULT_URL;
  localStorage.setItem(URL_KEY, cleaned);
}

export function getToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setToken(token: string | null): void {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export function mediaUrl(path?: string | null): string {
  if (!path) return '';
  if (path.startsWith('http://') || path.startsWith('https://')) return path;
  return `${getBackendUrl()}${path.startsWith('/') ? '' : '/'}${path}`;
}

async function req<T>(
  path: string,
  options: { method?: string; body?: unknown; auth?: boolean } = {}
): Promise<T> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const tok = getToken();
  if (options.auth !== false && tok) {
    headers.Authorization = `Bearer ${tok}`;
  }

  let res: Response;
  try {
    res = await fetch(`${getBackendUrl()}/api/v1${path}`, {
      method: options.method || 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new Error(`Could not connect to server at ${getBackendUrl()}. Check that the backend is running.`);
  }

  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(data?.detail || data?.message || data?.error_message || `Request failed (${res.status})`);
  }
  return data as T;
}

export const api = {
  login: (email: string, password: string) =>
    req<{ access_token: string; user: User }>('/auth/login', {
      method: 'POST',
      body: { email, password },
      auth: false,
    }),
  register: (payload: { email: string; username: string; display_name: string; password: string }) =>
    req<{ access_token: string; user: User }>('/auth/register', {
      method: 'POST',
      body: payload,
      auth: false,
    }),
  me: () => req<{ user: User }>('/auth/me'),
  updateProfile: (payload: { display_name?: string; avatar_key?: string }) =>
    req<{ user: User }>('/auth/profile', { method: 'PATCH', body: payload }),

  listComics: (params?: { q?: string; comic_type?: string; genre?: string }) => {
    const qs = new URLSearchParams();
    if (params?.q) qs.set('q', params.q);
    if (params?.comic_type) qs.set('comic_type', params.comic_type);
    if (params?.genre) qs.set('genre', params.genre);
    return req<{ comics: Comic[] }>(`/comics${qs.toString() ? `?${qs.toString()}` : ''}`);
  },
  getComicDetail: (id: string) => req<{ comic: Comic }>(`/comics/${id}`),
  getChapter: (id: string) => req<{ chapter: ChapterDetail }>(`/chapters/${id}`),
  toggleBookmark: (id: string) =>
    req<{ bookmarked: boolean }>(`/comics/${id}/bookmark`, { method: 'POST' }),
  listBookmarks: () => req<{ bookmarks: Comic[] }>('/bookmarks'),

  listProviders: () => req<{ providers: ProviderConfig[] }>('/ai/providers'),
  listProviderModels: (id: string) =>
    req<{ provider: string; models: ProviderModel[] }>(`/ai/providers/${id}/models`),
  listKeys: () => req<{ keys: APIKeyItem[] }>('/ai/keys'),
  createKey: (payload: {
    provider: string;
    key_name: string;
    api_key: string;
    preferred_model?: string;
    project_group_label?: string;
    is_enabled?: boolean;
  }) => req<{ key: APIKeyItem }>('/ai/keys', { method: 'POST', body: payload }),
  updateKey: (
    id: string,
    payload: {
      key_name?: string;
      api_key?: string;
      preferred_model?: string;
      project_group_label?: string;
      is_enabled?: boolean;
    }
  ) => req<{ key: APIKeyItem }>(`/ai/keys/${id}`, { method: 'PATCH', body: payload }),
  deleteKey: (id: string) => req<{ deleted: boolean }>(`/ai/keys/${id}`, { method: 'DELETE' }),
  reorderKeys: (ordered_key_ids: string[]) =>
    req<{ keys: APIKeyItem[] }>('/ai/keys/reorder', { method: 'POST', body: { ordered_key_ids } }),
  testUnsavedKey: (provider: string, api_key: string) =>
    req<{ ok: boolean; message: string }>('/ai/keys/test', {
      method: 'POST',
      body: { provider, api_key },
    }),
  testSavedKey: (id: string) =>
    req<{ ok: boolean; message: string; key: APIKeyItem }>(`/ai/keys/${id}/test`, { method: 'POST' }),
  getPreferences: () => req<{ preferences: TranslationPreferences }>('/ai/preferences'),
  updatePreferences: (payload: Partial<TranslationPreferences>) =>
    req<{ preferences: TranslationPreferences }>('/ai/preferences', { method: 'PATCH', body: payload }),

  listLanguages: () => req<{ languages: LanguageOption[] }>('/translate/languages', { auth: false }),
  translatePage: (payload: {
    page_id: string;
    target_language: string;
    source_language?: string;
    mode?: string;
    force_refresh?: boolean;
  }) => req<PageTranslationResult>('/translate/page', { method: 'POST', body: payload }),
  translateChapter: (payload: {
    chapter_id: string;
    current_page_number?: number;
    target_language: string;
    mode?: string;
  }) => req<{ queued: number }>('/translate/chapter', { method: 'POST', body: payload }),
  pauseChapter: (chapterId: string) =>
    req<{ paused: number }>(`/translate/chapter/${chapterId}/pause`, { method: 'POST' }),
  resumeChapter: (chapterId: string) =>
    req<{ resumed: number }>(`/translate/chapter/${chapterId}/resume`, { method: 'POST' }),
  reportTranslation: (payload: {
    comic_id: string;
    page_id: string;
    bubble_id?: string;
    target_language: string;
    current_translation: string;
    suggested_translation?: string;
    reason: string;
  }) => req<{ ok: boolean; message: string }>('/translate/report', { method: 'POST', body: payload }),

  listGlossary: (comicId: string) => req<{ entries: GlossaryEntry[] }>(`/comics/${comicId}/glossary`),
  upsertGlossary: (
    comicId: string,
    payload: { original_term: string; translated_term: string; term_type: string; description?: string }
  ) => req<{ entry: GlossaryEntry }>(`/comics/${comicId}/glossary`, { method: 'POST', body: payload }),
  deleteGlossary: (comicId: string, entryId: string) =>
    req<{ deleted: boolean }>(`/comics/${comicId}/glossary/${entryId}`, { method: 'DELETE' }),

  getDashboard: () => req<DashboardData>('/dashboard/usage'),
  listLocalModels: () => req<{ models: LocalModelItem[] }>('/local-models'),
  refreshLocalModels: () =>
    req<{ installed_count: number; total_count: number }>('/local-models/refresh', { method: 'POST' }),
};
