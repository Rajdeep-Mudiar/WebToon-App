import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Animated,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import {
  cancelNativeApkDownload,
  checkForMobileUpdate,
  formatBytes,
  getAutoCheckEnabled,
  getSkipApkWarning,
  hasNativeApkInstaller,
  installDownloadedApk,
  MobileUpdateInfo,
  onOpenUpdateModal,
  openExternalUrl,
  setSkipApkWarning,
  startNativeApkDownload,
  subscribeUpdateProgress,
} from '../services/updater';
import { colors, radius, shadows, spacing } from '../theme/tokens';
import { useToast } from '../context/ToastContext';

type Phase = 'idle' | 'downloading' | 'installing' | 'permission_required' | 'error';

export const UpdateModal: React.FC = () => {
  const { showToast } = useToast();
  const [update, setUpdate] = useState<MobileUpdateInfo | null>(null);
  const [visible, setVisible] = useState(false);
  const [warningVisible, setWarningVisible] = useState(false);
  const [dontShowAgain, setDontShowAgain] = useState(false);

  const [phase, setPhase] = useState<Phase>('idle');
  const [progress, setProgress] = useState(0);
  const [downloadedBytes, setDownloadedBytes] = useState(0);
  const [totalBytes, setTotalBytes] = useState(-1);
  const [statusMessage, setStatusMessage] = useState('');

  const pulseAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, { toValue: 1, duration: 900, useNativeDriver: false }),
        Animated.timing(pulseAnim, { toValue: 0, duration: 900, useNativeDriver: false }),
      ])
    );
    if (phase === 'downloading') loop.start();
    return () => loop.stop();
  }, [phase, pulseAnim]);

  // Listen to native Android download progress events
  useEffect(() => {
    return subscribeUpdateProgress((payload) => {
      if (!payload) return;
      if (payload.state === 'downloading') {
        setPhase('downloading');
        setProgress(typeof payload.progress === 'number' ? payload.progress : -1);
        setDownloadedBytes(payload.downloaded ?? 0);
        setTotalBytes(payload.total ?? -1);
        setStatusMessage('');
      } else if (payload.state === 'ready' || payload.state === 'installing') {
        setPhase('installing');
        setProgress(100);
        setStatusMessage('Opening Android installer…');
      } else if (payload.state === 'permission_required') {
        setPhase('permission_required');
        setStatusMessage(
          payload.message || "Allow 'Install unknown apps' for KawaiiToon, then tap Install Now."
        );
      } else if (payload.state === 'cancelled') {
        setPhase('idle');
        setProgress(0);
        setDownloadedBytes(0);
        setStatusMessage('');
      } else if (payload.state === 'error') {
        setPhase('error');
        setStatusMessage(payload.message || 'Download failed. Please try again.');
      }
    });
  }, []);

  // Listen for manual "Check for Updates" triggers from Settings
  useEffect(() => {
    return onOpenUpdateModal((info) => {
      if (!info.apk_url) return;
      setUpdate(info);
      setPhase('idle');
      setProgress(0);
      setStatusMessage('');
      setVisible(true);
    });
  }, []);

  // Silent startup check (respects user toggle in Profile → Settings)
  useEffect(() => {
    if (Platform.OS === 'web') return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const autoCheck = await getAutoCheckEnabled();
        if (!autoCheck) return;
        const info = await checkForMobileUpdate();
        if (!cancelled && info.update_available && info.apk_url) {
          setUpdate(info);
          setPhase('idle');
          setVisible(true);
        }
      } catch {
        // Offline or no published APK yet — stay silent
      }
    }, 3000);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, []);

  const beginDownload = useCallback(() => {
    if (!update?.apk_url) return;
    if (hasNativeApkInstaller()) {
      setPhase('downloading');
      setProgress(0);
      setDownloadedBytes(0);
      setTotalBytes(-1);
      setStatusMessage('');
      startNativeApkDownload(update.apk_url);
    } else {
      openExternalUrl(update.apk_url);
      showToast('Opening APK download in browser…', 'info');
    }
  }, [showToast, update?.apk_url]);

  const handleDownloadPress = async () => {
    const skip = await getSkipApkWarning();
    if (skip) {
      beginDownload();
    } else {
      setDontShowAgain(false);
      setWarningVisible(true);
    }
  };

  const handleConfirmWarning = async () => {
    if (dontShowAgain) {
      await setSkipApkWarning(true);
    }
    setWarningVisible(false);
    beginDownload();
  };

  const handleCancel = () => {
    if (phase === 'downloading') {
      cancelNativeApkDownload();
      setPhase('idle');
      setProgress(0);
      return;
    }
    setWarningVisible(false);
    setVisible(false);
  };

  if (!update || !update.apk_url) return null;

  const pct = progress >= 0 ? Math.max(0, Math.min(100, progress)) : 45;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={handleCancel}
    >
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          {/* Header */}
          <View style={styles.headerRow}>
            <View style={styles.iconBox}>
              <Ionicons name="sparkles" size={22} color={colors.primaryDeep} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>Update available!</Text>
              <Text style={styles.latestVer}>Latest version : v{update.latest_version}</Text>
              <Text style={styles.currentVer}>Current version : v{update.current_version}</Text>
            </View>
            {phase !== 'downloading' ? (
              <TouchableOpacity
                onPress={() => setVisible(false)}
                style={styles.closeBtn}
                accessibilityLabel="Close update dialog"
              >
                <Ionicons name="close" size={18} color={colors.inkSecondary} />
              </TouchableOpacity>
            ) : null}
          </View>

          {/* Release Notes */}
          <ScrollView style={styles.notesBox} contentContainerStyle={{ padding: spacing.md }}>
            <Text style={styles.notesHeading}>What&apos;s new!</Text>
            <Text style={styles.notesText}>
              {update.release_notes?.trim()
                ? update.release_notes.trim()
                : `KawaiiToon v${update.latest_version} is ready with the latest improvements and fixes.`}
            </Text>
          </ScrollView>

          {/* Progress / Status */}
          {phase === 'downloading' ? (
            <View style={styles.progressWrap}>
              <View style={styles.track}>
                <Animated.View
                  style={[
                    styles.fill,
                    {
                      width: `${pct}%`,
                      opacity: pulseAnim.interpolate({ inputRange: [0, 1], outputRange: [0.85, 1] }),
                    },
                  ]}
                />
              </View>
              <View style={styles.progressLabels}>
                <Text style={styles.progressText}>Downloading update…</Text>
                <Text style={styles.progressText}>
                  {progress >= 0 ? `${progress}%` : ''}
                  {totalBytes > 0
                    ? ` · ${formatBytes(downloadedBytes)} / ${formatBytes(totalBytes)}`
                    : downloadedBytes > 0
                    ? ` · ${formatBytes(downloadedBytes)}`
                    : ''}
                </Text>
              </View>
            </View>
          ) : null}

          {phase === 'installing' ? (
            <View style={[styles.statusBox, { backgroundColor: colors.mintSoft }]}>
              <Ionicons name="shield-checkmark" size={17} color={colors.mintDeep} />
              <Text style={[styles.statusText, { color: colors.mintDeep }]}>
                {statusMessage || 'Ready! Confirm "Update" in the Android dialog.'}
              </Text>
            </View>
          ) : null}

          {phase === 'permission_required' ? (
            <View style={[styles.statusBox, { backgroundColor: colors.butterSoft }]}>
              <Ionicons name="warning" size={17} color="#8A5E08" />
              <Text style={[styles.statusText, { color: '#8A5E08' }]}>{statusMessage}</Text>
            </View>
          ) : null}

          {phase === 'error' ? (
            <View style={[styles.statusBox, { backgroundColor: colors.dangerSoft }]}>
              <Ionicons name="alert-circle" size={17} color={colors.danger} />
              <Text style={[styles.statusText, { color: colors.danger }]}>{statusMessage}</Text>
            </View>
          ) : null}

          {phase === 'idle' ? (
            <Text style={styles.hint}>
              Tap Download to get the latest KawaiiToon APK directly from GitHub. All your local settings stay safe.
            </Text>
          ) : null}

          {/* Buttons */}
          <View style={styles.actions}>
            <TouchableOpacity onPress={handleCancel} style={[styles.btn, styles.btnSecondary]}>
              <Text style={styles.btnSecondaryText}>Cancel</Text>
            </TouchableOpacity>

            {phase === 'idle' ? (
              <TouchableOpacity onPress={handleDownloadPress} style={[styles.btn, styles.btnPrimary]}>
                <Ionicons name="cloud-download-outline" size={17} color={colors.white} />
                <Text style={styles.btnPrimaryText}>Download</Text>
              </TouchableOpacity>
            ) : null}

            {phase === 'permission_required' ? (
              <TouchableOpacity onPress={installDownloadedApk} style={[styles.btn, styles.btnPrimary]}>
                <Text style={styles.btnPrimaryText}>Install Now</Text>
              </TouchableOpacity>
            ) : null}

            {phase === 'installing' ? (
              <TouchableOpacity onPress={installDownloadedApk} style={[styles.btn, styles.btnPrimary]}>
                <Text style={styles.btnPrimaryText}>Open Installer</Text>
              </TouchableOpacity>
            ) : null}

            {phase === 'error' ? (
              <TouchableOpacity onPress={beginDownload} style={[styles.btn, styles.btnPrimary]}>
                <Text style={styles.btnPrimaryText}>Retry</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>
      </View>

      {/* Direct-GitHub Warning Overlay */}
      <Modal
        visible={warningVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setWarningVisible(false)}
      >
        <View style={styles.warnBackdrop}>
          <View style={styles.warnCard}>
            <View style={styles.warnHeader}>
              <View style={styles.warnIcon}>
                <Ionicons name="warning" size={18} color="#9A4828" />
              </View>
              <Text style={styles.warnTitle}>Warning</Text>
            </View>

            <Text style={styles.warnBody}>
              You&apos;re about to download updates directly from GitHub. Unlike updates from app stores, these are not reviewed for security. Do you want to continue?
            </Text>

            <TouchableOpacity
              onPress={() => setDontShowAgain((v) => !v)}
              style={styles.checkRow}
              activeOpacity={0.8}
            >
              <View style={[styles.checkbox, dontShowAgain && styles.checkboxChecked]}>
                {dontShowAgain ? <Ionicons name="checkmark" size={13} color={colors.white} /> : null}
              </View>
              <Text style={styles.checkLabel}>Do not show again</Text>
            </TouchableOpacity>

            <View style={styles.actions}>
              <TouchableOpacity
                onPress={() => setWarningVisible(false)}
                style={[styles.btn, styles.btnSecondary]}
              >
                <Text style={styles.btnSecondaryText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={handleConfirmWarning}
                style={[styles.btn, styles.btnPrimary]}
              >
                <Text style={styles.btnPrimaryText}>Download</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(35, 29, 54, 0.45)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: colors.bg,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    padding: spacing.xl,
    paddingBottom: 28,
    maxHeight: '84%',
    ...shadows.floating,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    marginBottom: spacing.md,
  },
  iconBox: {
    width: 46,
    height: 46,
    borderRadius: 15,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { fontSize: 21, fontWeight: '900', color: colors.ink },
  latestVer: { fontSize: 13, fontWeight: '800', color: colors.primaryDeep, marginTop: 2 },
  currentVer: { fontSize: 12, fontWeight: '600', color: colors.inkMuted },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  notesBox: {
    backgroundColor: colors.white,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    maxHeight: 200,
    marginBottom: spacing.md,
  },
  notesHeading: { fontSize: 13.5, fontWeight: '800', color: colors.ink, marginBottom: 6 },
  notesText: { fontSize: 13, color: colors.inkSecondary, lineHeight: 19 },
  progressWrap: { marginBottom: spacing.md },
  track: {
    height: 8,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySoft,
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
  },
  progressLabels: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 6,
  },
  progressText: { fontSize: 11.5, fontWeight: '700', color: colors.inkSecondary },
  statusBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: radius.md,
    marginBottom: spacing.md,
  },
  statusText: { flex: 1, fontSize: 12.5, fontWeight: '700', lineHeight: 17 },
  hint: {
    fontSize: 12,
    color: colors.inkMuted,
    lineHeight: 17,
    marginBottom: spacing.md,
    fontWeight: '600',
  },
  actions: { flexDirection: 'row', gap: 12, marginTop: 4 },
  btn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: radius.pill,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  btnPrimary: { backgroundColor: colors.primary, ...shadows.soft },
  btnPrimaryText: { color: colors.white, fontSize: 14, fontWeight: '800' },
  btnSecondary: {
    backgroundColor: colors.white,
    borderWidth: 1.5,
    borderColor: colors.border,
  },
  btnSecondaryText: { color: colors.inkSecondary, fontSize: 14, fontWeight: '700' },
  warnBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(35, 29, 54, 0.48)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  warnCard: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: colors.white,
    borderRadius: 24,
    padding: 22,
    gap: 14,
    ...shadows.floating,
  },
  warnHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  warnIcon: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: '#FCEBE3',
    alignItems: 'center',
    justifyContent: 'center',
  },
  warnTitle: { fontSize: 18, fontWeight: '900', color: colors.ink },
  warnBody: { fontSize: 13.5, color: colors.inkSecondary, lineHeight: 20, fontWeight: '600' },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  checkbox: {
    width: 20,
    height: 20,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: colors.primaryMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxChecked: { backgroundColor: colors.primary, borderColor: colors.primary },
  checkLabel: { fontSize: 13, fontWeight: '700', color: colors.ink },
});
