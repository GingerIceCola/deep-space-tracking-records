import { useEffect } from 'react';
import { useAppStore, type AppState } from '../store/useAppStore';

interface UrlSlice {
  view: AppState['view'];
  frame: AppState['frame'];
  preset: AppState['preset'];
  scaleMode: AppState['scaleMode'];
  sizeMode: AppState['sizeMode'];
  bodyFilter: AppState['bodyFilter'];
  systemId: AppState['systemId'];
  moonId: AppState['moonId'];
  mapBodyId: AppState['mapBodyId'];
  sceneMissionId: AppState['sceneMissionId'];
  selectedId: string | null;
  category: AppState['category'];
  query: string;
  sort: AppState['sort'];
  showAllTracks: boolean;
  isLive: boolean;
  playing: boolean;
  time: number;
}

function slice(s: AppState): UrlSlice {
  return {
    view: s.view,
    frame: s.frame,
    preset: s.preset,
    scaleMode: s.scaleMode,
    sizeMode: s.sizeMode,
    bodyFilter: s.bodyFilter,
    systemId: s.systemId,
    moonId: s.moonId,
    mapBodyId: s.mapBodyId,
    sceneMissionId: s.sceneMissionId,
    selectedId: s.selectedId,
    category: s.category,
    query: s.query,
    sort: s.sort,
    showAllTracks: s.showAllTracks,
    isLive: s.isLive,
    playing: s.playing,
    time: s.time,
  };
}

function sameSlice(a: UrlSlice, b: UrlSlice): boolean {
  return (
    a.view === b.view &&
    a.frame === b.frame &&
    a.preset === b.preset &&
    a.scaleMode === b.scaleMode &&
    a.sizeMode === b.sizeMode &&
    a.bodyFilter === b.bodyFilter &&
    a.systemId === b.systemId &&
    a.moonId === b.moonId &&
    a.mapBodyId === b.mapBodyId &&
    a.sceneMissionId === b.sceneMissionId &&
    a.selectedId === b.selectedId &&
    a.category === b.category &&
    a.query === b.query &&
    a.sort === b.sort &&
    a.showAllTracks === b.showAllTracks &&
    a.isLive === b.isLive &&
    a.playing === b.playing &&
    (a.isLive || a.playing || a.time === b.time)
  );
}

export function buildShareUrl(s: AppState): string {
  const sp = new URLSearchParams();
  if (s.view !== '2d') sp.set('view', s.view);
  if (s.frame !== 'solar') sp.set('frame', s.frame);
  if (s.preset !== 'full') sp.set('preset', s.preset);
  if (s.scaleMode !== 'compressed') sp.set('scale', s.scaleMode);
  if (s.sizeMode !== 'visual') sp.set('size', s.sizeMode);
  if (s.bodyFilter) sp.set('body', s.bodyFilter);
  if (s.systemId) sp.set('system', s.systemId);
  if (s.moonId) sp.set('moon', s.moonId);
  if (s.mapBodyId) sp.set('map', s.mapBodyId);
  if (s.sceneMissionId) sp.set('scene', s.sceneMissionId);
  if (s.selectedId) sp.set('sel', s.selectedId);
  if (s.category !== 'all') sp.set('cat', s.category);
  if (s.query.trim()) sp.set('q', s.query.trim());
  if (s.sort !== 'distance') sp.set('sort', s.sort);
  if (s.showAllTracks) sp.set('tracks', '1');
  if (!s.isLive && !s.playing) sp.set('t', String(Math.round(s.time)));
  const qs = sp.toString();
  return `${window.location.pathname}${qs ? `?${qs}` : ''}`;
}

/** Mirrors view/time/selection state into the address bar (debounced, via replaceState). */
export function useUrlSync(): void {
  useEffect(() => {
    let prev = slice(useAppStore.getState());
    let timer: number | undefined;
    const write = () => {
      const url = buildShareUrl(useAppStore.getState());
      const current = `${window.location.pathname}${window.location.search}`;
      if (url !== current) window.history.replaceState(null, '', url);
    };
    const unsub = useAppStore.subscribe((s) => {
      const next = slice(s);
      if (sameSlice(prev, next)) return;
      prev = next;
      window.clearTimeout(timer);
      timer = window.setTimeout(write, 140);
    });
    return () => {
      window.clearTimeout(timer);
      unsub();
    };
  }, []);
}
