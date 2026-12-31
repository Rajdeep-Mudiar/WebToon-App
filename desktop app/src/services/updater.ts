/**
 * Tauri 2 desktop updater service wired to `tauri-plugin-updater` + `tauri-plugin-process`.
 * Falls back gracefully when running in a standard browser preview.
 */

export const DESKTOP_VERSION = '1.0.5';
const AUTO_CHECK_KEY = 'kawaiitoon_desktop_auto_check_updates';

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export function getDesktopAutoCheck(): boolean {
  try {
    return localStorage.getItem(AUTO_CHECK_KEY) !== 'false';
  } catch {
    return true;
  }
}

export function setDesktopAutoCheck(enabled: boolean): void {
  localStorage.setItem(AUTO_CHECK_KEY, String(enabled));
}

export interface DesktopUpdateResult {
  available: boolean;
  version?: string;
  notes?: string;
  install?: () => Promise<void>;
}

export async function checkDesktopUpdate(): Promise<DesktopUpdateResult> {
  if (!isTauriRuntime()) {
    return { available: false };
  }
  const { check } = await import('@tauri-apps/plugin-updater');
  const { relaunch } = await import('@tauri-apps/plugin-process');
  const update = await check();
  if (!update) {
    return { available: false };
  }
  return {
    available: true,
    version: update.version,
    notes: update.body || '',
    install: async () => {
      await update.downloadAndInstall();
      await relaunch();
    },
  };
}
