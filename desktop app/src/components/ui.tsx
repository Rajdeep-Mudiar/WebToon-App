import React from 'react';
import { AlertCircle, CheckCircle2, Sparkles } from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';

export const StatusBadge: React.FC<{ status: string }> = ({ status }) => {
  const s = (status || 'unknown').toLowerCase();
  let cls = 'bg-canvas-alt text-ink-muted';
  if (['active', 'ongoing', 'completed', 'installed', 'available', 'connected', 'detected'].includes(s)) {
    cls = 'bg-mint-soft text-mint-deep';
  } else if (['rate_limited', 'degraded', 'paused', 'queued', 'running', 'downloading'].includes(s)) {
    cls = 'bg-butter-soft text-butter-deep';
  } else if (['invalid', 'forbidden', 'daily_exhausted', 'failed', 'error', 'offline'].includes(s)) {
    cls = 'bg-peach-soft text-peach-deep';
  }
  const label = status.replace(/_/g, ' ');
  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-extrabold ${cls}`}>
      {label.charAt(0).toUpperCase() + label.slice(1)}
    </span>
  );
};

export const ProviderBadge: React.FC<{ provider: string }> = ({ provider }) => {
  const p = provider.toLowerCase();
  const styles: Record<string, string> = {
    gemini: 'bg-violet-soft text-violet-deep',
    openrouter: 'bg-sakura-soft text-sakura-deep',
    groq: 'bg-sky-soft text-sky-deep',
    local: 'bg-mint-soft text-mint-deep',
  };
  const labels: Record<string, string> = {
    gemini: 'Gemini',
    openrouter: 'OpenRouter',
    groq: 'Groq',
    local: 'Local',
  };
  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-extrabold ${styles[p] || 'bg-canvas-alt text-ink-muted'}`}>
      {labels[p] || provider}
    </span>
  );
};

export interface ToastItem {
  id: number;
  message: string;
  kind: 'success' | 'error' | 'info';
}

export const ToastStack: React.FC<{ toast: ToastItem | null }> = ({ toast }) => (
  <AnimatePresence>
    {toast && (
      <motion.div
        key={toast.id}
        initial={{ opacity: 0, y: 20, scale: 0.96 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 12, scale: 0.96 }}
        transition={{ duration: 0.18 }}
        className="fixed bottom-6 right-6 z-50 flex items-center gap-2.5 bg-white px-4 py-3 rounded-full border border-violet-muted/70 shadow-lg max-w-sm"
      >
        {toast.kind === 'success' && <CheckCircle2 size={17} className="text-mint-deep shrink-0" />}
        {toast.kind === 'error' && <AlertCircle size={17} className="text-peach-deep shrink-0" />}
        {toast.kind === 'info' && <Sparkles size={17} className="text-violet shrink-0" />}
        <span className="text-xs font-extrabold text-ink">{toast.message}</span>
      </motion.div>
    )}
  </AnimatePresence>
);

export const EmptyState: React.FC<{
  image: string;
  title: string;
  subtitle: string;
  action?: React.ReactNode;
}> = ({ image, title, subtitle, action }) => (
  <div className="clay-card p-10 flex flex-col items-center text-center max-w-md mx-auto">
    <img src={image} alt="" className="w-28 h-28 object-contain mb-3 rounded-2xl" />
    <h3 className="text-lg font-extrabold text-ink">{title}</h3>
    <p className="text-sm font-semibold text-ink-muted mt-1">{subtitle}</p>
    {action && <div className="mt-4">{action}</div>}
  </div>
);
