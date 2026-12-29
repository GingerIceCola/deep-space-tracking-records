import type { BodyDef } from './schema';

/** JPL Horizons target IDs for the major bodies, heliocentric (CENTER='500@10'). */
export const BODY_COMMANDS: Record<string, string> = {
  mercury: '199',
  venus: '299',
  earth: '399',
  moon: '301',
  mars: '499',
  jupiter: '599',
  saturn: '699',
  uranus: '799',
  neptune: '899',
  pluto: '999',
};

export const BODIES: BodyDef[] = [
  { id: 'sun', nameZh: '太阳', nameEn: 'Sun', kind: 'star', color: '#ffb454', markerSize: 1.55 },
  {
    id: 'mercury',
    nameZh: '水星',
    nameEn: 'Mercury',
    kind: 'planet',
    color: '#b3aca2',
    markerSize: 0.72,
    orbit: { a: 0.38709893, e: 0.20563069, i: 7.00487, om: 48.33167, wbar: 77.45645 },
  },
  {
    id: 'venus',
    nameZh: '金星',
    nameEn: 'Venus',
    kind: 'planet',
    color: '#e8c98a',
    markerSize: 0.86,
    orbit: { a: 0.72333199, e: 0.00677323, i: 3.39471, om: 76.68069, wbar: 131.53298 },
  },
  {
    id: 'earth',
    nameZh: '地球',
    nameEn: 'Earth',
    kind: 'planet',
    color: '#6fb6ff',
    markerSize: 1.0,
    orbit: { a: 1.00000011, e: 0.01671022, i: 0.00005, om: -11.26064, wbar: 102.94719 },
  },
  { id: 'moon', nameZh: '月球', nameEn: 'Moon', kind: 'moon', color: '#cfd6df', markerSize: 0.55 },
  {
    id: 'mars',
    nameZh: '火星',
    nameEn: 'Mars',
    kind: 'planet',
    color: '#ff8a6a',
    markerSize: 0.82,
    orbit: { a: 1.52366231, e: 0.09341233, i: 1.85061, om: 49.57854, wbar: 336.04084 },
  },
  {
    id: 'jupiter',
    nameZh: '木星',
    nameEn: 'Jupiter',
    kind: 'planet',
    color: '#d9b48a',
    markerSize: 1.05,
    orbit: { a: 5.20336301, e: 0.04839266, i: 1.3053, om: 100.55615, wbar: 14.75385 },
  },
  {
    id: 'saturn',
    nameZh: '土星',
    nameEn: 'Saturn',
    kind: 'planet',
    color: '#e4cf9a',
    markerSize: 0.98,
    orbit: { a: 9.53707032, e: 0.0541506, i: 2.48446, om: 113.71504, wbar: 92.43194 },
  },
  {
    id: 'uranus',
    nameZh: '天王星',
    nameEn: 'Uranus',
    kind: 'planet',
    color: '#9fd8de',
    markerSize: 0.86,
    orbit: { a: 19.19126393, e: 0.04716771, i: 0.76986, om: 74.22988, wbar: 170.96424 },
  },
  {
    id: 'neptune',
    nameZh: '海王星',
    nameEn: 'Neptune',
    kind: 'planet',
    color: '#7c9cf5',
    markerSize: 0.86,
    orbit: { a: 30.06896348, e: 0.00858587, i: 1.76917, om: 131.72169, wbar: 44.97135 },
  },
  {
    id: 'pluto',
    nameZh: '冥王星',
    nameEn: 'Pluto',
    kind: 'dwarf',
    color: '#bfb7ad',
    markerSize: 0.62,
    orbit: { a: 39.48168677, e: 0.24880766, i: 17.14175, om: 110.30347, wbar: 224.06676 },
  },
];

export const BODY_MAP: Record<string, BodyDef> = Object.fromEntries(BODIES.map((b) => [b.id, b]));

export const ATTRIBUTION = {
  data: 'NASA/JPL-Caltech · Horizons System',
  text:
    '探测器、太阳、行星与月球的位置来自 NASA/JPL-Caltech 的 JPL Horizons System（ssd.jpl.nasa.gov/horizons）。' +
    '行星参考轨道依据公开的 J2000 平均轨道根数绘制；历史轨迹为公开星历的抽样。',
  disclaimer:
    '本站展示的是基于公开星历或明确标注的近似轨道推算的位置，并非实时遥测；未来 30 天的位置是预测值。' +
    '天体大小由真实半径派生（视觉模式经平方根压缩，真实大小模式按 1:1 半径比），探测器尺寸经过放大；近似轨道以虚线图标与“近似”标记；压缩视图只改变画面比例，所有距离读数始终为真实值。',
} as const;

/** 日心系视图中省略月球（它离地球太近，会与地球标记重叠）；地月系视图单独显示。 */
export const SOLAR_BODY_FILTER = (id: string): boolean => id !== 'moon';
export const EARTH_MOON_BODIES = ['earth', 'moon'] as const;
