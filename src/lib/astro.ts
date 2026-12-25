import type { OrbitElements, Snapshot, StateSeries } from './schema';

export type Vec3 = [number, number, number];

export const AU_KM = 149_597_870.7;
export const DAY_MS = 86_400_000;
export const DAY_S = 86_400;
export const C_KM_S = 299_792.458;
export const J2000_MS = Date.UTC(2000, 0, 1, 12, 0, 0);
export const EARTH_RADIUS_KM = 6371.0;
export const MOON_RADIUS_KM = 1737.4;
export const MEAN_LUNAR_DISTANCE_KM = 384_400;
/** 地月系预设的视野半径（km）：完整包住月球轨道并留出余量 */
export const EARTH_MOON_VIEW_RADIUS_KM = 560_000;

export const v3 = (x = 0, y = 0, z = 0): Vec3 => [x, y, z];
export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const len = (a: Vec3): number => Math.hypot(a[0], a[1], a[2]);
export const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const deg2rad = (d: number): number => (d * Math.PI) / 180;

export interface InterpolatedState {
  pos: Vec3;
  /** AU / day */
  vel: Vec3;
  /** index of the lower sample in the global time grid */
  index: number;
  inCoverage: boolean;
}

export function seriesCount(series: StateSeries): number {
  return series.states.length / 6;
}

export function seriesCoverage(series: StateSeries, times: number[]): [number, number] | null {
  const count = seriesCount(series);
  if (count === 0) return null;
  const last = series.startIndex + count - 1;
  if (last >= times.length) return null;
  return [times[series.startIndex], times[last]];
}

function getState(series: StateSeries, localIndex: number): [Vec3, Vec3] {
  const o = localIndex * 6;
  const s = series.states;
  return [
    [s[o], s[o + 1], s[o + 2]],
    [s[o + 3], s[o + 4], s[o + 5]],
  ];
}

/**
 * Cubic Hermite interpolation of a position + velocity state.
 * Velocities are in AU/day, so the Hermite tangent uses dt in days.
 */
export function interpolateSeries(
  series: StateSeries,
  times: number[],
  tMs: number,
): InterpolatedState | null {
  const count = seriesCount(series);
  if (count === 0 || times.length === 0) return null;
  const firstIdx = series.startIndex;
  const lastIdx = series.startIndex + count - 1;
  if (lastIdx >= times.length) return null;
  const tStart = times[firstIdx];
  const tEnd = times[lastIdx];
  if (tMs < tStart - 0.5 || tMs > tEnd + 0.5) {
    // Outside this target's coverage: report the nearest state but mark it unavailable.
    const localIndex = tMs < tStart ? 0 : count - 1;
    const [p, v] = getState(series, localIndex);
    return { pos: p, vel: v, index: localIndex, inCoverage: false };
  }
  if (tMs <= tStart) {
    const [p, v] = getState(series, 0);
    return { pos: p, vel: v, index: 0, inCoverage: true };
  }
  if (tMs >= tEnd) {
    const [p, v] = getState(series, count - 1);
    return { pos: p, vel: v, index: count - 1, inCoverage: true };
  }

  // Binary search for the interval containing tMs.
  let lo = 0;
  let hi = count - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (times[firstIdx + mid] <= tMs) lo = mid;
    else hi = mid;
  }
  const t0 = times[firstIdx + lo];
  const t1 = times[firstIdx + hi];
  const u = (tMs - t0) / (t1 - t0);
  const dtDays = (t1 - t0) / DAY_MS;
  const [p0, v0] = getState(series, lo);
  const [p1, v1] = getState(series, hi);

  const u2 = u * u;
  const u3 = u2 * u;
  const h00 = 2 * u3 - 3 * u2 + 1;
  const h10 = u3 - 2 * u2 + u;
  const h01 = -2 * u3 + 3 * u2;
  const h11 = u3 - u2;
  const pos: Vec3 = [0, 0, 0];
  const vel: Vec3 = [0, 0, 0];
  for (let k = 0; k < 3; k++) {
    pos[k] = h00 * p0[k] + h10 * dtDays * v0[k] + h01 * p1[k] + h11 * dtDays * v1[k];
    const d =
      (6 * u2 - 6 * u) * p0[k] +
      (3 * u2 - 4 * u + 1) * dtDays * v0[k] +
      (-6 * u2 + 6 * u) * p1[k] +
      (3 * u2 - 2 * u) * dtDays * v1[k];
    vel[k] = d / dtDays;
  }
  return { pos, vel, index: firstIdx + lo, inCoverage: true };
}

/**
 * Monotonic, direction-preserving radial compression used only for display.
 * The exponential term widens the inner solar system a little so that
 * realistic planetary discs do not overlap the Sun at full-system scale.
 * Distances read out elsewhere always use the unmodified values.
 */
export function radialMap(rAU: number, compressed: boolean): number {
  const r = Math.max(0, rAU);
  return compressed ? Math.log1p(r) + 0.55 * (1 - Math.exp(-r / 0.6)) : r;
}

export function toDisplayVec(v: Vec3, compressed: boolean): Vec3 {
  if (!compressed) return v;
  const r = len(v);
  if (r < 1e-12) return [0, 0, 0];
  const mapped = radialMap(r, true);
  const k = mapped / r;
  return [v[0] * k, v[1] * k, v[2] * k];
}

/** Static reference ellipse for a planet, from J2000 mean orbital elements. */
export function orbitPolyline(el: OrbitElements, segments = 180): Vec3[] {
  const { a, e, i, om, wbar } = el;
  const w = deg2rad(wbar - om);
  const inc = deg2rad(i);
  const node = deg2rad(om);
  const cw = Math.cos(w);
  const sw = Math.sin(w);
  const ci = Math.cos(inc);
  const si = Math.sin(inc);
  const cn = Math.cos(node);
  const sn = Math.sin(node);
  const b = a * Math.sqrt(Math.max(0, 1 - e * e));
  const pts: Vec3[] = [];
  for (let k = 0; k <= segments; k++) {
    const E = (k / segments) * Math.PI * 2;
    const xo = a * (Math.cos(E) - e);
    const yo = b * Math.sin(E);
    const x1 = xo * cw - yo * sw;
    const y1 = xo * sw + yo * cw;
    const y2 = y1 * ci;
    const z2 = y1 * si;
    pts.push([x1 * cn - y2 * sn, x1 * sn + y2 * cn, z2]);
  }
  return pts;
}

/** Samples the Moon's geocentric path (km) across the snapshot window. */
export function moonGeocentricRing(snapshot: Snapshot): Vec3[] {
  const earth = snapshot.bodies.earth;
  const moon = snapshot.bodies.moon;
  if (!earth || !moon) return [];
  const n = Math.min(seriesCount(earth), seriesCount(moon));
  const pts: Vec3[] = [];
  for (let k = 0; k < n; k++) {
    const e = getState(earth, k)[0];
    const m = getState(moon, k)[0];
    const rel = sub(m, e);
    pts.push(scale(rel, AU_KM));
  }
  return pts;
}

export function geocentricKm(posHelioAU: Vec3, earthHelioAU: Vec3): Vec3 {
  return scale(sub(posHelioAU, earthHelioAU), AU_KM);
}

export function distanceKmOfAU(vAU: Vec3): number {
  return len(vAU) * AU_KM;
}
