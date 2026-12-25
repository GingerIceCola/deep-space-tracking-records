/**
 * Presentation-only metadata for solar-system bodies.
 *
 * Ephemeris data (masses, positions, orbital elements) stays in the JPL
 * pipeline; this table only describes how a body should look in the 2D
 * atlas and the 3D scene. Keeping it separate avoids touching the manifest
 * schema or the generated data files.
 */
export interface RingVisual {
  texture: string;
  /** inner/outer radius as a multiple of the planet's visual radius */
  inner: number;
  outer: number;
  opacity: number;
}

export interface BodyVisual {
  id: string;
  texture: string;
  clouds?: string;
  /** muted fallback colour, used only when the local texture cannot load */
  fallback: string;
  radiusKm: number;
  /** solar-system 3D radius as a fraction of the scene fit radius (zoom 1) */
  vizRadius: number;
  /** 2D solar-system disc radius in CSS px at zoom 1 */
  discPx: number;
  /** 2D Earth–Moon framing disc radius in CSS px at zoom 1 */
  emDiscPx?: number;
  /** Earth–Moon 3D radius as a fraction of the scene fit radius */
  emVizRadius?: number;
  obliquityDeg: number;
  /** sidereal rotation period in hours; negative = retrograde */
  rotationHours: number;
  /** texture longitude facing the viewer (2D) or initial spin (3D), degrees */
  lonOffsetDeg: number;
  ring?: RingVisual;
}

const T = '/textures/';

export const BODY_VISUALS: Record<string, BodyVisual> = {
  sun: {
    id: 'sun',
    texture: `${T}2k_sun.jpg`,
    fallback: '#c9b48e',
    radiusKm: 695_700,
    vizRadius: 0.038,
    discPx: 14.5,
    obliquityDeg: 7.25,
    rotationHours: 609.12,
    lonOffsetDeg: 0,
  },
  mercury: {
    id: 'mercury',
    texture: `${T}2k_mercury.jpg`,
    fallback: '#9b958b',
    radiusKm: 2439.7,
    vizRadius: 0.013,
    discPx: 4.3,
    obliquityDeg: 0.034,
    rotationHours: 1407.6,
    lonOffsetDeg: 20,
  },
  venus: {
    id: 'venus',
    texture: `${T}2k_venus_atmosphere.jpg`,
    fallback: '#c7b697',
    radiusKm: 6051.8,
    vizRadius: 0.0175,
    discPx: 5.6,
    obliquityDeg: 177.36,
    rotationHours: -5832.5,
    lonOffsetDeg: 40,
  },
  earth: {
    id: 'earth',
    texture: `${T}2k_earth_daymap.jpg`,
    clouds: `${T}2k_earth_clouds.jpg`,
    fallback: '#7088a0',
    radiusKm: 6371,
    vizRadius: 0.0195,
    discPx: 6,
    emDiscPx: 28,
    emVizRadius: 0.048,
    obliquityDeg: 23.44,
    rotationHours: 23.934,
    lonOffsetDeg: 105,
  },
  moon: {
    id: 'moon',
    texture: `${T}2k_moon.jpg`,
    fallback: '#a9a9a2',
    radiusKm: 1737.4,
    vizRadius: 0.005,
    discPx: 3,
    emDiscPx: 8.6,
    emVizRadius: 0.017,
    obliquityDeg: 6.68,
    rotationHours: 655.72,
    lonOffsetDeg: 0,
  },
  mars: {
    id: 'mars',
    texture: `${T}2k_mars.jpg`,
    fallback: '#a87961',
    radiusKm: 3389.5,
    vizRadius: 0.0155,
    discPx: 4.8,
    obliquityDeg: 25.19,
    rotationHours: 24.623,
    lonOffsetDeg: 70,
  },
  jupiter: {
    id: 'jupiter',
    texture: `${T}2k_jupiter.jpg`,
    fallback: '#b9a489',
    radiusKm: 69911,
    vizRadius: 0.036,
    discPx: 9.6,
    obliquityDeg: 3.13,
    rotationHours: 9.925,
    lonOffsetDeg: 60,
  },
  saturn: {
    id: 'saturn',
    texture: `${T}2k_saturn.jpg`,
    fallback: '#c0ae8a',
    radiusKm: 58232,
    vizRadius: 0.031,
    discPx: 8.2,
    obliquityDeg: 26.73,
    rotationHours: 10.56,
    lonOffsetDeg: 30,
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
    vizRadius: 0.0235,
    discPx: 6.6,
    obliquityDeg: 97.77,
    rotationHours: -17.24,
    lonOffsetDeg: 20,
  },
  neptune: {
    id: 'neptune',
    texture: `${T}2k_neptune.jpg`,
    fallback: '#6c7f9a',
    radiusKm: 24622,
    vizRadius: 0.023,
    discPx: 6.4,
    obliquityDeg: 28.32,
    rotationHours: 16.11,
    lonOffsetDeg: 20,
  },
  pluto: {
    id: 'pluto',
    texture: `${T}2k_pluto.jpg`,
    fallback: '#a79c8e',
    radiusKm: 1188.3,
    vizRadius: 0.012,
    discPx: 4.4,
    obliquityDeg: 122.5,
    rotationHours: -153.3,
    lonOffsetDeg: 0,
  },
};

export const TEXTURE_CREDIT = {
  label: '行星纹理 Solar System Scope (CC BY 4.0) · 冥王星 NASA/New Horizons',
  url: 'https://www.solarsystemscope.com/textures/',
} as const;
