/**
 * Live public Webtoon / Manga / Manhua catalog powered by the free MangaDex API.
 * Safe content ratings only. No API key required.
 */

import type { ChapterDetail, Comic } from '../api/types';

const API = 'https://api.mangadex.org';
const COVERS = 'https://uploads.mangadex.org/covers';

export const ONLINE_COMIC_PREFIX = 'mdx:';
export const ONLINE_CHAPTER_PREFIX = 'mdx-ch:';

export function isOnlineComicId(id: string): boolean {
  return id.startsWith(ONLINE_COMIC_PREFIX);
}

export function isOnlineChapterId(id: string): boolean {
  return id.startsWith(ONLINE_CHAPTER_PREFIX);
}

function pickLocalized(map: Record<string, string> | undefined, fallback = 'Untitled'): string {
  if (!map) return fallback;
  return map.en || map['ja-ro'] || map.ja || map.ko || map.zh || Object.values(map)[0] || fallback;
}

function mapOrigLangToType(lang: string): string {
  if (lang === 'ko') return 'Manhwa';
  if (lang === 'zh' || lang === 'zh-hk') return 'Manhua';
  return 'Manga';
}

function mapTypeToOrigLang(comicType?: string): string | null {
  if (!comicType || comicType === 'All') return null;
  const t = comicType.toLowerCase();
  if (t === 'manhwa') return 'ko';
  if (t === 'manhua') return 'zh';
  if (t === 'manga') return 'ja';
  return null;
}

function parseComic(item: any): Comic {
  const attr = item.attributes || {};
  const rels: any[] = item.relationships || [];
  const coverRel = rels.find((r) => r.type === 'cover_art' && r.attributes?.fileName);
  const authorRel = rels.find((r) => r.type === 'author' && r.attributes?.name);
  const coverUrl = coverRel
    ? `${COVERS}/${item.id}/${coverRel.attributes.fileName}.512.jpg`
    : 'asset:hero-magic';
  const tags: string[] = (attr.tags || [])
    .slice(0, 5)
    .map((t: any) => t.attributes?.name?.en)
    .filter(Boolean);
  const statusRaw = String(attr.status || 'ongoing');
  const status = statusRaw.charAt(0).toUpperCase() + statusRaw.slice(1);
  const origLang = String(attr.originalLanguage || 'ja');

  return {
    id: `${ONLINE_COMIC_PREFIX}${item.id}`,
    slug: item.id,
    title: pickLocalized(attr.title),
    authors: authorRel?.attributes?.name || 'MangaDex Creator',
    comic_type: mapOrigLangToType(origLang),
    genres: tags.length ? tags : ['Webtoon'],
    synopsis: pickLocalized(attr.description, 'Tap a chapter to start reading this live online series!').slice(0, 700),
    status,
    original_language: origLang,
    cover_url: coverUrl,
    banner_url: coverUrl,
    rating: 4.8,
    views: 0,
    is_featured: false,
    is_public: true,
    allow_shared_cache: true,
    chapter_count: attr.lastChapter ? Math.max(1, parseInt(attr.lastChapter, 10) || 1) : 10,
    updated_label: 'Online · MangaDex',
    bookmarked: false,
    glossary_version: 1,
  };
}

export async function searchOnlineComics(params?: {
  q?: string;
  comic_type?: string;
  limit?: number;
}): Promise<Comic[]> {
  const qs = new URLSearchParams();
  qs.set('limit', String(params?.limit || 16));
  qs.append('includes[]', 'cover_art');
  qs.append('includes[]', 'author');
  qs.append('contentRating[]', 'safe');
  qs.set('hasAvailableChapters', 'true');
  qs.set('order[followedCount]', 'desc');
  if (params?.q && params.q.trim()) {
    qs.set('title', params.q.trim());
  }
  const origLang = mapTypeToOrigLang(params?.comic_type);
  if (origLang) {
    qs.append('originalLanguage[]', origLang);
  } else {
    qs.append('originalLanguage[]', 'ko');
    qs.append('originalLanguage[]', 'ja');
    qs.append('originalLanguage[]', 'zh');
  }

  const resp = await fetch(`${API}/manga?${qs.toString()}`, {
    headers: { 'User-Agent': 'KawaiiToon/1.0' },
  });
  if (!resp.ok) throw new Error(`Online catalog unavailable (${resp.status}).`);
  const data = await resp.json();
  return (data.data || []).map(parseComic);
}

export async function getOnlineComicDetail(
  prefixedId: string,
  translatedLang = 'en'
): Promise<Comic> {
  const rawId = prefixedId.replace(ONLINE_COMIC_PREFIX, '');
  const headers = { 'User-Agent': 'KawaiiToon/1.0' };
  const [mResp, fResp] = await Promise.all([
    fetch(`${API}/manga/${rawId}?includes[]=cover_art&includes[]=author`, { headers }),
    fetch(
      `${API}/manga/${rawId}/feed?limit=80&includeExternalUrl=0&contentRating[]=safe&order[chapter]=asc&translatedLanguage[]=${encodeURIComponent(translatedLang)}`,
      { headers }
    ),
  ]);
  if (!mResp.ok) throw new Error('Could not load online series details.');
  const mData = await mResp.json();
  const comic = parseComic(mData.data);

  let rawChapters: any[] = [];
  if (fResp.ok) {
    const fData = await fResp.json();
    rawChapters = (fData.data || []).filter((c: any) => (c.attributes?.pages || 0) > 0);
  }

  if (rawChapters.length === 0 && translatedLang !== 'all') {
    const anyResp = await fetch(
      `${API}/manga/${rawId}/feed?limit=60&includeExternalUrl=0&contentRating[]=safe&order[chapter]=asc`,
      { headers }
    );
    if (anyResp.ok) {
      const anyData = await anyResp.json();
      rawChapters = (anyData.data || []).filter((c: any) => (c.attributes?.pages || 0) > 0);
    }
  }

  const bestByNum = new Map<string, any>();
  for (const ch of rawChapters) {
    const numKey = String(ch.attributes?.chapter || ch.id);
    const prev = bestByNum.get(numKey);
    if (!prev || (ch.attributes?.pages || 0) > (prev.attributes?.pages || 0)) {
      bestByNum.set(numKey, ch);
    }
  }

  const chapters = Array.from(bestByNum.values())
    .sort((a, b) => (parseFloat(b.attributes?.chapter || '0') || 0) - (parseFloat(a.attributes?.chapter || '0') || 0))
    .slice(0, 50)
    .map((c, idx) => {
      const chNumStr = c.attributes?.chapter || String(idx + 1);
      const chTitle = c.attributes?.title ? `: ${c.attributes.title}` : '';
      const langTag = (c.attributes?.translatedLanguage || '').toUpperCase();
      return {
        id: `${ONLINE_CHAPTER_PREFIX}${c.id}`,
        chapter_number: parseFloat(chNumStr) || idx + 1,
        title: `Ch. ${chNumStr}${chTitle}${langTag ? ` (${langTag})` : ''}`,
        page_count: c.attributes?.pages || 0,
        is_released: true,
      };
    });

  comic.chapters = chapters;
  comic.chapter_count = chapters.length;
  return comic;
}

export async function getOnlineChapterPages(prefixedChapterId: string): Promise<ChapterDetail> {
  const rawId = prefixedChapterId.replace(ONLINE_CHAPTER_PREFIX, '');
  const headers = { 'User-Agent': 'KawaiiToon/1.0' };
  const [metaResp, homeResp] = await Promise.all([
    fetch(`${API}/chapter/${rawId}?includes[]=manga`, { headers }),
    fetch(`${API}/at-home/server/${rawId}`, { headers }),
  ]);
  if (!homeResp.ok) throw new Error('Could not load chapter pages from MangaDex.');
  const homeData = await homeResp.json();
  const baseUrl: string = homeData.baseUrl;
  const hash: string = homeData.chapter?.hash || '';
  const files: string[] = homeData.chapter?.dataSaver || homeData.chapter?.data || [];
  const modeSegment = homeData.chapter?.dataSaver?.length ? 'data-saver' : 'data';

  let comicId = '';
  let comicTitle = 'Online Webtoon';
  let chTitle = 'Chapter';
  let chNum = 1;
  let origLang = 'en';

  if (metaResp.ok) {
    const meta = await metaResp.json();
    const attr = meta.data?.attributes || {};
    origLang = attr.translatedLanguage || 'en';
    chNum = parseFloat(attr.chapter || '1') || 1;
    chTitle = `Ch. ${attr.chapter || '1'}${attr.title ? `: ${attr.title}` : ''}`;
    const mangaRel = (meta.data?.relationships || []).find((r: any) => r.type === 'manga');
    if (mangaRel) {
      comicId = `${ONLINE_COMIC_PREFIX}${mangaRel.id}`;
      comicTitle = pickLocalized(mangaRel.attributes?.title, 'Online Webtoon');
    }
  }

  return {
    id: prefixedChapterId,
    comic_id: comicId,
    comic_title: comicTitle,
    original_language: origLang,
    chapter_number: chNum,
    title: chTitle,
    pages: files.map((file, idx) => ({
      id: `mdx-p:${rawId}:${idx + 1}`,
      page_number: idx + 1,
      image_url: `${baseUrl}/${modeSegment}/${hash}/${file}`,
      width: 800,
      height: 1160,
      image_hash: hash.slice(0, 12),
    })),
  };
}
