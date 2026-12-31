/**
 * GitHub Releases APK update checker & native Android installer bridge.
 * Scans all releases for `.apk` assets (compatible with independent `mobile-v*` tags
 * without breaking desktop `/releases/latest`).
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { Linking, NativeEventEmitter, NativeModules, Platform } from 'react-native';

export const CURRENT_APP_VERSION = '1.0.6';
export const GITHUB_REPO = 'Rajdeep-Mudiar/WebToon-App';

const AUTO_CHECK_KEY = 'kawaiitoon_auto_check_updates';
const SKIP_WARNING_KEY = 'kawaiitoon_skip_apk_warning';

export interface MobileUpdateInfo {
  current_version: string;
  latest_version: string;
  update_available: boolean;
  apk_url?: string | null;
  release_url?: string | null;
  release_notes?: string;
}

export interface UpdateProgressEvent {
  state: 'downloading' | 'ready' | 'installing' | 'permission_required' | 'cancelled' | 'error';
  progress?: number;
  downloaded?: number;
  total?: number;
  message?: string;
}

interface NativeApkUpdater {
  downloadAndInstallApk: (url: string) => void;
  cancelApkDownload: () => void;
  installDownloadedApk: () => void;
  openExternal: (url: string) => void;
  getAppVersion: () => Promise<string>;
}

const nativeUpdater: NativeApkUpdater | undefined =
  Platform.OS === 'android' ? NativeModules.ApkUpdater : undefined;

export function hasNativeApkInstaller(): boolean {
  return Boolean(nativeUpdater?.downloadAndInstallApk);
}

export function subscribeUpdateProgress(
  handler: (event: UpdateProgressEvent) => void
): () => void {
  if (!nativeUpdater) return () => {};
  const emitter = new NativeEventEmitter(NativeModules.ApkUpdater);
  const sub = emitter.addListener('ApkUpdateProgress', handler);
  return () => sub.remove();
}

export function startNativeApkDownload(url: string): void {
  if (nativeUpdater?.downloadAndInstallApk) {
    nativeUpdater.downloadAndInstallApk(url);
  } else {
    Linking.openURL(url).catch(() => {});
  }
}

export function cancelNativeApkDownload(): void {
  nativeUpdater?.cancelApkDownload?.();
}

export function installDownloadedApk(): void {
  nativeUpdater?.installDownloadedApk?.();
}

export function openExternalUrl(url: string): void {
  if (nativeUpdater?.openExternal) {
    nativeUpdater.openExternal(url);
  } else {
    Linking.openURL(url).catch(() => {});
  }
}

export async function getInstalledVersion(): Promise<string> {
  if (nativeUpdater?.getAppVersion) {
    try {
      const v = await nativeUpdater.getAppVersion();
      if (v) return v;
    } catch {
      // fall back
    }
  }
  return CURRENT_APP_VERSION;
}

export async function getAutoCheckEnabled(): Promise<boolean> {
  try {
    const val = await AsyncStorage.getItem(AUTO_CHECK_KEY);
    return val !== 'false';
  } catch {
    return true;
  }
}

export async function setAutoCheckEnabled(enabled: boolean): Promise<void> {
  try {
    await AsyncStorage.setItem(AUTO_CHECK_KEY, String(enabled));
  } catch {
    // ignore
  }
}

export async function getSkipApkWarning(): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(SKIP_WARNING_KEY)) === 'true';
  } catch {
    return false;
  }
}

export async function setSkipApkWarning(skip: boolean): Promise<void> {
  try {
    await AsyncStorage.setItem(SKIP_WARNING_KEY, String(skip));
  } catch {
    // ignore
  }
}

function normalizeVersion(tag: string): string {
  return tag
    .trim()
    .replace(/^mobile-v/i, '')
    .replace(/^v/i, '')
    .split('-')[0]
    .trim();
}

function compareSemver(a: string, b: string): number {
  const pa = a.split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.split('.').map((n) => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i++) {
    const va = pa[i] || 0;
    const vb = pb[i] || 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export async function checkForMobileUpdate(): Promise<MobileUpdateInfo> {
  const currentVersion = await getInstalledVersion();
  const resp = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/releases?per_page=15`, {
    headers: { Accept: 'application/vnd.github+json' },
  });

  if (resp.status === 404) {
    return {
      current_version: currentVersion,
      latest_version: currentVersion,
      update_available: false,
    };
  }
  if (!resp.ok) {
    throw new Error(`Could not check for updates (${resp.status}).`);
  }

  const releases = (await resp.json()) as Array<{
    tag_name?: string;
    draft?: boolean;
    prerelease?: boolean;
    html_url?: string;
    body?: string;
    assets?: Array<{ name?: string; browser_download_url?: string }>;
  }>;

  if (!Array.isArray(releases)) {
    return {
      current_version: currentVersion,
      latest_version: currentVersion,
      update_available: false,
    };
  }

  let best: MobileUpdateInfo | null = null;
  for (const rel of releases) {
    if (rel.draft || rel.prerelease || !rel.tag_name) continue;
    const apkAsset = (rel.assets || []).find((a) =>
      (a.name || '').toLowerCase().endsWith('.apk')
    );
    if (!apkAsset?.browser_download_url) continue;

    const ver = normalizeVersion(rel.tag_name);
    if (!best || compareSemver(ver, best.latest_version) > 0) {
      best = {
        current_version: currentVersion,
        latest_version: ver,
        update_available: compareSemver(ver, currentVersion) > 0,
        apk_url: apkAsset.browser_download_url,
        release_url: rel.html_url || null,
        release_notes: rel.body || '',
      };
    }
  }

  if (!best) {
    return {
      current_version: currentVersion,
      latest_version: currentVersion,
      update_available: false,
    };
  }
  return best;
}

// Lightweight global event emitter so Settings can open the update modal cleanly
type Listener = (info: MobileUpdateInfo) => void;
const modalListeners = new Set<Listener>();

export function onOpenUpdateModal(listener: Listener): () => void {
  modalListeners.add(listener);
  return () => {
    modalListeners.delete(listener);
  };
}

export function triggerUpdateModal(info: MobileUpdateInfo): void {
  modalListeners.forEach((fn) => fn(info));
}
