import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';

import { api } from '../api/client';
import type { LocalModelItem } from '../api/types';
import { CardSurface, PrimaryButton, ScreenHeaderBar, StatusBadge } from '../components/ui';
import { useToast } from '../context/ToastContext';
import { colors, radius, spacing } from '../theme/tokens';

export const LocalModelsScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const { showToast } = useToast();
  const [models, setModels] = useState<LocalModelItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await api.listLocalModels();
      setModels(res.models);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      const res = await api.refreshLocalModels();
      showToast(`Detected ${res.installed_count}/${res.total_count} local packages.`, 'info');
      await load();
    } finally {
      setRefreshing(false);
    }
  };

  const handleInstallGuide = async (item: LocalModelItem) => {
    try {
      const info = await api.getLocalModelInstallInfo(item.id);
      Alert.alert(info.name, `${info.message}\n\nCommand:\n${info.install_command}`);
    } catch (err: any) {
      showToast(err?.message || 'Could not load instructions.', 'error');
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScreenHeaderBar
        title="Local Offline Models"
        subtitle="Optional free translation — no auto-downloads"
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
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.banner}>
          <Text style={styles.bannerText}>
            KawaiiToon keeps local models modular so you never get forced into huge downloads.
            Install only the OCR or language pairs you want on your backend server.
          </Text>
        </View>

        {loading ? (
          <ActivityIndicator color={colors.primary} style={{ marginTop: 40 }} />
        ) : (
          models.map((m) => (
            <CardSurface key={m.id} style={{ marginBottom: 12 }}>
              <View style={styles.rowBetween}>
                <Text style={styles.typeChip}>
                  {m.model_type.toUpperCase()} · {m.source_language.toUpperCase()} →{' '}
                  {m.target_language.toUpperCase()}
                </Text>
                <StatusBadge status={m.status} />
              </View>
              <Text style={styles.name}>{m.name}</Text>
              <Text style={styles.desc}>{m.description}</Text>
              <Text style={styles.meta}>
                Download: {m.size_mb} MB · Storage needed: {m.required_storage_mb} MB
              </Text>
              <Text style={styles.cmd}>{m.install_command}</Text>
              <PrimaryButton
                label={m.status === 'installed' ? 'Installed on Server' : 'Install Instructions'}
                variant={m.status === 'installed' ? 'soft' : 'primary'}
                compact
                onPress={() => handleInstallGuide(m)}
                style={{ marginTop: 10 }}
              />
            </CardSurface>
          ))
        )}
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  scroll: { padding: spacing.lg, paddingBottom: 40 },
  banner: {
    backgroundColor: colors.skySoft,
    padding: 12,
    borderRadius: radius.md,
    marginBottom: spacing.lg,
  },
  bannerText: { fontSize: 12, color: '#1F7EA4', fontWeight: '600', lineHeight: 17 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  typeChip: { fontSize: 11, fontWeight: '800', color: colors.primaryDeep },
  name: { fontSize: 16, fontWeight: '800', color: colors.ink, marginTop: 6 },
  desc: { fontSize: 12.5, color: colors.inkMuted, marginTop: 3, lineHeight: 17 },
  meta: { fontSize: 11.5, color: colors.inkSecondary, fontWeight: '700', marginTop: 8 },
  cmd: {
    fontSize: 11.5,
    fontFamily: 'monospace',
    color: colors.primaryDeep,
    backgroundColor: colors.surfaceMuted,
    padding: 8,
    borderRadius: 8,
    marginTop: 6,
  },
});
