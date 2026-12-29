import type { SizeMode } from './scene';

/**
 * Major natural satellites, shown around their parent planets in the solar
 * system views. Orbital radii and periods are real mean values; phases start
 * from a J2000 mean-longitude approximation so the system looks alive without
 * claiming Horizons-grade precision. Positions are not used for navigation.
 */
export interface SatelliteDef {
  id: string;
  parentId: string;
  nameZh: string;
  nameEn: string;
  radiusKm: number;
  /** mean orbital radius from the parent's centre, km */
  orbitKm: number;
  /** sidereal period in days; negative = retrograde */
  periodDays: number;
  /** approximate mean longitude at J2000, degrees */
  phaseDeg: number;
  color: string;
}

export const SATELLITES: SatelliteDef[] = [
  { id: 'moon', parentId: 'earth', nameZh: '月球', nameEn: 'Moon', radiusKm: 1737.4, orbitKm: 384_400, periodDays: 27.321661, phaseDeg: 218, color: '#cfd6df' },
  { id: 'phobos', parentId: 'mars', nameZh: '火卫一', nameEn: 'Phobos', radiusKm: 11.27, orbitKm: 9_376, periodDays: 0.31891, phaseDeg: 35, color: '#8f8478' },
  { id: 'deimos', parentId: 'mars', nameZh: '火卫二', nameEn: 'Deimos', radiusKm: 6.2, orbitKm: 23_463, periodDays: 1.262441, phaseDeg: 140, color: '#9c9184' },
  { id: 'io', parentId: 'jupiter', nameZh: '木卫一', nameEn: 'Io', radiusKm: 1821.6, orbitKm: 421_700, periodDays: 1.769138, phaseDeg: 106, color: '#e6d173' },
  { id: 'europa', parentId: 'jupiter', nameZh: '木卫二', nameEn: 'Europa', radiusKm: 1560.8, orbitKm: 671_034, periodDays: 3.551181, phaseDeg: 202, color: '#d9cdb8' },
  { id: 'ganymede', parentId: 'jupiter', nameZh: '木卫三', nameEn: 'Ganymede', radiusKm: 2634.1, orbitKm: 1_070_412, periodDays: 7.154553, phaseDeg: 286, color: '#a79b8e' },
  { id: 'callisto', parentId: 'jupiter', nameZh: '木卫四', nameEn: 'Callisto', radiusKm: 2410.3, orbitKm: 1_882_709, periodDays: 16.689018, phaseDeg: 25, color: '#7c736a' },
  { id: 'mimas', parentId: 'saturn', nameZh: '土卫一', nameEn: 'Mimas', radiusKm: 198.2, orbitKm: 185_540, periodDays: 0.942422, phaseDeg: 20, color: '#b9b9b4' },
  { id: 'enceladus', parentId: 'saturn', nameZh: '土卫二', nameEn: 'Enceladus', radiusKm: 252.1, orbitKm: 237_948, periodDays: 1.370218, phaseDeg: 90, color: '#eef3f4' },
  { id: 'tethys', parentId: 'saturn', nameZh: '土卫三', nameEn: 'Tethys', radiusKm: 531.1, orbitKm: 294_619, periodDays: 1.887802, phaseDeg: 160, color: '#d7dad4' },
  { id: 'dione', parentId: 'saturn', nameZh: '土卫四', nameEn: 'Dione', radiusKm: 561.4, orbitKm: 377_396, periodDays: 2.736915, phaseDeg: 230, color: '#c5c4bd' },
  { id: 'rhea', parentId: 'saturn', nameZh: '土卫五', nameEn: 'Rhea', radiusKm: 763.8, orbitKm: 527_108, periodDays: 4.518212, phaseDeg: 300, color: '#cbc9c0' },
  { id: 'titan', parentId: 'saturn', nameZh: '土卫六', nameEn: 'Titan', radiusKm: 2574.7, orbitKm: 1_221_870, periodDays: 15.945421, phaseDeg: 60, color: '#e0a84f' },
  { id: 'iapetus', parentId: 'saturn', nameZh: '土卫八', nameEn: 'Iapetus', radiusKm: 734.5, orbitKm: 3_560_820, periodDays: 79.3215, phaseDeg: 180, color: '#9b8f7c' },
  { id: 'miranda', parentId: 'uranus', nameZh: '天卫五', nameEn: 'Miranda', radiusKm: 235.8, orbitKm: 129_390, periodDays: 1.413479, phaseDeg: 40, color: '#a9a9a6' },
  { id: 'ariel', parentId: 'uranus', nameZh: '天卫一', nameEn: 'Ariel', radiusKm: 578.9, orbitKm: 190_900, periodDays: 2.520379, phaseDeg: 110, color: '#c5c8c8' },
  { id: 'umbriel', parentId: 'uranus', nameZh: '天卫二', nameEn: 'Umbriel', radiusKm: 584.7, orbitKm: 266_000, periodDays: 4.144177, phaseDeg: 190, color: '#8f9190' },
  { id: 'titania', parentId: 'uranus', nameZh: '天卫三', nameEn: 'Titania', radiusKm: 788.4, orbitKm: 436_300, periodDays: 8.705872, phaseDeg: 270, color: '#b8b1a8' },
  { id: 'oberon', parentId: 'uranus', nameZh: '天卫四', nameEn: 'Oberon', radiusKm: 761.4, orbitKm: 583_500, periodDays: 13.463239, phaseDeg: 340, color: '#a19a92' },
  { id: 'triton', parentId: 'neptune', nameZh: '海卫一', nameEn: 'Triton', radiusKm: 1353.4, orbitKm: 354_759, periodDays: -5.876854, phaseDeg: 120, color: '#d5cdc2' },
  { id: 'proteus', parentId: 'neptune', nameZh: '海卫八', nameEn: 'Proteus', radiusKm: 210, orbitKm: 117_647, periodDays: 1.122315, phaseDeg: 250, color: '#8f8a80' },
];

export const SATELLITE_BY_ID: Record<string, SatelliteDef> = Object.fromEntries(
  SATELLITES.map((s) => [s.id, s]),
);

export const SATELLITES_BY_PARENT: Record<string, SatelliteDef[]> = {};
for (const sat of SATELLITES) {
  (SATELLITES_BY_PARENT[sat.parentId] ??= []).push(sat);
}

const J2000_MS = Date.UTC(2000, 0, 1, 12, 0, 0);

/** Current orbital phase angle in radians (counter-clockwise in the ecliptic). */
export function satelliteAngleRad(def: SatelliteDef, timeMs: number): number {
  const days = (timeMs - J2000_MS) / 86_400_000;
  const angle = (def.phaseDeg * Math.PI) / 180 + (2 * Math.PI * days) / def.periodDays;
  const turn = Math.PI * 2;
  return ((angle % turn) + turn) % turn;
}

/**
 * Orbit radius relative to the parent's rendered radius. Visual mode takes the
 * square root of the real ratio (same compression philosophy as body sizes);
 * real mode keeps the exact moon-orbit / planet-radius ratio.
 */
export function satelliteOrbitFactor(def: SatelliteDef, parentRadiusKm: number, sizeMode: SizeMode): number {
  const ratio = def.orbitKm / parentRadiusKm;
  return sizeMode === 'real' ? ratio : Math.sqrt(ratio);
}

/** Satellite rendered radius relative to the parent's rendered radius. */
export function satelliteRadiusFactor(def: SatelliteDef, parentRadiusKm: number, sizeMode: SizeMode): number {
  const ratio = def.radiusKm / parentRadiusKm;
  return sizeMode === 'real' ? ratio : Math.sqrt(ratio);
}

/**
 * Unit orbit-offset direction in three.js axes (x, y up, z), tilted with the
 * parent's obliquity so Saturn's moons share the ring plane.
 */
export function satelliteOffsetThree(
  def: SatelliteDef,
  timeMs: number,
  parentObliquityDeg: number,
): [number, number, number] {
  const a = satelliteAngleRad(def, timeMs);
  const tilt = (parentObliquityDeg * Math.PI) / 180;
  return [Math.cos(a) * Math.cos(tilt), Math.cos(a) * Math.sin(tilt), Math.sin(a)];
}

/** Unit orbit-offset direction in the ecliptic plane; x = cos, y = sin (screen up). */
export function satelliteOffset2D(def: SatelliteDef, timeMs: number): [number, number] {
  const a = satelliteAngleRad(def, timeMs);
  return [Math.cos(a), Math.sin(a)];
}
