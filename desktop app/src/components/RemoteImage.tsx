import React, { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { isTauriRuntime } from '../services/updater';

// In-memory cache so scrolling back & forth or reopening pages is instant
const imageDataCache = new Map<string, string>();

function needsNativeFetch(url: string): boolean {
  if (!isTauriRuntime()) return false;
  return (
    url.startsWith('https://uploads.mangadex.org/') ||
    url.includes('.mangadex.network/') ||
    url.includes('.mangadex.org/')
  );
}

interface Props {
  src: string;
  alt: string;
  className?: string;
  fallbackSrc?: string;
  minHeightClass?: string;
}

export const RemoteImage: React.FC<Props> = ({
  src,
  alt,
  className = '',
  fallbackSrc = '/assets/hero_magic_languages.png',
  minHeightClass = 'min-h-[120px]',
}) => {
  const [resolved, setResolved] = useState<string>(() => {
    if (!src) return fallbackSrc;
    if (imageDataCache.has(src)) return imageDataCache.get(src)!;
    return needsNativeFetch(src) ? '' : src;
  });
  const [error, setError] = useState(false);
  const [retryTick, setRetryTick] = useState(0);

  useEffect(() => {
    if (!src) {
      setResolved(fallbackSrc);
      setError(false);
      return;
    }
    if (!needsNativeFetch(src)) {
      setResolved(src);
      setError(false);
      return;
    }
    if (retryTick === 0 && imageDataCache.has(src)) {
      setResolved(imageDataCache.get(src)!);
      setError(false);
      return;
    }

    let cancelled = false;
    setError(false);
    setResolved('');
    (async () => {
      try {
        const { invoke } = await import('@tauri-apps/api/core');
        const dataUrl = await invoke<string>('online_fetch_image', { url: src });
        if (!cancelled) {
          imageDataCache.set(src, dataUrl);
          setResolved(dataUrl);
        }
      } catch {
        if (!cancelled) {
          setError(true);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [src, fallbackSrc, retryTick]);

  if (error) {
    return (
      <div
        className={`flex flex-col items-center justify-center gap-2 bg-violet-soft/60 text-violet-deep p-4 rounded-xl ${minHeightClass} ${className}`}
      >
        <span className="text-xs font-bold text-center">Could not load {alt}</span>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setRetryTick((t) => t + 1);
          }}
          className="clay-btn-secondary px-3 py-1 text-[11px] font-extrabold inline-flex items-center gap-1"
        >
          <RefreshCw size={12} /> Retry
        </button>
      </div>
    );
  }

  if (!resolved) {
    return (
      <div
        className={`bg-violet-soft/50 animate-pulse rounded-xl ${minHeightClass} ${className}`}
        aria-label={`Loading ${alt}`}
      />
    );
  }

  return (
    <img
      src={resolved}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => {
        if (!needsNativeFetch(src) && resolved !== fallbackSrc) {
          setResolved(fallbackSrc);
        } else {
          setError(true);
        }
      }}
      className={className}
    />
  );
};
