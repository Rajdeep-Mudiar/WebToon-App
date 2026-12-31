import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  GripVertical,
  Pencil,
  Plus,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import type {
  APIKeyItem,
  ProviderConfig,
  ProviderModel,
  TranslationMode,
  TranslationPreferences,
} from '../api/types';
import { ProviderBadge, StatusBadge } from '../components/ui';

interface Props {
  notify: (msg: string, kind?: 'success' | 'error' | 'info') => void;
}

export const AISettingsPage: React.FC<Props> = ({ notify }) => {
  const [providers, setProviders] = useState<ProviderConfig[]>([]);
  const [keys, setKeys] = useState<APIKeyItem[]>([]);
  const [prefs, setPrefs] = useState<TranslationPreferences | null>(null);
  const [modelsByProv, setModelsByProv] = useState<Record<string, ProviderModel[]>>({});
  const [filterProv, setFilterProv] = useState('all');
  const [dragKeyId, setDragKeyId] = useState<string | null>(null);
  const [testingId, setTestingId] = useState<string | null>(null);

  // Add / Edit modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<APIKeyItem | null>(null);
  const [formProv, setFormProv] = useState('gemini');
  const [formName, setFormName] = useState('');
  const [formKey, setFormKey] = useState('');
  const [formModel, setFormModel] = useState('auto');
  const [formGroup, setFormGroup] = useState('');
  const [formEnabled, setFormEnabled] = useState(true);
  const [testingUnsaved, setTestingUnsaved] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);

  const loadAll = useCallback(async () => {
    const [p, k, pr] = await Promise.all([
      api.listProviders(),
      api.listKeys(),
      api.getPreferences(),
    ]);
    setProviders(p.providers);
    setKeys(k.keys);
    setPrefs(pr.preferences);
  }, []);

  useEffect(() => {
    loadAll().catch((e) => notify(e.message, 'error'));
  }, [loadAll, notify]);

  const loadModels = async (prov: string) => {
    try {
      const res = await api.listProviderModels(prov);
      setModelsByProv((prev) => ({ ...prev, [prov]: res.models }));
    } catch {
      // ignore
    }
  };

  const patchPref = async (patch: Partial<TranslationPreferences>) => {
    if (!prefs) return;
    setPrefs({ ...prefs, ...patch });
    try {
      const res = await api.updatePreferences(patch);
      setPrefs(res.preferences);
      notify('Preferences saved.', 'success');
    } catch (e: any) {
      notify(e.message, 'error');
      loadAll();
    }
  };

  const openAdd = (prov = 'gemini') => {
    setEditing(null);
    setFormProv(prov);
    setFormName('');
    setFormKey('');
    setFormModel('auto');
    setFormGroup('');
    setFormEnabled(true);
    setTestResult(null);
    loadModels(prov);
    setModalOpen(true);
  };

  const openEdit = (k: APIKeyItem) => {
    setEditing(k);
    setFormProv(k.provider);
    setFormName(k.key_name);
    setFormKey('');
    setFormModel(k.preferred_model || 'auto');
    setFormGroup(k.project_group_label || '');
    setFormEnabled(k.is_enabled);
    setTestResult(null);
    loadModels(k.provider);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editing) {
        await api.updateKey(editing.id, {
          key_name: formName.trim(),
          api_key: formKey.trim() || undefined,
          preferred_model: formModel === 'auto' ? undefined : formModel,
          project_group_label: formGroup.trim() || undefined,
          is_enabled: formEnabled,
        });
        notify('API key updated.', 'success');
      } else {
        await api.createKey({
          provider: formProv,
          key_name: formName.trim(),
          api_key: formKey.trim(),
          preferred_model: formModel === 'auto' ? undefined : formModel,
          project_group_label: formGroup.trim() || undefined,
          is_enabled: formEnabled,
        });
        notify('API key saved safely on the server!', 'success');
      }
      setModalOpen(false);
      setFormKey('');
      loadAll();
    } catch (err: any) {
      notify(err.message, 'error');
    }
  };

  const handleTestUnsaved = async () => {
    if (!formKey.trim()) return setTestResult({ ok: false, message: 'Enter an API key first.' });
    setTestingUnsaved(true);
    setTestResult(null);
    try {
      const res = await api.testUnsavedKey(formProv, formKey.trim());
      setTestResult(res);
    } catch (err: any) {
      setTestResult({ ok: false, message: err.message });
    } finally {
      setTestingUnsaved(false);
    }
  };

  const handleTestSaved = async (id: string) => {
    setTestingId(id);
    try {
      const res = await api.testSavedKey(id);
      notify(res.message, res.ok ? 'success' : 'error');
      loadAll();
    } finally {
      setTestingId(null);
    }
  };

  const commitOrder = async (updated: APIKeyItem[]) => {
    setKeys(updated);
    const res = await api.reorderKeys(updated.map((k) => k.id));
    setKeys(res.keys);
    notify('Key priority updated.', 'success');
  };

  const moveArrow = (item: APIKeyItem, dir: -1 | 1) => {
    const same = keys.filter((k) => k.provider === item.provider).sort((a, b) => a.priority - b.priority);
    const idx = same.findIndex((k) => k.id === item.id);
    const target = idx + dir;
    if (idx < 0 || target < 0 || target >= same.length) return;
    const nextSame = [...same];
    const [moved] = nextSame.splice(idx, 1);
    nextSame.splice(target, 0, moved);
    const others = keys.filter((k) => k.provider !== item.provider);
    commitOrder([...nextSame, ...others]);
  };

  const handleDropOn = (targetItem: APIKeyItem) => {
    if (!dragKeyId || dragKeyId === targetItem.id) return;
    const dragged = keys.find((k) => k.id === dragKeyId);
    if (!dragged || dragged.provider !== targetItem.provider) {
      notify('Drag keys within the same provider to reorder priority.', 'info');
      setDragKeyId(null);
      return;
    }
    const same = keys.filter((k) => k.provider === targetItem.provider).sort((a, b) => a.priority - b.priority);
    const fromIdx = same.findIndex((k) => k.id === dragKeyId);
    const toIdx = same.findIndex((k) => k.id === targetItem.id);
    const reordered = [...same];
    const [moved] = reordered.splice(fromIdx, 1);
    reordered.splice(toIdx, 0, moved);
    commitOrder([...reordered, ...keys.filter((k) => k.provider !== targetItem.provider)]);
    setDragKeyId(null);
  };

  const visible = filterProv === 'all' ? keys : keys.filter((k) => k.provider === filterProv);

  return (
    <div className="space-y-6 pb-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-black text-ink">AI &amp; Translation</h1>
          <p className="text-sm font-semibold text-ink-muted">
            Bring your own API keys, drag to set priority, and configure smart rotation.
          </p>
        </div>
        <button onClick={() => openAdd()} className="clay-btn-primary px-5 py-2.5 text-sm font-extrabold flex items-center gap-2">
          <Plus size={16} /> Add API Key
        </button>
      </div>

      <div className="rounded-2xl bg-mint-soft px-4 py-3 flex items-center gap-3 text-mint-deep text-xs font-bold">
        <ShieldCheck size={18} className="shrink-0" />
        Your API keys are stored safely on the server, always masked in the app, and never saved in browser storage.
      </div>

      {/* Mode Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {(
          [
            { id: 'auto', title: 'Automatic', sub: 'Cache → Your Keys → Local' },
            { id: 'my_keys', title: 'My API Keys', sub: 'Use your cloud providers only' },
            { id: 'local', title: 'Free Local', sub: 'Use offline models on server' },
          ] as Array<{ id: TranslationMode; title: string; sub: string }>
        ).map((m) => (
          <button
            key={m.id}
            onClick={() => patchPref({ translation_mode: m.id })}
            className={`clay-card p-5 text-left transition ${
              prefs?.translation_mode === m.id
                ? 'ring-2 ring-violet bg-violet-soft/60'
                : 'hover:bg-white'
            }`}
          >
            <div className="text-base font-black text-ink">{m.title}</div>
            <div className="text-xs font-semibold text-ink-muted mt-0.5">{m.sub}</div>
          </button>
        ))}
      </div>

      {/* Preferences Card */}
      {prefs && (
        <div className="clay-card p-6 grid grid-cols-1 md:grid-cols-2 gap-6">
          <div>
            <h3 className="text-sm font-black text-ink mb-2">Preferred Provider</h3>
            <div className="flex flex-wrap gap-2">
              {providers.map((p) => (
                <button
                  key={p.id}
                  onClick={() => patchPref({ preferred_provider: p.id })}
                  className={`px-4 py-2 rounded-full text-xs font-extrabold transition ${
                    prefs.preferred_provider === p.id
                      ? 'bg-violet text-white shadow-sm'
                      : 'bg-violet-soft text-violet-deep'
                  }`}
                >
                  {p.display_name}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-3">
            {[
              { key: 'rotation_enabled' as const, label: 'Automatic key rotation on temporary limits' },
              { key: 'respect_quota_groups' as const, label: 'Pause keys sharing an exhausted project quota' },
              { key: 'allow_local_fallback' as const, label: 'Fall back to local models when available' },
            ].map((item) => (
              <label key={item.key} className="flex items-center justify-between gap-3 cursor-pointer">
                <span className="text-xs font-bold text-ink">{item.label}</span>
                <input
                  type="checkbox"
                  checked={prefs[item.key]}
                  onChange={(e) => patchPref({ [item.key]: e.target.checked })}
                  className="w-4 h-4 accent-[#6B52D6]"
                />
              </label>
            ))}
          </div>
        </div>
      )}

      {/* API Key Cards (with Drag & Drop reorder) */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl font-black text-ink">
            Configured API Keys ({keys.length})
          </h2>
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => setFilterProv('all')}
              className={`px-3 py-1.5 rounded-full text-xs font-extrabold ${
                filterProv === 'all' ? 'bg-violet text-white' : 'bg-violet-soft text-violet-deep'
              }`}
            >
              All
            </button>
            {providers.map((p) => (
              <button
                key={p.id}
                onClick={() => setFilterProv(p.id)}
                className={`px-3 py-1.5 rounded-full text-xs font-extrabold ${
                  filterProv === p.id ? 'bg-violet text-white' : 'bg-violet-soft text-violet-deep'
                }`}
              >
                {p.display_name} ({p.key_count})
              </button>
            ))}
          </div>
        </div>

        {visible.length === 0 ? (
          <div className="clay-card p-10 text-center">
            <p className="text-sm font-bold text-ink-muted">No API keys added yet.</p>
            <button onClick={() => openAdd()} className="clay-btn-primary px-5 py-2 text-xs font-extrabold mt-3">
              Add Your First Key
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {visible.map((k) => (
              <div
                key={k.id}
                draggable
                onDragStart={() => setDragKeyId(k.id)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => handleDropOn(k)}
                className={`clay-card p-4 flex flex-wrap items-center justify-between gap-4 cursor-grab active:cursor-grabbing transition ${
                  dragKeyId === k.id ? 'opacity-60 ring-2 ring-violet' : ''
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <GripVertical size={18} className="text-ink-muted shrink-0" />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <ProviderBadge provider={k.provider} />
                      <span className="px-2 py-0.5 rounded-full bg-canvas-alt text-[11px] font-black text-ink">
                        P{k.priority}
                      </span>
                      <StatusBadge status={k.status} />
                      {k.project_group_label && (
                        <span className="text-[11px] font-bold text-violet">
                          Group: {k.project_group_label}
                        </span>
                      )}
                    </div>
                    <div className="text-sm font-black text-ink mt-1">{k.key_name}</div>
                    <div className="text-xs font-mono text-ink-secondary">{k.masked_key}</div>
                    {k.last_error && (
                      <div className="text-[11px] font-bold text-peach-deep mt-1">{k.last_error}</div>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    onClick={() => moveArrow(k, -1)}
                    title="Move up"
                    className="w-8 h-8 rounded-xl bg-violet-soft text-violet-deep flex items-center justify-center"
                  >
                    <ArrowUp size={14} />
                  </button>
                  <button
                    onClick={() => moveArrow(k, 1)}
                    title="Move down"
                    className="w-8 h-8 rounded-xl bg-violet-soft text-violet-deep flex items-center justify-center"
                  >
                    <ArrowDown size={14} />
                  </button>
                  <button
                    onClick={() => handleTestSaved(k.id)}
                    disabled={testingId === k.id}
                    className="clay-btn-secondary px-3 py-1.5 text-xs font-extrabold"
                  >
                    {testingId === k.id ? 'Testing…' : 'Test'}
                  </button>
                  <button
                    onClick={() => openEdit(k)}
                    className="w-8 h-8 rounded-xl bg-canvas-alt text-ink-secondary flex items-center justify-center"
                  >
                    <Pencil size={14} />
                  </button>
                  <button
                    onClick={async () => {
                      await api.deleteKey(k.id);
                      notify('API key deleted.', 'success');
                      loadAll();
                    }}
                    className="w-8 h-8 rounded-xl bg-peach-soft text-peach-deep flex items-center justify-center"
                  >
                    <Trash2 size={14} />
                  </button>
                  <input
                    type="checkbox"
                    checked={k.is_enabled}
                    onChange={async () => {
                      await api.updateKey(k.id, { is_enabled: !k.is_enabled });
                      loadAll();
                    }}
                    className="w-4 h-4 accent-[#1F6B43] ml-1"
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Add / Edit Key Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-ink/35 backdrop-blur-sm flex items-center justify-center p-4">
          <form onSubmit={handleSave} className="clay-card p-6 w-full max-w-lg space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-xl font-black text-ink">
                {editing ? 'Edit API Key' : 'Add AI API Key'}
              </h3>
              <button type="button" onClick={() => setModalOpen(false)}>
                <X size={20} className="text-ink-muted" />
              </button>
            </div>

            {!editing && (
              <div>
                <label className="block text-xs font-bold text-ink-secondary mb-1">Provider</label>
                <div className="flex gap-2">
                  {providers.map((p) => (
                    <button
                      type="button"
                      key={p.id}
                      onClick={() => {
                        setFormProv(p.id);
                        loadModels(p.id);
                      }}
                      className={`px-4 py-2 rounded-full text-xs font-extrabold ${
                        formProv === p.id ? 'bg-violet text-white' : 'bg-violet-soft text-violet-deep'
                      }`}
                    >
                      {p.display_name}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-ink-secondary mb-1">Custom Key Name</label>
              <input
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
                placeholder="e.g. Gemini Personal 1"
                required
                className="clay-input w-full px-3.5 py-2.5 text-sm font-semibold"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-ink-secondary mb-1">
                {editing ? 'Replace API Key (optional)' : 'API Key'}
              </label>
              <input
                type="password"
                value={formKey}
                onChange={(e) => setFormKey(e.target.value)}
                required={!editing}
                placeholder={formProv === 'gemini' ? 'AIza…' : formProv === 'openrouter' ? 'sk-or-v1-…' : 'gsk_…'}
                className="clay-input w-full px-3.5 py-2.5 text-sm font-mono"
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-ink-secondary mb-1">
                  Quota Group Label (optional)
                </label>
                <input
                  value={formGroup}
                  onChange={(e) => setFormGroup(e.target.value)}
                  placeholder="e.g. Project A"
                  className="clay-input w-full px-3 py-2 text-xs font-semibold"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-ink-secondary mb-1">Preferred Model</label>
                <select
                  value={formModel}
                  onChange={(e) => setFormModel(e.target.value)}
                  className="clay-input w-full px-3 py-2 text-xs font-bold"
                >
                  <option value="auto">Auto (Recommended)</option>
                  {(modelsByProv[formProv] || []).map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.display_name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={formEnabled}
                onChange={(e) => setFormEnabled(e.target.checked)}
                className="w-4 h-4 accent-[#6B52D6]"
              />
              <span className="text-xs font-bold text-ink">Enable this key right away</span>
            </label>

            {testResult && (
              <div
                className={`p-3 rounded-xl text-xs font-bold ${
                  testResult.ok ? 'bg-mint-soft text-mint-deep' : 'bg-peach-soft text-peach-deep'
                }`}
              >
                {testResult.message}
              </div>
            )}

            <div className="flex gap-3 pt-2">
              <button
                type="button"
                onClick={handleTestUnsaved}
                disabled={testingUnsaved}
                className="clay-btn-secondary flex-1 py-2.5 text-xs font-extrabold"
              >
                {testingUnsaved ? 'Testing…' : 'Test Connection'}
              </button>
              <button type="submit" className="clay-btn-primary flex-1 py-2.5 text-xs font-extrabold">
                {editing ? 'Save Changes' : 'Save Key'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
