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

/** Closest a probe orbit may be drawn to its planet in the visual modes. */
export const MIN_VISUAL_ORBIT_RADII = 1.24;
const MIN_REAL_ORBIT_RADII = 1.03;

/** Radial compression shared by moons and far-orbiting probes in visual size mode. */
export function systemOrbitRadius(radiusKm: number, planetRadiusKm: number, sizeMode: 'visual' | 'real'): number {
  const ratio = radiusKm / planetRadiusKm;
  const value = sizeMode === 'real' ? ratio : Math.sqrt(ratio);
  return Math.max(sizeMode === 'real' ? MIN_REAL_ORBIT_RADII : MIN_VISUAL_ORBIT_RADII, value);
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

interface OrbitPlaneBasis {
  e1: Vec3;
  e2: Vec3;
}

function dotVec(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function crossVec(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

/**
 * Fits the orbital plane of a planet-centred track from its own samples.
 * 2D draws local orbits in this plane (phase angle × mapped radius), so polar
 * orbits remain clean ellipses instead of flipping across the planet when the
 * ecliptic xy azimuth degenerates near the poles.
 */
function localOrbitBasis(points: LocalTrack['points']): OrbitPlaneBasis | null {
  if (points.length < 3) return null;
  const stride = Math.max(1, Math.floor(points.length / 96));
  let nx = 0;
  let ny = 0;
  let nz = 0;
  let far: Vec3 = [points[0][1], points[0][2], points[0][3]];
  let farLen = Math.hypot(...far);
  for (let i = 0; i + stride < points.length; i += stride) {
    const a: Vec3 = [points[i][1], points[i][2], points[i][3]];
    const b: Vec3 = [points[i + stride][1], points[i + stride][2], points[i + stride][3]];
    const c = crossVec(a, b);
    nx += c[0];
    ny += c[1];
    nz += c[2];
    for (let j = 0; j < 2; j++) {
      const p = j === 0 ? a : b;
      const l = Math.hypot(p[0], p[1], p[2]);
      if (l > farLen) {
        far = p;
        farLen = l;
      }
    }
  }
  let n: Vec3 = [nx, ny, nz];
  const nLen = Math.hypot(n[0], n[1], n[2]);
  if (!(nLen > 1e-9) || !(farLen > 1e-9)) return null;
  n = [n[0] / nLen, n[1] / nLen, n[2] / nLen];
  const d = dotVec(far, n);
  let e1: Vec3 = [far[0] - n[0] * d, far[1] - n[1] * d, far[2] - n[2] * d];
  const e1Len = Math.hypot(e1[0], e1[1], e1[2]);
  if (!(e1Len > 1e-9)) return null;
  e1 = [e1[0] / e1Len, e1[1] / e1Len, e1[2] / e1Len];
  const e2raw = crossVec(n, e1);
  const e2Len = Math.hypot(e2raw[0], e2raw[1], e2raw[2]);
  if (!(e2Len > 1e-9)) return null;
  return { e1, e2: [e2raw[0] / e2Len, e2raw[1] / e2Len, e2raw[2] / e2Len] };
}

/**
 * Projects a planet-centred km vector using a radial scale function to planet
 * radii. 3D keeps the true direction. 2D uses the track's own orbital plane
 * when available (phase angle around that plane); otherwise it falls back to
 * the historic top-down stylisation (radius × ecliptic xy direction).
 */
function projectKm(pointKm: Vec3, radial: (rKm: number) => number, basis?: OrbitPlaneBasis | null): Projected {
  const rKm = Math.hypot(pointKm[0], pointKm[1], pointKm[2]);
  const r = radial(rKm);
  const inv = rKm > 1e-9 ? r / rKm : 0;
  let p2: [number, number];
  if (basis) {
    const u = dotVec(pointKm, basis.e1);
    const v = dotVec(pointKm, basis.e2);
    const inPlane = Math.hypot(u, v);
    p2 = inPlane > 1e-9 ? [(u / inPlane) * r, (v / inPlane) * r] : [r, 0];
  } else {
    const xy = Math.hypot(pointKm[0], pointKm[1]);
    p2 = xy > 1e-9 ? [(pointKm[0] / xy) * r, (pointKm[1] / xy) * r] : [r, 0];
  }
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
  basis: OrbitPlaneBasis | null;
  pts2: Array<[number, number]>;
  pts3: Array<[number, number, number]>;
}

const localArcCache = new WeakMap<LocalTrack, LocalArcCache>();

function localRadial(planetRadiusKm: number, sizeMode: 'visual' | 'real', maxRatio: number): (rKm: number) => number {
  const compress = sizeMode !== 'real' && maxRatio > LOCAL_TRUE_SCALE_MAX_RADII;
  const floor = sizeMode === 'real' ? MIN_REAL_ORBIT_RADII : MIN_VISUAL_ORBIT_RADII;
  return (rKm) => {
    const ratio = rKm / planetRadiusKm;
    // Low orbiters (MRO at ~1.06 R) keep their ellipse but are lifted off the
    // surface so the orbit reads as an orbit instead of a ring on the planet.
    return compress ? Math.max(floor, Math.sqrt(ratio)) : Math.max(floor, ratio);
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
  const basis = localOrbitBasis(track.points);
  const pts2: Array<[number, number]> = [];
  const pts3: Array<[number, number, number]> = [];
  let maxR = 0;
  for (const p of track.points) {
    const proj = projectKm([p[1], p[2], p[3]], radial, basis);
    pts2.push(proj.p2);
    pts3.push(proj.p3);
    if (proj.r > maxR) maxR = proj.r;
  }
  const entry: LocalArcCache = { key, maxRatio, maxR, basis, pts2, pts3 };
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

/** First sample with timestamp >= timeMs (lower bound). */
function firstIndexAtOrAfter(points: LocalTrack['points'], timeMs: number): number {
  let lo = 0;
  let hi = points.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (points[mid][0] < timeMs) lo = mid + 1;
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
      const current = projectKm(curKm, radial, arc.basis);
      maxR = Math.max(maxR, arc.maxR);

      // A 43-day local track contains hundreds of laps for MRO/TGO; drawing all
      // of them turns the orbit into a fuzzy ring. Show one clean orbit around
      // the selected moment. If that period would cross the track boundary
      // (Juno's 33-day orbit inside the 44-day window), slide the whole period
      // inside the available data so the loop still closes instead of losing
      // 20% of the orbit to a clamp.
      const periodMs = localTrack.periodSec ? localTrack.periodSec * 1000 : 0;
      let from = 0;
      let to = arc.pts3.length;
      if (periodMs > 0) {
        const trackStart = localTrack.start;
        const trackEnd = localTrack.end;
        let winStart = timeMs - periodMs * 0.78;
        let winEnd = timeMs + periodMs * 0.22;
        if (periodMs >= trackEnd - trackStart) {
          winStart = trackStart;
          winEnd = trackEnd;
        } else {
          if (winStart < trackStart) {
            winStart = trackStart;
            winEnd = trackStart + periodMs;
          }
          if (winEnd > trackEnd) {
            winEnd = trackEnd;
            winStart = trackEnd - periodMs;
          }
        }
        const fromIdx = firstIndexAtOrAfter(localTrack.points, winStart);
        const toIdx = firstIndexAfter(localTrack.points, winEnd);
        if (toIdx > fromIdx + 1) {
          from = fromIdx;
          to = toIdx;
        }
      }
      const split = Math.min(Math.max(firstIndexAfter(localTrack.points, timeMs), from), to);
      const past2 = arc.pts2.slice(from, split);
      const future2 = arc.pts2.slice(split, to);
      const past3 = arc.pts3.slice(from, split);
      const future3 = arc.pts3.slice(split, to);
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

  // Generous margin keeps the far apoapsis (Juno) clear of the time bar at the
  // bottom of the stage instead of tucking the marker under the overlay.
  layout.fitRadius = Math.max(2.4, maxR * 1.5);
  return layout;
}
