import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { DownloadCloud, Sparkles, X } from 'lucide-react';
import {
  checkDesktopUpdate,
  DesktopUpdateResult,
  getDesktopAutoCheck,
  isTauriRuntime,
} from '../services/updater';

interface Props {
  forcedUpdate?: DesktopUpdateResult | null;
  onClearForced?: () => void;
}

export const UpdateBanner: React.FC<Props> = ({ forcedUpdate, onClearForced }) => {
  const [update, setUpdate] = useState<DesktopUpdateResult | null>(null);
  const [installing, setInstalling] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (forcedUpdate?.available) {
      setUpdate(forcedUpdate);
      setError('');
    }
  }, [forcedUpdate]);

  // Silent startup check
  useEffect(() => {
    if (!isTauriRuntime() || !getDesktopAutoCheck()) return;
    let cancelled = false;
    const t = setTimeout(async () => {
      try {
        const res = await checkDesktopUpdate();
        if (!cancelled && res.available) setUpdate(res);
      } catch {
        // Offline or no signed release yet — stay quiet
      }
    }, 2800);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, []);

  const handleInstall = async () => {
    if (!update?.install) return;
    setInstalling(true);
    setError('');
    try {
      await update.install();
    } catch {
      setError('Could not install the update right now. Please try again later.');
      setInstalling(false);
    }
  };

  const dismiss = () => {
    setUpdate(null);
    onClearForced?.();
  };

  return (
    <AnimatePresence>
      {update?.available && (
        <motion.div
          initial={{ y: -16, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: -16, opacity: 0 }}
          transition={{ duration: 0.22 }}
          className="mx-6 mt-4 flex items-center justify-between gap-4 rounded-[20px] bg-violet-soft px-4 py-3 border border-violet-muted/70 shadow-sm"
        >
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-2xl bg-white flex items-center justify-center text-violet shadow-sm">
              <Sparkles size={18} />
            </div>
            <div>
              <div className="text-sm font-extrabold text-ink">
                Update Available · v{update.version}
              </div>
              <div className="text-xs font-semibold text-ink-secondary">
                {error || 'Download and restart to install the latest version. Your settings stay safe.'}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={handleInstall}
              disabled={installing}
              className="clay-btn-primary px-4 py-2 text-xs font-extrabold flex items-center gap-1.5 disabled:opacity-60"
            >
              <DownloadCloud size={14} />
              {installing ? 'Installing…' : 'Update Now'}
            </button>
            {!installing && (
              <button
                onClick={dismiss}
                aria-label="Dismiss update banner"
                className="w-8 h-8 rounded-full bg-white/80 hover:bg-white flex items-center justify-center text-ink-muted"
              >
                <X size={15} />
              </button>
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
