import React, { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Compass,
  HardDrive,
  Home,
  KeyRound,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  Sparkles,
} from 'lucide-react';
import { api, getToken, setToken } from './api/client';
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
import { AISettingsPage } from './pages/AISettingsPage';
import { GlossaryPage } from './pages/GlossaryPage';
import { LocalModelsPage } from './pages/LocalModelsPage';
import { SettingsPage } from './pages/SettingsPage';

type Route =
  | { page: 'home' }
  | { page: 'explore'; genre?: string }
  | { page: 'comic'; comicId: string }
  | { page: 'reader'; chapterId: string; comicId: string; title: string }
  | { page: 'glossary'; comicId: string; title: string }
  | { page: 'ai-studio' }
  | { page: 'ai-settings' }
  | { page: 'local-models' }
  | { page: 'settings' };

const SIDEBAR_KEY = 'kawaiitoon_sidebar_collapsed';

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [booting, setBooting] = useState(true);
  const [route, setRoute] = useState<Route>({ page: 'home' });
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
      <>
        <AuthPage onAuthed={setUser} notify={notify} />
        <ToastStack toast={toast} />
      </>
    );
  }

  const navItems = [
    { id: 'home', label: 'Home', icon: Home },
    { id: 'explore', label: 'Explore', icon: Compass },
    { id: 'ai-studio', label: 'AI Studio', icon: Sparkles },
    { id: 'ai-settings', label: 'AI & Keys', icon: KeyRound },
    { id: 'local-models', label: 'Local Models', icon: HardDrive },
    { id: 'settings', label: 'Settings', icon: Settings },
  ] as const;

  const activeNav =
    route.page === 'comic' || route.page === 'reader' || route.page === 'glossary'
      ? 'explore'
      : route.page;

  const navigate = (page: string, param?: string) => {
    if (page === 'explore') setRoute({ page: 'explore', genre: param });
    else setRoute({ page: page as any });
  };

  return (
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
            onClick={() => setRoute({ page: 'settings' })}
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
                  onOpenAISettings={() => setRoute({ page: 'ai-settings' })}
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
              {route.page === 'ai-studio' && <AIStudioPage onNavigate={navigate} />}
              {route.page === 'ai-settings' && <AISettingsPage notify={notify} />}
              {route.page === 'local-models' && <LocalModelsPage notify={notify} />}
              {route.page === 'settings' && (
                <SettingsPage
                  user={user}
                  onUpdateUser={setUser}
                  onSignOut={() => {
                    setToken(null);
                    setUser(null);
                    setRoute({ page: 'home' });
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
  );
}
