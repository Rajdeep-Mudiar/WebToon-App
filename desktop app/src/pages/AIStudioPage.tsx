import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  BookmarkPlus,
  CheckCircle2,
  Copy,
  Download,
  Eraser,
  HardDrive,
  Image as ImageIcon,
  Info,
  KeyRound,
  Maximize2,
  Server,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import { api, getDefaultImageServerUrl, isLocalHostUrl } from '../api/client';
import { useConnection } from '../context/ConnectionContext';
import type {
  DashboardData,
  PromptEnhanceResult,
  StudioArtworkItem,
  StudioTab,
} from '../api/types';
import { ProviderBadge, StatusBadge } from '../components/ui';

interface Props {
  onNavigate: (page: string, param?: string) => void;
  notify: (msg: string, kind?: 'success' | 'error' | 'info') => void;
}

const STUDIO_STATE_KEY = 'kawaiitoon_desktop_studio_state';
const STUDIO_GALLERY_KEY = 'kawaiitoon_desktop_studio_gallery';

const STUDIO_MODELS = [
  'KawaiiAnime v2.0 (SDXL)',
  'ShoujoPastel v1.4 (SDXL)',
  'ManhwaCrisp Lineart (SDXL)',
];

const ASPECT_RATIOS: Record<string, { w: number; h: number; label: string }> = {
  '1:1': { w: 1024, h: 1024, label: '1:1 Square' },
  '3:4': { w: 832, h: 1152, label: '3:4 Portrait' },
  '4:3': { w: 1152, h: 832, label: '4:3 Landscape' },
  '9:16': { w: 720, h: 1280, label: '9:16 Webtoon' },
  '16:9': { w: 1280, h: 720, label: '16:9 Wide' },
};

const STUDIO_TABS: Array<{ id: StudioTab; label: string; icon: any }> = [
  { id: 'txt2img', label: 'Text-to-Image', icon: Sparkles },
  { id: 'img2img', label: 'Image-to-Image', icon: ImageIcon },
  { id: 'upscale', label: 'Upscaler', icon: Maximize2 },
  { id: 'inpaint', label: 'Inpainting / Redraw', icon: Eraser },
  { id: 'prompt_enhancer', label: 'Prompt Enhancer', icon: Wand2 },
];

export const AIStudioPage: React.FC<Props> = ({ onNavigate, notify }) => {
  const {
    connectionEpoch,
    imageServerUrl,
    imageServerHealth,
    saveImageServerUrl,
    setImageServerHealth,
  } = useConnection();

  const [section, setSection] = useState<'usage' | 'workbench'>('usage');
  const [data, setData] = useState<DashboardData | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);

  // Workbench persisted state
  const [tab, setTab] = useState<StudioTab>('txt2img');
  const [model, setModel] = useState(STUDIO_MODELS[0]);
  const [prompt, setPrompt] = useState('Pastel library courtyard at sunset, young comic artist holding glowing sketchbook, soft cel shading');
  const [negativePrompt, setNegativePrompt] = useState('blurry, distorted anatomy, extra fingers, watermark, low contrast');
  const [aspectRatio, setAspectRatio] = useState('3:4');
  const [steps, setSteps] = useState(28);
  const [cfgScale, setCfgScale] = useState(7);
  const [batchCount, setBatchCount] = useState(1);
  const [controlNet, setControlNet] = useState(false);
  const [mangaColor, setMangaColor] = useState(true);
  const [draftImgUrl, setDraftImgUrl] = useState(imageServerUrl || getDefaultImageServerUrl());
  const [sourceImageDataUrl, setSourceImageDataUrl] = useState<string | null>(null);

  const [gallery, setGallery] = useState<StudioArtworkItem[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(STUDIO_GALLERY_KEY) || '[]');
    } catch {
      return [];
    }
  });
  const [activeArt, setActiveArt] = useState<StudioArtworkItem | null>(null);

  // Execution state
  const [generating, setGenerating] = useState(false);
  const [genError, setGenError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  // Prompt enhancer state
  const [enhancing, setEnhancing] = useState(false);
  const [enhanced, setEnhanced] = useState<PromptEnhanceResult | null>(null);

  // Hydrate persisted controls
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STUDIO_STATE_KEY) || 'null');
      if (saved) {
        if (saved.tab) setTab(saved.tab);
        if (saved.model) setModel(saved.model);
        if (typeof saved.prompt === 'string') setPrompt(saved.prompt);
        if (typeof saved.negativePrompt === 'string') setNegativePrompt(saved.negativePrompt);
        if (saved.aspectRatio && ASPECT_RATIOS[saved.aspectRatio]) setAspectRatio(saved.aspectRatio);
        if (typeof saved.steps === 'number') setSteps(saved.steps);
        if (typeof saved.cfgScale === 'number') setCfgScale(saved.cfgScale);
        if (typeof saved.batchCount === 'number') setBatchCount(saved.batchCount);
        if (typeof saved.controlNet === 'boolean') setControlNet(saved.controlNet);
        if (typeof saved.mangaColor === 'boolean') setMangaColor(saved.mangaColor);
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(
        STUDIO_STATE_KEY,
        JSON.stringify({
          tab,
          model,
          prompt,
          negativePrompt,
          aspectRatio,
          steps,
          cfgScale,
          batchCount,
          controlNet,
          mangaColor,
        })
      );
    } catch {
      // ignore
    }
  }, [tab, model, prompt, negativePrompt, aspectRatio, steps, cfgScale, batchCount, controlNet, mangaColor]);

  useEffect(() => {
    try {
      localStorage.setItem(STUDIO_GALLERY_KEY, JSON.stringify(gallery.slice(0, 12)));
    } catch {
      // ignore quota errors
    }
  }, [gallery]);

  const loadDashboard = useCallback(async () => {
    setLoadErr(null);
    try {
      const res = await api.getDashboard();
      setData(res);
    } catch (err: any) {
      setLoadErr(err?.message || 'Could not load usage analytics.');
    }
  }, []);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard, connectionEpoch]);

  const imageServerConnected = imageServerHealth.status === 'online';

  const testImageServer = async () => {
    saveImageServerUrl(draftImgUrl);
    setImageServerHealth({ status: 'checking', message: 'Checking image server…' });
    const res = await api.checkServerHealth(draftImgUrl, 'image');
    setImageServerHealth({
      status: res.ok ? 'online' : 'offline',
      latencyMs: res.latency_ms,
      message: res.message,
      checkedAt: res.checked_at,
    });
    notify(res.message, res.ok ? 'success' : 'error');
  };

  const handleEnhance = async () => {
    setEnhancing(true);
    setEnhanced(null);
    setGenError(null);
    try {
      const res = await api.enhancePrompt({
        prompt,
        negative_prompt: negativePrompt,
        style_preset: model,
        manga_color: mangaColor,
      });
      setEnhanced(res);
      if (res.ok) {
        notify(`Prompt enhanced via ${res.provider}!`, 'success');
      } else {
        notify(res.error_message || 'Could not enhance prompt.', 'error');
      }
    } catch (err: any) {
      notify(err?.message || 'Prompt enhancer failed.', 'error');
    } finally {
      setEnhancing(false);
    }
  };

  const handleImageAction = async (kind: 'txt2img' | 'img2img' | 'upscale' | 'inpaint') => {
    if (!imageServerConnected || !imageServerUrl) {
      const msg =
        'Connect a reachable SDXL-compatible Image Server (e.g. Automatic1111 on localhost:7860) first.';
      setGenError(msg);
      notify(msg, 'info');
      return;
    }
    if ((kind === 'img2img' || kind === 'upscale' || kind === 'inpaint') && !sourceImageDataUrl && !activeArt?.image_data_url) {
      const msg = 'Upload or select a source image first.';
      setGenError(msg);
      notify(msg, 'error');
      return;
    }

    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setGenerating(true);
    setGenError(null);

    const dims = ASPECT_RATIOS[aspectRatio] || ASPECT_RATIOS['3:4'];
    const baseImg = sourceImageDataUrl || activeArt?.image_data_url || '';
    const fullPrompt = mangaColor ? `${prompt}, manga color illustration, clean lineart` : prompt;

    try {
      let res: { images: string[] };
      if (kind === 'upscale') {
        res = await api.runImageServerAction(
          imageServerUrl,
          '/sdapi/v1/extra-single-image',
          {
            image: baseImg.replace(/^data:image\/\w+;base64,/, ''),
            upscaling_resize: 2,
          },
          ctrl.signal
        );
      } else if (kind === 'img2img' || kind === 'inpaint') {
        res = await api.runImageServerAction(
          imageServerUrl,
          '/sdapi/v1/img2img',
          {
            init_images: [baseImg.replace(/^data:image\/\w+;base64,/, '')],
            prompt: fullPrompt,
            negative_prompt: negativePrompt,
            steps,
            cfg_scale: cfgScale,
            denoising_strength: kind === 'inpaint' ? 0.55 : 0.65,
            width: dims.w,
            height: dims.h,
            batch_size: batchCount,
          },
          ctrl.signal
        );
      } else {
        res = await api.runImageServerAction(
          imageServerUrl,
          '/sdapi/v1/txt2img',
          {
            prompt: fullPrompt,
            negative_prompt: negativePrompt,
            steps,
            cfg_scale: cfgScale,
            width: dims.w,
            height: dims.h,
            batch_size: batchCount,
          },
          ctrl.signal
        );
      }

      if (ctrl.signal.aborted) return;
      const created: StudioArtworkItem[] = res.images.map((b64, idx) => ({
        id: `art-${Date.now()}-${idx}`,
        mode: kind,
        model,
        prompt: fullPrompt,
        negative_prompt: negativePrompt,
        aspect_ratio: aspectRatio,
        steps,
        cfg_scale: cfgScale,
        batch_count: batchCount,
        controlnet_enabled: controlNet,
        manga_color_preset: mangaColor,
        image_data_url: b64.startsWith('data:') ? b64 : `data:image/png;base64,${b64}`,
        created_at: new Date().toISOString(),
        saved_to_library: false,
      }));
      setGallery((prev) => [...created, ...prev].slice(0, 12));
      setActiveArt(created[0] || null);
      notify(`Created ${created.length} artwork image${created.length === 1 ? '' : 's'}!`, 'success');
    } catch (err: any) {
      if (ctrl.signal.aborted) {
        notify('Generation cancelled.', 'info');
      } else {
        const msg = err?.message || 'Artwork request failed.';
        setGenError(msg);
        notify(msg, 'error');
      }
    } finally {
      setGenerating(false);
    }
  };

  const handleSaveToLibrary = (art: StudioArtworkItem) => {
    setGallery((prev) =>
      prev.map((x) => (x.id === art.id ? { ...x, saved_to_library: true } : x))
    );
    setActiveArt({ ...art, saved_to_library: true });
    notify('Saved artwork metadata to your local Studio Library!', 'success');
  };

  const handleDownload = (art: StudioArtworkItem) => {
    const a = document.createElement('a');
    a.href = art.image_data_url;
    a.download = `kawaiitoon-${art.mode}-${art.id}.png`;
    a.click();
    notify('Download started.', 'success');
  };

  const handleUploadSource = (file?: File) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setSourceImageDataUrl(String(reader.result || ''));
    reader.readAsDataURL(file);
  };

  const trendRows = data?.daily_trend || [];
  const totalChartActivity = trendRows.reduce(
    (sum, d) => sum + d.pages + d.cache_hits + (d.failed || 0),
    0
  );
  const maxBar = Math.max(
    1,
    ...trendRows.map((d) => d.pages + d.cache_hits + (d.failed || 0))
  );
  const yMid = Math.ceil(maxBar / 2);

  return (
    <div className="space-y-6 pb-8">
      <div className="clay-card p-6 bg-gradient-to-r from-violet-soft via-white to-sakura-soft flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <img src="/assets/mascot_ai_robot.png" alt="" className="w-16 h-16 rounded-2xl bg-white p-1 shadow-sm" />
          <div>
            <h1 className="text-2xl font-black text-ink">AI Translation Studio</h1>
            <p className="text-xs font-bold text-ink-secondary">
              Track translation usage, enhance comic prompts, or connect an optional SDXL image server.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => onNavigate('settings', 'ai-keys')} className="clay-btn-primary px-4 py-2 text-xs font-extrabold flex items-center gap-1.5">
            <KeyRound size={14} /> Manage Keys
          </button>
          <button onClick={() => onNavigate('settings', 'local-models')} className="clay-btn-secondary px-4 py-2 text-xs font-extrabold flex items-center gap-1.5">
            <HardDrive size={14} /> Local Models
          </button>
        </div>
      </div>

      {/* Top Section Switcher */}
      <div className="flex bg-canvas-alt p-1 rounded-full max-w-sm">
        <button
          onClick={() => setSection('usage')}
          className={`flex-1 py-2 rounded-full text-xs font-extrabold transition ${
            section === 'usage' ? 'bg-white text-violet-deep shadow-sm' : 'text-ink-muted'
          }`}
        >
          Usage &amp; Health
        </button>
        <button
          onClick={() => setSection('workbench')}
          className={`flex-1 py-2 rounded-full text-xs font-extrabold transition ${
            section === 'workbench' ? 'bg-white text-violet-deep shadow-sm' : 'text-ink-muted'
          }`}
        >
          Creative Workbench
        </button>
      </div>

      {section === 'usage' ? (
        loadErr ? (
          <div className="clay-card p-6 text-peach-deep text-sm font-bold">{loadErr}</div>
        ) : !data ? (
          <div className="h-64 rounded-[28px] bg-violet-soft/50 animate-pulse" />
        ) : (
          <div className="space-y-6">
            {/* KPIs */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              {[
                {
                  label: 'Translated Pages',
                  val: data.summary.total_translated_pages,
                  sub: `${data.summary.successful_requests}/${data.summary.total_requests} req ok`,
                  cls: 'bg-violet-soft text-violet-deep',
                },
                {
                  label: 'Cache Hit Rate',
                  val: `${data.summary.cache_hit_rate}%`,
                  sub: `${data.summary.cache_hits} hits · ${data.summary.shared_cache_entries} cached`,
                  cls: 'bg-mint-soft text-mint-deep',
                },
                {
                  label: 'Observed Tokens',
                  val: data.summary.estimated_total_tokens.toLocaleString(),
                  sub:
                    data.summary.failed_requests > 0
                      ? `${data.summary.failed_requests} failed attempt${data.summary.failed_requests === 1 ? '' : 's'}`
                      : 'Across live requests',
                  cls: 'bg-sakura-soft text-sakura-deep',
                },
                {
                  label: 'Local Offline',
                  val: data.summary.local_translations_completed,
                  sub: 'No cloud quota used',
                  cls: 'bg-sky-soft text-sky-deep',
                },
              ].map((k) => (
                <div key={k.label} className={`rounded-[22px] p-5 ${k.cls}`}>
                  <div className="text-2xl font-black">{k.val}</div>
                  <div className="text-xs font-bold opacity-90 mt-0.5">{k.label}</div>
                  <div className="text-[11px] font-semibold opacity-70 mt-1">{k.sub}</div>
                </div>
              ))}
            </div>

            <div className="clay-card p-4 flex items-center gap-3 text-xs font-semibold text-ink-secondary">
              <Info size={16} className="text-violet shrink-0" />
              <span>
                <strong>{data.quota_transparency.label}:</strong> {data.quota_transparency.message}
              </span>
            </div>

            {/* Multi-Day Stacked Activity Chart */}
            <div className="clay-card p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-black text-ink">Recent Activity (7 Days)</h2>
                  <p className="text-[11px] font-semibold text-ink-muted">
                    Translated pages, cache hits, and failed attempts per day.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-3 text-[11px] font-bold text-ink-secondary">
                  <span className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-violet inline-block" /> Pages
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-mint-deep inline-block" /> Cache Hits
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-peach-deep inline-block" /> Failed
                  </span>
                </div>
              </div>

              {totalChartActivity === 0 ? (
                <div className="h-40 rounded-2xl bg-canvas flex flex-col items-center justify-center text-center px-6">
                  <p className="text-sm font-extrabold text-ink-secondary">No activity in the last 7 days</p>
                  <p className="text-xs font-semibold text-ink-muted mt-1">
                    Translate a comic page from Explore to start tracking usage and savings here.
                  </p>
                </div>
              ) : (
                <div className="flex gap-3 pt-2">
                  {/* Y-axis scale */}
                  <div className="flex flex-col justify-between h-44 text-[10px] font-mono font-bold text-ink-muted pb-6 pr-1 text-right min-w-[24px]">
                    <span>{maxBar}</span>
                    <span>{yMid}</span>
                    <span>0</span>
                  </div>
                  <div className="relative flex-1">
                    {/* Horizontal gridlines */}
                    <div className="pointer-events-none absolute inset-x-0 top-0 bottom-6 flex flex-col justify-between">
                      <div className="border-t border-dashed border-canvas-alt" />
                      <div className="border-t border-dashed border-canvas-alt" />
                      <div className="border-t border-canvas-alt" />
                    </div>
                    <div className="relative flex items-end justify-around h-44 gap-2">
                      {trendRows.map((d) => {
                        const failed = d.failed || 0;
                        const total = d.pages + d.cache_hits + failed;
                        const hPct = (val: number) => `${Math.round((val / maxBar) * 100)}%`;
                        return (
                          <div
                            key={d.day}
                            className="flex flex-col items-center flex-1 h-full justify-end"
                            title={`${d.day}: ${d.pages} pages · ${d.cache_hits} cache hits · ${failed} failed · ${d.tokens.toLocaleString()} tokens`}
                          >
                            <div className="w-full flex flex-col items-center justify-end h-[calc(100%-24px)]">
                              {total > 0 && (
                                <span className="text-[10px] font-black text-ink-secondary mb-1">
                                  {total}
                                </span>
                              )}
                              <div className="w-8 sm:w-10 flex flex-col justify-end rounded-t-xl overflow-hidden bg-canvas-alt/40" style={{ height: total > 0 ? hPct(total) : '2px' }}>
                                {failed > 0 && (
                                  <div className="w-full bg-peach-deep" style={{ height: `${(failed / total) * 100}%` }} />
                                )}
                                {d.cache_hits > 0 && (
                                  <div className="w-full bg-mint-deep" style={{ height: `${(d.cache_hits / total) * 100}%` }} />
                                )}
                                {d.pages > 0 && (
                                  <div className="w-full bg-violet" style={{ height: `${(d.pages / total) * 100}%` }} />
                                )}
                              </div>
                            </div>
                            <span className="h-6 flex items-center text-[10.5px] font-bold text-ink-muted">
                              {d.day}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <div className="clay-card p-5 space-y-3">
                <h2 className="text-base font-black text-ink">Providers</h2>
                {data.providers.map((p) => {
                  const hasFailOnly = p.requests > 0 && p.successful === 0;
                  return (
                    <div key={p.provider} className="p-3.5 rounded-2xl bg-canvas space-y-1.5">
                      <div className="flex justify-between items-center gap-2">
                        <div className="flex items-center gap-2">
                          <ProviderBadge provider={p.provider} />
                          <span className="text-xs font-extrabold text-ink">{p.display_name}</span>
                        </div>
                        <span
                          className={`text-xs font-extrabold ${
                            hasFailOnly
                              ? 'text-peach-deep'
                              : p.failed > 0
                              ? 'text-butter-deep'
                              : 'text-ink-secondary'
                          }`}
                        >
                          {p.successful}/{p.requests} succeeded
                        </span>
                      </div>
                      <div className="flex justify-between items-center text-[11px] font-semibold text-ink-muted">
                        <span>
                          {p.translated_pages} pages · {(p.input_tokens + p.output_tokens).toLocaleString()} tokens
                        </span>
                        <span>{p.quota_note}</span>
                      </div>
                      {p.last_error && p.failed > 0 && (
                        <div className="text-[11px] font-bold text-peach-deep bg-peach-soft/70 rounded-xl px-2.5 py-1.5">
                          Last error: {p.last_error}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="clay-card p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-black text-ink">API Key Health</h2>
                  <button
                    onClick={() => onNavigate('settings', 'ai-keys')}
                    className="text-xs font-extrabold text-violet hover:underline"
                  >
                    Configure →
                  </button>
                </div>
                {data.keys.length === 0 ? (
                  <p className="text-xs font-semibold text-ink-muted">No API keys configured yet.</p>
                ) : (
                  data.keys.map((k) => (
                    <div key={k.id} className="p-3.5 rounded-2xl bg-canvas space-y-1.5">
                      <div className="flex justify-between items-center gap-2">
                        <div className="min-w-0">
                          <span className="text-sm font-black text-ink truncate block">{k.key_name}</span>
                          <span className="text-[11px] font-mono text-ink-muted">
                            {k.masked_key} · {k.requests_made} req
                            {typeof k.successful_requests === 'number'
                              ? ` (${k.successful_requests} ok / ${k.failed_requests ?? 0} err)`
                              : ''}
                          </span>
                        </div>
                        <StatusBadge status={k.status} />
                      </div>
                      {k.last_error && (
                        <div className="text-[11px] font-bold text-peach-deep bg-peach-soft/70 rounded-xl px-2.5 py-1.5">
                          {k.last_error}
                        </div>
                      )}
                      <div className="flex justify-between items-center text-[10.5px] font-semibold text-ink-muted">
                        <span>{k.quota_note}</span>
                        {k.last_used_at && <span>Last used {k.last_used_at.slice(0, 10)}</span>}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )
      ) : (
        <div className="space-y-5">
          {/* Sub-tabs */}
          <div className="flex flex-wrap gap-2">
            {STUDIO_TABS.map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  onClick={() => setTab(t.id)}
                  className={`px-4 py-2 rounded-full text-xs font-extrabold flex items-center gap-1.5 transition ${
                    tab === t.id ? 'bg-violet text-white shadow-sm' : 'bg-violet-soft text-violet-deep'
                  }`}
                >
                  <Icon size={14} /> {t.label}
                </button>
              );
            })}
          </div>

          {/* Honest Image Server Connection Strip */}
          {tab !== 'prompt_enhancer' && (
            <div className="clay-card p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs font-extrabold text-ink">
                  <Server size={15} className="text-violet" />
                  Optional SDXL Image Server
                  <StatusBadge status={imageServerConnected ? 'connected' : imageServerHealth.status === 'offline' ? 'offline' : 'not connected'} />
                </div>
                <span className="text-[11px] font-semibold text-ink-muted">
                  Prompt Enhancer works immediately with your AI &amp; Keys. Image generation requires a local SDXL API server.
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                <input
                  value={draftImgUrl}
                  onChange={(e) => setDraftImgUrl(e.target.value)}
                  placeholder="http://127.0.0.1:7860"
                  className="clay-input flex-1 min-w-[220px] px-3 py-2 text-xs font-mono"
                />
                <button
                  onClick={testImageServer}
                  disabled={imageServerHealth.status === 'checking'}
                  className="clay-btn-secondary px-4 py-2 text-xs font-extrabold flex items-center gap-1.5"
                >
                  <Activity size={13} />
                  {imageServerHealth.status === 'checking' ? 'Checking…' : 'Test Image Server'}
                </button>
              </div>
              {imageServerHealth.message && (
                <div className={`text-[11px] font-bold ${imageServerConnected ? 'text-mint-deep' : 'text-peach-deep'}`}>
                  {imageServerHealth.message}
                  {draftImgUrl.startsWith('http://') && !isLocalHostUrl(draftImgUrl) ? ' (Enable local HTTP override in Settings if on a private LAN.)' : ''}
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 xl:grid-cols-[1fr_360px] gap-5">
            {/* Controls Column */}
            <div className="clay-card p-6 space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-extrabold text-ink-secondary mb-1">
                    Model / Style
                  </label>
                  <select
                    value={model}
                    onChange={(e) => setModel(e.target.value)}
                    className="clay-input w-full px-3 py-2 text-xs font-bold"
                  >
                    {STUDIO_MODELS.map((m) => (
                      <option key={m} value={m}>{m}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-extrabold text-ink-secondary mb-1">
                    Aspect Ratio
                  </label>
                  <select
                    value={aspectRatio}
                    onChange={(e) => setAspectRatio(e.target.value)}
                    disabled={tab === 'prompt_enhancer' || !imageServerConnected}
                    className="clay-input w-full px-3 py-2 text-xs font-bold disabled:opacity-50"
                  >
                    {Object.entries(ASPECT_RATIOS).map(([k, v]) => (
                      <option key={k} value={k}>{v.label} ({v.w}×{v.h})</option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-extrabold text-ink-secondary mb-1">Prompt</label>
                <textarea
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  rows={3}
                  className="clay-input w-full px-3.5 py-2.5 text-sm font-semibold"
                  placeholder="Describe your comic panel scene, character pose, lighting, and emotion…"
                />
              </div>

              <div>
                <label className="block text-xs font-extrabold text-ink-secondary mb-1">Negative Prompt</label>
                <textarea
                  value={negativePrompt}
                  onChange={(e) => setNegativePrompt(e.target.value)}
                  rows={2}
                  className="clay-input w-full px-3.5 py-2 text-xs font-semibold"
                />
              </div>

              {(tab === 'img2img' || tab === 'upscale' || tab === 'inpaint') && (
                <div>
                  <label className="block text-xs font-extrabold text-ink-secondary mb-1">
                    Source Image
                  </label>
                  <div className="flex items-center gap-3">
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => handleUploadSource(e.target.files?.[0])}
                      className="text-xs font-semibold text-ink-secondary"
                    />
                    {sourceImageDataUrl && (
                      <img src={sourceImageDataUrl} alt="" className="w-12 h-12 rounded-xl object-cover border border-violet-soft" />
                    )}
                  </div>
                </div>
              )}

              {tab !== 'prompt_enhancer' && (
                <>
                  <div className="grid grid-cols-3 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold text-ink-secondary mb-1">
                        Steps ({steps})
                      </label>
                      <input
                        type="range"
                        min={10}
                        max={50}
                        value={steps}
                        disabled={!imageServerConnected}
                        onChange={(e) => setSteps(Number(e.target.value))}
                        className="w-full accent-[#6B52D6] disabled:opacity-40"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-ink-secondary mb-1">
                        CFG Scale ({cfgScale})
                      </label>
                      <input
                        type="range"
                        min={1}
                        max={15}
                        step={0.5}
                        value={cfgScale}
                        disabled={!imageServerConnected}
                        onChange={(e) => setCfgScale(Number(e.target.value))}
                        className="w-full accent-[#6B52D6] disabled:opacity-40"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-ink-secondary mb-1">
                        Batch Count ({batchCount})
                      </label>
                      <input
                        type="range"
                        min={1}
                        max={4}
                        value={batchCount}
                        disabled={!imageServerConnected}
                        onChange={(e) => setBatchCount(Number(e.target.value))}
                        className="w-full accent-[#6B52D6] disabled:opacity-40"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-4 pt-2 border-t border-canvas-alt">
                    <label className="flex items-center gap-2 text-xs font-bold text-ink-secondary">
                      <input
                        type="checkbox"
                        checked={controlNet}
                        disabled={!imageServerConnected}
                        onChange={(e) => setControlNet(e.target.checked)}
                        className="w-4 h-4 accent-[#6B52D6] disabled:opacity-40"
                      />
                      Enable ControlNet {!imageServerConnected ? '(needs SDXL server)' : '(experimental)'}
                    </label>
                    <label className="flex items-center gap-2 text-xs font-bold text-ink">
                      <input
                        type="checkbox"
                        checked={mangaColor}
                        onChange={(e) => setMangaColor(e.target.checked)}
                        className="w-4 h-4 accent-[#6B52D6]"
                      />
                      Style Preset: Manga Color
                    </label>
                  </div>
                </>
              )}

              {genError && (
                <div className="rounded-xl bg-peach-soft px-3.5 py-2.5 text-xs font-bold text-peach-deep">
                  {genError}
                </div>
              )}

              {/* Primary Action Row */}
              <div className="flex flex-wrap gap-2 pt-2">
                {tab === 'prompt_enhancer' ? (
                  <button
                    onClick={handleEnhance}
                    disabled={enhancing}
                    className="clay-btn-primary px-5 py-2.5 text-xs font-extrabold flex items-center gap-1.5 disabled:opacity-60"
                  >
                    <Wand2 size={14} /> {enhancing ? 'Enhancing…' : 'Enhance Prompt with AI'}
                  </button>
                ) : (
                  <>
                    <button
                      onClick={() => handleImageAction(tab === 'upscale' ? 'upscale' : tab === 'inpaint' ? 'inpaint' : tab === 'img2img' ? 'img2img' : 'txt2img')}
                      disabled={generating || !imageServerConnected}
                      className="clay-btn-primary px-5 py-2.5 text-xs font-extrabold flex items-center gap-1.5 disabled:opacity-45"
                    >
                      <Sparkles size={14} />
                      {generating ? 'Working…' : tab === 'upscale' ? 'Upscale (2x)' : tab === 'inpaint' ? 'Inpaint' : 'Generate Artwork'}
                    </button>
                    {generating && (
                      <button
                        onClick={() => abortRef.current?.abort()}
                        className="clay-btn-secondary px-4 py-2.5 text-xs font-extrabold flex items-center gap-1"
                      >
                        <X size={14} /> Cancel
                      </button>
                    )}
                    <button
                      onClick={() => handleImageAction('upscale')}
                      disabled={generating || !imageServerConnected || (!sourceImageDataUrl && !activeArt)}
                      className="clay-btn-secondary px-4 py-2.5 text-xs font-extrabold disabled:opacity-45"
                    >
                      Upscale (2x)
                    </button>
                    <button
                      onClick={() => handleImageAction('inpaint')}
                      disabled={generating || !imageServerConnected || (!sourceImageDataUrl && !activeArt)}
                      className="clay-btn-secondary px-4 py-2.5 text-xs font-extrabold disabled:opacity-45"
                    >
                      Inpaint
                    </button>
                  </>
                )}
              </div>

              {/* Prompt Enhancer Result Card */}
              {enhanced && enhanced.ok && (
                <div className="rounded-2xl bg-violet-soft/60 p-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-black text-violet-deep">
                      Enhanced via {enhanced.provider} ({enhanced.model})
                    </span>
                    <div className="flex gap-2">
                      <button
                        onClick={() => {
                          navigator.clipboard?.writeText(enhanced.enhanced_prompt);
                          notify('Enhanced prompt copied.', 'success');
                        }}
                        className="text-[11px] font-extrabold text-violet-deep flex items-center gap-1"
                      >
                        <Copy size={12} /> Copy
                      </button>
                      <button
                        onClick={() => {
                          setPrompt(enhanced.enhanced_prompt);
                          setNegativePrompt(enhanced.negative_prompt);
                          setTab('txt2img');
                          notify('Applied to Text-to-Image!', 'success');
                        }}
                        className="text-[11px] font-extrabold text-mint-deep flex items-center gap-1"
                      >
                        <CheckCircle2 size={12} /> Use Prompt
                      </button>
                    </div>
                  </div>
                  <p className="text-xs font-semibold text-ink">{enhanced.enhanced_prompt}</p>
                  {enhanced.composition_note && (
                    <p className="text-[11px] font-semibold text-ink-secondary">
                      Composition: {enhanced.composition_note}
                    </p>
                  )}
                  {enhanced.style_tags.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {enhanced.style_tags.map((tag) => (
                        <span key={tag} className="px-2 py-0.5 rounded-full bg-white text-[10px] font-bold text-violet-deep">
                          {tag}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Preview & Library Strip */}
            <div className="clay-card p-5 space-y-4">
              <h3 className="text-sm font-black text-ink">Artwork Preview &amp; Library</h3>
              {activeArt ? (
                <div className="space-y-3">
                  <img
                    src={activeArt.image_data_url}
                    alt="Generated panel"
                    className="w-full rounded-2xl border border-violet-soft shadow-sm"
                  />
                  <div className="text-[11px] font-semibold text-ink-muted">
                    {activeArt.model} · {activeArt.aspect_ratio} · {activeArt.steps} steps · CFG {activeArt.cfg_scale}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      onClick={() => handleSaveToLibrary(activeArt)}
                      className="clay-btn-secondary px-3 py-1.5 text-xs font-extrabold flex items-center gap-1"
                    >
                      <BookmarkPlus size={13} /> {activeArt.saved_to_library ? 'Saved' : 'Save to Library'}
                    </button>
                    <button
                      onClick={() => handleDownload(activeArt)}
                      className="clay-btn-secondary px-3 py-1.5 text-xs font-extrabold flex items-center gap-1"
                    >
                      <Download size={13} /> Download
                    </button>
                    <button
                      onClick={() => {
                        notify('Draft panel ready — switch to Explore to open a chapter reader.', 'info');
                        onNavigate('explore');
                      }}
                      className="clay-btn-primary px-3 py-1.5 text-xs font-extrabold"
                    >
                      Send to Reader
                    </button>
                  </div>
                </div>
              ) : (
                <div className="rounded-2xl bg-canvas p-8 text-center text-xs font-semibold text-ink-muted">
                  No generated artwork yet. Try <strong>Prompt Enhancer</strong> now using your AI key, or connect a local SDXL server to generate panels.
                </div>
              )}

              {gallery.length > 0 && (
                <div className="space-y-2 pt-3 border-t border-canvas-alt">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-black text-ink">Recent ({gallery.length})</span>
                    <button
                      onClick={() => {
                        setGallery([]);
                        setActiveArt(null);
                      }}
                      className="text-[11px] font-bold text-peach-deep flex items-center gap-1"
                    >
                      <Trash2 size={12} /> Clear
                    </button>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {gallery.map((item) => (
                      <button
                        key={item.id}
                        onClick={() => setActiveArt(item)}
                        className={`rounded-xl overflow-hidden border-2 ${
                          activeArt?.id === item.id ? 'border-violet' : 'border-transparent'
                        }`}
                      >
                        <img src={item.image_data_url} alt="" className="w-full h-20 object-cover" />
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
