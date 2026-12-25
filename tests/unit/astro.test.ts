import { describe, expect, it } from 'vitest';
import {
  AU_KM,
  DAY_MS,
  add,
  distanceKmOfAU,
  geocentricKm,
  interpolateSeries,
  len,
  orbitPolyline,
  radialMap,
  scale,
  seriesCoverage,
  sub,
  toDisplayVec,
  type Vec3,
} from '../../src/lib/astro';
import { formatAU, formatKm, formatLightTime, formatSpeed } from '../../src/lib/format';
import type { StateSeries } from '../../src/lib/schema';

const T0 = Date.UTC(2026, 0, 1, 0, 0, 0);

describe('interpolateSeries', () => {
  it('reproduces linear motion exactly with Hermite interpolation', () => {
    const p0: Vec3 = [1, -2, 0.5];
    const v: Vec3 = [0.01, 0.02, -0.005]; // AU / day
    const p1 = add(p0, scale(v, 1));
    const series: StateSeries = { startIndex: 0, states: [...p0, ...v, ...p1, ...v] };
    const times = [T0, T0 + DAY_MS];
    const mid = interpolateSeries(series, times, T0 + DAY_MS / 2)!;
    expect(mid.inCoverage).toBe(true);
    expect(mid.pos[0]).toBeCloseTo(p0[0] + v[0] * 0.5, 10);
    expect(mid.pos[1]).toBeCloseTo(p0[1] + v[1] * 0.5, 10);
    expect(mid.pos[2]).toBeCloseTo(p0[2] + v[2] * 0.5, 10);
    expect(mid.vel[0]).toBeCloseTo(v[0], 10);
    expect(mid.vel[1]).toBeCloseTo(v[1], 10);
    expect(mid.vel[2]).toBeCloseTo(v[2], 10);
  });

  it('handles exact endpoints and marks points outside coverage as unavailable', () => {
    const series: StateSeries = { startIndex: 1, states: [1, 0, 0, 0, 0, 0, 2, 0, 0, 0, 0, 0] };
    const times = [T0, T0 + DAY_MS, T0 + 2 * DAY_MS, T0 + 3 * DAY_MS];
    expect(interpolateSeries(series, times, T0 + DAY_MS)!.pos[0]).toBeCloseTo(1, 12);
    expect(interpolateSeries(series, times, T0 + 2 * DAY_MS)!.pos[0]).toBeCloseTo(2, 12);
    expect(interpolateSeries(series, times, T0)!.inCoverage).toBe(false);
    expect(interpolateSeries(series, times, T0 + 3 * DAY_MS)!.inCoverage).toBe(false);
    expect(interpolateSeries({ startIndex: 0, states: [] }, times, T0)).toBeNull();
    expect(seriesCoverage(series, times)).toEqual([T0 + DAY_MS, T0 + 2 * DAY_MS]);
  });

  it('interpolates a cubic position curve consistently with velocity tangents', () => {
    // p(t) = [t^3, t^2, t] over two days; sample states at t=0 and t=2.
    const p = (t: number): Vec3 => [t ** 3, t ** 2, t];
    const v = (t: number): Vec3 => [3 * t ** 2, 2 * t, 1];
    const series: StateSeries = { startIndex: 0, states: [...p(0), ...v(0), ...p(2), ...v(2)] };
    const times = [T0, T0 + 2 * DAY_MS];
    const r = interpolateSeries(series, times, T0 + DAY_MS)!;
    // Cubic Hermite is exact for cubics: at t=1: p=[1,1,1], v=[3,2,1]
    expect(r.pos[0]).toBeCloseTo(1, 10);
    expect(r.pos[1]).toBeCloseTo(1, 10);
    expect(r.pos[2]).toBeCloseTo(1, 10);
    expect(r.vel[0]).toBeCloseTo(3, 10);
    expect(r.vel[1]).toBeCloseTo(2, 10);
    expect(r.vel[2]).toBeCloseTo(1, 10);
  });
});

describe('display transforms', () => {
  it('compresses radius monotonically and preserves direction', () => {
    const radii = [0.01, 0.39, 1, 5.2, 30, 170];
    const mapped = radii.map((r) => radialMap(r, true));
    for (let i = 1; i < mapped.length; i++) expect(mapped[i]).toBeGreaterThan(mapped[i - 1]);
    expect(mapped[0]).toBeGreaterThan(0);
    const v: Vec3 = [3, 4, 0]; // r = 5
    const out = toDisplayVec(v, true);
    expect(len(out)).toBeCloseTo(radialMap(5, true), 12);
    expect(out[0] / out[1]).toBeCloseTo(v[0] / v[1], 12);
    expect(out[2]).toBe(0);
    expect(toDisplayVec(v, false)).toEqual(v);
    expect(toDisplayVec([0, 0, 0], true)).toEqual([0, 0, 0]);
  });

  it('converts between heliocentric and geocentric km', () => {
    const earth: Vec3 = [1, 0.1, 0];
    const probe: Vec3 = [1.001, 0.1, 0];
    const rel = geocentricKm(probe, earth);
    expect(rel[0]).toBeCloseTo(0.001 * AU_KM, 6);
    expect(rel[1]).toBeCloseTo(0, 6);
    expect(distanceKmOfAU(sub(probe, earth))).toBeCloseTo(0.001 * AU_KM, 6);
    expect(len(rel)).toBeCloseTo(0.001 * AU_KM, 6);
  });
});

describe('orbitPolyline', () => {
  it('draws a closed circular orbit of radius a for e = 0', () => {
    const pts = orbitPolyline({ a: 2, e: 0, i: 0, om: 0, wbar: 0 }, 36);
    expect(pts.length).toBe(37);
    for (const p of pts) expect(len(p)).toBeCloseTo(2, 10);
    expect(len(sub(pts[0], pts[36]))).toBeCloseTo(0, 10);
  });

  it('respects pericentre/apocentre distances for an eccentric orbit', () => {
    const a = 1.5;
    const e = 0.2;
    const pts = orbitPolyline({ a, e, i: 30, om: 40, wbar: 70 }, 360).map(len);
    expect(Math.min(...pts)).toBeCloseTo(a * (1 - e), 2);
    expect(Math.max(...pts)).toBeCloseTo(a * (1 + e), 2);
  });
});

describe('formatting', () => {
  it('formats distances, light time and speed in human units', () => {
    expect(formatKm(384_400)).toBe('384,400 km');
    expect(formatKm(1_500_000)).toBe('150.0 万 km');
    expect(formatKm(25_000_000_000)).toBe('250.0 亿 km');
    expect(formatAU(1.2)).toBe('1.20 AU');
    expect(formatAU(0.002)).toBe('0.002 AU');
    expect(formatLightTime(1.2)).toBe('1.2 秒');
    expect(formatLightTime(499.004784)).toBe('8 分 19 秒');
    expect(formatLightTime(3600)).toBe('1 小时');
    expect(formatLightTime(86_400)).toBe('1 天');
    expect(formatSpeed(16.92)).toBe('16.92 km/s');
  });
});
