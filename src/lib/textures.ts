import { useEffect, useState } from 'react';

const imageCache = new Map<string, Promise<HTMLImageElement>>();

/** Loads a bundled local texture once and shares the decoded image. */
export function loadImage(url: string): Promise<HTMLImageElement> {
  const cached = imageCache.get(url);
  if (cached) return cached;
  const p = new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => {
      imageCache.delete(url);
      reject(new Error(`texture failed: ${url}`));
    };
    img.src = url;
  });
  imageCache.set(url, p);
  return p;
}

/** Phones and narrow tablets use the bundled 1k texture variants to cut first-load bytes. */
export function isCompactTextureClient(): boolean {
  if (typeof window === 'undefined') return false;
  return window.matchMedia('(max-width: 940px)').matches;
}

export function useCompactTextures(): boolean {
  const [compact, setCompact] = useState(isCompactTextureClient);
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 940px)');
    const onChange = () => setCompact(isCompactTextureClient());
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return compact;
}

/** Maps a bundled 2k asset URL to its 1k sibling on compact clients. */
export function textureVariant(url: string, compact: boolean): string {
  if (!compact) return url;
  return url.replace('/textures/2k_', '/textures/1k_');
}

export interface ImagesState {
  images: Record<string, HTMLImageElement>;
  /** true once every requested URL has either loaded or failed */
  ready: boolean;
  version: number;
}

/** React hook returning the subset of images that have loaded so far. */
export function useImages(urls: string[]): ImagesState {
  const key = urls.join('|');
  const [state, setState] = useState<ImagesState>({ images: {}, ready: false, version: 0 });

  useEffect(() => {
    let alive = true;
    const list = key ? key.split('|') : [];
    if (list.length === 0) {
      setState((prev) => ({ ...prev, ready: true }));
      return;
    }
    setState((prev) => ({ ...prev, ready: false }));
    Promise.allSettled(list.map((u) => loadImage(u).then((img) => [u, img] as const))).then((results) => {
      if (!alive) return;
      const images: Record<string, HTMLImageElement> = {};
      for (const r of results) {
        if (r.status === 'fulfilled') images[r.value[0]] = r.value[1];
      }
      setState((prev) => ({ images, ready: true, version: prev.version + 1 }));
    });
    return () => {
      alive = false;
    };
  }, [key]);

  return state;
}
