import { useEffect, useMemo, useState } from 'react';
import { loadLocalTrack } from '../lib/data';
import type { SnapshotState } from '../lib/scene';
import type { LocalTrack } from '../lib/schema';
import { systemForProbe } from '../lib/systemProbes';

export type LocalTrackMap = Record<string, LocalTrack | undefined>;

/**
 * Loads the fine-cadence planet-centred local tracks for probes currently in
 * the opened planetary system. Files are fetched lazily and cached; probes
 * without a local track simply keep the snapshot-based arc.
 */
export function useLocalTracks(systemId: string | null, state: SnapshotState): LocalTrackMap {
  const ids = useMemo(() => {
    if (!systemId || systemId === 'earth') return [] as string[];
    const out: string[] = [];
    for (const probe of state.probes) {
      const mission = probe.mission;
      if (!probe.available || mission.status === 'surface') continue;
      if (systemForProbe(mission.id, state) === systemId) out.push(mission.id);
    }
    return out.sort();
  }, [systemId, state]);
  const key = ids.join('|');
  const [tracks, setTracks] = useState<LocalTrackMap>({});

  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    const list = key.split('|');
    void Promise.all(
      list.map(async (id) => [id, await loadLocalTrack(id)] as const),
    ).then((pairs) => {
      if (cancelled) return;
      setTracks((prev) => {
        const next = { ...prev };
        for (const [id, track] of pairs) next[id] = track ?? undefined;
        return next;
      });
    });
    return () => {
      cancelled = true;
    };
  }, [key]);

  return tracks;
}
