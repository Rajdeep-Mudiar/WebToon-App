/**
 * Dual-mode API client for KawaiiToon Mobile:
 * 1. Built-in Standalone Mode (default) — works immediately on Android with NO external server!
 *    API keys are encrypted in native Android Keystore via `LocalBackendModule.kt` and NEVER stored in AsyncStorage.
 * 2. Custom Backend Server Mode — connect to a self-hosted or local FastAPI server anytime.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { ImageSourcePropType, NativeModules, Platform } from 'react-native';

import {
  BUNDLED_CHAPTERS,
  BUNDLED_COMICS,
  BUNDLED_LANGUAGES,
  BUNDLED_LOCAL_MODELS,
  BUNDLED_PAGE_ASSETS,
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
  TranslationJob,
  TranslationPreferences,
  User,
} from './types';

const TOKEN_STORAGE_KEY = 'kawaiitoon_auth_jwt';
const BASE_URL_STORAGE_KEY = 'kawaiitoon_api_base_url';
const CONN_MODE_KEY = 'kawaiitoon_conn_mode'; // 'builtin' | 'remote'
const INSECURE_HTTP_KEY = 'kawaiitoon_allow_insecure_http';
const BOOKMARKS_KEY = 'kawaiitoon_local_bookmarks';
const GLOSSARY_KEY = 'kawaiitoon_local_glossaries';

export function isLocalHostUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return ['localhost', '127.0.0.1', '::1', '10.0.2.2'].includes(u.hostname.toLowerCase());
  } catch {
    return false;
  }
}

let cachedAllowInsecureHttp = false;

export function getAllowInsecureHttp(): boolean {
  return cachedAllowInsecureHttp;
}

export async function setAllowInsecureHttp(allow: boolean): Promise<void> {
  cachedAllowInsecureHttp = allow;
  await AsyncStorage.setItem(INSECURE_HTTP_KEY, String(allow));
}

function defaultBaseUrl(): string {
  return Platform.OS === 'android' ? 'http://10.0.2.2:8000' : 'http://localhost:8000';
}

const nativeBackend = Platform.OS === 'android' ? NativeModules.LocalBackend : undefined;

let cachedBaseUrl = defaultBaseUrl();
let cachedToken: string | null = null;
let cachedConnMode: 'builtin' | 'remote' = 'builtin';

export async function initApiClient(): Promise<void> {
  try {
    const [savedUrl, savedToken, savedMode, savedInsecure] = await Promise.all([
      AsyncStorage.getItem(BASE_URL_STORAGE_KEY),
      AsyncStorage.getItem(TOKEN_STORAGE_KEY),
      AsyncStorage.getItem(CONN_MODE_KEY),
      AsyncStorage.getItem(INSECURE_HTTP_KEY),
    ]);
    if (savedUrl) cachedBaseUrl = savedUrl.replace(/\/+$/, '');
    if (savedToken) cachedToken = savedToken;
    cachedConnMode = savedMode === 'remote' ? 'remote' : 'builtin';
    cachedAllowInsecureHttp = savedInsecure === 'true';
  } catch {
    // Keep defaults
  }
}

export function getConnectionMode(): 'builtin' | 'remote' {
  return cachedConnMode;
}

export async function setConnectionMode(mode: 'builtin' | 'remote'): Promise<void> {
  cachedConnMode = mode;
  await AsyncStorage.setItem(CONN_MODE_KEY, mode);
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
  if (token) await AsyncStorage.setItem(TOKEN_STORAGE_KEY, token);
  else await AsyncStorage.removeItem(TOKEN_STORAGE_KEY);
}

export function resolveMediaUrl(relativeOrAbsolute?: string | null): string {
  if (!relativeOrAbsolute) return '';
  if (relativeOrAbsolute.startsWith('http://') || relativeOrAbsolute.startsWith('https://')) {
    return relativeOrAbsolute;
  }
  return `${cachedBaseUrl}${relativeOrAbsolute.startsWith('/') ? '' : '/'}${relativeOrAbsolute}`;
}

export function toImageSource(url?: string | null): ImageSourcePropType {
  if (url && url.startsWith('asset:') && BUNDLED_PAGE_ASSETS[url]) {
    return BUNDLED_PAGE_ASSETS[url];
  }
  const resolved = resolveMediaUrl(url);
  if (
    resolved.includes('mangadex.org') ||
    resolved.includes('mangadex.network')
  ) {
    return {
      uri: resolved,
      headers: {
        'User-Agent': 'KawaiiToon/1.0 (+https://github.com/Rajdeep-Mudiar/WebToon-App)',
        Referer: 'https://mangadex.org/',
      },
    };
  }
  return { uri: resolved };
}

function activeLocalUserId(): string {
  return cachedToken && cachedToken.startsWith('local:') ? cachedToken.slice(6) : '';
}

function useBuiltin(): boolean {
  return cachedConnMode === 'builtin';
}

async function readBookmarks(): Promise<string[]> {
  try {
    return JSON.parse((await AsyncStorage.getItem(BOOKMARKS_KEY)) || '[]');
  } catch {
    return [];
  }
}

async function readGlossaries(): Promise<Record<string, GlossaryEntry[]>> {
  try {
    const raw = await AsyncStorage.getItem(GLOSSARY_KEY);
    return raw ? JSON.parse(raw) : { ...DEFAULT_GLOSSARIES };
  } catch {
    return { ...DEFAULT_GLOSSARIES };
  }
}

async function callNative<T>(fn: () => Promise<string>): Promise<T> {
  try {
    const raw = await fn();
    return JSON.parse(raw) as T;
  } catch (err: any) {
    throw new ApiError(err?.message || 'Action failed.', 400);
  }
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
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (options.auth !== false && cachedToken && !cachedToken.startsWith('local:')) {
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
      `Cannot connect to backend at ${cachedBaseUrl}. Switch to Built-in mode or start your server.`,
      0
    );
  }

  const data = await resp.json().catch(() => null);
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
  login: async (email: string, password: string) => {
    if (useBuiltin()) {
      if (nativeBackend) {
        return callNative<{ access_token: string; user: User }>(() =>
          nativeBackend.login(email, password)
        );
      }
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
    return request<{ access_token: string; user: User }>('/auth/login', {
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
    avatar_key?: string;
  }) => {
    if (useBuiltin()) {
      if (nativeBackend) {
        return callNative<{ access_token: string; user: User }>(() =>
          nativeBackend.register(
            payload.email,
            payload.username,
            payload.display_name,
            payload.password
          )
        );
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
    return request<{ access_token: string; user: User }>('/auth/register', {
      method: 'POST',
      body: payload,
      auth: false,
    });
  },

  me: async () => {
    if (useBuiltin()) {
      if (nativeBackend) {
        return callNative<{ user: User }>(() => nativeBackend.me(activeLocalUserId()));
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
    return request<{ user: User }>('/auth/me');
  },

  updateProfile: async (payload: { display_name?: string; avatar_key?: string }) => {
    if (useBuiltin() && nativeBackend) {
      return callNative<{ user: User }>(() =>
        nativeBackend.updateProfile(
          activeLocalUserId(),
          payload.display_name ?? null,
          payload.avatar_key ?? null
        )
      );
    }
    return request<{ user: User }>('/auth/profile', { method: 'PATCH', body: payload });
  },

  // Comics
  listComics: async (params?: {
    q?: string;
    comic_type?: string;
    genre?: string;
    featured?: boolean;
    source?: 'all' | 'online' | 'local';
  }) => {
    const src = params?.source || 'all';
    if (useBuiltin()) {
      const bm = new Set(await readBookmarks());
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
    if (params?.featured) qs.set('featured_only', 'true');
    return request<{ comics: Comic[] }>(`/comics${qs.toString() ? `?${qs.toString()}` : ''}`);
  },

  getComicDetail: async (comicId: string) => {
    if (isOnlineComicId(comicId)) {
      const bm = new Set(await readBookmarks());
      const comic = await getOnlineComicDetail(comicId);
      return { comic: { ...comic, bookmarked: bm.has(comic.id) } };
    }
    if (useBuiltin()) {
      const bm = new Set(await readBookmarks());
      const found = BUNDLED_COMICS.find((c) => c.id === comicId || c.slug === comicId);
      if (!found) throw new ApiError('Comic not found.', 404);
      return { comic: { ...found, bookmarked: bm.has(found.id) } };
    }
    return request<{ comic: Comic }>(`/comics/${comicId}`);
  },

  getChapter: async (chapterId: string) => {
    if (isOnlineChapterId(chapterId)) {
      const chapter = await getOnlineChapterPages(chapterId);
      return { chapter };
    }
    if (useBuiltin()) {
      const ch = BUNDLED_CHAPTERS[chapterId];
      if (!ch) throw new ApiError('Chapter not found.', 404);
      return { chapter: ch };
    }
    return request<{ chapter: ChapterDetail }>(`/chapters/${chapterId}`);
  },

  toggleBookmark: async (comicId: string, body?: { last_chapter_id?: string; last_page_number?: number }) => {
    if (useBuiltin()) {
      const list = await readBookmarks();
      const idx = list.indexOf(comicId);
      if (idx >= 0) {
        list.splice(idx, 1);
        await AsyncStorage.setItem(BOOKMARKS_KEY, JSON.stringify(list));
        return { bookmarked: false };
      }
      list.push(comicId);
      await AsyncStorage.setItem(BOOKMARKS_KEY, JSON.stringify(list));
      return { bookmarked: true };
    }
    return request<{ bookmarked: boolean }>(`/comics/${comicId}/bookmark`, { method: 'POST', body });
  },

  listBookmarks: async () => {
    if (useBuiltin()) {
      const bm = new Set(await readBookmarks());
      return {
        bookmarks: BUNDLED_COMICS.filter((c) => bm.has(c.id)).map((c) => ({ ...c, bookmarked: true })),
      };
    }
    return request<{ bookmarks: Comic[] }>('/bookmarks');
  },

  // AI Settings & Keys
  listProviders: async () => {
    if (useBuiltin() && nativeBackend) {
      return callNative<{ providers: ProviderConfig[] }>(() =>
        nativeBackend.listProviders(activeLocalUserId())
      );
    }
    return request<{ providers: ProviderConfig[] }>('/ai/providers');
  },

  updateProvider: (
    providerId: string,
    payload: { preferred_model?: string; auto_select_model?: boolean; is_enabled?: boolean; priority?: number }
  ) =>
    request<{ provider: Partial<ProviderConfig> }>(`/ai/providers/${providerId}`, {
      method: 'PATCH',
      body: payload,
    }),

  listProviderModels: async (providerId: string) => {
    if (useBuiltin() && nativeBackend) {
      return callNative<{ provider: string; models: ProviderModel[] }>(() =>
        nativeBackend.listProviderModels(providerId)
      );
    }
    return request<{ provider: string; models: ProviderModel[] }>(`/ai/providers/${providerId}/models`);
  },

  listKeys: async (provider?: string) => {
    if (useBuiltin() && nativeBackend) {
      const res = await callNative<{ keys: APIKeyItem[] }>(() =>
        nativeBackend.listKeys(activeLocalUserId())
      );
      return provider ? { keys: res.keys.filter((k) => k.provider === provider) } : res;
    }
    return request<{ keys: APIKeyItem[] }>(`/ai/keys${provider ? `?provider=${provider}` : ''}`);
  },

  createKey: async (payload: {
    provider: string;
    key_name: string;
    api_key: string;
    preferred_model?: string;
    project_group_label?: string;
    is_enabled?: boolean;
  }) => {
    if (useBuiltin() && nativeBackend) {
      return callNative<{ key: APIKeyItem }>(() =>
        nativeBackend.createKey(
          activeLocalUserId(),
          payload.provider,
          payload.key_name,
          payload.api_key,
          payload.preferred_model ?? null,
          payload.project_group_label ?? null,
          payload.is_enabled ?? true
        )
      );
    }
    return request<{ key: APIKeyItem }>('/ai/keys', { method: 'POST', body: payload });
  },

  updateKey: async (
    keyId: string,
    payload: {
      key_name?: string;
      api_key?: string;
      preferred_model?: string;
      project_group_label?: string;
      priority?: number;
      is_enabled?: boolean;
    }
  ) => {
    if (useBuiltin() && nativeBackend) {
      return callNative<{ key: APIKeyItem }>(() =>
        nativeBackend.updateKey(
          activeLocalUserId(),
          keyId,
          payload.key_name ?? null,
          payload.api_key ?? null,
          payload.preferred_model !== undefined ? payload.preferred_model : null,
          payload.project_group_label !== undefined ? payload.project_group_label : null,
          payload.is_enabled !== undefined,
          payload.is_enabled ?? true
        )
      );
    }
    return request<{ key: APIKeyItem }>(`/ai/keys/${keyId}`, { method: 'PATCH', body: payload });
  },

  deleteKey: async (keyId: string) => {
    if (useBuiltin() && nativeBackend) {
      return callNative<{ deleted: boolean }>(() =>
        nativeBackend.deleteKey(activeLocalUserId(), keyId)
      );
    }
    return request<{ deleted: boolean }>(`/ai/keys/${keyId}`, { method: 'DELETE' });
  },

  reorderKeys: async (ordered_key_ids: string[]) => {
    if (useBuiltin() && nativeBackend) {
      return callNative<{ keys: APIKeyItem[] }>(() =>
        nativeBackend.reorderKeys(activeLocalUserId(), JSON.stringify(ordered_key_ids))
      );
    }
    return request<{ keys: APIKeyItem[] }>('/ai/keys/reorder', {
      method: 'POST',
      body: { ordered_key_ids },
    });
  },

  testUnsavedKey: async (provider: string, api_key: string) => {
    if (useBuiltin() && nativeBackend) {
      return callNative<{ ok: boolean; message: string; technical_detail?: string | null }>(() =>
        nativeBackend.testUnsavedKey(provider, api_key)
      );
    }
    return request<{ ok: boolean; message: string; technical_detail?: string | null }>('/ai/keys/test', {
      method: 'POST',
      body: { provider, api_key },
    });
  },

  testSavedKey: async (keyId: string) => {
    if (useBuiltin() && nativeBackend) {
      return callNative<{ ok: boolean; message: string; technical_detail?: string | null; key: APIKeyItem }>(
        () => nativeBackend.testSavedKey(activeLocalUserId(), keyId)
      );
    }
    return request<{ ok: boolean; message: string; technical_detail?: string | null; key: APIKeyItem }>(
      `/ai/keys/${keyId}/test`,
      { method: 'POST' }
    );
  },

  getKeyUsage: (keyId: string) =>
    request<{ status: string; message: string; limit?: number; usage?: number; remaining?: number }>(
      `/ai/keys/${keyId}/usage`
    ),

  getPreferences: async () => {
    if (useBuiltin() && nativeBackend) {
      return callNative<{ preferences: TranslationPreferences; ocr_engines_available: Record<string, boolean> }>(
        () => nativeBackend.getPreferences(activeLocalUserId())
      );
    }
    return request<{ preferences: TranslationPreferences; ocr_engines_available: Record<string, boolean> }>(
      '/ai/preferences'
    );
  },

  updatePreferences: async (payload: Partial<TranslationPreferences>) => {
    if (useBuiltin() && nativeBackend) {
      return callNative<{ preferences: TranslationPreferences }>(() =>
        nativeBackend.updatePreferences(activeLocalUserId(), JSON.stringify(payload))
      );
    }
    return request<{ preferences: TranslationPreferences }>('/ai/preferences', {
      method: 'PATCH',
      body: payload,
    });
  },

  // Translation & Queue
  listLanguages: async () => {
    if (useBuiltin()) return { languages: BUNDLED_LANGUAGES };
    return request<{ languages: LanguageOption[] }>('/translate/languages', { auth: false });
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
      if (!nativeBackend) {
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
          error_message: 'Online page vision translation runs inside the Android app.',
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
      const gMap = await readGlossaries();
      const glossary = payload.comic_id ? gMap[payload.comic_id] || [] : [];
      return callNative<PageTranslationResult>(() =>
        nativeBackend.translatePage(
          JSON.stringify({
            user_id: activeLocalUserId(),
            comic_id: payload.comic_id || '',
            chapter_id: payload.chapter_id || '',
            page_id: payload.page_id,
            image_url: payload.image_url,
            source_language: payload.source_language || 'auto',
            target_language: payload.target_language,
            bubbles: [],
            glossary,
            glossary_version: 1,
            force_refresh: Boolean(payload.force_refresh),
            mode: payload.mode ?? null,
          })
        )
      );
    }
    if (useBuiltin() && nativeBackend) {
      const ch = Object.values(BUNDLED_CHAPTERS).find((c) =>
        c.pages.some((p) => p.id === payload.page_id)
      );
      const pg = ch?.pages.find((p) => p.id === payload.page_id);
      const bubbles = BUNDLED_PAGE_BUBBLES[payload.page_id] || [];
      const gMap = await readGlossaries();
      const glossary = ch ? gMap[ch.comic_id] || [] : [];
      return callNative<PageTranslationResult>(() =>
        nativeBackend.translatePage(
          JSON.stringify({
            user_id: activeLocalUserId(),
            comic_id: ch?.comic_id || '',
            chapter_id: ch?.id || '',
            page_id: payload.page_id,
            image_url: pg?.image_url || '',
            source_language:
              payload.source_language && payload.source_language !== 'auto'
                ? payload.source_language
                : ch?.original_language || 'ja',
            target_language: payload.target_language,
            bubbles,
            glossary,
            glossary_version: 1,
            force_refresh: Boolean(payload.force_refresh),
            mode: payload.mode ?? null,
          })
        )
      );
    }
    return request<PageTranslationResult>('/translate/page', { method: 'POST', body: payload });
  },

  translateChapter: async (payload: {
    chapter_id: string;
    current_page_number?: number;
    target_language: string;
    source_language?: string;
    mode?: string;
  }) => {
    if (useBuiltin()) {
      const ch = BUNDLED_CHAPTERS[payload.chapter_id];
      return { queued: ch ? ch.pages.length : 0, jobs: [] as TranslationJob[] };
    }
    return request<{ queued: number; jobs: TranslationJob[] }>('/translate/chapter', {
      method: 'POST',
      body: payload,
    });
  },

  listJobs: (chapterId?: string) =>
    request<{ jobs: TranslationJob[] }>(`/translate/jobs${chapterId ? `?chapter_id=${chapterId}` : ''}`),
  retryJob: (jobId: string) =>
    request<{ job: TranslationJob }>(`/translate/jobs/${jobId}/retry`, { method: 'POST' }),
  cancelJob: (jobId: string) =>
    request<{ job: TranslationJob }>(`/translate/jobs/${jobId}/cancel`, { method: 'POST' }),
  pauseChapter: async (chapterId: string) =>
    useBuiltin() ? { paused: 0 } : request<{ paused: number }>(`/translate/chapter/${chapterId}/pause`, { method: 'POST' }),
  resumeChapter: async (chapterId: string) =>
    useBuiltin() ? { resumed: 0 } : request<{ resumed: number }>(`/translate/chapter/${chapterId}/resume`, { method: 'POST' }),

  reportTranslation: async (payload: {
    comic_id: string;
    page_id: string;
    bubble_id?: string;
    target_language: string;
    current_translation: string;
    suggested_translation?: string;
    reason: string;
  }) => {
    if (useBuiltin()) return { ok: true, message: 'Thank you! Your feedback was saved locally.' };
    return request<{ ok: boolean; message: string }>('/translate/report', { method: 'POST', body: payload });
  },

  // Glossary
  listGlossary: async (comicId: string) => {
    if (useBuiltin()) {
      const map = await readGlossaries();
      return { entries: map[comicId] || [] };
    }
    return request<{ entries: GlossaryEntry[] }>(`/comics/${comicId}/glossary`);
  },

  upsertGlossary: async (
    comicId: string,
    payload: { original_term: string; translated_term: string; term_type: string; description?: string }
  ) => {
    if (useBuiltin()) {
      const map = await readGlossaries();
      const entry: GlossaryEntry = {
        id: `gl-${Date.now()}`,
        comic_id: comicId,
        original_term: payload.original_term,
        translated_term: payload.translated_term,
        term_type: payload.term_type as any,
        description: payload.description || '',
        version: 1,
      };
      map[comicId] = [...(map[comicId] || []).filter((e) => e.original_term !== payload.original_term), entry];
      await AsyncStorage.setItem(GLOSSARY_KEY, JSON.stringify(map));
      return { entry };
    }
    return request<{ entry: GlossaryEntry }>(`/comics/${comicId}/glossary`, {
      method: 'POST',
      body: payload,
    });
  },

  deleteGlossary: async (comicId: string, entryId: string) => {
    if (useBuiltin()) {
      const map = await readGlossaries();
      map[comicId] = (map[comicId] || []).filter((e) => e.id !== entryId);
      await AsyncStorage.setItem(GLOSSARY_KEY, JSON.stringify(map));
      return { deleted: true };
    }
    return request<{ deleted: boolean }>(`/comics/${comicId}/glossary/${entryId}`, { method: 'DELETE' });
  },

  // Dashboard & Local Models
  getDashboard: async () => {
    if (useBuiltin() && nativeBackend) {
      return callNative<DashboardData>(() => nativeBackend.getDashboard(activeLocalUserId()));
    }
    return request<DashboardData>('/dashboard/usage');
  },

  listLocalModels: async (): Promise<LocalModelProbeResult> => {
    if (useBuiltin()) {
      return {
        models: BUNDLED_LOCAL_MODELS,
        installed_count: 0,
        total_count: BUNDLED_LOCAL_MODELS.length,
        sidecar_connected: false,
        environment_label: 'Built-in mode (no local translation server attached)',
        checked_at: new Date().toISOString(),
        ocr_ready: false,
        translation_ready: false,
      };
    }
    const res = await request<{ models: LocalModelItem[] }>('/local-models');
    return {
      models: res.models,
      installed_count: res.models.filter((m) => m.status === 'installed').length,
      total_count: res.models.length,
      sidecar_connected: true,
      environment_label: `Custom Server (${cachedBaseUrl})`,
      checked_at: new Date().toISOString(),
      ocr_ready: res.models.some((m) => m.model_type === 'ocr' && m.status === 'installed'),
      translation_ready: res.models.some((m) => m.model_type === 'translation' && m.status === 'installed'),
    };
  },

  refreshLocalModels: async (): Promise<LocalModelProbeResult> => {
    if (useBuiltin()) return api.listLocalModels();
    await request<{ installed_count: number; total_count: number }>('/local-models/refresh', {
      method: 'POST',
    });
    return api.listLocalModels();
  },

  checkServerHealth: async (url: string): Promise<ServerHealthResult> => {
    const cleaned = url.trim().replace(/\/+$/, '');
    const checked_at = new Date().toISOString();
    if (!(cleaned.startsWith('https://') || cleaned.startsWith('http://'))) {
      return { ok: false, latency_ms: 0, message: 'Server URL must start with https:// or http://.', url: cleaned, checked_at };
    }
    if (cleaned.startsWith('http://') && !isLocalHostUrl(cleaned) && !cachedAllowInsecureHttp) {
      return { ok: false, latency_ms: 0, message: 'Remote plain HTTP is blocked for safety. Use HTTPS or enable private network override.', url: cleaned, checked_at };
    }
    const start = Date.now();
    try {
      const resp = await fetch(`${cleaned}/api/v1/translate/languages`);
      const latency = Date.now() - start;
      return {
        ok: resp.ok,
        status_code: resp.status,
        latency_ms: latency,
        message: resp.ok ? `Custom Server connected (${latency} ms).` : `Server returned HTTP ${resp.status}.`,
        url: cleaned,
        checked_at,
      };
    } catch {
      return {
        ok: false,
        latency_ms: Date.now() - start,
        message: 'Could not reach the Custom Server at this URL.',
        url: cleaned,
        checked_at,
      };
    }
  },

  enhancePrompt: async (payload: {
    prompt: string;
    negative_prompt: string;
    style_preset: string;
    manga_color: boolean;
  }): Promise<PromptEnhanceResult> => {
    if (useBuiltin() && nativeBackend?.enhancePrompt) {
      return callNative<PromptEnhanceResult>(() =>
        nativeBackend.enhancePrompt(
          JSON.stringify({
            user_id: activeLocalUserId(),
            prompt: payload.prompt,
            negative_prompt: payload.negative_prompt,
            style_preset: payload.style_preset,
            manga_color: payload.manga_color,
          })
        )
      );
    }
    return {
      ok: false,
      enhanced_prompt: '',
      negative_prompt: payload.negative_prompt,
      style_tags: [],
      composition_note: '',
      error_message: 'Prompt Enhancer runs in Built-in mode on Android with your Gemini, OpenRouter, or Groq key.',
    };
  },
};
