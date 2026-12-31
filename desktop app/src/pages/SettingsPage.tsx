import React, { useState } from 'react';
import { motion } from 'framer-motion';
import {
  Activity,
  CheckCircle2,
  CloudDownload,
  HardDrive,
  KeyRound,
  LogOut,
  Pencil,
  Server,
  Settings,
  ShieldAlert,
} from 'lucide-react';
import { api, isLocalHostUrl } from '../api/client';
import { useConnection } from '../context/ConnectionContext';
import type { User } from '../api/types';
import {
  checkDesktopUpdate,
  DESKTOP_VERSION,
  DesktopUpdateResult,
  getDesktopAutoCheck,
  isTauriRuntime,
  setDesktopAutoCheck,
} from '../services/updater';
import { AISettingsPage } from './AISettingsPage';
import { LocalModelsPage } from './LocalModelsPage';

export type SettingsSection = 'general' | 'ai-keys' | 'local-models';

interface Props {
  user: User;
  activeSection: SettingsSection;
  onSectionChange: (section: SettingsSection) => void;
  onUpdateUser: (u: User) => void;
  onSignOut: () => void;
  onFoundUpdate: (u: DesktopUpdateResult) => void;
  notify: (msg: string, kind?: 'success' | 'error' | 'info') => void;
}

const AVATARS = [
  'avatar_lavender_girl.png',
  'avatar_bear_girl.png',
  'avatar_star_boy.png',
  'avatar_fairy_girl.png',
];

const SETTINGS_TABS: Array<{ id: SettingsSection; label: string; icon: any }> = [
  { id: 'general', label: 'General & Updates', icon: Settings },
  { id: 'ai-keys', label: 'AI & Keys', icon: KeyRound },
  { id: 'local-models', label: 'Local Models', icon: HardDrive },
];

export const SettingsPage: React.FC<Props> = ({
  user,
  activeSection,
  onSectionChange,
  onUpdateUser,
  onSignOut,
  onFoundUpdate,
  notify,
}) => {
  const {
    connectionMode,
    serverUrl,
    allowInsecureHttp,
    serverHealth,
    setMode,
    saveServerUrl,
    setInsecureHttp,
    setServerHealth,
  } = useConnection();

  const [draftUrl, setDraftUrl] = useState(serverUrl);
  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState(user.display_name);
  const [autoCheck, setAutoCheck] = useState(getDesktopAutoCheck());
  const [checking, setChecking] = useState(false);
  const [updateStatus, setUpdateStatus] = useState<string>('');
  const [lastCheckedAt, setLastCheckedAt] = useState<string>('');

  const pickAvatar = async (key: string) => {
    try {
      const res = await api.updateProfile({ avatar_key: key });
      onUpdateUser(res.user);
      notify('Avatar updated!', 'success');
    } catch (err: any) {
      notify(err?.message || 'Could not update avatar.', 'error');
    }
  };

  const saveDisplayName = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draftName.trim()) return;
    try {
      const res = await api.updateProfile({ display_name: draftName.trim() });
      onUpdateUser(res.user);
      setEditingName(false);
      notify('Display name updated!', 'success');
    } catch (err: any) {
      notify(err?.message || 'Could not update display name.', 'error');
    }
  };

  const handleCheckUpdate = async () => {
    if (!isTauriRuntime()) {
      setUpdateStatus('Browser preview mode — automatic updates run inside the installed desktop app.');
      setLastCheckedAt(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
      notify('Update checks run inside the installed desktop app.', 'info');
      return;
    }
    setChecking(true);
    setUpdateStatus('');
    try {
      const res = await checkDesktopUpdate();
      setLastCheckedAt(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
      if (res.available) {
        setUpdateStatus(`New version v${res.version} is ready to install.`);
        onFoundUpdate(res);
      } else {
        setUpdateStatus(`Up to date on v${DESKTOP_VERSION}.`);
        notify(`You're on the latest version (v${DESKTOP_VERSION}).`, 'success');
      }
    } catch {
      setLastCheckedAt(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
      setUpdateStatus('Could not reach update service (offline or no signed release yet).');
      notify('Could not check for updates right now.', 'error');
    } finally {
      setChecking(false);
    }
  };

  const runHealthCheck = async (target = draftUrl) => {
    saveServerUrl(target);
    setServerHealth({ status: 'checking', message: 'Testing connection…' });
    const res = await api.checkServerHealth(target, 'backend');
    setServerHealth({
      status: res.ok ? 'online' : 'offline',
      latencyMs: res.latency_ms,
      message: res.message,
      checkedAt: res.checked_at,
    });
    notify(res.message, res.ok ? 'success' : 'error');
  };

  const urlLooksInsecure =
    draftUrl.trim().startsWith('http://') && !isLocalHostUrl(draftUrl.trim());

  return (
    <div className="space-y-6 pb-8">
      {/* Header & Consolidated Settings Anchor Tabs */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-black text-ink">Settings</h1>
          <p className="text-sm font-semibold text-ink-muted">
            Profile, updates, connection mode, AI keys &amp; offline models in one place.
          </p>
        </div>

        <div className="flex flex-wrap bg-canvas-alt p-1.5 rounded-full gap-1">
          {SETTINGS_TABS.map((t) => {
            const Icon = t.icon;
            const active = activeSection === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => onSectionChange(t.id)}
                className={`relative px-4 py-2 rounded-full text-xs font-extrabold transition flex items-center gap-1.5 ${
                  active ? 'text-violet-deep' : 'text-ink-muted hover:text-ink'
                }`}
              >
                {active && (
                  <motion.div
                    layoutId="settings-tab-pill"
                    className="absolute inset-0 bg-white rounded-full shadow-sm"
                    transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                  />
                )}
                <span className="relative z-10 flex items-center gap-1.5">
                  <Icon size={14} /> {t.label}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Section: General & Updates */}
      {activeSection === 'general' && (
        <div className="space-y-6 max-w-3xl">
          {/* Profile */}
          <div className="clay-card p-6 flex flex-wrap items-center gap-6">
            <img
              src={`/assets/${user.avatar_key || 'avatar_lavender_girl.png'}`}
              alt=""
              className="w-20 h-20 rounded-full object-cover border-4 border-violet-soft shadow-sm"
            />
            <div className="flex-1 min-w-[220px]">
              <div className="flex items-center gap-2 flex-wrap">
                {editingName ? (
                  <form onSubmit={saveDisplayName} className="flex items-center gap-2">
                    <input
                      value={draftName}
                      onChange={(e) => setDraftName(e.target.value)}
                      className="clay-input px-3 py-1 text-sm font-bold"
                      autoFocus
                    />
                    <button type="submit" className="clay-btn-primary px-3 py-1 text-xs font-extrabold">
                      Save
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDraftName(user.display_name);
                        setEditingName(false);
                      }}
                      className="text-xs font-bold text-ink-muted"
                    >
                      Cancel
                    </button>
                  </form>
                ) : (
                  <>
                    <div className="text-xl font-black text-ink">{user.display_name}</div>
                    <button
                      onClick={() => {
                        setDraftName(user.display_name);
                        setEditingName(true);
                      }}
                      title="Edit display name"
                      className="w-7 h-7 rounded-full bg-canvas-alt text-ink-muted hover:text-violet-deep flex items-center justify-center"
                    >
                      <Pencil size={13} />
                    </button>
                  </>
                )}
                <span className="px-2 py-0.5 rounded-full bg-violet-soft text-violet-deep text-[10px] font-black uppercase">
                  {connectionMode === 'builtin' ? 'Local Profile' : 'Server Account'}
                </span>
              </div>
              <div className="text-xs font-semibold text-ink-muted mt-0.5">{user.email}</div>
              <div className="flex gap-2 mt-3">
                {AVATARS.map((a) => (
                  <button
                    key={a}
                    onClick={() => pickAvatar(a)}
                    className={`p-0.5 rounded-full border-2 transition ${
                      user.avatar_key === a ? 'border-violet' : 'border-transparent'
                    }`}
                  >
                    <img src={`/assets/${a}`} alt="" className="w-10 h-10 rounded-full object-cover" />
                  </button>
                ))}
              </div>
            </div>
            <button
              onClick={onSignOut}
              className="clay-btn-secondary px-4 py-2 text-xs font-extrabold flex items-center gap-1.5 text-peach-deep"
            >
              <LogOut size={14} /> Sign Out
            </button>
          </div>

          {/* General & Updates */}
          <div className="clay-card p-6 space-y-5">
            <h2 className="text-lg font-black text-ink">General &amp; Updates</h2>

            <label className="flex items-center justify-between gap-4 cursor-pointer">
              <div>
                <div className="text-sm font-extrabold text-ink">Check for updates on startup</div>
                <div className="text-xs font-semibold text-ink-muted">
                  Silently checks for newer releases without interrupting reading.
                </div>
              </div>
              <input
                type="checkbox"
                checked={autoCheck}
                onChange={(e) => {
                  setAutoCheck(e.target.checked);
                  setDesktopAutoCheck(e.target.checked);
                  notify(e.target.checked ? 'Startup update check enabled.' : 'Startup update check paused.', 'info');
                }}
                className="w-4 h-4 accent-[#6B52D6]"
              />
            </label>

            <div className="flex flex-wrap items-center justify-between gap-4 pt-4 border-t border-canvas-alt">
              <div>
                <div className="text-sm font-extrabold text-ink">Installed version</div>
                <div className="text-xs font-mono text-ink-muted">
                  v{DESKTOP_VERSION}
                  {!isTauriRuntime() ? ' · Preview Build' : ''}
                  {lastCheckedAt ? ` · Checked ${lastCheckedAt}` : ''}
                </div>
                {updateStatus && (
                  <div className="text-xs font-bold text-violet-deep mt-1">{updateStatus}</div>
                )}
              </div>
              <button
                onClick={handleCheckUpdate}
                disabled={checking}
                className="clay-btn-primary px-5 py-2 text-xs font-extrabold flex items-center gap-1.5 disabled:opacity-60"
              >
                <CloudDownload size={15} />
                {checking ? 'Checking…' : 'Check for Updates'}
              </button>
            </div>

            {/* Connection Mode & Health */}
            <div className="pt-4 border-t border-canvas-alt space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-1.5 text-xs font-extrabold text-ink-secondary">
                  <Server size={14} /> Connection Mode
                </label>
                <span className="text-[11px] font-bold text-ink-muted">
                  Applies immediately to AI &amp; Keys, Local Models &amp; AI Studio
                </span>
              </div>
              <div className="flex bg-canvas-alt p-1 rounded-full max-w-sm">
                <button
                  type="button"
                  onClick={() => {
                    setMode('builtin');
                    notify('Switched to Built-in Standalone Mode.', 'success');
                  }}
                  className={`flex-1 py-1.5 rounded-full text-xs font-extrabold transition ${
                    connectionMode === 'builtin' ? 'bg-white text-violet-deep shadow-sm' : 'text-ink-muted'
                  }`}
                >
                  Built-in (No Server)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('remote');
                    notify('Switched to Custom Server Mode. Test your connection below.', 'info');
                  }}
                  className={`flex-1 py-1.5 rounded-full text-xs font-extrabold transition ${
                    connectionMode === 'remote' ? 'bg-white text-violet-deep shadow-sm' : 'text-ink-muted'
                  }`}
                >
                  Custom Server
                </button>
              </div>

              {connectionMode === 'builtin' ? (
                <p className="text-xs font-semibold text-ink-muted">
                  Your bookmarks, reading preferences, and API keys stay privately on this device. No external backend server is required.
                </p>
              ) : (
                <div className="space-y-3 pt-1">
                  <div>
                    <label className="block text-[11px] font-bold text-ink-secondary mb-1">
                      Server URL
                    </label>
                    <div className="flex gap-2">
                      <input
                        value={draftUrl}
                        onChange={(e) => setDraftUrl(e.target.value)}
                        placeholder="https://your-kawaiitoon-server.example"
                        className="clay-input flex-1 px-3.5 py-2 text-xs font-mono"
                      />
                      <button
                        onClick={() => {
                          saveServerUrl(draftUrl);
                          notify('Server URL saved.', 'success');
                        }}
                        className="clay-btn-secondary px-4 py-2 text-xs font-extrabold"
                      >
                        Save
                      </button>
                      <button
                        onClick={() => runHealthCheck(draftUrl)}
                        disabled={serverHealth.status === 'checking'}
                        className="clay-btn-primary px-4 py-2 text-xs font-extrabold flex items-center gap-1.5 disabled:opacity-60"
                      >
                        <Activity size={13} />
                        {serverHealth.status === 'checking' ? 'Testing…' : 'Test Health'}
                      </button>
                    </div>
                  </div>

                  <label className="flex items-center justify-between gap-3 cursor-pointer">
                    <div>
                      <span className="block text-xs font-bold text-ink">Allow plain HTTP for remote hosts</span>
                      <span className="block text-[11px] font-semibold text-ink-muted">
                        Keep off unless connecting on a trusted private network. Localhost is always allowed.
                      </span>
                    </div>
                    <input
                      type="checkbox"
                      checked={allowInsecureHttp}
                      onChange={(e) => setInsecureHttp(e.target.checked)}
                      className="w-4 h-4 accent-[#6B52D6]"
                    />
                  </label>

                  {urlLooksInsecure && !allowInsecureHttp && (
                    <div className="rounded-xl bg-peach-soft px-3 py-2 flex items-center gap-2 text-xs font-bold text-peach-deep">
                      <ShieldAlert size={15} className="shrink-0" />
                      Remote HTTP is blocked until you switch to HTTPS or enable the private network override above.
                    </div>
                  )}

                  {serverHealth.status !== 'idle' && (
                    <div
                      className={`rounded-xl px-3 py-2 flex items-center gap-2 text-xs font-bold ${
                        serverHealth.status === 'online'
                          ? 'bg-mint-soft text-mint-deep'
                          : serverHealth.status === 'offline'
                          ? 'bg-peach-soft text-peach-deep'
                          : 'bg-violet-soft text-violet-deep'
                      }`}
                    >
                      {serverHealth.status === 'online' && <CheckCircle2 size={15} />}
                      <span>{serverHealth.message}</span>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Section: AI & Keys */}
      {activeSection === 'ai-keys' && <AISettingsPage notify={notify} embedded />}

      {/* Section: Local Models */}
      {activeSection === 'local-models' && (
        <LocalModelsPage
          embedded
          notify={notify}
          onNavigate={(_, sec) => {
            if (sec === 'ai-keys' || sec === 'local-models' || sec === 'general') {
              onSectionChange(sec);
            } else {
              onSectionChange('general');
            }
          }}
        />
      )}
    </div>
  );
};
