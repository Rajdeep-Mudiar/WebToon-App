import React, { useState } from 'react';
import { CloudDownload, LogOut, Server } from 'lucide-react';
import {
  api,
  getBackendUrl,
  getConnectionMode,
  setBackendUrl,
  setConnectionMode,
} from '../api/client';
import type { User } from '../api/types';
import {
  checkDesktopUpdate,
  DESKTOP_VERSION,
  DesktopUpdateResult,
  getDesktopAutoCheck,
  setDesktopAutoCheck,
} from '../services/updater';

interface Props {
  user: User;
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

export const SettingsPage: React.FC<Props> = ({
  user,
  onUpdateUser,
  onSignOut,
  onFoundUpdate,
  notify,
}) => {
  const [connMode, setConnMode] = useState<'builtin' | 'remote'>(getConnectionMode());
  const [serverUrl, setServerUrl] = useState(getBackendUrl());
  const [autoCheck, setAutoCheck] = useState(getDesktopAutoCheck());
  const [checking, setChecking] = useState(false);

  const pickAvatar = async (key: string) => {
    const res = await api.updateProfile({ avatar_key: key });
    onUpdateUser(res.user);
    notify('Avatar updated!', 'success');
  };

  const handleCheckUpdate = async () => {
    setChecking(true);
    try {
      const res = await checkDesktopUpdate();
      if (res.available) {
        onFoundUpdate(res);
      } else {
        notify(`You're on the latest version (v${DESKTOP_VERSION}).`, 'success');
      }
    } catch {
      notify('Could not check for updates right now.', 'error');
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="space-y-6 max-w-3xl pb-8">
      <div>
        <h1 className="text-3xl font-black text-ink">Settings</h1>
        <p className="text-sm font-semibold text-ink-muted">General preferences, profile &amp; updates.</p>
      </div>

      {/* Profile */}
      <div className="clay-card p-6 flex flex-wrap items-center gap-6">
        <img
          src={`/assets/${user.avatar_key || 'avatar_lavender_girl.png'}`}
          alt=""
          className="w-20 h-20 rounded-full object-cover border-4 border-violet-soft shadow-sm"
        />
        <div className="flex-1 min-w-[200px]">
          <div className="text-xl font-black text-ink">{user.display_name}</div>
          <div className="text-xs font-semibold text-ink-muted">{user.email}</div>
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
            }}
            className="w-4 h-4 accent-[#6B52D6]"
          />
        </label>

        <div className="flex items-center justify-between gap-4 pt-4 border-t border-canvas-alt">
          <div>
            <div className="text-sm font-extrabold text-ink">Installed version</div>
            <div className="text-xs font-mono text-ink-muted">v{DESKTOP_VERSION}</div>
          </div>
          <button
            onClick={handleCheckUpdate}
            disabled={checking}
            className="clay-btn-primary px-5 py-2 text-xs font-extrabold flex items-center gap-1.5"
          >
            <CloudDownload size={15} />
            {checking ? 'Checking…' : 'Check for Updates'}
          </button>
        </div>

        <div className="pt-4 border-t border-canvas-alt space-y-3">
          <label className="flex items-center gap-1.5 text-xs font-extrabold text-ink-secondary">
            <Server size={14} /> Connection Mode
          </label>
          <div className="flex bg-canvas-alt p-1 rounded-full max-w-sm">
            <button
              type="button"
              onClick={() => {
                setConnMode('builtin');
                setConnectionMode('builtin');
                notify('Switched to Built-in Standalone Mode.', 'success');
              }}
              className={`flex-1 py-1.5 rounded-full text-xs font-extrabold transition ${
                connMode === 'builtin' ? 'bg-white text-violet-deep shadow-sm' : 'text-ink-muted'
              }`}
            >
              Built-in (No Server)
            </button>
            <button
              type="button"
              onClick={() => {
                setConnMode('remote');
                setConnectionMode('remote');
                notify('Switched to Custom Server Mode.', 'info');
              }}
              className={`flex-1 py-1.5 rounded-full text-xs font-extrabold transition ${
                connMode === 'remote' ? 'bg-white text-violet-deep shadow-sm' : 'text-ink-muted'
              }`}
            >
              Custom Server
            </button>
          </div>
          {connMode === 'remote' && (
            <div className="flex gap-2">
              <input
                value={serverUrl}
                onChange={(e) => setServerUrl(e.target.value)}
                className="clay-input flex-1 px-3.5 py-2 text-xs font-mono"
              />
              <button
                onClick={() => {
                  setBackendUrl(serverUrl);
                  notify('Backend URL updated.', 'success');
                }}
                className="clay-btn-secondary px-4 py-2 text-xs font-extrabold"
              >
                Save
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
