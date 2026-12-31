import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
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
import { useFocusEffect, useNavigation } from '@react-navigation/native';

import { api, getApiBaseUrl, getConnectionMode } from '../api/client';
import type {
  APIKeyItem,
  LocalModelProbeResult,
  ProviderConfig,
  ProviderModel,
  TranslationMode,
  TranslationPreferences,
} from '../api/types';
import {
  CardSurface,
  PillChip,
  PrimaryButton,
  ProviderBadge,
  ScreenHeaderBar,
  StatusBadge,
} from '../components/ui';
import { useToast } from '../context/ToastContext';
import { colors, radius, shadows, spacing } from '../theme/tokens';

export const AISettingsScreen: React.FC<{ embedded?: boolean; onOpenLocalModels?: () => void }> = ({
  embedded = false,
  onOpenLocalModels,
}) => {
  const navigation = useNavigation<any>();
  const { showToast } = useToast();

  const [loading, setLoading] = useState(true);
  const [providers, setProviders] = useState<ProviderConfig[]>([]);
  const [keys, setKeys] = useState<APIKeyItem[]>([]);
  const [prefs, setPrefs] = useState<TranslationPreferences | null>(null);
  const [localProbe, setLocalProbe] = useState<LocalModelProbeResult | null>(null);
  const [connMode, setConnMode] = useState<'builtin' | 'remote'>(getConnectionMode());
  const [modelsByProvider, setModelsByProvider] = useState<Record<string, ProviderModel[]>>({});
  const [selectedProvFilter, setSelectedProvFilter] = useState<string>('all');
  const [testingKeyId, setTestingKeyId] = useState<string | null>(null);

  // Add/Edit Key Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingKey, setEditingKey] = useState<APIKeyItem | null>(null);
  const [formProvider, setFormProvider] = useState('gemini');
  const [formName, setFormName] = useState('');
  const [formApiKey, setFormApiKey] = useState('');
  const [formModel, setFormModel] = useState('auto');
  const [formGroup, setFormGroup] = useState('');
  const [formEnabled, setFormEnabled] = useState(true);
  const [testingUnsaved, setTestingUnsaved] = useState(false);
  const [testFeedback, setTestFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  const [saving, setSaving] = useState(false);

  const loadAll = useCallback(async () => {
    setConnMode(getConnectionMode());
    try {
      const [pRes, kRes, prefRes, lmRes] = await Promise.all([
        api.listProviders(),
        api.listKeys(),
        api.getPreferences(),
        api.listLocalModels().catch(() => null),
      ]);
      setProviders(pRes.providers);
      setKeys(kRes.keys);
      setPrefs(prefRes.preferences);
      setLocalProbe(lmRes);
    } catch (err: any) {
      showToast(err?.message || 'Failed to load AI settings.', 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useFocusEffect(
    useCallback(() => {
      loadAll();
    }, [loadAll])
  );

  const loadModels = async (providerId: string) => {
    try {
      const res = await api.listProviderModels(providerId);
      setModelsByProvider((prev) => ({ ...prev, [providerId]: res.models }));
    } catch {
      // ignore
    }
  };

  const updatePref = async (patch: Partial<TranslationPreferences>) => {
    if (!prefs) return;
    const prev = prefs;
    const nextPatch: Partial<TranslationPreferences> = { ...patch };
    if (patch.preferred_provider) {
      const others = (prefs.provider_order || ['gemini', 'openrouter', 'groq']).filter(
        (id) => id !== patch.preferred_provider
      );
      nextPatch.provider_order = [patch.preferred_provider, ...others];
    }
    setPrefs({ ...prefs, ...nextPatch });
    try {
      const res = await api.updatePreferences(nextPatch);
      setPrefs(res.preferences);
      showToast('Routing preferences saved.', 'success');
    } catch (err: any) {
      setPrefs(prev);
      showToast(err?.message || 'Could not update preference.', 'error');
    }
  };

  const openAddModal = (provider = 'gemini') => {
    setEditingKey(null);
    setFormProvider(provider);
    setFormName('');
    setFormApiKey('');
    setFormModel('auto');
    setFormGroup('');
    setFormEnabled(true);
    setTestFeedback(null);
    loadModels(provider);
    setModalOpen(true);
  };

  const openEditModal = (item: APIKeyItem) => {
    setEditingKey(item);
    setFormProvider(item.provider);
    setFormName(item.key_name);
    setFormApiKey('');
    setFormModel(item.preferred_model || 'auto');
    setFormGroup(item.project_group_label || '');
    setFormEnabled(item.is_enabled);
    setTestFeedback(null);
    loadModels(item.provider);
    setModalOpen(true);
  };

  const handleTestUnsaved = async () => {
    if (!formApiKey.trim()) {
      setTestFeedback({ ok: false, message: 'Enter an API key first to test connection.' });
      return;
    }
    setTestingUnsaved(true);
    setTestFeedback(null);
    try {
      const res = await api.testUnsavedKey(formProvider, formApiKey.trim());
      setTestFeedback({ ok: res.ok, message: res.message });
    } catch (err: any) {
      setTestFeedback({ ok: false, message: err?.message || 'Connection test failed.' });
    } finally {
      setTestingUnsaved(false);
    }
  };

  const handleSaveKey = async () => {
    if (!formName.trim()) {
      showToast('Please give this API key a custom name.', 'error');
      return;
    }
    if (!editingKey && formApiKey.trim().length < 8) {
      showToast('Please enter a valid API key.', 'error');
      return;
    }
    setSaving(true);
    try {
      if (editingKey) {
        await api.updateKey(editingKey.id, {
          key_name: formName.trim(),
          api_key: formApiKey.trim() || undefined,
          preferred_model: formModel === 'auto' ? '' : formModel,
          project_group_label: formGroup.trim(),
          is_enabled: formEnabled,
        });
        showToast('API key updated safely.', 'success');
      } else {
        await api.createKey({
          provider: formProvider,
          key_name: formName.trim(),
          api_key: formApiKey.trim(),
          preferred_model: formModel === 'auto' ? undefined : formModel,
          project_group_label: formGroup.trim() || undefined,
          is_enabled: formEnabled,
        });
        showToast(
          connMode === 'builtin'
            ? 'API key locked safely on this device!'
            : 'API key saved safely on your Custom Server!',
          'success'
        );
      }
      setModalOpen(false);
      setFormApiKey('');
      loadAll();
    } catch (err: any) {
      showToast(err?.message || 'Could not save API key.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleTestSaved = async (keyId: string) => {
    setTestingKeyId(keyId);
    try {
      const res = await api.testSavedKey(keyId);
      showToast(res.message, res.ok ? 'success' : 'error');
      loadAll();
    } catch (err: any) {
      showToast(err?.message || 'Test failed.', 'error');
    } finally {
      setTestingKeyId(null);
    }
  };

  const handleToggleKey = async (item: APIKeyItem) => {
    try {
      await api.updateKey(item.id, { is_enabled: !item.is_enabled });
      loadAll();
    } catch (err: any) {
      showToast(err?.message || 'Could not update key.', 'error');
    }
  };

  const handleDeleteKey = (item: APIKeyItem) => {
    Alert.alert('Delete API Key', `Remove "${item.key_name}" permanently?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await api.deleteKey(item.id);
            showToast('API key deleted.', 'success');
            loadAll();
          } catch (err: any) {
            showToast(err?.message || 'Delete failed.', 'error');
          }
        },
      },
    ]);
  };

  const movePriority = async (item: APIKeyItem, direction: -1 | 1) => {
    const sameProvider = keys
      .filter((k) => k.provider === item.provider)
      .sort((a, b) => a.priority - b.priority);
    const idx = sameProvider.findIndex((k) => k.id === item.id);
    const target = idx + direction;
    if (idx < 0 || target < 0 || target >= sameProvider.length) return;
    const swapped = [...sameProvider];
    const [moved] = swapped.splice(idx, 1);
    swapped.splice(target, 0, moved);
    const orderedIds = [
      ...swapped.map((k) => k.id),
      ...keys.filter((k) => k.provider !== item.provider).map((k) => k.id),
    ];
    try {
      const res = await api.reorderKeys(orderedIds);
      setKeys(res.keys);
      showToast('Key priority updated.', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Reorder failed.', 'error');
    }
  };

  const countFor = (provId: string) => keys.filter((k) => k.provider === provId).length;
  const localFallbackReady = Boolean(localProbe?.sidecar_connected && localProbe?.ocr_ready && localProbe?.translation_ready);
  const visibleKeys = (
    selectedProvFilter === 'all' ? keys : keys.filter((k) => k.provider === selectedProvFilter)
  )
    .slice()
    .sort((a, b) => a.provider.localeCompare(b.provider) || a.priority - b.priority);

  if (loading) {
    if (embedded) {
      return (
        <View style={{ paddingVertical: 40, alignItems: 'center', justifyContent: 'center' }}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      );
    }
    return (
      <SafeAreaView style={styles.safe}>
        <ScreenHeaderBar title="AI & Translation" onBack={() => navigation.goBack()} />
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <View style={embedded ? { flex: 1 } : styles.safe}>
      {embedded ? (
        <View style={[styles.rowBetween, { marginBottom: spacing.md }]}>
          <View style={{ flex: 1, paddingRight: 10 }}>
            <Text style={[styles.sectionTitle, { marginBottom: 2 }]}>AI &amp; Translation</Text>
            <Text style={styles.toggleSub}>
              {connMode === 'builtin' ? 'Private device vault · Smart rotation' : 'Custom Server · Smart rotation'}
            </Text>
          </View>
          <PrimaryButton label="Add Key" icon="add" compact onPress={() => openAddModal()} />
        </View>
      ) : (
        <SafeAreaView edges={['top']} style={{ backgroundColor: colors.bg }}>
          <ScreenHeaderBar
            title="AI & Translation"
            subtitle={connMode === 'builtin' ? 'Private device vault · Smart rotation' : 'Custom Server · Smart rotation'}
            onBack={() => navigation.goBack()}
            right={
              <PrimaryButton label="Add Key" icon="add" compact onPress={() => openAddModal()} />
            }
          />
        </SafeAreaView>
      )}

      <ScrollView contentContainerStyle={[styles.scroll, embedded && { paddingTop: 4, paddingHorizontal: 0 }]}>
        {/* Honest storage note matching active connection mode */}
        <View style={styles.secBanner}>
          <Ionicons name="shield-checkmark" size={18} color={colors.mintDeep} />
          <Text style={styles.secText}>
            {connMode === 'builtin'
              ? 'Built-in Mode: Your API keys are stored safely inside this phone’s private vault, always masked in the app, and never shared.'
              : `Custom Server (${getApiBaseUrl()}): Your API keys are stored safely on your server and always masked in the app.`}
          </Text>
        </View>

        {/* Translation Mode Selector (Modes A / B / C) */}
        <Text style={styles.sectionTitle}>Translation Mode</Text>
        <View style={styles.modeGrid}>
          {(
            [
              { id: 'auto', title: 'Automatic', sub: 'Cache → Keys → Local', icon: 'sparkles' },
              { id: 'my_keys', title: 'My API Keys', sub: 'Cloud keys only', icon: 'key' },
              { id: 'local', title: 'Free Local', sub: 'Offline engine', icon: 'hardware-chip' },
            ] as Array<{ id: TranslationMode; title: string; sub: string; icon: any }>
          ).map((m) => {
            const active = prefs?.translation_mode === m.id;
            return (
              <TouchableOpacity
                key={m.id}
                onPress={() => updatePref({ translation_mode: m.id })}
                style={[styles.modeCard, active && styles.modeCardActive]}
              >
                <Ionicons
                  name={m.icon}
                  size={20}
                  color={active ? colors.primaryDeep : colors.inkMuted}
                />
                <Text style={[styles.modeCardTitle, active && { color: colors.primaryDeep }]}>
                  {m.title}
                </Text>
                <Text style={styles.modeCardSub}>{m.sub}</Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* Rotation & Quota Compliance Settings */}
        {prefs ? (
          <CardSurface style={{ marginBottom: spacing.xl }}>
            <Text style={styles.cardHeading}>Preferred Provider</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: 12 }}>
              {providers.map((p) => (
                <PillChip
                  key={p.id}
                  label={p.display_name}
                  active={prefs.preferred_provider === p.id}
                  onPress={() => updatePref({ preferred_provider: p.id })}
                />
              ))}
            </View>

            <View style={styles.toggleRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.toggleLabel}>Intelligent Key Rotation</Text>
                <Text style={styles.toggleSub}>Try next eligible key/provider on temporary 429/5xx</Text>
              </View>
              <Switch
                value={prefs.rotation_enabled}
                onValueChange={(v) => updatePref({ rotation_enabled: v })}
                trackColor={{ true: colors.primaryMuted }}
                thumbColor={prefs.rotation_enabled ? colors.primary : colors.white}
              />
            </View>

            <View style={styles.toggleRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.toggleLabel}>Respect Project Quota Groups</Text>
                <Text style={styles.toggleSub}>Pause keys sharing an exhausted project quota</Text>
              </View>
              <Switch
                value={prefs.respect_quota_groups}
                onValueChange={(v) => updatePref({ respect_quota_groups: v })}
                trackColor={{ true: colors.primaryMuted }}
                thumbColor={prefs.respect_quota_groups ? colors.primary : colors.white}
              />
            </View>

            <View style={[styles.toggleRow, { borderBottomWidth: 0 }]}>
              <View style={{ flex: 1 }}>
                <Text style={styles.toggleLabel}>Allow Local Offline Fallback</Text>
                <Text style={styles.toggleSub}>
                  {localFallbackReady
                    ? 'Offline OCR & translation packs are ready on your server'
                    : 'Unavailable right now — requires a Custom Server with offline packs'}
                </Text>
              </View>
              <Switch
                value={prefs.allow_local_fallback}
                onValueChange={(v) => updatePref({ allow_local_fallback: v })}
                trackColor={{ true: colors.primaryMuted }}
                thumbColor={prefs.allow_local_fallback ? colors.primary : colors.white}
              />
            </View>
          </CardSurface>
        ) : null}

        {/* API Keys Section */}
        <View style={styles.rowBetween}>
          <Text style={styles.sectionTitle}>Your API Keys ({keys.length})</Text>
          <TouchableOpacity
            onPress={() =>
              onOpenLocalModels
                ? onOpenLocalModels()
                : navigation.navigate('Profile', { section: 'local-models' })
            }
          >
            <Text style={styles.linkText}>Local Models →</Text>
          </TouchableOpacity>
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }}>
          <PillChip
            label={`All (${keys.length})`}
            active={selectedProvFilter === 'all'}
            onPress={() => setSelectedProvFilter('all')}
          />
          {providers.map((p) => (
            <PillChip
              key={p.id}
              label={`${p.display_name} (${countFor(p.id)})`}
              active={selectedProvFilter === p.id}
              onPress={() => setSelectedProvFilter(p.id)}
            />
          ))}
        </ScrollView>

        {visibleKeys.length === 0 ? (
          <CardSurface style={{ alignItems: 'center', paddingVertical: 28 }}>
            <Ionicons name="key-outline" size={34} color={colors.primaryMuted} />
            <Text style={styles.emptyTitle}>No API keys configured yet</Text>
            <Text style={styles.emptySub}>
              Add your Google Gemini, OpenRouter, or Groq key to translate comic pages with high-quality AI dialogue.
            </Text>
            <PrimaryButton
              label="Add First API Key"
              icon="add"
              compact
              onPress={() => openAddModal()}
              style={{ marginTop: 14 }}
            />
          </CardSurface>
        ) : (
          visibleKeys.map((item) => (
            <CardSurface key={item.id} style={styles.keyCard}>
              <View style={styles.rowBetween}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <ProviderBadge provider={item.provider} />
                  <Text style={styles.priorityBadge}>P{item.priority}</Text>
                </View>
                <StatusBadge status={item.status} />
              </View>

              <Text style={styles.keyName}>{item.key_name}</Text>
              <Text style={styles.maskedKey}>{item.masked_key}</Text>

              {item.project_group_label ? (
                <Text style={styles.groupMeta}>
                  Quota group: {item.project_group_label} ({item.quota_group_status})
                </Text>
              ) : null}
              <Text style={styles.usageMeta}>
                {item.requests_count} req · {item.success_count} ok · {item.failure_count} err
                {item.last_used_at ? ` · Used ${item.last_used_at.slice(0, 10)}` : ''}
              </Text>
              {item.last_error ? (
                <Text style={styles.keyErr} numberOfLines={2}>
                  {item.last_error}
                </Text>
              ) : null}

              <View style={styles.keyActions}>
                <TouchableOpacity onPress={() => movePriority(item, -1)} style={styles.iconBtn}>
                  <Ionicons name="arrow-up" size={16} color={colors.primaryDeep} />
                </TouchableOpacity>
                <TouchableOpacity onPress={() => movePriority(item, 1)} style={styles.iconBtn}>
                  <Ionicons name="arrow-down" size={16} color={colors.primaryDeep} />
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => handleTestSaved(item.id)}
                  disabled={testingKeyId === item.id}
                  style={styles.textActionBtn}
                >
                  {testingKeyId === item.id ? (
                    <ActivityIndicator size="small" color={colors.primaryDeep} />
                  ) : (
                    <Text style={styles.textAction}>Test</Text>
                  )}
                </TouchableOpacity>
                <TouchableOpacity onPress={() => openEditModal(item)} style={styles.textActionBtn}>
                  <Text style={styles.textAction}>Edit</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => handleDeleteKey(item)} style={styles.iconBtnDanger}>
                  <Ionicons name="trash-outline" size={16} color={colors.danger} />
                </TouchableOpacity>
                <Switch
                  value={item.is_enabled}
                  onValueChange={() => handleToggleKey(item)}
                  trackColor={{ true: colors.mint, false: colors.border }}
                  thumbColor={colors.white}
                />
              </View>
            </CardSurface>
          ))
        )}

        {/* Provider Catalog & Model Notes */}
        <Text style={[styles.sectionTitle, { marginTop: spacing.xl }]}>Providers</Text>
        {providers.map((p) => (
          <CardSurface key={p.id} style={{ marginBottom: 12 }}>
            <View style={styles.rowBetween}>
              <ProviderBadge provider={p.id} />
              <Text style={styles.usageMeta}>
                {p.active_key_count}/{p.key_count} active
              </Text>
            </View>
            <Text style={styles.provDesc}>{p.description}</Text>
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
              <PrimaryButton
                label={`Add ${p.display_name.split(' ')[0]} Key`}
                compact
                variant="soft"
                icon="add"
                onPress={() => openAddModal(p.id)}
              />
              <PrimaryButton
                label="Models"
                compact
                variant="outline"
                onPress={() => {
                  loadModels(p.id);
                  showToast(`Loaded models for ${p.display_name}.`, 'info');
                }}
              />
            </View>
            {modelsByProvider[p.id] ? (
              <View style={{ marginTop: 10 }}>
                {modelsByProvider[p.id].slice(0, 4).map((m) => (
                  <Text key={m.id} style={styles.modelItem}>
                    • {m.display_name} {m.is_recommended ? '(Recommended)' : ''}
                  </Text>
                ))}
              </View>
            ) : null}
          </CardSurface>
        ))}
      </ScrollView>

      {/* Add / Edit API Key Modal */}
      <Modal visible={modalOpen} transparent animationType="slide" onRequestClose={() => setModalOpen(false)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.rowBetween}>
              <Text style={styles.modalTitle}>
                {editingKey ? 'Edit API Key' : 'Add AI API Key'}
              </Text>
              <TouchableOpacity onPress={() => setModalOpen(false)}>
                <Ionicons name="close-circle" size={26} color={colors.inkMuted} />
              </TouchableOpacity>
            </View>

            <ScrollView style={{ maxHeight: 480 }}>
              {!editingKey ? (
                <>
                  <Text style={styles.label}>Provider</Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: 8 }}>
                    {providers.map((p) => (
                      <PillChip
                        key={p.id}
                        label={p.display_name}
                        active={formProvider === p.id}
                        onPress={() => {
                          setFormProvider(p.id);
                          loadModels(p.id);
                        }}
                      />
                    ))}
                  </View>
                </>
              ) : null}

              <Text style={styles.label}>Custom Key Name</Text>
              <TextInput
                value={formName}
                onChangeText={setFormName}
                placeholder="e.g. Gemini Personal 1"
                placeholderTextColor={colors.inkSubtle}
                style={styles.input}
              />

              <Text style={styles.label}>
                {editingKey ? 'Replace API Key (leave blank to keep existing)' : 'API Key'}
              </Text>
              <TextInput
                value={formApiKey}
                onChangeText={setFormApiKey}
                placeholder={formProvider === 'gemini' ? 'AIza...' : formProvider === 'openrouter' ? 'sk-or-v1-...' : 'gsk_...'}
                autoCapitalize="none"
                secureTextEntry
                placeholderTextColor={colors.inkSubtle}
                style={styles.input}
              />

              <Text style={styles.label}>Quota / Project Group Label (optional)</Text>
              <TextInput
                value={formGroup}
                onChangeText={setFormGroup}
                placeholder="e.g. GCP Project A (groups shared quotas)"
                placeholderTextColor={colors.inkSubtle}
                style={styles.input}
              />

              <Text style={styles.label}>Preferred Model</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 10 }}>
                <PillChip
                  label="Auto (Recommended)"
                  active={formModel === 'auto'}
                  onPress={() => setFormModel('auto')}
                />
                {(modelsByProvider[formProvider] || []).slice(0, 6).map((m) => (
                  <PillChip
                    key={m.id}
                    label={m.id}
                    active={formModel === m.id}
                    onPress={() => setFormModel(m.id)}
                  />
                ))}
              </ScrollView>

              <View style={styles.toggleRow}>
                <Text style={styles.toggleLabel}>Enable this key</Text>
                <Switch
                  value={formEnabled}
                  onValueChange={setFormEnabled}
                  trackColor={{ true: colors.mint, false: colors.border }}
                />
              </View>

              {testFeedback ? (
                <View
                  style={[
                    styles.testBox,
                    { backgroundColor: testFeedback.ok ? colors.mintSoft : colors.dangerSoft },
                  ]}
                >
                  <Ionicons
                    name={testFeedback.ok ? 'checkmark-circle' : 'alert-circle'}
                    size={16}
                    color={testFeedback.ok ? colors.mintDeep : colors.danger}
                  />
                  <Text
                    style={{
                      flex: 1,
                      fontSize: 12.5,
                      fontWeight: '700',
                      color: testFeedback.ok ? colors.mintDeep : colors.danger,
                    }}
                  >
                    {testFeedback.message}
                  </Text>
                </View>
              ) : null}

              <View style={{ flexDirection: 'row', gap: 10, marginTop: 16 }}>
                <PrimaryButton
                  label="Test Connection"
                  variant="outline"
                  loading={testingUnsaved}
                  onPress={handleTestUnsaved}
                  style={{ flex: 1 }}
                />
                <PrimaryButton
                  label={editingKey ? 'Save Changes' : 'Save Key'}
                  loading={saving}
                  onPress={handleSaveKey}
                  style={{ flex: 1 }}
                />
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  scroll: { padding: spacing.lg, paddingBottom: 48 },
  secBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.mintSoft,
    borderRadius: radius.md,
    padding: 12,
    marginBottom: spacing.lg,
  },
  secText: { flex: 1, fontSize: 12, color: colors.mintDeep, fontWeight: '700', lineHeight: 17 },
  sectionTitle: { fontSize: 17, fontWeight: '800', color: colors.ink, marginBottom: 10 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  linkText: { fontSize: 13, fontWeight: '800', color: colors.primary },
  modeGrid: { flexDirection: 'row', gap: 8, marginBottom: spacing.lg },
  modeCard: {
    flex: 1,
    backgroundColor: colors.white,
    borderRadius: radius.lg,
    padding: 12,
    borderWidth: 1.5,
    borderColor: colors.border,
    alignItems: 'center',
    ...shadows.soft,
  },
  modeCardActive: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.primary,
  },
  modeCardTitle: { fontSize: 12.5, fontWeight: '800', color: colors.ink, marginTop: 6 },
  modeCardSub: { fontSize: 10, color: colors.inkMuted, marginTop: 2, textAlign: 'center' },
  cardHeading: { fontSize: 13.5, fontWeight: '800', color: colors.ink, marginBottom: 8 },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
  },
  toggleLabel: { fontSize: 13.5, fontWeight: '700', color: colors.ink },
  toggleSub: { fontSize: 11, color: colors.inkMuted, marginTop: 1, paddingRight: 10 },
  keyCard: { marginBottom: 12 },
  priorityBadge: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.primaryDeep,
    backgroundColor: colors.primarySoft,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.pill,
  },
  keyName: { fontSize: 16, fontWeight: '800', color: colors.ink, marginTop: 8 },
  maskedKey: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.inkSecondary,
    fontFamily: 'monospace',
    marginTop: 2,
  },
  groupMeta: { fontSize: 11.5, fontWeight: '700', color: colors.primary, marginTop: 6 },
  usageMeta: { fontSize: 11.5, color: colors.inkMuted, marginTop: 4 },
  keyErr: { fontSize: 11.5, color: colors.danger, marginTop: 4, fontWeight: '600' },
  keyActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
  },
  iconBtn: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconBtnDanger: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: colors.dangerSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textActionBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: colors.surfaceMuted,
  },
  textAction: { fontSize: 12, fontWeight: '800', color: colors.primaryDeep },
  provDesc: { fontSize: 12.5, color: colors.inkMuted, marginTop: 6, lineHeight: 17 },
  modelItem: { fontSize: 11.5, color: colors.inkSecondary, marginTop: 2 },
  emptyTitle: { fontSize: 16, fontWeight: '800', color: colors.ink, marginTop: 8 },
  emptySub: { fontSize: 12.5, color: colors.inkMuted, textAlign: 'center', marginTop: 4, lineHeight: 18 },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(35,30,58,0.38)', justifyContent: 'flex-end' },
  modalSheet: {
    backgroundColor: colors.white,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    padding: spacing.xl,
  },
  modalTitle: { fontSize: 19, fontWeight: '900', color: colors.ink, marginBottom: 10 },
  label: { fontSize: 12, fontWeight: '700', color: colors.inkSecondary, marginTop: 10, marginBottom: 6 },
  input: {
    backgroundColor: colors.surfaceMuted,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 14,
    color: colors.ink,
    borderWidth: 1,
    borderColor: colors.border,
  },
  testBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: radius.md,
    marginTop: 12,
  },
});
