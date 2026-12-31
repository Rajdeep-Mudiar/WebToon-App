import React, { useCallback, useEffect, useState } from 'react';
import {
  FlatList,
  Image,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation, useRoute } from '@react-navigation/native';

import { api, toImageSource } from '../api/client';
import type { Comic } from '../api/types';
import { EmptyState, PillChip, SkeletonCard } from '../components/ui';
import { LocalImages } from '../theme/assets';
import { colors, radius, shadows, spacing } from '../theme/tokens';

const TYPES = ['All', 'Manga', 'Manhwa', 'Manhua'];

export const ExploreScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const [query, setQuery] = useState('');
  const [comicType, setComicType] = useState('All');
  const [source, setSource] = useState<'all' | 'online' | 'local'>('all');
  const [genre, setGenre] = useState<string | undefined>(route.params?.initialGenre);
  const [comics, setComics] = useState<Comic[]>([]);
  const [onlineError, setOnlineError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (route.params?.initialGenre) {
      setGenre(route.params.initialGenre);
    }
  }, [route.params?.initialGenre]);

  const fetchList = useCallback(async () => {
    setLoading(true);
    setOnlineError(null);
    try {
      const res = (await api.listComics({
        q: query.trim() || undefined,
        comic_type: comicType === 'All' ? undefined : comicType,
        genre,
        source,
      })) as { comics: Comic[]; online_error?: string };
      setComics(res.comics);
      setOnlineError(res.online_error || null);
    } catch (err: any) {
      setOnlineError(err?.message || 'Could not load comics.');
    } finally {
      setLoading(false);
    }
  }, [query, comicType, genre, source]);

  useEffect(() => {
    const t = setTimeout(fetchList, 200);
    return () => clearTimeout(t);
  }, [fetchList]);

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.top}>
        <Text style={styles.heading}>Explore Comics</Text>
        {/* Rounded search bar matching image copy 18.png */}
        <View style={styles.searchWrap}>
          <Ionicons name="search" size={18} color={colors.primary} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search comics, authors, genres..."
            placeholderTextColor={colors.inkSubtle}
            style={styles.searchInput}
          />
          {query ? (
            <TouchableOpacity onPress={() => setQuery('')}>
              <Ionicons name="close-circle" size={18} color={colors.inkSubtle} />
            </TouchableOpacity>
          ) : null}
        </View>

        <View style={styles.filterRow}>
          <PillChip label="All Sources" tone="sakura" active={source === 'all'} onPress={() => setSource('all')} />
          <PillChip label="Online · MangaDex" tone="sakura" active={source === 'online'} onPress={() => setSource('online')} />
          <PillChip label="Samples" tone="sakura" active={source === 'local'} onPress={() => setSource('local')} />
        </View>

        <View style={styles.filterRow}>
          {TYPES.map((t) => (
            <PillChip
              key={t}
              label={t}
              active={comicType === t}
              onPress={() => setComicType(t)}
            />
          ))}
        </View>

        {genre ? (
          <View style={styles.activeGenreRow}>
            <Text style={styles.activeGenreLabel}>Genre filter:</Text>
            <PillChip
              label={`${genre}  ×`}
              tone="sakura"
              onPress={() => setGenre(undefined)}
            />
          </View>
        ) : null}
      </View>

      {loading ? (
        <View style={{ padding: spacing.lg, gap: 12 }}>
          <SkeletonCard height={106} />
          <SkeletonCard height={106} />
          <SkeletonCard height={106} />
        </View>
      ) : (
        <FlatList
          data={comics}
          keyExtractor={(item) => item.id}
          contentContainerStyle={{ padding: spacing.lg, paddingBottom: 100 }}
          ItemSeparatorComponent={() => <View style={{ height: 12 }} />}
          ListEmptyComponent={
            <EmptyState
              image={LocalImages.mascotMintCat}
              title={onlineError ? 'Could not reach online catalog' : 'No matching comics'}
              subtitle={onlineError || 'Try another keyword or clear the genre filter.'}
              actionLabel={onlineError ? 'Retry' : 'Reset Filters'}
              onAction={() => {
                if (onlineError) {
                  fetchList();
                } else {
                  setQuery('');
                  setComicType('All');
                  setGenre(undefined);
                }
              }}
            />
          }
          renderItem={({ item }) => (
            <TouchableOpacity
              activeOpacity={0.88}
              onPress={() => navigation.navigate('ComicDetail', { comicId: item.id })}
              style={styles.rowCard}
            >
              <Image
                source={toImageSource(item.cover_url)}
                style={styles.thumb}
                resizeMode="cover"
              />
              <View style={styles.rowBody}>
                <Text style={styles.rowTitle} numberOfLines={1}>
                  {item.title}
                </Text>
                <Text style={styles.rowType}>
                  {item.comic_type} · {item.original_language.toUpperCase()}
                </Text>
                <Text style={styles.rowMeta}>
                  {item.chapter_count} Chapter{item.chapter_count === 1 ? '' : 's'}
                </Text>
                <Text style={styles.rowUpdated}>Updated {item.updated_label}</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.primaryMuted} />
            </TouchableOpacity>
          )}
        />
      )}
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  top: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, paddingBottom: spacing.sm },
  heading: { fontSize: 22, fontWeight: '900', color: colors.ink, marginBottom: spacing.md },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.white,
    borderRadius: radius.pill,
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderWidth: 1,
    borderColor: colors.border,
    ...shadows.soft,
  },
  searchInput: { flex: 1, fontSize: 14, color: colors.ink },
  filterRow: { flexDirection: 'row', flexWrap: 'wrap', marginTop: spacing.md },
  activeGenreRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: spacing.sm },
  activeGenreLabel: { fontSize: 12, color: colors.inkMuted, fontWeight: '700' },
  rowCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.white,
    borderRadius: radius.lg,
    padding: 10,
    borderWidth: 1,
    borderColor: colors.border,
    ...shadows.card,
  },
  thumb: { width: 82, height: 96, borderRadius: radius.md },
  rowBody: { flex: 1, marginLeft: 14 },
  rowTitle: { fontSize: 16, fontWeight: '800', color: colors.ink },
  rowType: { fontSize: 12.5, fontWeight: '700', color: colors.primary, marginTop: 3 },
  rowMeta: { fontSize: 12.5, fontWeight: '700', color: colors.inkSecondary, marginTop: 6 },
  rowUpdated: { fontSize: 11.5, color: colors.inkMuted, marginTop: 2 },
});
