import { BODY_MAP } from './bodies';
import { BODY_VISUALS, type BodyVisual } from './bodyVisuals';
import {
  SATELLITES_BY_PARENT,
  SATELLITE_BY_ID,
  satelliteOffset2D,
  satelliteOffsetThree,
  satelliteOrbitFactor,
  type SatelliteDef,
} from './satellites';
import type { SizeMode } from './scene';

/** The planet is drawn with radius 1; everything in a system view is in planet radii. */
export const SYSTEM_PLANET_RADIUS = 1;
/** Framing radius for a satellite close-up, in moon radii. */
export const MOON_FOCUS_FIT = 2.4;

export interface SystemMoonItem {
  def: SatelliteDef;
  /** orbit radius in planet radii (already size-mode compressed) */
  orbitRadius: number;
  /** rendered moon radius in planet radii */
  radius: number;
  direction3: [number, number, number];
  direction2: [number, number];
}

export interface PlanetSystemLayout {
  planetId: string;
  planet: BodyVisual;
  planetNameZh: string;
  planetRadius: number;
  moons: SystemMoonItem[];
  /** camera-fit radius in planet radii */
  fitRadius: number;
}

export interface MoonFocusView {
  def: SatelliteDef;
  parentId: string;
  parentNameZh: string;
  fitRadius: number;
}

/**
 * Moon radius relative to its planet inside a system view. Real mode keeps the
 * exact ratio; visual mode keeps ordering with a light square-root compression
 * and a small floor so Phobos-sized moons remain visible and clickable.
 */
export function systemMoonRadiusFactor(
  def: SatelliteDef,
  parentRadiusKm: number,
  sizeMode: SizeMode,
): number {
  const ratio = def.radiusKm / parentRadiusKm;
  if (sizeMode === 'real') return ratio;
  return Math.min(0.34, Math.max(0.035, Math.sqrt(ratio) * 0.5));
}

export function buildPlanetSystemLayout(
  planetId: string,
  timeMs: number,
  sizeMode: SizeMode,
): PlanetSystemLayout | null {
  const planet = BODY_VISUALS[planetId];
  if (!planet) return null;
  const defs = SATELLITES_BY_PARENT[planetId] ?? [];
  const moons: SystemMoonItem[] = defs.map((def) => ({
    def,
    orbitRadius: satelliteOrbitFactor(def, planet.radiusKm, sizeMode),
    radius: systemMoonRadiusFactor(def, planet.radiusKm, sizeMode),
    direction3: satelliteOffsetThree(def, timeMs, planet.obliquityDeg),
    direction2: satelliteOffset2D(def, timeMs),
  }));
  const maxOrbit = moons.reduce((max, m) => Math.max(max, m.orbitRadius), 0);
  return {
    planetId,
    planet,
    planetNameZh: BODY_MAP[planetId]?.nameZh ?? planetId,
    planetRadius: SYSTEM_PLANET_RADIUS,
    moons,
    fitRadius: Math.max(2.4, maxOrbit * 1.16),
  };
}

export function moonFocusFor(moonId: string): MoonFocusView | null {
  const def = SATELLITE_BY_ID[moonId];
  if (!def) return null;
  return {
    def,
    parentId: def.parentId,
    parentNameZh: BODY_MAP[def.parentId]?.nameZh ?? def.parentId,
    fitRadius: MOON_FOCUS_FIT,
  };
}
