import React, { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { api } from '../api/client';
import type { LocalModelItem } from '../api/types';
import { StatusBadge } from '../components/ui';

interface Props {
  notify: (msg: string, kind?: 'success' | 'error' | 'info') => void;
}

export const LocalModelsPage: React.FC<Props> = ({ notify }) => {
  const [models, setModels] = useState<LocalModelItem[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  const load = () => {
    api.listLocalModels().then((r) => setModels(r.models));
  };

  useEffect(() => {
    load();
  }, []);

  const refresh = async () => {
    setRefreshing(true);
    try {
      const res = await api.refreshLocalModels();
      notify(`Detected ${res.installed_count}/${res.total_count} local packages.`, 'info');
      load();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div className="space-y-6 pb-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-black text-ink">Local Offline Models</h1>
          <p className="text-sm font-semibold text-ink-muted">
            Optional offline OCR &amp; translation packs — nothing downloads automatically.
          </p>
        </div>
        <button onClick={refresh} disabled={refreshing} className="clay-btn-secondary px-4 py-2 text-xs font-extrabold flex items-center gap-1.5">
          <RefreshCw size={14} /> Refresh Status
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {models.map((m) => (
          <div key={m.id} className="clay-card p-5 space-y-2">
            <div className="flex justify-between items-center">
              <span className="text-[11px] font-black text-violet uppercase">
                {m.model_type} · {m.source_language} → {m.target_language}
              </span>
              <StatusBadge status={m.status} />
            </div>
            <h3 className="text-base font-black text-ink">{m.name}</h3>
            <p className="text-xs font-semibold text-ink-muted">{m.description}</p>
            <p className="text-[11px] font-bold text-ink-secondary">
              Download: {m.size_mb} MB · Required disk: {m.required_storage_mb} MB
            </p>
            <pre className="p-2.5 rounded-xl bg-canvas text-[11px] font-mono text-violet-deep overflow-x-auto">
              {m.install_command}
            </pre>
          </div>
        ))}
      </div>
    </div>
  );
};
