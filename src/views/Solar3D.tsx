import { memo, useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Line, OrbitControls } from '@react-three/drei';
import { useMapSafeShift, type MapSafeShift } from '../hooks/useMapSafeShift';
import * as THREE from 'three';
import { AU_KM, DAY_MS, len, moonGeocentricRing, orbitPolyline, sub, toDisplayVec, type Vec3 } from '../lib/astro';
import { formatAU, formatKm } from '../lib/format';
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
  bodyVisualScale,
  buildFrameView,
  recentDisplayPaths,
  trackDisplaySamples,
  type FrameKind,
  type FrameView,
  type PresetKind,
  type ScaleMode,
  type SnapshotState,
} from '../lib/scene';
import { BODY_VISUALS } from '../lib/bodyVisuals';
import { clusterScreenPoints } from '../lib/cluster';
import type { Manifest, Mission, Snapshot, Track } from '../lib/schema';
import { publishSunLight, sunLightFromViewport } from '../lib/sunLight';
import { useAppStore } from '../store/useAppStore';
import ProbeGlyph from './ProbeGlyph';
import {
  EarthMoonBodies,
  PlanetBody,
  SolarBodies,
  textureIdsForFrame,
  useSolarTextures,
  type PlanetDetailMaps,
} from './solar/BodyMeshes';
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

/**
 * Headless CI runners and GPU-less machines render WebGL in software (SwiftShader/llvmpipe).
 * Detect that so the scene can drop costly shaders and resolution and stay interactive.
 */
function detectSoftwareRenderer(): boolean {
  try {
    const c = document.createElement('canvas');
    const gl = (c.getContext('webgl2') || c.getContext('webgl')) as WebGL2RenderingContext | null;
    if (!gl) return false;
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const name = dbg
      ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL))
      : String(gl.getParameter(gl.RENDERER));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /swiftshader|llvmpipe|softpipe|software/i.test(name);
  } catch {
    return false;
  }
}

const ACCENT = '#4ca6ff';
const TRAIL = '#8e8e98';
const TRAIL_HOVER = '#d1d1d6';
const ORBIT = '#7c7c88';

const STAR_PALETTE: Array<[number, number, number]> = [
  [0.85, 0.9, 0.96],
  [0.97, 0.94, 0.86],
  [1, 0.88, 0.78],
  [0.76, 0.84, 1],
  [0.9, 0.9, 0.94],
];

/**
 * Layered sky: a dense field of faint stars, a sparse set of bright stars with
 * temperature tint, and a very quiet galactic band. All positions are
 * deterministic so every load and screenshot shares the same sky.
 */
function Starfield({ radius }: { radius: number }) {
  const layers = useMemo(() => {
    const rnd = mulberry32(0xc0ffee);
    const make = (count: number, band: boolean, bright: boolean) => {
      const positions = new Float32Array(count * 3);
      const colors = new Float32Array(count * 3);
      const tilt = 0.52;
      const ct = Math.cos(tilt);
      const st = Math.sin(tilt);
      const yaw = -0.38;
      const cy = Math.cos(yaw);
      const sy = Math.sin(yaw);
      for (let i = 0; i < count; i++) {
        const u = rnd() * 2 - 1;
        const phi = rnd() * Math.PI * 2;
        const s = Math.sqrt(Math.max(0, 1 - u * u));
        let x = Math.cos(phi) * s;
        let y = u;
        let z = Math.sin(phi) * s;
        if (band) {
          // Squash toward one great circle, then tilt it across the view.
          y *= 0.16;
          const r = Math.hypot(x, y, z);
          x /= r;
          y /= r;
          z /= r;
          const cx = x * cy - z * sy;
          const cz = x * sy + z * cy;
          x = cx;
          z = cz;
          const ry = y * ct - z * st;
          const rz = y * st + z * ct;
          y = ry;
          z = rz;
        }
        const dist = radius * (1 + rnd() * 0.35);
        positions[i * 3] = x * dist;
        positions[i * 3 + 1] = y * dist;
        positions[i * 3 + 2] = z * dist;
        const tone = STAR_PALETTE[Math.floor(rnd() * STAR_PALETTE.length)];
        const mag = bright ? 0.82 + rnd() * 0.22 : band ? 0.3 + rnd() * 0.45 : 0.34 + rnd() * 0.42;
        colors[i * 3] = tone[0] * mag;
        colors[i * 3 + 1] = tone[1] * mag;
        colors[i * 3 + 2] = tone[2] * mag;
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      return geometry;
    };
    return [
      { geometry: make(1400, false, false), size: 0.9, opacity: 0.52 },
      { geometry: make(150, false, true), size: 1.7, opacity: 0.76 },
      { geometry: make(760, true, false), size: 1.0, opacity: 0.46 },
    ];
  }, [radius]);

  useEffect(
    () => () => {
      for (const l of layers) l.geometry.dispose();
    },
    [layers],
  );

  return (
    <>
      {layers.map((l, i) => (
        <points key={i} geometry={l.geometry} frustumCulled={false}>
          <pointsMaterial
            size={l.size}
            sizeAttenuation={false}
            vertexColors
            transparent
            opacity={l.opacity}
            depthWrite={false}
            toneMapped={false}
          />
        </points>
      ))}
    </>
  );
}

let closeupGlowTexture: THREE.CanvasTexture | null = null;

/** Soft warm glow used for the distant Sun in the model close-up. */
function getCloseupGlowTexture(): THREE.CanvasTexture {
  if (closeupGlowTexture) return closeupGlowTexture;
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,242,220,0.96)');
  g.addColorStop(0.09, 'rgba(255,228,187,0.72)');
  g.addColorStop(0.28, 'rgba(250,198,136,0.25)');
  g.addColorStop(0.62, 'rgba(214,148,92,0.06)');
  g.addColorStop(1, 'rgba(180,120,70,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  closeupGlowTexture = new THREE.CanvasTexture(canvas);
  closeupGlowTexture.colorSpace = THREE.SRGBColorSpace;
  return closeupGlowTexture;
}

interface CloseupBackdropProps {
  target: [number, number, number];
  radius: number;
  sunDirection: [number, number, number];
  earthDirection: [number, number, number];
  earthTextures: Record<string, THREE.Texture>;
  earthDetail?: PlanetDetailMaps;
  lite?: boolean;
}

/**
 * A quiet deep-space backdrop for the model close-up: a distant Earth and a
 * soft solar glow kept behind the model. Their left/right placement follows
 * the real direction of Earth and the Sun as seen from the probe, so the
 * context stays truthful without adding orbital clutter.
 */
function CloseupBackdrop({
  target,
  radius,
  sunDirection,
  earthDirection,
  earthTextures,
  earthDetail,
  lite = false,
}: CloseupBackdropProps) {
  const { camera, size } = useThree();
  const earthRef = useRef<THREE.Group>(null);
  const sunRef = useRef<THREE.Sprite>(null);
  const targetV = useMemo(() => new THREE.Vector3(), []);
  const fwd = useMemo(() => new THREE.Vector3(), []);
  const right = useMemo(() => new THREE.Vector3(), []);
  const up = useMemo(() => new THREE.Vector3(), []);
  const sunV = useMemo(() => new THREE.Vector3(), []);
  const earthV = useMemo(() => new THREE.Vector3(), []);
  const earthOffset = useMemo(() => new THREE.Vector3(), []);
  const sunOffset = useMemo(() => new THREE.Vector3(), []);
  const glow = useMemo(() => getCloseupGlowTexture(), []);

  useFrame(() => {
    const earth = earthRef.current;
    const sun = sunRef.current;
    if (!earth || !sun) return;
    const cam = camera as THREE.PerspectiveCamera;
    const aspect = Math.max(0.35, size.width / Math.max(1, size.height));
    const halfV = THREE.MathUtils.degToRad((cam.fov || 40) / 2);
    const halfH = Math.atan(Math.tan(halfV) * aspect);
    targetV.set(target[0], target[1], target[2]);
    sunV.set(sunDirection[0], sunDirection[1], sunDirection[2]);
    earthV.set(earthDirection[0], earthDirection[1], earthDirection[2]);
    if (sunV.lengthSq() < 1e-10) sunV.set(0, 0.4, 1);
    if (earthV.lengthSq() < 1e-10) earthV.set(1, 0, 0);
    sunV.normalize();
    earthV.normalize();

    fwd.copy(targetV).sub(cam.position).normalize();
    right.setFromMatrixColumn(cam.matrixWorld, 0).normalize();
    up.setFromMatrixColumn(cam.matrixWorld, 1).normalize();

    const R = Math.max(radius, 1e-4);
    const D = R * 16;
    const xOff = Math.tan(Math.min(halfH * 0.72, 0.42)) * D;
    const yOff = Math.tan(Math.min(halfV * 0.28, 0.13)) * D;

    const eSide = earthV.dot(right) >= 0 ? 1 : -1;
    const eLift = earthV.dot(up) >= 0 ? 1 : -1;
    earthOffset
      .copy(targetV)
      .addScaledVector(fwd, D)
      .addScaledVector(right, eSide * xOff)
      .addScaledVector(up, eLift * yOff);
    earth.position.copy(earthOffset);

    let sSide = sunV.dot(right) >= 0 ? 1 : -1;
    if (sSide === eSide) sSide = -eSide;
    sunOffset
      .copy(targetV)
      .addScaledVector(fwd, D * 1.18)
      .addScaledVector(right, sSide * xOff * 1.1)
      .addScaledVector(up, yOff * 1.7);
    sun.position.copy(sunOffset);
    const sunSize = R * 10.5;
    sun.scale.set(sunSize, sunSize, 1);
  });

  return (
    <>
      <group ref={earthRef}>
        <PlanetBody
          visual={BODY_VISUALS.earth}
          radius={radius * 0.58}
          timeMs={0}
          textures={earthTextures}
          detail={earthDetail}
          sunDir={sunDirection}
          forceFallback={!earthTextures[BODY_VISUALS.earth.texture]}
          lite={lite}
        />
      </group>
      <sprite ref={sunRef}>
        <spriteMaterial
          map={glow}
          color="#ffe8c8"
          transparent
          opacity={0.58}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          toneMapped={false}
        />
      </sprite>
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

/** Projects the Sun (solar-frame origin) into the viewport for the UI chrome. */
function SunLightEmitter({ enabled }: { enabled: boolean }) {
  const camera = useThree((s) => s.camera);
  const gl = useThree((s) => s.gl);
  const origin = useMemo(() => new THREE.Vector3(0, 0, 0), []);
  const v = useMemo(() => new THREE.Vector3(), []);

  useEffect(() => () => publishSunLight(null), []);

  useFrame(() => {
    if (!enabled) {
      publishSunLight(null);
      return;
    }
    // A point behind the camera can still project into the frustum; reject it first.
    v.copy(origin).applyMatrix4(camera.matrixWorldInverse);
    if (v.z > -0.01) {
      publishSunLight(null);
      return;
    }
    v.copy(origin).project(camera);
    const width = gl.domElement.clientWidth;
    const height = gl.domElement.clientHeight;
    const x = (v.x * 0.5 + 0.5) * width;
    const y = (-v.y * 0.5 + 0.5) * height;
    publishSunLight(sunLightFromViewport(x, y, width, height, v.z >= -1 && v.z <= 1));
  });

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
  safeShift: MapSafeShift;
  zoomRatioRef: { current: number };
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
  safeShift,
  zoomRatioRef,
}: RigProps) {
  const { camera, size } = useThree();
  const safeRef = useRef({ x: 0, y: 0 });
  const safeLastRef = useRef({ x: Number.NaN, y: Number.NaN, w: 0, h: 0, applied: false });
  const baseDistRef = useRef(1);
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
    const dist = (fitRadius / Math.sin(Math.min(halfV, halfH))) * 0.99;
    baseDistRef.current = Math.max(dist, 1e-6);
    const dir = new THREE.Vector3(0.42, 0.5, 0.76).normalize();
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
    zoomRatioRef.current = camera.position.distanceTo(ctr.target) / baseDistRef.current;
    const step = 1 - Math.exp(-Math.min(0.12, delta) * 5.5);

    // Shift the projection (not the orbit geometry) so the scene stays centered in
    // the canvas area that is not covered by the detail inspector.
    const cam = camera as THREE.PerspectiveCamera;
    const cur = safeRef.current;
    const ease = 1 - Math.exp(-Math.min(0.12, delta) * 8);
    cur.x += (safeShift.x - cur.x) * ease;
    cur.y += (safeShift.y - cur.y) * ease;
    if (Math.abs(safeShift.x - cur.x) < 0.05) cur.x = safeShift.x;
    if (Math.abs(safeShift.y - cur.y) < 0.05) cur.y = safeShift.y;
    const zero = Math.abs(cur.x) < 0.05 && Math.abs(cur.y) < 0.05;
    const last = safeLastRef.current;
    const sizeChanged = last.w !== size.width || last.h !== size.height;
    if (zero) {
      if (last.applied) {
        cam.clearViewOffset();
        last.applied = false;
        last.x = 0;
        last.y = 0;
      }
    } else if (
      sizeChanged ||
      Math.abs(cur.x - last.x) > 0.02 ||
      Math.abs(cur.y - last.y) > 0.02
    ) {
      cam.setViewOffset(size.width, size.height, -cur.x, -cur.y, size.width, size.height);
      last.applied = true;
      last.x = cur.x;
      last.y = cur.y;
    }
    last.w = size.width;
    last.h = size.height;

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
  safeShift: MapSafeShift;
  zoomRatioRef: { current: number };
  onModelReady: (missionId: string | null) => void;
  /** Software WebGL fallback: lighter shading/materials and lower render resolution. */
  softwareGL: boolean;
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
    safeShift,
    zoomRatioRef,
    onModelReady,
    softwareGL,
  } = props;
  const atEarthMoon = frame === 'earthMoon';
  const isolated = inspectId !== null;
  const compressed = view.compressed;
  const texIds = useMemo(() => textureIdsForFrame(frame, preset, isolated), [frame, preset, isolated]);
  const { textures, details, ready: texturesReady } = useSolarTextures(texIds, !softwareGL);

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
  const sizeFactor = bodyVisualScale(compressed, preset);

  const sunDirArr: [number, number, number] = [sunDirThree.x, sunDirThree.y, sunDirThree.z];

  const inspectSpec = inspectId ? probeModelFor(inspectId) : null;
  const inspectItem = inspectId ? probeItems.find((p) => p.state.mission.id === inspectId) : undefined;
  let inspect: InspectTarget | null = null;
  let inspectSunDir: [number, number, number] = [0, 0.4, 1];
  let inspectEarthDir: [number, number, number] = [1, 0, 0];
  if (inspectId && inspectSpec && inspectItem) {
    const position = toThree(inspectItem.display);
    const aimDir = probeAimDirection(inspectSpec.aim, position, toThree(view.earthDisplay), sunDirArr, frame);
    inspect = {
      id: inspectId,
      position,
      radius: probeModelWorldBounds(fitRadius, inspectSpec, 'selected') * inspectSpec.closeup,
      offsetDir: probeShowcaseViewDir(inspectSpec, aimDir),
    };
    const earthPos = toThree(view.earthDisplay);
    const ex = earthPos[0] - position[0];
    const ey = earthPos[1] - position[1];
    const ez = earthPos[2] - position[2];
    const el = Math.hypot(ex, ey, ez);
    if (el > 1e-9) inspectEarthDir = [ex / el, ey / el, ez / el];
    if (frame === 'solar') {
      const sl = Math.hypot(position[0], position[1], position[2]);
      if (sl > 1e-9) inspectSunDir = [-position[0] / sl, -position[1] / sl, -position[2] / sl];
    } else {
      inspectSunDir = sunDirArr;
    }
  }

  return (
    <>
      <CameraBridge cameraRef={cameraRef} />
      <SunLightEmitter enabled={!atEarthMoon && !isolated} />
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
        safeShift={safeShift}
        zoomRatioRef={zoomRatioRef}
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
      {isolated && inspect && (
        <CloseupBackdrop
          target={inspect.position}
          radius={inspect.radius}
          sunDirection={inspectSunDir}
          earthDirection={inspectEarthDir}
          earthTextures={textures}
          earthDetail={details.earth}
          lite={softwareGL}
        />
      )}

      {!isolated &&
        !atEarthMoon &&
        orbitLines.map((ring) => (
          <Line
            key={`orbit-${ring.id}`}
            points={ring.points}
            color={ORBIT}
            lineWidth={1}
            transparent
            opacity={ring.id === 'earth' ? 0.42 : 0.24}
          />
        ))}
      {!isolated && atEarthMoon && moonOrbit.length > 2 && (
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

      {!isolated &&
        (atEarthMoon ? (
          texturesReady && (
            <EarthMoonBodies
              key="em"
              fitRadius={fitRadius}
              moonPosition={moonItem ? toThree(moonItem.display) : [0, 0, 0]}
              sunDir={sunDirArr}
              timeMs={time}
              textures={textures}
              details={details}
              lite={softwareGL}
            />
          )
        ) : (
          texturesReady && (
            <SolarBodies
              key="solar"
              bodies={solarBodies}
              fitRadius={fitRadius}
              sizeFactor={sizeFactor}
              timeMs={time}
              textures={textures}
              details={details}
              lite={softwareGL}
            />
          )
        ))}

      <ProbeModels
        item={selectedId ? probeItems.find((p) => p.state.mission.id === selectedId) ?? null : null}
        fitRadius={fitRadius}
        frame={frame}
        earthPosition={toThree(view.earthDisplay)}
        sunDirection={sunDirArr}
        isolated={isolated}
        lite={softwareGL}
        onReady={onModelReady}
      />

      {!isolated &&
        historyItems.map((h) => (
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

      {!isolated &&
        recent.map((r) => (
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
  onClusterZoom: (ids: string[]) => void;
  zoomRatioRef: { current: number };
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
  onClusterZoom,
  zoomRatioRef,
}: OverlayProps) {
  const layerRef = useRef<HTMLDivElement>(null);
  const clusterLayerRef = useRef<HTMLDivElement>(null);
  const clusterPoolRef = useRef<HTMLButtonElement[]>([]);
  const clusterDataRef = useRef<Array<{ ids: string[] }>>([]);
  const nodesRef = useRef(new Map<string, HTMLDivElement>());
  const onClusterZoomRef = useRef(onClusterZoom);
  onClusterZoomRef.current = onClusterZoom;
  const showLabelsRef = useRef(showLabels);
  showLabelsRef.current = showLabels;
  const hoverRef = useRef(hoverId);
  hoverRef.current = hoverId;
  const probeInfoRef = useRef(
    new Map<string, { label: string; matched: boolean; hasModel: boolean; approx: boolean }>(),
  );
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
  const sizeFactor = bodyVisualScale(view.compressed, preset);
  const bodyRadius = new Map<string, number>();
  for (const b of bodyItems) {
    const vis = BODY_VISUALS[b.def.id];
    if (!vis) continue;
    const r = atEarthMoon ? vis.emVizRadius ?? vis.vizRadius : vis.vizRadius;
    bodyRadius.set(`body:${b.def.id}`, fitRadius * r * sizeFactor);
  }
  const bodyRadiusRef = useRef(bodyRadius);
  bodyRadiusRef.current = bodyRadius;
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
  const selectedRef = useRef(selectedId);
  selectedRef.current = selectedId;
  const probeInfo = new Map<string, { label: string; matched: boolean; hasModel: boolean; approx: boolean }>();
  for (const item of probeItems) {
    const id = item.state.mission.id;
    probeInfo.set(id, {
      label: `${item.state.approx ? '≈ ' : ''}${item.state.mission.labelZh ?? item.state.mission.nameZh}`,
      matched: matchIds.has(id),
      hasModel: modelReadyId === id,
      approx: item.state.approx,
    });
  }
  probeInfoRef.current = probeInfo;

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
      const radii = bodyRadiusRef.current;
      const fov = (cam as THREE.PerspectiveCamera).fov ?? 40;
      const focal = H / (2 * Math.tan((fov * Math.PI) / 360));
      const screen = new Map<string, { x: number; y: number; on: boolean }>();
      for (const [key, el] of nodesRef.current) {
        const pos = map[key];
        if (!pos) {
          el.style.visibility = 'hidden';
          screen.set(key, { x: 0, y: 0, on: false });
          continue;
        }
        const worldR = radii.get(key);
        if (worldR !== undefined) {
          const dist = Math.hypot(
            pos[0] - cam.position.x,
            pos[1] - cam.position.y,
            pos[2] - cam.position.z,
          );
          const px = (worldR * focal) / Math.max(dist, 1e-6);
          el.style.setProperty('--label-offset', `${Math.min(Math.max(px + 8, 9), 160).toFixed(1)}px`);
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
        screen.set(key, { x, y, on: visible });
      }

      const sel = selectedRef.current;
      const hov = hoverRef.current;
      const info = probeInfoRef.current;

      // Screen-space clusters for crowded regions. Selected / hovered probes are
      // locked out so their labels and click targets always survive.
      const clusterInputs: Array<{ id: string; x: number; y: number; locked: boolean; priority: number }> = [];
      for (const [key, s] of screen) {
        if (!key.startsWith('probe:') || !s.on) continue;
        const id = key.slice(6);
        const meta = info.get(id);
        if (!meta) continue;
        const isSel = id === sel;
        const isHover = id === hov;
        if (!(meta.matched || isSel || isHover)) continue;
        clusterInputs.push({
          id,
          x: s.x,
          y: s.y,
          locked: isSel || isHover,
          priority: isSel ? 1000 : isHover ? 900 : 60,
        });
      }
      const clusters = clusterScreenPoints(clusterInputs, 26);
      const multi = clusters.filter((c) => c.ids.length > 1);
      const clustered = new Set(multi.flatMap((c) => c.ids));
      for (const [key, s] of screen) {
        if (!key.startsWith('probe:') || !s.on) continue;
        const id = key.slice(6);
        if (!clustered.has(id)) continue;
        const el = nodesRef.current.get(key);
        if (el) el.style.visibility = 'hidden';
      }

      const clusterLayer = clusterLayerRef.current;
      if (clusterLayer) {
        clusterDataRef.current = multi;
        const pool = clusterPoolRef.current;
        while (pool.length < multi.length) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'm3-cluster';
          btn.dataset.index = String(pool.length);
          const count = document.createElement('span');
          count.className = 'm3-cluster-count';
          btn.appendChild(count);
          btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const c = clusterDataRef.current[Number(btn.dataset.index)];
            if (c) onClusterZoomRef.current(c.ids);
          });
          clusterLayer.appendChild(btn);
          pool.push(btn);
        }
        for (let i = 0; i < pool.length; i++) {
          const btn = pool[i];
          const c = multi[i];
          if (!c) {
            if (btn.style.display !== 'none') btn.style.display = 'none';
            continue;
          }
          btn.style.display = '';
          btn.style.transform = `translate3d(${c.x.toFixed(1)}px, ${c.y.toFixed(1)}px, 0)`;
          const count = btn.firstElementChild;
          const text = String(c.ids.length);
          if (count && count.textContent !== text) count.textContent = text;
          const label = `${c.ids.length} 个探测器，点击放大`;
          if (btn.getAttribute('aria-label') !== label) {
            btn.setAttribute('aria-label', label);
            btn.title = label;
          }
        }
      }

      // The selected probe's label wins over nearby planet labels.
      const selPos = sel ? screen.get(`probe:${sel}`) : undefined;
      for (const [key, el] of nodesRef.current) {
        if (!key.startsWith('body:')) continue;
        const label = el.querySelector<HTMLElement>('.m3-label, .mk-local');
        if (!label) continue;
        const bodyPos = screen.get(key);
        const hide =
          !!selPos?.on &&
          !!bodyPos?.on &&
          Math.hypot(bodyPos.x - selPos.x, bodyPos.y - selPos.y) < 110;
        const next = hide ? 'hidden' : '';
        if (label.style.visibility !== next) label.style.visibility = next;
      }

      // Probe labels: selected/hovered always; other matched probes only when
      // labels are enabled and the camera has moved in. Greedy collision keeps
      // the visible set readable.
      const zoomedIn = (zoomRatioRef.current ?? 1) < 0.72;
      const showAll = showLabelsRef.current;
      const placed: Array<{ x: number; y: number; w: number; h: number }> = [];
      const candidates: Array<{
        el: HTMLElement;
        eligible: boolean;
        force: boolean;
        priority: number;
        box: { x: number; y: number; w: number; h: number };
      }> = [];
      for (const [key, el] of nodesRef.current) {
        if (!key.startsWith('probe:')) continue;
        const id = key.slice(6);
        const meta = info.get(id);
        const labelEl = el.querySelector<HTMLElement>('.m3-label');
        if (!meta || !labelEl) continue;
        const s = screen.get(key);
        const isSel = id === sel;
        const isHover = id === hov;
        const eligible =
          !!s?.on && !clustered.has(id) && (isSel || isHover || (showAll && zoomedIn && meta.matched));
        const labelX = (s?.x ?? 0) + (meta.hasModel ? 6 : 5);
        const labelY = (s?.y ?? 0) - 8;
        const w = Math.min(320, meta.label.length * 13 + 8);
        candidates.push({
          el: labelEl,
          eligible,
          force: isSel || isHover,
          priority: isSel ? 1000 : isHover ? 900 : 60,
          box: { x: labelX, y: labelY, w, h: 16 },
        });
      }
      candidates.sort((a, b) => b.priority - a.priority);
      for (const c of candidates) {
        let show = c.eligible;
        if (show && !c.force) {
          if (
            placed.some(
              (p) =>
                c.box.x < p.x + p.w + 4 &&
                c.box.x + c.box.w + 4 > p.x &&
                c.box.y < p.y + p.h + 2 &&
                c.box.y + c.box.h + 2 > p.y,
            )
          ) {
            show = false;
          }
        }
        if (show) placed.push(c.box);
        const next = show ? '' : 'none';
        if (c.el.style.display !== next) c.el.style.display = next;
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [cameraRef, zoomRatioRef]);

  const register = (key: string) => (el: HTMLDivElement | null) => {
    if (el) nodesRef.current.set(key, el);
    else nodesRef.current.delete(key);
  };

  return (
    <div ref={layerRef} className="marker-layer" aria-label="三维场景标记">
      <div ref={clusterLayerRef} className="m3-cluster-layer" role="group" aria-label="密集探测器分组" />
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
        const hasModel = modelReadyId === id;
        const labelText = `${approx ? '≈ ' : ''}${m.labelZh ?? m.nameZh}`;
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
              <span className="m3-label" style={{ display: isSel || isHover ? undefined : 'none' }}>
                {labelText}
              </span>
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
  const listOpen = useAppStore((s) => s.listOpen);
  const [webgl] = useState(() => webglSupported());
  const [softwareGL] = useState(() => detectSoftwareRenderer());
  const [resetNonce, setResetNonce] = useState(0);
  const viewResetNonce = useAppStore((s) => s.resetNonce);
  const [modelReadyId, setModelReadyId] = useState<string | null>(null);
  const [inspectId, setInspectId] = useState<string | null>(null);
  const controlsRef = useRef<any>(null);
  const cameraRef = useRef<THREE.Camera | null>(null);
  const zoomRatioRef = useRef(1);
  // The 3D overview puts distant probes near the top edge; a gentle vertical shift keeps them below the top controls.
  const safeShift = useMapSafeShift((Boolean(selectedId) || listOpen) && !inspectId, 0.5);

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
  // Clicking a cluster dollies the camera toward its members so they spread apart.
  const handleClusterZoom = useCallback(
    (ids: string[]) => {
      const ctr = controlsRef.current;
      const cam = cameraRef.current;
      if (!ctr || !cam || ids.length === 0) return;
      let cx = 0;
      let cy = 0;
      let cz = 0;
      let n = 0;
      for (const id of ids) {
        const p = view.probeDisplayById[id];
        if (!p) continue;
        const [x, y, z] = toThree(p);
        cx += x;
        cy += y;
        cz += z;
        n++;
      }
      if (n === 0) return;
      const center = new THREE.Vector3(cx / n, cy / n, cz / n);
      const offset = cam.position.clone().sub(ctr.target);
      const len = offset.length();
      if (len < 1e-9) return;
      offset.setLength(Math.max(len * 0.42, view.fitRadius * 0.06));
      setFollowSelected(false);
      ctr.target.copy(center);
      cam.position.copy(center).add(offset);
      ctr.update();
    },
    [view, setFollowSelected],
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
  const inspectMission = inspectId ? manifest.missions.find((m) => m.id === inspectId) ?? null : null;
  const inspectState = inspectId ? state.byId[inspectId] : null;
  const inspectFact =
    inspectState?.available
      ? `距地球 ${formatKm(inspectState.distEarthKm)} · 距太阳 ${formatAU(inspectState.distSunKm / AU_KM)}`
      : null;

  if (!webgl) {
    return (
      <div className="webgl-fallback" role="alert">
        <div className="webgl-fallback-card">
          <span className="eyebrow">3D 轨道图</span>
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
        dpr={softwareGL ? 0.75 : [1, 1.75]}
        gl={{ antialias: !softwareGL, alpha: true, powerPreference: 'high-performance' }}
        camera={{ fov: 40, near: 0.01, far: 1e9, position: [8, 7, 12] }}
        aria-label="三维轨道场景：可拖动旋转、缩放查看探测器与行星的立体位置"
        onCreated={({ gl }) => {
          gl.toneMapping = THREE.ACESFilmicToneMapping;
          gl.toneMappingExposure = 1.1;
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
          resetNonce={resetNonce + viewResetNonce}
          controlsRef={controlsRef}
          cameraRef={cameraRef}
          inspectId={inspectId}
          safeShift={safeShift}
          zoomRatioRef={zoomRatioRef}
          onModelReady={handleModelReady}
          onSelect={onSelect}
          onHover={onHover}
          onEnterEarthMoon={onEnterEarthMoon}
          softwareGL={softwareGL}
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
        onClusterZoom={handleClusterZoom}
        zoomRatioRef={zoomRatioRef}
      />

      {inspectId && inspectMission && (
        <div className="inspect-hud">
          <button
            type="button"
            className="inspect-back chrome-surface"
            onClick={exitInspectToOverview}
          >
            <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
              <path
                d="M10 3.5L5.5 8l4.5 4.5"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            返回轨道图
          </button>
          <div className="inspect-caption">
            <span>3D 模型特写</span>
            <h2>{inspectMission.nameZh}</h2>
            <p>
              {inspectMission.nameEn} · {inspectMission.agency}
            </p>
            {inspectFact && <p className="inspect-fact">{inspectFact}</p>}
          </div>
        </div>
      )}

      <div className="view3d-controls chrome-surface" role="group" aria-label="三维视图控制">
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
          <span className="sr-only">近看</span>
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
          <span className="sr-only">跟随</span>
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
          <span className="sr-only">复位</span>
        </button>
      </div>
    </div>
  );
}
