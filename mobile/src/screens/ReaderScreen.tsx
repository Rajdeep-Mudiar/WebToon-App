import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Dimensions,
  Image,
  Modal,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation, useRoute } from '@react-navigation/native';

import { api, getConnectionMode, toImageSource } from '../api/client';
import type {
  ChapterDetail,
  ComicPage,
  DisplayMode,
  LanguageOption,
  PageTranslationResult,
  TranslatedBubble,
  TranslationMode,
} from '../api/types';
import { PillChip, PrimaryButton } from '../components/ui';
import { useToast } from '../context/ToastContext';
import { colors, radius, shadows, spacing } from '../theme/tokens';

const { width: SCREEN_WIDTH } = Dimensions.get('window');

const DISPLAY_MODES: Array<{ id: DisplayMode; label: string }> = [
  { id: 'original', label: 'Original' },
  { id: 'translated', label: 'Translated' },
  { id: 'bilingual', label: 'Original + Trans' },
  { id: 'translated_bubbles', label: 'Bubbles List' },
  { id: 'bubble_overlay', label: 'Bubble Overlay' },
];

const ENGINE_MODES: Array<{ id: TranslationMode; label: string; sub: string }> = [
  { id: 'auto', label: 'Automatic', sub: 'Cache → Keys → Local' },
  { id: 'my_keys', label: 'My API Keys', sub: 'Your keys only' },
  { id: 'local', label: 'Free Local', sub: 'Offline models' },
];

export const ReaderScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const { showToast } = useToast();
  const chapterId: string = route.params?.chapterId;
  const comicId: string = route.params?.comicId;

  const [chapter, setChapter] = useState<ChapterDetail | null>(null);
  const [pageIdx, setPageIdx] = useState(0);
  const [loading, setLoading] = useState(true);

  // Translation controls state (defaults from spec: Auto Detect, EN, Bubble Overlay, Automatic)
  const [targetLang, setTargetLang] = useState('en');
  const [displayMode, setDisplayMode] = useState<DisplayMode>('bubble_overlay');
  const [engineMode, setEngineMode] = useState<TranslationMode>('auto');
  const [autoNext, setAutoNext] = useState(true);
  const [languages, setLanguages] = useState<LanguageOption[]>([]);
  const [translations, setTranslations] = useState<Record<string, PageTranslationResult>>({});
  const [translatingPageId, setTranslatingPageId] = useState<string | null>(null);
  const [showTechDetail, setShowTechDetail] = useState(false);
  const [webtoonScroll, setWebtoonScroll] = useState(chapterId.startsWith('mdx-ch:'));

  // Sheets & Modals
  const [sheetOpen, setSheetOpen] = useState(false);
  const [selectedBubble, setSelectedBubble] = useState<TranslatedBubble | null>(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState('');
  const [reportSuggestion, setReportSuggestion] = useState('');
  const [chapterQueuePaused, setChapterQueuePaused] = useState(false);
  const pausedRef = useRef(false);
  const queueRunningRef = useRef(false);
  const mountedRef = useRef(true);
  const [queueProgress, setQueueProgress] = useState<{ done: number; total: number } | null>(null);
  const [pageRatios, setPageRatios] = useState<Record<string, number>>({});

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      pausedRef.current = true;
    };
  }, []);

  const loadChapter = useCallback(async () => {
    setLoading(true);
    try {
      const [chRes, langRes, prefRes] = await Promise.all([
        api.getChapter(chapterId),
        api.listLanguages(),
        api.getPreferences().catch(() => null),
      ]);
      setChapter(chRes.chapter);
      setLanguages(langRes.languages.filter((l) => l.code !== 'auto'));
      if (prefRes?.preferences) {
        setTargetLang(prefRes.preferences.target_language || 'en');
        setDisplayMode(prefRes.preferences.display_mode || 'bubble_overlay');
        setEngineMode(prefRes.preferences.translation_mode || 'auto');
        setAutoNext(prefRes.preferences.auto_translate_next ?? true);
      }
      setPageIdx(0);
    } catch (err: any) {
      showToast(err?.message || 'Could not load chapter.', 'error');
    } finally {
      setLoading(false);
    }
  }, [chapterId, showToast]);

  useEffect(() => {
    loadChapter();
  }, [loadChapter]);

  const currentPage = chapter?.pages[pageIdx];
  const currentResult = currentPage ? translations[currentPage.id] : undefined;

  const runTranslatePageObj = useCallback(
    async (pg: ComicPage, forceRefresh = false, silent = false) => {
      if (!chapter) return null;
      if (!silent) {
        setTranslatingPageId(pg.id);
        setShowTechDetail(false);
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
        setTranslations((prev) => ({ ...prev, [pg.id]: res }));
        if (!silent) {
          if (res.success) {
            const count = res.bubbles.length;
            showToast(
              res.cache_hit
                ? `Loaded page ${pg.page_number} from cache!`
                : count > 0
                ? `Translated ${count} bubble${count === 1 ? '' : 's'} via ${res.provider || 'AI'}!`
                : `No dialogue bubbles detected on page ${pg.page_number}.`,
              'success'
            );
          } else {
            showToast(res.error_message || 'Translation unavailable.', 'error');
          }
        }
        return res;
      } catch (err: any) {
        if (!silent && mountedRef.current) {
          showToast(err?.message || 'Translation failed.', 'error');
        }
        return null;
      } finally {
        if (!silent && mountedRef.current) {
          setTranslatingPageId((cur) => (cur === pg.id ? null : cur));
        }
      }
    },
    [chapter, comicId, targetLang, engineMode, showToast]
  );

  const runTranslatePage = useCallback(
    async (pageId: string, forceRefresh = false) => {
      const pg = chapter?.pages.find((p) => p.id === pageId);
      if (!pg) return;
      const res = await runTranslatePageObj(pg, forceRefresh, false);
      if (res?.success && autoNext && chapter) {
        const idx = chapter.pages.findIndex((p) => p.id === pageId);
        const nextPage = idx >= 0 ? chapter.pages[idx + 1] : undefined;
        if (nextPage && !translations[nextPage.id]) {
          runTranslatePageObj(nextPage, false, true).catch(() => {});
        }
      }
    },
    [chapter, runTranslatePageObj, autoNext, translations]
  );

  const runStandaloneQueue = useCallback(
    async (startIdx: number) => {
      if (!chapter || queueRunningRef.current) return;
      queueRunningRef.current = true;
      pausedRef.current = false;
      setChapterQueuePaused(false);
      const targets = chapter.pages.slice(startIdx);
      let done = 0;
      setQueueProgress({ done: 0, total: targets.length });
      for (const pg of targets) {
        if (!mountedRef.current || pausedRef.current) break;
        if (translations[pg.id]?.success) {
          done += 1;
          setQueueProgress({ done, total: targets.length });
          continue;
        }
        const r = await runTranslatePageObj(pg, false, true);
        done += 1;
        if (mountedRef.current) setQueueProgress({ done, total: targets.length });
        if (r && !r.success) {
          if (mountedRef.current) showToast(r.error_message || 'Stopped chapter queue.', 'error');
          break;
        }
      }
      queueRunningRef.current = false;
      if (mountedRef.current && !pausedRef.current) {
        showToast('Chapter translation finished!', 'success');
      }
    },
    [chapter, translations, runTranslatePageObj, showToast]
  );

  const handleQueueChapter = async () => {
    if (!chapter) return;
    if (getConnectionMode() === 'builtin') {
      showToast(`Translating ${chapter.pages.length - pageIdx} pages in background...`, 'info');
      setSheetOpen(false);
      runStandaloneQueue(pageIdx);
      return;
    }
    try {
      const res = await api.translateChapter({
        chapter_id: chapter.id,
        current_page_number: currentPage?.page_number || 1,
        target_language: targetLang,
        mode: engineMode,
      });
      setChapterQueuePaused(false);
      pausedRef.current = false;
      showToast(`Queued ${res.queued} pages in background!`, 'success');
    } catch (err: any) {
      showToast(err?.message || 'Could not queue chapter.', 'error');
    }
  };

  const handleTogglePauseChapter = async () => {
    if (!chapter) return;
    if (getConnectionMode() === 'builtin') {
      if (chapterQueuePaused) {
        pausedRef.current = false;
        setChapterQueuePaused(false);
        showToast('Chapter translation resumed.', 'info');
        const nextIdx = chapter.pages.findIndex((p, i) => i >= pageIdx && !translations[p.id]?.success);
        runStandaloneQueue(nextIdx >= 0 ? nextIdx : pageIdx);
      } else {
        pausedRef.current = true;
        setChapterQueuePaused(true);
        showToast('Chapter translation paused.', 'info');
      }
      return;
    }
    try {
      if (chapterQueuePaused) {
        await api.resumeChapter(chapter.id);
        setChapterQueuePaused(false);
        showToast('Chapter translation resumed.', 'info');
      } else {
        await api.pauseChapter(chapter.id);
        setChapterQueuePaused(true);
        showToast('Chapter translation paused.', 'info');
      }
    } catch (err: any) {
      showToast(err?.message || 'Action failed.', 'error');
    }
  };

  const renderOverlays = (pg: ComicPage, res?: PageTranslationResult) => {
    const showOverlay =
      res?.success &&
      res.bubbles.length > 0 &&
      (displayMode === 'bubble_overlay' ||
        (displayMode === 'translated' && !res.translated_image_url));
    if (!showOverlay || !res) return null;
    const denomX = res.coord_space === 'norm1000' ? 1000 : Math.max(1, pg.width);
    const denomY = res.coord_space === 'norm1000' ? 1000 : Math.max(1, pg.height);
    return res.bubbles.map((b) => {
      const leftPct = (b.bbox.x / denomX) * 100;
      const topPct = (b.bbox.y / denomY) * 100;
      const widthPct = Math.max(10, (b.bbox.w / denomX) * 100);
      const heightPct = Math.max(4.5, (b.bbox.h / denomY) * 100);
      return (
        <TouchableOpacity
          key={b.id}
          activeOpacity={0.92}
          onPress={() => setSelectedBubble(b)}
          style={[
            styles.bubbleOverlay,
            {
              left: `${leftPct}%`,
              top: `${topPct}%`,
              width: `${widthPct}%`,
              height: `${heightPct}%`,
            },
          ]}
        >
          <Text style={styles.bubbleOverlayText} numberOfLines={5} adjustsFontSizeToFit>
            {b.translated}
          </Text>
        </TouchableOpacity>
      );
    });
  };

  const submitReport = async () => {
    if (!currentPage || !reportReason.trim()) return;
    try {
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
      showToast('Report saved! Thank you for improving quality.', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Failed to submit report.', 'error');
    }
  };

  if (loading || !chapter || !currentPage) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  const pageRenderW = SCREEN_WIDTH;
  const activeRatio = pageRatios[currentPage.id] || currentPage.height / Math.max(1, currentPage.width);
  const pageRenderH = activeRatio * pageRenderW;
  const showRenderedTranslatedImg =
    (displayMode === 'translated' || displayMode === 'bilingual') &&
    currentResult?.success &&
    currentResult.translated_image_url;

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      {/* Top Floating Pastel HUD matching image copy 17.png vibe */}
      <View style={styles.topHud}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.hudCircle}>
          <Ionicons name="chevron-back" size={20} color={colors.ink} />
        </TouchableOpacity>
        <View style={{ flex: 1, marginHorizontal: 10 }}>
          <Text style={styles.hudTitle} numberOfLines={1}>
            {chapter.comic_title}
          </Text>
          <Text style={styles.hudSub} numberOfLines={1}>
            {chapter.title} · Page {pageIdx + 1}/{chapter.pages.length}
          </Text>
        </View>
        <TouchableOpacity
          onPress={() => setWebtoonScroll((v) => !v)}
          style={styles.hudPill}
        >
          <Text style={styles.hudPillText}>
            {webtoonScroll ? 'SCROLL' : displayMode === 'original' ? 'ORIG' : targetLang.toUpperCase()}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={() => setSheetOpen(true)} style={[styles.hudCircle, { marginLeft: 8 }]}>
          <Ionicons name="options" size={19} color={colors.primaryDeep} />
        </TouchableOpacity>
      </View>

      {/* Non-blocking translation status ribbon */}
      {translatingPageId === currentPage.id ? (
        <View style={styles.statusRibbon}>
          <ActivityIndicator size="small" color={colors.primaryDeep} />
          <Text style={styles.statusRibbonText}>Translating page in background...</Text>
        </View>
      ) : null}

      <ScrollView contentContainerStyle={{ paddingBottom: 110 }}>
        {/* Error state with friendly message & expandable technical details */}
        {currentResult && !currentResult.success ? (
          <View style={styles.errCard}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Ionicons name="alert-circle" size={18} color={colors.danger} />
              <Text style={styles.errTitle}>{currentResult.error_message}</Text>
            </View>
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
              <PrimaryButton
                label="Retry"
                compact
                icon="refresh"
                onPress={() => runTranslatePage(currentPage.id, true)}
              />
              <PrimaryButton
                label="AI Settings"
                compact
                variant="soft"
                icon="key"
                onPress={() => navigation.navigate('MainTabs', { screen: 'Profile', params: { section: 'ai-keys' } })}
              />
              {currentResult.technical_error ? (
                <TouchableOpacity
                  onPress={() => setShowTechDetail((v) => !v)}
                  style={{ justifyContent: 'center', paddingHorizontal: 6 }}
                >
                  <Text style={{ fontSize: 12, color: colors.inkMuted, fontWeight: '700' }}>
                    {showTechDetail ? 'Hide technical' : 'Technical details'}
                  </Text>
                </TouchableOpacity>
              ) : null}
            </View>
            {showTechDetail && currentResult.technical_error ? (
              <Text style={styles.techText}>{currentResult.technical_error}</Text>
            ) : null}
          </View>
        ) : null}

        {/* Comic Image Surface */}
        {webtoonScroll ? (
          <View style={{ width: pageRenderW, backgroundColor: colors.white }}>
            {chapter.pages.map((pg, idx) => {
              const pgRatio = pageRatios[pg.id] || pg.height / Math.max(1, pg.width);
              const pgH = pgRatio * pageRenderW;
              const pgRes = translations[pg.id];
              const isBusy = translatingPageId === pg.id;
              return (
                <View key={pg.id} style={{ width: pageRenderW, height: pgH, position: 'relative' }}>
                  <Image
                    source={toImageSource(pg.image_url)}
                    onLoad={(e) => {
                      const src = e.nativeEvent?.source;
                      if (src?.width && src?.height) {
                        const r = src.height / src.width;
                        setPageRatios((prev) =>
                          Math.abs((prev[pg.id] || 0) - r) < 0.01 ? prev : { ...prev, [pg.id]: r }
                        );
                      }
                    }}
                    style={{ width: pageRenderW, height: pgH, backgroundColor: colors.surfaceMuted }}
                    resizeMode="cover"
                  />
                  {renderOverlays(pg, pgRes)}
                  <TouchableOpacity
                    onPress={() => {
                      setPageIdx(idx);
                      runTranslatePageObj(pg, Boolean(pgRes?.success), false);
                    }}
                    disabled={isBusy}
                    style={[
                      styles.scrollPageBadge,
                      pgRes?.success && { backgroundColor: 'rgba(230, 246, 236, 0.94)' },
                    ]}
                  >
                    <Ionicons
                      name={pgRes?.success ? 'checkmark-circle' : 'sparkles'}
                      size={12}
                      color={pgRes?.success ? '#1F6B43' : colors.primaryDeep}
                    />
                    <Text
                      style={[
                        styles.scrollPageBadgeText,
                        pgRes?.success && { color: '#1F6B43' },
                      ]}
                    >
                      {isBusy ? 'Reading…' : pgRes?.success ? `P${pg.page_number} Done` : `P${pg.page_number}`}
                    </Text>
                  </TouchableOpacity>
                </View>
              );
            })}
          </View>
        ) : (
        <View style={{ width: pageRenderW, height: pageRenderH, backgroundColor: colors.white }}>
          <Image
            source={toImageSource(
              showRenderedTranslatedImg ? currentResult!.translated_image_url : currentPage.image_url
            )}
            onLoad={(e) => {
              const src = e.nativeEvent?.source;
              if (src?.width && src?.height) {
                const r = src.height / src.width;
                setPageRatios((prev) =>
                  Math.abs((prev[currentPage.id] || 0) - r) < 0.01
                    ? prev
                    : { ...prev, [currentPage.id]: r }
                );
              }
            }}
            style={{ width: pageRenderW, height: pageRenderH }}
            resizeMode="cover"
          />
          {renderOverlays(currentPage, currentResult)}
        </View>
        )}

        {/* Bilingual original image preview below translated */}
        {displayMode === 'bilingual' && currentResult?.success ? (
          <View style={styles.bilingualBox}>
            <Text style={styles.bilingualLabel}>Original Page</Text>
            <Image
              source={toImageSource(currentPage.image_url)}
              style={{ width: SCREEN_WIDTH - 32, height: (pageRenderH * (SCREEN_WIDTH - 32)) / pageRenderW, borderRadius: 12 }}
              resizeMode="contain"
            />
          </View>
        ) : null}

        {/* Translated Bubbles List mode */}
        {(displayMode === 'translated_bubbles' || displayMode === 'bilingual') &&
        currentResult?.success ? (
          <View style={styles.bubbleListCard}>
            <Text style={styles.bubbleListTitle}>
              Dialogue ({currentResult.bubbles.length}) ·{' '}
              {currentResult.cache_hit ? 'Cache Hit' : currentResult.provider}
            </Text>
            {currentResult.bubbles.map((b) => (
              <TouchableOpacity
                key={`list-${b.id}`}
                onPress={() => {
                  setSelectedBubble(b);
                  setReportOpen(true);
                }}
                style={styles.bubbleListItem}
              >
                <View style={styles.bubbleListHead}>
                  <Text style={styles.bubbleChar}>{b.character}</Text>
                  <Text style={styles.bubbleTone}>{b.tone}</Text>
                </View>
                <Text style={styles.bubbleOrig}>{b.original}</Text>
                <Text style={styles.bubbleTrans}>{b.translated}</Text>
              </TouchableOpacity>
            ))}
          </View>
        ) : null}
      </ScrollView>

      {/* Bottom Floating Reader Bar */}
      <View style={styles.bottomHud}>
        <TouchableOpacity
          disabled={pageIdx === 0}
          onPress={() => setPageIdx((i) => Math.max(0, i - 1))}
          style={[styles.navArrow, pageIdx === 0 && { opacity: 0.35 }]}
        >
          <Ionicons name="chevron-back" size={20} color={colors.primaryDeep} />
        </TouchableOpacity>

        <PrimaryButton
          label={currentResult?.success ? 'Re-translate' : 'Translate Page'}
          icon="sparkles"
          compact
          loading={translatingPageId === currentPage.id}
          onPress={() => runTranslatePage(currentPage.id, Boolean(currentResult?.success))}
          style={{ flex: 1, marginHorizontal: 10 }}
        />

        <TouchableOpacity
          disabled={pageIdx >= chapter.pages.length - 1}
          onPress={() => setPageIdx((i) => Math.min(chapter.pages.length - 1, i + 1))}
          style={[styles.navArrow, pageIdx >= chapter.pages.length - 1 && { opacity: 0.35 }]}
        >
          <Ionicons name="chevron-forward" size={20} color={colors.primaryDeep} />
        </TouchableOpacity>
      </View>

      {/* Translation Settings Sheet */}
      <Modal visible={sheetOpen} animationType="slide" transparent onRequestClose={() => setSheetOpen(false)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.sheet}>
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>Reader Translation Settings</Text>
              <TouchableOpacity onPress={() => setSheetOpen(false)}>
                <Ionicons name="close-circle" size={26} color={colors.inkMuted} />
              </TouchableOpacity>
            </View>
            <ScrollView style={{ maxHeight: 460 }}>
              <Text style={styles.sheetLabel}>Target Language</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 14 }}>
                {languages.map((lang) => (
                  <PillChip
                    key={lang.code}
                    label={`${lang.name}`}
                    active={targetLang === lang.code}
                    onPress={() => setTargetLang(lang.code)}
                  />
                ))}
              </ScrollView>

              <Text style={styles.sheetLabel}>Display Mode</Text>
              <View style={styles.wrapRow}>
                {DISPLAY_MODES.map((m) => (
                  <View key={m.id} style={{ marginBottom: 8 }}>
                    <PillChip
                      label={m.label}
                      active={displayMode === m.id}
                      onPress={() => setDisplayMode(m.id)}
                    />
                  </View>
                ))}
              </View>

              <Text style={styles.sheetLabel}>Translation Engine Mode</Text>
              <View style={{ flexDirection: 'row', gap: 8, marginBottom: 14 }}>
                {ENGINE_MODES.map((m) => (
                  <TouchableOpacity
                    key={m.id}
                    onPress={() => setEngineMode(m.id)}
                    style={[
                      styles.modeTile,
                      engineMode === m.id && styles.modeTileActive,
                    ]}
                  >
                    <Text style={[styles.modeTileTitle, engineMode === m.id && { color: colors.primaryDeep }]}>
                      {m.label}
                    </Text>
                    <Text style={styles.modeTileSub}>{m.sub}</Text>
                  </TouchableOpacity>
                ))}
              </View>

              <View style={styles.switchRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.switchTitle}>Auto-translate next pages</Text>
                  <Text style={styles.switchSub}>Prefetch the next page seamlessly while reading</Text>
                </View>
                <Switch
                  value={autoNext}
                  onValueChange={setAutoNext}
                  trackColor={{ true: colors.primaryMuted, false: colors.border }}
                  thumbColor={autoNext ? colors.primary : colors.white}
                />
              </View>

              <View style={{ flexDirection: 'row', gap: 8, marginTop: 14 }}>
                <PrimaryButton
                  label={
                    queueProgress && queueProgress.done < queueProgress.total
                      ? `Translating ${queueProgress.done}/${queueProgress.total}`
                      : 'Translate Chapter'
                  }
                  icon="layers"
                  compact
                  onPress={handleQueueChapter}
                  style={{ flex: 1 }}
                />
                <PrimaryButton
                  label={chapterQueuePaused ? 'Resume' : 'Pause'}
                  icon={chapterQueuePaused ? 'play' : 'pause'}
                  variant="soft"
                  compact
                  onPress={handleTogglePauseChapter}
                />
              </View>
              <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
                <PrimaryButton
                  label="Report Issue"
                  icon="flag"
                  variant="outline"
                  compact
                  onPress={() => {
                    setSheetOpen(false);
                    setReportOpen(true);
                  }}
                  style={{ flex: 1 }}
                />
                <PrimaryButton
                  label="AI Keys"
                  icon="key"
                  variant="outline"
                  compact
                    onPress={() => {
                      setSheetOpen(false);
                      navigation.navigate('MainTabs', { screen: 'Profile', params: { section: 'ai-keys' } });
                    }}
                  style={{ flex: 1 }}
                />
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Bubble Inspector Modal */}
      <Modal
        visible={Boolean(selectedBubble) && !reportOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setSelectedBubble(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={[styles.sheet, { borderRadius: radius.xl, margin: 20 }]}>
            <Text style={styles.sheetTitle}>
              {selectedBubble?.character} · {selectedBubble?.tone}
            </Text>
            <Text style={styles.sheetLabel}>Original</Text>
            <Text style={styles.inspectOrig}>{selectedBubble?.original}</Text>
            <Text style={styles.sheetLabel}>Translated ({targetLang.toUpperCase()})</Text>
            <Text style={styles.inspectTrans}>{selectedBubble?.translated}</Text>
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 16 }}>
              <PrimaryButton
                label="Report Translation"
                icon="flag"
                variant="soft"
                compact
                onPress={() => setReportOpen(true)}
                style={{ flex: 1 }}
              />
              <PrimaryButton
                label="Close"
                compact
                onPress={() => setSelectedBubble(null)}
              />
            </View>
          </View>
        </View>
      </Modal>

      {/* Report Incorrect Translation Modal */}
      <Modal visible={reportOpen} transparent animationType="slide" onRequestClose={() => setReportOpen(false)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.sheet}>
            <Text style={styles.sheetTitle}>Report Incorrect Translation</Text>
            <Text style={styles.sheetLabel}>Suggested better dialogue (optional)</Text>
            <TextInput
              value={reportSuggestion}
              onChangeText={setReportSuggestion}
              placeholder="Natural phrasing..."
              placeholderTextColor={colors.inkSubtle}
              style={styles.input}
            />
            <Text style={styles.sheetLabel}>What seems wrong?</Text>
            <TextInput
              value={reportReason}
              onChangeText={setReportReason}
              placeholder="e.g. Wrong honorific, stiff tone, mistranslated joke..."
              placeholderTextColor={colors.inkSubtle}
              multiline
              style={[styles.input, { minHeight: 74 }]}
            />
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 14 }}>
              <PrimaryButton label="Cancel" variant="soft" onPress={() => setReportOpen(false)} style={{ flex: 1 }} />
              <PrimaryButton label="Submit Report" onPress={submitReport} style={{ flex: 1 }} />
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg },
  topHud: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    backgroundColor: colors.white,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
    ...shadows.soft,
  },
  hudCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hudTitle: { fontSize: 14.5, fontWeight: '800', color: colors.ink },
  hudSub: { fontSize: 11.5, color: colors.inkMuted, fontWeight: '600' },
  hudPill: {
    backgroundColor: colors.primarySoft,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: radius.pill,
  },
  hudPillText: { fontSize: 11, fontWeight: '800', color: colors.primaryDeep },
  statusRibbon: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 6,
    backgroundColor: colors.primarySoft,
  },
  statusRibbonText: { fontSize: 12, fontWeight: '700', color: colors.primaryDeep },
  errCard: {
    margin: spacing.md,
    padding: spacing.md,
    backgroundColor: colors.dangerSoft,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: '#F6C2CD',
  },
  errTitle: { flex: 1, fontSize: 13, fontWeight: '700', color: colors.danger },
  techText: {
    marginTop: 8,
    fontSize: 11,
    color: colors.inkSecondary,
    backgroundColor: colors.white,
    padding: 8,
    borderRadius: 8,
  },
  scrollPageBadge: {
    position: 'absolute',
    top: 10,
    right: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(255, 255, 255, 0.94)',
    ...shadows.soft,
  },
  scrollPageBadgeText: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.primaryDeep,
  },
  bubbleOverlay: {
    position: 'absolute',
    backgroundColor: 'rgba(255, 255, 255, 0.96)',
    borderRadius: 14,
    paddingHorizontal: 6,
    paddingVertical: 4,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: colors.primaryMuted,
    ...shadows.soft,
  },
  bubbleOverlayText: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.ink,
    textAlign: 'center',
    lineHeight: 15,
  },
  bilingualBox: { padding: spacing.lg, alignItems: 'center' },
  bilingualLabel: { fontSize: 13, fontWeight: '800', color: colors.inkMuted, marginBottom: 8 },
  bubbleListCard: {
    margin: spacing.lg,
    backgroundColor: colors.white,
    borderRadius: radius.lg,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.border,
    ...shadows.card,
  },
  bubbleListTitle: { fontSize: 15, fontWeight: '800', color: colors.ink, marginBottom: 10 },
  bubbleListItem: {
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
  },
  bubbleListHead: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 2 },
  bubbleChar: { fontSize: 12, fontWeight: '800', color: colors.primaryDeep },
  bubbleTone: { fontSize: 11, color: colors.sakuraDeep, fontWeight: '700' },
  bubbleOrig: { fontSize: 12, color: colors.inkMuted },
  bubbleTrans: { fontSize: 14, fontWeight: '700', color: colors.ink, marginTop: 2 },
  bottomHud: {
    position: 'absolute',
    bottom: 14,
    left: 16,
    right: 16,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.96)',
    borderRadius: radius.pill,
    padding: 8,
    borderWidth: 1,
    borderColor: colors.border,
    ...shadows.floating,
  },
  navArrow: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(35, 30, 58, 0.35)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: colors.white,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    padding: spacing.xl,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.md,
  },
  sheetTitle: { fontSize: 18, fontWeight: '900', color: colors.ink },
  sheetLabel: { fontSize: 12.5, fontWeight: '800', color: colors.inkSecondary, marginBottom: 8, marginTop: 6 },
  wrapRow: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: 8 },
  modeTile: {
    flex: 1,
    padding: 10,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceMuted,
    borderWidth: 1.5,
    borderColor: 'transparent',
  },
  modeTileActive: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.primary,
  },
  modeTileTitle: { fontSize: 12.5, fontWeight: '800', color: colors.ink },
  modeTileSub: { fontSize: 10, color: colors.inkMuted, marginTop: 2 },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
  },
  switchTitle: { fontSize: 13.5, fontWeight: '800', color: colors.ink },
  switchSub: { fontSize: 11.5, color: colors.inkMuted },
  inspectOrig: { fontSize: 14, color: colors.inkMuted, backgroundColor: colors.surfaceMuted, padding: 10, borderRadius: 10 },
  inspectTrans: { fontSize: 16, fontWeight: '800', color: colors.ink, backgroundColor: colors.primarySoft, padding: 12, borderRadius: 10 },
  input: {
    backgroundColor: colors.surfaceMuted,
    borderRadius: radius.md,
    padding: 12,
    fontSize: 14,
    color: colors.ink,
    borderWidth: 1,
    borderColor: colors.border,
  },
});
