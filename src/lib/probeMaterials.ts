import type { ProbeModelAsset } from './probeModels';

/**
 * Curated material tweaks for parts whose authored NASA material values are
 * too generic for the close-up (pale gold mirrors, foil layers, dark shields).
 * Kept on the presentation layer so the GLB pipeline stays mechanical.
 */
export interface ProbeMaterialLook {
  metalness?: number;
  roughness?: number;
  envMapIntensity?: number;
  /** sRGB hex; set in linear space by THREE.Color. */
  color?: string;
}

const OVERRIDES: Partial<Record<ProbeModelAsset, Record<string, ProbeMaterialLook>>> = {
  jwst: {
    // Optical surfaces: near-mirror gold segments with almost no roughness.
    'jwst-gold-nofoil-sm': { metalness: 1, roughness: 0.18, envMapIntensity: 1.35, color: '#dfa945' },
    'jwst-topreflector': { metalness: 1, roughness: 0.18, envMapIntensity: 1.35, color: '#dfa945' },
    'jwst-topreflector-fl': { metalness: 1, roughness: 0.18, envMapIntensity: 1.35, color: '#dfa945' },
    'jwst-gold-fl': { metalness: 0.95, roughness: 0.28, envMapIntensity: 1.25, color: '#d8a443' },
    'jwst-mirror-sm': { metalness: 0.97, roughness: 0.2, envMapIntensity: 1.3 },
    // Sunshield membrane layers: bright silver foil with a readable sheen.
    'jwst-foillayer1': { metalness: 0.86, roughness: 0.32, envMapIntensity: 1.2 },
    'jwst-foillayer2': { metalness: 0.86, roughness: 0.32, envMapIntensity: 1.2 },
    'jwst-foillayer3': { metalness: 0.86, roughness: 0.32, envMapIntensity: 1.2 },
    'jwst-foillayer4': { metalness: 0.86, roughness: 0.32, envMapIntensity: 1.2 },
    'jwst-foillayer5-purpley': { metalness: 0.84, roughness: 0.34, envMapIntensity: 1.15 },
    'jwst-instrument-silverfoil-sm': { metalness: 0.84, roughness: 0.3, envMapIntensity: 1.2 },
    'jwst-instrument-silverfoil-2-sm': { metalness: 0.84, roughness: 0.3, envMapIntensity: 1.2 },
    'jwst-instrument-silverfoil-3-sm': { metalness: 0.84, roughness: 0.3, envMapIntensity: 1.2 },
    'jwst-silver-fl': { metalness: 0.84, roughness: 0.32, envMapIntensity: 1.2 },
    'jwst-silver-sm': { metalness: 0.84, roughness: 0.32, envMapIntensity: 1.2 },
    'jwst-silver2-fl': { metalness: 0.84, roughness: 0.32, envMapIntensity: 1.2 },
  },
};

export function probeMaterialOverride(
  asset: ProbeModelAsset,
  materialName: string,
): ProbeMaterialLook | undefined {
  return OVERRIDES[asset]?.[materialName.trim().toLowerCase()];
}
