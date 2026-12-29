/**
 * Deterministic, offline procedural surfaces for natural satellites.
 *
 * Everything except the Moon ships without a bundled photographic map (and even
 * mapped moons keep a recipe as fallback), so a single generic noise+craters
 * generator made Io, Europa, Titan and Triton look alike. This module gives
 * each moon a geologically appropriate recipe — sulfur volcanism, ice lineae,
 * grooved terrain, orange haze, tiger stripes, two-tone hemispheres, cantaloupe
 * terrain — sampled with 3D value noise on the sphere (no seam / pole pinch) and
 * emits albedo plus height-derived normal and roughness maps.
 *
 * All functions that need a DOM canvas are called lazily from the renderer;
 * the recipe table and spec lookup stay pure for unit tests.
 */
import { BODY_VISUALS, type MoonRecipe } from './bodyVisuals';
import { normalRgbaFromHeight } from './planetMaps';
import { SATELLITE_BY_ID } from './satellites';

export interface MoonSurfaceSpec {
  kind: MoonRecipe;
  /** palette (hex) */
  base: string;
  light: string;
  dark: string;
  accent: string;
  accent2?: string;
  /** base roughness 0..1 */
  rough: number;
  /** number of impact craters (0 for volcanic / haze / young ice) */
  craters: number;
  /** bright rayed crater systems */
  rays?: number;
  /** normal-map strength */
  relief: number;
  /** Phobos-like linear grooves */
  grooves?: boolean;
  /** mirrored dark terrain bands (Ganymede) */
  bands?: boolean;
  /** south-pole tiger stripes (Enceladus) */
  stripes?: boolean;
  /** giant Herschel-style crater (Mimas) */
  bigCrater?: boolean;
  /** dark leading / bright trailing hemisphere (Iapetus) */
  darkSide?: boolean;
  /** cellular dimples + south polar cap (Triton) */
  dimples?: boolean;
  /** coronae / chevron provinces (Miranda) */
  coronae?: boolean;
  /** lunar maria (Moon fallback) */
  maria?: boolean;
}

export const MOON_SURFACES: Record<string, MoonSurfaceSpec> = {
  moon: { kind: 'lunar', base: '#9a9893', light: '#c4c2bb', dark: '#5c5b58', accent: '#7b7a76', rough: 0.97, craters: 90, rays: 2, relief: 1.0, maria: true },
  phobos: { kind: 'dark-irregular', base: '#5f584f', light: '#7d7467', dark: '#3c3833', accent: '#4d4740', rough: 0.97, craters: 55, relief: 0.8, grooves: true },
  deimos: { kind: 'dark-irregular', base: '#6d6459', light: '#8b8072', dark: '#4a443d', accent: '#5a534b', rough: 0.96, craters: 40, relief: 0.72 },
  io: { kind: 'volcanic', base: '#d6b55a', light: '#f2df9c', dark: '#8c6a3a', accent: '#c96a35', accent2: '#9e3b28', rough: 0.9, craters: 0, relief: 0.45 },
  europa: { kind: 'ice-cracked', base: '#d9d4c8', light: '#f1ede3', dark: '#a39b8c', accent: '#8a5b3d', rough: 0.4, craters: 3, relief: 0.35 },
  ganymede: { kind: 'grooved', base: '#8d867c', light: '#c0b9aa', dark: '#57514b', accent: '#a79f91', rough: 0.85, craters: 35, rays: 2, relief: 0.7, bands: true },
  callisto: { kind: 'cratered-dark', base: '#6b645c', light: '#a0978a', dark: '#443f38', accent: '#b9b1a2', rough: 0.93, craters: 110, rays: 3, relief: 0.8 },
  mimas: { kind: 'icy-mimas', base: '#c9ccca', light: '#e8ebea', dark: '#959a9a', accent: '#b1b7b7', rough: 0.8, craters: 28, rays: 2, relief: 0.85, bigCrater: true },
  enceladus: { kind: 'icy-rays', base: '#e9f0f2', light: '#ffffff', dark: '#b8c7cb', accent: '#cfe0e4', accent2: '#4f7fa0', rough: 0.38, craters: 6, rays: 1, relief: 0.5, stripes: true },
  tethys: { kind: 'icy-cratered', base: '#d6d9d8', light: '#f3f5f4', dark: '#a9adad', accent: '#c3c7c7', rough: 0.78, craters: 45, rays: 1, relief: 0.75 },
  dione: { kind: 'icy-wispy', base: '#c3c7c5', light: '#e8ebe9', dark: '#999e9d', accent: '#e2e7e5', rough: 0.8, craters: 35, rays: 1, relief: 0.55 },
  rhea: { kind: 'icy-cratered', base: '#b9bdbb', light: '#dde0de', dark: '#8e9392', accent: '#a9aeac', rough: 0.85, craters: 55, relief: 0.7 },
  titan: { kind: 'haze', base: '#d79b4d', light: '#eebc70', dark: '#a56d2d', accent: '#c88a3e', rough: 0.92, craters: 0, relief: 0, bands: true },
  iapetus: { kind: 'two-tone', base: '#bbb6a9', light: '#dcd8cc', dark: '#3a342e', accent: '#8a8377', rough: 0.9, craters: 45, relief: 0.7, darkSide: true },
  miranda: { kind: 'tectonic', base: '#9b9d9e', light: '#c8cacb', dark: '#64686a', accent: '#86898a', rough: 0.88, craters: 30, relief: 0.75, coronae: true },
  ariel: { kind: 'icy-rays', base: '#bfc4c5', light: '#e9eded', dark: '#8e9496', accent: '#d4d9da', rough: 0.7, craters: 25, rays: 3, relief: 0.6 },
  umbriel: { kind: 'dark', base: '#666868', light: '#888b8c', dark: '#494b4c', accent: '#9ba1a1', rough: 0.9, craters: 45, relief: 0.6 },
  titania: { kind: 'icy-mottled', base: '#a09d98', light: '#c9c6c0', dark: '#74716c', accent: '#b2afaa', rough: 0.87, craters: 40, rays: 1, relief: 0.7 },
  oberon: { kind: 'mottled', base: '#8a8680', light: '#b1ada6', dark: '#615d58', accent: '#9a958e', rough: 0.9, craters: 50, relief: 0.7 },
  triton: { kind: 'cantaloupe', base: '#c9bdb7', light: '#e6d6d0', dark: '#8f929a', accent: '#ddb8b8', rough: 0.65, craters: 5, relief: 0.55, dimples: true },
  proteus: { kind: 'dark-irregular', base: '#6f6c67', light: '#908d86', dark: '#4b4945', accent: '#5d5a55', rough: 0.95, craters: 50, relief: 0.62 },
};

export function moonSurfaceFor(id: string): MoonSurfaceSpec | null {
  const direct = MOON_SURFACES[id];
  if (direct) return direct;
  const visual = BODY_VISUALS[id];
  if (!visual?.recipe) return null;
  return {
    kind: visual.recipe,
    base: visual.fallback,
    light: visual.fallback,
    dark: visual.fallback,
    accent: visual.fallback,
    rough: visual.roughness ?? 0.92,
    craters: 20,
    relief: visual.relief ?? 0.5,
  };
}

// ---------------------------------------------------------------------------
// Deterministic 3D value noise
// ---------------------------------------------------------------------------

function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function hash3(ix: number, iy: number, iz: number, seed: number): number {
  let h =
    Math.imul(ix, 374761393) ^
    Math.imul(iy, 668265263) ^
    Math.imul(iz, 1274126177) ^
    Math.imul(seed, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

function valueNoise3(x: number, y: number, z: number, seed: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const z0 = Math.floor(z);
  const tx = smooth(x - x0);
  const ty = smooth(y - y0);
  const tz = smooth(z - z0);
  const c000 = hash3(x0, y0, z0, seed);
  const c100 = hash3(x0 + 1, y0, z0, seed);
  const c010 = hash3(x0, y0 + 1, z0, seed);
  const c110 = hash3(x0 + 1, y0 + 1, z0, seed);
  const c001 = hash3(x0, y0, z0 + 1, seed);
  const c101 = hash3(x0 + 1, y0, z0 + 1, seed);
  const c011 = hash3(x0, y0 + 1, z0 + 1, seed);
  const c111 = hash3(x0 + 1, y0 + 1, z0 + 1, seed);
  const x00 = c000 + (c100 - c000) * tx;
  const x10 = c010 + (c110 - c010) * tx;
  const x01 = c001 + (c101 - c001) * tx;
  const x11 = c011 + (c111 - c011) * tx;
  const y0v = x00 + (x10 - x00) * ty;
  const y1v = x01 + (x11 - x01) * ty;
  return y0v + (y1v - y0v) * tz;
}

/** 3D fractal Brownian motion in [0,1]. */
function fbm3(x: number, y: number, z: number, seed: number, octaves = 3, freq = 2): number {
  let sum = 0;
  let amp = 0.55;
  let norm = 0;
  let f = freq;
  for (let o = 0; o < octaves; o++) {
    sum += valueNoise3(x * f, y * f, z * f, seed + o * 977) * amp;
    norm += amp;
    amp *= 0.5;
    f *= 2.03;
  }
  return sum / norm;
}

/** Ridged 3D noise in [0,1]: sharp crests are useful for cracks and dimples. */
function ridged3(x: number, y: number, z: number, seed: number, octaves = 3, freq = 2): number {
  let sum = 0;
  let amp = 0.55;
  let norm = 0;
  let f = freq;
  for (let o = 0; o < octaves; o++) {
    const n = valueNoise3(x * f, y * f, z * f, seed + o * 613);
    const r = 1 - Math.abs(2 * n - 1);
    sum += r * r * amp;
    norm += amp;
    amp *= 0.5;
    f *= 2.07;
  }
  return sum / norm;
}

function parseHex(hex: string): [number, number, number] {
  const n = parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function mix(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

function smoothstep(a: number, b: number, x: number): number {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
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

// ---------------------------------------------------------------------------
// Surface builder
// ---------------------------------------------------------------------------

interface Buffers {
  albedo: Uint8ClampedArray;
  height: Float32Array;
  rough: Float32Array;
  w: number;
  h: number;
}

type Rgb = [number, number, number];

class SurfaceBuilder {
  readonly w: number;
  readonly h: number;
  readonly spec: MoonSurfaceSpec;
  readonly seed: number;
  readonly albedo: Uint8ClampedArray;
  readonly height: Float32Array;
  readonly rough: Float32Array;
  readonly base: Rgb;
  readonly light: Rgb;
  readonly dark: Rgb;
  readonly accent: Rgb;
  readonly accent2: Rgb;
  readonly cosLat: Float32Array;
  readonly sinLat: Float32Array;
  readonly cosLon: Float32Array;
  readonly sinLon: Float32Array;
  readonly rng: () => number;

  constructor(id: string, spec: MoonSurfaceSpec, w: number) {
    this.w = w;
    this.h = w / 2;
    this.spec = spec;
    this.seed = hashString(id);
    this.rng = mulberry32(this.seed ^ 0x9e3779b9);
    const n = w * this.h;
    this.albedo = new Uint8ClampedArray(n * 4);
    this.height = new Float32Array(n);
    this.rough = new Float32Array(n);
    this.base = parseHex(spec.base);
    this.light = parseHex(spec.light);
    this.dark = parseHex(spec.dark);
    this.accent = parseHex(spec.accent);
    this.accent2 = parseHex(spec.accent2 ?? spec.accent);
    this.cosLat = new Float32Array(this.h);
    this.sinLat = new Float32Array(this.h);
    this.cosLon = new Float32Array(w);
    this.sinLon = new Float32Array(w);
    for (let y = 0; y < this.h; y++) {
      const lat = Math.PI / 2 - ((y + 0.5) / this.h) * Math.PI;
      this.cosLat[y] = Math.cos(lat);
      this.sinLat[y] = Math.sin(lat);
    }
    for (let x = 0; x < w; x++) {
      const lon = ((x + 0.5) / w - 0.5) * Math.PI * 2;
      this.cosLon[x] = Math.cos(lon);
      this.sinLon[x] = Math.sin(lon);
    }
  }

  /** Fills the base albedo/height/roughness map according to the surface kind. */
  paintBase(): void {
    const { w, h, spec, seed, albedo, height, rough } = this;
    const kind = spec.kind;
    for (let y = 0; y < h; y++) {
      const yl = this.sinLat[y];
      const cl = this.cosLat[y];
      for (let x = 0; x < w; x++) {
        const px = cl * this.cosLon[x];
        const py = yl;
        const pz = cl * this.sinLon[x];
        let r: number;
        let g: number;
        let b: number;
        let hgt = 0;
        let rgh = spec.rough;

        switch (kind) {
          case 'volcanic': {
            // Sulfur plains: yellow/cream flows with orange-red patches.
            const n = fbm3(px, py, pz, seed, 3, 2.3);
            const w2 = fbm3(px * 1.9 + 3.1, py * 1.9, pz * 1.9 - 2.2, seed + 17, 3, 2.0);
            const t = clamp01((n * 0.72 + w2 * 0.4 - 0.25) * 1.7);
            let col: Rgb;
            if (t < 0.45) col = [mix(this.dark[0], this.base[0], t / 0.45), mix(this.dark[1], this.base[1], t / 0.45), mix(this.dark[2], this.base[2], t / 0.45)];
            else col = [mix(this.base[0], this.light[0], (t - 0.45) / 0.55), mix(this.base[1], this.light[1], (t - 0.45) / 0.55), mix(this.base[2], this.light[2], (t - 0.45) / 0.55)];
            const red = smoothstep(0.58, 0.78, fbm3(px * 2.6 - 4, py * 2.6, pz * 2.6 + 1, seed + 31, 2, 2.1));
            col = [mix(col[0], this.accent[0], red * 0.65), mix(col[1], this.accent[1], red * 0.65), mix(col[2], this.accent[2], red * 0.65)];
            r = col[0];
            g = col[1];
            b = col[2];
            hgt = n * 0.18;
            rgh = spec.rough + (0.5 - n) * 0.08;
            break;
          }
          case 'ice-cracked': {
            // Europa: pale ice cut by a web of rust-brown lineae.
            const n = fbm3(px, py, pz, seed, 3, 1.8);
            const base = [mix(this.dark[0], this.base[0], 0.35 + n * 0.55), mix(this.dark[1], this.base[1], 0.35 + n * 0.55), mix(this.dark[2], this.base[2], 0.35 + n * 0.55)];
            const c1 = ridged3(px * 1.15, py * 1.15, pz * 2.7, seed + 11, 3, 2.4);
            const c2 = ridged3(px * 2.3 + py * 0.8, py * 3.1 - pz * 1.4, pz * 1.2, seed + 47, 3, 2.0);
            const crack = Math.max(smoothstep(0.62, 0.82, c1), smoothstep(0.6, 0.8, c2));
            const fine = smoothstep(0.72, 0.9, ridged3(px, py, pz, seed + 71, 2, 5.5));
            const line = Math.max(crack * 0.85, fine * 0.45);
            const pale = [mix(base[0], this.light[0], 0.35), mix(base[1], this.light[1], 0.35), mix(base[2], this.light[2], 0.35)];
            r = mix(pale[0], this.accent[0], line * 0.72);
            g = mix(pale[1], this.accent[1], line * 0.72);
            b = mix(pale[2], this.accent[2], line * 0.72);
            hgt = n * 0.12 + crack * 0.4;
            rgh = mix(spec.rough, 0.72, crack * 0.8);
            break;
          }
          case 'grooved': {
            // Ganymede: dark ancient crust + bright grooved bands.
            const n = fbm3(px, py, pz, seed, 3, 2.1);
            const bright = smoothstep(0.4, 0.66, n * 0.7 + fbm3(px * 3.1, py * 3.1, pz * 3.1, seed + 3, 2, 2.4) * 0.35);
            const stripeCoord = px * 2.1 + py * 0.7 + pz * 1.9;
            const grooves = 0.5 + 0.5 * Math.sin(stripeCoord * 26 + n * 9);
            const grooveT = bright * grooves * 0.55;
            const darkCol = [mix(this.dark[0], this.base[0], n * 0.55), mix(this.dark[1], this.base[1], n * 0.55), mix(this.dark[2], this.base[2], n * 0.55)];
            const li = [mix(darkCol[0], this.light[0], bright * 0.78 + grooveT * 0.2), mix(darkCol[1], this.light[1], bright * 0.78 + grooveT * 0.2), mix(darkCol[2], this.light[2], bright * 0.78 + grooveT * 0.2)];
            r = li[0];
            g = li[1];
            b = li[2];
            hgt = n * 0.25 + bright * 0.22 + grooveT * 0.28;
            rgh = spec.rough - bright * 0.14 + grooveT * 0.08;
            break;
          }
          case 'haze': {
            // Titan: smooth orange haze with latitude banding and a darker polar hood.
            const lat = py;
            const band = 0.5 + 0.5 * Math.sin(lat * 7.5 + fbm3(px, py, pz, seed, 2, 1.4) * 1.4);
            const haze = fbm3(px, py, pz, seed, 2, 1.5);
            const t = clamp01(0.35 + band * 0.22 + haze * 0.3 - Math.max(0, lat - 0.35) * 0.55);
            r = mix(this.dark[0], this.light[0], t);
            g = mix(this.dark[1], this.light[1], t);
            b = mix(this.dark[2], this.light[2], t);
            hgt = 0;
            rgh = spec.rough;
            break;
          }
          case 'two-tone': {
            // Iapetus: dark Cassini Regio on the leading hemisphere, bright trailing ice.
            const lon = Math.atan2(pz, px);
            const edge = Math.cos(lon - 1.7) + (fbm3(px * 2.3, py * 2.3, pz * 2.3, seed + 5, 2, 2) - 0.5) * 0.35;
            const darkMask = smoothstep(-0.05, 0.25, edge);
            const n = fbm3(px, py, pz, seed, 3, 2.4);
            const brightCol = [mix(this.base[0], this.light[0], n * 0.7), mix(this.base[1], this.light[1], n * 0.7), mix(this.base[2], this.light[2], n * 0.7)];
            const darkCol = [mix(this.dark[0], this.base[0], n * 0.35), mix(this.dark[1], this.base[1], n * 0.35), mix(this.dark[2], this.base[2], n * 0.35)];
            r = mix(brightCol[0], darkCol[0], darkMask);
            g = mix(brightCol[1], darkCol[1], darkMask);
            b = mix(brightCol[2], darkCol[2], darkMask);
            // equatorial ridge
            const ridge = Math.exp(-((py / 0.055) ** 2));
            hgt = n * 0.18 + ridge * 0.55;
            r = mix(r, this.light[0], ridge * 0.15);
            g = mix(g, this.light[1], ridge * 0.15);
            b = mix(b, this.light[2], ridge * 0.15);
            rgh = mix(spec.rough, 0.96, darkMask);
            break;
          }
          case 'cantaloupe': {
            // Triton: pink-grey nitrogen ice, cellular dimples, bright south cap.
            const n = fbm3(px, py, pz, seed, 3, 1.9);
            const cells = ridged3(px, py, pz, seed + 13, 2, 9.0);
            const dimple = smoothstep(0.55, 0.9, cells);
            const base = [mix(this.dark[0], this.base[0], 0.4 + n * 0.5), mix(this.dark[1], this.base[1], 0.4 + n * 0.5), mix(this.dark[2], this.base[2], 0.4 + n * 0.5)];
            r = mix(base[0], this.accent[0], dimple * 0.3);
            g = mix(base[1], this.accent[1], dimple * 0.3);
            b = mix(base[2], this.accent[2], dimple * 0.3);
            const cap = smoothstep(-0.62, -0.86, py);
            const capNoise = 0.85 + 0.15 * n;
            r = mix(r, this.light[0] * capNoise, cap * 0.85);
            g = mix(g, this.light[1] * capNoise, cap * 0.85);
            b = mix(b, this.light[2] * capNoise, cap * 0.85);
            hgt = n * 0.12 + dimple * 0.28 * (1 - cap * 0.7);
            rgh = mix(spec.rough, 0.45, cap * 0.6);
            break;
          }
          case 'icy-rays': {
            // Enceladus / Ariel: bright young ice, faint fractures, optional tiger stripes.
            const n = fbm3(px, py, pz, seed, 3, 2.2);
            const crack = smoothstep(0.7, 0.88, ridged3(px, py, pz, seed + 23, 2, 2.6));
            const base = [mix(this.base[0], this.light[0], 0.35 + n * 0.55), mix(this.base[1], this.light[1], 0.35 + n * 0.55), mix(this.base[2], this.light[2], 0.35 + n * 0.55)];
            r = mix(base[0], this.accent[0], crack * 0.35);
            g = mix(base[1], this.accent[1], crack * 0.35);
            b = mix(base[2], this.accent[2], crack * 0.35);
            hgt = n * 0.12 + crack * 0.15;
            rgh = mix(spec.rough, 0.62, crack * 0.6);
            if (spec.stripes) {
              const capMask = smoothstep(-0.45, -0.68, py);
              if (capMask > 0.001) {
                const lon = Math.atan2(pz, px);
                const centres = [0.55, 1.15, 1.72, 2.3, 2.85];
                let stripe = 0;
                for (const c of centres) {
                  const dl = Math.atan2(Math.sin(lon - c), Math.cos(lon - c));
                  stripe = Math.max(stripe, Math.exp(-((dl / 0.085) ** 2)));
                }
                stripe *= capMask;
                r = mix(r, this.accent2[0], stripe * 0.72);
                g = mix(g, this.accent2[1], stripe * 0.72);
                b = mix(b, this.accent2[2], stripe * 0.72);
                hgt -= stripe * 0.35;
                rgh = mix(rgh, 0.35, stripe * 0.6);
              }
            }
            break;
          }
          case 'icy-wispy': {
            // Dione: bright ice with wispy tectonic streaks.
            const n = fbm3(px, py, pz, seed, 3, 2.2);
            const wisp = smoothstep(0.62, 0.86, ridged3(px * 1.4, py * 1.4, pz * 3.0, seed + 29, 2, 2.2));
            const base = [mix(this.dark[0], this.base[0], 0.35 + n * 0.55), mix(this.dark[1], this.base[1], 0.35 + n * 0.55), mix(this.dark[2], this.base[2], 0.35 + n * 0.55)];
            r = mix(base[0], this.accent[0], wisp * 0.55);
            g = mix(base[1], this.accent[1], wisp * 0.55);
            b = mix(base[2], this.accent[2], wisp * 0.55);
            hgt = n * 0.15 + wisp * 0.3;
            rgh = mix(spec.rough, 0.55, wisp * 0.5);
            break;
          }
          case 'tectonic': {
            // Miranda: mottled grey with bright/dark chevron coronae.
            const n = fbm3(px, py, pz, seed, 3, 2.1);
            const base = [mix(this.dark[0], this.base[0], 0.35 + n * 0.55), mix(this.dark[1], this.base[1], 0.35 + n * 0.55), mix(this.dark[2], this.base[2], 0.35 + n * 0.55)];
            r = base[0];
            g = base[1];
            b = base[2];
            hgt = n * 0.25;
            rgh = spec.rough + (0.5 - n) * 0.08;
            break;
          }
          case 'lunar': {
            const n = fbm3(px, py, pz, seed, 3, 2.2);
            const maria = smoothstep(0.52, 0.68, fbm3(px * 0.9 + 4, py * 0.9, pz * 0.9 - 2, seed + 9, 2, 1.6));
            const high = [mix(this.base[0], this.light[0], n * 0.75), mix(this.base[1], this.light[1], n * 0.75), mix(this.base[2], this.light[2], n * 0.75)];
            const mare = [mix(this.dark[0], this.base[0], n * 0.35), mix(this.dark[1], this.base[1], n * 0.35), mix(this.dark[2], this.base[2], n * 0.35)];
            r = mix(high[0], mare[0], maria * 0.85);
            g = mix(high[1], mare[1], maria * 0.85);
            b = mix(high[2], mare[2], maria * 0.85);
            hgt = n * 0.3 - maria * 0.25;
            rgh = spec.rough + (0.5 - n) * 0.05;
            break;
          }
          case 'cratered-dark':
          case 'icy-cratered':
          case 'icy-mimas':
          case 'icy-mottled':
          case 'mottled':
          case 'dark':
          case 'dark-irregular':
          default: {
            // Generic rocky/icy mottle; craters and rays are stamped afterwards.
            const n = fbm3(px, py, pz, seed, 3, 2.3);
            const m = fbm3(px * 2.4 + 2.5, py * 2.4, pz * 2.4 - 1.7, seed + 37, 2, 2.2);
            const t = clamp01(n * 0.65 + m * 0.4 - 0.05);
            if (t < 0.5) {
              r = mix(this.dark[0], this.base[0], t * 2);
              g = mix(this.dark[1], this.base[1], t * 2);
              b = mix(this.dark[2], this.base[2], t * 2);
            } else {
              r = mix(this.base[0], this.light[0], (t - 0.5) * 2);
              g = mix(this.base[1], this.light[1], (t - 0.5) * 2);
              b = mix(this.base[2], this.light[2], (t - 0.5) * 2);
            }
            hgt = n * 0.3 + m * 0.1;
            rgh = spec.rough + (0.5 - t) * 0.08;
            if (spec.grooves) {
              const gv = 0.5 + 0.5 * Math.sin((px * 1.2 + py * 0.4 + pz * 0.8) * 42 + n * 5);
              const groove = smoothstep(0.72, 0.95, gv) * smoothstep(0.35, 0.6, fbm3(px, py, pz, seed + 53, 2, 1.6));
              r = mix(r, this.dark[0], groove * 0.5);
              g = mix(g, this.dark[1], groove * 0.5);
              b = mix(b, this.dark[2], groove * 0.5);
              hgt -= groove * 0.22;
            }
            if (spec.bands) {
              const band = smoothstep(0.75, 0.95, 0.5 + 0.5 * Math.sin(py * 18 + n * 6));
              hgt += band * 0.12;
            }
            break;
          }
        }

        const i = y * w + x;
        const o = i * 4;
        albedo[o] = Math.max(0, Math.min(255, r));
        albedo[o + 1] = Math.max(0, Math.min(255, g));
        albedo[o + 2] = Math.max(0, Math.min(255, b));
        albedo[o + 3] = 255;
        height[i] = hgt;
        rough[i] = rgh;
      }
    }
  }

  private craters(count: number, big: boolean): void {
    const { rng, spec } = this;
    // Angular radii are relative to the moon itself: small icy moons (Mimas,
    // Miranda, Proteus) carry proportionally huge craters, not pixel dust.
    const maxAng = spec.kind === 'icy-mimas' ? 0.17 : big ? 0.12 : 0.1;
    for (let c = 0; c < count; c++) {
      const lon = rng() * Math.PI * 2 - Math.PI;
      const lat = (rng() - 0.5) * Math.PI * 0.8;
      const ang = (0.008 + rng() * rng() * maxAng + rng() * maxAng * 0.28) * (big ? 1.15 : 1);
      const bright = rng() > 0.45;
      this.stampCrater(lon, lat, ang, {
        depth: (0.18 + rng() * 0.22) * (spec.kind === 'icy-mimas' || spec.kind === 'icy-rays' ? 0.8 : 1),
        bright,
        strength: 0.42 + rng() * 0.38,
        rays: false,
      });
    }
  }

  private rayCraters(count: number): void {
    const { rng } = this;
    for (let c = 0; c < count; c++) {
      const lon = rng() * Math.PI * 2 - Math.PI;
      const lat = (rng() - 0.5) * Math.PI * 0.65;
      const ang = 0.018 + rng() * 0.025;
      this.stampCrater(lon, lat, ang, {
        depth: 0.25,
        bright: true,
        strength: 0.55,
        rays: true,
      });
    }
  }

  /** Stamps one crater/ejecta system into albedo, height and roughness. */
  stampCrater(
    lon0: number,
    lat0: number,
    angRad: number,
    opts: { depth: number; bright: boolean; strength: number; rays?: boolean },
  ): void {
    const { w, h, albedo, height, rough, light, dark } = this;
    const cx = Math.cos(lat0) * Math.cos(lon0);
    const cy = Math.sin(lat0);
    const cz = Math.cos(lat0) * Math.sin(lon0);
    const outer = opts.rays ? angRad * 2.6 : angRad * 1.04;
    const latMin = Math.max(-Math.PI / 2, lat0 - outer);
    const latMax = Math.min(Math.PI / 2, lat0 + outer);
    const y0 = Math.max(0, Math.floor(((Math.PI / 2 - latMax) / Math.PI) * h));
    const y1 = Math.min(h - 1, Math.ceil(((Math.PI / 2 - latMin) / Math.PI) * h));
    const lonHalf = Math.min(Math.PI, outer / Math.max(0.1, Math.cos(lat0)));
    const xSpan = Math.max(1, Math.ceil((lonHalf / (Math.PI * 2)) * w));
    const xCenter = Math.round((lon0 / (Math.PI * 2) + 0.5) * w);
    // Tangent basis at the crater centre for radial ray azimuths.
    let e1x = -cz;
    let e1y = 0;
    let e1z = cx;
    const e1Len = Math.hypot(e1x, e1y, e1z);
    if (e1Len < 1e-6) {
      e1x = 1;
      e1y = 0;
      e1z = 0;
    } else {
      e1x /= e1Len;
      e1y /= e1Len;
      e1z /= e1Len;
    }
    const e2x = cy * e1z - cz * e1y;
    const e2y = cz * e1x - cx * e1z;
    const e2z = cx * e1y - cy * e1x;
    for (let y = y0; y <= y1; y++) {
      const cl = this.cosLat[y];
      const sl = this.sinLat[y];
      for (let dx = -xSpan; dx <= xSpan; dx++) {
        const x = ((xCenter + dx) % w + w) % w;
        const px = cl * this.cosLon[x];
        const py = sl;
        const pz = cl * this.sinLon[x];
        const dot = Math.max(-1, Math.min(1, px * cx + py * cy + pz * cz));
        const ang = Math.acos(dot);
        const i = y * w + x;
        const o = i * 4;
        if (ang <= angRad) {
          const d = ang / angRad;
          // floor depression (d<0.78), raised rim (0.78..1.0)
          if (d < 0.78) {
            height[i] -= opts.depth * (1 - d / 0.78) * 0.9;
            // Shaded floor reads as a pit on both bright ice and dark regolith.
            const shade = 1 - 0.34 * opts.strength * (1 - (d / 0.78) * 0.55);
            let fr = albedo[o] * shade;
            let fg = albedo[o + 1] * shade;
            let fb = albedo[o + 2] * shade;
            if (opts.bright) {
              const lift = 0.14 * opts.strength;
              fr = mix(fr, light[0], lift);
              fg = mix(fg, light[1], lift);
              fb = mix(fb, light[2], lift);
            }
            albedo[o] = Math.max(0, Math.min(255, fr));
            albedo[o + 1] = Math.max(0, Math.min(255, fg));
            albedo[o + 2] = Math.max(0, Math.min(255, fb));
          } else {
            height[i] += opts.depth * (1 - Math.abs(d - 0.89) / 0.11) * 0.6;
            const rimT = Math.sin(((d - 0.78) / 0.22) * Math.PI);
            const k = Math.min(0.78, 0.6 * opts.strength * rimT);
            albedo[o] = Math.max(0, Math.min(255, mix(albedo[o], light[0], k)));
            albedo[o + 1] = Math.max(0, Math.min(255, mix(albedo[o + 1], light[1], k)));
            albedo[o + 2] = Math.max(0, Math.min(255, mix(albedo[o + 2], light[2], k)));
          }
          rough[i] = clamp01(rough[i] + (opts.bright ? -0.04 : 0.04));
        } else if (opts.rays && ang <= angRad * 2.6) {
          const d = ang / (angRad * 2.6);
          // Local azimuth around the crater centre for radial rays.
          const rx = px - cx;
          const ry = py - cy;
          const rz = pz - cz;
          const az = Math.atan2(rx * e2x + ry * e2y + rz * e2z, rx * e1x + ry * e1y + rz * e1z);
          const ray = Math.pow(Math.max(0, Math.sin(az * 7 + this.seed * 0.13)), 5);
          const a = ray * Math.pow(1 - d, 2.2) * 0.5;
          if (a > 0.005) {
            albedo[o] = Math.min(255, albedo[o] + (255 - albedo[o]) * a);
            albedo[o + 1] = Math.min(255, albedo[o + 1] + (255 - albedo[o + 1]) * a);
            albedo[o + 2] = Math.min(255, albedo[o + 2] + (255 - albedo[o + 2]) * a);
          }
        }
      }
    }
  }

  /** Draws an arbitrary local feature (calderas on Io, Herschel on Mimas, coronae on Miranda). */
  stampFeature(
    lon0: number,
    lat0: number,
    angRad: number,
    fn: (d: number, az: number) => { r: number; g: number; b: number; dh: number; dr?: number; mix?: number } | null,
  ): void {
    const { w, h, albedo, height, rough } = this;
    const cx = Math.cos(lat0) * Math.cos(lon0);
    const cy = Math.sin(lat0);
    const cz = Math.cos(lat0) * Math.sin(lon0);
    const latMin = Math.max(-Math.PI / 2, lat0 - angRad);
    const latMax = Math.min(Math.PI / 2, lat0 + angRad);
    const y0 = Math.max(0, Math.floor(((Math.PI / 2 - latMax) / Math.PI) * h));
    const y1 = Math.min(h - 1, Math.ceil(((Math.PI / 2 - latMin) / Math.PI) * h));
    const lonHalf = Math.min(Math.PI, angRad / Math.max(0.1, Math.cos(lat0)));
    const xSpan = Math.max(1, Math.ceil((lonHalf / (Math.PI * 2)) * w));
    const xCenter = Math.round((lon0 / (Math.PI * 2) + 0.5) * w);
    let e1x = -cz;
    let e1y = 0;
    let e1z = cx;
    const e1Len = Math.hypot(e1x, e1y, e1z);
    if (e1Len < 1e-6) {
      e1x = 1;
      e1y = 0;
      e1z = 0;
    } else {
      e1x /= e1Len;
      e1y /= e1Len;
      e1z /= e1Len;
    }
    const e2x = cy * e1z - cz * e1y;
    const e2y = cz * e1x - cx * e1z;
    const e2z = cx * e1y - cy * e1x;
    for (let y = y0; y <= y1; y++) {
      const cl = this.cosLat[y];
      const sl = this.sinLat[y];
      for (let dx = -xSpan; dx <= xSpan; dx++) {
        const x = ((xCenter + dx) % w + w) % w;
        const px = cl * this.cosLon[x];
        const py = sl;
        const pz = cl * this.sinLon[x];
        const dot = Math.max(-1, Math.min(1, px * cx + py * cy + pz * cz));
        const ang = Math.acos(dot);
        if (ang > angRad) continue;
        const d = ang / angRad;
        const rx = px - cx;
        const ry = py - cy;
        const rz = pz - cz;
        const az = Math.atan2(rx * e2x + ry * e2y + rz * e2z, rx * e1x + ry * e1y + rz * e1z);
        const res = fn(d, az);
        if (!res) continue;
        const i = y * w + x;
        const o = i * 4;
        const t = res.mix ?? 1;
        albedo[o] = mix(albedo[o], res.r, t);
        albedo[o + 1] = mix(albedo[o + 1], res.g, t);
        albedo[o + 2] = mix(albedo[o + 2], res.b, t);
        height[i] += res.dh;
        if (res.dr !== undefined) rough[i] = clamp01(rough[i] + res.dr);
      }
    }
  }

  applySpecials(): void {
    const { spec, rng } = this;
    switch (spec.kind) {
      case 'volcanic': {
        // Calderas: dark pit with an orange/red sulfur ring.
        for (let i = 0; i < 46; i++) {
          const lon = rng() * Math.PI * 2 - Math.PI;
          const lat = (rng() - 0.5) * Math.PI * 0.78;
          const ang = 0.018 + rng() * rng() * 0.05;
          this.stampFeature(lon, lat, ang, (d) => {
            if (d < 0.28) return { r: 42, g: 32, b: 26, dh: -0.35, dr: 0.05, mix: 0.92 };
            if (d < 0.62) return { r: this.accent2[0], g: this.accent2[1], b: this.accent2[2], dh: 0.05, mix: 0.55 * (1 - (d - 0.28) / 0.34) };
            if (d < 0.82) return { r: this.accent[0], g: this.accent[1], b: this.accent[2], dh: 0.12, mix: 0.45 };
            return { r: this.light[0], g: this.light[1], b: this.light[2], dh: 0.1, mix: 0.25 * (1 - d) };
          });
        }
        for (let i = 0; i < 60; i++) {
          const lon = rng() * Math.PI * 2 - Math.PI;
          const lat = (rng() - 0.5) * Math.PI * 0.8;
          const ang = 0.006 + rng() * 0.012;
          this.stampFeature(lon, lat, ang, (d) =>
            d < 0.55 ? { r: 34, g: 28, b: 24, dh: -0.12, mix: 0.8 } : null,
          );
        }
        break;
      }
      case 'icy-mimas': {
        // Herschel: huge bright-rimmed crater with a central peak.
        this.stampCrater(1.5, 0.4, 0.46, { depth: 0.95, bright: true, strength: 0.95, rays: false });
        this.stampFeature(1.5, 0.4, 0.06, (d) =>
          d < 0.9 ? { r: this.light[0], g: this.light[1], b: this.light[2], dh: 0.5, mix: 0.9 } : null,
        );
        break;
      }
      case 'tectonic': {
        // Coronae: bright banded ovals with dark chevron interiors.
        for (let i = 0; i < 5; i++) {
          const lon = rng() * Math.PI * 2 - Math.PI;
          const lat = (rng() - 0.5) * Math.PI * 0.6;
          const ang = 0.16 + rng() * 0.14;
          this.stampFeature(lon, lat, ang, (d, az) => {
            if (d > 1) return null;
            const bands = 0.5 + 0.5 * Math.sin(az * 5 + d * 18);
            const rim = smoothstep(0.72, 0.95, d);
            const tone = rim > 0.5 ? this.light : bands > 0.55 ? this.accent : this.dark;
            return { r: tone[0], g: tone[1], b: tone[2], dh: 0.35 * (1 - d * 0.4), mix: 0.55 };
          });
        }
        break;
      }
      default:
        break;
    }
    if (spec.kind !== 'volcanic' && spec.kind !== 'haze' && spec.kind !== 'ice-cracked') {
      this.craters(spec.craters, spec.kind === 'cratered-dark' || spec.kind === 'icy-cratered');
    }
    if (spec.rays) this.rayCraters(spec.rays);
    if (spec.bigCrater) {
      // nothing extra: bigCrater handled via the icy-mimas case above
    }
  }

  finalize(): Buffers {
    return { albedo: this.albedo, height: this.height, rough: this.rough, w: this.w, h: this.h };
  }
}

function buildSet(id: string, quality: 'low' | 'standard' | 'hi'): MoonTextureSet | null {
  const spec = moonSurfaceFor(id);
  if (!spec) return null;
  const size = quality === 'low' ? 256 : quality === 'standard' ? 512 : 1024;
  const builder = new SurfaceBuilder(id, spec, size);
  builder.paintBase();
  builder.applySpecials();
  const { albedo, height, rough, w, h } = builder.finalize();

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = w;
  albedoCanvas.height = h;
  const actx = albedoCanvas.getContext('2d');
  if (!actx) return null;
  const img = actx.createImageData(w, h);
  img.data.set(albedo);
  actx.putImageData(img, 0, 0);

  if (quality === 'low') return { albedo: albedoCanvas };

  // Tangent-space normal map from the generated height field.
  const strength = spec.relief ?? 0.6;
  let normal: HTMLCanvasElement | undefined;
  if (strength > 0) {
    const nrm = normalRgbaFromHeight(height, w, h, strength, true);
    const nCanvas = document.createElement('canvas');
    nCanvas.width = w;
    nCanvas.height = h;
    const nctx = nCanvas.getContext('2d');
    if (nctx) {
      const nimg = nctx.createImageData(w, h);
      nimg.data.set(nrm);
      nctx.putImageData(nimg, 0, 0);
      normal = nCanvas;
    }
  }

  // Roughness map written equally to RGB.
  const rCanvas = document.createElement('canvas');
  rCanvas.width = w;
  rCanvas.height = h;
  const rctx = rCanvas.getContext('2d');
  if (rctx) {
    const rimg = rctx.createImageData(w, h);
    for (let i = 0; i < w * h; i++) {
      const v = Math.round(clamp01(rough[i]) * 255);
      const o = i * 4;
      rimg.data[o] = v;
      rimg.data[o + 1] = v;
      rimg.data[o + 2] = v;
      rimg.data[o + 3] = 255;
    }
    rctx.putImageData(rimg, 0, 0);
  }

  return { albedo: albedoCanvas, normal, roughness: rCanvas };
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export type MoonTextureQuality = 'low' | 'standard' | 'hi';

export interface MoonTextureSet {
  albedo: HTMLCanvasElement;
  normal?: HTMLCanvasElement;
  roughness?: HTMLCanvasElement;
}

const setCache = new Map<string, MoonTextureSet>();

/** Lazily builds (and caches) the albedo + normal + roughness canvas set for a moon. */
export function satelliteTextureSet(id: string, quality: MoonTextureQuality = 'standard'): MoonTextureSet | null {
  if (!SATELLITE_BY_ID[id]) return null;
  const key = `${id}:${quality}`;
  let set = setCache.get(key);
  if (set === undefined) {
    set = buildSet(id, quality) ?? undefined!;
    if (set) setCache.set(key, set);
  }
  return set ?? null;
}

/** Albedo-only canvas kept for the 2D sprite baker and legacy callers. */
export function satelliteTextureCanvas(id: string): HTMLCanvasElement | null {
  return satelliteTextureSet(id, 'low')?.albedo ?? null;
}

interface DeferredMoonJob {
  id: string;
  quality: MoonTextureQuality;
  cbs: Set<(set: MoonTextureSet | null) => void>;
}

const deferredJobs = new Map<string, DeferredMoonJob>();
const deferredQueue: string[] = [];
let deferredScheduled = false;

function pumpDeferred(): void {
  deferredScheduled = false;
  const key = deferredQueue.shift();
  if (!key) return;
  const job = deferredJobs.get(key);
  deferredJobs.delete(key);
  if (job) {
    const set = satelliteTextureSet(job.id, job.quality);
    for (const cb of job.cbs) cb(set);
  }
  if (deferredQueue.length) scheduleDeferred();
}

function scheduleDeferred(): void {
  if (deferredScheduled) return;
  deferredScheduled = true;
  if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
    window.requestIdleCallback(pumpDeferred, { timeout: 300 });
  } else {
    setTimeout(pumpDeferred, 16);
  }
}

/**
 * Queues procedural moon generation on an idle slice. Callers paint a fallback
 * colour first, so a view with several procedural moons never blocks the frame
 * while dozens of noise fields and craters are generated.
 */
export function satelliteTextureSetAsync(
  id: string,
  quality: MoonTextureQuality,
  cb: (set: MoonTextureSet | null) => void,
): () => void {
  if (!SATELLITE_BY_ID[id]) {
    cb(null);
    return () => {};
  }
  const key = `${id}:${quality}`;
  const ready = setCache.get(key);
  if (ready) {
    cb(ready);
    return () => {};
  }
  let job = deferredJobs.get(key);
  if (!job) {
    job = { id, quality, cbs: new Set() };
    deferredJobs.set(key, job);
    deferredQueue.push(key);
    scheduleDeferred();
  }
  job.cbs.add(cb);
  return () => {
    job?.cbs.delete(cb);
  };
}
