import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BODIES } from '../../src/lib/bodies';
import { BODY_VISUALS } from '../../src/lib/bodyVisuals';
import { probeGlyphKind } from '../../src/lib/catalogMeta';

const publicDir = path.resolve(process.cwd(), 'public');

describe('body visual metadata', () => {
  it('covers every body in the catalog with valid visual parameters', () => {
    for (const body of BODIES) {
      const v = BODY_VISUALS[body.id];
      expect(v, `missing visuals for ${body.id}`).toBeDefined();
      expect(v.texture).toMatch(/^\/textures\//);
      expect(v.radiusKm).toBeGreaterThan(0);
      expect(v.vizRadius).toBeGreaterThan(0);
      expect(v.discPx).toBeGreaterThan(0);
      expect(Number.isFinite(v.obliquityDeg)).toBe(true);
      expect(Number.isFinite(v.rotationHours)).toBe(true);
      expect(v.rotationHours).not.toBe(0);
    }
  });

  it('ships every referenced texture locally', () => {
    for (const v of Object.values(BODY_VISUALS)) {
      const files = [v.texture, v.clouds, v.ring?.texture].filter((x): x is string => !!x);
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
