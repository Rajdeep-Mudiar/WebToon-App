import React, { useCallback, useEffect, useState } from 'react';
import {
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

import { api } from '../api/client';
import type { DashboardData } from '../api/types';
import {
  CardSurface,
  PrimaryButton,
  ProviderBadge,
  SkeletonCard,
  StatusBadge,
} from '../components/ui';
import { LocalImages } from '../theme/assets';
import { colors, radius, shadows, spacing } from '../theme/tokens';

export const AIStudioScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await api.getDashboard();
      setData(res);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const maxBar = Math.max(1, ...(data?.daily_trend.map((d) => d.pages + d.cache_hits) || [1]));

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
                onPress={() => navigation.navigate('AISettings')}
              />
              <PrimaryButton
                label="Local Models"
                icon="hardware-chip"
                variant="soft"
                compact
                onPress={() => navigation.navigate('LocalModels')}
              />
            </View>
          </View>
        </View>

        {loading || !data ? (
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

            {/* Activity Bar Chart */}
            <CardSurface style={{ marginBottom: spacing.lg }}>
              <Text style={styles.sectionHeading}>Recent Translation Activity</Text>
              {data.daily_trend.length === 0 ? (
                <Text style={styles.muted}>
                  Translate your first comic page to populate activity charts!
                </Text>
              ) : (
                <View style={styles.chartRow}>
                  {data.daily_trend.map((d) => {
                    const total = d.pages + d.cache_hits;
                    const barH = Math.max(8, Math.round((total / maxBar) * 90));
                    return (
                      <View key={d.day} style={styles.barCol}>
                        <Text style={styles.barVal}>{total}</Text>
                        <View style={[styles.bar, { height: barH }]} />
                        <Text style={styles.barDay}>{d.day}</Text>
                      </View>
                    );
                  })}
                </View>
              )}
            </CardSurface>

            {/* Provider Breakdown */}
            <Text style={styles.sectionHeading}>Provider Statistics</Text>
            {data.providers.map((p) => (
              <CardSurface key={p.provider} style={{ marginBottom: 10 }}>
                <View style={styles.rowBetween}>
                  <ProviderBadge provider={p.provider} />
                  <Text style={styles.provReq}>
                    {p.successful}/{p.requests} ok
                  </Text>
                </View>
                <Text style={styles.provMeta}>
                  {p.translated_pages} pages · {(p.input_tokens + p.output_tokens).toLocaleString()} tokens
                </Text>
                <Text style={styles.provQuota}>{p.quota_note}</Text>
              </CardSurface>
            ))}

            {/* Key Health */}
            {data.keys.length > 0 ? (
              <>
                <View style={[styles.rowBetween, { marginTop: spacing.md, marginBottom: 8 }]}>
                  <Text style={styles.sectionHeading}>API Key Health</Text>
                  <TouchableOpacity onPress={() => navigation.navigate('AISettings')}>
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
                      {k.masked_key} · {k.requests_made} req
                      {k.cooldown_active ? ' · Cooling down' : ''}
                    </Text>
                    <Text style={styles.provQuota}>{k.quota_note}</Text>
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
  barDay: { fontSize: 10, color: colors.inkMuted, marginTop: 6, fontWeight: '600' },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  provReq: { fontSize: 12, fontWeight: '800', color: colors.inkSecondary },
  provMeta: { fontSize: 12, color: colors.inkMuted, marginTop: 6 },
  provQuota: { fontSize: 11, color: colors.inkSubtle, marginTop: 3 },
  keyTitle: { fontSize: 14.5, fontWeight: '800', color: colors.ink },
  editLink: { fontSize: 13, fontWeight: '800', color: colors.primary },
});
