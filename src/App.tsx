import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import AboutModal from './components/AboutModal';
import MissionDetail from './components/MissionDetail';
import MissionList from './components/MissionList';
import SceneToolbar from './components/SceneToolbar';
import SystemBackBar from './components/SystemBackBar';
import TimeBar from './components/TimeBar';
import TopBar from './components/TopBar';
import { useClock, useEffectiveTime } from './hooks/useClock';
import { useLocalTracks } from './hooks/useLocalTracks';
import { useSunLight } from './hooks/useSunLight';
import { useTracks } from './hooks/useTracks';
import { useUrlSync } from './hooks/useUrlSync';
import { AU_KM, EARTH_MOON_VIEW_RADIUS_KM, clamp, seriesCoverage } from './lib/astro';
import { ALL_CATEGORIES } from './lib/catalogMeta';
import { loadSiteData, type SiteData } from './lib/data';
import { formatDate, formatKm, formatRelativeAge } from './lib/format';
import { probeModelForOrbit, probeModelSupportsFrame } from './lib/probeModels';
import { resolveMissionRoute, type MissionRoute } from './lib/missionRoute';
import {
  computeSnapshot,
  filterMissions,
  isProbeInSolarView,
  sortMissions,
  type ProbeSnapshot,
} from './lib/scene';
import { surfaceAssetForMission } from './lib/surfaceSites';
import MapStage from './views/MapStage';
import { useAppStore } from './store/useAppStore';

const SurfaceScene = lazy(() => import('./views/SurfaceScene'));

const HOUR_MS = 3_600_000;

/** State patch for "click a probe → enter its system + select it". */
function buildRoutePatch(
  route: MissionRoute,
  s: ReturnType<typeof useAppStore.getState>,
  probe: ProbeSnapshot | undefined,
  opts: { keepList: boolean; resetFilters: boolean },
): Partial<ReturnType<typeof useAppStore.getState>> {
  const base = {
    selectedId: route.id,
    inspectRequest: null,
    listOpen: opts.keepList,
  };
  const currentSystem = s.frame === 'earthMoon' ? 'earth' : s.systemId;
  if (route.systemId === 'earth') {
    const entering = currentSystem !== 'earth';
    return {
      ...base,
      frame: 'earthMoon',
      systemId: null,
      moonId: null,
      mapBodyId: route.mapBodyId,
      ...(entering
        ? {
            preset: 'full',
            bodyFilter: 'earth',
            ...(opts.resetFilters ? { category: 'all' as const, query: '' } : {}),
          }
        : {}),
    };
  }
  if (route.systemId) {
    const entering = currentSystem !== route.systemId;
    return {
      ...base,
      frame: 'solar',
      systemId: route.systemId,
      moonId: null,
      mapBodyId: route.mapBodyId,
      ...(entering
        ? {
            preset: 'full',
            bodyFilter: route.systemId,
            ...(opts.resetFilters ? { category: 'all' as const, query: '' } : {}),
          }
        : {}),
    };
  }
  // Heliocentric / LIS / interplanetary: stay (or return) to the solar overview.
  const nextPreset =
    s.preset === 'inner' && probe?.available && probe.distSunKm / AU_KM > 2.3 ? 'full' : s.preset;
  return {
    ...base,
    frame: 'solar',
    systemId: null,
    moonId: null,
    mapBodyId: null,
    bodyFilter: null,
    ...(nextPreset !== s.preset ? { preset: nextPreset } : {}),
  };
}

export default function App() {
  const [data, setData] = useState<SiteData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    setError(null);
    loadSiteData(attempt > 0)
      .then((d) => {
        if (alive) setData(d);
      })
      .catch((e: unknown) => {
        if (alive) setError(e instanceof Error ? e.message : String(e));
      });
    return () => {
      alive = false;
    };
  }, [attempt]);

  if (!data) {
    return (
      <div className="boot">
        <div className="boot-inner">
          <div className="boot-mark" aria-hidden="true">
            <span />
          </div>
          <span className="eyebrow">DSTR</span>
          <h1>Deep Space Tracking &amp; Records</h1>
          {error ? (
            <>
              <p className="boot-error" role="alert">
                星历数据载入失败：{error}
              </p>
              <p className="boot-hint">
                如果你在本地运行，请先执行 <code>npm run data:snapshot</code> 生成数据；线上版本请稍后重试。
              </p>
              <button type="button" className="btn-primary" onClick={() => setAttempt((n) => n + 1)}>
                重新载入
              </button>
            </>
          ) : (
            <p className="boot-text">正在载入公开星历，定位现役探测器…</p>
          )}
        </div>
      </div>
    );
  }

  return <Site data={data} />;
}

function Site({ data }: { data: SiteData }) {
  const { manifest, snapshot } = data;
  const windowRange = manifest.window;

  useUrlSync();
  useSunLight();
  useClock(windowRange);
  const time = useEffectiveTime(windowRange);
  const nowMs = Date.now();

  const view = useAppStore((s) => s.view);
  const frame = useAppStore((s) => s.frame);
  const preset = useAppStore((s) => s.preset);
  const scaleMode = useAppStore((s) => s.scaleMode);
  const sizeMode = useAppStore((s) => s.sizeMode);
  const bodyFilter = useAppStore((s) => s.bodyFilter);
  const systemId = useAppStore((s) => s.systemId);
  const moonId = useAppStore((s) => s.moonId);
  const mapBodyId = useAppStore((s) => s.mapBodyId);
  const sceneMissionId = useAppStore((s) => s.sceneMissionId);
  const selectedId = useAppStore((s) => s.selectedId);
  const hoverId = useAppStore((s) => s.hoverId);
  const category = useAppStore((s) => s.category);
  const query = useAppStore((s) => s.query);
  const sort = useAppStore((s) => s.sort);
  const showAllTracks = useAppStore((s) => s.showAllTracks);
  const showLabels = useAppStore((s) => s.showLabels);
  const followSelected = useAppStore((s) => s.followSelected);
  const aboutOpen = useAppStore((s) => s.aboutOpen);
  const listOpen = useAppStore((s) => s.listOpen);
  const isLive = useAppStore((s) => s.isLive);
  const inspecting = useAppStore((s) => s.inspecting);
  const requestInspect = useAppStore((s) => s.requestInspect);

  const setView = useAppStore((s) => s.setView);
  const setFrame = useAppStore((s) => s.setFrame);
  const setScaleMode = useAppStore((s) => s.setScaleMode);
  const setCategory = useAppStore((s) => s.setCategory);
  const setQuery = useAppStore((s) => s.setQuery);
  const setSort = useAppStore((s) => s.setSort);
  const selectMission = useAppStore((s) => s.selectMission);
  const hoverMission = useAppStore((s) => s.hoverMission);
  const setAboutOpen = useAppStore((s) => s.setAboutOpen);

  // Normalise state from a shared URL or an older snapshot once the data is in.
  useEffect(() => {
    const s = useAppStore.getState();
    const validSelection = s.selectedId && manifest.missions.some((m) => m.id === s.selectedId);
    const patch: Record<string, unknown> = {};
    if (s.selectedId && !validSelection) {
      patch.selectedId = null;
      patch.inspectRequest = null;
    }
    if (!s.isLive) {
      const clamped = clamp(s.time, windowRange.start, windowRange.end);
      if (clamped !== s.time) patch.time = clamped;
    }
    if (Object.keys(patch).length) useAppStore.setState(patch);
  }, [manifest, windowRange]);

  const snapshotState = useMemo(
    () => computeSnapshot(manifest, snapshot, time),
    [manifest, snapshot, time],
  );

  // Shared links can carry only `sel=…` (or a stale system); once data is ready,
  // normalize the drill-down level to the probe's current planetary system and
  // surface map. Runs once so later user navigation is never overridden.
  const routeNormalizedRef = useRef(false);
  useEffect(() => {
    if (routeNormalizedRef.current) return;
    routeNormalizedRef.current = true;
    const s = useAppStore.getState();
    if (!s.selectedId || !manifest.missions.some((m) => m.id === s.selectedId)) return;
    const route = resolveMissionRoute(s.selectedId, snapshotState);
    const probe = snapshotState.byId[s.selectedId];
    const keepList = s.view === '2d' && route.mapBodyId ? false : s.listOpen;
    useAppStore.setState(
      buildRoutePatch(route, s, probe, { keepList, resetFilters: false }),
    );
  }, [manifest, snapshotState]);

  const filteredMissions = useMemo(
    () =>
      sortMissions(
        filterMissions(manifest.missions, category, query, bodyFilter),
        snapshotState.byId,
        sort,
      ),
    [manifest, category, query, bodyFilter, sort, snapshotState.byId],
  );
  const matchIds = useMemo(() => new Set(filteredMissions.map((m) => m.id)), [filteredMissions]);

  const tracks = useTracks(manifest, selectedId, frame, showAllTracks);
  const localTracks = useLocalTracks(systemId, snapshotState);

  const selectedMission = selectedId ? manifest.missions.find((m) => m.id === selectedId) ?? null : null;
  const selectedProbe = selectedId ? snapshotState.byId[selectedId] : null;
  const selectedSeries = selectedId ? snapshot.probes[selectedId] : undefined;
  const coverage = selectedSeries ? seriesCoverage(selectedSeries, snapshot.times) : null;
  const selectedTrack = selectedId
    ? frame === 'earthMoon'
      ? tracks.geo[selectedId]
      : tracks.helio[selectedId]
    : undefined;
  const twinMission = selectedMission?.twin
    ? manifest.missions.find((m) => m.id === selectedMission.twin) ?? null
    : null;

  const updatedMs = Date.parse(manifest.updatedAt);
  const expired = nowMs > windowRange.end;
  const staleByWindow = expired;
  const staleByAge = nowMs - updatedMs > 24 * HOUR_MS;
  const staleMessage = staleByWindow
    ? `真实时间已超出星历窗口（截至 ${formatDate(windowRange.end)} 北京时间），画面暂时停在窗口末端；下一次自动更新后即可恢复。`
    : staleByAge
      ? `星历快照生成于 ${formatRelativeAge(manifest.updatedAt, nowMs)}，可能已过期，请等待自动更新。`
      : null;

  const routeMission = useCallback(
    (id: string) => {
      const s = useAppStore.getState();
      const narrow = typeof window !== 'undefined' && window.innerWidth <= 940;
      const route = resolveMissionRoute(id, snapshotState);
      const closeListForMap = s.view === '2d' && route.mapBodyId !== null;
      const keepList = narrow || closeListForMap ? false : s.listOpen;
      const probe = snapshotState.byId[id];
      useAppStore.setState(buildRoutePatch(route, s, probe, { keepList, resetFilters: true }));
    },
    [snapshotState],
  );
  const handleSelect = useCallback(
    (id: string | null) => {
      if (!id) {
        selectMission(null);
        return;
      }
      routeMission(id);
    },
    [routeMission, selectMission],
  );
  const handleHover = useCallback(
    (id: string | null) => {
      hoverMission(id);
    },
    [hoverMission],
  );
  const handleEnterEarthMoon = useCallback(() => {
    setFrame('earthMoon');
  }, [setFrame]);

  const handlePick = useCallback(
    (id: string) => {
      routeMission(id);
    },
    [routeMission],
  );

  const handleClearFilters = useCallback(() => {
    setCategory(ALL_CATEGORIES);
    setQuery('');
    setSort('distance');
    useAppStore.getState().setBodyFilter(null);
  }, [setCategory, setQuery, setSort]);

  const closeAbout = useCallback(() => setAboutOpen(false), [setAboutOpen]);
  const openAbout = useCallback(() => setAboutOpen(true), [setAboutOpen]);
  const switchTo2D = useCallback(() => setView('2d'), [setView]);

  const helioAU = selectedProbe && selectedProbe.available ? selectedProbe.distSunKm / AU_KM : 0;
  const outsideEarthMoon =
    frame === 'earthMoon' && !!selectedProbe?.available && selectedProbe.distEarthKm > EARTH_MOON_VIEW_RADIUS_KM * 1.02;
  const outsideInner = frame === 'solar' && preset === 'inner' && !!selectedProbe?.available && helioAU > 2.3;
  // True-distance full view fits the planets (to Pluto); distant probes leave the frame.
  const outsideFull =
    frame === 'solar' &&
    preset === 'full' &&
    !!selectedProbe?.available &&
    !isProbeInSolarView(helioAU, preset, scaleMode, snapshot);

  const handleShowInView = useCallback(() => {
    if (outsideFull) {
      setScaleMode('compressed');
      return;
    }
    useAppStore.setState({ frame: 'solar', preset: 'full' });
  }, [outsideFull, setScaleMode]);

  const show3dNotice =
    view === '3d' &&
    !systemId &&
    !moonId &&
    !!selectedMission &&
    !!selectedProbe?.available &&
    (outsideEarthMoon || outsideInner || outsideFull) &&
    !followSelected;

  const selectedSurfaceRef = selectedMission ? surfaceAssetForMission(selectedMission.id) : null;
  const selectedModel = selectedMission ? probeModelForOrbit(selectedMission.id) : null;
  const selectedModelInFrame = selectedModel ? probeModelSupportsFrame(selectedModel, frame) : false;
  const canInspectModel = Boolean(
    view === '3d' &&
      selectedMission &&
      !selectedSurfaceRef &&
      selectedProbe?.available &&
      !outsideEarthMoon &&
      !outsideInner &&
      selectedModel &&
      selectedModelInFrame,
  );
  // Moon-only models stay as glyphs in the solar view; offer the one-click frame switch instead.
  const modelNeedsEarthMoon = Boolean(
    view === '3d' &&
      selectedMission &&
      !selectedSurfaceRef &&
      selectedProbe?.available &&
      selectedModel &&
      !selectedModelInFrame &&
      frame !== 'earthMoon' &&
      probeModelSupportsFrame(selectedModel, 'earthMoon'),
  );
  const handleInspectModel = useCallback(() => {
    if (selectedId) requestInspect(selectedId);
  }, [requestInspect, selectedId]);
  const handleSwitchEarthMoon = useCallback(() => setFrame('earthMoon'), [setFrame]);
  const handleEnterSurface = useCallback(() => {
    if (selectedId) useAppStore.getState().openSurfaceScene(selectedId);
  }, [selectedId]);
  const handleShowSurfaceMap = useCallback(() => {
    setView('2d');
  }, [setView]);
  const closeSurfaceScene = useAppStore((s) => s.closeSurfaceScene);
  const handleCloseSurfaceScene = useCallback(() => closeSurfaceScene(), [closeSurfaceScene]);

  // Restore keyboard focus to the surface trigger when the full-screen scene closes.
  const hadSceneRef = useRef(false);
  useEffect(() => {
    if (sceneMissionId) {
      hadSceneRef.current = true;
      return;
    }
    if (!hadSceneRef.current) return;
    hadSceneRef.current = false;
    window.requestAnimationFrame(() => {
      document
        .querySelector<HTMLButtonElement>('.detail-model-btn, .detail-surface-map-btn')
        ?.focus({ preventScroll: true });
    });
  }, [sceneMissionId]);

  if (sceneMissionId) {
    return (
      <Suspense
        fallback={
          <div className="surface-scene is-loading" role="status" aria-live="polite">
            <div className="scene-loading">
              <span className="scene-loading-orbit" aria-hidden="true" />
              <span>正在载入火星地表场景…</span>
            </div>
          </div>
        }
      >
        <SurfaceScene manifest={manifest} missionId={sceneMissionId} onClose={handleCloseSurfaceScene} />
      </Suspense>
    );
  }

  return (
    <div
      className={`app view-${view} ${selectedMission ? 'has-detail' : ''} ${listOpen ? 'has-list' : ''} ${frame === 'earthMoon' ? 'frame-earth-moon' : 'frame-solar'} ${inspecting ? 'is-inspecting' : ''}`}
    >
      <TopBar missionCount={manifest.missions.length} />
      <div className="sr-only" role="status" aria-live="polite">
        {selectedMission
          ? `${selectedMission.nameZh} 已选中${selectedMission.orbitMode === 'approx' ? '，近似轨道' : ''}${
              selectedProbe?.available ? `，距地球 ${formatKm(selectedProbe.distEarthKm)}` : '，该时刻无星历'
            }`
          : ''}
      </div>
      <div className="workspace">
        <MissionList
          missions={filteredMissions}
          allMissions={manifest.missions}
          byId={snapshotState.byId}
          statusChecked={manifest.statusChecked}
          onPick={handlePick}
          onClearFilters={handleClearFilters}
        />

        <main className="stage">
          <SceneToolbar />
          <div className="map-frame">
            <SystemBackBar />
            <MapStage
              view={view}
              manifest={manifest}
              snapshot={snapshot}
              time={time}
              state={snapshotState}
              selectedId={selectedId}
              hoverId={hoverId}
              category={category}
              matchIds={matchIds}
              frame={frame}
              preset={preset}
              scaleMode={scaleMode}
              sizeMode={sizeMode}
              showAllTracks={showAllTracks}
              showLabels={showLabels}
              tracks={tracks}
              localTracks={localTracks}
              onSelect={handleSelect}
              onHover={handleHover}
              onEnterEarthMoon={handleEnterEarthMoon}
              onSwitchTo2D={switchTo2D}
            />
            {show3dNotice && selectedMission && (
              <div className="out-of-view-float" role="status">
                <span>{selectedMission.labelZh ?? selectedMission.nameZh} 在当前 3D 视野之外</span>
                <button type="button" className="link-btn" onClick={handleShowInView}>
                  {outsideEarthMoon ? '切到太阳系全景' : outsideFull ? '切到压缩距离' : '查看太阳系全景'}
                </button>
              </div>
            )}
          </div>
          <TimeBar windowRange={windowRange} time={time} nowMs={nowMs} expired={expired} staleMessage={staleMessage} />
        </main>

        {selectedMission && (
          <MissionDetail
            key={selectedMission.id}
            mission={selectedMission}
            probe={selectedProbe}
            coverage={coverage}
            trackNote={selectedTrack?.note}
            twinMission={twinMission}
            time={time}
            isLive={isLive}
            expired={expired}
            frame={frame}
            preset={preset}
            viewMode={view}
            canInspectModel={canInspectModel}
            modelNeedsEarthMoon={modelNeedsEarthMoon}
            inspecting={inspecting}
            onPickTwin={handlePick}
            onShowInView={handleShowInView}
            onInspectModel={handleInspectModel}
            onSwitchEarthMoon={handleSwitchEarthMoon}
            onEnterSurface={selectedSurfaceRef?.asset.scene ? handleEnterSurface : undefined}
            onShowSurfaceMap={selectedSurfaceRef ? handleShowSurfaceMap : undefined}
            onOpenAbout={openAbout}
          />
        )}
      </div>

      <AboutModal open={aboutOpen} manifest={manifest} onClose={closeAbout} />
    </div>
  );
}
