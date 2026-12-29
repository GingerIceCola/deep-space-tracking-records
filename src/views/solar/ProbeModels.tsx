import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Environment, Lightformer } from '@react-three/drei';
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import {
  PROBE_LAYER,
  probeAimDirection,
  probeAttitudeQuaternion,
  probeModelForOrbit,
  probeModelSupportsFrame,
  probeModelWorldSize,
  type ProbeModelAsset,
  type ProbeModelSpec,
} from '../../lib/probeModels';
import { probeMaterialOverride } from '../../lib/probeMaterials';
import type { FrameKind, FrameView } from '../../lib/scene';

const UP: [number, number, number] = [0, 1, 0];

const ENV_DOME_VERT = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const ENV_DOME_FRAG = /* glsl */ `
  varying vec3 vDir;
  void main() {
    float h = clamp(vDir.y * 0.5 + 0.5, 0.0, 1.0);
    vec3 bottom = vec3(0.008, 0.011, 0.016);
    vec3 horizon = vec3(0.035, 0.048, 0.068);
    vec3 top = vec3(0.085, 0.115, 0.16);
    vec3 col = h < 0.5
      ? mix(bottom, horizon, smoothstep(0.0, 0.5, h))
      : mix(horizon, top, smoothstep(0.5, 1.0, h));
    gl_FragColor = vec4(col, 1.0);
  }
`;

interface PreparedAsset {
  scene: THREE.Group;
}

/** Parsed GLBs stay cached across selections and 2D/3D switches; only the chosen probe is ever drawn. */
const assetCache = new Map<string, Promise<PreparedAsset>>();

function prepareAsset(gltf: GLTF): PreparedAsset {
  const scene = gltf.scene;
  const strip: THREE.Object3D[] = [];
  scene.traverse((obj) => {
    if ((obj as THREE.Light).isLight || (obj as THREE.Camera).isCamera) {
      strip.push(obj);
      return;
    }
    if (!(obj instanceof THREE.Mesh)) return;
    // Probe meshes live on their own render layer (see LayerRenderLoop in Solar3D):
    // they draw after the planets with a cleared depth buffer, so an enlarged
    // planet never swallows the probe while the model still self-occludes.
    obj.layers.set(PROBE_LAYER);
    obj.castShadow = false;
    obj.receiveShadow = false;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const m of mats) {
      // Keep authored PBR values from the offline pipeline; per-material looks
      // are tuned on the clone (SelectedProbeModel) so the cached asset stays generic.
      m.envMapIntensity = 1;
    }
  });
  strip.forEach((obj) => obj.removeFromParent());
  return { scene };
}

/**
 * Untextured gold/white NASA materials read as flat plastic without any
 * micro variation. A cheap object-space value-noise modulates roughness and
 * albedo slightly so environment reflections break up across large surfaces.
 */
function applyMicroSurface(m: THREE.MeshStandardMaterial): void {
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vDstrObj;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvDstrObj = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vDstrObj;
float dstrHash(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}
float dstrNoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  vec3 u = f * f * (3.0 - 2.0 * f);
  float a = mix(dstrHash(i), dstrHash(i + vec3(1.0, 0.0, 0.0)), u.x);
  float b = mix(dstrHash(i + vec3(0.0, 1.0, 0.0)), dstrHash(i + vec3(1.0, 1.0, 0.0)), u.x);
  float c = mix(dstrHash(i + vec3(0.0, 0.0, 1.0)), dstrHash(i + vec3(1.0, 0.0, 1.0)), u.x);
  float d = mix(dstrHash(i + vec3(0.0, 1.0, 1.0)), dstrHash(i + vec3(1.0, 1.0, 1.0)), u.x);
  return mix(mix(a, b, u.y), mix(c, d, u.y), u.z);
}`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
float dstrN = dstrNoise(vDstrObj * 13.0) * 0.6 + dstrNoise(vDstrObj * 31.0) * 0.4;
roughnessFactor = clamp(roughnessFactor * (0.82 + 0.36 * dstrN), 0.05, 1.0);
diffuseColor.rgb *= 0.93 + 0.14 * dstrN;`,
      );
  };
  m.customProgramCacheKey = () => 'dstr-probe-micro-v1';
  m.needsUpdate = true;
}

/** Applies curated overrides and material hygiene to one cloned material. */
function tuneProbeMaterial(asset: ProbeModelAsset, m: THREE.Material, lite = false): void {
  if (!(m instanceof THREE.MeshStandardMaterial)) return;
  const name = (m.name || '').toLowerCase();
  const ov = probeMaterialOverride(asset, name);
  if (ov?.metalness !== undefined) m.metalness = ov.metalness;
  if (ov?.roughness !== undefined) m.roughness = ov.roughness;
  if (ov?.color) m.color.set(ov.color);
  m.envMapIntensity = ov?.envMapIntensity ?? (m.metalness > 0.45 ? 1.15 : 0.9);
  // Stray transparent/alpha-test materials caused sorting flicker with the two-pass layer render.
  m.transparent = false;
  m.opacity = 1;
  m.depthWrite = true;
  m.alphaTest = 0;
  const smoothOptical = /mirror|reflector|gold-nofoil/.test(name);
  if (!lite && !m.map && !m.normalMap && !m.roughnessMap && !smoothOptical) applyMicroSurface(m);
}

function loadAsset(url: string): Promise<PreparedAsset> {
  let pending = assetCache.get(url);
  if (!pending) {
    pending = new GLTFLoader()
      .loadAsync(url)
      .then(prepareAsset)
      .catch((err) => {
        assetCache.delete(url);
        throw err;
      });
    assetCache.set(url, pending);
  }
  return pending;
}

function toThree(p: FrameView['probes'][number]['display']): [number, number, number] {
  return [p[0], p[2], p[1]];
}

interface SelectedProbeModelProps {
  spec: ProbeModelSpec;
  template: THREE.Group;
  position: [number, number, number];
  aimDir: [number, number, number];
  fitRadius: number;
  lite?: boolean;
}

/** The single visible 3D model: always the currently selected probe. */
function SelectedProbeModel({ spec, template, position, aimDir, fitRadius, lite = false }: SelectedProbeModelProps) {
  const groupRef = useRef<THREE.Group>(null);
  const scale = probeModelWorldSize(fitRadius, spec, 'selected');

  // Clone nodes/materials per selection; geometry and textures stay shared with the cache.
  const { object, materials } = useMemo(() => {
    const clone = template.clone(true);
    const cloned: THREE.Material[] = [];
    clone.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      const src = Array.isArray(obj.material) ? obj.material : [obj.material];
      const mats = src.map((m) => {
        const c = m.clone();
        tuneProbeMaterial(spec.asset, c, lite);
        return c;
      });
      obj.material = Array.isArray(obj.material) ? mats : mats[0];
      cloned.push(...mats);
    });
    return { object: clone, materials: cloned };
  }, [template, spec.asset, lite]);

  useEffect(() => () => materials.forEach((m) => m.dispose()), [materials]);

  const spin = spec.spin ?? 0;
  const spinRef = useRef(0);
  const [ax, ay, az] = aimDir;

  const applyAttitude = (angle: number) => {
    const g = groupRef.current;
    if (!g) return;
    const q = probeAttitudeQuaternion([ax, ay, az], UP, angle);
    g.quaternion.set(q[0], q[1], q[2], q[3]);
  };

  useLayoutEffect(() => {
    applyAttitude(spinRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ax, ay, az]);

  useFrame((_, delta) => {
    if (spin === 0) return;
    spinRef.current += spin * Math.min(delta, 0.1);
    applyAttitude(spinRef.current);
  });

  return (
    <group ref={groupRef} position={position} scale={scale}>
      <primitive object={object} />
    </group>
  );
}

/** Fill from the viewer's side so the face turned to the camera stays readable. */
function CameraFillLight({ position, fitRadius }: { position: [number, number, number]; fitRadius: number }) {
  const lightRef = useRef<THREE.PointLight>(null);
  const camera = useThree((s) => s.camera);
  const v = useMemo(() => new THREE.Vector3(), []);

  useFrame(() => {
    const light = lightRef.current;
    if (!light) return;
    v.set(camera.position.x - position[0], camera.position.y - position[1], camera.position.z - position[2]);
    if (v.lengthSq() < 1e-12) return;
    v.normalize().multiplyScalar(Math.max(fitRadius * 0.35, 0.01));
    light.position.set(position[0] + v.x, position[1] + v.y, position[2] + v.z);
  });

  return <pointLight ref={lightRef} intensity={1.25} decay={0} color="#dfe6ef" />;
}

/** Cool edge light from behind the model so sunlit and shadowed sides separate. */
function RimLight({ position, fitRadius }: { position: [number, number, number]; fitRadius: number }) {
  const lightRef = useRef<THREE.PointLight>(null);
  const camera = useThree((s) => s.camera);
  const v = useMemo(() => new THREE.Vector3(), []);

  useFrame(() => {
    const light = lightRef.current;
    if (!light) return;
    v.set(
      camera.position.x - position[0],
      camera.position.y - position[1],
      camera.position.z - position[2],
    );
    if (v.lengthSq() < 1e-12) return;
    v.normalize();
    const reach = Math.max(fitRadius * 2.4, 1e-3);
    light.position.set(
      position[0] - v.x * reach,
      position[1] - v.y * reach + Math.max(fitRadius * 0.35, 1e-3),
      position[2] - v.z * reach,
    );
  });

  return <pointLight ref={lightRef} intensity={3.4} decay={0} color="#a8c6f2" />;
}

interface ProbeModelsProps {
  /** The selected probe, if it is currently inside the frame. Null for unmodeled missions. */
  item: FrameView['probes'][number] | null;
  fitRadius: number;
  frame: FrameKind;
  /** Earth centre in three.js scene coordinates. */
  earthPosition: [number, number, number];
  /** Unit vector pointing from the Earth–Moon frame toward the Sun. */
  sunDirection: [number, number, number];
  /** True in model close-up: bodies are hidden, so the model brings its own key light. */
  isolated?: boolean;
  /** Software WebGL fallback: cheap environment capture and no procedural micro shaders. */
  lite?: boolean;
  /** Reports the mission id whose model is on screen, or null while loading/failed/absent. */
  onReady: (missionId: string | null) => void;
  /** Planet-system close-up: the probe is at the origin and lit by the planet→Sun vector. */
  systemFocus?: boolean;
  aimOverride?: [number, number, number];
}

/**
 * Loads the selected probe's GLB on demand (so "近看" is instant) but only
 * renders it inside the isolated model close-up. The overview always keeps
 * the lightweight monochrome glyph, even for modeled missions.
 */
export default function ProbeModels({
  item,
  fitRadius,
  frame,
  earthPosition,
  sunDirection,
  isolated = false,
  lite = false,
  onReady,
  systemFocus = false,
  aimOverride,
}: ProbeModelsProps) {
  const missionId = item?.state.mission.id ?? null;
  const spec = missionId ? probeModelForOrbit(missionId) : null;
  // Some models make sense only in one frame (lunar probes), so never fetch them elsewhere.
  const url = spec && probeModelSupportsFrame(spec, frame) ? spec.url : null;
  const [loaded, setLoaded] = useState<{ url: string; asset: PreparedAsset } | null>(null);

  useEffect(() => {
    if (!missionId || !url) {
      setLoaded(null);
      onReady(null);
      return;
    }
    let cancelled = false;
    onReady(null);
    loadAsset(url)
      .then((asset) => {
        if (cancelled) return;
        setLoaded({ url, asset });
        onReady(missionId);
      })
      .catch((err) => {
        if (cancelled) return;
        console.warn('[probe-models] falling back to the line glyph:', err);
        setLoaded(null);
        onReady(null);
      });
    return () => {
      cancelled = true;
    };
  }, [missionId, url, onReady]);

  if (!item || !spec || !url || !loaded || loaded.url !== url) return null;
  // The overview keeps the line glyph; the 3D model belongs to the close-up only.
  if (!isolated) return null;

  const position = toThree(item.display);
  const aimDir =
    aimOverride ??
    probeAimDirection(spec.aim, position, earthPosition, sunDirection, systemFocus ? 'earthMoon' : frame);
  // Real direction toward the Sun for this probe: origin in the solar frame,
  // the ephemeris Earth→Sun direction in the Earth–Moon frame, or the
  // planet→Sun direction in a planet-system close-up.
  const toSun = systemFocus
    ? new THREE.Vector3(sunDirection[0], sunDirection[1], sunDirection[2])
    : frame === 'solar'
      ? new THREE.Vector3(-position[0], -position[1], -position[2])
      : new THREE.Vector3(sunDirection[0], sunDirection[1], sunDirection[2]);
  if (toSun.lengthSq() < 1e-12) toSun.set(1, 0, 0);
  toSun.normalize();
  const keyPos: [number, number, number] = [toSun.x * 5, toSun.y * 5, toSun.z * 5];
  const fillPos: [number, number, number] = [toSun.x * -4, toSun.y * -2 + 2, toSun.z * -4];
  const sunPos: [number, number, number] =
    frame === 'solar' && !systemFocus
      ? [0, 0, 0]
      : [toSun.x * fitRadius * 8, toSun.y * fitRadius * 8, toSun.z * fitRadius * 8];
  // Direction from the selected probe toward Earth powers the blue bounce card
  // in the procedural environment (and keeps reflections physically grounded).
  const toEarth = new THREE.Vector3(
    earthPosition[0] - position[0],
    earthPosition[1] - position[1],
    earthPosition[2] - position[2],
  );
  if (toEarth.lengthSq() < 1e-12) toEarth.set(0, 1, 0);
  toEarth.normalize();
  const earthPos: [number, number, number] = [toEarth.x * 5, toEarth.y * 5, toEarth.z * 5];

  return (
    <>
      {/* Procedural reflections aligned with the actual Sun and Earth: no HDR, no network. */}
      <Environment
        key={`env-${missionId}`}
        resolution={lite ? 32 : 256}
        frames={1}
        environmentIntensity={isolated ? 1.0 : 0.72}
      >
        <mesh scale={60}>
          <sphereGeometry args={[1, 32, 16]} />
          <shaderMaterial
            vertexShader={ENV_DOME_VERT}
            fragmentShader={ENV_DOME_FRAG}
            side={THREE.BackSide}
            depthWrite={false}
          />
        </mesh>
        <Lightformer
          form="circle"
          intensity={12}
          color="#fff4e2"
          position={keyPos}
          scale={[2.4, 2.4, 1]}
          target={[0, 0, 0]}
        />
        <Lightformer
          form="rect"
          intensity={2.8}
          color="#ffe9cb"
          position={keyPos}
          scale={[9, 9, 1]}
          target={[0, 0, 0]}
        />
        <Lightformer
          form="rect"
          intensity={0.7}
          color="#a4bdd9"
          position={fillPos}
          scale={[8, 6, 1]}
          target={[0, 0, 0]}
        />
        <Lightformer
          form="circle"
          intensity={1.1}
          color="#6aa4ff"
          position={earthPos}
          scale={[4, 4, 1]}
          target={[0, 0, 0]}
        />
        <Lightformer
          form="rect"
          intensity={0.45}
          color="#c9d8ea"
          position={[0, 7, 0]}
          scale={[12, 3, 1]}
          target={[0, 0, 0]}
        />
      </Environment>
      {/* In close-up the planets are hidden, so the model carries its own light rig:
          the Sun stays the key and a weak neutral fill keeps the dark side legible. */}
      {isolated && (
        <>
          <ambientLight intensity={0.15} color="#c7d2e0" />
          <pointLight position={sunPos} intensity={14} decay={0} color="#fff1dc" />
          <CameraFillLight position={position} fitRadius={fitRadius} />
          <RimLight position={position} fitRadius={probeModelWorldSize(fitRadius, spec, 'selected')} />
        </>
      )}
      <SelectedProbeModel
        key={missionId}
        spec={spec}
        template={loaded.asset.scene}
        position={position}
        aimDir={aimDir}
        fitRadius={fitRadius}
        lite={lite}
      />
    </>
  );
}
