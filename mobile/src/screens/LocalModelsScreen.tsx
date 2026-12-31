import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useNavigation } from '@react-navigation/native';

import { api, getConnectionMode } from '../api/client';
import type { LocalModelProbeResult } from '../api/types';
import { CardSurface, PrimaryButton, ScreenHeaderBar, StatusBadge } from '../components/ui';
import { useToast } from '../context/ToastContext';
import { colors, radius, spacing } from '../theme/tokens';

export const LocalModelsScreen: React.FC<{ embedded?: boolean; onOpenGeneral?: () => void }> = ({
  embedded = false,
  onOpenGeneral,
}) => {
  const navigation = useNavigation<any>();
  const { showToast } = useToast();
  const [probe, setProbe] = useState<LocalModelProbeResult | null>(null);
  const [connMode, setConnMode] = useState<'builtin' | 'remote'>(getConnectionMode());
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [showSetup, setShowSetup] = useState(false);

  const load = useCallback(async () => {
    setConnMode(getConnectionMode());
    try {
      const res = await api.listLocalModels();
      setProbe(res);
    } catch (err: any) {
      showToast(err?.message || 'Could not check local model status.', 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      const res = await api.refreshLocalModels();
      setProbe(res);
      showToast(
        res.sidecar_connected
          ? `Server packs: ${res.installed_count}/${res.total_count} ready.`
          : 'No Custom Server attached — Built-in mode uses your AI API keys.',
        res.installed_count > 0 ? 'success' : 'info'
      );
    } catch (err: any) {
      showToast(err?.message || 'Refresh failed.', 'error');
    } finally {
      setRefreshing(false);
    }
  };

  const models = probe?.models || [];

  const body = (
    <ScrollView contentContainerStyle={[styles.scroll, embedded && { paddingTop: 4, paddingHorizontal: 0 }]}>
      {embedded ? (
        <View style={[styles.rowBetween, { marginBottom: spacing.md }]}>
          <View style={{ flex: 1, paddingRight: 10 }}>
            <Text style={styles.sectionTitle}>Local Offline Models</Text>
            <Text style={styles.desc}>Optional server packs — no auto-downloads</Text>
          </View>
          <PrimaryButton
            label="Refresh"
            icon="refresh"
            compact
            variant="soft"
            loading={refreshing}
            onPress={handleRefresh}
          />
        </View>
      ) : null}

      <View style={[styles.banner, probe?.sidecar_connected && { backgroundColor: colors.mintSoft }]}>
        <Text style={[styles.bannerTitle, probe?.sidecar_connected && { color: colors.mintDeep }]}>
          {probe?.environment_label || 'Checking environment…'}
        </Text>
        <Text style={[styles.bannerText, probe?.sidecar_connected && { color: colors.mintDeep }]}>
          {connMode === 'builtin'
            ? 'Built-in mode translates comics directly using your AI API keys — no extra setup needed. Offline OCR and language packs only run on a connected Custom Server.'
            : probe?.ocr_ready && probe?.translation_ready
            ? 'Offline OCR and translation packs are installed and ready for fallback on your Custom Server.'
            : 'Your Custom Server is connected, but optional offline packs are not all installed yet.'}
        </Text>
        {probe ? (
          <View style={{ flexDirection: 'row', gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
            <Text style={styles.pillMeta}>OCR: {probe.ocr_ready ? 'Ready' : 'Not available'}</Text>
            <Text style={styles.pillMeta}>Offline Translate: {probe.translation_ready ? 'Ready' : 'Not available'}</Text>
          </View>
        ) : null}
        {connMode === 'builtin' && onOpenGeneral ? (
          <PrimaryButton
            label="Connect Custom Server"
            compact
            onPress={onOpenGeneral}
            style={{ marginTop: 10 }}
          />
        ) : null}
      </View>

      {loading ? (
        <ActivityIndicator color={colors.primary} style={{ marginTop: 40 }} />
      ) : (
        <>
          {models.map((m) => (
            <CardSurface key={m.id} style={{ marginBottom: 12 }}>
              <View style={styles.rowBetween}>
                <Text style={styles.typeChip}>
                  {m.model_type.toUpperCase()} · {m.source_language.toUpperCase()} → {m.target_language.toUpperCase()}
                </Text>
                <StatusBadge status={m.status === 'installed' ? 'installed' : 'unavailable'} />
              </View>
              <Text style={styles.name}>{m.name}</Text>
              <Text style={styles.desc}>{m.description}</Text>
              <Text style={styles.meta}>
                Download: {m.size_mb} MB · Disk: {m.required_storage_mb} MB · Runs on Custom Server
              </Text>
            </CardSurface>
          ))}

          <CardSurface style={{ marginTop: 4 }}>
            <TouchableOpacity
              onPress={() => setShowSetup((v) => !v)}
              style={styles.rowBetween}
            >
              <View style={{ flex: 1, paddingRight: 10 }}>
                <Text style={styles.name}>Optional Self-Hosted Server Setup</Text>
                <Text style={styles.desc}>Only needed if you want offline OCR/translation on your own server.</Text>
              </View>
              <Ionicons name={showSetup ? 'chevron-up' : 'chevron-down'} size={20} color={colors.inkMuted} />
            </TouchableOpacity>
            {showSetup ? (
              <View style={{ marginTop: 12 }}>
                {models.map((m) => (
                  <View key={`cmd-${m.id}`} style={{ marginBottom: 8 }}>
                    <Text style={styles.meta}>{m.name}</Text>
                    <Text style={styles.cmd}>{m.install_command}</Text>
                  </View>
                ))}
              </View>
            ) : null}
          </CardSurface>
        </>
      )}
    </ScrollView>
  );

  if (embedded) return body;

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScreenHeaderBar
        title="Local Offline Models"
        subtitle="Optional server packs — no auto-downloads"
        onBack={() => navigation.goBack()}
        right={
          <PrimaryButton
            label="Refresh"
            icon="refresh"
            compact
            variant="soft"
            loading={refreshing}
            onPress={handleRefresh}
          />
        }
      />
      {body}
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  scroll: { padding: spacing.lg, paddingBottom: 40 },
  banner: {
    backgroundColor: colors.skySoft,
    padding: 14,
    borderRadius: radius.md,
    marginBottom: spacing.lg,
  },
  bannerTitle: { fontSize: 13, fontWeight: '900', color: '#165D7A', marginBottom: 4 },
  bannerText: { fontSize: 12, color: '#1F7EA4', fontWeight: '600', lineHeight: 17 },
  pillMeta: {
    fontSize: 10.5,
    fontWeight: '800',
    color: colors.ink,
    backgroundColor: 'rgba(255,255,255,0.85)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.pill,
  },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  sectionTitle: { fontSize: 17, fontWeight: '800', color: colors.ink },
  typeChip: { fontSize: 11, fontWeight: '800', color: colors.primaryDeep },
  name: { fontSize: 15, fontWeight: '800', color: colors.ink, marginTop: 6 },
  desc: { fontSize: 12, color: colors.inkMuted, marginTop: 3, lineHeight: 17 },
  meta: { fontSize: 11.5, color: colors.inkSecondary, fontWeight: '700', marginTop: 8 },
  cmd: {
    fontSize: 11,
    fontFamily: 'monospace',
    color: colors.primaryDeep,
    backgroundColor: colors.surfaceMuted,
    padding: 8,
    borderRadius: 8,
    marginTop: 4,
  },
});
