import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadMissionCatalog } from '../../scripts/lib/catalog';
import {
  DAY_MS,
  HorizonsDataError,
  buildHorizonsUrl,
  floorToStep,
  ceilToStep,
  flattenGrid,
  parseHorizonsCalendarMs,
  parseHorizonsVectors,
} from '../../scripts/lib/horizons';
import {
  SNAPSHOT_STEP_MS,
  autoHistoryStep,
  buildHistoryPlans,
  buildSnapshotPlan,
} from '../../scripts/lib/queries';

const fixture = fs.readFileSync(path.resolve(process.cwd(), 'tests/fixtures/horizons-voyager1.txt'), 'utf8');

describe('Horizons vector parser', () => {
  it('parses the Voyager 1 fixture with target name, count and timestamps', () => {
    const { targetName, rows } = parseHorizonsVectors(fixture);
    expect(targetName).toContain('Voyager 1');
    expect(rows.length).toBe(181);
    expect(new Date(rows[0].ms).toISOString()).toBe('2026-12-10T00:00:00.000Z');
    expect(new Date(rows[rows.length - 1].ms).toISOString()).toBe('2027-01-24T00:00:00.000Z');
    expect(rows[0].state).toHaveLength(6);
    expect(rows[0].state[0]).toBeCloseTo(-32.25, 2);
    expect(rows[0].state[1]).toBeCloseTo(-137.37, 2);
    expect(rows[0].state[2]).toBeCloseTo(99.39, 2);
    // speed magnitude ~16.8 km/s from AU/day
    const speed = Math.hypot(...rows[0].state.slice(3)) * 149_597_870.7 / 86_400;
    expect(speed).toBeGreaterThan(15);
    expect(speed).toBeLessThan(19);
  });

  it('reports logical Horizons errors with the full wrapped date', () => {
    const errText =
      '   API VERSION: 1.2 API SOURCE: NASA/JPL Horizons API No ephemeris\n' +
      '   for target "Voyager 1 (spacecraft)" prior to A.D. 1977-SEP-05\n' +
      '   13:59:24.3830 TDB\n';
    expect(() => parseHorizonsVectors(errText)).toThrow(HorizonsDataError);
    try {
      parseHorizonsVectors(errText);
    } catch (e) {
      expect((e as Error).message).toContain('1977-SEP-05 13:59:24.3830');
      expect(parseHorizonsCalendarMs((e as Error).message)).toBe(Date.UTC(1977, 8, 5, 13, 59, 24) + 383);
    }
  });

  it('flattenGrid accepts an aligned grid and rejects misalignment', () => {
    const { rows } = parseHorizonsVectors(fixture);
    const times = rows.map((r) => r.ms);
    const flat = flattenGrid(rows, times, 6 * 3_600_000, 'test');
    expect(flat.length).toBe(rows.length * 6);
    expect(flat[0]).toBeCloseTo(rows[0].state[0], 12);
    expect(() => flattenGrid(rows, times.slice(0, 10), 6 * 3_600_000, 'test')).toThrow(/预期/);
    const shifted = times.map((t, i) => (i === 5 ? t + 3 * 3_600_000 : t));
    expect(() => flattenGrid(rows, shifted, 6 * 3_600_000, 'test')).toThrow(/错位/);
  });

  it('parses calendar labels and builds stable URLs', () => {
    expect(parseHorizonsCalendarMs('A.D. 2026-Dec-24 00:00:00.0000')).toBe(Date.UTC(2026, 11, 24));
    expect(parseHorizonsCalendarMs('2024-OCT-14 16:15:03.7124')).toBeCloseTo(Date.UTC(2024, 9, 14, 16, 15, 3) + 712.4, 6);
    expect(parseHorizonsCalendarMs('nonsense')).toBeNull();

    const url = buildHorizonsUrl({
      command: '-85',
      startMs: Date.UTC(2009, 5, 18, 22, 18),
      endMs: Date.UTC(2026, 11, 25),
      step: '2d',
      center: '500@399',
      units: 'KM-S',
    });
    expect(url).toContain("COMMAND='-85'");
    expect(url).toContain("CENTER='500%40399'");
    expect(url).toContain("OUT_UNITS='KM-S'");
    expect(url).toContain("START_TIME='2009-06-18%2022%3A18'");
    expect(url).toContain("STEP_SIZE='2d'");
    expect(url).toContain("VEC_TABLE='2'");
    expect(url).toContain("CSV_FORMAT='YES'");
  });
});

describe('query planning', () => {
  const catalog = loadMissionCatalog();
  const now = Date.UTC(2026, 11, 24, 20, 0, 0);

  it('loads a clean, deduplicated mission catalog', () => {
    expect(catalog.missions.length).toBeGreaterThan(24);
    expect(new Set(catalog.missions.map((m) => m.id)).size).toBe(catalog.missions.length);
    for (const m of catalog.missions) {
      expect(m.labelZh, `${m.id} labelZh`).toBeTruthy();
      expect(m.sources.length).toBeGreaterThan(0);
      expect(['active', 'surface']).toContain(m.status);
      if (m.orbitMode === 'horizons') {
        expect(m.command, `${m.id} command`).toMatch(/^-?\d+$/);
      } else {
        expect(m.orbit, `${m.id} approx orbit`).toBeTruthy();
        expect(m.orbitNote, `${m.id} approx note`).toBeTruthy();
      }
      expect(m.milestones.length).toBeGreaterThan(0);
    }
    expect(catalog.missions.find((m) => m.id === 'hera')?.category).toBe('small');
  });

  it('builds a 6-hour snapshot grid from now-14d to now+30d', () => {
    const plan = buildSnapshotPlan(catalog, now);
    expect(plan.window.start).toBe(Date.UTC(2026, 11, 10, 18, 0, 0));
    expect(plan.window.end).toBe(Date.UTC(2027, 0, 24, 0, 0, 0));
    expect(plan.times.length).toBe(178);
    expect(plan.times[0]).toBe(plan.window.start);
    expect(plan.times[plan.times.length - 1]).toBe(plan.window.end);
    for (let i = 1; i < plan.times.length; i++) {
      expect(plan.times[i] - plan.times[i - 1]).toBe(SNAPSHOT_STEP_MS);
    }
    expect(plan.bodyQueries.map((q) => q.id)).toEqual([
      'mercury', 'venus', 'earth', 'moon', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto',
    ]);
    const horizonsCount = catalog.missions.filter((m) => m.orbitMode === 'horizons').length;
    expect(plan.probeQueries.length).toBe(horizonsCount);
    expect(
      plan.probeQueries.some((q) => catalog.missions.find((m) => m.id === q.id)?.orbitMode === 'approx'),
    ).toBe(false);
    expect(plan.probeQueries.find((q) => q.id === 'voyager-1')?.command).toBe('-31');
    expect(plan.probeQueries.every((q) => q.step === '6h')).toBe(true);
  });

  it('plans one heliocentric history per probe and geocentric tracks for lunar probes', () => {
    const plans = buildHistoryPlans(catalog, now);
    const horizonsCount = catalog.missions.filter((m) => m.orbitMode === 'horizons').length;
    expect(plans.length).toBe(horizonsCount);
    expect(plans.every((p) => p.url.includes('CENTER='))).toBe(true);
    expect(new Set(plans.map((p) => p.key)).size).toBe(horizonsCount);
    const v1 = plans.find((p) => p.id === 'voyager-1')!;
    expect(v1.step).toBe('7d');
    expect(new Date(v1.requestedStartMs).toISOString()).toBe('1977-09-05T00:00:00.000Z');
    expect(new Date(v1.endMs).toISOString()).toBe('2026-12-25T00:00:00.000Z');
    const lro = plans.find((p) => p.id === 'lro')!;
    expect(lro.step).toBe('2d'); // per-mission override
  });

  it('autoHistoryStep keeps point counts manageable', () => {
    expect(autoHistoryStep(18_000)).toBe('7d');
    expect(autoHistoryStep(50_000)).toBe('7d'); // capped: last grid point stays within the 10-day end guard
    expect(autoHistoryStep(1_000)).toBe('12h');
    expect(autoHistoryStep(10)).toBe('6h');
    expect(autoHistoryStep(6_000)).toBe('5d');
    expect(floorToStep(now + 3 * 3_600_000, SNAPSHOT_STEP_MS)).toBe(Date.UTC(2026, 11, 24, 18, 0, 0));
    expect(ceilToStep(now + 3 * 3_600_000, SNAPSHOT_STEP_MS)).toBe(Date.UTC(2026, 11, 25, 0, 0, 0));
  });
});

describe('time grid arithmetic sanity', () => {
  it('DAY_MS constant matches', () => {
    expect(DAY_MS).toBe(86_400_000);
  });
});
