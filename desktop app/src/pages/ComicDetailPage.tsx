import React, { useEffect, useState } from 'react';
import { ArrowLeft, Bookmark, BookOpen, Languages, Sparkles } from 'lucide-react';
import { api, mediaUrl } from '../api/client';
import type { Comic } from '../api/types';
import { StatusBadge } from '../components/ui';
import { RemoteImage } from '../components/RemoteImage';

interface Props {
  comicId: string;
  onBack: () => void;
  onReadChapter: (chapterId: string, comicId: string, title: string) => void;
  onOpenGlossary: (comicId: string, title: string) => void;
  notify: (msg: string, kind?: 'success' | 'error' | 'info') => void;
}

export const ComicDetailPage: React.FC<Props> = ({
  comicId,
  onBack,
  onReadChapter,
  onOpenGlossary,
  notify,
}) => {
  const [comic, setComic] = useState<Comic | null>(null);
  const [loading, setLoading] = useState(true);
  const [queuing, setQueuing] = useState<string | null>(null);

  useEffect(() => {
    api.getComicDetail(comicId)
      .then((res) => setComic(res.comic))
      .catch((err) => notify(err?.message || 'Could not load comic.', 'error'))
      .finally(() => setLoading(false));
  }, [comicId, notify]);

  const toggleBookmark = async () => {
    if (!comic) return;
    const res = await api.toggleBookmark(comic.id);
    setComic({ ...comic, bookmarked: res.bookmarked });
    notify(res.bookmarked ? 'Added to bookmarks!' : 'Removed from bookmarks.', 'success');
  };

  const queueChapter = async (chapterId: string) => {
    setQueuing(chapterId);
    try {
      const res = await api.translateChapter({ chapter_id: chapterId, target_language: 'en', mode: 'auto' });
      notify(`Queued ${res.queued} page(s) for background translation.`, 'success');
    } catch (err: any) {
      notify(err?.message || 'Failed to queue chapter.', 'error');
    } finally {
      setQueuing(null);
    }
  };

  if (loading || !comic) {
    return <div className="h-80 rounded-[28px] bg-violet-soft/50 animate-pulse" />;
  }

  const firstCh = comic.chapters && comic.chapters[comic.chapters.length - 1];

  return (
    <div className="space-y-6 pb-8">
      <button
        onClick={onBack}
        className="clay-btn-secondary px-4 py-2 text-xs font-extrabold inline-flex items-center gap-1.5"
      >
        <ArrowLeft size={15} /> Back
      </button>

      <div className="clay-card overflow-hidden">
        <div className="relative h-64">
          <RemoteImage
            src={mediaUrl(comic.banner_url || comic.cover_url)}
            alt={comic.title}
            minHeightClass="h-full w-full"
            className="w-full h-full object-cover"
          />
          <div className="absolute top-4 right-4">
            <StatusBadge status={comic.status} />
          </div>
        </div>

        <div className="p-7 -mt-8 relative bg-white rounded-t-[28px]">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h1 className="text-3xl font-black text-ink">{comic.title}</h1>
              <p className="text-sm font-bold text-ink-muted mt-1">{comic.authors}</p>
              <p className="text-xs font-extrabold text-violet mt-1">
                {comic.comic_type} · Source: {comic.original_language.toUpperCase()}
              </p>
            </div>

            <div className="flex items-center gap-2.5">
              <button
                onClick={toggleBookmark}
                className={`clay-btn-secondary px-4 py-2.5 text-xs font-extrabold flex items-center gap-1.5 ${
                  comic.bookmarked ? 'text-sakura-deep bg-sakura-soft' : ''
                }`}
              >
                <Bookmark size={15} fill={comic.bookmarked ? 'currentColor' : 'none'} />
                {comic.bookmarked ? 'Bookmarked' : 'Bookmark'}
              </button>
              <button
                onClick={() => onOpenGlossary(comic.id, comic.title)}
                className="clay-btn-secondary px-4 py-2.5 text-xs font-extrabold flex items-center gap-1.5"
              >
                <Sparkles size={15} /> Glossary
              </button>
              {firstCh && (
                <button
                  onClick={() => onReadChapter(firstCh.id, comic.id, comic.title)}
                  className="clay-btn-primary px-6 py-2.5 text-sm font-extrabold flex items-center gap-2"
                >
                  <BookOpen size={16} /> Read Ch 1
                </button>
              )}
            </div>
          </div>

          <p className="text-sm font-semibold text-ink-secondary leading-relaxed mt-5 max-w-3xl">
            {comic.synopsis}
          </p>

          <div className="flex flex-wrap gap-2 mt-4">
            {comic.genres.map((g) => (
              <span key={g} className="px-3 py-1 rounded-full bg-violet-soft text-violet-deep text-xs font-bold">
                {g}
              </span>
            ))}
          </div>
        </div>
      </div>

      <div className="clay-card p-6">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-black text-ink">Chapters ({comic.chapters?.length || 0})</h2>
          <span className="px-3 py-1 rounded-full bg-mint-soft text-mint-deep text-[11px] font-extrabold">
            Shared Cache Enabled
          </span>
        </div>

        <div className="divide-y divide-canvas-alt">
          {(comic.chapters || []).map((ch) => (
            <div key={ch.id} className="py-3.5 flex items-center justify-between gap-4">
              <button
                onClick={() => onReadChapter(ch.id, comic.id, comic.title)}
                className="text-left flex-1 group"
              >
                <div className="text-sm font-extrabold text-violet-deep group-hover:underline">
                  {ch.title}
                </div>
                <div className="text-xs font-semibold text-ink-muted">{ch.page_count} page(s)</div>
              </button>
              <button
                onClick={() => queueChapter(ch.id)}
                disabled={queuing === ch.id}
                className="clay-btn-secondary px-3.5 py-2 text-xs font-extrabold flex items-center gap-1.5"
              >
                <Languages size={14} />
                {queuing === ch.id ? 'Queuing…' : 'Translate Chapter'}
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
