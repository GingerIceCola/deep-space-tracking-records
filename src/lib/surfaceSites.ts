/**
 * Curated surface landing sites and rover odometers.
 *
 * Presentation-only data: the ephemeris pipeline still treats surface assets as
 * fixed at their body's centre. Coordinates are canonical east-positive
 * degrees; negative longitude = west. Odometers are cumulative driving
 * distances with an explicit as-of date and source — they are not live
 * telemetry and not straight-line displacement from the landing site.
 */
export type SurfaceBodyId = 'mars' | 'moon';
export type SurfaceAssetKind = 'lander' | 'rover';
export type SurfaceSceneKind = 'gale' | 'jezero';

export interface OdometerReading {
  /** Cumulative distance driven, in kilometres. */
  km: number;
  /** Date or month the reading refers to, e.g. "2026-10-11". */
  asOf: string;
  sourceLabel: string;
  sourceUrl: string;
  note?: string;
}

export interface SurfaceSiteAsset {
  missionId: string;
  kind: SurfaceAssetKind;
  odometer?: OdometerReading;
  /** Optional modelled surface scene opened from the map popover. */
  scene?: SurfaceSceneKind;
}

export interface SurfaceSource {
  label: string;
  url: string;
}

export interface SurfaceSite {
  id: string;
  bodyId: SurfaceBodyId;
  nameZh: string;
  nameEn: string;
  /** East-positive degrees, [-90, 90]. */
  latDeg: number;
  /** East-positive degrees, (-180, 180]. */
  lonDeg: number;
  elevationM?: number;
  landingDate: string;
  /** Short note about coordinate precision / provenance. */
  coordinateNote: string;
  assets: SurfaceSiteAsset[];
  sources: SurfaceSource[];
}

export const SURFACE_BODY_META: Record<SurfaceBodyId, { nameZh: string; nameEn: string }> = {
  mars: { nameZh: '火星', nameEn: 'Mars' },
  moon: { nameZh: '月球', nameEn: 'Moon' },
};

const NASA_ODOMETER_SOURCE = {
  label: 'NASA/JPL · 2026-10-12 里程纪录报道',
  url: 'https://science.nasa.gov/blogs/perseverance-mars-rover/2026/10/12/nasas-perseverance-sets-off-world-record-for-total-distance-driven/',
};

const CNSA_SOURCE = {
  label: 'CNSA · 中国国家航天局',
  url: 'https://www.cnsa.gov.cn/english/',
};

export const SURFACE_SITES: readonly SurfaceSite[] = [
  {
    id: 'mars-gale',
    bodyId: 'mars',
    nameZh: '盖尔陨石坑 · 布拉德伯里着陆点',
    nameEn: 'Gale Crater · Bradbury Landing',
    latDeg: -4.5895,
    lonDeg: 137.4417,
    landingDate: '2012-08-06',
    coordinateNote: 'NASA/JPL 公布的着陆区坐标，四舍五入到约 0.01°（火星表面约 0.6 km）。',
    assets: [
      {
        missionId: 'curiosity',
        kind: 'rover',
        odometer: {
          km: 38.07,
          asOf: '2026-10-11',
          sourceLabel: NASA_ODOMETER_SOURCE.label,
          sourceUrl: NASA_ODOMETER_SOURCE.url,
          note: '累计行驶距离，不是与着陆点的直线距离。',
        },
        scene: 'gale',
      },
    ],
    sources: [
      { label: 'NASA Science · Curiosity', url: 'https://science.nasa.gov/mission/msl-curiosity/' },
      NASA_ODOMETER_SOURCE,
    ],
  },
  {
    id: 'mars-jezero',
    bodyId: 'mars',
    nameZh: '耶泽罗陨石坑 · 奥克塔维亚·E·巴特勒着陆点',
    nameEn: 'Jezero Crater · Octavia E. Butler Landing',
    latDeg: 18.4447,
    lonDeg: 77.4508,
    landingDate: '2021-02-18',
    coordinateNote: 'NASA/JPL 公布的着陆区坐标，四舍五入到约 0.01°（火星表面约 0.6 km）。',
    assets: [
      {
        missionId: 'perseverance',
        kind: 'rover',
        odometer: {
          km: 45.22,
          asOf: '2026-10-11',
          sourceLabel: NASA_ODOMETER_SOURCE.label,
          sourceUrl: NASA_ODOMETER_SOURCE.url,
          note: '累计行驶距离，不是与着陆点的直线距离。',
        },
        scene: 'jezero',
      },
    ],
    sources: [
      { label: 'NASA Science · Perseverance', url: 'https://science.nasa.gov/mission/mars-2020-perseverance/' },
      NASA_ODOMETER_SOURCE,
    ],
  },
  {
    id: 'moon-imbrium',
    bodyId: 'moon',
    nameZh: '雨海 · 虹湾',
    nameEn: 'Mare Imbrium · Sinus Iridum',
    latDeg: 44.126,
    lonDeg: -19.5014,
    landingDate: '2013-12-14',
    coordinateNote: 'CNSA 公开的嫦娥三号着陆点坐标（约 44.12°N, 19.51°W）。',
    assets: [{ missionId: 'change-3', kind: 'lander' }],
    sources: [CNSA_SOURCE],
  },
  {
    id: 'moon-von-karman',
    bodyId: 'moon',
    nameZh: '冯·卡门陨石坑 · 嫦娥四号着陆区',
    nameEn: 'Von Kármán Crater · Chang’e 4 Landing Site',
    latDeg: -45.4446,
    lonDeg: 177.5991,
    elevationM: -5935,
    landingDate: '2019-01-03',
    coordinateNote: '中方精确定位结果：东经 177.5991°、南纬 45.4446°，高程 −5935 m。',
    assets: [
      { missionId: 'change-4', kind: 'lander' },
      {
        missionId: 'yutu-2',
        kind: 'rover',
        odometer: {
          km: 1.69,
          asOf: '2025-12',
          sourceLabel: 'CNSA 公开数据（2025-12 公开报道口径）',
          sourceUrl: CNSA_SOURCE.url,
          note: '累计行驶距离；玉兔二号与嫦娥四号同址着陆，图中使用同一着陆点图钉。',
        },
      },
    ],
    sources: [
      CNSA_SOURCE,
      { label: 'CNSA · Chang’e 4 月背着陆任务', url: 'https://www.cnsa.gov.cn/english/' },
    ],
  },
];

export const SURFACE_SITE_BY_ID: Readonly<Record<string, SurfaceSite>> = Object.fromEntries(
  SURFACE_SITES.map((site) => [site.id, site]),
);

export function sitesForBody(bodyId: SurfaceBodyId): SurfaceSite[] {
  return SURFACE_SITES.filter((site) => site.bodyId === bodyId);
}

export interface SurfaceAssetRef {
  site: SurfaceSite;
  asset: SurfaceSiteAsset;
}

export function surfaceAssetForMission(missionId: string): SurfaceAssetRef | null {
  for (const site of SURFACE_SITES) {
    const asset = site.assets.find((a) => a.missionId === missionId);
    if (asset) return { site, asset };
  }
  return null;
}

export function siteForMission(missionId: string): SurfaceSite | null {
  return surfaceAssetForMission(missionId)?.site ?? null;
}

/** Landing body for a mission, if it is a catalogued surface asset. */
export function surfaceBodyForMission(missionId: string): SurfaceBodyId | null {
  return siteForMission(missionId)?.bodyId ?? null;
}

/** System id used by the orbit map for a surface body ("earth" = 地月系). */
export function surfaceSystemId(bodyId: SurfaceBodyId): 'earth' | 'mars' {
  return bodyId === 'moon' ? 'earth' : 'mars';
}

/** Primary mission used when a site pin is opened without a specific asset choice. */
export function primaryAsset(site: SurfaceSite): SurfaceSiteAsset {
  return site.assets.find((a) => a.scene) ?? site.assets[0];
}

/** Equirectangular map position in 0..1, origin top-left, east-positive longitudes. */
export function siteMapPosition(site: Pick<SurfaceSite, 'latDeg' | 'lonDeg'>): { u: number; v: number } {
  const u = ((((site.lonDeg + 180) % 360) + 360) % 360) / 360;
  const v = (90 - site.latDeg) / 180;
  return { u, v };
}
