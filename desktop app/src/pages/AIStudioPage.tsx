import React, { useEffect, useState } from 'react';
import { Info, KeyRound, HardDrive } from 'lucide-react';
import { api } from '../api/client';
import type { DashboardData } from '../api/types';
import { ProviderBadge, StatusBadge } from '../components/ui';

interface Props {
  onNavigate: (page: string) => void;
}

export const AIStudioPage: React.FC<Props> = ({ onNavigate }) => {
  const [data, setData] = useState<DashboardData | null>(null);

  useEffect(() => {
    api.getDashboard().then(setData).catch(() => {});
  }, []);

  if (!data) {
    return <div className="h-80 rounded-[28px] bg-violet-soft/50 animate-pulse" />;
  }

  const maxBar = Math.max(1, ...data.daily_trend.map((d) => d.pages + d.cache_hits));

  return (
    <div className="space-y-6 pb-8">
      <div className="clay-card p-6 bg-gradient-to-r from-violet-soft via-white to-sakura-soft flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <img src="/assets/mascot_ai_robot.png" alt="" className="w-16 h-16 rounded-2xl bg-white p-1 shadow-sm" />
          <div>
            <h1 className="text-2xl font-black text-ink">AI Translation Studio</h1>
            <p className="text-xs font-bold text-ink-secondary">
              Track translated pages, shared cache savings, and key health.
            </p>
          </div>
        </div>
        <div className="flex gap-2">
          <button onClick={() => onNavigate('ai-settings')} className="clay-btn-primary px-4 py-2 text-xs font-extrabold flex items-center gap-1.5">
            <KeyRound size={14} /> Manage Keys
          </button>
          <button onClick={() => onNavigate('local-models')} className="clay-btn-secondary px-4 py-2 text-xs font-extrabold flex items-center gap-1.5">
            <HardDrive size={14} /> Local Models
          </button>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Translated Pages', val: data.summary.total_translated_pages, cls: 'bg-violet-soft text-violet-deep' },
          { label: 'Cache Hit Rate', val: `${data.summary.cache_hit_rate}%`, cls: 'bg-mint-soft text-mint-deep' },
          { label: 'Observed Tokens', val: data.summary.estimated_total_tokens.toLocaleString(), cls: 'bg-sakura-soft text-sakura-deep' },
          { label: 'Local Offline', val: data.summary.local_translations_completed, cls: 'bg-sky-soft text-sky-deep' },
        ].map((k) => (
          <div key={k.label} className={`rounded-[22px] p-5 ${k.cls}`}>
            <div className="text-2xl font-black">{k.val}</div>
            <div className="text-xs font-bold opacity-80 mt-0.5">{k.label}</div>
          </div>
        ))}
      </div>

      {/* Quota Transparency Note */}
      <div className="clay-card p-4 flex items-center gap-3 text-xs font-semibold text-ink-secondary">
        <Info size={16} className="text-violet shrink-0" />
        <span>
          <strong>{data.quota_transparency.label}:</strong> {data.quota_transparency.message}
        </span>
      </div>

      {/* Activity Chart */}
      <div className="clay-card p-6">
        <h2 className="text-base font-black text-ink mb-4">Recent Activity</h2>
        {data.daily_trend.length === 0 ? (
          <p className="text-xs font-semibold text-ink-muted">
            Translate a comic page to populate your usage chart.
          </p>
        ) : (
          <div className="flex items-end justify-around h-40 gap-4 pt-6">
            {data.daily_trend.map((d) => {
              const total = d.pages + d.cache_hits;
              const pct = Math.max(8, Math.round((total / maxBar) * 100));
              return (
                <div key={d.day} className="flex flex-col items-center flex-1 h-full justify-end">
                  <span className="text-[11px] font-black text-violet-deep mb-1">{total}</span>
                  <div
                    className="w-10 rounded-t-xl bg-gradient-to-t from-violet to-sakura"
                    style={{ height: `${pct}%` }}
                  />
                  <span className="text-[11px] font-bold text-ink-muted mt-2">{d.day}</span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Providers & Keys */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="clay-card p-5 space-y-3">
          <h2 className="text-base font-black text-ink">Providers</h2>
          {data.providers.map((p) => (
            <div key={p.provider} className="p-3.5 rounded-2xl bg-canvas space-y-1">
              <div className="flex justify-between items-center">
                <ProviderBadge provider={p.provider} />
                <span className="text-xs font-extrabold text-ink-secondary">
                  {p.successful}/{p.requests} succeeded
                </span>
              </div>
              <div className="text-xs font-semibold text-ink-muted">
                {p.translated_pages} pages · {(p.input_tokens + p.output_tokens).toLocaleString()} tokens
              </div>
              <div className="text-[11px] text-ink-muted">{p.quota_note}</div>
            </div>
          ))}
        </div>

        <div className="clay-card p-5 space-y-3">
          <h2 className="text-base font-black text-ink">API Key Health</h2>
          {data.keys.length === 0 ? (
            <p className="text-xs font-semibold text-ink-muted">No API keys configured yet.</p>
          ) : (
            data.keys.map((k) => (
              <div key={k.id} className="p-3.5 rounded-2xl bg-canvas space-y-1">
                <div className="flex justify-between items-center">
                  <span className="text-sm font-black text-ink">{k.key_name}</span>
                  <StatusBadge status={k.status} />
                </div>
                <div className="text-xs font-mono text-ink-muted">{k.masked_key} · {k.requests_made} req</div>
                <div className="text-[11px] text-ink-muted">{k.quota_note}</div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
