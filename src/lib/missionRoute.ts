import type { SnapshotState } from './scene';
import { surfaceAssetForMission, type SurfaceBodyId } from './surfaceSites';
import { systemForProbe } from './systemProbes';

export interface MissionRoute {
  id: string;
  /** 'earth' = 地月系, planet id = its planetary system, null = heliocentric/interplanetary. */
  systemId: string | null;
  surfaceBodyId: SurfaceBodyId | null;
  /** The 2D global map this mission should show, when it is a surface asset. */
  mapBodyId: SurfaceBodyId | null;
}

/**
 * Decide which planetary system a clicked probe should take the map to.
 * Surface assets follow their landing body; all others follow their current
 * planet-centric position at the selected time.
 */
export function resolveMissionRoute(missionId: string, state: SnapshotState): MissionRoute {
  const surface = surfaceAssetForMission(missionId);
  const systemId = systemForProbe(missionId, state);
  return {
    id: missionId,
    systemId,
    surfaceBodyId: surface?.site.bodyId ?? null,
    mapBodyId: surface?.site.bodyId ?? null,
  };
}
