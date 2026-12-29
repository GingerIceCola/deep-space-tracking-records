import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BODIES } from '../../src/lib/bodies';
import {
  BODY_VISUALS,
  earthMoonBodyDiscPx,
  earthMoonBodyFraction,
  solarBodyDiscPx,
  solarBodyFraction,
  solarDisplayDiscPx,
  solarDisplayFraction,
} from '../../src/lib/bodyVisuals';
import { probeGlyphKind } from '../../src/lib/catalogMeta';
import { SATELLITES } from '../../src/lib/satellites';
import { MOON_SURFACES } from '../../src/lib/satelliteTextures';

const publicDir = path.resolve(process.cwd(), 'public');

describe('body visual metadata', () => {
  it('covers every body in the catalog with valid visual parameters', () => {
    for (const body of BODIES) {
      const v = BODY_VISUALS[body.id];
      expect(v, `missing visuals for ${body.id}`).toBeDefined();
      expect(v.texture).toMatch(/^\/textures\//);
      expect(v.radiusKm).toBeGreaterThan(0);
      expect(solarBodyFraction(body.id, 'visual')).toBeGreaterThan(0);
      expect(solarBodyFraction(body.id, 'real')).toBeGreaterThan(0);
      expect(solarBodyDiscPx(body.id, 'visual')).toBeGreaterThan(0);
      expect(solarBodyDiscPx(body.id, 'real')).toBeGreaterThan(0);
      expect(Number.isFinite(v.obliquityDeg)).toBe(true);
      expect(Number.isFinite(v.rotationHours)).toBe(true);
      expect(v.rotationHours).not.toBe(0);
    }
  });

  it('ships every referenced texture locally', () => {
    for (const v of Object.values(BODY_VISUALS)) {
      const files = [v.texture, v.clouds, v.nightMap, v.ring?.texture].filter((x): x is string => !!x);
      for (const url of files) {
        const file = path.join(publicDir, url.replace(/^\/+/, ''));
        expect(fs.existsSync(file), `missing texture ${url}`).toBe(true);
        expect(fs.statSync(file).size).toBeGreaterThan(1000);
        const small = path.join(publicDir, url.replace('/textures/2k_', '/textures/1k_').replace(/^\/+/, ''));
        expect(fs.existsSync(small), `missing compact texture ${small}`).toBe(true);
        expect(fs.statSync(small).size).toBeGreaterThan(500);
      }
    }
  });

  it('gives every natural satellite a recipe and real maps where bundled', () => {
    for (const sat of SATELLITES) {
      const v = BODY_VISUALS[sat.id];
      expect(v, sat.id).toBeDefined();
      expect(v.recipe, `${sat.id} recipe`).toBeDefined();
      expect(MOON_SURFACES[sat.id], `${sat.id} procedural surface spec`).toBeDefined();
      if (v.texture) {
        expect(v.texture, `${sat.id} texture path`).toBe(`/textures/2k_${sat.id}.jpg`);
        expect(v.relief, `${sat.id} relief`).toBeGreaterThan(0);
      }
      if (v.shape) {
        expect(v.shape, `${sat.id} shape`).toHaveLength(3);
        for (const factor of v.shape) {
          expect(factor, `${sat.id} shape factor`).toBeGreaterThan(0.5);
          expect(factor, `${sat.id} shape factor`).toBeLessThan(1.5);
        }
      }
    }
    expect(BODY_VISUALS.europa.texture).toBe('/textures/2k_europa.jpg');
    expect(BODY_VISUALS.io.texture).toBe('');
    expect(BODY_VISUALS.titan.atmosphere?.strength).toBeGreaterThan(0.5);
    expect(BODY_VISUALS.earth.nightMap).toBe('/textures/2k_earth_nightmap.jpg');
  });

  it('derives body sizes from real radii with the Sun largest', () => {
    const sun = BODY_VISUALS.sun.radiusKm;
    const jupiter = BODY_VISUALS.jupiter.radiusKm;
    const earth = BODY_VISUALS.earth.radiusKm;

    for (const mode of ['visual', 'real'] as const) {
      expect(solarBodyFraction('sun', mode)).toBeGreaterThan(solarBodyFraction('jupiter', mode));
      expect(solarBodyFraction('jupiter', mode)).toBeGreaterThan(solarBodyFraction('earth', mode));
      expect(solarBodyDiscPx('sun', mode)).toBeGreaterThan(solarBodyDiscPx('jupiter', mode));
    }

    // Visual mode: square-root compression, Sun ≈ 3.16× Jupiter and ≈ 10.4× Earth.
    expect(solarBodyFraction('sun', 'visual') / solarBodyFraction('jupiter', 'visual')).toBeCloseTo(
      Math.sqrt(sun / jupiter),
      6,
    );
    expect(solarBodyFraction('sun', 'visual') / solarBodyFraction('earth', 'visual')).toBeCloseTo(
      Math.sqrt(sun / earth),
      6,
    );

    // Real mode: exact 1:1 radius ratios.
    expect(solarBodyFraction('jupiter', 'real') / solarBodyFraction('sun', 'real')).toBeCloseTo(
      jupiter / sun,
      10,
    );
    expect(solarBodyFraction('earth', 'real') / solarBodyFraction('sun', 'real')).toBeCloseTo(
      earth / sun,
      10,
    );
  });

  it('keeps real size ordering and the same relative scale in 2D and 3D', () => {
    const bySize = ['jupiter', 'saturn', 'uranus', 'neptune', 'earth', 'venus', 'mars', 'mercury', 'pluto'];
    for (const mode of ['visual', 'real'] as const) {
      for (let i = 1; i < bySize.length; i++) {
        expect(
          solarBodyFraction(bySize[i - 1], mode),
          `${mode}: ${bySize[i - 1]} should be larger than ${bySize[i]}`,
        ).toBeGreaterThan(solarBodyFraction(bySize[i], mode));
      }
      // 3D fits 0.044·fitRadius to the Sun; 2D fits 17px to the Sun.
      const ratio3d = solarBodyFraction('jupiter', mode) / solarBodyFraction('sun', mode);
      const ratio2d = solarBodyDiscPx('jupiter', mode) / solarBodyDiscPx('sun', mode);
      expect(ratio2d).toBeCloseTo(ratio3d, 10);
    }
  });

  it('lifts inner planets to a visible minimum at overview scale without breaking ordering', () => {
    const bySize = ['jupiter', 'saturn', 'uranus', 'neptune', 'earth', 'venus', 'mars', 'mercury', 'pluto'];
    const sunFraction = solarDisplayFraction('sun', 'visual');
    const sunPx = solarDisplayDiscPx('sun', 'visual');
    expect(solarDisplayFraction('earth', 'visual')).toBeGreaterThan(solarBodyFraction('earth', 'visual'));
    expect(solarDisplayDiscPx('earth', 'visual')).toBeGreaterThan(solarBodyDiscPx('earth', 'visual'));
    expect(solarDisplayDiscPx('earth', 'visual')).toBeGreaterThanOrEqual(3.2);
    for (let i = 1; i < bySize.length; i++) {
      expect(
        solarDisplayFraction(bySize[i - 1], 'visual'),
        `visual: ${bySize[i - 1]} should stay larger than ${bySize[i]}`,
      ).toBeGreaterThan(solarDisplayFraction(bySize[i], 'visual'));
      expect(
        solarDisplayDiscPx(bySize[i - 1], 'visual'),
        `2D visual: ${bySize[i - 1]} should stay larger than ${bySize[i]}`,
      ).toBeGreaterThan(solarDisplayDiscPx(bySize[i], 'visual'));
    }
    for (const id of bySize) {
      expect(solarDisplayFraction(id, 'visual')).toBeLessThan(sunFraction);
      expect(solarDisplayDiscPx(id, 'visual')).toBeLessThan(sunPx);
      // Real-size mode is untouched.
      expect(solarDisplayFraction(id, 'real')).toBeCloseTo(solarBodyFraction(id, 'real'), 12);
      expect(solarDisplayDiscPx(id, 'real')).toBeCloseTo(solarBodyDiscPx(id, 'real'), 12);
    }
    expect(solarDisplayFraction('sun', 'visual')).toBeCloseTo(solarBodyFraction('sun', 'visual'), 12);
  });

  it('keeps the Earth–Moon radius ratio at the real value in 2D and 3D', () => {
    const real = BODY_VISUALS.moon.radiusKm / BODY_VISUALS.earth.radiusKm;
    expect(earthMoonBodyFraction('earth')).toBeCloseTo(0.052, 10);
    expect(earthMoonBodyFraction('moon') / earthMoonBodyFraction('earth')).toBeCloseTo(real, 10);
    expect(earthMoonBodyDiscPx('earth')).toBeCloseTo(30, 10);
    expect(earthMoonBodyDiscPx('moon') / earthMoonBodyDiscPx('earth')).toBeCloseTo(real, 10);
  });

  it('keeps Saturn ring geometry outside the planet disc', () => {
    const ring = BODY_VISUALS.saturn.ring!;
    expect(ring.inner).toBeGreaterThan(1);
    expect(ring.outer).toBeGreaterThan(ring.inner);
  });

  it('maps missions to one of the four monochrome probe glyphs', () => {
    expect(probeGlyphKind({ id: 'curiosity', status: 'surface', category: 'mars' })).toBe('rover');
    expect(probeGlyphKind({ id: 'jwst', status: 'active', category: 'deep' })).toBe('observatory');
    expect(probeGlyphKind({ id: 'voyager-1', status: 'active', category: 'interstellar' })).toBe('flyby');
    expect(probeGlyphKind({ id: 'lro', status: 'active', category: 'moon' })).toBe('orbiter');
  });

  it('defines valid PBR and atmosphere profiles', () => {
    for (const [id, v] of Object.entries(BODY_VISUALS)) {
      if (v.relief !== undefined) {
        expect(v.relief, id).toBeGreaterThanOrEqual(0);
        expect(v.relief, id).toBeLessThanOrEqual(1.2);
      }
      if (v.roughness !== undefined) {
        expect(v.roughness, id).toBeGreaterThan(0);
        expect(v.roughness, id).toBeLessThanOrEqual(1);
      }
      if (v.atmosphere) {
        expect(v.atmosphere.color, id).toMatch(/^#[0-9a-f]{6}$/i);
        expect(v.atmosphere.warm, id).toMatch(/^#[0-9a-f]{6}$/i);
        expect(v.atmosphere.strength, id).toBeGreaterThan(0);
        expect(v.atmosphere.strength, id).toBeLessThanOrEqual(2);
        expect(v.atmosphere.scale, id).toBeGreaterThan(1);
        expect(v.atmosphere.scale, id).toBeLessThanOrEqual(1.2);
        expect(v.atmosphere.power, id).toBeGreaterThanOrEqual(1);
        expect(v.atmosphere.power, id).toBeLessThanOrEqual(6);
      }
    }
    expect(BODY_VISUALS.earth.atmosphere).toBeDefined();
    expect(BODY_VISUALS.sun.atmosphere).toBeUndefined();
    expect(BODY_VISUALS.moon.atmosphere).toBeUndefined();
  });
});
