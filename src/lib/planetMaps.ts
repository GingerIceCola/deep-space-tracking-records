/**
 * Pure pixel helpers that derive subtle surface relief and an ocean roughness
 * mask from the bundled albedo maps. Keeping this DOM-free makes the maths
 * testable and lets the rendering layer own canvas reads / GPU uploads.
 */

export const OCEAN_ROUGHNESS = 0.48;
export const LAND_ROUGHNESS = 0.9;
export const ICE_ROUGHNESS = 0.58;

/** Cloud map keying: luminance below the floor is clear sky, above it clouds fade in. */
export const CLOUD_LUMA_FLOOR = 0.045;
export const CLOUD_ALPHA_GAIN = 1.45;

/** Separable box blur on a single-channel image. X wraps, Y clamps. */
export function blurHeight(
  src: Float32Array,
  w: number,
  h: number,
  passes = 2,
  radius = 1,
): Float32Array {
  const cur = new Float32Array(src);
  const tmp = new Float32Array(src.length);
  for (let p = 0; p < passes; p++) {
    // Horizontal pass (wrap seam).
    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = 0; x < w; x++) {
        let sum = 0;
        let n = 0;
        for (let k = -radius; k <= radius; k++) {
          const xx = (x + k + w) % w;
          sum += cur[row + xx];
          n++;
        }
        tmp[row + x] = sum / n;
      }
    }
    // Vertical pass (clamp poles).
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let sum = 0;
        let n = 0;
        for (let k = -radius; k <= radius; k++) {
          const yy = Math.max(0, Math.min(h - 1, y + k));
          sum += tmp[yy * w + x];
          n++;
        }
        cur[y * w + x] = sum / n;
      }
    }
  }
  return cur;
}

/** Luminance (0..1) from an RGBA buffer. */
export function luminanceFromRgba(rgba: Uint8ClampedArray | Uint8Array, w: number, h: number): Float32Array {
  const out = new Float32Array(w * h);
  for (let i = 0, p = 0; i < out.length; i++, p += 4) {
    out[i] = (rgba[p] * 0.299 + rgba[p + 1] * 0.587 + rgba[p + 2] * 0.114) / 255;
  }
  return out;
}

/**
 * Tangent-space normal map (RGBA, OpenGL +Y) from a luminance height field.
 * Gradients fade toward the poles where equirectangular pixels converge.
 */
export function normalRgbaFromLuma(
  luma: Float32Array,
  w: number,
  h: number,
  strength: number,
): Uint8Array {
  return normalRgbaFromHeight(blurHeight(luma, w, h, 2, 1), w, h, strength);
}

/**
 * Tangent-space normal map from a height field (already-smoothed unless
 * `smooth` is passed). Shared by albedo-derived planet relief and the
 * procedural moon height maps.
 */
export function normalRgbaFromHeight(
  rawHeight: Float32Array,
  w: number,
  h: number,
  strength: number,
  smooth = false,
): Uint8Array {
  const height = smooth ? blurHeight(rawHeight, w, h, 2, 1) : rawHeight;
  const out = new Uint8Array(w * h * 4);
  const k = strength * 6;
  for (let y = 0; y < h; y++) {
    const yu = Math.max(0, y - 1);
    const yd = Math.min(h - 1, y + 1);
    // sin(latitude) — zero at both poles, one at the equator.
    const lat = Math.sin(((y + 0.5) / h) * Math.PI);
    for (let x = 0; x < w; x++) {
      const xl = (x - 1 + w) % w;
      const xr = (x + 1) % w;
      const hL = height[y * w + xl];
      const hR = height[y * w + xr];
      const hU = height[yu * w + x];
      const hD = height[yd * w + x];
      // Tangent-space +X = +U, +Y = +V (north is up in the source image).
      let nx = (hL - hR) * k * lat;
      let ny = (hD - hU) * k * lat;
      let nz = 1;
      const inv = 1 / Math.hypot(nx, ny, nz);
      nx *= inv;
      ny *= inv;
      nz *= inv;
      const o = (y * w + x) * 4;
      out[o] = Math.round((nx * 0.5 + 0.5) * 255);
      out[o + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      out[o + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      out[o + 3] = 255;
    }
  }
  return out;
}

/**
 * Roughness map for Earth: smooth oceans, matte land, slightly glossy ice.
 * Written to all RGB channels so the same buffer works as a standard
 * green-channel roughness map.
 */
export function oceanRoughnessRgba(
  rgba: Uint8ClampedArray | Uint8Array,
  w: number,
  h: number,
  oceanRoughness = OCEAN_ROUGHNESS,
  landRoughness = LAND_ROUGHNESS,
  iceRoughness = ICE_ROUGHNESS,
): Uint8Array {
  const mask = new Float32Array(w * h);
  for (let i = 0, p = 0; i < mask.length; i++, p += 4) {
    const r = rgba[p] / 255;
    const g = rgba[p + 1] / 255;
    const b = rgba[p + 2] / 255;
    const lum = r * 0.299 + g * 0.587 + b * 0.114;
    const dominance = b - Math.max(r, g);
    mask[i] = dominance > 0.06 && lum < 0.72 ? 1 : 0;
  }
  // Soften coastlines so the roughness transition isn't pixel-hard.
  const soft = blurHeight(mask, w, h, 2, 1);
  const out = new Uint8Array(w * h * 4);
  for (let i = 0, p = 0; i < soft.length; i++, p += 4) {
    const src = i * 4;
    const r = rgba[src] / 255;
    const g = rgba[src + 1] / 255;
    const b = rgba[src + 2] / 255;
    const lum = r * 0.299 + g * 0.587 + b * 0.114;
    const isOcean = Math.max(0, Math.min(1, soft[i]));
    const base = lum > 0.74 && isOcean < 0.5 ? iceRoughness : landRoughness;
    const rough = base + (oceanRoughness - base) * isOcean;
    const v = Math.round(rough * 255);
    out[p] = v;
    out[p + 1] = v;
    out[p + 2] = v;
    out[p + 3] = 255;
  }
  return out;
}

/**
 * Roughness map derived from luminance for airless/icy bodies: darker albedo
 * reads as rougher regolith, brighter ice/frost as smoother. Written to all RGB
 * channels so it works as a standard green-channel roughness map.
 */
export function lumaRoughnessRgba(
  luma: Float32Array,
  w: number,
  h: number,
  darkRoughness: number,
  brightRoughness: number,
): Uint8Array {
  const out = new Uint8Array(w * h * 4);
  for (let i = 0, p = 0; i < luma.length; i++, p += 4) {
    const t = Math.min(1, Math.max(0, luma[i]));
    const rough = darkRoughness + (brightRoughness - darkRoughness) * t;
    const v = Math.round(rough * 255);
    out[p] = v;
    out[p + 1] = v;
    out[p + 2] = v;
    out[p + 3] = 255;
  }
  return out;
}

/**
 * Cloud layer map: the bundled cloud JPG stores clouds as brightness on a
 * black background (with haze and sky noise). Passing it straight to a
 * transparent material turns those dark pixels into a grey veil over the
 * albedo. Rebuild it as opaque white with a luminance-keyed alpha instead.
 */
export function cloudAlphaRgba(
  rgba: Uint8ClampedArray | Uint8Array,
  w: number,
  h: number,
  floor = CLOUD_LUMA_FLOOR,
  gain = CLOUD_ALPHA_GAIN,
): Uint8Array {
  const out = new Uint8Array(w * h * 4);
  for (let i = 0, p = 0; i < w * h; i++, p += 4) {
    const lum = (rgba[p] * 0.3 + rgba[p + 1] * 0.59 + rgba[p + 2] * 0.11) / 255;
    const a = Math.min(1, Math.max(0, (lum - floor) * gain));
    out[p] = 255;
    out[p + 1] = 255;
    out[p + 2] = 255;
    out[p + 3] = Math.round(a * 255);
  }
  return out;
}
