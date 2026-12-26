import { memo, useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Line, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { DAY_MS, len, moonGeocentricRing, orbitPolyline, sub, toDisplayVec, type Vec3 } from '../lib/astro';
import { probeGlyphKind } from '../lib/catalogMeta';
import {
  PROBE_LAYER,
  probeAimDirection,
  probeModelFor,
  probeModelSupportsFrame,
  probeModelWorldBounds,
  probeShowcaseViewDir,
} from '../lib/probeModels';
import {
  buildFrameView,
  recentDisplayPaths,
  trackDisplaySamples,
  type FrameKind,
  type FrameView,
  type PresetKind,
  type ScaleMode,
  type SnapshotState,
} from '../lib/scene';
import type { Manifest, Mission, Snapshot, Track } from '../lib/schema';
import { useAppStore } from '../store/useAppStore';
import ProbeGlyph from './ProbeGlyph';
import { EarthMoonBodies, SolarBodies, useSolarTextures } from './solar/BodyMeshes';
import ProbeModels from './solar/ProbeModels';
import type { TrackMaps } from './Solar2D';

interface Props {
  manifest: Manifest;
  snapshot: Snapshot;
  time: number;
  state: SnapshotState;
  selectedId: string | null;
  hoverId: string | null;
  matchIds: Set<string>;
  frame: FrameKind;
  preset: PresetKind;
  scaleMode: ScaleMode;
  showAllTracks: boolean;
  showLabels: boolean;
  tracks: TrackMaps;
  onSelect: (id: string | null) => void;
  onHover: (id: string | null) => void;
  onEnterEarthMoon: () => void;
}

/** ecliptic (x, y, z) → three.js (x, z, y) with Y up. */
function toThree(p: Vec3): [number, number, number] {
  return [p[0], p[2], p[1]];
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function webglSupported(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl') || c.getContext('experimental-webgl'));
  } catch {
    return false;
  }
}

const ACCENT = '#d2a07f';
const TRAIL = '#a7b0ac';
const TRAIL_HOVER = '#d0c9bb';
const ORBIT = '#99a5a2';

function Starfield({ radius }: { radius: number }) {
  const layers = useMemo(() => {
    const rnd = mulberry32(0xc0ffee);
    const make = (count: number) => {
      const arr = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        const u = rnd() * 2 - 1;
        const phi = rnd() * Math.PI * 2;
        const s = Math.sqrt(Math.max(0, 1 - u * u));
        const r = radius * (1 + rnd() * 0.35);
        arr[i * 3] = Math.cos(phi) * s * r;
        arr[i * 3 + 1] = u * r;
        arr[i * 3 + 2] = Math.sin(phi) * s * r;
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(arr, 3));
      return g;
    };
    return [
      { geometry: make(860), color: '#cdd2cf', size: 1.05, opacity: 0.46 },
      { geometry: make(80), color: '#efe2c9', size: 1.7, opacity: 0.66 },
    ];
  }, [radius]);

  return (
    <>
      {layers.map((l, i) => (
        <points key={i} geometry={l.geometry} frustumCulled={false}>
          <pointsMaterial
            size={l.size}
            sizeAttenuation={false}
            color={l.color}
            transparent
            opacity={l.opacity}
            depthWrite={false}
          />
        </points>
      ))}
    </>
  );
}

/**
 * Two-pass render: planets, stars and tracks draw normally, then the depth
 * buffer is cleared and probe models draw on their own layer. Probes therefore
 * stay visible in front of their (heavily exaggerated) host planets — the same
 * guarantee the old DOM glyphs gave — while still depth-sorting against
 * themselves. R3F hands us the frame because of the positive render priority.
 */
function LayerRenderLoop() {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);

  useEffect(() => {
    gl.autoClear = false;
    gl.setClearColor(0x000000, 0);
  }, [gl]);

  useEffect(() => {
    // Lights need both layers so the probe pass is lit exactly like the main pass.
    scene.traverse((obj) => {
      if ((obj as THREE.Light).isLight) obj.layers.enable(PROBE_LAYER);
    });
  });

  useFrame(() => {
    gl.autoClear = false;
    gl.clear(true, true, true);
    camera.layers.set(0);
    gl.render(scene, camera);
    gl.clearDepth();
    camera.layers.set(PROBE_LAYER);
    gl.render(scene, camera);
    camera.layers.set(0);
  }, 1);

  return null;
}

/** Keeps the live PerspectiveCamera reachable from the DOM marker overlay. */
function CameraBridge({ cameraRef }: { cameraRef: { current: THREE.Camera | null } }) {
  const camera = useThree((s) => s.camera);
  useEffect(() => {
    cameraRef.current = camera;
    return () => {
      if (cameraRef.current === camera) cameraRef.current = null;
    };
  }, [camera, cameraRef]);
  return null;
}

interface HistoryLineProps {
  track: Track;
  frame: FrameKind;
  compressed: boolean;
  clipKey: number;
  color: string;
  opacity: number;
  width: number;
  approx?: boolean;
}

const HistoryTrackLine = memo(function HistoryTrackLine({
  track,
  frame,
  compressed,
  clipKey,
  color,
  opacity,
  width,
  approx = false,
}: HistoryLineProps) {
  const points = useMemo(() => {
    const timeLimit = clipKey === 0 ? Number.MAX_SAFE_INTEGER : clipKey;
    return trackDisplaySamples(track, frame, compressed, timeLimit).map((s) => toThree(s.pos));
  }, [track, frame, compressed, clipKey]);
  if (points.length < 2) return null;
  return (
    <Line
      points={points}
      color={color}
      lineWidth={width}
      transparent
      opacity={opacity}
      dashed={approx}
      dashSize={0.035}
      gapSize={0.045}
    />
  );
});

export interface InspectTarget {
  id: string;
  /** Probe position in three.js scene coordinates. */
  position: [number, number, number];
  /** World-space bounding radius of the selected model at its enlarged scale. */
  radius: number;
  /** Curated 3/4 view direction (target → camera) in world space. */
  offsetDir: [number, number, number];
}

interface RigProps {
  fitRadius: number;
  frame: FrameKind;
  preset: PresetKind;
  scaleMode: ScaleMode;
  resetNonce: number;
  follow: boolean;
  followTarget: Vec3 | null;
  controlsRef: RefObject<any>;
  inspect: InspectTarget | null;
}

function CameraRig({
  fitRadius,
  frame,
  preset,
  scaleMode,
  resetNonce,
  follow,
  followTarget,
  controlsRef,
  inspect,
}: RigProps) {
  const { camera, size } = useThree();
  const goal = useRef<{ pos: THREE.Vector3; target: THREE.Vector3; tolerance: number } | null>(null);
  const inspectRef = useRef<InspectTarget | null>(inspect);
  inspectRef.current = inspect;
  const inspectActive = inspect !== null;

  useEffect(() => {
    // While inspecting, resizes and fit-prop changes must not yank the camera back.
    if (inspectRef.current) return;
    const cam = camera as THREE.PerspectiveCamera;
    const aspect = Math.max(0.35, size.width / Math.max(1, size.height));
    const halfV = THREE.MathUtils.degToRad((cam.fov || 40) / 2);
    const halfH = Math.atan(Math.tan(halfV) * aspect);
    const dist = (fitRadius / Math.sin(Math.min(halfV, halfH))) * 1.04;
    const dir = new THREE.Vector3(0.44, 0.58, 0.76).normalize();
    const target = new THREE.Vector3(0, 0, 0);
    goal.current = {
      pos: target.clone().addScaledVector(dir, dist),
      target,
      tolerance: Math.max(fitRadius * 0.004, 1e-5),
    };
    cam.near = Math.max(1e-4, fitRadius * 0.002);
    cam.far = Math.max(1e5, fitRadius * 120);
    cam.updateProjectionMatrix();
  }, [fitRadius, frame, preset, scaleMode, resetNonce, size.width, size.height, camera, inspectActive]);

  useEffect(() => {
    if (!inspect) return;
    const cam = camera as THREE.PerspectiveCamera;
    const aspect = Math.max(0.35, size.width / Math.max(1, size.height));
    const halfV = THREE.MathUtils.degToRad((cam.fov || 40) / 2);
    const halfH = Math.atan(Math.tan(halfV) * aspect);
    const dist = (inspect.radius / Math.sin(Math.min(halfV, halfH))) * 1.14;

    // Curated 3/4 angle defined in the model's own frame, so dishes, sunshields
    // and heat shields face the viewer instead of presenting an edge or backside.
    const dir = new THREE.Vector3(...inspect.offsetDir);
    if (dir.lengthSq() < 1e-12) dir.set(0.44, 0.58, 0.76);
    dir.normalize();

    const target = new THREE.Vector3(...inspect.position);
    goal.current = {
      pos: target.clone().addScaledVector(dir, dist),
      target,
      tolerance: Math.max(dist * 0.012, 1e-5),
    };
    // Trigger only when the inspected probe (or viewport) changes, not every clock tick.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inspect?.id, camera, controlsRef, size.width, size.height]);

  useFrame((_, delta) => {
    const ctr = controlsRef.current;
    if (!ctr) return;
    const step = 1 - Math.exp(-Math.min(0.12, delta) * 5.5);

    if (goal.current) {
      camera.position.lerp(goal.current.pos, step);
      ctr.target.lerp(goal.current.target, step);
      const close =
        camera.position.distanceTo(goal.current.pos) < goal.current.tolerance &&
        ctr.target.distanceTo(goal.current.target) < goal.current.tolerance;
      if (close) {
        camera.position.copy(goal.current.pos);
        ctr.target.copy(goal.current.target);
        goal.current = null;
      }
      ctr.update();
      return;
    }

    const insp = inspectRef.current;
    if (insp) {
      // Keep a close-up locked on the probe while leaving OrbitControls free to orbit/zoom.
      const dest = new THREE.Vector3(...insp.position);
      const shift = dest.sub(ctr.target).multiplyScalar(step);
      if (shift.lengthSq() > 0) {
        ctr.target.add(shift);
        camera.position.add(shift);
        ctr.update();
      }
      return;
    }

    if (follow && followTarget) {
      const dest = new THREE.Vector3(...toThree(followTarget));
      const shift = dest.sub(ctr.target).multiplyScalar(step);
      if (shift.lengthSq() > 0) {
        ctr.target.add(shift);
        camera.position.add(shift);
        ctr.update();
      }
    }
  });
  return null;
}

interface SceneContentProps extends Omit<Props, 'frame' | 'preset' | 'scaleMode' | 'showLabels'> {
  view: FrameView;
  fitRadius: number;
  selectedId: string | null;
  hoverId: string | null;
  matchIds: Set<string>;
  frame: FrameKind;
  preset: PresetKind;
  scaleMode: ScaleMode;
  showAllTracks: boolean;
  tracks: TrackMaps;
  follow: boolean;
  followTarget: Vec3 | null;
  resetNonce: number;
  controlsRef: RefObject<any>;
  cameraRef: { current: THREE.Camera | null };
  inspectId: string | null;
  onModelReady: (missionId: string | null) => void;
}

function SceneContent(props: SceneContentProps) {
  const {
    manifest,
    snapshot,
    time,
    state,
    selectedId,
    hoverId,
    matchIds,
    frame,
    preset,
    scaleMode,
    showAllTracks,
    tracks,
    view,
    fitRadius,
    follow,
    followTarget,
    resetNonce,
    controlsRef,
    cameraRef,
    inspectId,
    onModelReady,
  } = props;
  const atEarthMoon = frame === 'earthMoon';
  const compressed = view.compressed;
  const { textures, ready: texturesReady } = useSolarTextures();

  const orbitLines = useMemo(
    () =>
      manifest.bodies
        .filter((b) => b.orbit)
        .map((b) => ({
          id: b.id,
          points: orbitPolyline(b.orbit!, 180).map((p) => toThree(toDisplayVec(p, compressed))),
        })),
    [manifest, compressed],
  );
  const moonOrbit = useMemo(
    () => (atEarthMoon ? moonGeocentricRing(snapshot).map(toThree) : []),
    [atEarthMoon, snapshot],
  );

  const probeItems = view.probes.filter(
    (item) => item.state.available && len(item.display) <= fitRadius * 1.04,
  );
  const inViewIds = new Set(probeItems.map((p) => p.state.mission.id));

  const earth = state.bodies.earth;
  const sunDirThree = useMemo(() => {
    if (!earth) return new THREE.Vector3(1, 0.4, 0.5).normalize();
    const [x, y, z] = toThree([-earth.pos[0], -earth.pos[1], -earth.pos[2]]);
    return new THREE.Vector3(x, y, z).normalize();
  }, [earth]);

  const clipKeyFor = (track: Track): number => {
    if (time >= track.end - 1.5 * DAY_MS) return 0;
    const bucket = 30 * 60 * 1000;
    return Math.floor(time / bucket) * bucket;
  };

  const historyItems: Array<{ track: Track; selected: boolean; approx: boolean }> = [];
  const pushHistory = (m: Mission, selected: boolean) => {
    // Lunar orbiters retrace the same ring hundreds of times; in the Earth–Moon
    // frame their multi-year history turns into a slab, so keep only recent paths.
    if (atEarthMoon && m.category === 'moon') return;
    const track = atEarthMoon ? tracks.geo[m.id] : tracks.helio[m.id];
    if (track) historyItems.push({ track, selected, approx: m.orbitMode === 'approx' });
  };
  if (showAllTracks) {
    for (const m of manifest.missions) {
      if (m.id === selectedId) continue;
      if (!matchIds.has(m.id)) continue;
      if (inViewIds.has(m.id)) pushHistory(m, false);
    }
  }
  const selectedMission = selectedId ? manifest.missions.find((m) => m.id === selectedId) : undefined;
  if (selectedMission) pushHistory(selectedMission, true);

  const recent = probeItems
    .map((item) => {
      const p = item.state;
      const id = p.mission.id;
      const isSel = id === selectedId;
      const isHover = id === hoverId;
      const isMatch = matchIds.has(id) || isSel || isHover;
      if (!isMatch) return null;
      const paths = recentDisplayPaths(snapshot, id, frame, compressed, time, item.display);
      return {
        id,
        approx: p.approx,
        selected: isSel,
        hovered: isHover,
        past: paths.past.map((s) => toThree(s.pos)),
        future: paths.future.map((s) => toThree(s.pos)),
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  const moonItem = view.bodies.find((b) => b.def.id === 'moon');
  const solarBodies = view.bodies
    .filter((b) => (atEarthMoon ? b.def.id === 'earth' || b.def.id === 'moon' : b.def.id !== 'moon'))
    .map((b) => ({ id: b.def.id, position: toThree(b.display) }));
  const sizeFactor = !compressed && preset === 'full' ? 0.5 : 1;

  const sunDirArr: [number, number, number] = [sunDirThree.x, sunDirThree.y, sunDirThree.z];

  const inspectSpec = inspectId ? probeModelFor(inspectId) : null;
  const inspectItem = inspectId ? probeItems.find((p) => p.state.mission.id === inspectId) : undefined;
  let inspect: InspectTarget | null = null;
  if (inspectId && inspectSpec && inspectItem) {
    const position = toThree(inspectItem.display);
    const aimDir = probeAimDirection(inspectSpec.aim, position, toThree(view.earthDisplay), sunDirArr, frame);
    inspect = {
      id: inspectId,
      position,
      radius: probeModelWorldBounds(fitRadius, inspectSpec, 'selected') * inspectSpec.closeup,
      offsetDir: probeShowcaseViewDir(inspectSpec, aimDir),
    };
  }

  return (
    <>
      <CameraBridge cameraRef={cameraRef} />
      <CameraRig
        fitRadius={fitRadius}
        frame={frame}
        preset={preset}
        scaleMode={scaleMode}
        resetNonce={resetNonce}
        follow={follow}
        followTarget={followTarget}
        controlsRef={controlsRef}
        inspect={inspect}
      />
      <OrbitControls
        ref={controlsRef as never}
        makeDefault
        enableDamping
        dampingFactor={0.08}
        rotateSpeed={0.68}
        zoomSpeed={0.9}
        panSpeed={0.8}
        minDistance={fitRadius * 0.06}
        maxDistance={fitRadius * 11}
      />

      <Starfield radius={fitRadius * 45} />

      {!atEarthMoon &&
        orbitLines.map((ring) => (
          <Line
            key={`orbit-${ring.id}`}
            points={ring.points}
            color={ORBIT}
            lineWidth={1}
            transparent
            opacity={ring.id === 'earth' ? 0.34 : 0.17}
          />
        ))}
      {atEarthMoon && moonOrbit.length > 2 && (
        <Line
          points={moonOrbit}
          color="#b9c2be"
          lineWidth={1}
          transparent
          opacity={0.28}
          dashed
          dashSize={fitRadius * 0.008}
          gapSize={fitRadius * 0.012}
        />
      )}

      {atEarthMoon ? (
        texturesReady && <EarthMoonBodies
          key="em"
          fitRadius={fitRadius}
          moonPosition={moonItem ? toThree(moonItem.display) : [0, 0, 0]}
          sunDir={sunDirArr}
          timeMs={time}
          textures={textures}
        />
      ) : (
        texturesReady && <SolarBodies
          key="solar"
          bodies={solarBodies}
          fitRadius={fitRadius}
          sizeFactor={sizeFactor}
          timeMs={time}
          textures={textures}
        />
      )}

      <ProbeModels
        item={selectedId ? probeItems.find((p) => p.state.mission.id === selectedId) ?? null : null}
        fitRadius={fitRadius}
        frame={frame}
        earthPosition={toThree(view.earthDisplay)}
        sunDirection={sunDirArr}
        onReady={onModelReady}
      />

      {historyItems.map((h) => (
        <HistoryTrackLine
          key={`hist-${h.track.id}`}
          track={h.track}
          frame={frame}
          compressed={compressed}
          clipKey={clipKeyFor(h.track)}
          color={h.selected ? ACCENT : TRAIL}
          opacity={h.approx ? (h.selected ? 0.5 : 0.2) : h.selected ? (atEarthMoon ? 0.045 : 0.36) : atEarthMoon ? 0.03 : 0.11}
          width={h.selected ? (atEarthMoon ? 1 : 1.3) : 1}
          approx={h.approx}
        />
      ))}

      {recent.map((r) => (
        <group key={`recent-${r.id}`}>
          {r.past.length > 1 && (
            <Line
              points={r.past}
              color={r.selected ? ACCENT : r.hovered ? TRAIL_HOVER : TRAIL}
              lineWidth={r.selected ? (r.approx ? 1.7 : 2) : r.hovered ? 1.5 : 1}
              transparent
              opacity={r.selected ? (r.approx ? 0.86 : 0.95) : r.hovered ? 0.62 : 0.3}
              dashed={r.approx}
              dashSize={fitRadius * 0.006}
              gapSize={fitRadius * 0.009}
            />
          )}
          {r.future.length > 1 && (
            <Line
              points={r.future}
              color={r.selected ? ACCENT : r.hovered ? TRAIL_HOVER : TRAIL}
              lineWidth={r.selected ? 1.6 : 1}
              transparent
              opacity={r.selected ? 0.76 : r.hovered ? 0.46 : 0.18}
              dashed
              dashSize={fitRadius * (r.approx ? 0.008 : 0.009)}
              gapSize={fitRadius * (r.approx ? 0.01 : 0.012)}
            />
          )}
        </group>
      ))}
    </>
  );
}

// ---------------------------------------------------------------------------
// DOM marker overlay: labels + probe glyphs + the Earth click target.
// Bodies themselves are real WebGL meshes now, so no DOM dots are drawn.
// ---------------------------------------------------------------------------

interface OverlayProps {
  cameraRef: { current: THREE.Camera | null };
  view: FrameView;
  fitRadius: number;
  frame: FrameKind;
  preset: PresetKind;
  selectedId: string | null;
  hoverId: string | null;
  matchIds: Set<string>;
  showLabels: boolean;
  /** Mission id whose 3D model is currently replacing its glyph. */
  modelReadyId: string | null;
  onSelect: (id: string | null) => void;
  onHover: (id: string | null) => void;
  onEnterEarthMoon: () => void;
}

function MarkerOverlay({
  cameraRef,
  view,
  fitRadius,
  frame,
  preset,
  selectedId,
  hoverId,
  matchIds,
  showLabels,
  modelReadyId,
  onSelect,
  onHover,
  onEnterEarthMoon,
}: OverlayProps) {
  const layerRef = useRef<HTMLDivElement>(null);
  const nodesRef = useRef(new Map<string, HTMLDivElement>());
  const atEarthMoon = frame === 'earthMoon';
  const earthRadius = fitRadius * 0.048;
  const moonRadius = fitRadius * 0.017;

  const bodyItems = view.bodies.filter((b) =>
    atEarthMoon ? b.def.id === 'earth' || b.def.id === 'moon' : b.def.id !== 'moon',
  );
  const probeItems = view.probes.filter(
    (item) => item.state.available && len(item.display) <= fitRadius * 1.04,
  );
  const moonDisplay = atEarthMoon ? view.bodies.find((b) => b.def.id === 'moon')?.display : undefined;
  const clusterKm = fitRadius * 0.02;
  const moonClusterProbes =
    moonDisplay && atEarthMoon
      ? view.probes.filter(
          (item) =>
            item.state.available &&
            matchIds.has(item.state.mission.id) &&
            len(sub(item.display, moonDisplay)) < clusterKm,
        )
      : [];
  const clusterNameOf = (item: (typeof moonClusterProbes)[number]) =>
    `${item.state.approx ? '≈ ' : ''}${item.state.mission.labelZh ?? item.state.mission.nameZh}`;
  const moonClusterNames = moonClusterProbes.map(clusterNameOf);
  const selectedCluster = moonClusterProbes.find((item) => item.state.mission.id === selectedId);
  const moonClusterText =
    moonClusterNames.length === 0
      ? null
      : moonClusterNames.length <= 3
        ? `月球 · ${moonClusterNames.join(' / ')}`
        : selectedCluster
          ? `月球 · ${clusterNameOf(selectedCluster)} 等 ${moonClusterNames.length} 个`
          : `月球 · ${moonClusterNames.length} 个探测器`;

  const anchors: Record<string, Vec3> = {};
  for (const b of bodyItems) {
    const pos = toThree(b.display);
    if (atEarthMoon) {
      const lift = b.def.id === 'earth' ? earthRadius * 1.35 : moonRadius * 2.0;
      anchors[`body:${b.def.id}`] = [pos[0], pos[1] + lift, pos[2]];
    } else {
      anchors[`body:${b.def.id}`] = pos;
    }
  }
  for (const item of probeItems) {
    anchors[`probe:${item.state.mission.id}`] = toThree(item.display);
  }
  const anchorsRef = useRef(anchors);
  anchorsRef.current = anchors;

  useEffect(() => {
    let raf = 0;
    const v = new THREE.Vector3();
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const cam = cameraRef.current;
      const layer = layerRef.current;
      if (!cam || !layer) return;
      const W = layer.clientWidth;
      const H = layer.clientHeight;
      if (!W || !H) return;
      const map = anchorsRef.current;
      for (const [key, el] of nodesRef.current) {
        const pos = map[key];
        if (!pos) {
          el.style.visibility = 'hidden';
          continue;
        }
        v.set(pos[0], pos[1], pos[2]).project(cam);
        const x = (v.x * 0.5 + 0.5) * W;
        const y = (-v.y * 0.5 + 0.5) * H;
        const visible = v.z > -1 && v.z < 1 && x > -120 && x < W + 120 && y > -80 && y < H + 80;
        if (visible) {
          el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
          el.style.visibility = 'visible';
        } else {
          el.style.visibility = 'hidden';
        }
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [cameraRef]);

  const register = (key: string) => (el: HTMLDivElement | null) => {
    if (el) nodesRef.current.set(key, el);
    else nodesRef.current.delete(key);
  };

  return (
    <div ref={layerRef} className="marker-layer" aria-label="三维场景标记">
      {bodyItems.map((b) => {
        const id = b.def.id;
        const key = `body:${id}`;
        if (atEarthMoon) {
          const text = id === 'moon' && moonClusterText ? moonClusterText : b.def.nameZh;
          return (
            <div key={key} ref={register(key)} className="mk-anchor">
              <div className={`mk-local ${id}`}>{text}</div>
            </div>
          );
        }
        if (id === 'earth') {
          return (
            <div key={key} ref={register(key)} className="mk-anchor">
              <button
                type="button"
                className="m3-earth-hit earth-btn"
                onClick={(e) => {
                  e.stopPropagation();
                  onEnterEarthMoon();
                }}
                aria-label="地球，点击进入地月系"
                title="点击进入地月系"
              >
                <span className="m3-label">地球</span>
              </button>
            </div>
          );
        }
        if (id === 'sun') {
          return (
            <div key={key} ref={register(key)} className="mk-anchor">
              <div className="m3-body-wrap sun">
                <span className="m3-label">太阳</span>
              </div>
            </div>
          );
        }
        const majorBody = ['jupiter', 'saturn', 'uranus', 'neptune', 'pluto'].includes(id);
        const labelOn = preset === 'inner' || majorBody;
        return (
          <div key={key} ref={register(key)} className="mk-anchor">
            <div className="m3-body-wrap planet">
              {labelOn && <span className="m3-label">{b.def.nameZh}</span>}
            </div>
          </div>
        );
      })}

      {probeItems.map((item) => {
        const p = item.state;
        const m = p.mission;
        const id = m.id;
        const key = `probe:${id}`;
        const isSel = id === selectedId;
        const isHover = id === hoverId;
        const dim = !matchIds.has(id) && !isSel && !isHover;
        const glyph = probeGlyphKind(m);
        const approx = p.approx;
        const nearMoonCluster =
          atEarthMoon && !!moonDisplay && len(sub(item.display, moonDisplay)) < clusterKm;
        const farLabel = atEarthMoon
          ? !nearMoonCluster
          : len(p.pos) > (preset === 'inner' ? 1.3 : 2.3);
        const labelOn = isSel || isHover || (!dim && showLabels && farLabel);
        const hasModel = modelReadyId === id;
        const cls = `m3-probe ${isSel ? 'is-sel' : ''} ${isHover ? 'is-hover' : ''} ${dim ? 'is-dim' : ''} ${approx ? 'is-approx' : ''} ${hasModel ? 'has-model' : ''}`;
        return (
          <div key={key} ref={register(key)} className="mk-anchor">
            <button
              type="button"
              className={cls}
              aria-label={`${m.nameZh}${isSel ? '，已选中' : '，查看详情'}`}
              title={m.labelZh ?? m.nameZh}
              onClick={(e) => {
                e.stopPropagation();
                onSelect(id);
              }}
              onPointerEnter={() => onHover(id)}
              onPointerLeave={() => {
                if (useAppStore.getState().hoverId === id) onHover(null);
              }}
            >
              <span className="m3-halo" aria-hidden="true" />
              {!hasModel && (
                <ProbeGlyph kind={glyph} size={isSel ? 17 : 14} className="m3-glyph" approx={approx} />
              )}
              {labelOn && <span className="m3-label">{`${approx ? '≈ ' : ''}${m.labelZh ?? m.nameZh}`}</span>}
            </button>
          </div>
        );
      })}
    </div>
  );
}

export default function Solar3D(props: Props) {
  const {
    manifest,
    snapshot,
    time,
    state,
    selectedId,
    hoverId,
    matchIds,
    frame,
    preset,
    scaleMode,
    showAllTracks,
    showLabels,
    tracks,
    onSelect,
    onHover,
    onEnterEarthMoon,
  } = props;
  const setView = useAppStore((s) => s.setView);
  const followSelected = useAppStore((s) => s.followSelected);
  const setFollowSelected = useAppStore((s) => s.setFollowSelected);
  const inspectRequest = useAppStore((s) => s.inspectRequest);
  const clearInspectRequest = useAppStore((s) => s.clearInspectRequest);
  const setInspecting = useAppStore((s) => s.setInspecting);
  const [webgl] = useState(() => webglSupported());
  const [resetNonce, setResetNonce] = useState(0);
  const [modelReadyId, setModelReadyId] = useState<string | null>(null);
  const [inspectId, setInspectId] = useState<string | null>(null);
  const controlsRef = useRef<any>(null);
  const cameraRef = useRef<THREE.Camera | null>(null);

  const view = useMemo(
    () => buildFrameView(state, snapshot, frame, preset, scaleMode),
    [state, snapshot, frame, preset, scaleMode],
  );

  const followTarget = followSelected && selectedId ? view.probeDisplayById[selectedId] ?? null : null;
  const selectedProbe = selectedId ? view.probes.find((item) => item.state.mission.id === selectedId) : undefined;
  const selectedModel = selectedId ? probeModelFor(selectedId) : null;
  const selectedModelInFrame = selectedModel ? probeModelSupportsFrame(selectedModel, frame) : false;
  const selectedInView = Boolean(
    selectedProbe && selectedProbe.state.available && len(selectedProbe.display) <= view.fitRadius * 1.04,
  );
  const canInspect = Boolean(
    modelReadyId === selectedId && selectedModel && selectedModelInFrame && selectedInView,
  );

  const handleModelReady = useCallback((missionId: string | null) => setModelReadyId(missionId), []);
  const exitInspectToOverview = useCallback(() => {
    setInspectId(null);
    setResetNonce((n) => n + 1);
  }, []);
  const handleInspect = useCallback(
    (id: string) => {
      if (inspectId === id) {
        exitInspectToOverview();
        return;
      }
      if (modelReadyId !== id || selectedId !== id) return;
      setInspectId(id);
    },
    [exitInspectToOverview, inspectId, modelReadyId, selectedId],
  );

  useEffect(() => {
    if (!selectedId && followSelected) setFollowSelected(false);
  }, [selectedId, followSelected, setFollowSelected]);

  // A new selection gets its own glyph first; only a freshly loaded model may replace it.
  useEffect(() => {
    setModelReadyId(null);
  }, [selectedId]);

  // Leaving the selection or the visible frame ends a close-up and restores the overview.
  useEffect(() => {
    if (!inspectId) return;
    if (selectedId !== inspectId || !canInspect) exitInspectToOverview();
  }, [inspectId, selectedId, canInspect, exitInspectToOverview]);

  // The detail panel can ask for the close-up (the only way in on mobile, where its sheet
  // covers the 3D controls). Wait for the on-demand GLB if the request arrives mid-load.
  useEffect(() => {
    if (!inspectRequest) return;
    const { id } = inspectRequest;
    if (selectedId !== id || !selectedModel || !selectedModelInFrame || !selectedInView) {
      clearInspectRequest();
      return;
    }
    if (modelReadyId !== id) return;
    if (inspectId === id) exitInspectToOverview();
    else setInspectId(id);
    clearInspectRequest();
  }, [
    inspectRequest,
    selectedId,
    selectedModel,
    selectedModelInFrame,
    selectedInView,
    modelReadyId,
    inspectId,
    clearInspectRequest,
    exitInspectToOverview,
  ]);

  useEffect(() => {
    setInspecting(inspectId !== null);
  }, [inspectId, setInspecting]);

  useEffect(
    () => () => {
      setInspecting(false);
      clearInspectRequest();
    },
    [setInspecting, clearInspectRequest],
  );

  const inspectTitle = inspectId
    ? '退出模型特写，回到全景'
    : !selectedId || !selectedModel
      ? '该探测器暂无 3D 模型'
      : !selectedModelInFrame
        ? '切到地月系后可近看 3D 模型'
        : !selectedInView
          ? '当前视野内看不到该探测器'
          : modelReadyId !== selectedId
            ? '正在载入 3D 模型…'
            : '飞到所选探测器的 3D 模型特写';

  if (!webgl) {
    return (
      <div className="webgl-fallback" role="alert">
        <div className="webgl-fallback-card">
          <span className="eyebrow">3D UNAVAILABLE</span>
          <h3>当前浏览器或设备没有可用的 WebGL</h3>
          <p>2D 轨道图使用普通画布绘制，同样可以查看全部探测器、轨迹与实时读数。</p>
          <button type="button" className="btn-primary" onClick={() => setView('2d')}>
            切换到 2D 轨道图
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      className="view3d"
      data-earth-moon={frame === 'earthMoon' ? 'true' : 'false'}
      data-inspect={inspectId ?? undefined}
    >
      <Canvas
        dpr={[1, 1.75]}
        gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
        camera={{ fov: 40, near: 0.01, far: 1e9, position: [8, 7, 12] }}
        aria-label="三维轨道场景：可拖动旋转、缩放查看探测器与行星的立体位置"
        onCreated={({ gl }) => {
          gl.toneMapping = THREE.ACESFilmicToneMapping;
          gl.toneMappingExposure = 1.06;
          gl.outputColorSpace = THREE.SRGBColorSpace;
        }}
      >
        <LayerRenderLoop />
        <SceneContent
          manifest={manifest}
          snapshot={snapshot}
          time={time}
          state={state}
          selectedId={selectedId}
          hoverId={hoverId}
          matchIds={matchIds}
          frame={frame}
          preset={preset}
          scaleMode={scaleMode}
          showAllTracks={showAllTracks}
          tracks={tracks}
          view={view}
          fitRadius={view.fitRadius}
          follow={followSelected}
          followTarget={followTarget}
          resetNonce={resetNonce}
          controlsRef={controlsRef}
          cameraRef={cameraRef}
          inspectId={inspectId}
          onModelReady={handleModelReady}
          onSelect={onSelect}
          onHover={onHover}
          onEnterEarthMoon={onEnterEarthMoon}
        />
      </Canvas>

      <MarkerOverlay
        cameraRef={cameraRef}
        view={view}
        fitRadius={view.fitRadius}
        frame={frame}
        preset={preset}
        selectedId={selectedId}
        hoverId={hoverId}
        matchIds={matchIds}
        showLabels={showLabels}
        modelReadyId={modelReadyId}
        onSelect={onSelect}
        onHover={onHover}
        onEnterEarthMoon={onEnterEarthMoon}
      />

      <div className="view3d-controls" role="group" aria-label="三维视图控制">
        <button
          type="button"
          className={inspectId ? 'is-active' : ''}
          aria-pressed={inspectId !== null}
          disabled={!canInspect && inspectId === null}
          onClick={() => {
            if (inspectId) exitInspectToOverview();
            else if (selectedId) handleInspect(selectedId);
          }}
          title={inspectTitle}
        >
          <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
            <path
              d="M2.2 5.6V2.6h3M10.8 2.6h3v3M13.8 10.4v3h-3M5.2 13.4h-3v-3"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <circle cx="8" cy="8" r="1.8" fill="none" stroke="currentColor" strokeWidth="1.4" />
          </svg>
          近看
        </button>
        <button
          type="button"
          className={followSelected ? 'is-active' : ''}
          aria-pressed={followSelected}
          disabled={!selectedId}
          onClick={() => setFollowSelected(!followSelected)}
          title="镜头跟随所选探测器"
        >
          <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
            <circle cx="8" cy="8" r="2.2" fill="currentColor" />
            <circle cx="8" cy="8" r="5.6" fill="none" stroke="currentColor" strokeWidth="1.4" />
            <path d="M8 0.8v2.2M8 13v2.2M0.8 8h2.2M13 8h2.2" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
          </svg>
          跟随
        </button>
        <button type="button" onClick={exitInspectToOverview} title="重置视角到当前场景预设">
          <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
            <path
              d="M2.5 8a5.5 5.5 0 1 1 1.7 4M2.5 12.2V8.2h4"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          复位
        </button>
      </div>
    </div>
  );
}
