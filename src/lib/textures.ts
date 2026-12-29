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
  const [state, setState] = useState<ImagesState & { key: string }>({
    images: {},
    ready: false,
    version: 0,
    key: '',
  });

  useEffect(() => {
    let alive = true;
    const list = key ? key.split('|') : [];
    if (list.length === 0) {
      setState((prev) => ({ images: {}, ready: true, version: prev.version + 1, key }));
      return;
    }
    // Reset immediately so bodies never see images from the previous view.
    setState((prev) => ({ images: {}, ready: false, version: prev.version + 1, key }));

    // Publish each image as soon as it decodes. Waiting for Promise.all made the
    // whole solar system stay blank until every (possibly slow) texture arrived.
    const images: Record<string, HTMLImageElement> = {};
    let remaining = list.length;
    let dirty = false;
    let frame: number | ReturnType<typeof setTimeout> | null = null;
    const flush = () => {
      frame = null;
      if (!alive || !dirty) return;
      dirty = false;
      setState((prev) =>
        prev.key === key ? { images: { ...images }, ready: remaining === 0, version: prev.version + 1, key } : prev,
      );
    };
    const scheduleFlush = () => {
      if (frame !== null) return;
      if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
        frame = window.requestAnimationFrame(flush);
      } else {
        frame = setTimeout(flush, 16);
      }
    };
    const settle = (url: string, img: HTMLImageElement | null) => {
      if (!alive) return;
      if (img) images[url] = img;
      remaining--;
      dirty = true;
      scheduleFlush();
    };
    for (const url of list) {
      loadImage(url).then(
        (img) => settle(url, img),
        () => settle(url, null),
      );
    }
    return () => {
      alive = false;
      if (frame !== null) {
        if (typeof frame === 'number' && typeof window !== 'undefined' && typeof window.cancelAnimationFrame === 'function') {
          window.cancelAnimationFrame(frame);
        }
        clearTimeout(frame as ReturnType<typeof setTimeout>);
      }
    };
  }, [key]);

  if (state.key !== key) return { images: {}, ready: false, version: state.version };
  return { images: state.images, ready: state.ready, version: state.version };
}
