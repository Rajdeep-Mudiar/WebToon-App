import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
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
import { useConnection } from '../context/ConnectionContext';
import type {
  APIKeyItem,
  LocalModelProbeResult,
  ProviderConfig,
  ProviderModel,
  TranslationMode,
  TranslationPreferences,
} from '../api/types';
import { ProviderBadge, StatusBadge } from '../components/ui';

interface Props {
  notify: (msg: string, kind?: 'success' | 'error' | 'info') => void;
  embedded?: boolean;
}

export const AISettingsPage: React.FC<Props> = ({ notify, embedded = false }) => {
  const { connectionMode, serverUrl, connectionEpoch } = useConnection();
  const [providers, setProviders] = useState<ProviderConfig[]>([]);
  const [keys, setKeys] = useState<APIKeyItem[]>([]);
  const [prefs, setPrefs] = useState<TranslationPreferences | null>(null);
  const [localProbe, setLocalProbe] = useState<LocalModelProbeResult | null>(null);
  const [modelsByProv, setModelsByProv] = useState<Record<string, ProviderModel[]>>({});
  const [filterProv, setFilterProv] = useState('all');
  const [dragKeyId, setDragKeyId] = useState<string | null>(null);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<APIKeyItem | null>(null);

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
    setLoadError(null);
    try {
      const [p, k, pr, lm] = await Promise.all([
        api.listProviders(),
        api.listKeys(),
        api.getPreferences(),
        api.listLocalModels().catch(() => null),
      ]);
      setProviders(p.providers);
      setKeys(k.keys);
      setPrefs(pr.preferences);
      setLocalProbe(lm);
    } catch (e: any) {
      const msg = e?.message || 'Could not load AI settings.';
      setLoadError(msg);
      notify(msg, 'error');
    }
  }, [notify]);

  useEffect(() => {
    loadAll();
  }, [loadAll, connectionEpoch]);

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
    const prev = prefs;
    const nextPatch: Partial<TranslationPreferences> = { ...patch };
    if (patch.preferred_provider) {
      const others = (prefs.provider_order || ['gemini', 'openrouter', 'groq']).filter(
        (id) => id !== patch.preferred_provider
      );
      nextPatch.provider_order = [patch.preferred_provider, ...others];
    }
    setPrefs({ ...prefs, ...nextPatch });
    try {
      const res = await api.updatePreferences(nextPatch);
      setPrefs(res.preferences);
      notify('Routing preferences saved.', 'success');
    } catch (e: any) {
      setPrefs(prev);
      notify(e.message, 'error');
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
          preferred_model: formModel === 'auto' ? '' : formModel,
          project_group_label: formGroup.trim(),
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
        notify(
          connectionMode === 'builtin'
            ? 'API key locked safely on this device!'
            : 'API key saved safely on your Custom Server!',
          'success'
        );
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
      await loadAll();
    } catch (err: any) {
      notify(err?.message || 'Could not test API key.', 'error');
    } finally {
      setTestingId(null);
    }
  };

  const commitOrder = async (updated: APIKeyItem[]) => {
    const prev = keys;
    setKeys(updated);
    try {
      const res = await api.reorderKeys(updated.map((k) => k.id));
      setKeys(res.keys);
      notify('Key priority updated.', 'success');
    } catch (err: any) {
      setKeys(prev);
      notify(err?.message || 'Could not reorder keys.', 'error');
    }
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

  // Always compute counts live from `keys` so tabs never go stale
  const countFor = (provId: string) => keys.filter((k) => k.provider === provId).length;
  const visible = (filterProv === 'all' ? keys : keys.filter((k) => k.provider === filterProv))
    .slice()
    .sort((a, b) => a.provider.localeCompare(b.provider) || a.priority - b.priority);
  const localFallbackReady = Boolean(localProbe?.sidecar_connected && localProbe?.ocr_ready && localProbe?.translation_ready);

  return (
    <div className="space-y-6 pb-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          {embedded ? (
            <h2 className="text-xl font-black text-ink">AI &amp; Translation</h2>
          ) : (
            <h1 className="text-3xl font-black text-ink">AI &amp; Translation</h1>
          )}
          <p className="text-xs font-semibold text-ink-muted">
            Bring your own API keys, drag to set priority, and configure smart rotation.
          </p>
        </div>
        <button onClick={() => openAdd()} className="clay-btn-primary px-5 py-2.5 text-sm font-extrabold flex items-center gap-2">
          <Plus size={16} /> Add API Key
        </button>
      </div>

      {/* Honest Storage & Mode Banner */}
      <div className="rounded-2xl bg-mint-soft px-4 py-3 flex items-center justify-between gap-3 text-mint-deep text-xs font-bold">
        <div className="flex items-center gap-3">
          <ShieldCheck size={18} className="shrink-0" />
          <span>
            {connectionMode === 'builtin'
              ? 'Built-in Mode: Your API keys are stored encrypted inside this device’s private app vault, always masked in the app, and never saved in browser storage.'
              : `Custom Server Mode (${serverUrl}): Your API keys are stored encrypted on your server, always masked in the app, and never saved in browser storage.`}
          </span>
        </div>
        <span className="px-2.5 py-1 rounded-full bg-white/80 text-[10px] font-black uppercase shrink-0">
          {connectionMode === 'builtin' ? 'Local Vault' : 'Custom Server'}
        </span>
      </div>

      {loadError && (
        <div className="rounded-2xl bg-peach-soft px-4 py-3 flex items-center gap-3 text-peach-deep text-xs font-bold">
          <AlertTriangle size={18} className="shrink-0" />
          <span>{loadError}</span>
        </div>
      )}

      {/* Mode Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {(
          [
            { id: 'auto', title: 'Automatic', sub: localFallbackReady ? 'Cache → Your Keys → Local' : 'Cache → Your Keys (no local server)' },
            { id: 'my_keys', title: 'My API Keys', sub: 'Use your cloud providers only' },
            { id: 'local', title: 'Free Local', sub: localFallbackReady ? 'Offline packs ready on server' : 'Requires Custom Server packs' },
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
            <div className="flex items-center justify-between gap-2">
              <div className="text-base font-black text-ink">{m.title}</div>
              {prefs?.translation_mode === m.id && (
                <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-violet text-white">
                  Active
                </span>
              )}
            </div>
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
              {providers.map((p) => {
                const cnt = countFor(p.id);
                return (
                  <button
                    key={p.id}
                    onClick={() => patchPref({ preferred_provider: p.id })}
                    className={`px-4 py-2 rounded-full text-xs font-extrabold transition ${
                      prefs.preferred_provider === p.id
                        ? 'bg-violet text-white shadow-sm'
                        : 'bg-violet-soft text-violet-deep'
                    }`}
                  >
                    {p.display_name} ({cnt})
                  </button>
                );
              })}
            </div>
            {countFor(prefs.preferred_provider) === 0 && (
              <p className="text-[11px] font-bold text-peach-deep mt-2">
                No key added for this preferred provider yet — requests will fall back to your next enabled key.
              </p>
            )}
          </div>

          <div className="space-y-3">
            {[
              { key: 'rotation_enabled' as const, label: 'Automatic key rotation on temporary limits', hint: 'Cycles to next eligible key/provider on 429 or transient errors' },
              { key: 'respect_quota_groups' as const, label: 'Pause keys sharing an exhausted project quota', hint: 'Avoids retrying keys that share the same quota group' },
              {
                key: 'allow_local_fallback' as const,
                label: 'Fall back to local models when available',
                hint: localFallbackReady
                  ? 'Offline OCR and translation packs are ready on your server.'
                  : 'Currently unavailable — no connected server with installed offline packs.',
              },
            ].map((item) => (
              <label key={item.key} className="flex items-start justify-between gap-3 cursor-pointer">
                <div>
                  <span className="block text-xs font-bold text-ink">{item.label}</span>
                  <span className="block text-[11px] font-semibold text-ink-muted">{item.hint}</span>
                </div>
                <input
                  type="checkbox"
                  checked={prefs[item.key]}
                  onChange={(e) => patchPref({ [item.key]: e.target.checked })}
                  className="w-4 h-4 mt-0.5 accent-[#6B52D6] shrink-0"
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
              All ({keys.length})
            </button>
            {providers.map((p) => (
              <button
                key={p.id}
                onClick={() => setFilterProv(p.id)}
                className={`px-3 py-1.5 rounded-full text-xs font-extrabold ${
                  filterProv === p.id ? 'bg-violet text-white' : 'bg-violet-soft text-violet-deep'
                }`}
              >
                {p.display_name} ({countFor(p.id)})
              </button>
            ))}
          </div>
        </div>

        {visible.length === 0 ? (
          <div className="clay-card p-10 text-center">
            <p className="text-sm font-bold text-ink-muted">
              {filterProv === 'all' ? 'No API keys added yet.' : `No keys added for this provider yet.`}
            </p>
            <button
              onClick={() => openAdd(filterProv === 'all' ? 'gemini' : filterProv)}
              className="clay-btn-primary px-5 py-2 text-xs font-extrabold mt-3"
            >
              Add Your First Key
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {visible.map((k) => {
              const sameGroup = keys
                .filter((x) => x.provider === k.provider)
                .sort((a, b) => a.priority - b.priority);
              const pos = sameGroup.findIndex((x) => x.id === k.id);
              const isFirst = pos <= 0;
              const isLast = pos >= sameGroup.length - 1;
              return (
                <div
                  key={k.id}
                  draggable={sameGroup.length > 1}
                  onDragStart={() => setDragKeyId(k.id)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => handleDropOn(k)}
                  className={`clay-card p-4 flex flex-wrap items-center justify-between gap-4 transition ${
                    sameGroup.length > 1 ? 'cursor-grab active:cursor-grabbing' : ''
                  } ${dragKeyId === k.id ? 'opacity-60 ring-2 ring-violet' : ''} ${
                    !k.is_enabled ? 'opacity-75' : ''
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
                        <span className="text-[11px] font-semibold text-ink-muted">
                          Model: {k.preferred_model || 'Auto'}
                        </span>
                        {k.project_group_label && (
                          <span className="text-[11px] font-bold text-violet">
                            Group: {k.project_group_label}
                          </span>
                        )}
                      </div>
                      <div className="text-sm font-black text-ink mt-1">{k.key_name}</div>
                      <div className="text-xs font-mono text-ink-secondary">
                        {k.masked_key} · {k.requests_count} req · {k.success_count} ok · {k.failure_count} err
                        {k.last_used_at ? ` · Last used ${k.last_used_at.slice(0, 10)}` : ''}
                      </div>
                      {k.last_error && (
                        <div className="text-[11px] font-bold text-peach-deep mt-1">{k.last_error}</div>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      onClick={() => moveArrow(k, -1)}
                      disabled={isFirst}
                      title="Move up"
                      className="w-8 h-8 rounded-xl bg-violet-soft text-violet-deep flex items-center justify-center disabled:opacity-35"
                    >
                      <ArrowUp size={14} />
                    </button>
                    <button
                      onClick={() => moveArrow(k, 1)}
                      disabled={isLast}
                      title="Move down"
                      className="w-8 h-8 rounded-xl bg-violet-soft text-violet-deep flex items-center justify-center disabled:opacity-35"
                    >
                      <ArrowDown size={14} />
                    </button>
                    <button
                      onClick={() => handleTestSaved(k.id)}
                      disabled={testingId === k.id}
                      className="clay-btn-secondary px-3 py-1.5 text-xs font-extrabold disabled:opacity-60"
                    >
                      {testingId === k.id ? 'Testing…' : 'Test'}
                    </button>
                    <button
                      onClick={() => openEdit(k)}
                      title="Edit key"
                      className="w-8 h-8 rounded-xl bg-canvas-alt text-ink-secondary flex items-center justify-center"
                    >
                      <Pencil size={14} />
                    </button>
                    <button
                      onClick={() => setConfirmDelete(k)}
                      title="Delete key"
                      className="w-8 h-8 rounded-xl bg-peach-soft text-peach-deep flex items-center justify-center"
                    >
                      <Trash2 size={14} />
                    </button>
                    <input
                      type="checkbox"
                      checked={k.is_enabled}
                      title={k.is_enabled ? 'Disable key' : 'Enable key'}
                      onChange={async () => {
                        try {
                          await api.updateKey(k.id, { is_enabled: !k.is_enabled });
                          await loadAll();
                        } catch (err: any) {
                          notify(err?.message || 'Could not update key status.', 'error');
                        }
                      }}
                      className="w-4 h-4 accent-[#1F6B43] ml-1"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Delete Confirm Modal */}
      {confirmDelete && (
        <div className="fixed inset-0 z-50 bg-ink/35 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="clay-card p-6 w-full max-w-sm space-y-4">
            <h3 className="text-lg font-black text-ink">Remove API Key?</h3>
            <p className="text-xs font-semibold text-ink-secondary">
              Delete <strong>{confirmDelete.key_name}</strong> ({confirmDelete.masked_key}) permanently?
            </p>
            <div className="flex gap-2 justify-end">
              <button onClick={() => setConfirmDelete(null)} className="clay-btn-secondary px-4 py-2 text-xs font-extrabold">
                Cancel
              </button>
              <button
                onClick={async () => {
                  const target = confirmDelete;
                  setConfirmDelete(null);
                  try {
                    await api.deleteKey(target.id);
                    notify('API key deleted.', 'success');
                    await loadAll();
                  } catch (err: any) {
                    notify(err?.message || 'Delete failed.', 'error');
                  }
                }}
                className="px-4 py-2 rounded-full bg-peach-deep text-white text-xs font-extrabold"
              >
                Delete Key
              </button>
            </div>
          </div>
        </div>
      )}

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
