import { manifestSchema, snapshotSchema, trackSchema, type Manifest, type Snapshot, type Track } from './schema';

export interface SiteData {
  manifest: Manifest;
  snapshot: Snapshot;
}

let siteDataPromise: Promise<SiteData> | null = null;
const trackCache = new Map<string, Promise<Track | null>>();

function dataUrl(path: string): string {
  return new URL(`data/${path}`, document.baseURI).toString();
}

async function fetchJson(url: string, noCache: boolean): Promise<unknown> {
  const res = await fetch(url, noCache ? { cache: 'no-cache' } : undefined);
  if (!res.ok) throw new Error(`请求 ${url.replace(location.origin, '')} 失败（HTTP ${res.status}）`);
  return res.json();
}

export function loadSiteData(force = false): Promise<SiteData> {
  if (!force && siteDataPromise) return siteDataPromise;
  const p = (async (): Promise<SiteData> => {
    const [manifestRaw, snapshotRaw] = await Promise.all([
      fetchJson(dataUrl('manifest.json'), true),
      fetchJson(dataUrl('snapshot.json'), true),
    ]);
    const manifest = manifestSchema.parse(manifestRaw);
    const snapshot = snapshotSchema.parse(snapshotRaw);
    if (manifest.window.start !== snapshot.times[0] || manifest.window.end !== snapshot.times[snapshot.times.length - 1]) {
      throw new Error('manifest.json 与 snapshot.json 的时间窗口不一致，请重新生成数据。');
    }
    return { manifest, snapshot };
  })();
  siteDataPromise = p;
  p.catch(() => {
    if (siteDataPromise === p) siteDataPromise = null;
  });
  return p;
}

function loadTrackFile(path: string): Promise<Track | null> {
  let p = trackCache.get(path);
  if (!p) {
    p = (async () => {
      try {
        const raw = await fetchJson(dataUrl(path), false);
        return trackSchema.parse(raw);
      } catch (e) {
        // A missing history file is a legitimate empty state, not a page crash.
        console.warn(`历史轨迹 ${path} 加载失败：`, e);
        return null;
      }
    })();
    trackCache.set(path, p);
  }
  return p;
}

/** Heliocentric history track (AU), used in the solar-system frame. */
export function loadTrack(id: string): Promise<Track | null> {
  return loadTrackFile(`tracks/${id}.json`);
}

/** Earth-centred history track (km), generated for lunar missions. */
export function loadGeoTrack(id: string): Promise<Track | null> {
  return loadTrackFile(`tracks/geo/${id}.json`);
}
