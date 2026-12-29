import { SATELLITE_BY_ID, type SatelliteDef } from './satellites';

/**
 * Deterministic, offline procedural albedo maps for moons without bundled
 * texture images (everything except the Moon). Shared by the 2D sprite baker
 * and the 3D sphere material so zoomed-in moons read as surfaces, not plastic.
 */
const cache = new Map<string, HTMLCanvasElement>();

function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function hash2(x: number, y: number, seed: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

/** Periodic value noise; x wraps across the seam, y is clamped at the poles. */
function valueNoise(x: number, y: number, fx: number, fy: number, seed: number): number {
  const gx = x * fx;
  const gy = y * fy;
  const x0 = Math.floor(gx);
  const y0 = Math.floor(gy);
  const tx = smooth(gx - x0);
  const ty = smooth(gy - y0);
  const xa = ((x0 % fx) + fx) % fx;
  const xb = (xa + 1) % fx;
  const ya = Math.max(0, Math.min(fy, y0));
  const yb = Math.max(0, Math.min(fy, y0 + 1));
  const a = hash2(xa, ya, seed);
  const b = hash2(xb, ya, seed);
  const c = hash2(xa, yb, seed);
  const d = hash2(xb, yb, seed);
  return a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty;
}

function fbm(x: number, y: number, seed: number): number {
  let sum = 0;
  let amp = 0.55;
  let norm = 0;
  for (let o = 0; o < 4; o++) {
    const f = 4 << o;
    sum += valueNoise(x, y, f, f >> 1 || 1, seed + o * 977) * amp;
    norm += amp;
    amp *= 0.5;
  }
  return sum / norm;
}

function parseHex(hex: string): [number, number, number] {
  const n = parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function draw(def: SatelliteDef): HTMLCanvasElement {
  const W = 512;
  const H = 256;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  const seed = hashString(def.id);
  const [r, g, b] = parseHex(def.color);
  const img = ctx.createImageData(W, H);
  const data = img.data;
  for (let y = 0; y < H; y++) {
    const v = y / (H - 1);
    const pole = 1 - 0.18 * Math.pow(Math.abs(v * 2 - 1), 2.6);
    for (let x = 0; x < W; x++) {
      const u = x / W;
      const n = fbm(u, v, seed);
      const fine = valueNoise(u, v, 64, 32, seed + 31);
      const shade = (0.66 + 0.58 * n + 0.1 * fine) * pole;
      const i = (y * W + x) * 4;
      data[i] = Math.max(0, Math.min(255, r * shade + 12 * (n - 0.5)));
      data[i + 1] = Math.max(0, Math.min(255, g * shade + 12 * (n - 0.5)));
      data[i + 2] = Math.max(0, Math.min(255, b * shade + 12 * (n - 0.5)));
      data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  // Craters and bright/dark splashes, deterministic per moon.
  const rng = mulberry32(seed ^ 0x9e3779b9);
  const craterCount = 34 + Math.floor(rng() * 26);
  for (let c = 0; c < craterCount; c++) {
    const cx = rng() * W;
    const cy = (0.08 + rng() * 0.84) * H;
    const rad = 2 + rng() * rng() * 16;
    const squash = 1 / Math.max(0.35, Math.sin((cy / H) * Math.PI));
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(squash, 1);
    const grad = ctx.createRadialGradient(0, 0, rad * 0.1, 0, 0, rad);
    const dark = rng() > 0.45;
    grad.addColorStop(0, dark ? 'rgba(0,0,0,0.22)' : 'rgba(255,255,255,0.2)');
    grad.addColorStop(0.7, dark ? 'rgba(0,0,0,0.12)' : 'rgba(255,255,255,0.08)');
    grad.addColorStop(0.82, 'rgba(255,255,255,0.16)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, rad, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  return canvas;
}

export function satelliteTextureCanvas(id: string): HTMLCanvasElement | null {
  const def = SATELLITE_BY_ID[id];
  if (!def) return null;
  let canvas = cache.get(id);
  if (!canvas) {
    canvas = draw(def);
    cache.set(id, canvas);
  }
  return canvas;
}
