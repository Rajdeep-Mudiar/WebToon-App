import React, { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Compass,
  Home,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  Sparkles,
} from 'lucide-react';
import { api, getToken, setToken } from './api/client';
import { ConnectionProvider } from './context/ConnectionContext';
import type { User } from './api/types';
import { ToastItem, ToastStack } from './components/ui';
import { UpdateBanner } from './components/UpdateBanner';
import type { DesktopUpdateResult } from './services/updater';
import { AuthPage } from './pages/AuthPage';
import { HomePage } from './pages/HomePage';
import { ExplorePage } from './pages/ExplorePage';
import { ComicDetailPage } from './pages/ComicDetailPage';
import { ReaderPage } from './pages/ReaderPage';
import { AIStudioPage } from './pages/AIStudioPage';
import { GlossaryPage } from './pages/GlossaryPage';
import { SettingsPage, SettingsSection } from './pages/SettingsPage';

type Route =
  | { page: 'home' }
  | { page: 'explore'; genre?: string }
  | { page: 'comic'; comicId: string }
  | { page: 'reader'; chapterId: string; comicId: string; title: string }
  | { page: 'glossary'; comicId: string; title: string }
  | { page: 'ai-studio' }
  | { page: 'settings'; section: SettingsSection };

function parseHashRoute(hash: string): Route | null {
  const h = (hash || '').toLowerCase().replace(/^#/, '');
  if (!h) return null;
  if (h === 'ai-keys' || h === '/ai-keys' || h === 'ai-settings' || h === '/ai-settings' || h === 'settings#ai-keys' || h === '/settings#ai-keys') {
    return { page: 'settings', section: 'ai-keys' };
  }
  if (h === 'local-models' || h === '/local-models' || h === 'settings#local-models' || h === '/settings#local-models') {
    return { page: 'settings', section: 'local-models' };
  }
  if (h === 'settings' || h === '/settings' || h === 'settings#general' || h === '/settings#general') {
    return { page: 'settings', section: 'general' };
  }
  if (h === 'ai-studio' || h === '/ai-studio') return { page: 'ai-studio' };
  if (h === 'explore' || h === '/explore') return { page: 'explore' };
  if (h === 'home' || h === '/home') return { page: 'home' };
  return null;
}

const SIDEBAR_KEY = 'kawaiitoon_sidebar_collapsed';

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [booting, setBooting] = useState(true);
  const [route, setRoute] = useState<Route>(() => parseHashRoute(window.location.hash) || { page: 'home' });
  const [toast, setToast] = useState<ToastItem | null>(null);
  const [forcedUpdate, setForcedUpdate] = useState<DesktopUpdateResult | null>(null);
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SIDEBAR_KEY) === 'true';
    } catch {
      return false;
    }
  });

  const notify = useCallback((message: string, kind: 'success' | 'error' | 'info' = 'info') => {
    const id = Date.now();
    setToast({ id, message, kind });
    setTimeout(() => {
      setToast((cur) => (cur?.id === id ? null : cur));
    }, 2800);
  }, []);

  const toggleSidebar = useCallback(() => {
    setCollapsed((prev) => {
      const next = !prev;
      localStorage.setItem(SIDEBAR_KEY, String(next));
      return next;
    });
  }, []);

  // Ctrl+B / Cmd+B shortcut to collapse sidebar
  // Sync legacy /settings#ai-keys & /settings#local-models deep links
  useEffect(() => {
    const onHash = () => {
      const parsed = parseHashRoute(window.location.hash);
      if (parsed) {
        setRoute(parsed);
        if (parsed.page === 'settings') {
          const canonical =
            parsed.section === 'general' ? '#settings' : `#settings#${parsed.section}`;
          if (window.location.hash !== canonical) {
            window.history.replaceState(null, '', canonical);
          }
        }
      }
    };
    window.addEventListener('hashchange', onHash);
    onHash();
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        toggleSidebar();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [toggleSidebar]);

  // Sync legacy /settings#ai-keys & /settings#local-models deep links
  useEffect(() => {
    const onHash = () => {
      const parsed = parseHashRoute(window.location.hash);
      if (parsed) {
        setRoute(parsed);
        if (parsed.page === 'settings') {
          const canonical =
            parsed.section === 'general' ? '#settings' : `#settings#${parsed.section}`;
          if (window.location.hash !== canonical) {
            window.history.replaceState(null, '', canonical);
          }
        }
      }
    };
    window.addEventListener('hashchange', onHash);
    onHash();
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    if (!getToken()) {
      setBooting(false);
      return;
    }
    api.me()
      .then((res) => setUser(res.user))
      .catch(() => setToken(null))
      .finally(() => setBooting(false));
  }, []);

  if (booting) {
    return (
      <div className="h-screen w-screen flex items-center justify-center bg-canvas">
        <div className="text-sm font-extrabold text-violet">Loading KawaiiToon…</div>
      </div>
    );
  }

  if (!user) {
    return (
      <ConnectionProvider>
        <AuthPage onAuthed={setUser} notify={notify} />
        <ToastStack toast={toast} />
      </ConnectionProvider>
    );
  }

  const navItems = [
    { id: 'home', label: 'Home', icon: Home },
    { id: 'explore', label: 'Explore', icon: Compass },
    { id: 'ai-studio', label: 'AI Studio', icon: Sparkles },
    { id: 'settings', label: 'Settings', icon: Settings },
  ] as const;

  const activeNav =
    route.page === 'comic' || route.page === 'reader' || route.page === 'glossary'
      ? 'explore'
      : route.page;

  const navigate = (page: string, param?: string) => {
    const normalized = page.replace(/^\//, '').toLowerCase();
    if (normalized === 'ai-settings' || normalized === 'ai-keys' || normalized === 'settings#ai-keys') {
      setRoute({ page: 'settings', section: 'ai-keys' });
      window.history.replaceState(null, '', '#settings#ai-keys');
      return;
    }
    if (normalized === 'local-models' || normalized === 'settings#local-models') {
      setRoute({ page: 'settings', section: 'local-models' });
      window.history.replaceState(null, '', '#settings#local-models');
      return;
    }
    if (normalized === 'settings') {
      const section: SettingsSection =
        param === 'ai-keys' || param === 'local-models' ? param : 'general';
      setRoute({ page: 'settings', section });
      window.history.replaceState(
        null,
        '',
        section === 'general' ? '#settings' : `#settings#${section}`
      );
      return;
    }
    if (normalized === 'explore') {
      setRoute({ page: 'explore', genre: param });
      window.history.replaceState(null, '', '#explore');
      return;
    }
    setRoute({ page: normalized as any });
    window.history.replaceState(null, '', `#${normalized}`);
  };

  return (
    <ConnectionProvider>
    <div className="h-screen w-screen flex bg-canvas overflow-hidden">
      {/* Collapsible Pastel Lavender Sidebar */}
      <motion.aside
        animate={{ width: collapsed ? 78 : 238 }}
        transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
        className="clay-sidebar shrink-0 flex flex-col py-5 px-3 select-none"
      >
        <div className={`flex items-center ${collapsed ? 'justify-center' : 'justify-between px-2'} mb-7`}>
          <div className="flex items-center gap-2.5 overflow-hidden">
            <img
              src="/assets/app_icon_cat.png"
              alt="KawaiiToon"
              className="w-10 h-10 rounded-2xl shadow-sm shrink-0 border-2 border-white/70"
            />
            {!collapsed && (
              <div className="truncate">
                <div className="text-base font-black text-white leading-tight drop-shadow-sm">
                  KawaiiToon
                </div>
                <div className="text-[10px] font-bold text-white/80">Desktop Reader</div>
              </div>
            )}
          </div>
          {!collapsed && (
            <button
              onClick={toggleSidebar}
              title="Collapse sidebar (Ctrl+B)"
              className="w-8 h-8 rounded-xl bg-white/25 hover:bg-white/40 text-white flex items-center justify-center transition"
            >
              <PanelLeftClose size={16} />
            </button>
          )}
        </div>

        <nav className="flex-1 space-y-1.5">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeNav === item.id;
            return (
              <button
                key={item.id}
                onClick={() => navigate(item.id)}
                title={collapsed ? item.label : undefined}
                className={`relative w-full flex items-center ${
                  collapsed ? 'justify-center px-0' : 'px-3.5'
                } py-2.5 rounded-2xl text-sm font-extrabold transition ${
                  active ? 'text-violet-deep' : 'text-white/95 hover:bg-white/20'
                }`}
              >
                {active && (
                  <motion.div
                    layoutId="sidebar-active-pill"
                    className="absolute inset-0 bg-white rounded-2xl shadow-md"
                    transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                  />
                )}
                <span className="relative z-10 flex items-center gap-3">
                  <Icon size={19} />
                  {!collapsed && <span className="truncate">{item.label}</span>}
                </span>
              </button>
            );
          })}
        </nav>

        <div className="pt-3 border-t border-white/25 flex flex-col gap-2">
          {collapsed && (
            <button
              onClick={toggleSidebar}
              title="Expand sidebar (Ctrl+B)"
              className="mx-auto w-9 h-9 rounded-xl bg-white/25 hover:bg-white/40 text-white flex items-center justify-center"
            >
              <PanelLeftOpen size={16} />
            </button>
          )}
          <button
            onClick={() => navigate('settings', 'general')}
            className={`flex items-center ${collapsed ? 'justify-center' : 'gap-2.5 px-2'} py-1.5 rounded-2xl hover:bg-white/20 transition`}
          >
            <img
              src={`/assets/${user.avatar_key || 'avatar_lavender_girl.png'}`}
              alt=""
              className="w-8 h-8 rounded-full object-cover border-2 border-white shrink-0"
            />
            {!collapsed && (
              <div className="text-left min-w-0">
                <div className="text-xs font-extrabold text-white truncate">{user.display_name}</div>
                <div className="text-[10px] font-semibold text-white/80 truncate">{user.role}</div>
              </div>
            )}
          </button>
        </div>
      </motion.aside>

      {/* Main Content */}
      <main className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <UpdateBanner
          forcedUpdate={forcedUpdate}
          onClearForced={() => setForcedUpdate(null)}
        />
        <div className="flex-1 overflow-y-auto px-7 pt-6">
          <AnimatePresence mode="wait">
            <motion.div
              key={route.page + ('comicId' in route ? route.comicId : '')}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.16 }}
            >
              {route.page === 'home' && (
                <HomePage
                  user={user}
                  onOpenComic={(comicId) => setRoute({ page: 'comic', comicId })}
                  onNavigate={navigate}
                />
              )}
              {route.page === 'explore' && (
                <ExplorePage
                  initialGenre={route.genre}
                  onOpenComic={(comicId) => setRoute({ page: 'comic', comicId })}
                />
              )}
              {route.page === 'comic' && (
                <ComicDetailPage
                  comicId={route.comicId}
                  onBack={() => setRoute({ page: 'explore' })}
                  onReadChapter={(chapterId, comicId, title) =>
                    setRoute({ page: 'reader', chapterId, comicId, title })
                  }
                  onOpenGlossary={(comicId, title) =>
                    setRoute({ page: 'glossary', comicId, title })
                  }
                  notify={notify}
                />
              )}
              {route.page === 'reader' && (
                <ReaderPage
                  chapterId={route.chapterId}
                  comicId={route.comicId}
                  onBack={() => setRoute({ page: 'comic', comicId: route.comicId })}
                  onOpenAISettings={() => navigate('settings', 'ai-keys')}
                  notify={notify}
                />
              )}
              {route.page === 'glossary' && (
                <GlossaryPage
                  comicId={route.comicId}
                  comicTitle={route.title}
                  onBack={() => setRoute({ page: 'comic', comicId: route.comicId })}
                  notify={notify}
                />
              )}
              {route.page === 'ai-studio' && <AIStudioPage onNavigate={navigate} notify={notify} />}
              {route.page === 'settings' && (
                <SettingsPage
                  user={user}
                  activeSection={route.section}
                  onSectionChange={(sec) => navigate('settings', sec)}
                  onUpdateUser={setUser}
                  onSignOut={() => {
                    setToken(null);
                    setUser(null);
                    setRoute({ page: 'home' });
                    window.history.replaceState(null, '', '#home');
                  }}
                  onFoundUpdate={setForcedUpdate}
                  notify={notify}
                />
              )}
            </motion.div>
          </AnimatePresence>
        </div>
      </main>

      <ToastStack toast={toast} />
    </div>
    </ConnectionProvider>
  );
}
