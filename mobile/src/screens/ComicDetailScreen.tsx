import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation, useRoute } from '@react-navigation/native';

import { api, resolveMediaUrl } from '../api/client';
import type { Comic } from '../api/types';
import { PillChip, PrimaryButton, StatusBadge } from '../components/ui';
import { useToast } from '../context/ToastContext';
import { colors, radius, shadows, spacing } from '../theme/tokens';

export const ComicDetailScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const { showToast } = useToast();
  const comicId: string = route.params?.comicId;

  const [comic, setComic] = useState<Comic | null>(null);
  const [loading, setLoading] = useState(true);
  const [queuing, setQueuing] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await api.getComicDetail(comicId);
      setComic(res.comic);
    } catch (err: any) {
      showToast(err?.message || 'Could not load comic.', 'error');
    } finally {
      setLoading(false);
    }
  }, [comicId, showToast]);

  useEffect(() => {
    load();
  }, [load]);

  const toggleBookmark = async () => {
    if (!comic) return;
    try {
      const res = await api.toggleBookmark(comic.id);
      setComic({ ...comic, bookmarked: res.bookmarked });
      showToast(res.bookmarked ? 'Added to bookmarks!' : 'Removed from bookmarks.', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Could not update bookmark.', 'error');
    }
  };

  const queueChapterTranslation = async (chapterId: string) => {
    setQueuing(chapterId);
    try {
      const res = await api.translateChapter({
        chapter_id: chapterId,
        target_language: 'en',
        source_language: 'auto',
        mode: 'auto',
      });
      showToast(`Queued ${res.queued} page(s) for background translation!`, 'success');
    } catch (err: any) {
      showToast(err?.message || 'Failed to queue chapter translation.', 'error');
    } finally {
      setQueuing(null);
    }
  };

  if (loading || !comic) {
    return (
      <View style={styles.loader}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  const firstChapter = comic.chapters && comic.chapters[comic.chapters.length - 1];

  return (
    <ScrollView style={styles.container} contentContainerStyle={{ paddingBottom: 40 }}>
      {/* Full-bleed hero artwork header matching image copy 18.png right screen */}
      <View style={styles.hero}>
        <Image
          source={{ uri: resolveMediaUrl(comic.banner_url || comic.cover_url) }}
          style={styles.heroImg}
          resizeMode="cover"
        />
        <View style={styles.heroTopActions}>
          <TouchableOpacity
            onPress={() => navigation.goBack()}
            style={styles.circleBtn}
            activeOpacity={0.85}
          >
            <Ionicons name="arrow-back" size={20} color={colors.ink} />
          </TouchableOpacity>
          <StatusBadge status={comic.status} />
        </View>
      </View>

      {/* Curved White Content Sheet */}
      <View style={styles.sheet}>
        <View style={styles.titleRow}>
          <Text style={styles.title}>{comic.title}</Text>
          <TouchableOpacity onPress={toggleBookmark} style={styles.bookmarkBtn}>
            <Ionicons
              name={comic.bookmarked ? 'bookmark' : 'bookmark-outline'}
              size={24}
              color={comic.bookmarked ? colors.sakura : colors.inkMuted}
            />
          </TouchableOpacity>
        </View>
        <Text style={styles.authors}>{comic.authors}</Text>
        <Text style={styles.typeLabel}>
          {comic.comic_type} · Source: {comic.original_language.toUpperCase()}
        </Text>

        <View style={styles.actionRow}>
          {firstChapter ? (
            <PrimaryButton
              label="Read Ch 1"
              icon="book"
              onPress={() =>
                navigation.navigate('Reader', {
                  chapterId: firstChapter.id,
                  comicId: comic.id,
                  comicTitle: comic.title,
                })
              }
              style={{ flex: 1 }}
            />
          ) : null}
          <PrimaryButton
            label="Glossary"
            icon="sparkles"
            variant="soft"
            onPress={() =>
              navigation.navigate('Glossary', {
                comicId: comic.id,
                comicTitle: comic.title,
              })
            }
          />
        </View>

        <Text style={styles.sectionLabel}>Synopsis</Text>
        <Text style={styles.synopsis}>{comic.synopsis}</Text>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginVertical: spacing.md }}>
          {comic.genres.map((g) => (
            <PillChip key={g} label={g} tone="lavender" />
          ))}
        </ScrollView>

        <View style={styles.chapterHeader}>
          <Text style={styles.sectionLabel}>Chapters ({comic.chapters?.length || 0})</Text>
          <Text style={styles.cacheTag}>Shared Cache Enabled</Text>
        </View>

        {(comic.chapters || []).map((ch) => (
          <View key={ch.id} style={styles.chapterRow}>
            <TouchableOpacity
              style={{ flex: 1 }}
              onPress={() =>
                navigation.navigate('Reader', {
                  chapterId: ch.id,
                  comicId: comic.id,
                  comicTitle: comic.title,
                })
              }
            >
              <Text style={styles.chapterTitle}>{ch.title}</Text>
              <Text style={styles.chapterMeta}>{ch.page_count} page(s)</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => queueChapterTranslation(ch.id)}
              disabled={queuing === ch.id}
              style={styles.translateChBtn}
            >
              {queuing === ch.id ? (
                <ActivityIndicator size="small" color={colors.primaryDeep} />
              ) : (
                <>
                  <Ionicons name="language" size={14} color={colors.primaryDeep} />
                  <Text style={styles.translateChText}>Translate</Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        ))}
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.white },
  loader: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg },
  hero: { height: 280, backgroundColor: colors.primarySoft },
  heroImg: { width: '100%', height: '100%' },
  heroTopActions: {
    position: 'absolute',
    top: 46,
    left: 16,
    right: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  circleBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.92)',
    alignItems: 'center',
    justifyContent: 'center',
    ...shadows.soft,
  },
  sheet: {
    backgroundColor: colors.white,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    marginTop: -28,
    padding: spacing.xl,
  },
  titleRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between' },
  title: { flex: 1, fontSize: 24, fontWeight: '900', color: colors.ink, paddingRight: 10 },
  bookmarkBtn: { padding: 4 },
  authors: { fontSize: 13.5, color: colors.inkMuted, marginTop: 4, fontWeight: '600' },
  typeLabel: { fontSize: 13.5, color: colors.primary, fontWeight: '800', marginTop: 4 },
  actionRow: { flexDirection: 'row', gap: 10, marginTop: spacing.lg, marginBottom: spacing.xl },
  sectionLabel: { fontSize: 16, fontWeight: '800', color: colors.ink, marginBottom: 6 },
  synopsis: { fontSize: 13.5, color: colors.inkSecondary, lineHeight: 20 },
  chapterHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: spacing.md,
    marginBottom: spacing.sm,
  },
  cacheTag: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.mintDeep,
    backgroundColor: colors.mintSoft,
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: radius.pill,
  },
  chapterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
  },
  chapterTitle: { fontSize: 14, fontWeight: '700', color: colors.primaryDeep },
  chapterMeta: { fontSize: 11.5, color: colors.inkMuted, marginTop: 2 },
  translateChBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.primarySoft,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radius.pill,
  },
  translateChText: { fontSize: 12, fontWeight: '800', color: colors.primaryDeep },
});
