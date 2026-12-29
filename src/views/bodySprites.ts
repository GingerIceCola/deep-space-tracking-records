import { BODY_VISUALS, type BodyVisual } from '../lib/bodyVisuals';
import { CLOUD_ALPHA_GAIN, CLOUD_LUMA_FLOOR } from '../lib/planetMaps';
import { satelliteTextureCanvas } from '../lib/satelliteTextures';
import { loadImage, textureVariant } from '../lib/textures';

const SIZE = 384;
const RADIUS = 165;
const CENTER = SIZE / 2;

function parseHex(hex: string): [number, number, number] {
  const n = parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

interface TexData {
  data: Uint8ClampedArray;
  w: number;
  h: number;
}

function textureData(img: HTMLImageElement, targetW = 512): TexData {
  const h = Math.max(1, Math.round((img.height / img.width) * targetW));
  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('2d context unavailable');
  ctx.drawImage(img, 0, 0, targetW, h);
  return { data: ctx.getImageData(0, 0, targetW, h).data, w: targetW, h };
}

function textureDataFromCanvas(img: HTMLCanvasElement, targetW = 512): TexData {
  const h = Math.max(1, Math.round((img.height / img.width) * targetW));
  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('2d context unavailable');
  ctx.drawImage(img, 0, 0, targetW, h);
  return { data: ctx.getImageData(0, 0, targetW, h).data, w: targetW, h };
}

function sample(tex: TexData, u: number, v: number, out: [number, number, number]): void {
  const uu = ((u % 1) + 1) % 1;
  const vv = Math.min(1, Math.max(0, v));
  const fx = uu * (tex.w - 1);
  const fy = vv * (tex.h - 1);
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const x1 = Math.min(tex.w - 1, x0 + 1);
  const y1 = Math.min(tex.h - 1, y0 + 1);
  const tx = fx - x0;
  const ty = fy - y0;
  const i00 = (y0 * tex.w + x0) * 4;
  const i10 = (y0 * tex.w + x1) * 4;
  const i01 = (y1 * tex.w + x0) * 4;
  const i11 = (y1 * tex.w + x1) * 4;
  const d = tex.data;
  for (let k = 0; k < 3; k++) {
    const a = d[i00 + k] + (d[i10 + k] - d[i00 + k]) * tx;
    const b = d[i01 + k] + (d[i11 + k] - d[i01 + k]) * tx;
    out[k] = a + (b - a) * ty;
  }
}

/**
 * Orthographic sphere projection of an equirectangular map. Lighting is not
 * baked here: the 2D view overlays a sun-facing terminator at draw time so
 * surface features stay upright while the lit side follows the Sun.
 */
function bakeAlbedo(visual: BodyVisual, tex: TexData, cloudTex: TexData | null): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  const out = ctx.createImageData(SIZE, SIZE);
  const px = out.data;
  const lonOffset = (visual.lonOffsetDeg * Math.PI) / 180;
  const rgb: [number, number, number] = [0, 0, 0];
  const cld: [number, number, number] = [0, 0, 0];
  const isSun = visual.id === 'sun';
  const isEarth = visual.id === 'earth';

  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const nx = (x + 0.5 - CENTER) / RADIUS;
      const nyUp = -(y + 0.5 - CENTER) / RADIUS;
      const r2 = nx * nx + nyUp * nyUp;
      if (r2 > 1.008) continue;
      const dist = Math.sqrt(r2);
      const edge = Math.min(1, Math.max(0, (RADIUS + 0.6 - dist * RADIUS) / 1.2));
      const rr = Math.min(1, r2);
      const nz = Math.sqrt(Math.max(0, 1 - rr));

      // Sphere side-on: latitude runs top-to-bottom, longitude wraps around.
      const lat = Math.asin(Math.max(-1, Math.min(1, nyUp)));
      const lon = Math.atan2(nx, nz) + lonOffset;
      const u = lon / (Math.PI * 2) + 0.5;
      const v = 0.5 - lat / Math.PI;
      sample(tex, u, v, rgb);

      let r = rgb[0];
      let g = rgb[1];
      let b = rgb[2];

      if (isSun) {
        r = Math.min(255, r * 1.22 + 12);
        g = Math.min(255, g * 1.14 + 8);
        b = Math.min(255, b * 0.98 + 4);
      } else {
        // Gentle limb darkening keeps the disc from looking like a flat sticker.
        const limb = 0.78 + 0.22 * Math.pow(nz, 0.55);
        r *= limb;
        g *= limb;
        b *= limb;

        if (cloudTex) {
          sample(cloudTex, u, v, cld);
          const lum = (cld[0] * 0.3 + cld[1] * 0.59 + cld[2] * 0.11) / 255;
          const a =
            Math.min(0.92, Math.max(0, (lum - CLOUD_LUMA_FLOOR) * CLOUD_ALPHA_GAIN)) *
            (0.55 + 0.45 * nz);
          r = r * (1 - a) + 236 * a;
          g = g * (1 - a) + 239 * a;
          b = b * (1 - a) + 242 * a;
        }

        const atmo = visual.atmosphere;
        if (atmo) {
          const [ar, ag, ab] = parseHex(atmo.color);
          const rim = Math.pow(Math.max(0, 1 - nz), Math.max(1.8, atmo.power * 0.62));
          const a = Math.min(0.58, rim * (0.32 + 0.5 * atmo.strength));
          r = r * (1 - a) + ar * a;
          g = g * (1 - a) + ag * a;
          b = b * (1 - a) + ab * a;
        }
      }

      const o = (y * SIZE + x) * 4;
      px[o] = Math.min(255, r);
      px[o + 1] = Math.min(255, g);
      px[o + 2] = Math.min(255, b);
      px[o + 3] = 255 * edge;
      if (isSun) px[o + 3] = 255 * edge;
    }
  }
  ctx.putImageData(out, 0, 0);
  return canvas;
}

const albedoCache = new Map<string, HTMLCanvasElement>();
const albedoPending = new Map<string, Promise<HTMLCanvasElement | null>>();

function spriteKey(id: string, compact: boolean, procedural: boolean): string {
  return `${id}:${compact ? '1k' : '2k'}:${procedural ? 'proc' : 'src'}`;
}

export function getCachedBodySprite(
  id: string,
  compact = false,
  procedural = false,
): HTMLCanvasElement | null {
  return albedoCache.get(spriteKey(id, compact, procedural)) ?? null;
}

/**
 * Bakes (once) an upright albedo sphere sprite for a body. `procedural` forces
 * the offline procedural canvas (used for moons in the 2D overview so they do
 * not pull bundled 2k maps before the user opens their system view).
 */
export function ensureBodySprite(
  id: string,
  compact = false,
  procedural = false,
): Promise<HTMLCanvasElement | null> {
  const key = spriteKey(id, compact, procedural);
  const cached = albedoCache.get(key);
  if (cached) return Promise.resolve(cached);
  const inFlight = albedoPending.get(key);
  if (inFlight) return inFlight;
  const visual = BODY_VISUALS[id];
  if (!visual) return Promise.resolve(null);
  const p = (async () => {
    try {
      if (procedural || !visual.texture) {
        const generated = satelliteTextureCanvas(id);
        if (!generated) return null;
        const sprite = bakeAlbedo(visual, textureDataFromCanvas(generated), null);
        albedoCache.set(key, sprite);
        return sprite;
      }
      const img = await loadImage(textureVariant(visual.texture, compact));
      const cloudImg = visual.clouds
        ? await loadImage(textureVariant(visual.clouds, compact)).catch(() => null)
        : null;
      const sprite = bakeAlbedo(visual, textureData(img), cloudImg ? textureData(cloudImg) : null);
      albedoCache.set(key, sprite);
      return sprite;
    } catch {
      return null;
    } finally {
      albedoPending.delete(key);
    }
  })();
  albedoPending.set(key, p);
  return p;
}

// ---------------------------------------------------------------------------
// Saturn ring: split into back/front halves so the sphere can sit between them.
// ---------------------------------------------------------------------------

export interface RingSprites {
  back: HTMLCanvasElement;
  front: HTMLCanvasElement;
  /** radius of the ring sprite's scale reference (planet radius = 1) */
  unitRadius: number;
}

const ringCache = new Map<string, RingSprites>();
const ringPending = new Map<string, Promise<RingSprites | null>>();

function bakeRing(img: HTMLImageElement, visual: BodyVisual): RingSprites {
  const ring = visual.ring!;
  const S = 256;
  const c = S / 2;
  const unit = 50;
  const flatten = 0.34;
  const tex = textureData(img, 512);
  const rgb: [number, number, number] = [0, 0, 0];
  const make = () => {
    const cv = document.createElement('canvas');
    cv.width = S;
    cv.height = S;
    return cv;
  };
  const back = make();
  const front = make();
  const bctx = back.getContext('2d');
  const fctx = front.getContext('2d');
  if (!bctx || !fctx) return { back, front, unitRadius: unit };
  const bImg = bctx.createImageData(S, S);
  const fImg = fctx.createImageData(S, S);

  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const dx = x + 0.5 - c;
      const dy = (y + 0.5 - c) / flatten;
      const rr = Math.hypot(dx, dy) / unit;
      if (rr < ring.inner || rr > ring.outer) continue;
      const t = (rr - ring.inner) / (ring.outer - ring.inner);
      // The strip is 1-D radially; sample its middle band.
      sample(tex, t, 0.5, rgb);
      const a = Math.max(0, Math.min(1, (rgb[0] + rgb[1] + rgb[2]) / 3 / 255));
      // The source strip carries its opacity in the alpha channel; re-read it directly.
      const n = tex.w;
      const idx = (Math.floor(tex.h * 0.5) * n + Math.min(n - 1, Math.floor(t * (n - 1)))) * 4;
      const alpha = (tex.data[idx + 3] / 255) * ring.opacity * (0.82 + 0.18 * a);
      if (alpha <= 0.015) continue;
      // Warm the dark strip up slightly for the ink canvas.
      const cr = Math.min(255, rgb[0] * 0.55 + 172 * 0.45);
      const cg = Math.min(255, rgb[1] * 0.55 + 160 * 0.45);
      const cb = Math.min(255, rgb[2] * 0.55 + 138 * 0.45);
      const target = y < c ? bImg : fImg;
      const o = (y * S + x) * 4;
      target.data[o] = cr;
      target.data[o + 1] = cg;
      target.data[o + 2] = cb;
      target.data[o + 3] = 255 * alpha;
    }
  }
  bctx.putImageData(bImg, 0, 0);
  fctx.putImageData(fImg, 0, 0);
  return { back, front, unitRadius: unit };
}

export function getCachedRingSprites(compact = false): RingSprites | null {
  return ringCache.get(compact ? '1k' : '2k') ?? null;
}

export function ensureRingSprites(compact = false): Promise<RingSprites | null> {
  const key = compact ? '1k' : '2k';
  const cached = ringCache.get(key);
  if (cached) return Promise.resolve(cached);
  const inFlight = ringPending.get(key);
  if (inFlight) return inFlight;
  const visual = BODY_VISUALS.saturn;
  const pending = (async () => {
    try {
      const img = await loadImage(textureVariant(visual.ring!.texture, compact));
      const sprites = bakeRing(img, visual);
      ringCache.set(key, sprites);
      return sprites;
    } catch {
      return null;
    } finally {
      ringPending.delete(key);
    }
  })();
  ringPending.set(key, pending);
  return pending;
}

export const SPRITE_METRICS = { SIZE, RADIUS };
