import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowRight, BookOpen, KeyRound, Sparkles } from 'lucide-react';
import { api, mediaUrl } from '../api/client';
import type { Comic, User } from '../api/types';

interface Props {
  user: User;
  onOpenComic: (id: string) => void;
  onNavigate: (page: string, param?: string) => void;
}

const CATEGORIES = ['4-Koma', 'Fantasy', 'Comedy', 'Romance', 'Adventure', 'Action', 'School'];

export const HomePage: React.FC<Props> = ({ user, onOpenComic, onNavigate }) => {
  const [comics, setComics] = useState<Comic[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.listComics()
      .then((res) => setComics(res.comics))
      .finally(() => setLoading(false));
  }, []);

  const hero = comics.find((c) => c.is_featured) || comics[0];

  return (
    <div className="space-y-8 pb-8">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-extrabold text-violet uppercase tracking-wider">
            Welcome back, {user.display_name}
          </p>
          <h1 className="text-3xl font-black text-ink tracking-tight">Discover Comics</h1>
        </div>
        <button
          onClick={() => onNavigate('ai-settings')}
          className="clay-btn-secondary px-4 py-2 text-xs font-extrabold flex items-center gap-2"
        >
          <KeyRound size={15} />
          Manage AI Keys
        </button>
      </div>

      {/* Hero Featured Banner */}
      {loading ? (
        <div className="h-64 rounded-[28px] bg-violet-soft/60 animate-pulse" />
      ) : hero ? (
        <motion.div
          whileHover={{ y: -2 }}
          onClick={() => onOpenComic(hero.id)}
          className="relative h-72 rounded-[28px] overflow-hidden cursor-pointer shadow-lg border border-white"
        >
          <img
            src={mediaUrl(hero.banner_url || hero.cover_url)}
            alt={hero.title}
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#251F3B]/80 via-[#251F3B]/25 to-transparent flex flex-col justify-between p-7">
            <span className="self-start inline-flex items-center gap-1.5 bg-white/95 text-violet-deep px-3 py-1 rounded-full text-[11px] font-extrabold shadow-sm">
              <Sparkles size={12} />
              FEATURED · {hero.original_language.toUpperCase()} → EN
            </span>
            <div className="flex items-end justify-between gap-6">
              <div className="max-w-xl">
                <h2 className="text-3xl font-black text-white">{hero.title}</h2>
                <p className="text-sm font-semibold text-white/90 mt-1 line-clamp-2">
                  {hero.synopsis}
                </p>
              </div>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenComic(hero.id);
                }}
                className="clay-btn-primary px-6 py-3 text-sm font-extrabold flex items-center gap-2 shrink-0"
              >
                <BookOpen size={16} />
                Read Now
              </button>
            </div>
          </div>
        </motion.div>
      ) : null}

      {/* Summary Stat Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Library Comics', value: comics.length || '—', bg: 'bg-violet-soft text-violet-deep' },
          { label: 'AI Providers', value: '3 Ready', bg: 'bg-sakura-soft text-sakura-deep' },
          { label: 'Target Languages', value: '15+', bg: 'bg-sky-soft text-sky-deep' },
          { label: 'Shared Cache', value: 'Active', bg: 'bg-mint-soft text-mint-deep' },
        ].map((stat) => (
          <div key={stat.label} className={`rounded-[22px] p-4 ${stat.bg} border border-white/70`}>
            <div className="text-2xl font-black">{stat.value}</div>
            <div className="text-xs font-bold opacity-80 mt-0.5">{stat.label}</div>
          </div>
        ))}
      </div>

      {/* Popular Grid */}
      <div>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-xl font-black text-ink">Popular Online &amp; Featured</h2>
          <button
            onClick={() => onNavigate('explore')}
            className="text-xs font-extrabold text-violet hover:underline flex items-center gap-1"
          >
            Browse all <ArrowRight size={13} />
          </button>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-5">
          {comics.slice(0, 12).map((c) => (
            <motion.div
              key={c.id}
              whileHover={{ y: -4 }}
              onClick={() => onOpenComic(c.id)}
              className="clay-card overflow-hidden cursor-pointer flex flex-col"
            >
              <div className="relative h-56 overflow-hidden">
                <img
                  src={mediaUrl(c.cover_url)}
                  alt={c.title}
                  referrerPolicy="no-referrer"
                  onError={(e) => {
                    (e.currentTarget as HTMLImageElement).src = '/assets/hero_magic_languages.png';
                  }}
                  className="w-full h-full object-cover"
                />
                <span className="absolute top-2.5 right-2.5 bg-white/95 text-violet-deep px-2 py-0.5 rounded-full text-[10px] font-black shadow-sm">
                  {c.original_language.toUpperCase()}
                </span>
              </div>
              <div className="p-3.5">
                <h3 className="text-sm font-extrabold text-ink truncate">{c.title}</h3>
                <p className="text-xs font-bold text-violet mt-0.5">
                  {c.comic_type} · {c.chapter_count} Ch
                </p>
              </div>
            </motion.div>
          ))}
        </div>
      </div>

      {/* Categories & AI Callout */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="clay-card p-6 lg:col-span-2">
          <h3 className="text-lg font-black text-ink mb-3">Quick Categories</h3>
          <div className="flex flex-wrap gap-2">
            {CATEGORIES.map((cat, idx) => (
              <button
                key={cat}
                onClick={() => onNavigate('explore', cat)}
                className={`px-4 py-2 rounded-full text-xs font-extrabold transition hover:scale-[1.03] ${
                  idx % 3 === 1
                    ? 'bg-sakura-soft text-sakura-deep'
                    : idx % 3 === 2
                    ? 'bg-sky-soft text-sky-deep'
                    : 'bg-violet-soft text-violet-deep'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        <button
          onClick={() => onNavigate('ai-studio')}
          className="clay-card p-5 flex items-center gap-4 text-left hover:scale-[1.01] transition"
        >
          <img src="/assets/mascot_ai_robot.png" alt="" className="w-16 h-16 rounded-2xl object-contain shrink-0" />
          <div>
            <h3 className="text-sm font-black text-ink">AI Translation Studio</h3>
            <p className="text-xs font-semibold text-ink-muted mt-0.5">
              View usage charts, cache savings, and key health.
            </p>
            <span className="inline-flex items-center gap-1 text-xs font-extrabold text-violet mt-2">
              Open Studio <ArrowRight size={12} />
            </span>
          </div>
        </button>
      </div>
    </div>
  );
};
