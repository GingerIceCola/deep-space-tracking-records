import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BODY_VISUALS } from '../../src/lib/bodyVisuals';
import {
  bodySystemId,
  bodySystemLabel,
  isKnownBodyFilter,
  missionMatchesBodySystem,
} from '../../src/lib/bodySystems';
import { SATELLITES, SATELLITE_BY_ID, SATELLITES_BY_PARENT, satelliteAngleRad, satelliteOffset2D, satelliteOffsetThree, satelliteOrbitFactor, satelliteRadiusFactor } from '../../src/lib/satellites';
import { filterMissions } from '../../src/lib/scene';
import { manifestSchema } from '../../src/lib/schema';

const manifest = manifestSchema.parse(
  JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'public/data/manifest.json'), 'utf8')),
);
const PARENT_RADIUS_KM: Record<string, number> = {
  earth: 6371,
  mars: 3389.5,
  jupiter: 69911,
  saturn: 58232,
  uranus: 25362,
  neptune: 24622,
};

describe('natural satellites', () => {
  it('defines unique major moons with real orbital data and parent bodies', () => {
    const ids = new Set<string>();
    for (const sat of SATELLITES) {
      expect(ids.has(sat.id), `duplicate satellite id ${sat.id}`).toBe(false);
      ids.add(sat.id);
      expect(PARENT_RADIUS_KM[sat.parentId], `parent body for ${sat.id}`).toBeGreaterThan(0);
      expect(sat.radiusKm).toBeGreaterThan(0);
      expect(sat.orbitKm).toBeGreaterThan(PARENT_RADIUS_KM[sat.parentId]);
      expect(sat.periodDays).not.toBe(0);
      const visual = BODY_VISUALS[sat.id];
      expect(visual, `visual metadata for ${sat.id}`).toBeDefined();
      expect(visual.radiusKm).toBeCloseTo(sat.radiusKm, 6);
    }
    expect(SATELLITES_BY_PARENT.jupiter.map((s) => s.id)).toEqual(['io', 'europa', 'ganymede', 'callisto']);
    expect(SATELLITES_BY_PARENT.saturn.map((s) => s.id)).toContain('titan');
    expect(SATELLITES.length).toBeGreaterThanOrEqual(20);
  });

  it('keeps moon orbits and sizes in real order in both size modes', () => {
    const jupiter = BODY_VISUALS.jupiter.radiusKm;
    const moons = SATELLITES_BY_PARENT.jupiter;
    const byRadius = [...moons].sort((a, b) => a.radiusKm - b.radiusKm);
    for (const mode of ['visual', 'real'] as const) {
      for (let i = 1; i < moons.length; i++) {
        expect(satelliteOrbitFactor(moons[i], jupiter, mode)).toBeGreaterThan(
          satelliteOrbitFactor(moons[i - 1], jupiter, mode),
        );
      }
      for (let i = 1; i < byRadius.length; i++) {
        expect(satelliteRadiusFactor(byRadius[i], jupiter, mode)).toBeGreaterThan(
          satelliteRadiusFactor(byRadius[i - 1], jupiter, mode),
        );
      }
    }
    const io = SATELLITE_BY_ID.io;
    expect(satelliteOrbitFactor(io, jupiter, 'real')).toBeCloseTo(io.orbitKm / jupiter, 10);
    expect(satelliteOrbitFactor(io, jupiter, 'visual')).toBeCloseTo(Math.sqrt(io.orbitKm / jupiter), 10);
    expect(satelliteRadiusFactor(io, jupiter, 'real')).toBeCloseTo(io.radiusKm / jupiter, 10);
    expect(satelliteRadiusFactor(io, jupiter, 'visual')).toBeCloseTo(Math.sqrt(io.radiusKm / jupiter), 10);

    const t = Date.UTC(2026, 0, 1);
    const angle = satelliteAngleRad(io, t);
    const [x, y, z] = satelliteOffsetThree(io, t, 0);
    expect(x).toBeCloseTo(Math.cos(angle), 10);
    expect(y).toBeCloseTo(0, 10);
    expect(z).toBeCloseTo(Math.sin(angle), 10);
    expect(Math.hypot(x, y, z)).toBeCloseTo(1, 10);
    const [ox, oy] = satelliteOffset2D(io, t);
    expect(ox).toBeCloseTo(Math.cos(angle), 10);
    expect(oy).toBeCloseTo(Math.sin(angle), 10);
  });

  it('advances phases by the real period and treats Triton as retrograde', () => {
    const t0 = Date.UTC(2026, 0, 1);
    const io = SATELLITE_BY_ID.io;
    const a0 = satelliteAngleRad(io, t0);
    const a1 = satelliteAngleRad(io, t0 + io.periodDays * 86_400_000);
    const delta = Math.atan2(Math.sin(a1 - a0), Math.cos(a1 - a0));
    expect(Math.abs(delta)).toBeLessThan(1e-6);

    const triton = SATELLITE_BY_ID.triton;
    const tr0 = satelliteAngleRad(triton, t0);
    const tr1 = satelliteAngleRad(triton, t0 + 86_400_000);
    const step = Math.atan2(Math.sin(tr1 - tr0), Math.cos(tr1 - tr0));
    expect(step).toBeLessThan(0);
  });

  it('maps clicked bodies to planetary systems and filters missions', () => {
    expect(bodySystemId('io')).toBe('jupiter');
    expect(bodySystemId('moon')).toBe('earth');
    expect(bodySystemId('titan')).toBe('saturn');
    expect(bodySystemLabel('io')).toBe('木星');
    expect(bodySystemLabel('moon')).toBe('地月系');
    expect(isKnownBodyFilter('venus')).toBe(true);
    expect(isKnownBodyFilter('nibiru')).toBe(false);

    const jupiter = manifest.missions
      .filter((m) => missionMatchesBodySystem(m, 'jupiter'))
      .map((m) => m.id);
    expect(jupiter).toEqual(expect.arrayContaining(['juno', 'juice', 'europa-clipper']));
    expect(jupiter).not.toContain('perseverance');

    const lunar = manifest.missions
      .filter((m) => missionMatchesBodySystem(m, 'earth'))
      .map((m) => m.id);
    expect(lunar).toEqual(expect.arrayContaining(['lro', 'queqiao']));
    expect(lunar).not.toContain('parker-solar-probe');

    const solar = manifest.missions
      .filter((m) => missionMatchesBodySystem(m, 'sun'))
      .map((m) => m.id);
    expect(solar).toEqual(expect.arrayContaining(['parker-solar-probe', 'solar-orbiter']));
    expect(solar).not.toContain('bepi-colombo');

    const mars = manifest.missions
      .filter((m) => missionMatchesBodySystem(m, 'mars'))
      .map((m) => m.id);
    expect(mars).toContain('perseverance');

    const filtered = filterMissions(manifest.missions, 'all', '', 'jupiter');
    expect(filtered.length).toBe(jupiter.length);
    expect(filtered.every((m) => missionMatchesBodySystem(m, 'jupiter'))).toBe(true);
    expect(filterMissions(manifest.missions, 'all', '', 'saturn')).toHaveLength(0);
  });
});
