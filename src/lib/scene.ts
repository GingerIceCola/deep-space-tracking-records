import {
  AU_KM,
  C_KM_S,
  DAY_S,
  EARTH_MOON_VIEW_RADIUS_KM,
  add,
  distanceKmOfAU,
  geocentricKm,
  interpolateSeries,
  len,
  radialMap,
  scale,
  sub,
  toDisplayVec,
  type Vec3,
} from './astro';
import { missionMatchesBodySystem } from './bodySystems';
import type { BodyDef, Manifest, Mission, Snapshot, Track } from './schema';

export type FrameKind = 'solar' | 'earthMoon';
export type PresetKind = 'inner' | 'full';
export type ScaleMode = 'compressed' | 'true';
export type SizeMode = 'visual' | 'real';
export type SortMode = 'distance' | 'name' | 'launch';

export interface BodySnapshot {
  def: BodyDef;
  /** heliocentric AU, ecliptic J2000 */
  pos: Vec3;
}

export interface ProbeSnapshot {
  mission: Mission;
  /** heliocentric AU */
  pos: Vec3;
  /** AU/day */
  vel: Vec3;
  /** Earth → probe, km, ecliptic axes */
  geoKm: Vec3;
  distEarthKm: number;
  distSunKm: number;
  lightTimeS: number;
  speedKmS: number;
  available: boolean;
  /** true when the position comes from an approximate orbit model rather than Horizons */
  approx: boolean;
}

export interface SnapshotState {
  time: number;
  earthPos: Vec3 | null;
  bodies: Record<string, BodySnapshot>;
  probes: ProbeSnapshot[];
  byId: Record<string, ProbeSnapshot>;
}

/** All displayable coordinates for one frame, plus fit information. */
export interface FrameView {
  kind: FrameKind;
  compressed: boolean;
  fitRadius: number;
  /** display-space coordinates: AU for solar, km for earthMoon */
  bodies: Array<{ def: BodyDef; helio: Vec3; display: Vec3 }>;
  probes: Array<{ state: ProbeSnapshot; display: Vec3 }>;
  probeDisplayById: Record<string, Vec3>;
  earthDisplay: Vec3;
  earthHelio: Vec3;
}

const EMPTY_STATE: SnapshotState = { time: 0, earthPos: null, bodies: {}, probes: [], byId: {} };

export function computeSnapshot(manifest: Manifest, snapshot: Snapshot, timeMs: number): SnapshotState {
  const { times } = snapshot;
  const earthInterp = interpolateSeriesSafe(snapshot, 'earth', timeMs);
  const earthPos = earthInterp?.pos ?? null;

  const bodies: Record<string, BodySnapshot> = {};
  for (const def of manifest.bodies) {
    if (def.id === 'sun') {
      bodies.sun = { def, pos: [0, 0, 0] };
      continue;
    }
    const interp = interpolateSeriesSafe(snapshot, def.id, timeMs, true);
    if (interp) bodies[def.id] = { def, pos: interp.pos };
  }

  const probes: ProbeSnapshot[] = [];
  const byId: Record<string, ProbeSnapshot> = {};
  for (const mission of manifest.missions) {
    const series = snapshot.probes[mission.id];
    if (!series) continue;
    const interp = interpolateSeries(series, times, timeMs);
    if (!interp || !earthPos) continue;
    const geoKm = geocentricKm(interp.pos, earthPos);
    const distEarthKm = len(geoKm);
    const distSunKm = len(interp.pos) * AU_KM;
    const p: ProbeSnapshot = {
      mission,
      pos: interp.pos,
      vel: interp.vel,
      geoKm,
      distEarthKm,
      distSunKm,
      lightTimeS: distEarthKm / C_KM_S,
      speedKmS: (len(interp.vel) * AU_KM) / DAY_S,
      available: interp.inCoverage,
      approx: mission.orbitMode === 'approx',
    };
    probes.push(p);
    byId[mission.id] = p;
  }
  return { time: timeMs, earthPos, bodies, probes, byId };
}

function interpolateSeriesSafe(
  snapshot: Snapshot,
  key: string,
  timeMs: number,
  allowUnavailable = false,
) {
  const series = snapshot.bodies[key];
  if (!series) return null;
  const r = interpolateSeries(series, snapshot.times, timeMs);
  if (!r) return null;
  if (!allowUnavailable && !r.inCoverage) return null;
  if (allowUnavailable && !r.inCoverage) return null;
  return r;
}

export function emptySnapshotState(): SnapshotState {
  return EMPTY_STATE;
}

/** Outermost planetary reference orbit (Pluto aphelion, AU) — the solar system proper. */
export const SOLAR_PLANET_MAX_AU = 49.5;

/** Largest heliocentric distance present in the snapshot or planetary orbits (AU). */
const maxRadiusCache = new WeakMap<Snapshot, number>();
export function snapshotMaxHelioAU(snapshot: Snapshot): number {
  const cached = maxRadiusCache.get(snapshot);
  if (cached !== undefined) return cached;
  let max = SOLAR_PLANET_MAX_AU; // keeps the outer reference orbit in frame
  for (const series of Object.values(snapshot.probes)) {
    const s = series.states;
    for (let i = 0; i < s.length; i += 6) {
      const r = Math.hypot(s[i], s[i + 1], s[i + 2]);
      if (r > max) max = r;
    }
  }
  const rounded = Math.ceil(max * 10) / 10;
  maxRadiusCache.set(snapshot, rounded);
  return rounded;
}

export function isCompressed(frame: FrameKind, scaleMode: ScaleMode): boolean {
  return frame === 'solar' && scaleMode === 'compressed';
}

/**
 * Display-space fit radius for a frame/preset.
 *
 * True-distance full view fits the planetary system, not interstellar probes:
 * placing Voyager 1 (≈173 AU) in frame would collapse every planet into the
 * inner few percent of the viewport. Compressed mode keeps including probes so
 * the overview still shows them along the outer compressed edge.
 */
export function fitRadiusFor(
  frame: FrameKind,
  preset: PresetKind,
  scaleMode: ScaleMode,
  snapshot: Snapshot,
): number {
  if (frame === 'earthMoon') return EARTH_MOON_VIEW_RADIUS_KM;
  const compressed = scaleMode === 'compressed';
  const maxAU =
    preset === 'inner'
      ? 2.3
      : compressed
        ? snapshotMaxHelioAU(snapshot)
        : SOLAR_PLANET_MAX_AU;
  return radialMap(maxAU, compressed) * 1.08;
}

/** Whether a probe at this heliocentric distance falls inside the solar 3D viewport. */
export function isProbeInSolarView(
  helioAU: number,
  preset: PresetKind,
  scaleMode: ScaleMode,
  snapshot: Snapshot,
): boolean {
  const compressed = scaleMode === 'compressed';
  const displayR = compressed ? radialMap(helioAU, true) : helioAU;
  return displayR <= fitRadiusFor('solar', preset, scaleMode, snapshot) * 1.04;
}

/** True-scale full-system views need smaller spheres to stay inside the plot. */
export function bodyVisualScale(compressed: boolean, preset: PresetKind): number {
  return !compressed && preset === 'full' ? 0.22 : 1;
}

export function toFrameDisplay(
  helioAU: Vec3,
  frame: FrameKind,
  compressed: boolean,
  earthHelio: Vec3,
): Vec3 {
  if (frame === 'solar') return toDisplayVec(helioAU, compressed);
  return scale(sub(helioAU, earthHelio), AU_KM);
}

export function buildFrameView(
  state: SnapshotState,
  snapshot: Snapshot,
  frame: FrameKind,
  preset: PresetKind,
  scaleMode: ScaleMode,
): FrameView {
  const compressed = isCompressed(frame, scaleMode);
  const fitRadius = fitRadiusFor(frame, preset, scaleMode, snapshot);
  const earthHelio = state.earthPos ?? ([0, 0, 0] as Vec3);
  const earthDisplay = toFrameDisplay(earthHelio, frame, compressed, earthHelio);

  const bodies = Object.values(state.bodies).map((b) => ({
    def: b.def,
    helio: b.pos,
    display: toFrameDisplay(b.pos, frame, compressed, earthHelio),
  }));

  const probes: FrameView['probes'] = [];
  const probeDisplayById: Record<string, Vec3> = {};
  for (const p of state.probes) {
    const display = toFrameDisplay(p.pos, frame, compressed, earthHelio);
    probes.push({ state: p, display });
    probeDisplayById[p.mission.id] = display;
  }
  return { kind: frame, compressed, fitRadius, bodies, probes, probeDisplayById, earthDisplay, earthHelio };
}

/** Clips a history track to points at or before timeMs. */
export function clipTrack(track: Track, timeMs: number): Track['points'] {
  const pts = track.points;
  if (pts.length === 0) return [];
  if (timeMs >= pts[pts.length - 1][0]) return pts;
  if (timeMs < pts[0][0]) return [];
  let lo = 0;
  let hi = pts.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (pts[mid][0] <= timeMs) lo = mid;
    else hi = mid;
  }
  return pts.slice(0, lo + 1);
}

/** Recent path from snapshot states for one probe between two times. */
export function sliceRecentPath(
  snapshot: Snapshot,
  probeId: string,
  fromMs: number,
  toMs: number,
): Array<{ t: number; pos: Vec3 }> {
  const series = snapshot.probes[probeId];
  if (!series) return [];
  const n = series.states.length / 6;
  const out: Array<{ t: number; pos: Vec3 }> = [];
  for (let i = 0; i < n; i++) {
    const gi = series.startIndex + i;
    if (gi >= snapshot.times.length) break;
    const t = snapshot.times[gi];
    if (t < fromMs || t > toMs) continue;
    const o = i * 6;
    out.push({ t, pos: [series.states[o], series.states[o + 1], series.states[o + 2]] });
  }
  return out;
}

export function splitRecentSegments(
  state: ProbeSnapshot,
  snapshot: Snapshot,
  timeMs: number,
): { past: Array<{ t: number; pos: Vec3 }>; future: Array<{ t: number; pos: Vec3 }> } {
  const series = snapshot.probes[state.mission.id];
  if (!series) return { past: [], future: [] };
  const n = series.states.length / 6;
  const past: Array<{ t: number; pos: Vec3 }> = [];
  const future: Array<{ t: number; pos: Vec3 }> = [];
  for (let i = 0; i < n; i++) {
    const gi = series.startIndex + i;
    if (gi >= snapshot.times.length) break;
    const t = snapshot.times[gi];
    const o = i * 6;
    const pos: Vec3 = [series.states[o], series.states[o + 1], series.states[o + 2]];
    if (t <= timeMs) past.push({ t, pos });
    else future.push({ t, pos });
  }
  // Add the interpolated current point so the two segments meet exactly at the probe.
  past.push({ t: timeMs, pos: state.pos });
  future.unshift({ t: timeMs, pos: state.pos });
  return { past, future };
}

export interface DisplaySample {
  t: number;
  pos: Vec3;
}

/**
 * Builds display-space recent paths (snapshot window) for one probe.
 * In the Earth–Moon frame every sample is made relative to Earth *at that sample's time*,
 * otherwise Earth's own orbital motion would smear the lunar trails into a huge arc.
 */
export function recentDisplayPaths(
  snapshot: Snapshot,
  probeId: string,
  frame: FrameKind,
  compressed: boolean,
  timeMs: number,
  currentDisplay: Vec3,
): { past: DisplaySample[]; future: DisplaySample[] } {
  const series = snapshot.probes[probeId];
  if (!series) return { past: [], future: [] };
  const earth = snapshot.bodies.earth;
  const past: DisplaySample[] = [];
  const future: DisplaySample[] = [];
  const count = series.states.length / 6;

  for (let i = 0; i < count; i++) {
    const gi = series.startIndex + i;
    if (gi >= snapshot.times.length) break;
    const t = snapshot.times[gi];
    const o = i * 6;
    let helio: Vec3 = [series.states[o], series.states[o + 1], series.states[o + 2]];
    let display: Vec3;
    if (frame === 'earthMoon') {
      if (!earth) continue;
      const localEarth = gi - earth.startIndex;
      if (localEarth < 0 || localEarth * 6 + 2 >= earth.states.length) continue;
      const eo = localEarth * 6;
      const earthPos: Vec3 = [earth.states[eo], earth.states[eo + 1], earth.states[eo + 2]];
      display = scale(sub(helio, earthPos), AU_KM);
    } else {
      display = toDisplayVec(helio, compressed);
    }
    if (t <= timeMs) past.push({ t, pos: display });
    else future.push({ t, pos: display });
  }
  // Meet exactly at the interpolated current position.
  past.push({ t: timeMs, pos: currentDisplay });
  future.unshift({ t: timeMs, pos: currentDisplay });
  return { past, future };
}

/** Converts a stored history track into display-space samples, clipped to <= timeMs. */
export function trackDisplaySamples(
  track: Track,
  frame: FrameKind,
  compressed: boolean,
  timeMs: number,
): DisplaySample[] {
  const pts = clipTrack(track, timeMs);
  const out: DisplaySample[] = [];
  for (const p of pts) {
    // heliocentric tracks are AU; geocentric tracks (tracks/geo) are already km
    const pos: Vec3 = frame === 'solar' ? toDisplayVec([p[1], p[2], p[3]], compressed) : [p[1], p[2], p[3]];
    out.push({ t: p[0], pos });
  }
  return out;
}

export function matchesQuery(mission: Mission, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return (
    mission.nameZh.toLowerCase().includes(q) ||
    mission.nameEn.toLowerCase().includes(q) ||
    mission.targetZh.toLowerCase().includes(q) ||
    mission.agency.toLowerCase().includes(q) ||
    mission.id.includes(q)
  );
}

export function filterMissions(
  missions: Mission[],
  category: string,
  query: string,
  bodyId: string | null = null,
): Mission[] {
  return missions.filter(
    (m) =>
      (category === 'all' || m.category === category) &&
      (!bodyId || missionMatchesBodySystem(m, bodyId)) &&
      matchesQuery(m, query),
  );
}

export function sortMissions(
  missions: Mission[],
  byId: Record<string, ProbeSnapshot>,
  sort: SortMode,
): Mission[] {
  const list = [...missions];
  if (sort === 'name') {
    list.sort((a, b) => a.nameZh.localeCompare(b.nameZh, 'zh-CN'));
  } else if (sort === 'launch') {
    list.sort((a, b) => (a.launchDate < b.launchDate ? 1 : a.launchDate > b.launchDate ? -1 : 0));
  } else {
    list.sort((a, b) => {
      const da = byId[a.id]?.available ? byId[a.id].distEarthKm : Number.POSITIVE_INFINITY;
      const db = byId[b.id]?.available ? byId[b.id].distEarthKm : Number.POSITIVE_INFINITY;
      return da - db;
    });
  }
  return list;
}

export function isInView(display: Vec3, fitRadius: number, margin = 1.01): boolean {
  return len(display) <= fitRadius * margin;
}

export function addVec(a: Vec3, b: Vec3): Vec3 {
  return add(a, b);
}

export { distanceKmOfAU };
