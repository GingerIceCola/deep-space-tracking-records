import { describe, expect, it } from 'vitest';
import {
  CLOUD_ALPHA_GAIN,
  CLOUD_LUMA_FLOOR,
  ICE_ROUGHNESS,
  LAND_ROUGHNESS,
  OCEAN_ROUGHNESS,
  blurHeight,
  cloudAlphaRgba,
  lumaRoughnessRgba,
  normalRgbaFromHeight,
  normalRgbaFromLuma,
  oceanRoughnessRgba,
} from '../../src/lib/planetMaps';

function pixelAt(rgba: Uint8Array, w: number, x: number, y: number): [number, number, number, number] {
  const o = (y * w + x) * 4;
  return [rgba[o], rgba[o + 1], rgba[o + 2], rgba[o + 3]];
}

describe('planet detail map derivation', () => {
  it('keeps a flat height field neutral', () => {
    const w = 8;
    const h = 4;
    const luma = new Float32Array(w * h).fill(0.5);
    const rgba = normalRgbaFromLuma(luma, w, h, 1);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const [r, g, b, a] = pixelAt(rgba, w, x, y);
        expect(Math.abs(r - 128)).toBeLessThanOrEqual(1);
        expect(Math.abs(g - 128)).toBeLessThanOrEqual(1);
        expect(b).toBe(255);
        expect(a).toBe(255);
      }
    }
  });

  it('tilts normals toward a slope and fades the relief at the poles', () => {
    const w = 32;
    const h = 16;
    const luma = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) luma[y * w + x] = 1 - x * 0.02;
    }
    const rgba = normalRgbaFromLuma(luma, w, h, 1);
    const equator = pixelAt(rgba, w, 16, 8);
    const north = pixelAt(rgba, w, 16, 0);
    // Height decreases to the right, so the normal leans toward +U (red > 128).
    expect(equator[0]).toBeGreaterThan(138);
    expect(equator[1]).toBeGreaterThanOrEqual(127);
    expect(equator[1]).toBeLessThanOrEqual(129);
    // The blue channel stays near 255 but dips slightly on a sloped surface.
    expect(equator[2]).toBeGreaterThan(248);
    // The same slope contributes much less near the pole (equirect pinch).
    expect(north[0] - 128).toBeLessThan((equator[0] - 128) * 0.35);
  });

  it('wraps horizontally when blurring', () => {
    const w = 8;
    const h = 2;
    const src = new Float32Array(w * h);
    for (let x = 0; x < w; x++) src[x] = x === 0 ? 1 : 0;
    const out = blurHeight(src, w, h, 2, 1);
    // Energy from x=0 bleeds into both x=1 and the wrapped x=w-1.
    expect(out[1]).toBeGreaterThan(0);
    expect(out[w - 1]).toBeGreaterThan(0);
  });

  it('classifies ocean, land and ice into distinct roughness values', () => {
    const w = 24;
    const h = 4;
    const rgba = new Uint8ClampedArray(w * h * 4);
    const set = (x0: number, x1: number, rgb: [number, number, number]) => {
      for (let y = 0; y < h; y++) {
        for (let x = x0; x < x1; x++) {
          const o = (y * w + x) * 4;
          rgba[o] = rgb[0];
          rgba[o + 1] = rgb[1];
          rgba[o + 2] = rgb[2];
          rgba[o + 3] = 255;
        }
      }
    };
    set(0, 9, [18, 54, 128]); // ocean blue
    set(9, 16, [116, 98, 66]); // land
    set(16, 24, [238, 242, 248]); // ice
    const out = oceanRoughnessRgba(rgba, w, h);
    const ocean = pixelAt(out, w, 3, 1);
    const land = pixelAt(out, w, 12, 1);
    const ice = pixelAt(out, w, 21, 1);
    expect(ocean[1] / 255).toBeCloseTo(OCEAN_ROUGHNESS, 1);
    expect(land[1] / 255).toBeCloseTo(LAND_ROUGHNESS, 1);
    expect(ice[1] / 255).toBeCloseTo(ICE_ROUGHNESS, 1);
    expect(ocean[0]).toBe(ocean[1]);
    expect(ocean[2]).toBe(ocean[1]);
    expect(ocean[3]).toBe(255);
    expect(ocean[1]).toBeLessThan(land[1]);
    expect(ice[1]).toBeLessThan(land[1]);
    expect(ice[1]).toBeGreaterThan(ocean[1]);
  });

  it('turns a black-background cloud map into opaque white keyed by luminance', () => {
    const w = 4;
    const h = 1;
    const rgba = new Uint8ClampedArray(w * h * 4);
    const set = (x: number, v: number) => {
      const o = x * 4;
      rgba[o] = v;
      rgba[o + 1] = v;
      rgba[o + 2] = v;
      rgba[o + 3] = 255;
    };
    set(0, 0);
    set(1, 8);
    set(2, 128);
    set(3, 255);
    const out = cloudAlphaRgba(rgba, w, h);
    for (let x = 0; x < w; x++) {
      expect(pixelAt(out, w, x, 0).slice(0, 3)).toEqual([255, 255, 255]);
    }
    // Sky noise below the floor stays fully transparent (no dark veil).
    expect(out[3]).toBe(0);
    expect(out[4 + 3]).toBe(0);
    expect(out[8 + 3] / 255).toBeCloseTo(
      Math.min(1, (128 / 255 - CLOUD_LUMA_FLOOR) * CLOUD_ALPHA_GAIN),
      2,
    );
    expect(out[12 + 3]).toBe(255);
  });

  it('maps luminance to roughness between the dark and bright limits', () => {
    const luma = new Float32Array([0, 0.5, 1]);
    const out = lumaRoughnessRgba(luma, 3, 1, 0.95, 0.45);
    const v0 = pixelAt(out, 3, 0, 0);
    const v1 = pixelAt(out, 3, 1, 0);
    const v2 = pixelAt(out, 3, 2, 0);
    expect(v0[0]).toBe(v0[1]);
    expect(v0[1]).toBe(v0[2]);
    expect(v0[3]).toBe(255);
    expect(v0[0]).toBe(Math.round(0.95 * 255));
    expect(v1[0]).toBe(Math.round(0.7 * 255));
    expect(v2[0]).toBe(Math.round(0.45 * 255));
  });

  it('derives normals directly from a height field without extra smoothing', () => {
    const w = 8;
    const h = 4;
    const height = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) height[y * w + x] = x / (w - 1);
    }
    const raw = normalRgbaFromHeight(height, w, h, 1, false);
    const atEquator = pixelAt(raw, w, 4, 2);
    const atPole = pixelAt(raw, w, 4, 0);
    expect(atEquator[0]).not.toBe(128); // X slope encoded
    expect(atEquator[3]).toBe(255);
    // Pole rows fade horizontal gradients smoothly relative to the equator.
    expect(Math.abs(atPole[0] - 128)).toBeLessThan(Math.abs(atEquator[0] - 128));
  });
});
