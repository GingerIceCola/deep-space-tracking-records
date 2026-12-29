import * as THREE from 'three';
import type { SurfaceSceneKind } from '../../lib/surfaceSites';

export interface MarsScenePreset {
  kind: SurfaceSceneKind;
  seed: number;
  skyHorizon: string;
  skyMid: string;
  skyZenith: string;
  sunrise: string;
  fog: string;
  ambientSky: string;
  ambientGround: string;
  sunColor: string;
  ground: [string, string, string, string];
  rocks: [string, string, string, string];
}

export const MARS_PRESETS: Record<SurfaceSceneKind, MarsScenePreset> = {
  gale: {
    kind: 'gale',
    seed: 173,
    skyHorizon: '#e5b184',
    skyMid: '#c9926d',
    skyZenith: '#8b6658',
    sunrise: '#ffe5c2',
    fog: '#d19d77',
    ambientSky: '#d3a98c',
    ambientGround: '#5c3527',
    sunColor: '#ffe2bd',
    ground: ['#8c4e32', '#a86241', '#6f3c29', '#ba7a50'],
    rocks: ['#3c2a24', '#5d3f33', '#302523', '#81614c'],
  },
  jezero: {
    kind: 'jezero',
    seed: 421,
    skyHorizon: '#dda98d',
    skyMid: '#bf8b7d',
    skyZenith: '#82686d',
    sunrise: '#ffe0c5',
    fog: '#c89a89',
    ambientSky: '#cfa395',
    ambientGround: '#573429',
    sunColor: '#ffe1c4',
    ground: ['#7d4532', '#9b5b41', '#64392e', '#ab7055'],
    rocks: ['#413330', '#5d4439', '#322929', '#7d6355'],
  },
};

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

function hash2(ix: number, iz: number, seed: number): number {
  let h = Math.imul(ix | 0, 374761393) ^ Math.imul(iz | 0, 668265263) ^ Math.imul(seed | 0, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function valueNoise(x: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz, seed);
  const b = hash2(ix + 1, iz, seed);
  const c = hash2(ix, iz + 1, seed);
  const d = hash2(ix + 1, iz + 1, seed);
  return (a + (b - a) * ux) * (1 - uz) + (c + (d - c) * ux) * uz;
}

/** Octave value noise in 0..1. */
export function fbm(x: number, z: number, seed: number, octaves = 4): number {
  let total = 0;
  let amp = 0.5;
  let norm = 0;
  let fx = x;
  let fz = z;
  for (let i = 0; i < octaves; i++) {
    total += valueNoise(fx, fz, seed + i * 977) * amp;
    norm += amp;
    amp *= 0.5;
    fx *= 2.03;
    fz *= 2.03;
  }
  return total / norm;
}

/** Terrain height in metres for the local rover pad. The pad around the rover is flat. */
export function terrainHeight(preset: MarsScenePreset, x: number, z: number): number {
  const r = Math.hypot(x, z);
  const seed = preset.seed;
  const gentle = (fbm(x * 0.011 + 3.1, z * 0.011, seed, 4) - 0.5) * 3.1;
  const medium = (fbm(x * 0.045, z * 0.045 + 1.7, seed + 11, 3) - 0.5) * 0.72;
  const fine = (fbm(x * 0.22, z * 0.22, seed + 23, 2) - 0.5) * 0.09;
  const ridgeNoise = fbm(x * 0.024, z * 0.024, seed + 37, 3);
  const far = smoothstep(55, 190, r);
  const ridge = far * (preset.kind === 'gale' ? 2.8 + ridgeNoise * 11 : 2.4 + ridgeNoise * 9.5);
  const mound =
    preset.kind === 'gale'
      ? Math.exp(-(((x + 42) / 60) ** 2 + ((z + 125) / 46) ** 2)) * 12
      : 0;
  const rim =
    preset.kind === 'jezero'
      ? Math.exp(-(((r - 155) / 42) ** 2)) * (4.5 + ridgeNoise * 6)
      : 0;
  const ripple =
    Math.sin(x * 1.35 + z * 0.28 + fbm(x * 0.06, z * 0.06, seed + 51, 2) * 3.2) *
    0.028 *
    smoothstep(2.2, 9, r);
  const pad = smoothstep(2.2, 6.5, r);
  return (gentle + medium + fine + ripple + ridge + mound + rim) * pad;
}

function colorAt(
  preset: MarsScenePreset,
  x: number,
  z: number,
  h: number,
  palette: THREE.Color[],
): [number, number, number] {
  const seed = preset.seed;
  const n1 = fbm(x * 0.035, z * 0.035, seed + 71, 3);
  const n2 = fbm(x * 0.16, z * 0.16, seed + 83, 2);
  const c = palette[0].clone().lerp(palette[1], clamp01(n1 * 1.3 - 0.12));
  c.lerp(palette[2], clamp01((n2 - 0.42) * 1.5) * 0.72);
  c.lerp(palette[3], clamp01(h / 14) * 0.24 + clamp01(n2 - 0.55) * 0.16);
  const grain = (valueNoise(x * 0.9, z * 0.9, seed + 101) - 0.5) * 0.07;
  return [clamp01(c.r + grain), clamp01(c.g + grain * 0.9), clamp01(c.b + grain * 0.78)];
}

export function buildTerrainGeometry(
  preset: MarsScenePreset,
  size = 340,
  segments = 170,
): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(size, size, segments, segments);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const palette = preset.ground.map((c) => new THREE.Color(c));
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const h = terrainHeight(preset, x, z);
    pos.setY(i, h);
    const [r, g, b] = colorAt(preset, x, z, h, palette);
    colors[i * 3] = r;
    colors[i * 3 + 1] = g;
    colors[i * 3 + 2] = b;
  }
  pos.needsUpdate = true;
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

export interface RockInstance {
  x: number;
  y: number;
  z: number;
  sx: number;
  sy: number;
  sz: number;
  yaw: number;
  color: [number, number, number];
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

export function scatterRocks(
  preset: MarsScenePreset,
  count: number,
  boulders: boolean,
): RockInstance[] {
  const rand = mulberry32(preset.seed * 97 + (boulders ? 13 : 7));
  const palette = preset.rocks.map((c) => new THREE.Color(c));
  const out: RockInstance[] = [];
  const maxRadius = boulders ? 78 : 58;
  let attempts = 0;
  while (out.length < count && attempts < count * 8) {
    attempts++;
    const angle = rand() * Math.PI * 2;
    const radius = 4.2 + Math.pow(rand(), 0.72) * (maxRadius - 4.2);
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;
    // Keep a soft clearing directly in front of the rover's hero camera.
    if (z > 3 && Math.abs(x) < 2.2 && radius < 10) continue;
    const base = boulders ? 0.38 + Math.pow(rand(), 1.8) * 0.95 : 0.055 + Math.pow(rand(), 2.1) * 0.34;
    const sx = base * (0.72 + rand() * 0.58);
    const sz = base * (0.72 + rand() * 0.58);
    const sy = base * (0.38 + rand() * 0.42);
    const colorBase = palette[Math.floor(rand() * palette.length)].clone();
    const shade = 0.82 + rand() * 0.36;
    colorBase.multiplyScalar(shade);
    out.push({
      x,
      y: terrainHeight(preset, x, z) + sy * 0.26,
      z,
      sx,
      sy,
      sz,
      yaw: rand() * Math.PI * 2,
      color: [colorBase.r, colorBase.g, colorBase.b],
    });
  }
  return out;
}

/** One irregular low-poly rock geometry shared by all instanced rocks. */
export function buildRockGeometry(seed = 7): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(1, 1);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const rand = mulberry32(seed);
  // Group identical positions (icosahedron is non-indexed) to keep the rock watertight.
  const moved = new Map<string, [number, number, number]>();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const key = `${x.toFixed(3)},${y.toFixed(3)},${z.toFixed(3)}`;
    let p = moved.get(key);
    if (!p) {
      const k = 0.78 + rand() * 0.36;
      p = [x * k, y * k * 0.9, z * k];
      moved.set(key, p);
    }
    pos.setXYZ(i, p[0], p[1], p[2]);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}
