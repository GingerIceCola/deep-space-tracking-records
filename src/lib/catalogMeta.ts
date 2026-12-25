export type MissionCategory =
  | 'moon'
  | 'inner'
  | 'mars'
  | 'small'
  | 'outer'
  | 'deep'
  | 'interstellar';

export type ProbeGlyphKind = 'orbiter' | 'flyby' | 'rover' | 'observatory';

export interface CategoryMeta {
  label: string;
  shortLabel: string;
}

export const CATEGORY_ORDER: MissionCategory[] = [
  'moon',
  'mars',
  'small',
  'outer',
  'inner',
  'deep',
  'interstellar',
];

export const CATEGORY_META: Record<MissionCategory, CategoryMeta> = {
  moon: { label: '月球', shortLabel: '月球' },
  inner: { label: '内太阳系', shortLabel: '内太阳系' },
  mars: { label: '火星', shortLabel: '火星' },
  small: { label: '小行星与彗星', shortLabel: '小天体' },
  outer: { label: '外太阳系', shortLabel: '外太阳系' },
  deep: { label: '日地 L1/L2 与深空观测台', shortLabel: 'L1/L2 观测台' },
  interstellar: { label: '星际空间', shortLabel: '星际' },
};

/** Presentation-only glyph mapping; probes stay monochrome across list, 2D and 3D. */
export function probeGlyphKind(mission: {
  id: string;
  status?: string;
  category: MissionCategory;
  glyph?: ProbeGlyphKind;
}): ProbeGlyphKind {
  if (mission.glyph) return mission.glyph;
  if (mission.id === 'jwst' || mission.category === 'deep') return 'observatory';
  if (mission.status === 'surface') return 'rover';
  if (mission.category === 'interstellar' || mission.category === 'outer' || mission.category === 'small') {
    return 'flyby';
  }
  return 'orbiter';
}

export const ALL_CATEGORIES = 'all' as const;
export const FONT_STACK =
  '"Space Grotesk Variable", "PingFang SC", "Microsoft YaHei", "Noto Sans SC", sans-serif';
export const MONO_STACK =
  '"JetBrains Mono Variable", "SFMono-Regular", Consolas, "Microsoft YaHei", monospace';
