import { describe, expect, it } from 'vitest';
import { AU_KM, DAY_MS, DAY_S, len } from '../../src/lib/astro';
import {
  approxPositionAU,
  buildApproxSeries,
  keplerRelativeAU,
  solveKepler,
} from '../../scripts/lib/approxOrbit';
import type { ApproxOrbit } from '../../scripts/lib/catalog';
import type { StateSeries } from '../../src/lib/schema';

function bodySeries(pos: [number, number, number]): StateSeries {
  return { startIndex: 0, states: [...pos, 0, 0, 0] };
}

describe('approximate orbit models', () => {
  it('solves Kepler’s equation accurately', () => {
    for (const e of [0, 0.2, 0.7, 0.95]) {
      for (const M of [-3.2, -0.4, 0, 0.8, 3.1]) {
        const E = solveKepler(M, e);
        const wrapped = ((((M + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI;
        expect(E - e * Math.sin(E)).toBeCloseTo(wrapped, 10);
      }
    }
  });

  it('keeps a circular orbit at its semi-major axis and reproduces orbital speed', () => {
    const orbit: ApproxOrbit = {
      model: 'kepler',
      center: 'sun',
      aKm: AU_KM,
      e: 0,
      iDeg: 0,
      raanDeg: 0,
      argpDeg: 0,
      m0Deg: 0,
      epoch: '2026-12-24T20:00:00Z',
    };
    const t0 = Date.parse(orbit.epoch);
    const r0 = keplerRelativeAU(orbit, t0);
    expect(len(r0)).toBeCloseTo(1, 10);
    // One year later the circular orbit returns to the same longitude.
    const periodMs = 365.256 * DAY_MS;
    const r1 = keplerRelativeAU(orbit, t0 + periodMs);
    expect(r1[0]).toBeCloseTo(r0[0], 2);
    expect(r1[1]).toBeCloseTo(r0[1], 2);

    const times = [t0, t0 + 6 * 3_600_000, t0 + 12 * 3_600_000];
    const series = buildApproxSeries(orbit, 'test-circular', times, {});
    const speedKmS = (Math.hypot(series.states[3], series.states[4], series.states[5]) * AU_KM) / DAY_S;
    expect(speedKmS).toBeGreaterThan(29.2);
    expect(speedKmS).toBeLessThan(30.3);
  });

  it('places Sun–Earth L1/L2 along the Earth–Sun line and Earth–Moon L2 beyond the Moon', () => {
    const earth: [number, number, number] = [1, 0.1, 0.02];
    const moon: [number, number, number] = [1 + 384_400 / AU_KM, 0.1, 0.02];
    const bodies = { earth: bodySeries(earth), moon: bodySeries(moon) };
    const times = [Date.UTC(2026, 11, 24, 20, 0, 0)];

    const l1: ApproxOrbit = { model: 'lagrange', pair: 'sun-earth', point: 'l1', offsetKm: 1_500_000 };
    const l2: ApproxOrbit = { model: 'lagrange', pair: 'sun-earth', point: 'l2', offsetKm: 1_500_000 };
    const pL1 = approxPositionAU(l1, times, bodies, 0);
    const pL2 = approxPositionAU(l2, times, bodies, 0);
    expect(len(pL1) * AU_KM).toBeCloseTo(len(earth) * AU_KM - 1_500_000, 0);
    expect(len(pL2) * AU_KM).toBeCloseTo(len(earth) * AU_KM + 1_500_000, 0);

    const emL2: ApproxOrbit = { model: 'lagrange', pair: 'earth-moon', point: 'l2', offsetKm: 65_000 };
    const pEm = approxPositionAU(emL2, times, bodies, 0);
    expect(Math.hypot(pEm[0] - moon[0], pEm[1] - moon[1], pEm[2] - moon[2]) * AU_KM).toBeCloseTo(65_000, 3);
  });

  it('anchors fixed surface assets to their central body', () => {
    const mars: [number, number, number] = [1.4, -0.3, 0.05];
    const bodies = {
      mars: { startIndex: 0, states: [...mars, 0, 0, 0, ...mars, 0, 0, 0] },
    };
    const times = [0, DAY_MS];
    const fixed: ApproxOrbit = { model: 'fixed', center: 'mars' };
    expect(approxPositionAU(fixed, times, bodies, 0)).toEqual(mars);
    const series = buildApproxSeries(fixed, 'test-fixed', times, bodies);
    expect(series.states.slice(0, 3)).toEqual(mars);
    expect(series.states.slice(6, 9)).toEqual(mars);
    expect(series.states.every(Number.isFinite)).toBe(true);
  });

  it('offsets an earth-relative heliocentric orbit by phase and radius scale', () => {
    const bodies = { earth: bodySeries([1, 0, 0]) };
    const times = [0];
    const rel: ApproxOrbit = { model: 'earth_relative', offsetDeg: 90, radiusScale: 0.5 };
    const p = approxPositionAU(rel, times, bodies, 0);
    expect(p[0]).toBeCloseTo(0, 10);
    expect(p[1]).toBeCloseTo(0.5, 10);
  });
});
