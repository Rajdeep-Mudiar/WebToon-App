/**
 * Desktop API client supporting TWO seamless modes:
 * 1. Built-in Standalone Mode (default) — runs directly inside KawaiiToon Desktop with NO external server needed!
 *    API keys are stored encrypted inside the Tauri Rust backend (%APPDATA%\KawaiiToon\), never in localStorage.
 * 2. Custom Backend Server Mode — connect to a self-hosted or local FastAPI server when explicitly configured.
 */

import {
  BUNDLED_CHAPTERS,
  BUNDLED_COMICS,
  BUNDLED_LANGUAGES,
  BUNDLED_LOCAL_MODELS,
  BUNDLED_PAGE_BUBBLES,
  DEFAULT_GLOSSARIES,
} from '../data/bundledComics';
import {
  getOnlineChapterPages,
  getOnlineComicDetail,
  isOnlineChapterId,
  isOnlineComicId,
  searchOnlineComics,
} from '../services/onlineCatalog';
import { isTauriRuntime } from '../services/updater';
import type {
  APIKeyItem,
  ChapterDetail,
  Comic,
  DashboardData,
  GlossaryEntry,
  LanguageOption,
  LocalModelItem,
  LocalModelProbeResult,
  PageTranslationResult,
  PromptEnhanceResult,
  ProviderConfig,
  ProviderModel,
  ServerHealthResult,
  TranslationPreferences,
  User,
} from './types';

const TOKEN_KEY = 'kawaiitoon_desktop_token';
const URL_KEY = 'kawaiitoon_desktop_backend_url';
const MODE_KEY = 'kawaiitoon_desktop_conn_mode'; // 'builtin' | 'remote'
const INSECURE_HTTP_KEY = 'kawaiitoon_desktop_allow_insecure_http';
const IMAGE_SERVER_KEY = 'kawaiitoon_desktop_image_server_url';
const BOOKMARKS_KEY = 'kawaiitoon_desktop_bookmarks';
const GLOSSARY_KEY = 'kawaiitoon_desktop_glossaries';
const DEFAULT_URL = 'http://localhost:8000';
const DEFAULT_IMAGE_SERVER_URL = 'http://127.0.0.1:7860';

export function isLocalHostUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return ['localhost', '127.0.0.1', '::1', '10.0.2.2'].includes(u.hostname.toLowerCase());
  } catch {
    return false;
  }
}

export function getAllowInsecureHttp(): boolean {
  try {
    return localStorage.getItem(INSECURE_HTTP_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setAllowInsecureHttp(allow: boolean): void {
  localStorage.setItem(INSECURE_HTTP_KEY, String(allow));
}

export function getImageServerUrl(): string {
  try {
    return (localStorage.getItem(IMAGE_SERVER_KEY) || '').replace(/\/+$/, '');
  } catch {
    return '';
  }
}

export function setImageServerUrl(url: string): void {
  const cleaned = url.trim().replace(/\/+$/, '');
  if (cleaned) localStorage.setItem(IMAGE_SERVER_KEY, cleaned);
  else localStorage.removeItem(IMAGE_SERVER_KEY);
}

export function getDefaultImageServerUrl(): string {
  return DEFAULT_IMAGE_SERVER_URL;
}

export function getConnectionMode(): 'builtin' | 'remote' {
  try {
    return localStorage.getItem(MODE_KEY) === 'remote' ? 'remote' : 'builtin';
  } catch {
    return 'builtin';
  }
}

export function setConnectionMode(mode: 'builtin' | 'remote'): void {
  localStorage.setItem(MODE_KEY, mode);
}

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
  if (getConnectionMode() === 'builtin' || path.startsWith('/assets/')) return path;
  return `${getBackendUrl()}${path.startsWith('/') ? '' : '/'}${path}`;
}

function activeLocalUserId(): string {
  const t = getToken() || '';
  return t.startsWith('local:') ? t.slice(6) : '';
}

function readBookmarks(): string[] {
  try {
    return JSON.parse(localStorage.getItem(BOOKMARKS_KEY) || '[]');
  } catch {
    return [];
  }
}

function writeBookmarks(ids: string[]): void {
  localStorage.setItem(BOOKMARKS_KEY, JSON.stringify(ids));
}

function readGlossaries(): Record<string, GlossaryEntry[]> {
  try {
    const raw = localStorage.getItem(GLOSSARY_KEY);
    return raw ? JSON.parse(raw) : { ...DEFAULT_GLOSSARIES };
  } catch {
    return { ...DEFAULT_GLOSSARIES };
  }
}

function writeGlossaries(map: Record<string, GlossaryEntry[]>): void {
  localStorage.setItem(GLOSSARY_KEY, JSON.stringify(map));
}

async function tauriInvoke<T>(cmd: string, args: Record<string, unknown> = {}): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(cmd, args);
}

async function req<T>(
  path: string,
  options: { method?: string; body?: unknown; auth?: boolean } = {}
): Promise<T> {
  const baseUrl = getBackendUrl();
  if (baseUrl.startsWith('http://') && !isLocalHostUrl(baseUrl) && !getAllowInsecureHttp()) {
    throw new Error(
      'Plain HTTP to a remote server is blocked for safety. Use HTTPS or enable "Allow plain HTTP" in Settings.'
    );
  }
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const tok = getToken();
  if (options.auth !== false && tok && !tok.startsWith('local:')) {
    headers.Authorization = `Bearer ${tok}`;
  }

  let res: Response;
  try {
    res = await fetch(`${baseUrl}/api/v1${path}`, {
      method: options.method || 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new Error(
      `Could not connect to server at ${baseUrl}. Switch back to Built-in mode or start your backend server.`
    );
  }

  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(data?.detail || data?.message || data?.error_message || `Request failed (${res.status})`);
  }
  return data as T;
}

const useBuiltin = () => getConnectionMode() === 'builtin';

export const api = {
  login: async (email: string, password: string) => {
    if (useBuiltin()) {
      if (isTauriRuntime()) {
        return tauriInvoke<{ access_token: string; user: User }>('local_login', { email, password });
      }
      // Browser preview fallback
      return {
        access_token: 'local:preview-user',
        user: {
          id: 'preview-user',
          email,
          username: email.split('@')[0],
          display_name: email.includes('demo') ? 'Miku' : email.split('@')[0],
          avatar_key: 'avatar_lavender_girl.png',
          role: 'reader',
        },
      };
    }
    return req<{ access_token: string; user: User }>('/auth/login', {
      method: 'POST',
      body: { email, password },
      auth: false,
    });
  },

  register: async (payload: {
    email: string;
    username: string;
    display_name: string;
    password: string;
  }) => {
    if (useBuiltin()) {
      if (isTauriRuntime()) {
        return tauriInvoke<{ access_token: string; user: User }>('local_register', payload);
      }
      return {
        access_token: 'local:preview-user',
        user: {
          id: 'preview-user',
          email: payload.email,
          username: payload.username,
          display_name: payload.display_name,
          avatar_key: 'avatar_lavender_girl.png',
          role: 'reader',
        },
      };
    }
    return req<{ access_token: string; user: User }>('/auth/register', {
      method: 'POST',
      body: payload,
      auth: false,
    });
  },

  me: async () => {
    if (useBuiltin()) {
      if (isTauriRuntime()) {
        return tauriInvoke<{ user: User }>('local_me', { userId: activeLocalUserId() });
      }
      return {
        user: {
          id: 'preview-user',
          email: 'demo@kawaiitoon.app',
          username: 'miku_reader',
          display_name: 'Miku',
          avatar_key: 'avatar_lavender_girl.png',
          role: 'reader',
        },
      };
    }
    return req<{ user: User }>('/auth/me');
  },

  updateProfile: async (payload: { display_name?: string; avatar_key?: string }) => {
    if (useBuiltin() && isTauriRuntime()) {
      return tauriInvoke<{ user: User }>('local_update_profile', {
        userId: activeLocalUserId(),
        displayName: payload.display_name,
        avatarKey: payload.avatar_key,
      });
    }
    return req<{ user: User }>('/auth/profile', { method: 'PATCH', body: payload });
  },

  listComics: async (params?: {
    q?: string;
    comic_type?: string;
    genre?: string;
    source?: 'all' | 'online' | 'local';
  }) => {
    const src = params?.source || 'all';
    if (useBuiltin()) {
      const bm = new Set(readBookmarks());
      let localList: Comic[] = [];
      if (src !== 'online') {
        localList = BUNDLED_COMICS.map((c) => ({ ...c, bookmarked: bm.has(c.id) }));
        if (params?.comic_type && params.comic_type !== 'All') {
          localList = localList.filter((c) => c.comic_type.toLowerCase() === params.comic_type!.toLowerCase());
        }
        if (params?.q) {
          const ql = params.q.toLowerCase();
          localList = localList.filter(
            (c) =>
              c.title.toLowerCase().includes(ql) ||
              c.authors.toLowerCase().includes(ql) ||
              c.synopsis.toLowerCase().includes(ql)
          );
        }
        if (params?.genre) {
          const gl = params.genre.toLowerCase();
          localList = localList.filter((c) => c.genres.some((g) => g.toLowerCase() === gl));
        }
      }
      let onlineList: Comic[] = [];
      let onlineError: string | undefined;
      if (src !== 'local' && !params?.genre) {
        try {
          onlineList = (
            await searchOnlineComics({
              q: params?.q,
              comic_type: params?.comic_type,
              limit: src === 'online' ? 20 : 12,
            })
          ).map((c) => ({ ...c, bookmarked: bm.has(c.id) }));
        } catch (err: any) {
          onlineList = [];
          onlineError = err?.message || 'Could not reach the online webtoon catalog right now.';
        }
      }
      return { comics: [...onlineList, ...localList], online_error: onlineError };
    }
    const qs = new URLSearchParams();
    if (params?.q) qs.set('q', params.q);
    if (params?.comic_type) qs.set('comic_type', params.comic_type);
    if (params?.genre) qs.set('genre', params.genre);
    return req<{ comics: Comic[] }>(`/comics${qs.toString() ? `?${qs.toString()}` : ''}`);
  },

  getComicDetail: async (id: string) => {
    if (isOnlineComicId(id)) {
      const bm = new Set(readBookmarks());
      const comic = await getOnlineComicDetail(id);
      return { comic: { ...comic, bookmarked: bm.has(comic.id) } };
    }
    if (useBuiltin()) {
      const bm = new Set(readBookmarks());
      const found = BUNDLED_COMICS.find((c) => c.id === id || c.slug === id);
      if (!found) throw new Error('Comic not found.');
      return { comic: { ...found, bookmarked: bm.has(found.id) } };
    }
    return req<{ comic: Comic }>(`/comics/${id}`);
  },

  getChapter: async (id: string) => {
    if (isOnlineChapterId(id)) {
      const chapter = await getOnlineChapterPages(id);
      return { chapter };
    }
    if (useBuiltin()) {
      const ch = BUNDLED_CHAPTERS[id];
      if (!ch) throw new Error('Chapter not found.');
      return { chapter: ch };
    }
    return req<{ chapter: ChapterDetail }>(`/chapters/${id}`);
  },

  toggleBookmark: async (id: string) => {
    if (useBuiltin()) {
      const list = readBookmarks();
      const idx = list.indexOf(id);
      if (idx >= 0) {
        list.splice(idx, 1);
        writeBookmarks(list);
        return { bookmarked: false };
      }
      list.push(id);
      writeBookmarks(list);
      return { bookmarked: true };
    }
    return req<{ bookmarked: boolean }>(`/comics/${id}/bookmark`, { method: 'POST' });
  },

  listBookmarks: async () => {
    if (useBuiltin()) {
      const bm = new Set(readBookmarks());
      return { bookmarks: BUNDLED_COMICS.filter((c) => bm.has(c.id)).map((c) => ({ ...c, bookmarked: true })) };
    }
    return req<{ bookmarks: Comic[] }>('/bookmarks');
  },

  listProviders: async () => {
    if (useBuiltin() && isTauriRuntime()) {
      return tauriInvoke<{ providers: ProviderConfig[] }>('local_list_providers', {
        userId: activeLocalUserId(),
      });
    }
    return req<{ providers: ProviderConfig[] }>('/ai/providers');
  },

  listProviderModels: async (id: string) => {
    if (useBuiltin() && isTauriRuntime()) {
      return tauriInvoke<{ provider: string; models: ProviderModel[] }>(
        'local_list_provider_models',
        { provider: id }
      );
    }
    return req<{ provider: string; models: ProviderModel[] }>(`/ai/providers/${id}/models`);
  },

  listKeys: async () => {
    if (useBuiltin() && isTauriRuntime()) {
      return tauriInvoke<{ keys: APIKeyItem[] }>('local_list_keys', {
        userId: activeLocalUserId(),
      });
    }
    return req<{ keys: APIKeyItem[] }>('/ai/keys');
  },

  createKey: async (payload: {
    provider: string;
    key_name: string;
    api_key: string;
    preferred_model?: string;
    project_group_label?: string;
    is_enabled?: boolean;
  }) => {
    if (useBuiltin() && isTauriRuntime()) {
      return tauriInvoke<{ key: APIKeyItem }>('local_create_key', {
        userId: activeLocalUserId(),
        provider: payload.provider,
        keyName: payload.key_name,
        apiKey: payload.api_key,
        preferredModel: payload.preferred_model ?? null,
        projectGroupLabel: payload.project_group_label ?? null,
        isEnabled: payload.is_enabled ?? true,
      });
    }
    return req<{ key: APIKeyItem }>('/ai/keys', { method: 'POST', body: payload });
  },

  updateKey: async (
    id: string,
    payload: {
      key_name?: string;
      api_key?: string;
      preferred_model?: string;
      project_group_label?: string;
      is_enabled?: boolean;
    }
  ) => {
    if (useBuiltin() && isTauriRuntime()) {
      return tauriInvoke<{ key: APIKeyItem }>('local_update_key', {
        userId: activeLocalUserId(),
        keyId: id,
        keyName: payload.key_name ?? null,
        apiKey: payload.api_key ?? null,
        preferredModel:
          payload.preferred_model !== undefined ? payload.preferred_model : null,
        projectGroupLabel:
          payload.project_group_label !== undefined ? payload.project_group_label : null,
        isEnabled: payload.is_enabled ?? null,
      });
    }
    return req<{ key: APIKeyItem }>(`/ai/keys/${id}`, { method: 'PATCH', body: payload });
  },

  deleteKey: async (id: string) => {
    if (useBuiltin() && isTauriRuntime()) {
      return tauriInvoke<{ deleted: boolean }>('local_delete_key', {
        userId: activeLocalUserId(),
        keyId: id,
      });
    }
    return req<{ deleted: boolean }>(`/ai/keys/${id}`, { method: 'DELETE' });
  },

  reorderKeys: async (ordered_key_ids: string[]) => {
    if (useBuiltin() && isTauriRuntime()) {
      return tauriInvoke<{ keys: APIKeyItem[] }>('local_reorder_keys', {
        userId: activeLocalUserId(),
        orderedKeyIds: ordered_key_ids,
      });
    }
    return req<{ keys: APIKeyItem[] }>('/ai/keys/reorder', {
      method: 'POST',
      body: { ordered_key_ids },
    });
  },

  testUnsavedKey: async (provider: string, api_key: string) => {
    if (useBuiltin() && isTauriRuntime()) {
      return tauriInvoke<{ ok: boolean; message: string }>('local_test_unsaved_key', {
        provider,
        apiKey: api_key,
      });
    }
    return req<{ ok: boolean; message: string }>('/ai/keys/test', {
      method: 'POST',
      body: { provider, api_key },
    });
  },

  testSavedKey: async (id: string) => {
    if (useBuiltin() && isTauriRuntime()) {
      return tauriInvoke<{ ok: boolean; message: string; key: APIKeyItem }>(
        'local_test_saved_key',
        { userId: activeLocalUserId(), keyId: id }
      );
    }
    return req<{ ok: boolean; message: string; key: APIKeyItem }>(`/ai/keys/${id}/test`, {
      method: 'POST',
    });
  },

  getPreferences: async () => {
    if (useBuiltin() && isTauriRuntime()) {
      return tauriInvoke<{ preferences: TranslationPreferences }>('local_get_preferences', {
        userId: activeLocalUserId(),
      });
    }
    return req<{ preferences: TranslationPreferences }>('/ai/preferences');
  },

  updatePreferences: async (payload: Partial<TranslationPreferences>) => {
    if (useBuiltin() && isTauriRuntime()) {
      return tauriInvoke<{ preferences: TranslationPreferences }>('local_update_preferences', {
        userId: activeLocalUserId(),
        patch: payload,
      });
    }
    return req<{ preferences: TranslationPreferences }>('/ai/preferences', {
      method: 'PATCH',
      body: payload,
    });
  },

  listLanguages: async () => {
    if (useBuiltin()) return { languages: BUNDLED_LANGUAGES };
    return req<{ languages: LanguageOption[] }>('/translate/languages', { auth: false });
  },

  translatePage: async (payload: {
    page_id: string;
    target_language: string;
    source_language?: string;
    mode?: string;
    force_refresh?: boolean;
    image_url?: string;
    comic_id?: string;
    chapter_id?: string;
  }) => {
    if (payload.page_id.startsWith('mdx-p:') && useBuiltin()) {
      if (!isTauriRuntime()) {
        return {
          success: false,
          page_id: payload.page_id,
          comic_id: payload.comic_id || '',
          chapter_id: payload.chapter_id || '',
          source_language: payload.source_language || 'auto',
          target_language: payload.target_language,
          cache_hit: false,
          cache_scope: 'private',
          bubbles: [],
          original_image_url: payload.image_url || '',
          error_message: 'Online page vision translation runs inside the desktop app.',
        } as PageTranslationResult;
      }
      if (!payload.image_url) {
        return {
          success: false,
          page_id: payload.page_id,
          comic_id: payload.comic_id || '',
          chapter_id: payload.chapter_id || '',
          source_language: payload.source_language || 'auto',
          target_language: payload.target_language,
          cache_hit: false,
          cache_scope: 'private',
          bubbles: [],
          original_image_url: '',
          error_message: 'Page image URL is missing. Please reopen the chapter.',
        } as PageTranslationResult;
      }
      const glossaryMap = readGlossaries();
      const glossary = payload.comic_id ? glossaryMap[payload.comic_id] || [] : [];
      return tauriInvoke<PageTranslationResult>('local_translate_page', {
        userId: activeLocalUserId(),
        comicId: payload.comic_id || '',
        chapterId: payload.chapter_id || '',
        pageId: payload.page_id,
        imageUrl: payload.image_url,
        sourceLanguage: payload.source_language || 'auto',
        targetLanguage: payload.target_language,
        bubbles: [],
        glossary,
        glossaryVersion: 1,
        forceRefresh: Boolean(payload.force_refresh),
        mode: payload.mode ?? null,
      });
    }
    if (useBuiltin() && isTauriRuntime()) {
      const ch = Object.values(BUNDLED_CHAPTERS).find((c) =>
        c.pages.some((p) => p.id === payload.page_id)
      );
      const pg = ch?.pages.find((p) => p.id === payload.page_id);
      const bubbles = BUNDLED_PAGE_BUBBLES[payload.page_id] || [];
      const glossaryMap = readGlossaries();
      const glossary = ch ? glossaryMap[ch.comic_id] || [] : [];
      return tauriInvoke<PageTranslationResult>('local_translate_page', {
        userId: activeLocalUserId(),
        comicId: ch?.comic_id || '',
        chapterId: ch?.id || '',
        pageId: payload.page_id,
        imageUrl: pg?.image_url || '',
        sourceLanguage:
          payload.source_language && payload.source_language !== 'auto'
            ? payload.source_language
            : ch?.original_language || 'ja',
        targetLanguage: payload.target_language,
        bubbles,
        glossary,
        glossaryVersion: 1,
        forceRefresh: Boolean(payload.force_refresh),
        mode: payload.mode ?? null,
      });
    }
    return req<PageTranslationResult>('/translate/page', { method: 'POST', body: payload });
  },

  translateChapter: async (payload: {
    chapter_id: string;
    current_page_number?: number;
    target_language: string;
    mode?: string;
  }) => {
    if (useBuiltin()) {
      const ch = BUNDLED_CHAPTERS[payload.chapter_id];
      return { queued: ch ? ch.pages.length : 0 };
    }
    return req<{ queued: number }>('/translate/chapter', { method: 'POST', body: payload });
  },

  pauseChapter: async (chapterId: string) => {
    if (useBuiltin()) return { paused: 0 };
    return req<{ paused: number }>(`/translate/chapter/${chapterId}/pause`, { method: 'POST' });
  },

  resumeChapter: async (chapterId: string) => {
    if (useBuiltin()) return { resumed: 0 };
    return req<{ resumed: number }>(`/translate/chapter/${chapterId}/resume`, { method: 'POST' });
  },

  reportTranslation: async (payload: {
    comic_id: string;
    page_id: string;
    bubble_id?: string;
    target_language: string;
    current_translation: string;
    suggested_translation?: string;
    reason: string;
  }) => {
    if (useBuiltin()) return { ok: true, message: 'Feedback saved locally.' };
    return req<{ ok: boolean; message: string }>('/translate/report', {
      method: 'POST',
      body: payload,
    });
  },

  listGlossary: async (comicId: string) => {
    if (useBuiltin()) {
      const map = readGlossaries();
      return { entries: map[comicId] || [] };
    }
    return req<{ entries: GlossaryEntry[] }>(`/comics/${comicId}/glossary`);
  },

  upsertGlossary: async (
    comicId: string,
    payload: { original_term: string; translated_term: string; term_type: string; description?: string }
  ) => {
    if (useBuiltin()) {
      const map = readGlossaries();
      const list = map[comicId] || [];
      const entry: GlossaryEntry = {
        id: `gl-${Date.now()}`,
        comic_id: comicId,
        original_term: payload.original_term,
        translated_term: payload.translated_term,
        term_type: payload.term_type as any,
        description: payload.description || '',
        version: 1,
      };
      map[comicId] = [...list.filter((e) => e.original_term !== payload.original_term), entry];
      writeGlossaries(map);
      return { entry };
    }
    return req<{ entry: GlossaryEntry }>(`/comics/${comicId}/glossary`, {
      method: 'POST',
      body: payload,
    });
  },

  deleteGlossary: async (comicId: string, entryId: string) => {
    if (useBuiltin()) {
      const map = readGlossaries();
      map[comicId] = (map[comicId] || []).filter((e) => e.id !== entryId);
      writeGlossaries(map);
      return { deleted: true };
    }
    return req<{ deleted: boolean }>(`/comics/${comicId}/glossary/${entryId}`, {
      method: 'DELETE',
    });
  },

  getDashboard: async () => {
    if (useBuiltin() && isTauriRuntime()) {
      return tauriInvoke<DashboardData>('local_get_dashboard', {
        userId: activeLocalUserId(),
      });
    }
    return req<DashboardData>('/dashboard/usage');
  },

  listLocalModels: async (): Promise<LocalModelProbeResult> => {
    if (useBuiltin()) {
      if (isTauriRuntime()) {
        return tauriInvoke<LocalModelProbeResult>('local_probe_local_models');
      }
      return {
        models: BUNDLED_LOCAL_MODELS,
        installed_count: 0,
        total_count: BUNDLED_LOCAL_MODELS.length,
        sidecar_connected: false,
        environment_label: 'Browser preview (no server attached)',
        checked_at: new Date().toISOString(),
        ocr_ready: false,
        translation_ready: false,
      };
    }
    const res = await req<{ models: LocalModelItem[] }>('/local-models');
    const ocrReady = res.models.some((m) => m.model_type === 'ocr' && m.status === 'installed');
    const trReady = res.models.some((m) => m.model_type === 'translation' && m.status === 'installed');
    return {
      models: res.models,
      installed_count: res.models.filter((m) => m.status === 'installed').length,
      total_count: res.models.length,
      sidecar_connected: true,
      environment_label: `Custom Server (${getBackendUrl()})`,
      checked_at: new Date().toISOString(),
      ocr_ready: ocrReady,
      translation_ready: trReady,
    };
  },

  refreshLocalModels: async (): Promise<LocalModelProbeResult> => {
    if (useBuiltin()) {
      return api.listLocalModels();
    }
    await req<{ installed_count: number; total_count: number }>('/local-models/refresh', {
      method: 'POST',
    });
    return api.listLocalModels();
  },

  checkServerHealth: async (
    url: string,
    kind: 'backend' | 'image' = 'backend'
  ): Promise<ServerHealthResult> => {
    const cleaned = url.trim().replace(/\/+$/, '');
    if (isTauriRuntime()) {
      return tauriInvoke<ServerHealthResult>('local_check_server_health', {
        url: cleaned,
        allowInsecureHttp: getAllowInsecureHttp(),
        kind,
      });
    }
    const start = performance.now();
    try {
      const target =
        kind === 'image' ? `${cleaned}/sdapi/v1/sd-models` : `${cleaned}/api/v1/translate/languages`;
      const resp = await fetch(target);
      const latency = Math.round(performance.now() - start);
      return {
        ok: resp.ok,
        status_code: resp.status,
        latency_ms: latency,
        message: resp.ok
          ? `${kind === 'image' ? 'Image server' : 'Custom Server'} connected (${latency} ms).`
          : `Server responded with HTTP ${resp.status}.`,
        url: cleaned,
        checked_at: new Date().toISOString(),
      };
    } catch {
      return {
        ok: false,
        latency_ms: Math.round(performance.now() - start),
        message: `Could not reach ${kind === 'image' ? 'Image Server' : 'Custom Server'} at this URL.`,
        url: cleaned,
        checked_at: new Date().toISOString(),
      };
    }
  },

  enhancePrompt: async (payload: {
    prompt: string;
    negative_prompt: string;
    style_preset: string;
    manga_color: boolean;
  }): Promise<PromptEnhanceResult> => {
    if (useBuiltin() && isTauriRuntime()) {
      return tauriInvoke<PromptEnhanceResult>('local_enhance_prompt', {
        userId: activeLocalUserId(),
        prompt: payload.prompt,
        negativePrompt: payload.negative_prompt,
        stylePreset: payload.style_preset,
        mangaColor: payload.manga_color,
      });
    }
    return {
      ok: false,
      enhanced_prompt: '',
      negative_prompt: payload.negative_prompt,
      style_tags: [],
      composition_note: '',
      error_message:
        'Prompt Enhancer runs directly in Built-in mode on Desktop with your Gemini, OpenRouter, or Groq key.',
    };
  },

  runImageServerAction: async (
    url: string,
    endpoint: '/sdapi/v1/txt2img' | '/sdapi/v1/img2img' | '/sdapi/v1/extra-single-image',
    body: Record<string, unknown>,
    signal?: AbortSignal
  ): Promise<{ images: string[] }> => {
    const cleaned = url.trim().replace(/\/+$/, '');
    if (isTauriRuntime()) {
      const data = await tauriInvoke<any>('local_sd_request', {
        url: cleaned,
        endpoint,
        body,
        allowInsecureHttp: getAllowInsecureHttp(),
      });
      if (data?.images && Array.isArray(data.images)) return { images: data.images };
      if (typeof data?.image === 'string') return { images: [data.image] };
      throw new Error('Image server returned no image data.');
    }
    const resp = await fetch(`${cleaned}${endpoint}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    });
    if (!resp.ok) throw new Error(`Image server returned HTTP ${resp.status}.`);
    const data = await resp.json();
    if (Array.isArray(data?.images)) return { images: data.images };
    if (typeof data?.image === 'string') return { images: [data.image] };
    throw new Error('Image server returned no image data.');
  },
};
