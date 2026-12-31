import React, { useState } from 'react';
import {
  Image,
  ImageBackground,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import {
  getApiBaseUrl,
  getConnectionMode,
  setApiBaseUrl,
  setConnectionMode,
} from '../api/client';
import { PrimaryButton } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { LocalImages } from '../theme/assets';
import { colors, radius, shadows, spacing } from '../theme/tokens';

export const AuthScreen: React.FC = () => {
  const { signIn, signUp } = useAuth();
  const { showToast } = useToast();

  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('demo@kawaiitoon.app');
  const [password, setPassword] = useState('kawaii1234');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [loading, setLoading] = useState(false);
  const [showServer, setShowServer] = useState(false);
  const [connMode, setConnMode] = useState<'builtin' | 'remote'>(getConnectionMode());
  const [serverUrl, setServerUrl] = useState(getApiBaseUrl());

  const handleSubmit = async () => {
    setLoading(true);
    try {
      await setConnectionMode(connMode);
      if (connMode === 'remote' && serverUrl.trim()) {
        await setApiBaseUrl(serverUrl);
      }
      if (mode === 'login') {
        await signIn(email.trim(), password);
        showToast('Welcome back to KawaiiToon!', 'success');
      } else {
        await signUp({
          email: email.trim(),
          username: username.trim(),
          display_name: displayName.trim() || username.trim(),
          password,
        });
        showToast('Account created! Bring your own AI keys anytime.', 'success');
      }
    } catch (err: any) {
      showToast(err?.message || 'Sign in failed.', 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleDemo = async () => {
    setEmail('demo@kawaiitoon.app');
    setPassword('kawaii1234');
    setLoading(true);
    try {
      await signIn('demo@kawaiitoon.app', 'kawaii1234');
      showToast('Signed in as Demo Reader Miku!', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Could not reach backend server.', 'error');
    } finally {
      setLoading(false);
    }
  };

  return (
    <ImageBackground source={LocalImages.bgPastelClouds} style={styles.bg} resizeMode="cover">
      <SafeAreaView style={{ flex: 1 }}>
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
            <View style={styles.heroWrap}>
              <Image source={LocalImages.appIconCat} style={styles.logo} />
              <Text style={styles.brand}>KawaiiToon</Text>
              <Text style={styles.tagline}>
                Read manga, manhwa & manhua with your own AI translation keys
              </Text>
            </View>

            <View style={styles.card}>
              <View style={styles.switchRow}>
                <TouchableOpacity
                  style={[styles.tab, mode === 'login' && styles.tabActive]}
                  onPress={() => setMode('login')}
                >
                  <Text style={[styles.tabText, mode === 'login' && styles.tabTextActive]}>
                    Sign In
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.tab, mode === 'register' && styles.tabActive]}
                  onPress={() => setMode('register')}
                >
                  <Text style={[styles.tabText, mode === 'register' && styles.tabTextActive]}>
                    Create Account
                  </Text>
                </TouchableOpacity>
              </View>

              {mode === 'register' ? (
                <>
                  <Text style={styles.label}>Display Name</Text>
                  <TextInput
                    value={displayName}
                    onChangeText={setDisplayName}
                    placeholder="Sakura Reader"
                    placeholderTextColor={colors.inkSubtle}
                    style={styles.input}
                  />
                  <Text style={styles.label}>Username</Text>
                  <TextInput
                    value={username}
                    onChangeText={setUsername}
                    placeholder="sakura_fan"
                    autoCapitalize="none"
                    placeholderTextColor={colors.inkSubtle}
                    style={styles.input}
                  />
                </>
              ) : null}

              <Text style={styles.label}>Email</Text>
              <TextInput
                value={email}
                onChangeText={setEmail}
                placeholder="you@example.com"
                autoCapitalize="none"
                keyboardType="email-address"
                placeholderTextColor={colors.inkSubtle}
                style={styles.input}
              />

              <Text style={styles.label}>Password</Text>
              <TextInput
                value={password}
                onChangeText={setPassword}
                placeholder="Minimum 6 characters"
                secureTextEntry
                placeholderTextColor={colors.inkSubtle}
                style={styles.input}
              />

              <PrimaryButton
                label={mode === 'login' ? 'Sign In' : 'Create Account'}
                onPress={handleSubmit}
                loading={loading}
                icon={mode === 'login' ? 'sparkles' : 'person-add'}
                style={{ marginTop: spacing.lg }}
              />

              <PrimaryButton
                label="Try Demo Account (Miku)"
                onPress={handleDemo}
                variant="soft"
                compact
                icon="heart"
                style={{ marginTop: spacing.sm }}
              />

              <TouchableOpacity
                onPress={() => setShowServer((v) => !v)}
                style={styles.serverToggle}
              >
                <Ionicons name="server-outline" size={14} color={colors.inkMuted} />
                <Text style={styles.serverToggleText}>
                  {showServer
                    ? 'Hide Connection Options'
                    : connMode === 'builtin'
                    ? 'Mode: Built-in (No Server Needed)'
                    : 'Mode: Custom Server URL'}
                </Text>
              </TouchableOpacity>

              {showServer ? (
                <View style={{ marginTop: spacing.sm }}>
                  <View style={styles.switchRow}>
                    <TouchableOpacity
                      style={[styles.tab, connMode === 'builtin' && styles.tabActive]}
                      onPress={async () => {
                        setConnMode('builtin');
                        await setConnectionMode('builtin');
                      }}
                    >
                      <Text style={[styles.tabText, connMode === 'builtin' && styles.tabTextActive]}>
                        Built-in
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.tab, connMode === 'remote' && styles.tabActive]}
                      onPress={async () => {
                        setConnMode('remote');
                        await setConnectionMode('remote');
                      }}
                    >
                      <Text style={[styles.tabText, connMode === 'remote' && styles.tabTextActive]}>
                        Custom Server
                      </Text>
                    </TouchableOpacity>
                  </View>
                  {connMode === 'remote' ? (
                    <>
                      <TextInput
                        value={serverUrl}
                        onChangeText={setServerUrl}
                        autoCapitalize="none"
                        placeholder="http://localhost:8000"
                        placeholderTextColor={colors.inkSubtle}
                        style={styles.input}
                      />
                      <Text style={styles.serverHint}>
                        On a physical phone, use your computer's LAN IP (e.g. http://192.168.1.5:8000).
                      </Text>
                    </>
                  ) : null}
                </View>
              ) : null}
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </ImageBackground>
  );
};

const styles = StyleSheet.create({
  bg: { flex: 1 },
  scroll: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: spacing.xl,
  },
  heroWrap: {
    alignItems: 'center',
    marginBottom: spacing.xl,
  },
  logo: {
    width: 96,
    height: 96,
    borderRadius: 26,
    marginBottom: spacing.md,
    ...shadows.floating,
  },
  brand: {
    fontSize: 30,
    fontWeight: '900',
    color: colors.ink,
    letterSpacing: -0.6,
  },
  tagline: {
    fontSize: 13.5,
    color: colors.inkSecondary,
    textAlign: 'center',
    marginTop: 6,
    maxWidth: 290,
    lineHeight: 19,
  },
  card: {
    backgroundColor: 'rgba(255,255,255,0.95)',
    borderRadius: radius.xl,
    padding: spacing.xl,
    borderWidth: 1,
    borderColor: colors.border,
    ...shadows.floating,
  },
  switchRow: {
    flexDirection: 'row',
    backgroundColor: colors.surfaceMuted,
    borderRadius: radius.pill,
    padding: 4,
    marginBottom: spacing.lg,
  },
  tab: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: radius.pill,
    alignItems: 'center',
  },
  tabActive: {
    backgroundColor: colors.white,
    ...shadows.soft,
  },
  tabText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.inkMuted,
  },
  tabTextActive: {
    color: colors.primaryDeep,
  },
  label: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.inkSecondary,
    marginBottom: 6,
    marginTop: 10,
  },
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
  serverToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: spacing.lg,
  },
  serverToggleText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.inkMuted,
  },
  serverHint: {
    fontSize: 11,
    color: colors.inkMuted,
    marginTop: 5,
    lineHeight: 15,
  },
});
