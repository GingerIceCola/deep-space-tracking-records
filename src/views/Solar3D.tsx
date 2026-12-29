import { memo, useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Line, TrackballControls } from '@react-three/drei';
import { useMapSafeShift, type MapSafeShift } from '../hooks/useMapSafeShift';
import * as THREE from 'three';
import { AU_KM, DAY_MS, len, moonGeocentricRing, orbitPolyline, scale, sub, toDisplayVec, type Vec3 } from '../lib/astro';
import { formatAU, formatKm } from '../lib/format';
import { probeGlyphKind } from '../lib/catalogMeta';
import {
  PROBE_LAYER,
  probeAimDirection,
  probeModelForOrbit,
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
  type SizeMode,
  type SnapshotState,
} from '../lib/scene';
import { BODY_VISUALS, earthMoonBodyFraction, solarDisplayFraction } from '../lib/bodyVisuals';
import { bodySystemId } from '../lib/bodySystems';
import {
  SATELLITE_BY_ID,
  SATELLITES_BY_PARENT,
  satelliteOffsetThree,
  satelliteOrbitFactor,
  satelliteRadiusFactor,
} from '../lib/satellites';
import { buildPlanetSystemLayout, moonFocusFor } from '../lib/systemView';
import {
  buildPlanetSystemProbes,
  type PlanetSystemProbe,
  type PlanetSystemProbeLayout,
} from '../lib/systemProbes';
import { clusterScreenPoints, placeClusterBadges } from '../lib/cluster';
import type { LocalTrack, Manifest, Mission, Snapshot, Track } from '../lib/schema';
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
import { MoonFocusBodies, PlanetSystemBodies } from './solar/SystemBodies';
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
  sizeMode: SizeMode;
  showAllTracks: boolean;
  showLabels: boolean;
  tracks: TrackMaps;
  localTracks: Record<string, LocalTrack | undefined>;
  onSelect: (id: string | null) => void;
  onHover: (id: string | null) => void;
  onEnterEarthMoon: () => void;
}

/** ecliptic (x, y, z) → three.js (x, z, y) with Y up. */
function toThree(p: Vec3): [number, number, number] {
  return [p[0], p[2], p[1]];
}

/** Recent planet-centric arcs for probes inside a non-Earth planet system. */
function SystemProbeArcs({
  probes,
  selectedId,
  hoverId,
  matchIds,
  fitRadius,
}: {
  probes: PlanetSystemProbe[];
  selectedId: string | null;
  hoverId: string | null;
  matchIds: Set<string>;
  fitRadius: number;
}) {
  const dash = Math.max(fitRadius * 0.01, 0.025);
  const gap = Math.max(fitRadius * 0.014, 0.035);
  return (
    <>
      {probes.map((item) => {
        const id = item.id;
        const isSel = id === selectedId;
        const isHover = id === hoverId;
        const isMatch = matchIds.has(id) || isSel || isHover;
        if (!isMatch) return null;
        const approx = item.state.approx;
        const baseColor = isSel ? '#4ca6ff' : isHover ? '#e4e6eb' : approx ? '#7f8a99' : '#9aa0aa';
        const baseWidth = isSel ? 1.8 : isHover ? 1.35 : 1;
        // Unselected probes show only a short recent wake; the selected / hovered
        // probe reveals its full snapshot-window arc. Dense multi-orbit trackers
        // (MRO, TGO) would otherwise turn into overlapping bundles.
        const past = isSel || isHover ? item.past3 : item.past3.slice(-8);
        const future = isSel || isHover ? item.future3 : [];
        return (
          <group key={`sys-arc-${id}`}>
            {past.length > 1 && (
              <Line
                points={past}
                color={baseColor}
                lineWidth={baseWidth}
                transparent
                opacity={isSel ? (approx ? 0.86 : 0.92) : isHover ? 0.55 : approx ? 0.22 : 0.24}
                dashed={approx}
                dashSize={dash}
                gapSize={gap}
              />
            )}
            {future.length > 1 && (
              <Line
                points={future}
                color={isSel ? '#4ca6ff' : baseColor}
                lineWidth={isSel ? 1.45 : 1}
                transparent
                opacity={isSel ? (approx ? 0.7 : 0.72) : isHover ? 0.36 : 0.16}
                dashed
                dashSize={dash}
                gapSize={gap}
              />
            )}
          </group>
        );
      })}
    </>
  );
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

const QUALITY_KEY = 'dstr-quality';

/** Manual escape hatch: `?quality=lite|full` is remembered across reloads. */
function qualityOverride(): boolean | null {
  try {
    const query = new URLSearchParams(window.location.search).get('quality');
    if (query === 'lite' || query === 'full') {
      localStorage.setItem(QUALITY_KEY, query);
      return query === 'lite';
    }
    const saved = localStorage.getItem(QUALITY_KEY);
    if (saved === 'lite') return true;
    if (saved === 'full') return false;
  } catch {
    // Storage can be blocked (private mode); fall back to auto-detection.
  }
  return null;
}

/**
 * Headless CI runners and GPU-less machines render WebGL in software (SwiftShader,
 * llvmpipe, WARP, Microsoft Basic Render Driver). Detect that so the scene can
 * lower resolution and skip costly derived maps while keeping the same look.
 */
function detectSoftwareRenderer(): boolean {
  const override = qualityOverride();
  if (override !== null) return override;
  try {
    const c = document.createElement('canvas');
    const gl = (c.getContext('webgl2') || c.getContext('webgl')) as WebGL2RenderingContext | null;
    if (!gl) return false;
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const name = dbg
      ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL))
      : String(gl.getParameter(gl.RENDERER));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /swiftshader|llvmpipe|softpipe|software|basic render driver|\bwarp\b|mesa offscreen/i.test(name);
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

let closeupSunTexture: THREE.CanvasTexture | null = null;

/** Sun disc + halo used in the model close-up; the disc edge sits at 48% of the sprite radius. */
export const CLOSEUP_SUN_DISC_RATIO = 0.48;
function getCloseupSunTexture(): THREE.CanvasTexture {
  if (closeupSunTexture) return closeupSunTexture;
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,252,242,1)');
  g.addColorStop(0.36, 'rgba(255,244,214,1)');
  g.addColorStop(0.45, 'rgba(255,230,182,0.98)');
  g.addColorStop(0.48, 'rgba(255,214,156,0.82)');
  g.addColorStop(0.56, 'rgba(255,190,124,0.28)');
  g.addColorStop(0.72, 'rgba(236,158,96,0.08)');
  g.addColorStop(1, 'rgba(180,120,70,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  closeupSunTexture = new THREE.CanvasTexture(canvas);
  closeupSunTexture.colorSpace = THREE.SRGBColorSpace;
  return closeupSunTexture;
}

interface BackdropBody {
  /** Unit direction from the probe toward the body, in three.js world axes. */
  direction: [number, number, number];
  /** Real angular radius of the body as seen from the probe, in radians. */
  angularRadius: number;
}

interface CloseupBackdropProps {
  target: [number, number, number];
  radius: number;
  sun: BackdropBody;
  earth: BackdropBody;
  earthTextures: Record<string, THREE.Texture>;
  earthDetail?: PlanetDetailMaps;
  lite?: boolean;
}

/**
 * Deep-space backdrop for the model close-up. Earth and the Sun sit at fixed
 * world directions from the probe (not glued to the camera) and are drawn at
 * their real angular sizes, so a probe near the Sun sees a large Sun and a
 * sub-pixel Earth, while a cislunar probe sees a large Earth.
 */
function CloseupBackdrop({
  target,
  radius,
  sun,
  earth,
  earthTextures,
  earthDetail,
  lite = false,
}: CloseupBackdropProps) {
  const glow = useMemo(() => getCloseupSunTexture(), []);
  const layout = useMemo(() => {
    const R = Math.max(radius, 1e-4);
    // Far enough that camera parallax is small, close enough to stay inside the frustum.
    const D = R * 100;
    const targetV = new THREE.Vector3(target[0], target[1], target[2]);
    const sunDir = new THREE.Vector3(...sun.direction);
    if (sunDir.lengthSq() < 1e-12) sunDir.set(0, 0.4, 1);
    sunDir.normalize();
    const earthDir = new THREE.Vector3(...earth.direction);
    if (earthDir.lengthSq() < 1e-12) earthDir.set(1, 0, 0);
    earthDir.normalize();
    const minAngular = 0.0006; // keep a faint point visible at extreme distances
    const earthAngular = Math.max(earth.angularRadius, minAngular);
    const sunAngular = Math.max(sun.angularRadius, 0.001);
    const earthRadius = D * Math.tan(earthAngular);
    const sunHalfSize = (D * Math.tan(sunAngular)) / CLOSEUP_SUN_DISC_RATIO;
    return {
      earthPosition: targetV.clone().addScaledVector(earthDir, D),
      sunPosition: targetV.clone().addScaledVector(sunDir, D),
      earthRadius,
      sunHalfSize,
      sunDir: [sunDir.x, sunDir.y, sunDir.z] as [number, number, number],
    };
  }, [target, radius, sun, earth]);

  return (
    <>
      <group position={layout.earthPosition}>
        <PlanetBody
          visual={BODY_VISUALS.earth}
          radius={layout.earthRadius}
          timeMs={0}
          textures={earthTextures}
          detail={earthDetail}
          sunDir={layout.sunDir}
          forceFallback={!earthTextures[BODY_VISUALS.earth.texture]}
          lite={lite}
        />
      </group>
      <sprite position={layout.sunPosition} scale={[layout.sunHalfSize * 2, layout.sunHalfSize * 2, 1]}>
        <spriteMaterial
          map={glow}
          color="#fff4dc"
          transparent
          opacity={0.95}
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
  focusKey: string;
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
  /** Direction from the focused planet toward the Sun (null in the solar overview). */
  lightDir?: [number, number, number] | null;
}

function CameraRig({
  fitRadius,
  focusKey,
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
  lightDir = null,
}: RigProps) {
  const { camera, size } = useThree();
  const safeRef = useRef({ x: 0, y: 0 });
  const safeLastRef = useRef({ x: Number.NaN, y: Number.NaN, w: 0, h: 0, applied: false });
  const baseDistRef = useRef(1);
  const goal = useRef<{ pos: THREE.Vector3; target: THREE.Vector3; tolerance: number } | null>(null);
  const inspectRef = useRef<InspectTarget | null>(inspect);
  inspectRef.current = inspect;
  // Read the latest light direction when the framing effect runs, but never put
  // it in the dependency array: the clock ticks every second and would yank the
  // camera back from wherever the user rotated it.
  const lightDirRef = useRef(lightDir);
  lightDirRef.current = lightDir;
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
    const baseDir = new THREE.Vector3(0.42, 0.5, 0.76).normalize();
    let dir = baseDir;
    const ld = lightDirRef.current;
    if (ld) {
      const sun = new THREE.Vector3(ld[0], ld[1], ld[2]);
      if (sun.lengthSq() > 1e-10) {
        // System/Earth–Moon views: keep a three-quarter presentation angle but
        // place the camera mostly on the sunlit side so textures are visible
        // instead of showing a black night hemisphere for half the year.
        dir = sun.normalize().addScaledVector(baseDir, 0.55).normalize();
        if (dir.lengthSq() < 1e-8) dir = baseDir;
      }
    }
    const target = new THREE.Vector3(0, 0, 0);
    goal.current = {
      pos: target.clone().addScaledVector(dir, dist),
      target,
      tolerance: Math.max(fitRadius * 0.004, 1e-5),
    };
    cam.near = Math.max(1e-5, fitRadius * 0.0005);
    cam.far = Math.max(1e5, fitRadius * 200);
    cam.updateProjectionMatrix();
  }, [fitRadius, focusKey, frame, preset, scaleMode, resetNonce, size.width, size.height, camera, inspectActive]);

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
    cam.near = Math.max(1e-5, inspect.radius * 0.002);
    cam.far = Math.max(1e4, inspect.radius * 400);
    cam.updateProjectionMatrix();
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

    if (!inspectRef.current && follow && followTarget) {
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

interface SceneContentProps
  extends Omit<Props, 'frame' | 'preset' | 'scaleMode' | 'sizeMode' | 'showLabels' | 'localTracks'> {
  view: FrameView;
  fitRadius: number;
  selectedId: string | null;
  hoverId: string | null;
  matchIds: Set<string>;
  frame: FrameKind;
  preset: PresetKind;
  scaleMode: ScaleMode;
  sizeMode: SizeMode;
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
  /** Planet-centric probes for the open non-Earth system (null outside). */
  systemProbeLayout: PlanetSystemProbeLayout | null;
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
    sizeMode,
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
    systemProbeLayout,
  } = props;
  const atEarthMoon = frame === 'earthMoon';
  const isolated = inspectId !== null;
  const compressed = view.compressed;
  const systemId = useAppStore((s) => s.systemId);
  const moonId = useAppStore((s) => s.moonId);
  const focusMoon = moonId ? moonFocusFor(moonId) : null;
  const focusSystem = !focusMoon && systemId ? buildPlanetSystemLayout(systemId, time, sizeMode) : null;
  const focusActive = Boolean(focusMoon || focusSystem);
  const focusKey = focusMoon ? `moon:${moonId}` : focusSystem ? `system:${systemId}` : 'map';
  const sceneFitRadius = focusMoon
    ? focusMoon.fitRadius
    : focusSystem
      ? Math.max(focusSystem.fitRadius, systemProbeLayout?.fitRadius ?? 2.4)
      : fitRadius;
  const texIds = useMemo(() => {
    if (isolated) return ['earth'];
    if (focusMoon) return [focusMoon.def.id];
    if (focusSystem) {
      return [
        focusSystem.planetId,
        ...(SATELLITES_BY_PARENT[focusSystem.planetId] ?? []).map((s) => s.id),
      ];
    }
    return textureIdsForFrame(frame, preset, isolated);
  }, [frame, preset, isolated, focusMoon?.def.id, focusSystem?.planetId]);
  const overviewView = !focusActive && !atEarthMoon && !isolated;
  const { textures, details } = useSolarTextures(
    texIds,
    // Overview planets are only a few pixels wide: skip derived normal/roughness
    // maps there; focused systems, Earth–Moon and close-ups still get them.
    !softwareGL && !overviewView,
    512,
  );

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

  const focusParentPos = focusMoon
    ? state.bodies[focusMoon.parentId]?.pos ?? null
    : focusSystem
      ? state.bodies[focusSystem.planetId]?.pos ?? null
      : null;
  let focusSunDir: [number, number, number] = [0, 0.35, 1];
  if (focusParentPos && len(focusParentPos) > 1e-9) {
    const d = toThree(scale(focusParentPos, -1));
    const l = Math.hypot(d[0], d[1], d[2]) || 1;
    focusSunDir = [d[0] / l, d[1] / l, d[2] / l];
  }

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
  const satelliteItems = atEarthMoon
    ? []
    : view.bodies.flatMap((b) => {
        const defs = SATELLITES_BY_PARENT[b.def.id];
        const parentVisual = BODY_VISUALS[b.def.id];
        if (!defs || !parentVisual) return [];
        const parentPos = toThree(b.display);
        const parentRadius = fitRadius * solarDisplayFraction(b.def.id, sizeMode) * sizeFactor;
        return defs.map((sat) => {
          const dir = satelliteOffsetThree(sat, time, parentVisual.obliquityDeg);
          const orbitR = parentRadius * satelliteOrbitFactor(sat, parentVisual.radiusKm, sizeMode);
          return {
            id: sat.id,
            position: [
              parentPos[0] + dir[0] * orbitR,
              parentPos[1] + dir[1] * orbitR,
              parentPos[2] + dir[2] * orbitR,
            ] as [number, number, number],
            radius: parentRadius * satelliteRadiusFactor(sat, parentVisual.radiusKm, sizeMode),
          };
        });
      });

  const sunDirArr: [number, number, number] = [sunDirThree.x, sunDirThree.y, sunDirThree.z];

  const inspectSpec = inspectId ? probeModelForOrbit(inspectId) : null;
  const inspectItem = inspectId ? view.probes.find((p) => p.state.mission.id === inspectId) : undefined;
  const selectedProbeItem = selectedId
    ? view.probes.find((p) => p.state.mission.id === selectedId) ?? null
    : null;
  const focusSystemPlanetPos = focusSystem ? focusParentPos : null;
  let inspect: InspectTarget | null = null;
  let inspectSun: BackdropBody = { direction: [0, 0.4, 1], angularRadius: 0.00465 };
  let inspectEarth: BackdropBody = { direction: [1, 0, 0], angularRadius: 0 };
  let inspectAim: [number, number, number] | undefined;
  // In a planet-system view the planet is at the origin, so a probe close-up is
  // positioned at [0,0,0] and lit by the planet→Sun direction.
  const modelFitRadius = focusSystem ? sceneFitRadius : fitRadius;
  let earthDirForSystem: [number, number, number] = [0, 1, 0];
  if (focusSystem && focusSystemPlanetPos) {
    const delta = toThree(sub(view.earthHelio, focusSystemPlanetPos));
    const l = Math.hypot(delta[0], delta[1], delta[2]) || 1;
    earthDirForSystem = [delta[0] / l, delta[1] / l, delta[2] / l];
  }
  if (inspectId && inspectSpec && inspectItem) {
    const position: [number, number, number] = focusSystem ? [0, 0, 0] : toThree(inspectItem.display);
    const aimDir =
      focusSystem && focusSystemPlanetPos
        ? probeAimDirection(
            inspectSpec.aim,
            position,
            [earthDirForSystem[0] * 5, earthDirForSystem[1] * 5, earthDirForSystem[2] * 5],
            focusSunDir,
            'earthMoon',
          )
        : probeAimDirection(inspectSpec.aim, position, toThree(view.earthDisplay), sunDirArr, frame);
    inspectAim = aimDir;
    inspect = {
      id: inspectId,
      position,
      radius: probeModelWorldBounds(modelFitRadius, inspectSpec, 'selected') * inspectSpec.closeup,
      offsetDir: probeShowcaseViewDir(inspectSpec, aimDir),
    };
    if (focusSystem && focusSystemPlanetPos) {
      const planetAU = len(focusSystemPlanetPos);
      const earthAU = len(sub(view.earthHelio, focusSystemPlanetPos));
      if (planetAU > 1e-12) {
        inspectSun = {
          direction: focusSunDir,
          angularRadius: Math.asin(Math.min(1, BODY_VISUALS.sun.radiusKm / (planetAU * AU_KM))),
        };
      }
      if (earthAU > 1e-12) {
        inspectEarth = {
          direction: earthDirForSystem,
          angularRadius: Math.asin(
            Math.min(1, BODY_VISUALS.earth.radiusKm / (earthAU * AU_KM)),
          ),
        };
      }
    } else {
      // Use the probe's real heliocentric state rather than the display-space
      // position (which is compressed in the default distance mode).
      const probeAU = inspectItem.state.pos;
      const earthVecAU = sub(view.earthHelio, probeAU);
      const sunVecAU = scale(probeAU, -1);
      const earthAU = len(earthVecAU);
      const sunAU = len(sunVecAU);
      if (earthAU > 1e-12) {
        const e3 = toThree(earthVecAU);
        inspectEarth = {
          direction: [e3[0] / earthAU, e3[1] / earthAU, e3[2] / earthAU],
          angularRadius: Math.asin(Math.min(1, BODY_VISUALS.earth.radiusKm / (earthAU * AU_KM))),
        };
      }
      if (sunAU > 1e-12) {
        const s3 = toThree(sunVecAU);
        inspectSun = {
          direction: [s3[0] / sunAU, s3[1] / sunAU, s3[2] / sunAU],
          angularRadius: Math.asin(Math.min(1, BODY_VISUALS.sun.radiusKm / (sunAU * AU_KM))),
        };
      }
    }
  }

  const starfieldRadius = isolated && inspect ? Math.max(inspect.radius * 150, sceneFitRadius * 45) : sceneFitRadius * 45;

  return (
    <>
      <CameraBridge cameraRef={cameraRef} />
      <SunLightEmitter enabled={!atEarthMoon && !isolated && !focusActive} />
      <CameraRig
        fitRadius={sceneFitRadius}
        focusKey={focusKey}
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
        lightDir={focusActive ? focusSunDir : atEarthMoon ? sunDirArr : null}
      />
      <TrackballControls
        ref={controlsRef as never}
        makeDefault
        rotateSpeed={1.35}
        zoomSpeed={1.15}
        panSpeed={0.9}
        staticMoving={false}
        dynamicDampingFactor={0.16}
        minDistance={inspect ? inspect.radius * 0.8 : sceneFitRadius * 0.004}
        maxDistance={inspect ? inspect.radius * 40 : sceneFitRadius * 30}
      />

      <Starfield radius={starfieldRadius} />
      {isolated && inspect && (
        <CloseupBackdrop
          target={inspect.position}
          radius={inspect.radius}
          sun={inspectSun}
          earth={inspectEarth}
          earthTextures={textures}
          earthDetail={details.earth}
          lite={softwareGL}
        />
      )}

      {!isolated &&
        !focusActive &&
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
      {!isolated && !focusActive && atEarthMoon && moonOrbit.length > 2 && (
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

      {!isolated && focusSystem && systemProbeLayout && (
        <SystemProbeArcs
          probes={systemProbeLayout.probes}
          selectedId={selectedId}
          hoverId={hoverId}
          matchIds={matchIds}
          fitRadius={sceneFitRadius}
        />
      )}

      {!isolated &&
        (focusActive ? (
          focusMoon ? (
            <MoonFocusBodies
              key={`moon-${focusMoon.def.id}`}
              def={focusMoon.def}
              timeMs={time}
              textures={textures}
              details={details}
              sunDir={focusSunDir}
              lite={softwareGL}
            />
          ) : focusSystem ? (
            <PlanetSystemBodies
              key={`system-${focusSystem.planetId}`}
              layout={focusSystem}
              timeMs={time}
              textures={textures}
              details={details}
              sunDir={focusSunDir}
              lite={softwareGL}
            />
          ) : null
        ) : atEarthMoon ? (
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
        ) : (
          <SolarBodies
            key="solar"
            bodies={solarBodies}
            satellites={satelliteItems}
            fitRadius={fitRadius}
            sizeFactor={sizeFactor}
            sizeMode={sizeMode}
            timeMs={time}
            textures={textures}
            details={details}
            lite={softwareGL}
          />
        ))}

      <ProbeModels
        item={
          focusSystem && selectedProbeItem
            ? { state: selectedProbeItem.state, display: [0, 0, 0] as Vec3 }
            : selectedProbeItem
        }
        fitRadius={modelFitRadius}
        frame={frame}
        earthPosition={focusSystem ? [earthDirForSystem[0] * 5, earthDirForSystem[1] * 5, earthDirForSystem[2] * 5] : toThree(view.earthDisplay)}
        sunDirection={focusSystem ? focusSunDir : sunDirArr}
        isolated={isolated}
        lite={softwareGL}
        onReady={onModelReady}
        aimOverride={focusSystem ? inspectAim : undefined}
        systemFocus={Boolean(focusSystem)}
      />

      {!isolated &&
        !focusActive &&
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
        !focusActive &&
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
  sizeMode: SizeMode;
  selectedId: string | null;
  hoverId: string | null;
  matchIds: Set<string>;
  showLabels: boolean;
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
  sizeMode,
  selectedId,
  hoverId,
  matchIds,
  showLabels,
  onSelect,
  onHover,
  onEnterEarthMoon,
  onClusterZoom,
  zoomRatioRef,
}: OverlayProps) {
  const bodyFilter = useAppStore((s) => s.bodyFilter);
  const layerRef = useRef<HTMLDivElement>(null);
  const bodyHitsRef = useRef<Array<{ id: string; x: number; y: number; r: number; on: boolean }>>([]);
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
    new Map<string, { label: string; matched: boolean; approx: boolean }>(),
  );
  const atEarthMoon = frame === 'earthMoon';
  const earthRadius = fitRadius * earthMoonBodyFraction('earth');
  const moonRadius = fitRadius * earthMoonBodyFraction('moon');

  const bodyItems = view.bodies.filter((b) =>
    atEarthMoon ? b.def.id === 'earth' || b.def.id === 'moon' : b.def.id !== 'moon',
  );
  const probeItems = view.probes.filter(
    (item) => item.state.available && len(item.display) <= fitRadius * 1.04,
  );
  const moonDisplay = atEarthMoon ? view.bodies.find((b) => b.def.id === 'moon')?.display : undefined;
  const sizeFactor = atEarthMoon ? 1 : bodyVisualScale(view.compressed, preset);
  const bodyRadius = new Map<string, number>();
  for (const b of bodyItems) {
    const vis = BODY_VISUALS[b.def.id];
    if (!vis) continue;
    const r = atEarthMoon ? earthMoonBodyFraction(b.def.id) : solarDisplayFraction(b.def.id, sizeMode);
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
  const bodyWorld: Record<string, Vec3> = {};
  for (const b of bodyItems) {
    const pos = toThree(b.display);
    bodyWorld[b.def.id] = pos;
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
  const bodyWorldRef = useRef(bodyWorld);
  bodyWorldRef.current = bodyWorld;
  const selectedRef = useRef(selectedId);
  selectedRef.current = selectedId;
  const probeInfo = new Map<string, { label: string; matched: boolean; approx: boolean }>();
  for (const item of probeItems) {
    const id = item.state.mission.id;
    probeInfo.set(id, {
      label: `${item.state.approx ? '≈ ' : ''}${item.state.mission.labelZh ?? item.state.mission.nameZh}`,
      matched: matchIds.has(id),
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
      const bodyHits: Array<{ id: string; x: number; y: number; r: number; on: boolean }> = [];
      for (const [key, el] of nodesRef.current) {
        const pos = map[key];
        if (!pos) {
          el.style.visibility = 'hidden';
          screen.set(key, { x: 0, y: 0, on: false });
          continue;
        }
        const worldR = radii.get(key);
        let px = 0;
        if (worldR !== undefined) {
          const dist = Math.hypot(
            pos[0] - cam.position.x,
            pos[1] - cam.position.y,
            pos[2] - cam.position.z,
          );
          px = (worldR * focal) / Math.max(dist, 1e-6);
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
      // Body clicks use the real body centres (Earth–Moon labels are lifted above their body).
      for (const [id, pos] of Object.entries(bodyWorldRef.current)) {
        const worldR = radii.get(`body:${id}`);
        if (worldR === undefined) continue;
        const dist = Math.hypot(
          pos[0] - cam.position.x,
          pos[1] - cam.position.y,
          pos[2] - cam.position.z,
        );
        const px = (worldR * focal) / Math.max(dist, 1e-6);
        v.set(pos[0], pos[1], pos[2]).project(cam);
        const x = (v.x * 0.5 + 0.5) * W;
        const y = (-v.y * 0.5 + 0.5) * H;
        const visible = v.z > -1 && v.z < 1 && x > -120 && x < W + 120 && y > -80 && y < H + 80;
        bodyHits.push({ id, x, y, r: px, on: visible });
      }
      bodyHitsRef.current = bodyHits;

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
      const multi = placeClusterBadges(
        clusters.filter((c) => c.ids.length > 1),
        bodyHits
          .filter((b) => b.on)
          .map((b) => ({ id: b.id, x: b.x, y: b.y, r: Math.max(b.r, 3) })),
        48,
        22,
        2,
      );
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
        const label = el.querySelector<HTMLElement>('.m3-body-wrap, .mk-local');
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
        const labelX = (s?.x ?? 0) + 5;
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

  // Clicking the actual planet body (screen-space projection, not its label)
  // enters that planet system; drags still belong to TrackballControls.
  useEffect(() => {
    const host = layerRef.current?.parentElement;
    if (!host) return;
    let down: { x: number; y: number; ignore: boolean; probe: boolean } | null = null;
    const onDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      const target = e.target instanceof Element ? e.target : null;
      const clusterOrControl = !!target?.closest(
        '.m3-cluster, .view3d-controls, .scene-toolbar, .system-nav, .timebar, .inspect-hud, .detail-panel, .mission-list, .popover-panel, a, input, select, textarea',
      );
      const probe = !!target?.closest('.m3-probe');
      const otherButton = !!target?.closest('button, [role="button"]') && !probe;
      down = { x: e.clientX, y: e.clientY, ignore: clusterOrControl || otherButton, probe };
    };
    const onUp = (e: PointerEvent) => {
      const start = down;
      down = null;
      if (!start || start.ignore) return;
      if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 5) return;
      const rect = host.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const touch = e.pointerType === 'touch';
      let best: { id: string } | null = null;
      let bestD = Infinity;
      for (const h of bodyHitsRef.current) {
        if (!h.on) continue;
        // When a probe glyph overlaps a planet, only the visible sphere itself
        // wins; clicks elsewhere on the glyph still select the probe.
        const limit = start.probe
          ? Math.max(h.r + 1, 4)
          : Math.max(h.r + 8, touch ? 24 : 16);
        const d = Math.hypot(h.x - x, h.y - y);
        if (d <= limit && d < bestD) {
          best = h;
          bestD = d;
        }
      }
      if (!best) return;
      const store = useAppStore.getState();
      if (SATELLITE_BY_ID[best.id]) store.enterMoon(best.id);
      else store.enterSystem(best.id);
    };
    host.addEventListener('pointerdown', onDown);
    host.addEventListener('pointerup', onUp);
    return () => {
      host.removeEventListener('pointerdown', onDown);
      host.removeEventListener('pointerup', onUp);
    };
  }, []);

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
            <div key={key} ref={register(key)} className="mk-anchor" data-body-id={id}>
              <div className={`mk-local ${id}`}>{text}</div>
            </div>
          );
        }
        const majorBody = ['jupiter', 'saturn', 'uranus', 'neptune', 'pluto'].includes(id);
        const labelOn = id === 'sun' || id === 'earth' || preset === 'inner' || majorBody;
        const active = !!bodyFilter && bodySystemId(id) === bodyFilter;
        return (
          <div key={key} ref={register(key)} className="mk-anchor" data-body-id={id}>
            {labelOn && (
              <div className={`m3-body-wrap ${id === 'sun' ? 'sun' : 'planet'} ${active ? 'is-active' : ''}`}>
                <span className="m3-label">{b.def.nameZh}</span>
              </div>
            )}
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
        const labelText = `${approx ? '≈ ' : ''}${m.labelZh ?? m.nameZh}`;
        const cls = `m3-probe ${isSel ? 'is-sel' : ''} ${isHover ? 'is-hover' : ''} ${dim ? 'is-dim' : ''} ${approx ? 'is-approx' : ''}`;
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
              <ProbeGlyph kind={glyph} size={isSel ? 17 : 14} className="m3-glyph" approx={approx} />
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

interface SystemOverlayProps {
  cameraRef: { current: THREE.Camera | null };
  systemId: string;
  timeMs: number;
  sizeMode: SizeMode;
  probeLayout: PlanetSystemProbeLayout | null;
  selectedId: string | null;
  hoverId: string | null;
  matchIds: Set<string>;
  showLabels: boolean;
  onSelect: (id: string | null) => void;
  onHover: (id: string | null) => void;
}

/** Moon labels + planet-centric probe markers for a planet-system view. */
function SystemOverlay({
  cameraRef,
  systemId,
  timeMs,
  sizeMode,
  probeLayout,
  selectedId,
  hoverId,
  matchIds,
  showLabels,
  onSelect,
  onHover,
}: SystemOverlayProps) {
  const layerRef = useRef<HTMLDivElement>(null);
  const nodesRef = useRef(new Map<string, HTMLDivElement>());
  const hitsRef = useRef<Array<{ id: string; x: number; y: number; r: number; on: boolean }>>([]);
  const layout = buildPlanetSystemLayout(systemId, timeMs, sizeMode);
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const probesRef = useRef<PlanetSystemProbe[]>([]);
  probesRef.current = probeLayout?.probes ?? [];

  useEffect(() => {
    let raf = 0;
    const v = new THREE.Vector3();
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const cam = cameraRef.current;
      const layer = layerRef.current;
      const lay = layoutRef.current;
      if (!cam || !layer || !lay) return;
      const W = layer.clientWidth;
      const H = layer.clientHeight;
      if (!W || !H) return;
      const fov = (cam as THREE.PerspectiveCamera).fov ?? 40;
      const focal = H / (2 * Math.tan((fov * Math.PI) / 360));
      const hits: Array<{ id: string; x: number; y: number; r: number; on: boolean }> = [];
      for (const moon of lay.moons) {
        const el = nodesRef.current.get(`moon:${moon.def.id}`);
        if (!el) continue;
        const p: [number, number, number] = [
          moon.direction3[0] * moon.orbitRadius,
          moon.direction3[1] * moon.orbitRadius,
          moon.direction3[2] * moon.orbitRadius,
        ];
        const dist = Math.hypot(p[0] - cam.position.x, p[1] - cam.position.y, p[2] - cam.position.z);
        const px = (Math.max(moon.radius, 0.012) * focal) / Math.max(dist, 1e-6);
        el.style.setProperty('--label-offset', `${Math.min(Math.max(px + 8, 9), 140).toFixed(1)}px`);
        v.set(p[0], p[1], p[2]).project(cam);
        const x = (v.x * 0.5 + 0.5) * W;
        const y = (-v.y * 0.5 + 0.5) * H;
        const visible = v.z > -1 && v.z < 1 && x > -100 && x < W + 100 && y > -60 && y < H + 60;
        if (visible) {
          el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
          el.style.visibility = 'visible';
        } else {
          el.style.visibility = 'hidden';
        }
        hits.push({ id: moon.def.id, x, y, r: px, on: visible });
      }
      for (const probe of probesRef.current) {
        const el = nodesRef.current.get(`probe:${probe.id}`);
        if (!el) continue;
        v.set(probe.pos3[0], probe.pos3[1], probe.pos3[2]).project(cam);
        const x = (v.x * 0.5 + 0.5) * W;
        const y = (-v.y * 0.5 + 0.5) * H;
        const visible = v.z > -1 && v.z < 1 && x > -90 && x < W + 90 && y > -60 && y < H + 60;
        if (visible) {
          el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
          el.style.visibility = 'visible';
        } else {
          el.style.visibility = 'hidden';
        }
      }
      hitsRef.current = hits;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [cameraRef]);

  useEffect(() => {
    const host = layerRef.current?.parentElement;
    if (!host) return;
    let down: { x: number; y: number; ignore: boolean } | null = null;
    const isIgnored = (target: EventTarget | null) =>
      target instanceof Element &&
      !!target.closest('button, a, input, select, textarea, [role="button"]');
    const onDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      down = { x: e.clientX, y: e.clientY, ignore: isIgnored(e.target) };
    };
    const onUp = (e: PointerEvent) => {
      const start = down;
      down = null;
      if (!start || start.ignore) return;
      if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 5) return;
      const rect = host.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const touch = e.pointerType === 'touch';
      let best: { id: string } | null = null;
      let bestD = Infinity;
      for (const h of hitsRef.current) {
        if (!h.on) continue;
        const limit = Math.max(h.r + 10, touch ? 28 : 18);
        const d = Math.hypot(h.x - x, h.y - y);
        if (d <= limit && d < bestD) {
          best = h;
          bestD = d;
        }
      }
      if (best) useAppStore.getState().enterMoon(best.id);
    };
    host.addEventListener('pointerdown', onDown);
    host.addEventListener('pointerup', onUp);
    return () => {
      host.removeEventListener('pointerdown', onDown);
      host.removeEventListener('pointerup', onUp);
    };
  }, []);

  if (!layout) return null;
  const probes = probeLayout?.probes ?? [];
  return (
    <div ref={layerRef} className="marker-layer system-overlay" aria-label="行星系标记">
      {layout.moons.map((moon) => {
        const key = `moon:${moon.def.id}`;
        return (
          <div
            key={key}
            ref={(el) => {
              if (el) nodesRef.current.set(key, el);
              else nodesRef.current.delete(key);
            }}
            className="mk-anchor"
            data-moon-id={moon.def.id}
          >
            <div className="m3-body-wrap planet">
              <span className="m3-label">{moon.def.nameZh}</span>
            </div>
          </div>
        );
      })}
      {probes.map((item) => {
        const p = item.state;
        const m = p.mission;
        const id = item.id;
        const key = `probe:${id}`;
        const isSel = id === selectedId;
        const isHover = id === hoverId;
        const dim = !matchIds.has(id) && !isSel && !isHover;
        const approx = p.approx;
        const cls = `m3-probe system-probe ${isSel ? 'is-sel' : ''} ${isHover ? 'is-hover' : ''} ${dim ? 'is-dim' : ''} ${approx ? 'is-approx' : ''}`;
        const labelText = `${approx ? '≈ ' : ''}${m.labelZh ?? m.nameZh}`;
        return (
          <div
            key={key}
            ref={(el) => {
              if (el) nodesRef.current.set(key, el);
              else nodesRef.current.delete(key);
            }}
            className="mk-anchor"
            data-probe-id={id}
          >
            <button
              type="button"
              className={cls}
              aria-label={`${m.nameZh}${isSel ? '，已选中' : '，查看详情'}`}
              title={m.labelZh ?? m.nameZh}
              onClick={(e) => {
                e.stopPropagation();
                // A moon's small disc can sit under a probe glyph; clicking the
                // moon itself still zooms into the satellite.
                const layer = layerRef.current;
                if (layer) {
                  const rect = layer.getBoundingClientRect();
                  const x = e.clientX - rect.left;
                  const y = e.clientY - rect.top;
                  const onMoon = hitsRef.current.find(
                    (h) => h.on && Math.hypot(h.x - x, h.y - y) <= Math.max(h.r + 8, 16),
                  );
                  if (onMoon) {
                    useAppStore.getState().enterMoon(onMoon.id);
                    return;
                  }
                }
                onSelect(id);
              }}
              onPointerEnter={() => onHover(id)}
              onPointerLeave={() => {
                if (useAppStore.getState().hoverId === id) onHover(null);
              }}
            >
              <span className="m3-halo" aria-hidden="true" />
              <ProbeGlyph kind={probeGlyphKind(m)} size={isSel ? 17 : 14} className="m3-glyph" approx={approx} />
              <span
                className="m3-label"
                style={{
                  display: showLabels && probes.length <= 3 || isSel || isHover ? undefined : 'none',
                }}
              >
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
    sizeMode,
    showAllTracks,
    showLabels,
    tracks,
    localTracks,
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
  const systemId = useAppStore((s) => s.systemId);
  const moonId = useAppStore((s) => s.moonId);
  const systemProbeLayout = useMemo(
    () =>
      systemId && !moonId
        ? buildPlanetSystemProbes(systemId, state, snapshot, time, sizeMode, localTracks)
        : null,
    [systemId, moonId, state, snapshot, time, sizeMode, localTracks],
  );
  const focusActive = Boolean(systemId || moonId);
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
  const selectedModel = selectedId ? probeModelForOrbit(selectedId) : null;
  const selectedModelInFrame = selectedModel ? probeModelSupportsFrame(selectedModel, frame) : false;
  const selectedInView = Boolean(
    selectedProbe &&
      selectedProbe.state.available &&
      (focusActive || len(selectedProbe.display) <= view.fitRadius * 1.04),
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
      data-system={systemId ?? undefined}
      data-moon={moonId ?? undefined}
      data-render-mode={softwareGL ? 'lite' : 'full'}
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
          sizeMode={sizeMode}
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
          systemProbeLayout={systemProbeLayout}
        />
      </Canvas>

      {!focusActive && (
        <MarkerOverlay
          cameraRef={cameraRef}
          view={view}
          fitRadius={view.fitRadius}
          frame={frame}
          preset={preset}
          sizeMode={sizeMode}
          selectedId={selectedId}
          hoverId={hoverId}
          matchIds={matchIds}
          showLabels={showLabels}
          onSelect={onSelect}
          onHover={onHover}
          onEnterEarthMoon={onEnterEarthMoon}
          onClusterZoom={handleClusterZoom}
          zoomRatioRef={zoomRatioRef}
        />
      )}
      {systemId && !moonId && inspectId === null && (
        <SystemOverlay
          cameraRef={cameraRef}
          systemId={systemId}
          timeMs={time}
          sizeMode={sizeMode}
          probeLayout={systemProbeLayout}
          selectedId={selectedId}
          hoverId={hoverId}
          matchIds={matchIds}
          showLabels={showLabels}
          onSelect={onSelect}
          onHover={onHover}
        />
      )}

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
