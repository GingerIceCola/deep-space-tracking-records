import { useEffect, useState } from 'react';
import { loadGeoTrack, loadTrack } from '../lib/data';
import type { FrameKind } from '../lib/scene';
import type { Manifest, Track } from '../lib/schema';

export interface LoadedTracks {
  helio: Record<string, Track | undefined>;
  geo: Record<string, Track | undefined>;
  loading: boolean;
}

/**
 * Loads the selected probe's full history (and, when “显示全部轨迹” is on, every
 * probe's history). Tracks are lazily fetched and cached, so switching back and
 * forth between probes is instant.
 */
export function useTracks(
  manifest: Manifest,
  selectedId: string | null,
  frame: FrameKind,
  showAllTracks: boolean,
): LoadedTracks {
  const [helio, setHelio] = useState<Record<string, Track | undefined>>({});
  const [geo, setGeo] = useState<Record<string, Track | undefined>>({});
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const needHelio = new Set<string>();
    const needGeo = new Set<string>();
    const moonIds = manifest.missions.filter((m) => m.category === 'moon').map((m) => m.id);

    if (frame === 'solar') {
      if (selectedId) needHelio.add(selectedId);
      if (showAllTracks) manifest.missions.forEach((m) => needHelio.add(m.id));
    } else {
      if (selectedId && moonIds.includes(selectedId)) needGeo.add(selectedId);
      if (showAllTracks) moonIds.forEach((id) => needGeo.add(id));
    }
    if (needHelio.size === 0 && needGeo.size === 0) {
      setLoading(false);
      return;
    }

    setLoading(true);
    void (async () => {
      const [h, g] = await Promise.all([
        Promise.all([...needHelio].map(async (id) => [id, await loadTrack(id)] as const)),
        Promise.all([...needGeo].map(async (id) => [id, await loadGeoTrack(id)] as const)),
      ]);
      if (cancelled) return;
      setHelio((prev) => {
        const next = { ...prev };
        for (const [id, t] of h) next[id] = t ?? undefined;
        return next;
      });
      setGeo((prev) => {
        const next = { ...prev };
        for (const [id, t] of g) next[id] = t ?? undefined;
        return next;
      });
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [manifest, selectedId, frame, showAllTracks]);

  return { helio, geo, loading };
}
