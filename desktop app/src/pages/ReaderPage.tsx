import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Flag,
  KeyRound,
  Layers,
  Pause,
  Play,
  RefreshCw,
  Sparkles,
  X,
} from 'lucide-react';
import { api, getConnectionMode, mediaUrl } from '../api/client';
import { RemoteImage } from '../components/RemoteImage';
import type {
  ChapterDetail,
  ComicPage,
  DisplayMode,
  LanguageOption,
  PageTranslationResult,
  TranslatedBubble,
  TranslationMode,
} from '../api/types';

interface Props {
  chapterId: string;
  comicId: string;
  onBack: () => void;
  onOpenAISettings: () => void;
  notify: (msg: string, kind?: 'success' | 'error' | 'info') => void;
}

const DISPLAY_MODES: Array<{ id: DisplayMode; label: string }> = [
  { id: 'original', label: 'Original' },
  { id: 'translated', label: 'Translated' },
  { id: 'bilingual', label: 'Original + Trans' },
  { id: 'translated_bubbles', label: 'Bubble List' },
  { id: 'bubble_overlay', label: 'Bubble Overlay' },
];

export const ReaderPage: React.FC<Props> = ({
  chapterId,
  comicId,
  onBack,
  onOpenAISettings,
  notify,
}) => {
  const [chapter, setChapter] = useState<ChapterDetail | null>(null);
  const [pageIdx, setPageIdx] = useState(0);
  const [loading, setLoading] = useState(true);
  const [targetLang, setTargetLang] = useState('en');
  const [displayMode, setDisplayMode] = useState<DisplayMode>('bubble_overlay');
  const [engineMode, setEngineMode] = useState<TranslationMode>('auto');
  const [autoNext, setAutoNext] = useState(true);
  const [languages, setLanguages] = useState<LanguageOption[]>([]);
  const [results, setResults] = useState<Record<string, PageTranslationResult>>({});
  const [translatingId, setTranslatingId] = useState<string | null>(null);
  const [paused, setPaused] = useState(false);
  const pausedRef = useRef(false);
  const queueRunningRef = useRef(false);
  const mountedRef = useRef(true);
  const [queueProgress, setQueueProgress] = useState<{ done: number; total: number } | null>(null);
  const [showTech, setShowTech] = useState(false);
  const [webtoonScroll, setWebtoonScroll] = useState(chapterId.startsWith('mdx-ch:'));

  const [selectedBubble, setSelectedBubble] = useState<TranslatedBubble | null>(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState('');
  const [reportSuggestion, setReportSuggestion] = useState('');

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      pausedRef.current = true;
    };
  }, []);

  useEffect(() => {
    Promise.all([
      api.getChapter(chapterId),
      api.listLanguages(),
      api.getPreferences().catch(() => null),
    ])
      .then(([chRes, langRes, prefRes]) => {
        setChapter(chRes.chapter);
        setLanguages(langRes.languages.filter((l) => l.code !== 'auto'));
        if (prefRes?.preferences) {
          setTargetLang(prefRes.preferences.target_language || 'en');
          setDisplayMode(prefRes.preferences.display_mode || 'bubble_overlay');
          setEngineMode(prefRes.preferences.translation_mode || 'auto');
          setAutoNext(prefRes.preferences.auto_translate_next ?? true);
        }
      })
      .finally(() => setLoading(false));
  }, [chapterId]);

  const currentPage = chapter?.pages[pageIdx];
  const currentRes = currentPage ? results[currentPage.id] : undefined;

  const translatePageObj = useCallback(
    async (pg: ComicPage, forceRefresh = false, silent = false) => {
      if (!chapter) return null;
      if (!silent) {
        setTranslatingId(pg.id);
        setShowTech(false);
      }
      try {
        const res = await api.translatePage({
          page_id: pg.id,
          comic_id: comicId || chapter.comic_id,
          chapter_id: chapter.id,
          image_url: pg.image_url,
          target_language: targetLang,
          source_language: 'auto',
          mode: engineMode,
          force_refresh: forceRefresh,
        });
        if (!mountedRef.current) return res;
        setResults((prev) => ({ ...prev, [pg.id]: res }));
        if (!silent) {
          if (res.success) {
            const count = res.bubbles.length;
            notify(
              res.cache_hit
                ? `Loaded page ${pg.page_number} from cache!`
                : count > 0
                ? `Translated ${count} bubble${count === 1 ? '' : 's'} via ${res.provider}!`
                : `No dialogue bubbles detected on page ${pg.page_number}.`,
              'success'
            );
          } else {
            notify(res.error_message || 'Translation unavailable.', 'error');
          }
        }
        return res;
      } catch (err: any) {
        if (!silent && mountedRef.current) {
          notify(err?.message || 'Translation failed.', 'error');
        }
        return null;
      } finally {
        if (!silent && mountedRef.current) setTranslatingId((cur) => (cur === pg.id ? null : cur));
      }
    },
    [chapter, comicId, targetLang, engineMode, notify]
  );

  const translateCurrent = useCallback(
    async (forceRefresh = false) => {
      if (!currentPage) return;
      const res = await translatePageObj(currentPage, forceRefresh, false);
      if (res?.success && autoNext && chapter) {
        const nxt = chapter.pages[pageIdx + 1];
        if (nxt && !results[nxt.id]) {
          translatePageObj(nxt, false, true).catch(() => {});
        }
      }
    },
    [currentPage, translatePageObj, autoNext, chapter, pageIdx, results]
  );

  const runStandaloneQueue = useCallback(
    async (startIdx: number) => {
      if (!chapter || queueRunningRef.current) return;
      queueRunningRef.current = true;
      pausedRef.current = false;
      setPaused(false);
      const targets = chapter.pages.slice(startIdx);
      let done = 0;
      setQueueProgress({ done: 0, total: targets.length });
      for (const pg of targets) {
        if (!mountedRef.current || pausedRef.current) break;
        if (results[pg.id]?.success) {
          done += 1;
          setQueueProgress({ done, total: targets.length });
          continue;
        }
        const r = await translatePageObj(pg, false, true);
        done += 1;
        if (mountedRef.current) setQueueProgress({ done, total: targets.length });
        if (r && !r.success) {
          if (mountedRef.current) notify(r.error_message || 'Stopped chapter queue.', 'error');
          break;
        }
      }
      queueRunningRef.current = false;
      if (mountedRef.current && !pausedRef.current) {
        notify('Chapter translation finished!', 'success');
      }
    },
    [chapter, results, translatePageObj, notify]
  );

  const queueChapter = async () => {
    if (!chapter) return;
    if (getConnectionMode() === 'builtin') {
      notify(`Translating ${chapter.pages.length - pageIdx} pages in background…`, 'info');
      runStandaloneQueue(pageIdx);
      return;
    }
    const res = await api.translateChapter({
      chapter_id: chapter.id,
      current_page_number: currentPage?.page_number || 1,
      target_language: targetLang,
      mode: engineMode,
    });
    setPaused(false);
    pausedRef.current = false;
    notify(`Queued ${res.queued} pages in background.`, 'success');
  };

  const togglePause = async () => {
    if (!chapter) return;
    if (getConnectionMode() === 'builtin') {
      if (paused) {
        pausedRef.current = false;
        setPaused(false);
        notify('Chapter translation resumed.', 'info');
        const nextIdx = chapter.pages.findIndex((p, i) => i >= pageIdx && !results[p.id]?.success);
        runStandaloneQueue(nextIdx >= 0 ? nextIdx : pageIdx);
      } else {
        pausedRef.current = true;
        setPaused(true);
        notify('Chapter translation paused.', 'info');
      }
      return;
    }
    if (paused) {
      await api.resumeChapter(chapter.id);
      setPaused(false);
      notify('Chapter translation resumed.', 'info');
    } else {
      await api.pauseChapter(chapter.id);
      setPaused(true);
      notify('Chapter translation paused.', 'info');
    }
  };

  const renderBubbleOverlays = (pg: ComicPage, res?: PageTranslationResult) => {
    const showOverlay =
      res?.success &&
      res.bubbles.length > 0 &&
      (displayMode === 'bubble_overlay' ||
        (displayMode === 'translated' && !res.translated_image_url));
    if (!showOverlay || !res) return null;
    const denomX = res.coord_space === 'norm1000' ? 1000 : pg.width;
    const denomY = res.coord_space === 'norm1000' ? 1000 : pg.height;
    return res.bubbles.map((b) => (
      <button
        key={b.id}
        type="button"
        onClick={() => setSelectedBubble(b)}
        style={{
          left: `${(b.bbox.x / denomX) * 100}%`,
          top: `${(b.bbox.y / denomY) * 100}%`,
          width: `${Math.max(8, (b.bbox.w / denomX) * 100)}%`,
          height: `${Math.max(4.5, (b.bbox.h / denomY) * 100)}%`,
        }}
        title={`${b.character}: ${b.original}`}
        className="absolute bg-white/95 hover:bg-violet-soft border-2 border-violet-muted rounded-2xl px-1.5 py-0.5 flex items-center justify-center text-center text-[11px] leading-tight font-extrabold text-ink shadow-sm transition cursor-pointer overflow-hidden"
      >
        <span className="line-clamp-5">{b.translated}</span>
      </button>
    ));
  };

  const submitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentPage || !reportReason.trim()) return;
    await api.reportTranslation({
      comic_id: comicId || chapter?.comic_id || '',
      page_id: currentPage.id,
      bubble_id: selectedBubble?.id,
      target_language: targetLang,
      current_translation: selectedBubble?.translated || '',
      suggested_translation: reportSuggestion.trim(),
      reason: reportReason.trim(),
    });
    setReportOpen(false);
    setReportReason('');
    setReportSuggestion('');
    notify('Feedback saved! Thank you.', 'success');
  };

  if (loading || !chapter || !currentPage) {
    return <div className="h-96 rounded-[28px] bg-violet-soft/50 animate-pulse" />;
  }

  const showTranslatedImg =
    (displayMode === 'translated' || displayMode === 'bilingual') &&
    currentRes?.success &&
    currentRes.translated_image_url;

  return (
    <div className="flex flex-col h-[calc(100vh-48px)] gap-4">
      {/* Top Reader Toolbar */}
      <div className="clay-card px-5 py-3 flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <button onClick={onBack} className="clay-btn-secondary w-9 h-9 flex items-center justify-center shrink-0">
            <ArrowLeft size={16} />
          </button>
          <div className="min-w-0">
            <h1 className="text-sm font-black text-ink truncate">{chapter.comic_title}</h1>
            <p className="text-xs font-semibold text-ink-muted truncate">
              {chapter.title} · Page {pageIdx + 1} of {chapter.pages.length}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={() => setWebtoonScroll((v) => !v)}
            className={`px-3 py-1.5 rounded-full text-xs font-extrabold transition ${
              webtoonScroll ? 'bg-sakura-soft text-sakura-deep' : 'clay-btn-secondary'
            }`}
          >
            {webtoonScroll ? 'Webtoon Scroll' : 'Single Page'}
          </button>
          <button
            disabled={pageIdx === 0}
            onClick={() => setPageIdx((i) => Math.max(0, i - 1))}
            className="clay-btn-secondary px-3 py-1.5 text-xs font-extrabold disabled:opacity-40 flex items-center gap-1"
          >
            <ChevronLeft size={14} /> Prev
          </button>
          <button
            disabled={pageIdx >= chapter.pages.length - 1}
            onClick={() => setPageIdx((i) => Math.min(chapter.pages.length - 1, i + 1))}
            className="clay-btn-secondary px-3 py-1.5 text-xs font-extrabold disabled:opacity-40 flex items-center gap-1"
          >
            Next <ChevronRight size={14} />
          </button>
          <button
            onClick={() => translateCurrent(Boolean(currentRes?.success))}
            disabled={translatingId === currentPage.id}
            className="clay-btn-primary px-5 py-2 text-xs font-extrabold flex items-center gap-1.5"
          >
            <Sparkles size={14} />
            {translatingId === currentPage.id
              ? 'Translating…'
              : currentRes?.success
              ? 'Re-translate'
              : 'Translate Page'}
          </button>
        </div>
      </div>

      {/* Main Split Workspace */}
      <div className="flex-1 min-h-0 grid grid-cols-1 xl:grid-cols-[1fr_340px] gap-4">
        {/* Comic Canvas */}
        <div className="clay-card p-5 overflow-y-auto flex flex-col items-center gap-4">
          {currentRes && !currentRes.success && (
            <div className="w-full max-w-2xl rounded-2xl bg-peach-soft border border-peach-deep/20 p-4 text-peach-deep">
              <div className="text-sm font-extrabold">{currentRes.error_message}</div>
              <div className="flex flex-wrap gap-2 mt-3">
                <button
                  onClick={() => translateCurrent(true)}
                  className="clay-btn-primary px-4 py-1.5 text-xs font-extrabold flex items-center gap-1"
                >
                  <RefreshCw size={13} /> Retry
                </button>
                <button
                  onClick={onOpenAISettings}
                  className="clay-btn-secondary px-4 py-1.5 text-xs font-extrabold flex items-center gap-1"
                >
                  <KeyRound size={13} /> Open AI Settings
                </button>
                {currentRes.technical_error && (
                  <button
                    onClick={() => setShowTech((v) => !v)}
                    className="text-xs font-bold underline px-2"
                  >
                    {showTech ? 'Hide details' : 'Technical details'}
                  </button>
                )}
              </div>
              {showTech && currentRes.technical_error && (
                <pre className="mt-3 p-3 rounded-xl bg-white text-[11px] font-mono overflow-x-auto text-ink-secondary">
                  {currentRes.technical_error}
                </pre>
              )}
            </div>
          )}

          {webtoonScroll ? (
            <div className="w-full max-w-[740px] flex flex-col items-center gap-2">
              {chapter.pages.map((pg, idx) => {
                const pgRes = results[pg.id];
                const isBusy = translatingId === pg.id;
                return (
                  <div
                    key={pg.id}
                    onClick={() => setPageIdx(idx)}
                    className="group relative w-full rounded-lg overflow-hidden shadow-sm bg-white"
                  >
                    <RemoteImage
                      src={mediaUrl(pg.image_url)}
                      alt={`Page ${pg.page_number}`}
                      minHeightClass="min-h-[380px] w-full"
                      className="w-full h-auto block"
                    />
                    {renderBubbleOverlays(pg, pgRes)}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setPageIdx(idx);
                        translatePageObj(pg, Boolean(pgRes?.success), false);
                      }}
                      disabled={isBusy}
                      className={`absolute top-2.5 right-2.5 px-3 py-1.5 rounded-full text-[11px] font-extrabold shadow-md flex items-center gap-1 transition ${
                        pgRes?.success
                          ? 'bg-mint-soft/95 text-mint-deep opacity-85 hover:opacity-100'
                          : 'bg-white/95 text-violet-deep opacity-0 group-hover:opacity-100 focus:opacity-100'
                      }`}
                    >
                      {isBusy ? (
                        'Reading…'
                      ) : pgRes?.success ? (
                        <>
                          <CheckCircle2 size={12} /> P{pg.page_number} Done
                        </>
                      ) : (
                        <>
                          <Sparkles size={12} /> Translate P{pg.page_number}
                        </>
                      )}
                    </button>
                  </div>
                );
              })}
            </div>
          ) : (
            <div
              className={`grid gap-5 w-full ${
                displayMode === 'bilingual' && currentRes?.success ? 'grid-cols-1 2xl:grid-cols-2' : 'place-items-center'
              }`}
            >
              <div className="relative max-w-[680px] w-full rounded-2xl overflow-hidden shadow-md border border-violet-soft bg-white">
                <RemoteImage
                  src={mediaUrl(showTranslatedImg ? currentRes!.translated_image_url : currentPage.image_url)}
                  alt={`Page ${currentPage.page_number}`}
                  minHeightClass="min-h-[420px] w-full"
                  className="w-full h-auto block"
                />
                {renderBubbleOverlays(currentPage, currentRes)}
              </div>

              {displayMode === 'bilingual' && currentRes?.success && (
                <div className="max-w-[680px] w-full rounded-2xl overflow-hidden shadow-md border border-canvas-alt bg-white">
                  <div className="px-3 py-1.5 bg-canvas-alt text-[11px] font-extrabold text-ink-muted">
                    Original Page
                  </div>
                  <RemoteImage
                    src={mediaUrl(currentPage.image_url)}
                    alt="Original"
                    minHeightClass="min-h-[420px] w-full"
                    className="w-full h-auto block"
                  />
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right Controls & Dialogue Inspector */}
        <div className="clay-card p-5 overflow-y-auto space-y-5">
          <div>
            <label className="block text-xs font-extrabold text-ink-secondary mb-1.5">
              Target Language
            </label>
            <select
              value={targetLang}
              onChange={(e) => setTargetLang(e.target.value)}
              className="clay-input w-full px-3.5 py-2.5 text-sm font-bold"
            >
              {languages.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.name} ({l.native})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-extrabold text-ink-secondary mb-1.5">
              Display Mode
            </label>
            <div className="flex flex-wrap gap-1.5">
              {DISPLAY_MODES.map((m) => (
                <button
                  key={m.id}
                  onClick={() => setDisplayMode(m.id)}
                  className={`px-3 py-1.5 rounded-full text-xs font-extrabold transition ${
                    displayMode === m.id
                      ? 'bg-violet text-white shadow-sm'
                      : 'bg-violet-soft text-violet-deep'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-extrabold text-ink-secondary mb-1.5">
              Translation Mode
            </label>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'auto', label: 'Automatic' },
                  { id: 'my_keys', label: 'My Keys' },
                  { id: 'local', label: 'Local' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  onClick={() => setEngineMode(m.id)}
                  className={`py-2 rounded-xl text-xs font-extrabold transition ${
                    engineMode === m.id
                      ? 'bg-violet-soft text-violet-deep border-2 border-violet'
                      : 'bg-canvas-alt text-ink-muted border-2 border-transparent'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          <label className="flex items-center justify-between cursor-pointer pt-2 border-t border-canvas-alt">
            <span className="text-xs font-extrabold text-ink">Auto-translate next page</span>
            <input
              type="checkbox"
              checked={autoNext}
              onChange={(e) => setAutoNext(e.target.checked)}
              className="w-4 h-4 accent-[#6B52D6]"
            />
          </label>

          <div className="flex gap-2">
            <button
              onClick={queueChapter}
              className="clay-btn-secondary flex-1 py-2 text-xs font-extrabold flex items-center justify-center gap-1.5"
            >
              <Layers size={14} />{' '}
              {queueProgress && queueProgress.done < queueProgress.total
                ? `Translating ${queueProgress.done}/${queueProgress.total}`
                : 'Queue Chapter'}
            </button>
            <button
              onClick={togglePause}
              className="clay-btn-secondary px-3 py-2 text-xs font-extrabold flex items-center gap-1"
            >
              {paused ? <Play size={14} /> : <Pause size={14} />}
              {paused ? 'Resume' : 'Pause'}
            </button>
          </div>

          <button
            onClick={() => setReportOpen(true)}
            className="w-full py-2 rounded-full border border-canvas-alt text-xs font-bold text-ink-muted hover:text-peach-deep hover:bg-peach-soft flex items-center justify-center gap-1.5"
          >
            <Flag size={13} /> Report Incorrect Translation
          </button>

          {/* Bubble List */}
          {(currentRes?.success || displayMode === 'translated_bubbles') && currentRes?.bubbles && (
            <div className="pt-3 border-t border-canvas-alt space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-black text-ink uppercase tracking-wide">
                  Speech Bubbles ({currentRes.bubbles.length})
                </h3>
                <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-mint-soft text-mint-deep">
                  {currentRes.cache_hit ? 'Cache Hit' : currentRes.provider}
                </span>
              </div>
              {currentRes.bubbles.map((b) => (
                <div
                  key={b.id}
                  onClick={() => setSelectedBubble(b)}
                  className="p-3 rounded-2xl bg-canvas hover:bg-violet-soft/60 cursor-pointer transition border border-canvas-alt"
                >
                  <div className="flex justify-between text-[11px] font-extrabold mb-1">
                    <span className="text-violet-deep">{b.character}</span>
                    <span className="text-sakura-deep">{b.tone}</span>
                  </div>
                  <div className="text-[11px] text-ink-muted">{b.original}</div>
                  <div className="text-xs font-extrabold text-ink mt-1">{b.translated}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Bubble Inspector Modal */}
      {selectedBubble && !reportOpen && (
        <div
          className="fixed inset-0 z-50 bg-ink/35 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setSelectedBubble(null)}
        >
          <div className="clay-card p-6 w-full max-w-md space-y-3" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-black text-ink">{selectedBubble.character}</h3>
                <span className="text-xs font-bold text-sakura-deep">{selectedBubble.tone}</span>
              </div>
              <button type="button" onClick={() => setSelectedBubble(null)}>
                <X size={18} className="text-ink-muted" />
              </button>
            </div>
            <div>
              <div className="text-[11px] font-extrabold text-ink-muted mb-1">Original</div>
              <div className="p-3 rounded-xl bg-canvas-alt text-xs font-semibold text-ink-secondary">
                {selectedBubble.original}
              </div>
            </div>
            <div>
              <div className="text-[11px] font-extrabold text-violet-deep mb-1">
                Translated ({targetLang.toUpperCase()})
              </div>
              <div className="p-3 rounded-xl bg-violet-soft text-sm font-extrabold text-ink">
                {selectedBubble.translated}
              </div>
            </div>
            <div className="flex gap-2 justify-end pt-1">
              <button
                type="button"
                onClick={() => setReportOpen(true)}
                className="clay-btn-secondary px-4 py-2 text-xs font-bold flex items-center gap-1"
              >
                <Flag size={13} /> Report
              </button>
              <button
                type="button"
                onClick={() => setSelectedBubble(null)}
                className="clay-btn-primary px-5 py-2 text-xs font-extrabold"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Report Modal */}
      {reportOpen && (
        <div className="fixed inset-0 z-50 bg-ink/35 backdrop-blur-sm flex items-center justify-center p-4">
          <form onSubmit={submitReport} className="clay-card p-6 w-full max-w-md space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-black text-ink">Report Translation</h3>
              <button type="button" onClick={() => setReportOpen(false)}>
                <X size={18} className="text-ink-muted" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-bold text-ink-secondary mb-1">
                Suggested phrasing (optional)
              </label>
              <input
                value={reportSuggestion}
                onChange={(e) => setReportSuggestion(e.target.value)}
                className="clay-input w-full px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-ink-secondary mb-1">What seems wrong?</label>
              <textarea
                value={reportReason}
                onChange={(e) => setReportReason(e.target.value)}
                required
                rows={3}
                className="clay-input w-full px-3 py-2 text-sm"
              />
            </div>
            <div className="flex gap-2 justify-end">
              <button type="button" onClick={() => setReportOpen(false)} className="clay-btn-secondary px-4 py-2 text-xs font-bold">
                Cancel
              </button>
              <button type="submit" className="clay-btn-primary px-5 py-2 text-xs font-extrabold">
                Submit
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
