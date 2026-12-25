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
});
