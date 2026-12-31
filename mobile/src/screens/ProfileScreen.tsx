import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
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
import { useFocusEffect, useNavigation, useRoute } from '@react-navigation/native';

import {
  api,
  getAllowInsecureHttp,
  getApiBaseUrl,
  getConnectionMode,
  isLocalHostUrl,
  setAllowInsecureHttp,
  setApiBaseUrl,
  setConnectionMode,
  toImageSource,
} from '../api/client';
import type { Comic } from '../api/types';
import { CardSurface, PrimaryButton } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import {
  checkForMobileUpdate,
  CURRENT_APP_VERSION,
  getAutoCheckEnabled,
  getInstalledVersion,
  setAutoCheckEnabled,
  triggerUpdateModal,
} from '../services/updater';
import { AVATAR_OPTIONS, getAvatarSource } from '../theme/assets';
import { colors, radius, shadows, spacing } from '../theme/tokens';
import { AISettingsScreen } from './AISettingsScreen';
import { LocalModelsScreen } from './LocalModelsScreen';

type SettingsSection = 'general' | 'ai-keys' | 'local-models';

export const ProfileScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const { user, signOut, updateLocalUser } = useAuth();
  const { showToast } = useToast();
  const [section, setSection] = useState<SettingsSection>(route.params?.section || 'general');

  useEffect(() => {
    if (route.params?.section) {
      setSection(route.params.section);
    }
  }, [route.params?.section]);
  const [bookmarks, setBookmarks] = useState<Comic[]>([]);
  const [editingServer, setEditingServer] = useState(false);
  const [connMode, setConnMode] = useState<'builtin' | 'remote'>(getConnectionMode());
  const [serverUrl, setServerUrl] = useState(getApiBaseUrl());
  const [allowHttp, setAllowHttp] = useState(getAllowInsecureHttp());
  const [serverHealthMsg, setServerHealthMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [testingHealth, setTestingHealth] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState(user?.display_name || '');
  const [autoCheckUpdates, setAutoCheckUpdates] = useState(true);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [appVersion, setAppVersion] = useState(CURRENT_APP_VERSION);

  const loadBookmarks = useCallback(async () => {
    try {
      const res = await api.listBookmarks();
      setBookmarks(res.bookmarks);
    } catch {
      // ignore
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadBookmarks();
    }, [loadBookmarks])
  );

  useEffect(() => {
    setServerUrl(getApiBaseUrl());
    getAutoCheckEnabled().then(setAutoCheckUpdates);
    getInstalledVersion().then(setAppVersion);
  }, []);

  const handleToggleAutoCheck = async (val: boolean) => {
    setAutoCheckUpdates(val);
    await setAutoCheckEnabled(val);
  };

  const handleCheckUpdates = async () => {
    setCheckingUpdate(true);
    try {
      const info = await checkForMobileUpdate();
      if (info.update_available && info.apk_url) {
        triggerUpdateModal(info);
      } else {
        showToast(`You're on the latest version (v${info.current_version}).`, 'success');
      }
    } catch (err: any) {
      showToast(err?.message || 'Could not check for updates right now.', 'error');
    } finally {
      setCheckingUpdate(false);
    }
  };

  const pickAvatar = async (avatarKey: string) => {
    try {
      const res = await api.updateProfile({ avatar_key: avatarKey });
      updateLocalUser(res.user);
      showToast('Avatar updated!', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Could not update avatar.', 'error');
    }
  };

  const saveServer = async () => {
    await setApiBaseUrl(serverUrl);
    setServerHealthMsg(null);
    showToast('Server URL saved.', 'success');
  };

  const testHealth = async () => {
    await setApiBaseUrl(serverUrl);
    setTestingHealth(true);
    const res = await api.checkServerHealth(serverUrl);
    setServerHealthMsg({ ok: res.ok, text: res.message });
    setTestingHealth(false);
    showToast(res.message, res.ok ? 'success' : 'error');
  };

  const saveDisplayName = async () => {
    if (!draftName.trim()) return;
    try {
      const res = await api.updateProfile({ display_name: draftName.trim() });
      updateLocalUser(res.user);
      setEditingName(false);
      showToast('Display name updated!', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Could not update display name.', 'error');
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      {/* Consolidated Settings Sub-Tabs */}
      <View style={{ paddingHorizontal: spacing.lg, paddingTop: spacing.md, paddingBottom: 8 }}>
        <Text style={[styles.sectionTitle, { fontSize: 22, marginBottom: 8 }]}>Settings</Text>
        <View style={{ flexDirection: 'row', backgroundColor: colors.surfaceMuted, borderRadius: radius.pill, padding: 4, gap: 4 }}>
          {(
            [
              { id: 'general', label: 'General' },
              { id: 'ai-keys', label: 'AI & Keys' },
              { id: 'local-models', label: 'Local Models' },
            ] as Array<{ id: SettingsSection; label: string }>
          ).map((t) => {
            const active = section === t.id;
            return (
              <TouchableOpacity
                key={t.id}
                onPress={() => setSection(t.id)}
                style={{
                  flex: 1,
                  paddingVertical: 8,
                  borderRadius: radius.pill,
                  backgroundColor: active ? colors.white : 'transparent',
                  alignItems: 'center',
                }}
              >
                <Text style={{ fontSize: 12, fontWeight: '800', color: active ? colors.primaryDeep : colors.inkMuted }}>
                  {t.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      {section === 'ai-keys' ? (
        <View style={{ flex: 1, paddingHorizontal: spacing.lg }}>
          <AISettingsScreen embedded onOpenLocalModels={() => setSection('local-models')} />
        </View>
      ) : section === 'local-models' ? (
        <View style={{ flex: 1, paddingHorizontal: spacing.lg }}>
          <LocalModelsScreen embedded onOpenGeneral={() => setSection('general')} />
        </View>
      ) : (
      <ScrollView contentContainerStyle={styles.scroll}>
        {/* Profile Header Card */}
        <CardSurface style={styles.profileCard}>
          <Image source={getAvatarSource(user?.avatar_key)} style={styles.avatar} />
          {editingName ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4 }}>
              <TextInput
                value={draftName}
                onChangeText={setDraftName}
                style={[styles.input, { minWidth: 160, paddingVertical: 6 }]}
              />
              <PrimaryButton label="Save" compact onPress={saveDisplayName} />
            </View>
          ) : (
            <TouchableOpacity
              onPress={() => {
                setDraftName(user?.display_name || '');
                setEditingName(true);
              }}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}
            >
              <Text style={styles.name}>{user?.display_name || 'Reader'}</Text>
              <Ionicons name="pencil" size={14} color={colors.primary} />
            </TouchableOpacity>
          )}
          <Text style={styles.email}>{user?.email}</Text>
          <View style={{ flexDirection: 'row', gap: 6, marginTop: 8 }}>
            <View style={styles.rolePill}>
              <Text style={styles.roleText}>{(user?.role || 'reader').toUpperCase()}</Text>
            </View>
            <View style={[styles.rolePill, { backgroundColor: colors.primarySoft }]}>
              <Text style={[styles.roleText, { color: colors.primaryDeep }]}>
                {connMode === 'builtin' ? 'LOCAL PROFILE' : 'SERVER ACCOUNT'}
              </Text>
            </View>
          </View>

          <Text style={styles.avatarLabel}>Choose Chibi Avatar</Text>
          <View style={styles.avatarRow}>
            {AVATAR_OPTIONS.map((a) => {
              const selected = user?.avatar_key === a.key;
              return (
                <TouchableOpacity
                  key={a.key}
                  onPress={() => pickAvatar(a.key)}
                  style={[styles.avatarChoice, selected && styles.avatarChoiceActive]}
                >
                  <Image source={a.source} style={styles.avatarMini} />
                </TouchableOpacity>
              );
            })}
          </View>
        </CardSurface>

        {/* Settings Menu — including Settings → AI & Translation */}
        <Text style={styles.sectionTitle}>Settings</Text>
        <CardSurface style={{ padding: 0, overflow: 'hidden', marginBottom: spacing.xl }}>
          <TouchableOpacity
            onPress={() => setSection('ai-keys')}
            style={styles.menuRow}
          >
            <View style={[styles.menuIcon, { backgroundColor: colors.primarySoft }]}>
              <Ionicons name="sparkles" size={18} color={colors.primaryDeep} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.menuTitle}>AI & Translation</Text>
              <Text style={styles.menuSub}>API keys, priorities, rotation & models</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.primaryMuted} />
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => setSection('local-models')}
            style={styles.menuRow}
          >
            <View style={[styles.menuIcon, { backgroundColor: colors.skySoft }]}>
              <Ionicons name="hardware-chip" size={18} color="#1E7CA2" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.menuTitle}>Local Offline Models</Text>
              <Text style={styles.menuSub}>PaddleOCR, Argos Translate & OPUS-MT</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.primaryMuted} />
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => setEditingServer((v) => !v)}
            style={styles.menuRow}
          >
            <View style={[styles.menuIcon, { backgroundColor: colors.mintSoft }]}>
              <Ionicons name="server" size={18} color={colors.mintDeep} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.menuTitle}>Connection Mode</Text>
              <Text style={styles.menuSub} numberOfLines={1}>
                {connMode === 'builtin' ? 'Built-in (No Server Needed)' : getApiBaseUrl()}
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.primaryMuted} />
          </TouchableOpacity>

          <View style={styles.menuRow}>
            <View style={[styles.menuIcon, { backgroundColor: colors.sakuraSoft }]}>
              <Ionicons name="notifications" size={18} color={colors.sakuraDeep} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.menuTitle}>Auto-Check Updates</Text>
              <Text style={styles.menuSub}>Silently check GitHub Releases on launch</Text>
            </View>
            <Switch
              value={autoCheckUpdates}
              onValueChange={handleToggleAutoCheck}
              trackColor={{ true: colors.primaryMuted, false: colors.border }}
              thumbColor={autoCheckUpdates ? colors.primary : colors.white}
            />
          </View>

          <TouchableOpacity
            onPress={handleCheckUpdates}
            disabled={checkingUpdate}
            style={[styles.menuRow, { borderBottomWidth: 0 }]}
          >
            <View style={[styles.menuIcon, { backgroundColor: colors.butterSoft }]}>
              <Ionicons name="cloud-download" size={18} color="#9E6E0B" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.menuTitle}>Check for Updates</Text>
              <Text style={styles.menuSub}>Current version: v{appVersion}</Text>
            </View>
            {checkingUpdate ? (
              <ActivityIndicator size="small" color={colors.primary} />
            ) : (
              <Ionicons name="chevron-forward" size={18} color={colors.primaryMuted} />
            )}
          </TouchableOpacity>
        </CardSurface>

        {editingServer ? (
          <CardSurface style={{ marginBottom: spacing.xl }}>
            <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }}>
              <PrimaryButton
                label="Built-in"
                compact
                variant={connMode === 'builtin' ? 'primary' : 'soft'}
                onPress={async () => {
                  setConnMode('builtin');
                  await setConnectionMode('builtin');
                  showToast('Switched to Built-in mode!', 'success');
                }}
                style={{ flex: 1 }}
              />
              <PrimaryButton
                label="Custom Server"
                compact
                variant={connMode === 'remote' ? 'primary' : 'soft'}
                onPress={async () => {
                  setConnMode('remote');
                  await setConnectionMode('remote');
                }}
                style={{ flex: 1 }}
              />
            </View>
            {connMode === 'remote' ? (
              <>
                <TextInput
                  value={serverUrl}
                  onChangeText={setServerUrl}
                  autoCapitalize="none"
                  placeholder="https://your-kawaiitoon-server.example"
                  placeholderTextColor={colors.inkSubtle}
                  style={styles.input}
                />
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 10 }}>
                  <Text style={styles.menuSub}>Allow plain HTTP for remote hosts</Text>
                  <Switch
                    value={allowHttp}
                    onValueChange={async (v) => {
                      setAllowHttp(v);
                      await setAllowInsecureHttp(v);
                    }}
                    trackColor={{ true: colors.primaryMuted, false: colors.border }}
                    thumbColor={allowHttp ? colors.primary : colors.white}
                  />
                </View>
                {serverUrl.startsWith('http://') && !isLocalHostUrl(serverUrl) && !allowHttp ? (
                  <Text style={{ fontSize: 11, color: colors.danger, fontWeight: '700', marginTop: 6 }}>
                    Plain HTTP to remote servers is blocked until you switch to HTTPS or enable the override above.
                  </Text>
                ) : null}
                <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
                  <PrimaryButton label="Save URL" compact variant="soft" onPress={saveServer} style={{ flex: 1 }} />
                  <PrimaryButton label="Test Health" compact loading={testingHealth} onPress={testHealth} style={{ flex: 1 }} />
                </View>
                {serverHealthMsg ? (
                  <Text style={{ fontSize: 11.5, fontWeight: '700', marginTop: 8, color: serverHealthMsg.ok ? colors.mintDeep : colors.danger }}>
                    {serverHealthMsg.text}
                  </Text>
                ) : null}
              </>
            ) : null}
          </CardSurface>
        ) : null}

        {/* Bookmarks */}
        <Text style={styles.sectionTitle}>Bookmarked Comics ({bookmarks.length})</Text>
        {bookmarks.length === 0 ? (
          <CardSurface style={{ alignItems: 'center', marginBottom: spacing.xl }}>
            <Text style={styles.menuSub}>Bookmark any comic to see it here.</Text>
          </CardSurface>
        ) : (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: spacing.xl }}>
            {bookmarks.map((c) => (
              <TouchableOpacity
                key={c.id}
                onPress={() => navigation.navigate('ComicDetail', { comicId: c.id })}
                style={styles.bmCard}
              >
                <Image
                  source={toImageSource(c.cover_url)}
                  style={styles.bmImg}
                  resizeMode="cover"
                />
                <Text style={styles.bmTitle} numberOfLines={1}>
                  {c.title}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        )}

        <PrimaryButton label="Sign Out" variant="outline" icon="log-out-outline" onPress={signOut} />
      </ScrollView>
      )}
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  scroll: { padding: spacing.lg, paddingBottom: 100 },
  profileCard: { alignItems: 'center', marginBottom: spacing.xl },
  avatar: {
    width: 86,
    height: 86,
    borderRadius: 43,
    borderWidth: 3,
    borderColor: colors.primarySoft,
    marginBottom: 10,
  },
  name: { fontSize: 22, fontWeight: '900', color: colors.ink },
  email: { fontSize: 12.5, color: colors.inkMuted, marginTop: 2 },
  rolePill: {
    marginTop: 8,
    backgroundColor: colors.sakuraSoft,
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
  roleText: { fontSize: 10.5, fontWeight: '800', color: colors.sakuraDeep },
  avatarLabel: { fontSize: 12, fontWeight: '700', color: colors.inkSecondary, marginTop: 16, marginBottom: 8 },
  avatarRow: { flexDirection: 'row', gap: 10 },
  avatarChoice: {
    padding: 3,
    borderRadius: 26,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  avatarChoiceActive: { borderColor: colors.primary },
  avatarMini: { width: 44, height: 44, borderRadius: 22 },
  sectionTitle: { fontSize: 17, fontWeight: '800', color: colors.ink, marginBottom: 10 },
  menuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
  },
  menuIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  menuTitle: { fontSize: 14.5, fontWeight: '800', color: colors.ink },
  menuSub: { fontSize: 11.5, color: colors.inkMuted, marginTop: 1 },
  input: {
    backgroundColor: colors.surfaceMuted,
    borderRadius: radius.md,
    padding: 11,
    fontSize: 14,
    color: colors.ink,
    borderWidth: 1,
    borderColor: colors.border,
  },
  bmCard: {
    width: 110,
    marginRight: 10,
    backgroundColor: colors.white,
    borderRadius: radius.md,
    padding: 6,
    borderWidth: 1,
    borderColor: colors.border,
    ...shadows.soft,
  },
  bmImg: { width: '100%', height: 120, borderRadius: 10 },
  bmTitle: { fontSize: 12, fontWeight: '700', color: colors.ink, marginTop: 6 },
});
