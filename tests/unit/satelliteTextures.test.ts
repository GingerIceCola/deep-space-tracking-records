import { describe, expect, it } from 'vitest';
import { BODY_VISUALS } from '../../src/lib/bodyVisuals';
import { SATELLITES } from '../../src/lib/satellites';
import { MOON_SURFACES, moonSurfaceFor } from '../../src/lib/satelliteTextures';

const HEX = /^#[0-9a-f]{6}$/i;

describe('procedural moon surface recipes', () => {
  it('covers every natural satellite with a complete palette and relief spec', () => {
    for (const sat of SATELLITES) {
      const spec = moonSurfaceFor(sat.id);
      expect(spec, sat.id).not.toBeNull();
      expect(MOON_SURFACES[sat.id], sat.id).toBeDefined();
      expect(spec!.base).toMatch(HEX);
      expect(spec!.light).toMatch(HEX);
      expect(spec!.dark).toMatch(HEX);
      expect(spec!.accent).toMatch(HEX);
      expect(spec!.rough).toBeGreaterThan(0);
      expect(spec!.rough).toBeLessThanOrEqual(1);
      expect(spec!.relief).toBeGreaterThanOrEqual(0);
      expect(spec!.relief).toBeLessThanOrEqual(1.2);
      expect(spec!.craters).toBeGreaterThanOrEqual(0);
    }
  });

  it('gives geologically distinct recipes to the major moons', () => {
    expect(MOON_SURFACES.io.kind).toBe('volcanic');
    expect(MOON_SURFACES.io.craters).toBe(0);
    expect(MOON_SURFACES.europa.kind).toBe('ice-cracked');
    expect(MOON_SURFACES.europa.craters).toBeLessThan(5);
    expect(MOON_SURFACES.ganymede.kind).toBe('grooved');
    expect(MOON_SURFACES.callisto.kind).toBe('cratered-dark');
    expect(MOON_SURFACES.titan.kind).toBe('haze');
    expect(MOON_SURFACES.titan.craters).toBe(0);
    expect(MOON_SURFACES.titan.relief).toBe(0);
    expect(MOON_SURFACES.enceladus.stripes).toBe(true);
    expect(MOON_SURFACES.iapetus.darkSide).toBe(true);
    expect(MOON_SURFACES.mimas.bigCrater).toBe(true);
    expect(MOON_SURFACES.triton.dimples).toBe(true);
    expect(MOON_SURFACES.miranda.coronae).toBe(true);
    // Distinct geology — not the same generic cratered rock for every moon.
    const kinds = new Set(Object.values(MOON_SURFACES).map((s) => s.kind));
    expect(kinds.size).toBeGreaterThanOrEqual(10);
  });

  it('matches the visual registry and keeps Titan as the only satellite atmosphere', () => {
    for (const sat of SATELLITES) {
      const visual = BODY_VISUALS[sat.id];
      expect(visual.recipe, sat.id).toBe(MOON_SURFACES[sat.id].kind);
      if (sat.id === 'titan') expect(visual.atmosphere, 'Titan haze shell').toBeDefined();
      else expect(visual.atmosphere, `${sat.id} atmosphere`).toBeUndefined();
    }
    expect(moonSurfaceFor('not-a-moon')).toBeNull();
  });
});
