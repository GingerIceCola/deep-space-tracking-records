import { BODY_MAP } from './bodies';
import { SATELLITE_BY_ID } from './satellites';
import type { Mission } from './schema';

/**
 * Maps a clicked body (planet, Sun, Moon or a major satellite) to the solar
 * system it belongs to. Earth's Moon shares the Earth ("地月系") system.
 */
export function bodySystemId(id: string): string {
  if (id === 'moon') return 'earth';
  return SATELLITE_BY_ID[id]?.parentId ?? id;
}

export function bodySystemLabel(id: string): string {
  const system = bodySystemId(id);
  if (system === 'earth') return '地月系';
  return BODY_MAP[system]?.nameZh ?? id;
}

export function isKnownBodyFilter(id: string): boolean {
  const system = bodySystemId(id);
  return system === 'sun' || Boolean(BODY_MAP[system]);
}

/** Major planets and dwarf planets that can open a dedicated system view (Earth uses 地月系). */
export function isPlanetSystemId(id: string): boolean {
  const def = BODY_MAP[id];
  return !!def && (def.kind === 'planet' || def.kind === 'dwarf');
}

const BODY_TARGET_KEYWORDS: Record<string, string> = {
  sun: '太阳',
  mercury: '水星',
  venus: '金星',
  mars: '火星',
  jupiter: '木星',
  saturn: '土星',
  uranus: '天王星',
  neptune: '海王星',
  pluto: '冥王星',
};

/** Whether a mission operates in the planetary system selected by `bodyId`. */
export function missionMatchesBodySystem(mission: Mission, bodyId: string): boolean {
  const system = bodySystemId(bodyId);
  if (system === 'earth') return mission.category === 'moon';
  if (system === 'mars') return mission.category === 'mars';
  const keyword = BODY_TARGET_KEYWORDS[system];
  return keyword ? mission.targetZh.includes(keyword) : false;
}
