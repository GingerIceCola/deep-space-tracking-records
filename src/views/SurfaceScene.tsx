import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { Environment, Lightformer, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { formatDate, formatLatLon, formatOdometer } from '../lib/format';
import { probeMaterialOverride } from '../lib/probeMaterials';
import { probeModelFor } from '../lib/probeModels';
import type { Manifest } from '../lib/schema';
import { surfaceAssetForMission, type SurfaceSceneKind } from '../lib/surfaceSites';
import {
  MARS_PRESETS,
  buildRockGeometry,
  buildTerrainGeometry,
  scatterRocks,
  type MarsScenePreset,
  type RockInstance,
} from './surface/terrain';

interface Props {
  manifest: Manifest;
  missionId: string;
  onClose: () => void;
}

const QUALITY_KEY = 'dstr-quality';

function webglSupported(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl') || c.getContext('experimental-webgl'));
  } catch {
    return false;
  }
}

function detectSoftwareRenderer(): boolean {
  try {
    const q = new URLSearchParams(window.location.search).get('quality');
    if (q === 'lite' || q === 'full') localStorage.setItem(QUALITY_KEY, q);
    const saved = localStorage.getItem(QUALITY_KEY);
    if (saved === 'lite') return true;
    if (saved === 'full') return false;
  } catch {
    // storage can be blocked
  }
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

const SUN_DIR: Record<SurfaceSceneKind, [number, number, number]> = {
  gale: [-0.58, 0.42, 0.7],
  jezero: [-0.5, 0.46, 0.73],
};

const ROVER_POSES: Record<string, { yaw: number; length: number; shiftX?: number; shiftZ?: number }> = {
  curiosity: { yaw: -0.44, length: 3.0 },
  perseverance: { yaw: -0.4, length: 3.0 },
};

const SKY_VERT = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SKY_FRAG = /* glsl */ `
  uniform vec3 uHorizon;
  uniform vec3 uMid;
  uniform vec3 uZenith;
  uniform vec3 uSunColor;
  uniform vec3 uSunDir;
  varying vec3 vDir;
  void main() {
    vec3 dir = normalize(vDir);
    float h = clamp(dir.y, 0.0, 1.0);
    vec3 sky = mix(uHorizon, uMid, smoothstep(0.0, 0.28, h));
    sky = mix(sky, uZenith, smoothstep(0.18, 0.9, h));
    float sd = max(dot(dir, normalize(uSunDir)), 0.0);
    float disc = smoothstep(0.99945, 0.9998, sd);
    vec3 col = sky + uSunColor * (disc * 2.8 + pow(sd, 46.0) * 0.34 + pow(sd, 6.0) * 0.1);
    col = mix(col, uHorizon, smoothstep(0.12, 0.0, h) * 0.42);
    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

interface SkyDomeProps {
  preset: MarsScenePreset;
  sunDir: [number, number, number];
}

function SkyDome({ preset, sunDir }: SkyDomeProps) {
  const uniforms = useMemo(
    () => ({
      uHorizon: { value: new THREE.Color(preset.skyHorizon) },
      uMid: { value: new THREE.Color(preset.skyMid) },
      uZenith: { value: new THREE.Color(preset.skyZenith) },
      uSunColor: { value: new THREE.Color(preset.sunrise) },
      uSunDir: { value: new THREE.Vector3(...sunDir).normalize() },
    }),
    [preset, sunDir],
  );
  return (
    <mesh renderOrder={-100} frustumCulled={false}>
      <sphereGeometry args={[420, 48, 24]} />
      <shaderMaterial
        vertexShader={SKY_VERT}
        fragmentShader={SKY_FRAG}
        uniforms={uniforms}
        side={THREE.BackSide}
        depthWrite={false}
        fog={false}
      />
    </mesh>
  );
}

function TerrainMesh({ preset, lite }: { preset: MarsScenePreset; lite: boolean }) {
  const geometry = useMemo(
    () => buildTerrainGeometry(preset, 360, lite ? 96 : 176),
    [preset, lite],
  );
  const material = useMemo(
    () =>
      lite
        ? new THREE.MeshLambertMaterial({ vertexColors: true })
        : new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.97, metalness: 0 }),
    [lite],
  );
  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material],
  );
  return <mesh geometry={geometry} material={material} receiveShadow castShadow={false} />;
}

interface RockFieldProps {
  preset: MarsScenePreset;
  count: number;
  boulders: boolean;
  lite: boolean;
}

function RockField({ preset, count, boulders, lite }: RockFieldProps) {
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const rocks = useMemo(() => scatterRocks(preset, count, boulders), [preset, count, boulders]);
  const geometry = useMemo(
    () => buildRockGeometry(preset.seed + (boulders ? 3 : 11)),
    [preset.seed, boulders],
  );
  const material = useMemo(
    () =>
      lite
        ? new THREE.MeshLambertMaterial({ color: '#ffffff', flatShading: true })
        : new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.95, metalness: 0, flatShading: true }),
    [lite],
  );
  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material],
  );

  useLayoutEffect(() => {
    const mesh = meshRef.current;
    if (!mesh) return;
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    rocks.forEach((rock: RockInstance, i) => {
      dummy.position.set(rock.x, rock.y, rock.z);
      dummy.rotation.set(0, rock.yaw, 0);
      dummy.scale.set(rock.sx, rock.sy, rock.sz);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      color.setRGB(rock.color[0], rock.color[1], rock.color[2]);
      mesh.setColorAt(i, color);
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [rocks]);

  return (
    <instancedMesh
      ref={meshRef}
      args={[geometry, material, rocks.length]}
      castShadow={!lite || boulders}
      receiveShadow
      frustumCulled={false}
    />
  );
}

function DustMotes({
  preset,
  count,
  active,
}: {
  preset: MarsScenePreset;
  count: number;
  active: boolean;
}) {
  const geometry = useMemo(() => {
    const positions = new Float32Array(count * 3);
    let seed = preset.seed * 131;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < count; i++) {
      const angle = rand() * Math.PI * 2;
      const radius = 1.5 + rand() * 9;
      positions[i * 3] = Math.cos(angle) * radius;
      positions[i * 3 + 1] = 0.15 + rand() * 2.8;
      positions[i * 3 + 2] = Math.sin(angle) * radius;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    return geo;
  }, [preset.seed, count]);
  useEffect(() => () => geometry.dispose(), [geometry]);

  useFrame((_, delta) => {
    if (!active) return;
    const pos = geometry.attributes.position as THREE.BufferAttribute;
    const arr = pos.array as Float32Array;
    for (let i = 0; i < arr.length; i += 3) {
      arr[i] += delta * 0.035;
      arr[i + 1] += delta * 0.022;
      if (arr[i + 1] > 3.1) arr[i + 1] = 0.1;
    }
    pos.needsUpdate = true;
  });

  return (
    <points geometry={geometry} frustumCulled={false}>
      <pointsMaterial
        color={preset.skyHorizon}
        size={0.024}
        sizeAttenuation
        transparent
        opacity={0.34}
        depthWrite={false}
      />
    </points>
  );
}

function createBlobShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(0,0,0,0.62)');
  g.addColorStop(0.45, 'rgba(0,0,0,0.35)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Blends the rover into the regolith with a soft contact shadow beneath the wheels. */
function RoverContactShadow() {
  const texture = useMemo(() => createBlobShadowTexture(), []);
  useEffect(() => () => texture.dispose(), [texture]);
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.018, 0.05]} scale={[3.9, 2.5, 1]} renderOrder={1}>
      <planeGeometry args={[1, 1]} />
      <meshBasicMaterial map={texture} transparent opacity={0.7} depthWrite={false} color="#000000" />
    </mesh>
  );
}

interface RoverModelProps {
  missionId: string;
  lite: boolean;
  onError: () => void;
}

function RoverModel({ missionId, lite, onError }: RoverModelProps) {
  const [template, setTemplate] = useState<THREE.Group | null>(null);

  useEffect(() => {
    let alive = true;
    setTemplate(null);
    const spec = probeModelFor(missionId);
    if (!spec || !spec.surfaceOnly) {
      onError();
      return;
    }
    new GLTFLoader()
      .loadAsync(spec.url)
      .then((gltf) => {
        if (!alive) return;
        const root = gltf.scene;
        const pose = ROVER_POSES[missionId] ?? { yaw: -0.42, length: 3.0 };
        root.traverse((obj) => {
          if (!(obj instanceof THREE.Mesh)) return;
          obj.castShadow = true;
          obj.receiveShadow = true;
          const src = Array.isArray(obj.material) ? obj.material : [obj.material];
          const mats = src.map((m) => {
            if (!(m instanceof THREE.MeshStandardMaterial)) return m;
            const c = m.clone();
            const name = (c.name || '').toLowerCase();
            const ov = probeMaterialOverride(spec.asset, name);
            if (ov?.metalness !== undefined) c.metalness = ov.metalness;
            if (ov?.roughness !== undefined) c.roughness = ov.roughness;
            if (ov?.color) c.color.set(ov.color);
            c.envMapIntensity = ov?.envMapIntensity ?? (c.metalness > 0.45 ? 1.08 : 0.82);
            c.transparent = false;
            c.opacity = 1;
            c.depthWrite = true;
            c.alphaTest = 0;
            c.needsUpdate = true;
            return c;
          });
          obj.material = Array.isArray(obj.material) ? mats : mats[0];
        });

        // Normalize orientation & size, then ground the wheels at y = 0.
        root.updateMatrixWorld(true);
        const rawBox = new THREE.Box3().setFromObject(root);
        const rawSize = rawBox.getSize(new THREE.Vector3());
        const rawLen = Math.max(rawSize.x, rawSize.z, 1e-4);
        const scale = pose.length / rawLen;
        root.scale.setScalar(scale);
        root.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(root);
        const center = box.getCenter(new THREE.Vector3());
        root.position.x -= center.x + (pose.shiftX ?? 0);
        root.position.z -= center.z + (pose.shiftZ ?? 0);
        root.position.y -= box.min.y;
        const wrapper = new THREE.Group();
        wrapper.add(root);
        wrapper.rotation.y = pose.yaw;
        wrapper.position.y = 0.015;
        setTemplate(wrapper);
      })
      .catch((err) => {
        console.warn('[surface-scene] rover model failed:', err);
        if (alive) onError();
      });
    return () => {
      alive = false;
    };
  }, [missionId, onError]);

  useEffect(
    () => () => {
      template?.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh)) return;
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        mats.forEach((m) => m.dispose());
      });
    },
    [template],
  );

  if (!template) return null;
  return <primitive object={template} />;
}

interface WorldProps {
  preset: MarsScenePreset;
  missionId: string;
  lite: boolean;
  mobile: boolean;
  reduceMotion: boolean;
  onModelError: () => void;
}

function SurfaceWorld({ preset, missionId, lite, mobile, reduceMotion, onModelError }: WorldProps) {
  const sunDir = SUN_DIR[preset.kind];
  const shadowSize = lite ? 1024 : 2048;
  const smallCount = lite ? 170 : mobile ? 320 : 560;
  const boulderCount = lite ? 14 : mobile ? 24 : 38;
  const sunVector = useMemo(() => new THREE.Vector3(...sunDir).normalize(), [sunDir]);

  return (
    <>
      <color attach="background" args={[preset.skyHorizon]} />
      <fogExp2 attach="fog" args={[preset.fog, lite ? 0.0062 : 0.0058]} />
      <SkyDome preset={preset} sunDir={sunDir} />

      <hemisphereLight args={[preset.ambientSky, preset.ambientGround, 1.05]} />
      <ambientLight intensity={0.22} color={preset.ambientSky} />
      <directionalLight
        castShadow
        position={[sunVector.x * 70, sunVector.y * 70, sunVector.z * 70]}
        intensity={3.1}
        color={preset.sunColor}
        shadow-mapSize-width={shadowSize}
        shadow-mapSize-height={shadowSize}
        shadow-camera-left={-11}
        shadow-camera-right={11}
        shadow-camera-top={11}
        shadow-camera-bottom={-11}
        shadow-camera-near={20}
        shadow-camera-far={130}
        shadow-bias={-0.00025}
        shadow-normalBias={0.022}
      />
      <directionalLight
        position={[-sunVector.x * 35, 18, -sunVector.z * 28]}
        intensity={0.32}
        color="#b7c3d6"
      />

      <Environment resolution={lite ? 32 : 128} frames={1} environmentIntensity={0.55}>
        <Lightformer
          form="circle"
          intensity={7}
          color={preset.sunColor}
          position={[sunVector.x * 8, sunVector.y * 8, sunVector.z * 8]}
          scale={[3.2, 3.2, 1]}
          target={[0, 0, 0]}
        />
        <Lightformer
          form="rect"
          intensity={1.6}
          color={preset.skyHorizon}
          position={[0, 7, 0]}
          scale={[14, 7, 1]}
          target={[0, 0, 0]}
        />
        <Lightformer
          form="rect"
          intensity={0.7}
          color={preset.ambientGround}
          position={[0, -5, 0]}
          scale={[16, 16, 1]}
          target={[0, 0, 0]}
        />
      </Environment>

      <TerrainMesh preset={preset} lite={lite} />
      <RockField preset={preset} count={smallCount} boulders={false} lite={lite} />
      <RockField preset={preset} count={boulderCount} boulders lite={lite} />
      <RoverContactShadow />
      <RoverModel missionId={missionId} lite={lite} onError={onModelError} />
      <DustMotes preset={preset} count={lite ? 40 : 110} active={!reduceMotion} />
    </>
  );
}

function BackIcon() {
  return (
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
  );
}

export default function SurfaceScene({ manifest, missionId, onClose }: Props) {
  const mission = manifest.missions.find((m) => m.id === missionId) ?? null;
  const ref = mission ? surfaceAssetForMission(mission.id) : null;
  const sceneKind = ref?.asset.scene ?? null;
  const [webgl] = useState(() => webglSupported());
  const [softwareGL] = useState(() => (webgl ? detectSoftwareRenderer() : false));
  const [mobile] = useState(() => typeof window !== 'undefined' && window.innerWidth <= 940);
  const [reduceMotion] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );
  const [modelError, setModelError] = useState(false);
  const backRef = useRef<HTMLButtonElement>(null);
  const handleModelError = useRef(() => setModelError(true)).current;

  useEffect(() => {
    backRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  if (!mission || !ref || !sceneKind) {
    return (
      <div className="surface-scene is-fallback" role="dialog" aria-label="地表场景不可用">
        <div className="surface-hud">
          <button ref={backRef} type="button" className="surface-hud-back chrome-surface" onClick={onClose}>
            <BackIcon />
            返回轨道图
          </button>
          <div className="surface-fallback-card panel-surface is-raised">
            <p className="eyebrow">地表场景</p>
            <h2>无法打开这块地表</h2>
            <p>缺少站点或场景配置，请返回轨道图重新选择任务。</p>
          </div>
        </div>
      </div>
    );
  }

  const preset = MARS_PRESETS[sceneKind];
  const odometer = ref.asset.odometer;
  const sceneName = ref.site.nameZh.split(' · ')[0];
  const cameraPosition: [number, number, number] = mobile
    ? [6.8, 2.1, 14.2]
    : [5.0, 2.0, 7.4];
  const cameraTarget: [number, number, number] = mobile ? [0, 1.5, 0] : [0, 1.05, 0];

  return (
    <div
      className={`surface-scene ${webgl ? '' : 'is-fallback'} ${mobile ? 'is-mobile' : ''}`}
      data-scene={sceneKind}
      data-render-mode={softwareGL ? 'lite' : 'full'}
      role="dialog"
      aria-modal="true"
      aria-label={`${mission.nameZh}火星地表场景`}
    >
      {webgl ? (
        <Canvas
          shadows
          dpr={softwareGL ? 0.8 : [1, 1.75]}
          gl={{
            antialias: !softwareGL,
            alpha: false,
            powerPreference: 'high-performance',
          }}
          camera={{ fov: 34, near: 0.1, far: 900, position: cameraPosition }}
          aria-label={`${mission.nameZh}三维火星地表场景：可拖动旋转、缩放查看`}
          onCreated={({ gl }) => {
            gl.toneMapping = THREE.ACESFilmicToneMapping;
            gl.toneMappingExposure = 1.02;
            gl.outputColorSpace = THREE.SRGBColorSpace;
            gl.shadowMap.type = THREE.PCFSoftShadowMap;
          }}
        >
          <SurfaceWorld
            preset={preset}
            missionId={mission.id}
            lite={softwareGL}
            mobile={mobile}
            reduceMotion={reduceMotion}
            onModelError={handleModelError}
          />
          <OrbitControls
            makeDefault
            target={cameraTarget}
            enablePan={false}
            enableDamping
            dampingFactor={0.075}
            rotateSpeed={0.55}
            zoomSpeed={0.65}
            minDistance={mobile ? 8.5 : 5.5}
            maxDistance={mobile ? 22 : 12.6}
            minPolarAngle={0.95}
            maxPolarAngle={1.5}
            minAzimuthAngle={-0.35}
            maxAzimuthAngle={1.75}
          />
        </Canvas>
      ) : (
        <div className="surface-no-webgl" aria-hidden="true">
          <div className="surface-no-webgl-glow" />
          <div className="surface-no-webgl-horizon" />
        </div>
      )}

      <div className="surface-hud">
        <button
          ref={backRef}
          type="button"
          className="surface-hud-back chrome-surface"
          onClick={onClose}
        >
          <BackIcon />
          返回火星视图
        </button>

        <header className="surface-hud-caption">
          <p className="surface-hud-eyebrow">火星地表 · {sceneName}</p>
          <h1 className="surface-hud-title">{mission.labelZh ?? mission.nameZh}</h1>
          <p className="surface-hud-sub">{mission.nameEn}</p>
          <div className="surface-hud-metrics">
            {odometer ? (
              <div className="surface-hud-metric">
                <span className="surface-hud-metric-label">累计行驶</span>
                <strong className="surface-hud-metric-value">{formatOdometer(odometer.km)}</strong>
                <span className="surface-hud-metric-sub">截至 {odometer.asOf}</span>
              </div>
            ) : null}
            <div className="surface-hud-metric">
              <span className="surface-hud-metric-label">着陆点</span>
              <strong className="surface-hud-metric-value surface-hud-metric-value--small">
                {formatLatLon(ref.site.latDeg, ref.site.lonDeg)}
              </strong>
              <span className="surface-hud-metric-sub">
                自 {formatDate(Date.parse(`${ref.site.landingDate}T00:00:00Z`), 'UTC')} 着陆
              </span>
            </div>
          </div>
          {!webgl && (
            <p className="surface-hud-error">
              当前浏览器没有可用的 WebGL，无法渲染 3D 地表；以上着陆点与里程数据仍然有效。
            </p>
          )}
          {webgl && modelError && (
            <p className="surface-hud-error">探测器模型未能载入，当前显示火星地表示意。</p>
          )}
          <p className="surface-hud-disclaimer">
            地表示意重建 · 非实景影像 · 不代表实时位置
          </p>
        </header>
      </div>
    </div>
  );
}
