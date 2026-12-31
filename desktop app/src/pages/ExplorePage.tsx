import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Search, X } from 'lucide-react';
import { api, mediaUrl } from '../api/client';
import type { Comic } from '../api/types';
import { EmptyState } from '../components/ui';

interface Props {
  initialGenre?: string;
  onOpenComic: (id: string) => void;
}

const TYPES = ['All', 'Manga', 'Manhwa', 'Manhua'];

export const ExplorePage: React.FC<Props> = ({ initialGenre, onOpenComic }) => {
  const [query, setQuery] = useState('');
  const [comicType, setComicType] = useState('All');
  const [source, setSource] = useState<'all' | 'online' | 'local'>('all');
  const [genre, setGenre] = useState<string | undefined>(initialGenre);
  const [comics, setComics] = useState<Comic[]>([]);
  const [onlineError, setOnlineError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setGenre(initialGenre);
  }, [initialGenre]);

  useEffect(() => {
    let active = true;
    const t = setTimeout(async () => {
      setLoading(true);
      setOnlineError(null);
      try {
        const res = (await api.listComics({
          q: query.trim() || undefined,
          comic_type: comicType === 'All' ? undefined : comicType,
          genre,
          source,
        })) as { comics: Comic[]; online_error?: string };
        if (active) {
          setComics(res.comics);
          setOnlineError(res.online_error || null);
        }
      } catch (err: any) {
        if (active) setOnlineError(err?.message || 'Could not load comics.');
      } finally {
        if (active) setLoading(false);
      }
    }, 220);
    return () => {
      active = false;
      clearTimeout(t);
    };
  }, [query, comicType, genre, source, reloadTick]);

  return (
    <div className="space-y-6 pb-8">
      <div>
        <h1 className="text-3xl font-black text-ink">Explore Webtoons</h1>
        <p className="text-sm font-semibold text-ink-muted">
          Live online catalog powered by MangaDex plus your featured KawaiiToon samples.
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        {(
          [
            { id: 'all', label: 'All Sources' },
            { id: 'online', label: 'Online · MangaDex' },
            { id: 'local', label: 'Samples (AI Ready)' },
          ] as const
        ).map((s) => (
          <button
            key={s.id}
            onClick={() => setSource(s.id)}
            className={`px-3.5 py-1.5 rounded-full text-xs font-extrabold transition ${
              source === s.id
                ? 'bg-sakura text-white shadow-sm'
                : 'bg-sakura-soft text-sakura-deep'
            }`}
          >
            {s.label}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[240px] max-w-md">
          <Search size={16} className="absolute left-4 top-1/2 -translate-y-1/2 text-violet" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search comics, authors, genres…"
            className="clay-input w-full pl-10 pr-9 py-2.5 text-sm font-semibold"
          />
          {query && (
            <button
              onClick={() => setQuery('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-ink-muted hover:text-ink"
            >
              <X size={15} />
            </button>
          )}
        </div>

        <div className="flex gap-2">
          {TYPES.map((t) => (
            <button
              key={t}
              onClick={() => setComicType(t)}
              className={`px-4 py-2 rounded-full text-xs font-extrabold transition ${
                comicType === t
                  ? 'bg-violet text-white shadow-md'
                  : 'bg-violet-soft text-violet-deep hover:bg-violet-muted/50'
              }`}
            >
              {t}
            </button>
          ))}
        </div>

        {genre && (
          <button
            onClick={() => setGenre(undefined)}
            className="px-3.5 py-2 rounded-full text-xs font-extrabold bg-sakura-soft text-sakura-deep flex items-center gap-1"
          >
            {genre} <X size={13} />
          </button>
        )}
      </div>

      {onlineError && (
        <div className="rounded-2xl bg-peach-soft border border-peach-deep/20 px-4 py-3 flex items-center justify-between gap-4 text-xs font-bold text-peach-deep">
          <span>Online catalog issue: {onlineError}</span>
          <button
            onClick={() => setReloadTick((n) => n + 1)}
            className="clay-btn-secondary px-3 py-1.5 text-xs font-extrabold shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((k) => (
            <div key={k} className="h-32 rounded-[22px] bg-violet-soft/60 animate-pulse" />
          ))}
        </div>
      ) : comics.length === 0 ? (
        <EmptyState
          image="/assets/mascot_mint_cat.png"
          title={onlineError ? 'Could not load online comics' : 'No matching comics found'}
          subtitle={onlineError || 'Try clearing your search or switching category filters.'}
          action={
            <button
              onClick={() => {
                setQuery('');
                setComicType('All');
                setGenre(undefined);
                setReloadTick((n) => n + 1);
              }}
              className="clay-btn-primary px-5 py-2 text-xs font-extrabold"
            >
              {onlineError ? 'Retry Online Catalog' : 'Reset Filters'}
            </button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {comics.map((c) => (
            <motion.div
              key={c.id}
              whileHover={{ y: -2 }}
              onClick={() => onOpenComic(c.id)}
              className="clay-card p-3 flex items-center gap-4 cursor-pointer"
            >
              <img
                src={mediaUrl(c.cover_url)}
                alt={c.title}
                referrerPolicy="no-referrer"
                onError={(e) => {
                  (e.currentTarget as HTMLImageElement).src = '/assets/hero_magic_languages.png';
                }}
                className="w-24 h-28 rounded-2xl object-cover shrink-0 bg-violet-soft"
              />
              <div className="min-w-0 flex-1">
                <h3 className="text-base font-black text-ink truncate">{c.title}</h3>
                <p className="text-xs font-extrabold text-violet mt-0.5">
                  {c.comic_type} · {c.original_language.toUpperCase()}
                </p>
                <p className="text-xs font-semibold text-ink-secondary mt-2">
                  {c.chapter_count} Chapter{c.chapter_count === 1 ? '' : 's'}
                </p>
                <p className="text-[11px] font-semibold text-ink-muted mt-0.5">
                  Updated {c.updated_label}
                </p>
              </div>
            </motion.div>
          ))}
        </div>
      )}
    </div>
  );
};
