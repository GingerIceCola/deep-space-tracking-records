/**
 * Presentation-only metadata for solar-system bodies.
 *
 * Ephemeris data (masses, positions, orbital elements) stays in the JPL
 * pipeline; this table only describes how a body should look in the 2D
 * atlas and the 3D scene. Keeping it separate avoids touching the manifest
 * schema or the generated data files.
 */
import type { SizeMode } from './scene';
import { SATELLITES } from './satellites';

export interface RingVisual {
  texture: string;
  /** inner/outer radius as a multiple of the planet's visual radius */
  inner: number;
  outer: number;
  opacity: number;
}

export interface AtmosphereVisual {
  /** Day-side limb colour. */
  color: string;
  /** Warm forward-scattering tint when looking toward the Sun through the limb. */
  warm: string;
  /** Peak additive opacity at the sunlit limb. */
  strength: number;
  /** Shell radius as a multiple of the planet radius. */
  scale: number;
  /** Fresnel falloff; higher = thinner, sharper halo. */
  power: number;
}

/** Procedural surface recipe for moons rendered without a bundled texture file. */
export type MoonRecipe =
  | 'lunar'
  | 'volcanic'
  | 'ice-cracked'
  | 'grooved'
  | 'cratered-dark'
  | 'icy-mimas'
  | 'icy-rays'
  | 'icy-cratered'
  | 'icy-wispy'
  | 'haze'
  | 'two-tone'
  | 'tectonic'
  | 'icy-mottled'
  | 'mottled'
  | 'dark'
  | 'cantaloupe'
  | 'dark-irregular';

export interface BodyVisual {
  id: string;
  texture: string;
  clouds?: string;
  /** Night-side emissive map (Earth city lights). */
  nightMap?: string;
  /** muted fallback colour, used only when the local texture cannot load */
  fallback: string;
  /** physical mean radius in km — the single source of truth for display size */
  radiusKm: number;
  obliquityDeg: number;
  /** sidereal rotation period in hours; negative = retrograde */
  rotationHours: number;
  /** texture longitude facing the viewer (2D) or initial spin (3D), degrees */
  lonOffsetDeg: number;
  ring?: RingVisual;
  /** Surface relief strength derived at runtime from the albedo map (0 = none). */
  relief?: number;
  /** Base PBR roughness; Earth multiplies it with an ocean/land mask. */
  roughness?: number;
  /** Sun-lit limb scattering; omit for airless bodies. */
  atmosphere?: AtmosphereVisual;
  /** Procedural surface recipe used when no bundled texture is available. */
  recipe?: MoonRecipe;
  /** Relative ellipsoid axes (x, y, z) applied to the rendered sphere. */
  shape?: [number, number, number];
  /** Derive a roughness map from albedo luminance: [darkest, brightest] values. */
  albedoRoughness?: [number, number];
}

const T = '/textures/';

export const BODY_VISUALS: Record<string, BodyVisual> = {
  sun: {
    id: 'sun',
    texture: `${T}2k_sun.jpg`,
    fallback: '#c9b48e',
    radiusKm: 695_700,
    obliquityDeg: 7.25,
    rotationHours: 609.12,
    lonOffsetDeg: 0,
  },
  mercury: {
    id: 'mercury',
    texture: `${T}2k_mercury.jpg`,
    fallback: '#9b958b',
    radiusKm: 2439.7,
    obliquityDeg: 0.034,
    rotationHours: 1407.6,
    lonOffsetDeg: 20,
    relief: 0.95,
    roughness: 0.96,
    albedoRoughness: [0.98, 0.82],
  },
  venus: {
    id: 'venus',
    texture: `${T}2k_venus_atmosphere.jpg`,
    fallback: '#c7b697',
    radiusKm: 6051.8,
    obliquityDeg: 177.36,
    rotationHours: -5832.5,
    lonOffsetDeg: 40,
    relief: 0.18,
    roughness: 0.74,
    atmosphere: {
      color: '#e9c384',
      warm: '#ffd79a',
      strength: 0.7,
      scale: 1.075,
      power: 2.1,
    },
  },
  earth: {
    id: 'earth',
    texture: `${T}2k_earth_daymap.jpg`,
    clouds: `${T}2k_earth_clouds.jpg`,
    nightMap: `${T}2k_earth_nightmap.jpg`,
    fallback: '#7088a0',
    radiusKm: 6371,
    obliquityDeg: 23.44,
    rotationHours: 23.934,
    lonOffsetDeg: 105,
    relief: 0.55,
    roughness: 0.86,
    atmosphere: {
      color: '#5f9fff',
      warm: '#ffb373',
      strength: 1.12,
      scale: 1.055,
      power: 2.9,
    },
  },
  moon: {
    id: 'moon',
    texture: `${T}2k_moon.jpg`,
    fallback: '#a9a9a2',
    radiusKm: 1737.4,
    obliquityDeg: 6.68,
    rotationHours: 655.72,
    lonOffsetDeg: 0,
    relief: 1.0,
    roughness: 0.97,
    albedoRoughness: [0.98, 0.85],
    recipe: 'lunar',
  },
  mars: {
    id: 'mars',
    texture: `${T}2k_mars.jpg`,
    fallback: '#a87961',
    radiusKm: 3389.5,
    obliquityDeg: 25.19,
    rotationHours: 24.623,
    lonOffsetDeg: 70,
    relief: 0.8,
    roughness: 0.92,
    albedoRoughness: [0.96, 0.78],
    atmosphere: {
      color: '#dd9a6d',
      warm: '#ffc38a',
      strength: 0.3,
      scale: 1.032,
      power: 3.2,
    },
  },
  jupiter: {
    id: 'jupiter',
    texture: `${T}2k_jupiter.jpg`,
    fallback: '#b9a489',
    radiusKm: 69911,
    obliquityDeg: 3.13,
    rotationHours: 9.925,
    lonOffsetDeg: 60,
    relief: 0.12,
    roughness: 0.86,
    atmosphere: {
      color: '#e6cba6',
      warm: '#ffe0b4',
      strength: 0.24,
      scale: 1.035,
      power: 3.4,
    },
  },
  saturn: {
    id: 'saturn',
    texture: `${T}2k_saturn.jpg`,
    fallback: '#c0ae8a',
    radiusKm: 58232,
    obliquityDeg: 26.73,
    rotationHours: 10.56,
    lonOffsetDeg: 30,
    relief: 0.1,
    roughness: 0.88,
    atmosphere: {
      color: '#eed8b2',
      warm: '#ffe6bf',
      strength: 0.22,
      scale: 1.035,
      power: 3.4,
    },
    ring: {
      texture: `${T}2k_saturn_ring_alpha.png`,
      inner: 1.24,
      outer: 2.27,
      opacity: 0.92,
    },
  },
  uranus: {
    id: 'uranus',
    texture: `${T}2k_uranus.jpg`,
    fallback: '#9eb0ae',
    radiusKm: 25362,
    obliquityDeg: 97.77,
    rotationHours: -17.24,
    lonOffsetDeg: 20,
    relief: 0.04,
    roughness: 0.66,
    atmosphere: {
      color: '#a9e3e6',
      warm: '#d6f7f5',
      strength: 0.34,
      scale: 1.045,
      power: 3.3,
    },
  },
  neptune: {
    id: 'neptune',
    texture: `${T}2k_neptune.jpg`,
    fallback: '#6c7f9a',
    radiusKm: 24622,
    obliquityDeg: 28.32,
    rotationHours: 16.11,
    lonOffsetDeg: 20,
    relief: 0.05,
    roughness: 0.62,
    atmosphere: {
      color: '#6f96ff',
      warm: '#a8bcff',
      strength: 0.42,
      scale: 1.045,
      power: 3.2,
    },
  },
  pluto: {
    id: 'pluto',
    texture: `${T}2k_pluto.jpg`,
    fallback: '#a79c8e',
    radiusKm: 1188.3,
    obliquityDeg: 122.5,
    rotationHours: -153.3,
    lonOffsetDeg: 0,
    relief: 0.65,
    roughness: 0.9,
    albedoRoughness: [0.95, 0.8],
    atmosphere: {
      color: '#9db6dc',
      warm: '#c6d8f2',
      strength: 0.14,
      scale: 1.03,
      power: 3.4,
    },
  },
};

// Per-moon material configs: real NASA/USGS/sourced maps where available,
// otherwise a tailored procedural recipe (see satelliteTextures.ts). Every
// satellite keeps a `recipe` so the procedural fallback always renders a
// geologically appropriate surface.
interface SatelliteVisualConfig {
  texture?: string;
  relief?: number;
  roughness?: number;
  recipe: MoonRecipe;
  shape?: [number, number, number];
  atmosphere?: AtmosphereVisual;
  albedoRoughness?: [number, number];
}

const SATELLITE_VISUALS: Record<string, SatelliteVisualConfig> = {
  phobos: { texture: `${T}2k_phobos.jpg`, recipe: 'dark-irregular', relief: 0.75, roughness: 0.97, albedoRoughness: [0.95, 0.75], shape: [1.18, 1.0, 0.82] },
  deimos: { texture: `${T}2k_deimos.jpg`, recipe: 'dark-irregular', relief: 0.7, roughness: 0.96, albedoRoughness: [0.95, 0.78], shape: [1.16, 1.0, 0.86] },
  io: { recipe: 'volcanic', relief: 0.45, roughness: 0.9 },
  europa: { texture: `${T}2k_europa.jpg`, recipe: 'ice-cracked', relief: 0.35, roughness: 0.55, albedoRoughness: [0.62, 0.28] },
  ganymede: { texture: `${T}2k_ganymede.jpg`, recipe: 'grooved', relief: 0.7, roughness: 0.88, albedoRoughness: [0.9, 0.62] },
  callisto: { texture: `${T}2k_callisto.jpg`, recipe: 'cratered-dark', relief: 0.8, roughness: 0.93, albedoRoughness: [0.93, 0.72] },
  mimas: { recipe: 'icy-mimas', relief: 0.85, roughness: 0.82, albedoRoughness: [0.78, 0.5] },
  enceladus: { texture: `${T}2k_enceladus.jpg`, recipe: 'icy-rays', relief: 0.5, roughness: 0.45, albedoRoughness: [0.55, 0.25] },
  tethys: { texture: `${T}2k_tethys.jpg`, recipe: 'icy-cratered', relief: 0.75, roughness: 0.78, albedoRoughness: [0.8, 0.5] },
  dione: { texture: `${T}2k_dione.jpg`, recipe: 'icy-wispy', relief: 0.55, roughness: 0.8, albedoRoughness: [0.82, 0.55] },
  rhea: { texture: `${T}2k_rhea.jpg`, recipe: 'icy-cratered', relief: 0.7, roughness: 0.85, albedoRoughness: [0.85, 0.58] },
  titan: {
    recipe: 'haze',
    relief: 0,
    roughness: 0.92,
    atmosphere: { color: '#e0a052', warm: '#ffc27a', strength: 0.85, scale: 1.055, power: 2.6 },
  },
  iapetus: { recipe: 'two-tone', relief: 0.7, roughness: 0.9, shape: [1.0, 0.91, 1.0] },
  miranda: { recipe: 'tectonic', relief: 0.75, roughness: 0.88 },
  ariel: { recipe: 'icy-rays', relief: 0.6, roughness: 0.78, albedoRoughness: [0.78, 0.48] },
  umbriel: { recipe: 'dark', relief: 0.6, roughness: 0.9 },
  titania: { recipe: 'icy-mottled', relief: 0.7, roughness: 0.87 },
  oberon: { recipe: 'mottled', relief: 0.7, roughness: 0.9 },
  triton: { recipe: 'cantaloupe', relief: 0.55, roughness: 0.7, albedoRoughness: [0.72, 0.42] },
  proteus: { recipe: 'dark-irregular', relief: 0.65, roughness: 0.95, shape: [1.04, 0.98, 0.94] },
};

for (const sat of SATELLITES) {
  if (BODY_VISUALS[sat.id]) continue;
  const cfg = SATELLITE_VISUALS[sat.id];
  BODY_VISUALS[sat.id] = {
    id: sat.id,
    texture: cfg?.texture ?? '',
    fallback: sat.color,
    radiusKm: sat.radiusKm,
    obliquityDeg: 0,
    rotationHours: sat.periodDays * 24,
    lonOffsetDeg: 0,
    roughness: cfg?.roughness ?? 0.95,
    ...(cfg?.recipe ? { recipe: cfg.recipe } : {}),
    ...(cfg?.relief !== undefined ? { relief: cfg.relief } : {}),
    ...(cfg?.albedoRoughness ? { albedoRoughness: cfg.albedoRoughness } : {}),
    ...(cfg?.shape ? { shape: cfg.shape } : {}),
    ...(cfg?.atmosphere ? { atmosphere: cfg.atmosphere } : {}),
  };
}

/**
 * Display sizes are derived from `radiusKm` so that every body keeps its real
 * size ordering and the Sun is always the largest.
 *
 * Visual mode compresses the radius ratio with a square root: the Sun stays at
 * its established screen size while Jupiter is about a third of it and Earth a
 * tenth, so the whole system stays readable. Real mode uses the exact 1:1 ratio
 * (`real`), which is honest but makes small planets sub-pixel at overview zoom.
 */
export const SOLAR_SUN_FRACTION = 0.044;
export const SOLAR_SUN_DISC_PX = 17;
export const SOLAR_VISUAL_EXPONENT = 0.5;
export const EM_EARTH_FRACTION = 0.052;
export const EM_EARTH_DISC_PX = 30;

function solarSizeMultiplier(id: string, mode: SizeMode): number {
  const visual = BODY_VISUALS[id];
  if (!visual) return 0;
  const ratio = visual.radiusKm / BODY_VISUALS.sun.radiusKm;
  return mode === 'real' ? ratio : ratio ** SOLAR_VISUAL_EXPONENT;
}

/** Solar-system 3D radius as a fraction of the scene fit radius (zoom 1). */
export function solarBodyFraction(id: string, mode: SizeMode): number {
  return SOLAR_SUN_FRACTION * solarSizeMultiplier(id, mode);
}

/** 2D solar-system disc radius in CSS px at zoom 1. */
export function solarBodyDiscPx(id: string, mode: SizeMode): number {
  return SOLAR_SUN_DISC_PX * solarSizeMultiplier(id, mode);
}

/**
 * Rendered sizes in visual mode get a soft floor so inner planets stay visible
 * at overview zoom (Earth was only ~1.6 px radius in 3D, hidden under nearby
 * probe clusters). `max(base, floor + slope * base)` stays strictly monotonic,
 * so the real size ordering and the Sun's dominance are preserved; real-size
 * mode is untouched.
 */
export const SOLAR_VISUAL_FLOOR_FRACTION = 0.008;
export const SOLAR_VISUAL_FLOOR_DISC_PX = 2.4;
const SOLAR_VISUAL_FLOOR_SLOPE = 0.55;

export function solarDisplayFraction(id: string, mode: SizeMode): number {
  const base = solarBodyFraction(id, mode);
  if (mode === 'real' || id === 'sun' || !(base > 0)) return base;
  return Math.max(base, SOLAR_VISUAL_FLOOR_FRACTION + SOLAR_VISUAL_FLOOR_SLOPE * base);
}

export function solarDisplayDiscPx(id: string, mode: SizeMode): number {
  const base = solarBodyDiscPx(id, mode);
  if (mode === 'real' || id === 'sun' || !(base > 0)) return base;
  return Math.max(base, SOLAR_VISUAL_FLOOR_DISC_PX + SOLAR_VISUAL_FLOOR_SLOPE * base);
}

/** Earth–Moon bodies always keep their true radius ratio at a fixed Earth size. */
export function earthMoonBodyFraction(id: string): number {
  const visual = BODY_VISUALS[id];
  if (!visual) return 0;
  return EM_EARTH_FRACTION * (visual.radiusKm / BODY_VISUALS.earth.radiusKm);
}

export function earthMoonBodyDiscPx(id: string): number {
  const visual = BODY_VISUALS[id];
  if (!visual) return 0;
  return EM_EARTH_DISC_PX * (visual.radiusKm / BODY_VISUALS.earth.radiusKm);
}

export const TEXTURE_CREDIT = {
  label: '行星/卫星纹理 Solar System Scope (CC BY 4.0)、NASA/JPL/USGS、Askaniy Anpilogov (CC BY-SA 3.0) 等 · 详见纹理署名',
  url: '/textures/CREDITS.md',
} as const;
