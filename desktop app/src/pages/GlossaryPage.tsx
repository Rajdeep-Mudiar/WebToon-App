import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Plus, Trash2 } from 'lucide-react';
import { api } from '../api/client';
import type { GlossaryEntry } from '../api/types';

interface Props {
  comicId: string;
  comicTitle: string;
  onBack: () => void;
  notify: (msg: string, kind?: 'success' | 'error' | 'info') => void;
}

export const GlossaryPage: React.FC<Props> = ({ comicId, comicTitle, onBack, notify }) => {
  const [entries, setEntries] = useState<GlossaryEntry[]>([]);
  const [orig, setOrig] = useState('');
  const [trans, setTrans] = useState('');
  const [ttype, setTtype] = useState<'character' | 'attack' | 'honorific' | 'term'>('character');
  const [desc, setDesc] = useState('');

  const load = useCallback(() => {
    api.listGlossary(comicId).then((r) => setEntries(r.entries));
  }, [comicId]);

  useEffect(() => {
    load();
  }, [load]);

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    await api.upsertGlossary(comicId, {
      original_term: orig.trim(),
      translated_term: trans.trim(),
      term_type: ttype,
      description: desc.trim(),
    });
    setOrig('');
    setTrans('');
    setDesc('');
    notify('Glossary saved! Cached pages will refresh with this term.', 'success');
    load();
  };

  return (
    <div className="space-y-6 pb-8">
      <button onClick={onBack} className="clay-btn-secondary px-4 py-2 text-xs font-extrabold inline-flex items-center gap-1.5">
        <ArrowLeft size={15} /> Back to Comic
      </button>

      <div>
        <h1 className="text-3xl font-black text-ink">Glossary &amp; Memory</h1>
        <p className="text-sm font-semibold text-ink-muted">{comicTitle}</p>
      </div>

      <form onSubmit={add} className="clay-card p-5 grid grid-cols-1 md:grid-cols-5 gap-3 items-end">
        <div>
          <label className="block text-xs font-bold text-ink-secondary mb-1">Original</label>
          <input value={orig} onChange={(e) => setOrig(e.target.value)} required className="clay-input w-full px-3 py-2 text-sm" placeholder="先輩" />
        </div>
        <div>
          <label className="block text-xs font-bold text-ink-secondary mb-1">Translation</label>
          <input value={trans} onChange={(e) => setTrans(e.target.value)} required className="clay-input w-full px-3 py-2 text-sm" placeholder="senpai" />
        </div>
        <div>
          <label className="block text-xs font-bold text-ink-secondary mb-1">Type</label>
          <select value={ttype} onChange={(e) => setTtype(e.target.value as any)} className="clay-input w-full px-3 py-2 text-sm font-bold">
            <option value="character">Character</option>
            <option value="honorific">Honorific</option>
            <option value="attack">Attack</option>
            <option value="term">Term</option>
          </select>
        </div>
        <div>
          <label className="block text-xs font-bold text-ink-secondary mb-1">Note</label>
          <input value={desc} onChange={(e) => setDesc(e.target.value)} className="clay-input w-full px-3 py-2 text-sm" placeholder="Optional note" />
        </div>
        <button type="submit" className="clay-btn-primary py-2.5 text-xs font-extrabold flex items-center justify-center gap-1.5">
          <Plus size={15} /> Add Term
        </button>
      </form>

      <div className="clay-card p-5 divide-y divide-canvas-alt">
        {entries.length === 0 ? (
          <p className="text-xs font-semibold text-ink-muted py-4 text-center">No glossary terms yet.</p>
        ) : (
          entries.map((e) => (
            <div key={e.id} className="py-3 flex items-center justify-between gap-4">
              <div>
                <div className="text-sm font-black text-ink">
                  {e.original_term} → <span className="text-violet-deep">{e.translated_term}</span>
                  <span className="ml-2 px-2 py-0.5 rounded-full bg-sakura-soft text-sakura-deep text-[10px] font-extrabold uppercase">
                    {e.term_type}
                  </span>
                </div>
                {e.description && <p className="text-xs text-ink-muted">{e.description}</p>}
              </div>
              <button
                onClick={async () => {
                  await api.deleteGlossary(comicId, e.id);
                  load();
                }}
                className="w-8 h-8 rounded-xl bg-peach-soft text-peach-deep flex items-center justify-center"
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
