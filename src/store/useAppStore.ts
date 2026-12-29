import { create } from 'zustand';
import { CATEGORY_ORDER } from '../lib/catalogMeta';
import type { FrameKind, PresetKind, ScaleMode, SizeMode, SortMode } from '../lib/scene';
import { bodySystemId, isKnownBodyFilter, isPlanetSystemId } from '../lib/bodySystems';
import { SATELLITE_BY_ID } from '../lib/satellites';
import type { MissionCategory } from '../lib/schema';
import { surfaceAssetForMission, type SurfaceBodyId } from '../lib/surfaceSites';

export type ViewMode = '2d' | '3d';
export type CategoryFilter = MissionCategory | 'all';

export interface InspectRequest {
  id: string;
  nonce: number;
}

export interface AppState {
  view: ViewMode;
  frame: FrameKind;
  preset: PresetKind;
  scaleMode: ScaleMode;
  sizeMode: SizeMode;
  /** Planetary system selected by clicking a body in the map (null = all). */
  bodyFilter: string | null;
  /** Planet/dwarf system currently open in the star-map drill-down (null outside). */
  systemId: string | null;
  /** Satellite currently zoomed in; its parent system stays open. */
  moonId: string | null;
  /**
   * 2D surface-map sublevel: 'mars' (火星全球图) or 'moon' (月面全球图).
   * Selecting a surface mission enters it automatically; the Moon drill-down
   * can also open it without a selection. Ignored in 3D.
   */
  mapBodyId: SurfaceBodyId | null;
  /** Full-screen Mars surface scene opened from a rover's surface card. */
  sceneMissionId: string | null;
  selectedId: string | null;
  hoverId: string | null;
  category: CategoryFilter;
  query: string;
  sort: SortMode;
  showAllTracks: boolean;
  time: number;
  isLive: boolean;
  playing: boolean;
  /** simulated days per real second while playing */
  playSpeed: number;
  showLabels: boolean;
  followSelected: boolean;
  aboutOpen: boolean;
  listOpen: boolean;
  /** Transient request from the detail panel to enter (or leave) the 3D model close-up. */
  inspectRequest: InspectRequest | null;
  /** True while Solar3D is showing a model close-up; lets the mobile sheet step aside. */
  inspecting: boolean;

  setView: (view: ViewMode) => void;
  setFrame: (frame: FrameKind) => void;
  setPreset: (preset: PresetKind) => void;
  setScaleMode: (mode: ScaleMode) => void;
  setSizeMode: (mode: SizeMode) => void;
  setBodyFilter: (bodyId: string | null) => void;
  focusBody: (bodyId: string) => void;
  /** Enter a planet's system view from a body click (Earth opens 地月系). */
  enterSystem: (bodyId: string) => void;
  /** Zoom to a satellite inside its parent system. */
  enterMoon: (moonId: string) => void;
  exitMoon: () => void;
  exitSystem: () => void;
  /** Drill from 地月系 into the Moon's 2D global surface map. */
  openMoonMap: () => void;
  /** Leave the 2D surface map sublevel; clears a selected surface mission. */
  exitSurfaceMap: () => void;
  openSurfaceScene: (missionId: string) => void;
  closeSurfaceScene: () => void;
  selectMission: (id: string | null) => void;
  hoverMission: (id: string | null) => void;
  setCategory: (category: CategoryFilter) => void;
  setQuery: (query: string) => void;
  setSort: (sort: SortMode) => void;
  setShowAllTracks: (show: boolean) => void;
  setTimeFromUser: (ms: number) => void;
  goLive: () => void;
  togglePlay: () => void;
  setPlaying: (playing: boolean) => void;
  setPlaySpeed: (speed: number) => void;
  setShowLabels: (show: boolean) => void;
  setFollowSelected: (follow: boolean) => void;
  setAboutOpen: (open: boolean) => void;
  setListOpen: (open: boolean) => void;
  requestInspect: (id: string) => void;
  clearInspectRequest: () => void;
  setInspecting: (inspecting: boolean) => void;
  /** Bumped by the brand button so both map views drop pan/zoom and return home. */
  resetNonce: number;
  resetView: () => void;
}

const CATEGORY_SET = new Set<string>(['all', ...CATEGORY_ORDER]);

function readInitialState(): Pick<
  AppState,
  | 'view'
  | 'frame'
  | 'preset'
  | 'scaleMode'
  | 'sizeMode'
  | 'bodyFilter'
  | 'systemId'
  | 'moonId'
  | 'mapBodyId'
  | 'sceneMissionId'
  | 'selectedId'
  | 'hoverId'
  | 'category'
  | 'query'
  | 'sort'
  | 'showAllTracks'
  | 'time'
  | 'isLive'
  | 'playing'
  | 'playSpeed'
  | 'showLabels'
  | 'followSelected'
  | 'aboutOpen'
  | 'listOpen'
> {
  const now = Date.now();
  const initial = {
    view: '2d' as ViewMode,
    frame: 'solar' as FrameKind,
    preset: 'full' as PresetKind,
    scaleMode: 'compressed' as ScaleMode,
    sizeMode: 'visual' as SizeMode,
    bodyFilter: null as string | null,
    systemId: null as string | null,
    moonId: null as string | null,
    mapBodyId: null as SurfaceBodyId | null,
    sceneMissionId: null as string | null,
    selectedId: null as string | null,
    hoverId: null as string | null,
    category: 'all' as CategoryFilter,
    query: '',
    sort: 'distance' as SortMode,
    showAllTracks: false,
    time: now,
    isLive: true,
    playing: false,
    playSpeed: 1,
    showLabels: true,
    followSelected: false,
    aboutOpen: false,
    listOpen: false,
  };
  if (typeof window === 'undefined') return initial;
  // Wide desktops start with the mission index open: the catalog is the map's
  // key, not a hidden drawer. Narrow desktops and phones keep the full-bleed
  // map and open the list (or bottom sheet) on demand.
  if (window.innerWidth >= 1180) initial.listOpen = true;
  const sp = new URLSearchParams(window.location.search);
  const view = sp.get('view');
  if (view === '2d' || view === '3d') initial.view = view;
  const frame = sp.get('frame');
  if (frame === 'solar' || frame === 'earthMoon') initial.frame = frame;
  const preset = sp.get('preset');
  if (preset === 'inner' || preset === 'full') initial.preset = preset;
  const scale = sp.get('scale');
  if (scale === 'compressed' || scale === 'true') initial.scaleMode = scale;
  const size = sp.get('size');
  if (size === 'visual' || size === 'real') initial.sizeMode = size;
  const body = sp.get('body');
  if (body && isKnownBodyFilter(body)) initial.bodyFilter = bodySystemId(body);
  const system = sp.get('system');
  if (system && system !== 'earth' && isPlanetSystemId(system)) {
    initial.frame = 'solar';
    initial.systemId = system;
    if (!initial.bodyFilter) initial.bodyFilter = system;
  }
  const moon = sp.get('moon');
  if (moon && SATELLITE_BY_ID[moon]) {
    const parent = SATELLITE_BY_ID[moon].parentId;
    initial.moonId = moon;
    if (parent === 'earth') {
      initial.frame = 'earthMoon';
      initial.systemId = null;
    } else if (isPlanetSystemId(parent)) {
      initial.frame = 'solar';
      initial.systemId = parent;
    }
    if (!initial.bodyFilter) initial.bodyFilter = bodySystemId(parent);
  }
  const sel = sp.get('sel');
  if (sel) initial.selectedId = sel;
  const map = sp.get('map');
  if (map === 'moon') {
    initial.frame = 'earthMoon';
    initial.systemId = null;
    initial.moonId = null;
    initial.mapBodyId = 'moon';
    initial.bodyFilter = 'earth';
  } else if (map === 'mars') {
    initial.frame = 'solar';
    initial.systemId = 'mars';
    initial.moonId = null;
    initial.mapBodyId = 'mars';
    initial.bodyFilter = 'mars';
  }
  const scene = sp.get('scene');
  if (scene) {
    const ref = surfaceAssetForMission(scene);
    if (ref?.asset.scene) {
      initial.sceneMissionId = scene;
      if (!initial.selectedId) initial.selectedId = scene;
    }
  }
  const cat = sp.get('cat');
  if (cat && CATEGORY_SET.has(cat)) initial.category = cat as CategoryFilter;
  const q = sp.get('q');
  if (q) initial.query = q.slice(0, 80);
  const sort = sp.get('sort');
  if (sort === 'distance' || sort === 'name' || sort === 'launch') initial.sort = sort;
  if (sp.get('tracks') === '1') initial.showAllTracks = true;
  const tRaw = sp.get('t');
  if (tRaw) {
    const t = Number(tRaw);
    if (Number.isFinite(t)) {
      initial.time = t;
      initial.isLive = false;
    }
  }
  return initial;
}

export const useAppStore = create<AppState>((set) => ({
  ...readInitialState(),
  inspectRequest: null,
  inspecting: false,
  resetNonce: 0,

  setView: (view) =>
    set(view === '2d' ? { view, inspecting: false, inspectRequest: null } : { view }),
  setFrame: (frame) => set({ frame, systemId: null, moonId: null, mapBodyId: null }),
  setPreset: (preset) => set({ preset, frame: 'solar', systemId: null, moonId: null, mapBodyId: null }),
  setScaleMode: (scaleMode) => set({ scaleMode }),
  setSizeMode: (sizeMode) => set({ sizeMode }),
  setBodyFilter: (bodyFilter) => set({ bodyFilter: bodyFilter ? bodySystemId(bodyFilter) : null }),
  focusBody: (bodyId) =>
    set((s) => {
      const system = bodySystemId(bodyId);
      const next = s.bodyFilter === system ? null : system;
      return next
        ? { bodyFilter: next, category: 'all', query: '', listOpen: true }
        : { bodyFilter: null };
    }),
  enterSystem: (bodyId) =>
    set(() => {
      if (bodyId === 'sun') {
        return { bodyFilter: 'sun', category: 'all' as CategoryFilter, query: '', listOpen: true };
      }
      if (!isPlanetSystemId(bodyId)) return {};
      const system = bodySystemId(bodyId);
      const base = {
        bodyFilter: system,
        category: 'all' as CategoryFilter,
        query: '',
        listOpen: true,
        moonId: null,
        mapBodyId: null,
        inspectRequest: null,
      };
      if (system === 'earth') {
        return { ...base, frame: 'earthMoon' as FrameKind, preset: 'full' as PresetKind, systemId: null };
      }
      return { ...base, frame: 'solar' as FrameKind, preset: 'full' as PresetKind, systemId: system };
    }),
  enterMoon: (moonId) =>
    set(() => {
      const sat = SATELLITE_BY_ID[moonId];
      if (!sat) return {};
      const parent = sat.parentId;
      if (!isPlanetSystemId(parent)) return {};
      const base = {
        bodyFilter: bodySystemId(parent),
        category: 'all' as CategoryFilter,
        query: '',
        listOpen: true,
        moonId,
        mapBodyId: null,
        inspectRequest: null,
      };
      if (parent === 'earth') {
        return { ...base, frame: 'earthMoon' as FrameKind, preset: 'full' as PresetKind, systemId: null };
      }
      return { ...base, frame: 'solar' as FrameKind, preset: 'full' as PresetKind, systemId: parent };
    }),
  exitMoon: () => set({ moonId: null }),
  exitSystem: () =>
    set((s) => {
      const focusedSystem = s.frame === 'earthMoon' ? 'earth' : s.systemId;
      const clearFilter = !!focusedSystem && s.bodyFilter === focusedSystem;
      return {
        systemId: null,
        moonId: null,
        mapBodyId: null,
        frame: 'solar' as FrameKind,
        bodyFilter: clearFilter ? null : s.bodyFilter,
        inspectRequest: null,
      };
    }),
  openMoonMap: () =>
    set(() => ({
      frame: 'earthMoon' as FrameKind,
      systemId: null,
      moonId: null,
      mapBodyId: 'moon' as SurfaceBodyId,
      bodyFilter: 'earth',
      category: 'all' as CategoryFilter,
      query: '',
      listOpen: false,
      inspectRequest: null,
    })),
  exitSurfaceMap: () =>
    set((s) => {
      const selected = s.selectedId ? surfaceAssetForMission(s.selectedId) : null;
      const clearSelected = Boolean(selected && selected.site.bodyId === s.mapBodyId);
      return {
        mapBodyId: null,
        ...(clearSelected ? { selectedId: null, inspectRequest: null } : {}),
      };
    }),
  openSurfaceScene: (missionId) =>
    set((s) => {
      const ref = surfaceAssetForMission(missionId);
      if (!ref?.asset.scene) return {};
      return { sceneMissionId: missionId, selectedId: missionId, inspectRequest: null };
    }),
  closeSurfaceScene: () => set({ sceneMissionId: null }),
  selectMission: (selectedId) =>
    set((s) => ({
      selectedId,
      listOpen: typeof window !== 'undefined' && window.innerWidth <= 940 ? false : s.listOpen,
      inspectRequest: null,
    })),
  hoverMission: (hoverId) => set({ hoverId }),
  setCategory: (category) => set({ category }),
  setQuery: (query) => set({ query }),
  setSort: (sort) => set({ sort }),
  setShowAllTracks: (showAllTracks) => set({ showAllTracks }),
  setTimeFromUser: (time) => set({ time, isLive: false, playing: false }),
  goLive: () => set({ time: Date.now(), isLive: true, playing: false }),
  togglePlay: () =>
    set((s) => {
      if (s.playing) return { playing: false };
      if (s.isLive) return { isLive: false, playing: true };
      return { playing: true };
    }),
  setPlaying: (playing) => set({ playing }),
  setPlaySpeed: (playSpeed) => set({ playSpeed }),
  setShowLabels: (showLabels) => set({ showLabels }),
  setFollowSelected: (followSelected) => set({ followSelected }),
  setAboutOpen: (aboutOpen) => set({ aboutOpen }),
  setListOpen: (listOpen) => set({ listOpen }),
  requestInspect: (id) =>
    set((s) => ({ inspectRequest: { id, nonce: (s.inspectRequest?.nonce ?? 0) + 1 } })),
  clearInspectRequest: () => set({ inspectRequest: null }),
  setInspecting: (inspecting) => set({ inspecting }),
  resetView: () =>
    set((s) => ({
      view: '2d',
      frame: 'solar',
      preset: 'full',
      scaleMode: 'compressed',
      sizeMode: 'visual',
      bodyFilter: null,
      systemId: null,
      moonId: null,
      mapBodyId: null,
      sceneMissionId: null,
      selectedId: null,
      hoverId: null,
      category: 'all',
      query: '',
      sort: 'distance',
      showAllTracks: false,
      showLabels: true,
      followSelected: false,
      aboutOpen: false,
      inspectRequest: null,
      inspecting: false,
      isLive: true,
      playing: false,
      time: Date.now(),
      resetNonce: s.resetNonce + 1,
    })),
}));
