import React, { useCallback, useEffect, useState } from 'react';
import {
  Dimensions,
  Image,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';

import { api, toImageSource } from '../api/client';
import type { Comic } from '../api/types';
import { PillChip, SectionHeader, SkeletonCard } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { getAvatarSource, LocalImages } from '../theme/assets';
import { colors, radius, shadows, spacing } from '../theme/tokens';

const { width } = Dimensions.get('window');
const CATEGORIES = ['4-Koma', 'Fantasy', 'Comedy', 'Romance', 'Adventure', 'Action', 'School'];

export const HomeScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const { user } = useAuth();
  const [comics, setComics] = useState<Comic[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await api.listComics();
      setComics(res.comics);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const featured = comics.filter((c) => c.is_featured);
  const hero = featured[0] || comics[0];

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              load();
            }}
            tintColor={colors.primary}
          />
        }
      >
        {/* Top Greeting Bar */}
        <View style={styles.topRow}>
          <View style={styles.brandRow}>
            <Image source={LocalImages.appIconCat} style={styles.brandIcon} />
            <View>
              <Text style={styles.greetSub}>Hello, {user?.display_name || 'Reader'} ✨</Text>
              <Text style={styles.brandName}>KawaiiToon</Text>
            </View>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <TouchableOpacity
              onPress={() => navigation.navigate('Profile', { section: 'ai-keys' })}
              style={styles.aiPillBtn}
              activeOpacity={0.85}
            >
              <Ionicons name="sparkles" size={14} color={colors.primaryDeep} />
              <Text style={styles.aiPillText}>AI Keys</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => navigation.navigate('Profile')}>
              <Image source={getAvatarSource(user?.avatar_key)} style={styles.avatar} />
            </TouchableOpacity>
          </View>
        </View>

        {/* Featured Hero Banner (inspired by image copy 18.png) */}
        {loading ? (
          <SkeletonCard height={206} style={{ marginBottom: spacing.xl }} />
        ) : hero ? (
          <TouchableOpacity
            activeOpacity={0.92}
            onPress={() => navigation.navigate('ComicDetail', { comicId: hero.id })}
            style={styles.heroCard}
          >
            <Image
              source={toImageSource(hero.banner_url || hero.cover_url)}
              style={styles.heroImg}
              resizeMode="cover"
            />
            <View style={styles.heroOverlay}>
              <View style={styles.heroTopTag}>
                <Ionicons name="sparkles" size={12} color={colors.primaryDeep} />
                <Text style={styles.heroTopTagText}>FEATURED · {hero.original_language.toUpperCase()} → EN</Text>
              </View>
              <View style={styles.heroBottom}>
                <View style={{ flex: 1, paddingRight: 12 }}>
                  <Text style={styles.heroTitle} numberOfLines={2}>
                    {hero.title}
                  </Text>
                  <Text style={styles.heroAuthors} numberOfLines={1}>
                    {hero.authors}
                  </Text>
                </View>
                <TouchableOpacity
                  activeOpacity={0.85}
                  onPress={() => navigation.navigate('ComicDetail', { comicId: hero.id })}
                  style={styles.readNowBtn}
                >
                  <Text style={styles.readNowText}>Read Now</Text>
                </TouchableOpacity>
              </View>
            </View>
          </TouchableOpacity>
        ) : null}

        {/* Popular Row */}
        <SectionHeader
          title="Popular Online & Featured"
          actionLabel="See all"
          onAction={() => navigation.navigate('Explore')}
        />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.hList}>
          {loading
            ? [1, 2, 3].map((k) => (
                <SkeletonCard key={k} height={190} style={{ width: 126, marginRight: 12 }} />
              ))
            : comics.map((c) => (
                <TouchableOpacity
                  key={c.id}
                  activeOpacity={0.88}
                  onPress={() => navigation.navigate('ComicDetail', { comicId: c.id })}
                  style={styles.popCard}
                >
                  <Image
                    source={toImageSource(c.cover_url)}
                    style={styles.popImg}
                    resizeMode="cover"
                  />
                  <View style={styles.langFloat}>
                    <Text style={styles.langFloatText}>{c.original_language.toUpperCase()}</Text>
                  </View>
                  <View style={styles.popBody}>
                    <Text style={styles.popTitle} numberOfLines={2}>
                      {c.title}
                    </Text>
                    <Text style={styles.popType}>{c.comic_type}</Text>
                  </View>
                </TouchableOpacity>
              ))}
        </ScrollView>

        {/* Categories */}
        <View style={{ marginTop: spacing.xl }}>
          <SectionHeader title="Categories" />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: spacing.lg }}>
            {CATEGORIES.map((cat, idx) => (
              <PillChip
                key={cat}
                label={cat}
                tone={idx % 3 === 1 ? 'sakura' : idx % 3 === 2 ? 'sky' : 'lavender'}
                onPress={() => navigation.navigate('Explore', { initialGenre: cat })}
              />
            ))}
          </ScrollView>
        </View>

        {/* Magic AI Translation Callout Card */}
        <TouchableOpacity
          activeOpacity={0.9}
          onPress={() => navigation.navigate('AIStudio')}
          style={styles.magicCard}
        >
          <Image source={LocalImages.mascotAiRobot} style={styles.magicRobot} resizeMode="contain" />
          <View style={{ flex: 1 }}>
            <Text style={styles.magicTitle}>Bring Your Own AI Keys</Text>
            <Text style={styles.magicSub}>
              Gemini, OpenRouter, Groq & offline fallback with smart key rotation and shared cache.
            </Text>
            <View style={styles.magicLinkRow}>
              <Text style={styles.magicLink}>Open AI Translation Studio</Text>
              <Ionicons name="arrow-forward" size={14} color={colors.primary} />
            </View>
          </View>
        </TouchableOpacity>

        {/* Latest Updates */}
        <View style={{ marginTop: spacing.xl }}>
          <SectionHeader title="Latest Updates" />
          <View style={styles.latestGrid}>
            {comics.slice(0, 4).map((c) => (
              <TouchableOpacity
                key={`latest-${c.id}`}
                activeOpacity={0.88}
                onPress={() => navigation.navigate('ComicDetail', { comicId: c.id })}
                style={styles.latestCard}
              >
                <Image
                  source={toImageSource(c.cover_url)}
                  style={styles.latestImg}
                  resizeMode="cover"
                />
                <Text style={styles.latestTitle} numberOfLines={1}>
                  {c.title}
                </Text>
                <Text style={styles.latestMeta}>
                  {c.chapter_count} Ch · {c.updated_label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  scroll: { padding: spacing.lg, paddingBottom: 100 },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.lg,
  },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  brandIcon: { width: 42, height: 42, borderRadius: 13 },
  greetSub: { fontSize: 11.5, color: colors.inkMuted, fontWeight: '600' },
  brandName: { fontSize: 20, fontWeight: '900', color: colors.ink, letterSpacing: -0.4 },
  aiPillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.primarySoft,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: radius.pill,
  },
  aiPillText: { fontSize: 12, fontWeight: '800', color: colors.primaryDeep },
  avatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 2,
    borderColor: colors.white,
  },
  heroCard: {
    height: 208,
    borderRadius: radius.xl,
    overflow: 'hidden',
    marginBottom: spacing.xl,
    backgroundColor: colors.primarySoft,
    ...shadows.floating,
  },
  heroImg: { width: '100%', height: '100%' },
  heroOverlay: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'space-between',
    padding: spacing.lg,
    backgroundColor: 'rgba(35, 30, 58, 0.24)',
  },
  heroTopTag: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(255,255,255,0.92)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
  },
  heroTopTagText: { fontSize: 10.5, fontWeight: '800', color: colors.primaryDeep },
  heroBottom: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
  },
  heroTitle: { fontSize: 22, fontWeight: '900', color: colors.white },
  heroAuthors: { fontSize: 12, color: 'rgba(255,255,255,0.9)', marginTop: 2, fontWeight: '600' },
  readNowBtn: {
    backgroundColor: colors.primary,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: radius.pill,
    ...shadows.soft,
  },
  readNowText: { color: colors.white, fontWeight: '800', fontSize: 13 },
  hList: { marginHorizontal: -4, paddingHorizontal: 4, paddingBottom: 8 },
  popCard: {
    width: 128,
    marginRight: 12,
    backgroundColor: colors.white,
    borderRadius: radius.lg,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.border,
    ...shadows.card,
  },
  popImg: { width: '100%', height: 148 },
  langFloat: {
    position: 'absolute',
    top: 8,
    right: 8,
    backgroundColor: 'rgba(255,255,255,0.92)',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: radius.pill,
  },
  langFloatText: { fontSize: 10, fontWeight: '800', color: colors.primaryDeep },
  popBody: { padding: 10 },
  popTitle: { fontSize: 13, fontWeight: '800', color: colors.ink, minHeight: 34 },
  popType: { fontSize: 11, fontWeight: '700', color: colors.primary, marginTop: 2 },
  magicCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.white,
    borderRadius: radius.xl,
    padding: spacing.lg,
    borderWidth: 1.5,
    borderColor: colors.primarySoft,
    ...shadows.card,
  },
  magicRobot: { width: 72, height: 72, borderRadius: 18 },
  magicTitle: { fontSize: 16, fontWeight: '800', color: colors.ink },
  magicSub: { fontSize: 12, color: colors.inkMuted, marginTop: 3, lineHeight: 17 },
  magicLinkRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 8 },
  magicLink: { fontSize: 12.5, fontWeight: '800', color: colors.primary },
  latestGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 12 },
  latestCard: {
    width: (width - spacing.lg * 2 - 12) / 2,
    backgroundColor: colors.white,
    borderRadius: radius.lg,
    padding: 8,
    borderWidth: 1,
    borderColor: colors.border,
    ...shadows.soft,
  },
  latestImg: { width: '100%', height: 116, borderRadius: radius.md },
  latestTitle: { fontSize: 13.5, fontWeight: '800', color: colors.ink, marginTop: 8 },
  latestMeta: { fontSize: 11, color: colors.inkMuted, marginTop: 2, fontWeight: '600' },
});
