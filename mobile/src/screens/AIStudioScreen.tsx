import React, { useCallback, useState } from 'react';
import {
  Image,
  RefreshControl,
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
import { useFocusEffect, useNavigation } from '@react-navigation/native';

import { api } from '../api/client';
import type { DashboardData, PromptEnhanceResult } from '../api/types';
import {
  CardSurface,
  PillChip,
  PrimaryButton,
  ProviderBadge,
  SkeletonCard,
  StatusBadge,
} from '../components/ui';
import { useToast } from '../context/ToastContext';
import { LocalImages } from '../theme/assets';
import { colors, radius, shadows, spacing } from '../theme/tokens';

export const AIStudioScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const { showToast } = useToast();
  const [section, setSection] = useState<'usage' | 'workbench'>('usage');
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Workbench state
  const [prompt, setPrompt] = useState('Pastel library courtyard at sunset, young comic artist holding glowing sketchbook, soft cel shading');
  const [negativePrompt, setNegativePrompt] = useState('blurry, distorted anatomy, extra fingers, watermark');
  const [mangaColor, setMangaColor] = useState(true);
  const [enhancing, setEnhancing] = useState(false);
  const [enhanced, setEnhanced] = useState<PromptEnhanceResult | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await api.getDashboard();
      setData(res);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  const runEnhance = async () => {
    setEnhancing(true);
    setEnhanced(null);
    try {
      const res = await api.enhancePrompt({
        prompt,
        negative_prompt: negativePrompt,
        style_preset: 'KawaiiAnime v2.0 (SDXL)',
        manga_color: mangaColor,
      });
      setEnhanced(res);
      showToast(
        res.ok ? `Enhanced via ${res.provider}!` : res.error_message || 'Could not enhance prompt.',
        res.ok ? 'success' : 'error'
      );
    } catch (err: any) {
      showToast(err?.message || 'Enhancer failed.', 'error');
    } finally {
      setEnhancing(false);
    }
  };

  const trendRows = data?.daily_trend || [];
  const totalChartActivity = trendRows.reduce(
    (sum, d) => sum + d.pages + d.cache_hits + (d.failed || 0),
    0
  );
  const maxBar = Math.max(
    1,
    ...trendRows.map((d) => d.pages + d.cache_hits + (d.failed || 0))
  );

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
        {/* Hero Card featuring magic_languages illustration */}
        <View style={styles.heroCard}>
          <Image source={LocalImages.heroMagicLanguages} style={styles.heroImg} resizeMode="cover" />
          <View style={styles.heroShade}>
            <Text style={styles.heroTitle}>AI Translation Studio</Text>
            <Text style={styles.heroSub}>
              Track usage, cache savings & manage your own keys
            </Text>
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
              <PrimaryButton
                label="Manage API Keys"
                icon="key"
                compact
                onPress={() => navigation.navigate('Profile', { section: 'ai-keys' })}
              />
              <PrimaryButton
                label="Local Models"
                icon="hardware-chip"
                variant="soft"
                compact
                onPress={() => navigation.navigate('Profile', { section: 'local-models' })}
              />
            </View>
          </View>
        </View>

        <View style={{ flexDirection: 'row', gap: 8, marginBottom: spacing.lg }}>
          <PillChip label="Usage & Health" active={section === 'usage'} onPress={() => setSection('usage')} />
          <PillChip label="Creative Workbench" active={section === 'workbench'} onPress={() => setSection('workbench')} />
        </View>

        {section === 'workbench' ? (
          <CardSurface style={{ marginBottom: spacing.lg }}>
            <Text style={styles.sectionHeading}>Prompt Enhancer &amp; Panel Studio</Text>
            <Text style={[styles.muted, { marginBottom: 10 }]}>
              Prompt Enhancer works live with your AI &amp; Keys. Local SDXL artwork generation, ControlNet, upscaling, and inpainting require connecting an optional SDXL Image Server on desktop.
            </Text>
            <Text style={styles.labelMini}>Scene Idea</Text>
            <TextInput
              value={prompt}
              onChangeText={setPrompt}
              multiline
              style={[styles.studioInput, { minHeight: 74 }]}
              placeholder="Describe your comic panel..."
              placeholderTextColor={colors.inkSubtle}
            />
            <Text style={styles.labelMini}>Negative Prompt</Text>
            <TextInput
              value={negativePrompt}
              onChangeText={setNegativePrompt}
              multiline
              style={[styles.studioInput, { minHeight: 48 }]}
              placeholderTextColor={colors.inkSubtle}
            />
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginVertical: 10 }}>
              <Text style={styles.keyTitle}>Style Preset: Manga Color</Text>
              <Switch
                value={mangaColor}
                onValueChange={setMangaColor}
                trackColor={{ true: colors.primaryMuted, false: colors.border }}
                thumbColor={mangaColor ? colors.primary : colors.white}
              />
            </View>
            <PrimaryButton
              label="Enhance Prompt with AI"
              icon="sparkles"
              loading={enhancing}
              onPress={runEnhance}
            />
            {enhanced?.ok ? (
              <View style={styles.enhancedBox}>
                <Text style={styles.enhancedTitle}>Enhanced via {enhanced.provider} ({enhanced.model})</Text>
                <Text style={styles.enhancedText}>{enhanced.enhanced_prompt}</Text>
                {enhanced.composition_note ? (
                  <Text style={styles.provMeta}>Composition: {enhanced.composition_note}</Text>
                ) : null}
                <PrimaryButton
                  label="Apply Enhanced Prompt"
                  variant="soft"
                  compact
                  onPress={() => {
                    setPrompt(enhanced.enhanced_prompt);
                    setNegativePrompt(enhanced.negative_prompt);
                    showToast('Applied enhanced prompt!', 'success');
                  }}
                  style={{ marginTop: 10 }}
                />
              </View>
            ) : null}
          </CardSurface>
        ) : loading || !data ? (
          <View style={{ gap: 12 }}>
            <SkeletonCard height={96} />
            <SkeletonCard height={140} />
          </View>
        ) : (
          <>
            {/* KPI Summary Grid */}
            <View style={styles.kpiGrid}>
              <View style={[styles.kpiCard, { backgroundColor: colors.primarySoft }]}>
                <Text style={[styles.kpiNum, { color: colors.primaryDeep }]}>
                  {data.summary.total_translated_pages}
                </Text>
                <Text style={styles.kpiLabel}>Translated Pages</Text>
              </View>
              <View style={[styles.kpiCard, { backgroundColor: colors.mintSoft }]}>
                <Text style={[styles.kpiNum, { color: colors.mintDeep }]}>
                  {data.summary.cache_hit_rate}%
                </Text>
                <Text style={styles.kpiLabel}>Cache Hit Rate</Text>
              </View>
              <View style={[styles.kpiCard, { backgroundColor: colors.sakuraSoft }]}>
                <Text style={[styles.kpiNum, { color: colors.sakuraDeep }]}>
                  {data.summary.estimated_total_tokens.toLocaleString()}
                </Text>
                <Text style={styles.kpiLabel}>Observed Tokens</Text>
              </View>
              <View style={[styles.kpiCard, { backgroundColor: colors.skySoft }]}>
                <Text style={[styles.kpiNum, { color: '#1E7CA2' }]}>
                  {data.summary.local_translations_completed}
                </Text>
                <Text style={styles.kpiLabel}>Local Offline</Text>
              </View>
            </View>

            {/* Honest Quota Transparency Banner */}
            <View style={styles.quotaNote}>
              <Ionicons name="information-circle" size={18} color={colors.primaryDeep} />
              <Text style={styles.quotaNoteText}>
                {data.quota_transparency.label}: {data.quota_transparency.message}
              </Text>
            </View>

            {/* Activity Bar Chart (7 Days) */}
            <CardSurface style={{ marginBottom: spacing.lg }}>
              <Text style={styles.sectionHeading}>Recent Activity (7 Days)</Text>
              {totalChartActivity === 0 ? (
                <Text style={styles.muted}>
                  No activity in the last 7 days. Translate a comic page to populate usage charts!
                </Text>
              ) : (
                <>
                  <View style={{ flexDirection: 'row', gap: 12, marginBottom: 8 }}>
                    <Text style={styles.legendText}>● Pages</Text>
                    <Text style={[styles.legendText, { color: colors.mintDeep }]}>● Cache</Text>
                    <Text style={[styles.legendText, { color: colors.danger }]}>● Failed</Text>
                  </View>
                  <View style={styles.chartRow}>
                    {trendRows.map((d) => {
                      const failed = d.failed || 0;
                      const total = d.pages + d.cache_hits + failed;
                      const barH = total > 0 ? Math.max(6, Math.round((total / maxBar) * 86)) : 2;
                      return (
                        <View key={d.day} style={styles.barCol}>
                          {total > 0 ? <Text style={styles.barVal}>{total}</Text> : <Text style={styles.barVal}> </Text>}
                          <View style={[styles.barStack, { height: barH }]}>
                            {failed > 0 ? <View style={{ flex: failed, backgroundColor: colors.danger, width: '100%' }} /> : null}
                            {d.cache_hits > 0 ? <View style={{ flex: d.cache_hits, backgroundColor: colors.mintDeep, width: '100%' }} /> : null}
                            {d.pages > 0 ? <View style={{ flex: d.pages, backgroundColor: colors.primary, width: '100%' }} /> : null}
                          </View>
                          <Text style={styles.barDay}>{d.day}</Text>
                        </View>
                      );
                    })}
                  </View>
                </>
              )}
            </CardSurface>

            {/* Provider Breakdown */}
            <Text style={styles.sectionHeading}>Provider Statistics</Text>
            {data.providers.map((p) => (
              <CardSurface key={p.provider} style={{ marginBottom: 10 }}>
                <View style={styles.rowBetween}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <ProviderBadge provider={p.provider} />
                    <Text style={{ fontSize: 12.5, fontWeight: '800', color: colors.ink }}>{p.display_name}</Text>
                  </View>
                  <Text
                    style={[
                      styles.provReq,
                      p.requests > 0 && p.successful === 0 && { color: colors.danger },
                    ]}
                  >
                    {p.successful}/{p.requests} ok
                  </Text>
                </View>
                <Text style={styles.provMeta}>
                  {p.translated_pages} pages · {(p.input_tokens + p.output_tokens).toLocaleString()} tokens · {p.quota_note}
                </Text>
                {p.last_error && p.failed > 0 ? (
                  <Text style={styles.errBox}>Last error: {p.last_error}</Text>
                ) : null}
              </CardSurface>
            ))}

            {/* Key Health */}
            {data.keys.length > 0 ? (
              <>
                <View style={[styles.rowBetween, { marginTop: spacing.md, marginBottom: 8 }]}>
                  <Text style={styles.sectionHeading}>API Key Health</Text>
                  <TouchableOpacity onPress={() => navigation.navigate('Profile', { section: 'ai-keys' })}>
                    <Text style={styles.editLink}>Edit →</Text>
                  </TouchableOpacity>
                </View>
                {data.keys.map((k) => (
                  <CardSurface key={k.id} style={{ marginBottom: 10 }}>
                    <View style={styles.rowBetween}>
                      <Text style={styles.keyTitle}>{k.key_name}</Text>
                      <StatusBadge status={k.status} />
                    </View>
                    <Text style={styles.provMeta}>
                      {k.masked_key} · {k.requests_made} req ({k.successful_requests} ok / {k.failed_requests} err)
                      {k.cooldown_active ? ' · Cooling down' : ''}
                    </Text>
                    {k.last_error ? <Text style={styles.errBox}>{k.last_error}</Text> : null}
                  </CardSurface>
                ))}
              </>
            ) : null}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  scroll: { padding: spacing.lg, paddingBottom: 100 },
  heroCard: {
    height: 176,
    borderRadius: radius.xl,
    overflow: 'hidden',
    marginBottom: spacing.lg,
    ...shadows.floating,
  },
  heroImg: { width: '100%', height: '100%' },
  heroShade: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(35, 30, 58, 0.45)',
    justifyContent: 'flex-end',
    padding: spacing.lg,
  },
  heroTitle: { fontSize: 22, fontWeight: '900', color: colors.white },
  heroSub: { fontSize: 12.5, color: 'rgba(255,255,255,0.92)', marginTop: 2, fontWeight: '600' },
  kpiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: spacing.md },
  kpiCard: {
    width: '48%',
    borderRadius: radius.lg,
    padding: 14,
  },
  kpiNum: { fontSize: 22, fontWeight: '900' },
  kpiLabel: { fontSize: 12, color: colors.inkSecondary, fontWeight: '700', marginTop: 2 },
  quotaNote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.white,
    borderRadius: radius.md,
    padding: 12,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: spacing.lg,
  },
  quotaNoteText: { flex: 1, fontSize: 11.5, color: colors.inkSecondary, lineHeight: 16 },
  sectionHeading: { fontSize: 16, fontWeight: '800', color: colors.ink, marginBottom: 8 },
  muted: { fontSize: 12.5, color: colors.inkMuted },
  chartRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-around',
    height: 130,
    paddingTop: 14,
  },
  barCol: { alignItems: 'center', flex: 1 },
  barVal: { fontSize: 10.5, fontWeight: '800', color: colors.primaryDeep, marginBottom: 4 },
  bar: { width: 22, backgroundColor: colors.primary, borderRadius: 8 },
  barStack: { width: 22, borderRadius: 8, overflow: 'hidden', backgroundColor: colors.surfaceMuted },
  legendText: { fontSize: 10.5, fontWeight: '800', color: colors.primary },
  errBox: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.danger,
    backgroundColor: colors.dangerSoft,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 8,
    marginTop: 6,
  },
  barDay: { fontSize: 10, color: colors.inkMuted, marginTop: 6, fontWeight: '600' },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  provReq: { fontSize: 12, fontWeight: '800', color: colors.inkSecondary },
  provMeta: { fontSize: 12, color: colors.inkMuted, marginTop: 6 },
  provQuota: { fontSize: 11, color: colors.inkSubtle, marginTop: 3 },
  keyTitle: { fontSize: 14.5, fontWeight: '800', color: colors.ink },
  editLink: { fontSize: 13, fontWeight: '800', color: colors.primary },
  labelMini: { fontSize: 11.5, fontWeight: '800', color: colors.inkSecondary, marginTop: 8, marginBottom: 4 },
  studioInput: {
    backgroundColor: colors.surfaceMuted,
    borderRadius: radius.md,
    padding: 11,
    fontSize: 13,
    color: colors.ink,
    borderWidth: 1,
    borderColor: colors.border,
  },
  enhancedBox: {
    marginTop: 14,
    backgroundColor: colors.primarySoft,
    borderRadius: radius.md,
    padding: 12,
  },
  enhancedTitle: { fontSize: 11.5, fontWeight: '900', color: colors.primaryDeep, marginBottom: 4 },
  enhancedText: { fontSize: 12.5, fontWeight: '600', color: colors.ink, lineHeight: 18 },
});
