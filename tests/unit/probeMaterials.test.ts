import { describe, expect, it } from 'vitest';
import { probeMaterialOverride } from '../../src/lib/probeMaterials';

describe('probe material overrides', () => {
  it('matches material names case-insensitively and trims whitespace', () => {
    const a = probeMaterialOverride('jwst', 'JWST-Gold-Nofoil-SM');
    const b = probeMaterialOverride('jwst', ' jwst-gold-nofoil-sm ');
    expect(a).toBeDefined();
    expect(a).toEqual(b);
    expect(a!.metalness).toBeGreaterThanOrEqual(0.9);
    expect(a!.roughness).toBeLessThanOrEqual(0.25);
  });

  it('leaves unknown models and materials untouched', () => {
    expect(probeMaterialOverride('voyager', 'tex_01')).toBeUndefined();
    expect(probeMaterialOverride('jwst', 'not-a-real-material')).toBeUndefined();
  });

  it('gives JWST foil layers a reflective env intensity', () => {
    const foil = probeMaterialOverride('jwst', 'JWST-FoilLayer1');
    expect(foil?.envMapIntensity).toBeGreaterThan(1);
    expect(foil?.roughness).toBeLessThan(0.4);
  });
});
