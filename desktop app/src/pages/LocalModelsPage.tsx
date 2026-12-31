import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Info,
  RefreshCw,
  Server,
} from 'lucide-react';
import { api } from '../api/client';
import { useConnection } from '../context/ConnectionContext';
import type { LocalModelProbeResult } from '../api/types';
import { StatusBadge } from '../components/ui';

interface Props {
  onNavigate?: (page: string, param?: string) => void;
  notify: (msg: string, kind?: 'success' | 'error' | 'info') => void;
  embedded?: boolean;
}

export const LocalModelsPage: React.FC<Props> = ({ onNavigate, notify, embedded = false }) => {
  const { connectionMode, connectionEpoch } = useConnection();
  const [probe, setProbe] = useState<LocalModelProbeResult | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [showSetup, setShowSetup] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await api.listLocalModels();
      setProbe(res);
    } catch (err: any) {
      notify(err?.message || 'Could not check local model status.', 'error');
    }
  }, [notify]);

  useEffect(() => {
    load();
  }, [load, connectionEpoch]);

  const refresh = async () => {
    setRefreshing(true);
    try {
      const res = await api.refreshLocalModels();
      setProbe(res);
      notify(
        res.sidecar_connected
          ? `Verified server packs: ${res.installed_count}/${res.total_count} ready.`
          : `Checked device environment: ${res.installed_count}/${res.total_count} optional packages found.`,
        res.installed_count > 0 ? 'success' : 'info'
      );
    } catch (err: any) {
      notify(err?.message || 'Status refresh failed.', 'error');
    } finally {
      setRefreshing(false);
    }
  };

  const copyCommand = async (cmd: string) => {
    try {
      await navigator.clipboard.writeText(cmd);
      notify('Setup command copied.', 'success');
    } catch {
      notify('Could not copy command.', 'error');
    }
  };

  const models = probe?.models || [];

  return (
    <div className="space-y-6 pb-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          {embedded ? (
            <h2 className="text-xl font-black text-ink">Local Offline Models</h2>
          ) : (
            <h1 className="text-3xl font-black text-ink">Local Offline Models</h1>
          )}
          <p className="text-xs font-semibold text-ink-muted">
            Optional offline packs — nothing large downloads automatically.
          </p>
        </div>
        <button
          onClick={refresh}
          disabled={refreshing}
          className="clay-btn-secondary px-4 py-2 text-xs font-extrabold flex items-center gap-1.5 disabled:opacity-60"
        >
          <RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} />
          {refreshing ? 'Checking…' : 'Refresh Status'}
        </button>
      </div>

      {/* Honest Environment Banner */}
      <div
        className={`clay-card p-5 flex flex-wrap items-center justify-between gap-4 ${
          probe?.sidecar_connected ? 'bg-mint-soft/70' : 'bg-sky-soft/70'
        }`}
      >
        <div className="flex items-start gap-3 max-w-2xl">
          {probe?.sidecar_connected ? (
            <CheckCircle2 size={20} className="text-mint-deep shrink-0 mt-0.5" />
          ) : (
            <Info size={20} className="text-sky-deep shrink-0 mt-0.5" />
          )}
          <div className="space-y-1">
            <div className="text-sm font-black text-ink">
              {probe?.environment_label || 'Checking translation environment…'}
            </div>
            <p className="text-xs font-semibold text-ink-secondary leading-relaxed">
              {connectionMode === 'builtin'
                ? 'Built-in mode translates comics directly using your AI API keys — no extra setup required. Offline OCR and translation packs only run when connected to a Custom Server.'
                : probe?.ocr_ready && probe?.translation_ready
                ? 'Offline OCR and translation packs are active on your Custom Server and ready for automatic fallback.'
                : 'Your Custom Server is connected, but one or more optional offline packs are not installed on the server yet.'}
            </p>
            {probe && (
              <div className="flex flex-wrap gap-2 pt-1 text-[11px] font-extrabold">
                <span className={`px-2.5 py-0.5 rounded-full ${probe.ocr_ready ? 'bg-mint-soft text-mint-deep' : 'bg-white text-ink-muted'}`}>
                  OCR: {probe.ocr_ready ? 'Ready' : 'Not available'}
                </span>
                <span className={`px-2.5 py-0.5 rounded-full ${probe.translation_ready ? 'bg-mint-soft text-mint-deep' : 'bg-white text-ink-muted'}`}>
                  Offline Translate: {probe.translation_ready ? 'Ready' : 'Not available'}
                </span>
                {probe.checked_at && (
                  <span className="px-2.5 py-0.5 rounded-full bg-white text-ink-muted">
                    Checked {new Date(probe.checked_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        {connectionMode === 'builtin' && onNavigate && (
          <button
            onClick={() => onNavigate('settings', 'general')}
            className="clay-btn-primary px-4 py-2 text-xs font-extrabold flex items-center gap-1.5 shrink-0"
          >
            <Server size={14} /> Connect Custom Server
          </button>
        )}
      </div>

      {/* Consumer-friendly Model Cards (no raw terminal clutter!) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {models.map((m) => (
          <div key={m.id} className="clay-card p-5 space-y-2.5">
            <div className="flex justify-between items-center gap-2">
              <span className="text-[11px] font-black text-violet uppercase">
                {m.model_type} · {m.source_language.toUpperCase()} → {m.target_language.toUpperCase()}
              </span>
              <StatusBadge
                status={
                  m.status === 'installed'
                    ? connectionMode === 'builtin'
                      ? 'detected'
                      : 'installed'
                    : 'unavailable'
                }
              />
            </div>
            <h3 className="text-base font-black text-ink">{m.name}</h3>
            <p className="text-xs font-semibold text-ink-muted">{m.description}</p>
            <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px] font-bold text-ink-secondary">
              <span className="px-2.5 py-0.5 rounded-full bg-canvas-alt">
                Download: {m.size_mb} MB
              </span>
              <span className="px-2.5 py-0.5 rounded-full bg-canvas-alt">
                Disk space: {m.required_storage_mb} MB
              </span>
              <span className="px-2.5 py-0.5 rounded-full bg-canvas-alt">
                Runs on: Custom Server
              </span>
            </div>
          </div>
        ))}
      </div>

      {/* Collapsible Optional Server Setup Drawer */}
      <div className="clay-card overflow-hidden">
        <button
          type="button"
          onClick={() => setShowSetup((v) => !v)}
          className="w-full px-5 py-4 flex items-center justify-between text-left hover:bg-canvas/50 transition"
        >
          <div>
            <div className="text-sm font-black text-ink">Optional Self-Hosted Server Setup</div>
            <div className="text-xs font-semibold text-ink-muted">
              Only needed if you want offline OCR or local language packs on your own server.
            </div>
          </div>
          {showSetup ? <ChevronUp size={18} className="text-ink-muted" /> : <ChevronDown size={18} className="text-ink-muted" />}
        </button>

        {showSetup && (
          <div className="px-5 pb-5 pt-1 border-t border-canvas-alt space-y-3">
            <p className="text-xs font-semibold text-ink-secondary">
              Install only the packs you want inside your self-hosted KawaiiToon server environment, then click <strong>Refresh Status</strong> above:
            </p>
            {models.map((m) => (
              <div key={`cmd-${m.id}`} className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-canvas">
                <div className="min-w-0">
                  <div className="text-xs font-extrabold text-ink">{m.name}</div>
                  <div className="text-[11px] font-mono text-violet-deep truncate mt-0.5">
                    {m.install_command}
                  </div>
                </div>
                <button
                  onClick={() => copyCommand(m.install_command)}
                  className="clay-btn-secondary px-3 py-1.5 text-[11px] font-extrabold flex items-center gap-1 shrink-0"
                >
                  <Copy size={12} /> Copy
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
