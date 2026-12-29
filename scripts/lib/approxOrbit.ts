/**
 * Approximate orbit models for missions without a current public ephemeris.
 *
 * These series are explicitly labelled "approx" in the manifest and rendered
 * with dashed glyphs/trails. They are visualization aids, not navigation data.
 *   - kepler: two-body ellipse around a central body (Sun, Moon, Mars, ...)
 *   - lagrange: L1/L2 point position derived from the paired body states
 *   - fixed: surface/stationary asset placed at its central body's position
 *   - earth_relative: heliocentric orbit with a fixed phase/radius offset from Earth
 */
import { AU_KM, DAY_MS, type Vec3 } from '../../src/lib/astro';
import type { ApproxOrbit } from './catalog';
import type { StateSeries } from '../../src/lib/schema';

export const BODY_MU_KM3_S2: Record<string, number> = {
  sun: 1.32712440018e11,
  mercury: 22031.9,
  venus: 324858.592,
  earth: 398600.4355,
  moon: 4902.8001,
  mars: 42828.3752,
  jupiter: 126686534,
  saturn: 37931187,
  uranus: 5793939,
  neptune: 6836529,
  pluto: 871,
};

export const DEG = Math.PI / 180;

export function normalize(v: Vec3): Vec3 {
  const l = Math.hypot(v[0], v[1], v[2]);
  return l > 1e-15 ? [v[0] / l, v[1] / l, v[2] / l] : [0, 0, 0];
}

/** Solves Kepler's equation E - e sin E = M (elliptic, 0 <= e < 1). */
export function solveKepler(M: number, e: number): number {
  const wrapped = ((((M + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI;
  let E = wrapped + e * Math.sin(wrapped);
  for (let i = 0; i < 16; i++) {
    const f = E - e * Math.sin(E) - wrapped;
    const d = 1 - e * Math.cos(E);
    const step = f / d;
    E -= step;
    if (Math.abs(step) < 1e-13) break;
  }
  return E;
}

type KeplerOrbit = Extract<ApproxOrbit, { model: 'kepler' }>;

/** Relative position (AU) from the central body for a Kepler ellipse at time tMs. */
export function keplerRelativeAU(orbit: KeplerOrbit, tMs: number): Vec3 {
  const mu = BODY_MU_KM3_S2[orbit.center];
  if (!mu) throw new Error(`Unknown central body for Kepler orbit: ${orbit.center}`);
  const epochMs = Date.parse(orbit.epoch);
  if (!Number.isFinite(epochMs)) throw new Error(`Invalid Kepler epoch: ${orbit.epoch}`);
  const n = Math.sqrt(mu / orbit.aKm ** 3); // rad/s
  const M = orbit.m0Deg * DEG + n * ((tMs - epochMs) / 1000);
  const E = solveKepler(M, orbit.e);
  const xp = orbit.aKm * (Math.cos(E) - orbit.e);
  const yp = orbit.aKm * Math.sqrt(1 - orbit.e * orbit.e) * Math.sin(E);

  const cw = Math.cos(orbit.argpDeg * DEG);
  const sw = Math.sin(orbit.argpDeg * DEG);
  const co = Math.cos(orbit.raanDeg * DEG);
  const so = Math.sin(orbit.raanDeg * DEG);
  const ci = Math.cos(orbit.iDeg * DEG);
  const si = Math.sin(orbit.iDeg * DEG);

  const x1 = xp * cw - yp * sw;
  const y1 = xp * sw + yp * cw;
  const x2 = x1 * co - y1 * ci * so;
  const y2 = x1 * so + y1 * ci * co;
  const z2 = y1 * si;
  return [x2 / AU_KM, y2 / AU_KM, z2 / AU_KM];
}

function bodyPos(bodies: Record<string, StateSeries>, id: string, index: number, missionId: string): Vec3 {
  const s = bodies[id];
  if (!s) throw new Error(`Approx orbit for ${missionId} needs body state: ${id}`);
  const o = (s.startIndex + index) * 6;
  return [s.states[o], s.states[o + 1], s.states[o + 2]];
}

/** Heliocentric position (AU) of an approximate object at snapshot frame `index`. */
export function approxPositionAU(
  orbit: ApproxOrbit,
  times: number[],
  bodies: Record<string, StateSeries>,
  index: number,
  missionId = 'approx',
): Vec3 {
  const t = times[index];
  switch (orbit.model) {
    case 'kepler': {
      const rel = keplerRelativeAU(orbit, t);
      if (orbit.center === 'sun') return rel;
      const c = bodyPos(bodies, orbit.center, index, missionId);
      return [c[0] + rel[0], c[1] + rel[1], c[2] + rel[2]];
    }
    case 'lagrange': {
      const offsetAU = orbit.offsetKm / AU_KM;
      const sign = orbit.point === 'l1' ? -1 : 1;
      if (orbit.pair === 'sun-earth') {
        const earth = bodyPos(bodies, 'earth', index, missionId);
        const u = normalize(earth);
        return [earth[0] + u[0] * offsetAU * sign, earth[1] + u[1] * offsetAU * sign, earth[2] + u[2] * offsetAU * sign];
      }
      const earth = bodyPos(bodies, 'earth', index, missionId);
      const moon = bodyPos(bodies, 'moon', index, missionId);
      const u = normalize([moon[0] - earth[0], moon[1] - earth[1], moon[2] - earth[2]]);
      return [moon[0] + u[0] * offsetAU * sign, moon[1] + u[1] * offsetAU * sign, moon[2] + u[2] * offsetAU * sign];
    }
    case 'fixed': {
      const c = bodyPos(bodies, orbit.center, index, missionId);
      const off = (orbit.offsetKm ?? 0) / AU_KM;
      return [c[0] + off, c[1], c[2]];
    }
    case 'earth_relative': {
      const earth = bodyPos(bodies, 'earth', index, missionId);
      const a = orbit.offsetDeg * DEG;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      return [
        (earth[0] * ca - earth[1] * sa) * orbit.radiusScale,
        (earth[0] * sa + earth[1] * ca) * orbit.radiusScale,
        earth[2] * orbit.radiusScale,
      ];
    }
  }
}

function vsub(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function vscale(a: Vec3, s: number): Vec3 {
  return [a[0] * s, a[1] * s, a[2] * s];
}

function vdot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function vcross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function vlen(a: Vec3): number {
  return Math.hypot(a[0], a[1], a[2]);
}

/** Semi-major axis (km) from a relative state; null when the orbit is unbound. */
export function twoBodySemiMajorAxisKm(r: Vec3, v: Vec3, mu: number): number | null {
  const rMag = vlen(r);
  if (!(rMag > 0) || !(mu > 0)) return null;
  const energy = vdot(v, v) / 2 - mu / rMag;
  if (!(energy < 0)) return null;
  return -mu / (2 * energy);
}

/** Two-body orbital period (seconds) for an elliptic orbit; null when unbound. */
export function twoBodyPeriodSec(r: Vec3, v: Vec3, mu: number): number | null {
  const a = twoBodySemiMajorAxisKm(r, v, mu);
  if (a === null) return null;
  return 2 * Math.PI * Math.sqrt((a * a * a) / mu);
}

/**
 * Propagates an elliptic two-body state (km, km/s, μ km³/s²) by dt seconds.
 * Uses the perifocal basis and Kepler's equation so repeated revolutions stay
 * accurate; returns null for unbound/degenerate states.
 */
export function propagateTwoBodyKm(r0: Vec3, v0: Vec3, mu: number, dtSec: number): Vec3 | null {
  const rMag = vlen(r0);
  if (!(rMag > 0) || !(mu > 0)) return null;
  const a = twoBodySemiMajorAxisKm(r0, v0, mu);
  if (a === null) return null;
  const h = vcross(r0, v0);
  const hMag = vlen(h);
  if (!(hMag > 1e-9)) return null;
  const hHat = vscale(h, 1 / hMag);
  const eVec = vsub(vscale(vcross(v0, h), 1 / mu), vscale(r0, 1 / rMag));
  let e = vlen(eVec);
  let P: Vec3;
  if (e > 1e-9) {
    P = vscale(eVec, 1 / e);
  } else {
    e = 0;
    P = vscale(r0, 1 / rMag);
  }
  const Q = vcross(hHat, P);
  const b = a * Math.sqrt(Math.max(0, 1 - e * e));
  const cosE0 = Math.min(1, Math.max(-1, vdot(r0, P) / a + e));
  const sinE0 = b > 0 ? vdot(r0, Q) / b : 0;
  const E0 = Math.atan2(sinE0, cosE0);
  const M0 = E0 - e * Math.sin(E0);
  const n = Math.sqrt(mu / (a * a * a));
  const E = solveKepler(M0 + n * dtSec, e);
  const x = a * (Math.cos(E) - e);
  const y = b * Math.sin(E);
  return [x * P[0] + y * Q[0], x * P[1] + y * Q[1], x * P[2] + y * Q[2]];
}

/** Full-window state series (heliocentric AU + AU/day) for an approximate probe. */
export function buildApproxSeries(
  orbit: ApproxOrbit,
  missionId: string,
  times: number[],
  bodies: Record<string, StateSeries>,
): StateSeries {
  const n = times.length;
  if (n < 2) throw new Error(`Approx orbit for ${missionId} needs at least 2 frames`);
  const pos: Vec3[] = new Array(n);
  for (let i = 0; i < n; i++) pos[i] = approxPositionAU(orbit, times, bodies, i, missionId);
  const states = new Array<number>(n * 6);
  for (let i = 0; i < n; i++) {
    const prev = Math.max(0, i - 1);
    const next = Math.min(n - 1, i + 1);
    const dtDays = (times[next] - times[prev]) / DAY_MS;
    const vx = (pos[next][0] - pos[prev][0]) / dtDays;
    const vy = (pos[next][1] - pos[prev][1]) / dtDays;
    const vz = (pos[next][2] - pos[prev][2]) / dtDays;
    states[i * 6] = pos[i][0];
    states[i * 6 + 1] = pos[i][1];
    states[i * 6 + 2] = pos[i][2];
    states[i * 6 + 3] = vx;
    states[i * 6 + 4] = vy;
    states[i * 6 + 5] = vz;
  }
  return { startIndex: 0, states };
}
