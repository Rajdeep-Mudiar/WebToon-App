import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { Heart, Server, Sparkles, UserPlus } from 'lucide-react';
import {
  api,
  getBackendUrl,
  getConnectionMode,
  setBackendUrl,
  setConnectionMode,
  setToken,
} from '../api/client';
import type { User } from '../api/types';

interface Props {
  onAuthed: (user: User) => void;
  notify: (msg: string, kind?: 'success' | 'error' | 'info') => void;
}

export const AuthPage: React.FC<Props> = ({ onAuthed, notify }) => {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('demo@kawaiitoon.app');
  const [password, setPassword] = useState('kawaii1234');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [showServer, setShowServer] = useState(false);
  const [connMode, setConnMode] = useState<'builtin' | 'remote'>(getConnectionMode());
  const [serverUrl, setServerUrl] = useState(getBackendUrl());
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      setConnectionMode(connMode);
      if (connMode === 'remote' && serverUrl.trim()) setBackendUrl(serverUrl);
      const res =
        mode === 'login'
          ? await api.login(email.trim(), password)
          : await api.register({
              email: email.trim(),
              username: username.trim(),
              display_name: displayName.trim() || username.trim(),
              password,
            });
      setToken(res.access_token);
      notify(`Welcome, ${res.user.display_name}!`, 'success');
      onAuthed(res.user);
    } catch (err: any) {
      notify(err?.message || 'Sign in failed.', 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleDemo = async () => {
    setLoading(true);
    try {
      setConnectionMode(connMode);
      if (connMode === 'remote' && serverUrl.trim()) setBackendUrl(serverUrl);
      const res = await api.login('demo@kawaiitoon.app', 'kawaii1234');
      setToken(res.access_token);
      notify('Signed in as Miku (Demo Reader)!', 'success');
      onAuthed(res.user);
    } catch (err: any) {
      notify(err?.message || 'Could not reach the backend server.', 'error');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="h-screen w-screen flex items-center justify-center p-6 bg-cover bg-center"
      style={{ backgroundImage: 'url(/assets/bg_pastel_clouds.png)' }}
    >
      <motion.div
        initial={{ opacity: 0, y: 18, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.28 }}
        className="w-full max-w-[920px] grid grid-cols-1 md:grid-cols-2 overflow-hidden rounded-[30px] bg-white/95 shadow-2xl border border-white/80"
      >
        {/* Left Illustration Panel */}
        <div className="hidden md:flex flex-col items-center justify-between p-8 bg-gradient-to-br from-violet-soft via-white to-sakura-soft">
          <div className="flex items-center gap-3 self-start">
            <img src="/assets/app_icon_cat.png" alt="" className="w-11 h-11 rounded-2xl shadow-sm" />
            <div>
              <div className="text-xl font-black text-ink">KawaiiToon</div>
              <div className="text-xs font-bold text-violet-deep">Desktop Edition</div>
            </div>
          </div>
          <img
            src="/assets/hero_magic_languages.png"
            alt="Kawaii reading illustration"
            className="w-64 h-64 object-cover rounded-[26px] shadow-lg my-4 border-4 border-white"
          />
          <p className="text-xs font-bold text-ink-secondary text-center leading-relaxed max-w-xs">
            Read manga, manhwa, and manhua with your own Gemini, OpenRouter, or Groq keys — works right out of the box with no server needed!
          </p>
        </div>

        {/* Right Form Panel */}
        <div className="p-8 md:p-10 flex flex-col justify-center">
          <h1 className="text-2xl font-black text-ink mb-1">
            {mode === 'login' ? 'Welcome back!' : 'Create your account'}
          </h1>
          <p className="text-xs font-bold text-ink-muted mb-5">
            Sign in to sync your bookmarks, glossary, and AI settings.
          </p>

          <div className="flex bg-canvas-alt p-1 rounded-full mb-5">
            <button
              type="button"
              onClick={() => setMode('login')}
              className={`flex-1 py-2 rounded-full text-xs font-extrabold transition ${
                mode === 'login' ? 'bg-white text-violet-deep shadow-sm' : 'text-ink-muted'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => setMode('register')}
              className={`flex-1 py-2 rounded-full text-xs font-extrabold transition ${
                mode === 'register' ? 'bg-white text-violet-deep shadow-sm' : 'text-ink-muted'
              }`}
            >
              Create Account
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-3">
            {mode === 'register' && (
              <>
                <div>
                  <label className="block text-xs font-bold text-ink-secondary mb-1">Display Name</label>
                  <input
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Sakura Reader"
                    required
                    className="clay-input w-full px-3.5 py-2.5 text-sm font-semibold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-ink-secondary mb-1">Username</label>
                  <input
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="sakura_fan"
                    required
                    className="clay-input w-full px-3.5 py-2.5 text-sm font-semibold"
                  />
                </div>
              </>
            )}

            <div>
              <label className="block text-xs font-bold text-ink-secondary mb-1">Email</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                className="clay-input w-full px-3.5 py-2.5 text-sm font-semibold"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-ink-secondary mb-1">Password</label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                className="clay-input w-full px-3.5 py-2.5 text-sm font-semibold"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="clay-btn-primary w-full py-2.5 text-sm font-extrabold flex items-center justify-center gap-2 mt-2"
            >
              {mode === 'login' ? <Sparkles size={16} /> : <UserPlus size={16} />}
              {loading ? 'Please wait…' : mode === 'login' ? 'Sign In' : 'Create Account'}
            </button>

            <button
              type="button"
              onClick={handleDemo}
              disabled={loading}
              className="clay-btn-secondary w-full py-2 text-xs font-extrabold flex items-center justify-center gap-1.5"
            >
              <Heart size={14} className="text-sakura" />
              Try Demo Account (Miku)
            </button>
          </form>

          <button
            type="button"
            onClick={() => setShowServer((v) => !v)}
            className="mt-5 flex items-center justify-center gap-1.5 text-xs font-bold text-ink-muted hover:text-violet-deep"
          >
            <Server size={13} />
            {showServer
              ? 'Hide Connection Options'
              : connMode === 'builtin'
              ? 'Mode: Built-in (No Server Needed)'
              : 'Mode: Custom Server URL'}
          </button>

          {showServer && (
            <div className="mt-3 space-y-2">
              <div className="flex bg-canvas-alt p-1 rounded-full">
                <button
                  type="button"
                  onClick={() => {
                    setConnMode('builtin');
                    setConnectionMode('builtin');
                  }}
                  className={`flex-1 py-1.5 rounded-full text-[11px] font-extrabold transition ${
                    connMode === 'builtin' ? 'bg-white text-violet-deep shadow-sm' : 'text-ink-muted'
                  }`}
                >
                  Built-in (Standalone)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setConnMode('remote');
                    setConnectionMode('remote');
                  }}
                  className={`flex-1 py-1.5 rounded-full text-[11px] font-extrabold transition ${
                    connMode === 'remote' ? 'bg-white text-violet-deep shadow-sm' : 'text-ink-muted'
                  }`}
                >
                  Custom Server
                </button>
              </div>
              {connMode === 'remote' && (
                <input
                  value={serverUrl}
                  onChange={(e) => setServerUrl(e.target.value)}
                  placeholder="http://localhost:8000"
                  className="clay-input w-full px-3 py-2 text-xs font-mono"
                />
              )}
            </div>
          )}
        </div>
      </motion.div>
    </div>
  );
};
