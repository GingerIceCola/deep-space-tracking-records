/**
 * Planet-centric membership and recent trajectories for probes inside a
 * planetary system. Everything here is display math on top of the snapshot
 * window; it never invents a long-term planet-centric history that the data
 * does not contain.
 *
 * Probes with a short orbital period use the fine-cadence local tracks
 * (`tracks/local/<id>.json`, target-body-centred km, a few minutes sampling) so
 * their arcs are real ellipses rather than 6h-sampled chords. Those local
 * orbits are drawn at their true planet-radius ratio whenever they fit in the
 * system view; only far-orbiting, long-period probes keep the visual square-root
 * compression shared with the moons.
 */
import { AU_KM, len, sub, type Vec3 } from './astro';
import { BODY_VISUALS } from './bodyVisuals';
import type { SnapshotState } from './scene';
import type { LocalTrack, Snapshot } from './schema';
import { surfaceAssetForMission, surfaceSystemId } from './surfaceSites';

/**
 * Capture radii for deciding which planetary system a probe is currently in.
 * Earth uses the Earth–Moon frame limit so Sun–Earth L1/L2 spacecraft
 * (JWST, SOHO, DSCOVR, …) are not pulled into 地月系. Other values approximate
 * the Hill spheres, with small inner-system planets capped for readability.
 */
export const SYSTEM_CAPTURE_RADIUS_KM: Readonly<Record<string, number>> = {
  mercury: 250_000,
  venus: 1_000_000,
  earth: 560_000,
  mars: 1_200_000,
  jupiter: 50_000_000,
  saturn: 60_000_000,
  uranus: 60_000_000,
  neptune: 90_000_000,
  pluto: 5_000_000,
};

/**
 * Local orbits up to this many planet radii keep their exact shape (true
 * radius ratio) in visual size mode. Larger ones (e.g. EMM's 14 R_Mars apogee)
 * use the same square-root radial compression as the moons so the planet is
 * still readable.
 */
export const LOCAL_TRUE_SCALE_MAX_RADII = 8;

export function systemCaptureRadiusKm(systemId: string): number | null {
  if (systemId === 'earth') return SYSTEM_CAPTURE_RADIUS_KM.earth;
  return SYSTEM_CAPTURE_RADIUS_KM[systemId] ?? null;
}

function planetDistanceKm(probePos: Vec3, bodyPos: Vec3): number {
  return len(sub(probePos, bodyPos)) * AU_KM;
}

/**
 * The planetary system a mission is currently in, or null when it is in
 * interplanetary/heliocentric space. Surface assets use their landing body.
 */
export function systemForProbe(missionId: string, state: SnapshotState): string | null {
  const surface = surfaceAssetForMission(missionId);
  if (surface) return surfaceSystemId(surface.site.bodyId);

  const probe = state.byId[missionId];
  if (!probe || !probe.available) return null;

  let bestSystem: string | null = null;
  let bestDistance = Infinity;
  for (const [systemId, radius] of Object.entries(SYSTEM_CAPTURE_RADIUS_KM)) {
    const body = state.bodies[systemId];
    if (!body) continue;
    const distance = planetDistanceKm(probe.pos, body.pos);
    if (distance <= radius && distance < bestDistance) {
      bestSystem = systemId;
      bestDistance = distance;
    }
  }
  return bestSystem;
}

/** Current capture radius a probe has entered (used by the system views). */
export function distanceToSystemKm(probePos: Vec3, state: SnapshotState, systemId: string): number | null {
  const body = state.bodies[systemId];
  if (!body) return null;
  return planetDistanceKm(probePos, body.pos);
}

export function inPlanetSystem(probeId: string, state: SnapshotState, systemId: string): boolean {
  const radius = systemCaptureRadiusKm(systemId);
  if (radius === null) return false;
  const probe = state.byId[probeId];
  if (!probe || !probe.available) return false;
  const distance = distanceToSystemKm(probe.pos, state, systemId);
  return distance !== null && distance <= radius;
}

/** Radial compression shared by moons and far-orbiting probes in visual size mode. */
export function systemOrbitRadius(radiusKm: number, planetRadiusKm: number, sizeMode: 'visual' | 'real'): number {
  const ratio = radiusKm / planetRadiusKm;
  const value = sizeMode === 'real' ? ratio : Math.sqrt(ratio);
  return Math.max(sizeMode === 'real' ? 1.02 : 1.04, value);
}

/** Position (km, planet-centred ecliptic axes) on a local track at timeMs (linear between samples). */
export function localTrackPositionKm(track: LocalTrack, timeMs: number): Vec3 {
  const pts = track.points;
  const last = pts.length - 1;
  if (last < 0) return [0, 0, 0];
  if (timeMs <= pts[0][0]) return [pts[0][1], pts[0][2], pts[0][3]];
  if (timeMs >= pts[last][0]) return [pts[last][1], pts[last][2], pts[last][3]];
  let lo = 0;
  let hi = last;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (pts[mid][0] <= timeMs) lo = mid;
    else hi = mid;
  }
  const a = pts[lo];
  const b = pts[hi];
  const span = b[0] - a[0];
  const u = span > 0 ? (timeMs - a[0]) / span : 0;
  return [a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u, a[3] + (b[3] - a[3]) * u];
}

export interface PlanetSystemProbe {
  state: SnapshotState['probes'][number];
  id: string;
  /** Display-space position in planet radii; 2D is ecliptic xy, 3D is three.js coords. */
  pos2: [number, number];
  pos3: [number, number, number];
  past2: Array<[number, number]>;
  future2: Array<[number, number]>;
  past3: Array<[number, number, number]>;
  future3: Array<[number, number, number]>;
}

export interface PlanetSystemProbeLayout {
  systemId: string;
  probes: PlanetSystemProbe[];
  /** Fit radius (planet radii) that contains the current probes and arcs. */
  fitRadius: number;
}

interface Projected {
  p2: [number, number];
  p3: [number, number, number];
  r: number;
}

/**
 * Projects a planet-centred km vector using a radial scale function to planet
 * radii. 2D keeps the stylised top-down convention (orbit radius = display
 * radius, xy direction only) so polar orbits remain a readable ring instead of
 * collapsing into an edge-on line; 3D keeps the full direction.
 */
function projectKm(pointKm: Vec3, radial: (rKm: number) => number): Projected {
  const rKm = Math.hypot(pointKm[0], pointKm[1], pointKm[2]);
  const r = radial(rKm);
  const xy = Math.hypot(pointKm[0], pointKm[1]);
  const p2: [number, number] = xy > 1e-9 ? [(pointKm[0] / xy) * r, (pointKm[1] / xy) * r] : [r, 0];
  const inv = rKm > 1e-9 ? r / rKm : 0;
  return {
    p2,
    p3: [pointKm[0] * inv, pointKm[2] * inv, pointKm[1] * inv],
    r,
  };
}

interface LocalArcCache {
  key: string;
  maxRatio: number;
  maxR: number;
  pts2: Array<[number, number]>;
  pts3: Array<[number, number, number]>;
}

const localArcCache = new WeakMap<LocalTrack, LocalArcCache>();

function localRadial(planetRadiusKm: number, sizeMode: 'visual' | 'real', maxRatio: number): (rKm: number) => number {
  const compress = sizeMode !== 'real' && maxRatio > LOCAL_TRUE_SCALE_MAX_RADII;
  return (rKm) => {
    const ratio = rKm / planetRadiusKm;
    // Short-period local orbits keep their true shape; the tiny 1.002 floor only
    // guards against degenerate/zero-radius data.
    return compress ? Math.max(1.04, Math.sqrt(ratio)) : Math.max(1.002, ratio);
  };
}

function localArc(track: LocalTrack, planetRadiusKm: number, sizeMode: 'visual' | 'real'): LocalArcCache {
  const key = `${planetRadiusKm}|${sizeMode}`;
  const cached = localArcCache.get(track);
  if (cached && cached.key === key) return cached;
  let maxRatio = 0;
  for (const p of track.points) {
    const ratio = Math.hypot(p[1], p[2], p[3]) / planetRadiusKm;
    if (ratio > maxRatio) maxRatio = ratio;
  }
  const radial = localRadial(planetRadiusKm, sizeMode, maxRatio);
  const pts2: Array<[number, number]> = [];
  const pts3: Array<[number, number, number]> = [];
  let maxR = 0;
  for (const p of track.points) {
    const proj = projectKm([p[1], p[2], p[3]], radial);
    pts2.push(proj.p2);
    pts3.push(proj.p3);
    if (proj.r > maxR) maxR = proj.r;
  }
  const entry: LocalArcCache = { key, maxRatio, maxR, pts2, pts3 };
  localArcCache.set(track, entry);
  return entry;
}

function firstIndexAfter(points: LocalTrack['points'], timeMs: number): number {
  let lo = 0;
  let hi = points.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (points[mid][0] <= timeMs) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function projectProbe(pointKm: Vec3, planetRadiusKm: number, sizeMode: 'visual' | 'real'): Projected {
  return projectKm(pointKm, (rKm) => systemOrbitRadius(rKm, planetRadiusKm, sizeMode));
}

function seriesPoint(states: number[], index: number, startIndex: number): Vec3 | null {
  const offset = (index - startIndex) * 6;
  if (offset < 0 || offset + 2 >= states.length) return null;
  return [states[offset], states[offset + 1], states[offset + 2]];
}

/**
 * All probes currently inside `systemId`, plus their snapshot-window trajectory
 * relative to the planet. Earth's system is rendered by the dedicated Earth–Moon
 * frame and is intentionally not built here.
 *
 * When a fine local track is supplied for a probe (and its `center` matches the
 * system), the arc and the current marker both come from that track, so
 * short-period orbits keep their real shape instead of aliasing on the 6h grid.
 */
export function buildPlanetSystemProbes(
  systemId: string,
  state: SnapshotState,
  snapshot: Snapshot,
  timeMs: number,
  sizeMode: 'visual' | 'real',
  localTracks: Record<string, LocalTrack | undefined> = {},
): PlanetSystemProbeLayout {
  const layout: PlanetSystemProbeLayout = { systemId, probes: [], fitRadius: 2.4 };
  if (systemId === 'earth') return layout;
  const planetVisual = BODY_VISUALS[systemId];
  const radiusKm = SYSTEM_CAPTURE_RADIUS_KM[systemId];
  const planetPos = state.bodies[systemId]?.pos;
  if (!planetVisual || !radiusKm || !planetPos) return layout;

  const bodySeries = snapshot.bodies[systemId];
  const bodyRadiusKm = planetVisual.radiusKm;
  const times = snapshot.times;
  let maxR = 2.4;

  for (const probe of state.probes) {
    const mission = probe.mission;
    if (mission.status === 'surface') continue;
    if (!probe.available) continue;

    const localTrack = localTracks[mission.id];
    const useLocal = !!localTrack && localTrack.center === systemId;

    if (useLocal && localTrack) {
      const arc = localArc(localTrack, bodyRadiusKm, sizeMode);
      const curKm = localTrackPositionKm(localTrack, timeMs);
      if (Math.hypot(curKm[0], curKm[1], curKm[2]) > radiusKm) continue;
      const radial = localRadial(bodyRadiusKm, sizeMode, arc.maxRatio);
      const current = projectKm(curKm, radial);
      maxR = Math.max(maxR, arc.maxR);

      const split = firstIndexAfter(localTrack.points, timeMs);
      const past2 = arc.pts2.slice(0, split);
      const future2 = arc.pts2.slice(split);
      const past3 = arc.pts3.slice(0, split);
      const future3 = arc.pts3.slice(split);
      past2.push(current.p2);
      past3.push(current.p3);
      future2.unshift(current.p2);
      future3.unshift(current.p3);

      layout.probes.push({
        state: probe,
        id: mission.id,
        pos2: current.p2,
        pos3: current.p3,
        past2,
        future2,
        past3,
        future3,
      });
      continue;
    }

    const distKm = planetDistanceKm(probe.pos, planetPos);
    if (distKm > radiusKm) continue;

    const current = projectProbe(
      [
        (probe.pos[0] - planetPos[0]) * AU_KM,
        (probe.pos[1] - planetPos[1]) * AU_KM,
        (probe.pos[2] - planetPos[2]) * AU_KM,
      ],
      bodyRadiusKm,
      sizeMode,
    );
    maxR = Math.max(maxR, current.r);

    const past2: Array<[number, number]> = [];
    const future2: Array<[number, number]> = [];
    const past3: Array<[number, number, number]> = [];
    const future3: Array<[number, number, number]> = [];
    if (bodySeries) {
      const probeSeries = snapshot.probes[mission.id];
      if (probeSeries) {
        const bodyStart = bodySeries.startIndex;
        const probeStart = probeSeries.startIndex;
        for (let i = 0; i < times.length; i++) {
          const b = seriesPoint(bodySeries.states, i, bodyStart);
          const p = seriesPoint(probeSeries.states, i, probeStart);
          if (!b || !p) continue;
          const dx = (p[0] - b[0]) * AU_KM;
          const dy = (p[1] - b[1]) * AU_KM;
          const dz = (p[2] - b[2]) * AU_KM;
          const frameDist = Math.hypot(dx, dy, dz);
          if (frameDist > radiusKm * 1.04) continue;
          const point = projectProbe([dx, dy, dz], bodyRadiusKm, sizeMode);
          maxR = Math.max(maxR, point.r);
          if (times[i] <= timeMs) {
            past2.push(point.p2);
            past3.push(point.p3);
          } else {
            future2.push(point.p2);
            future3.push(point.p3);
          }
        }
      }
    }

    layout.probes.push({
      state: probe,
      id: mission.id,
      pos2: current.p2,
      pos3: current.p3,
      past2,
      future2,
      past3,
      future3,
    });
  }

  layout.fitRadius = Math.max(2.4, maxR * 1.16);
  return layout;
}
