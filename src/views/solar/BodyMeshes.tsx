import { useEffect, useMemo, useRef, useState } from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import {
  BODY_VISUALS,
  earthMoonBodyFraction,
  solarDisplayFraction,
  type AtmosphereVisual,
  type BodyVisual,
  type RingVisual,
} from '../../lib/bodyVisuals';
import {
  cloudAlphaRgba,
  lumaRoughnessRgba,
  luminanceFromRgba,
  normalRgbaFromLuma,
  oceanRoughnessRgba,
} from '../../lib/planetMaps';
import type { FrameKind, PresetKind, SizeMode } from '../../lib/scene';
import { SATELLITE_BY_ID, satelliteAngleRad } from '../../lib/satellites';
import { satelliteTextureSetAsync } from '../../lib/satelliteTextures';
import { textureVariant, useCompactTextures, useImages } from '../../lib/textures';

const INNER_IDS = ['sun', 'mercury', 'venus', 'earth', 'moon', 'mars'];
const FULL_IDS = [...INNER_IDS, 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto'];

/**
 * Key-light intensity shared by every 3D frame. Three.js uses physical units:
 * diffuse = albedo × intensity / π, so ~2.9 lands just under full white.
 */
export const SUN_KEY_LIGHT = 2.9;
/** Shared ambient / rim-fill calibration so every 3D frame shows the same terminator. */
export const BODY_AMBIENT_INTENSITY = 0.12;
export const BODY_FILL_INTENSITY = 0.14;

/** Texture set needed for the current frame (and never the whole catalog by default). */
export function textureIdsForFrame(frame: FrameKind, preset: PresetKind, isolated: boolean): string[] {
  if (isolated) return ['earth'];
  if (frame === 'earthMoon') return ['earth', 'moon'];
  return preset === 'inner' ? INNER_IDS : FULL_IDS;
}

interface TextureEntry {
  /** Original 2k URL, used as the stable lookup key across variants. */
  key: string;
  url: string;
}

function solarTextureEntries(ids: string[], compact: boolean): TextureEntry[] {
  const out = new Map<string, string>();
  for (const id of ids) {
    const v = BODY_VISUALS[id];
    if (!v) continue;
    for (const u of [v.texture, v.clouds, v.nightMap, v.ring?.texture]) {
      if (u) out.set(u, textureVariant(u, compact));
    }
  }
  return [...out].map(([key, url]) => ({ key, url }));
}

/** Derived, runtime-only maps (no extra files or network requests). */
export interface PlanetDetailMaps {
  normalMap?: THREE.DataTexture;
  roughnessMap?: THREE.DataTexture;
  /** White clouds keyed by luminance, ready for a transparent layer. */
  cloudMap?: THREE.DataTexture;
}

/** Reads a scaled copy of the albedo image as RGBA pixels (equirectangular 2:1). */
function readAlbedoPixels(img: HTMLImageElement, w: number, h: number): Uint8ClampedArray | null {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, w, h);
  return ctx.getImageData(0, 0, w, h).data;
}

function uploadDetailMap(rgba: Uint8Array, w: number, h: number, anisotropy: number): THREE.DataTexture {
  const tex = new THREE.DataTexture(rgba, w, h, THREE.RGBAFormat);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.flipY = true;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

function deriveDetails(
  id: string,
  img: HTMLImageElement,
  compact: boolean,
  anisotropy: number,
  detailWidth = 512,
): PlanetDetailMaps {
  const visual = BODY_VISUALS[id];
  if (!visual) return {};
  const out: PlanetDetailMaps = {};
  const w = compact ? Math.min(detailWidth, 512) : detailWidth;
  const h = w / 2;
  try {
    const rgba = readAlbedoPixels(img, w, h);
    if (!rgba) return out;
    const hasRelief = !!visual.relief && visual.relief > 0;
    const hasLumaRough = id !== 'earth' && !!visual.albedoRoughness;
    const luma = hasRelief || hasLumaRough ? luminanceFromRgba(rgba, w, h) : null;
    if (hasRelief && luma) {
      const normal = normalRgbaFromLuma(luma, w, h, visual.relief!);
      out.normalMap = uploadDetailMap(normal, w, h, anisotropy);
    }
    if (id === 'earth') {
      const rough = oceanRoughnessRgba(rgba, w, h);
      out.roughnessMap = uploadDetailMap(rough, w, h, anisotropy);
    } else if (hasLumaRough && luma && visual.albedoRoughness) {
      const [darkRough, brightRough] = visual.albedoRoughness;
      const rough = lumaRoughnessRgba(luma, w, h, darkRough, brightRough);
      out.roughnessMap = uploadDetailMap(rough, w, h, anisotropy);
    }
  } catch {
    // Derived detail maps are a progressive enhancement; never block the scene.
  }
  return out;
}

/** Cloud layer is derived even in lite mode: its look matters more than its cost. */
function deriveCloudMap(img: HTMLImageElement, compact: boolean, anisotropy: number): THREE.DataTexture | null {
  const w = compact ? 256 : 512;
  const h = w / 2;
  try {
    const rgba = readAlbedoPixels(img, w, h);
    if (!rgba) return null;
    return uploadDetailMap(cloudAlphaRgba(rgba, w, h), w, h, anisotropy);
  } catch {
    return null;
  }
}

function scheduleIdle(fn: () => void): () => void {
  const w =
    typeof window !== 'undefined'
      ? (window as unknown as {
          requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
          cancelIdleCallback?: (id: number) => void;
        })
      : null;
  if (w?.requestIdleCallback) {
    const id = w.requestIdleCallback(fn, { timeout: 400 });
    return () => w.cancelIdleCallback?.(id);
  }
  const id = setTimeout(fn, 16);
  return () => clearTimeout(id);
}

/**
 * Builds Three.js textures from the shared, locally bundled images, plus
 * lightweight normal/roughness detail maps derived from the same pixels.
 *
 * Textures appear one by one as they decode, and expensive derived maps are
 * computed one body per idle slice after the scene is already on screen.
 */
export function useSolarTextures(ids: string[], detailed = true, detailWidth = 512): {
  textures: Record<string, THREE.Texture>;
  details: Record<string, PlanetDetailMaps>;
  ready: boolean;
} {
  const compact = useCompactTextures();
  const gl = useThree((s) => s.gl);
  const maxAnisotropy = Math.min(16, gl.capabilities.getMaxAnisotropy() || 8);
  const idsKey = ids.join('|');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const entries = useMemo(() => solarTextureEntries(ids, compact), [idsKey, compact]);
  const { images, version, ready } = useImages(entries.map((e) => e.url));

  const textureCache = useRef(new Map<string, THREE.Texture>());
  const textures = useMemo(() => {
    const wanted = new Set(entries.map((e) => e.url));
    for (const [url, texture] of textureCache.current) {
      if (!wanted.has(url)) {
        texture.dispose();
        textureCache.current.delete(url);
      }
    }
    const map: Record<string, THREE.Texture> = {};
    for (const e of entries) {
      const img = images[e.url];
      if (!img) continue;
      let t = textureCache.current.get(e.url);
      if (!t) {
        t = new THREE.Texture(img);
        t.colorSpace = THREE.SRGBColorSpace;
        t.wrapS = THREE.RepeatWrapping;
        t.anisotropy = maxAnisotropy;
        t.needsUpdate = true;
        textureCache.current.set(e.url, t);
      }
      map[e.key] = t;
    }
    return map;
  }, [version, entries, images, maxAnisotropy]);

  useEffect(
    () => () => {
      for (const t of textureCache.current.values()) t.dispose();
      textureCache.current.clear();
    },
    [],
  );

  const detailCache = useRef(new Map<string, PlanetDetailMaps>());
  const [details, setDetails] = useState<Record<string, PlanetDetailMaps>>({});
  useEffect(
    () => () => {
      for (const d of detailCache.current.values()) {
        d.normalMap?.dispose();
        d.roughnessMap?.dispose();
        d.cloudMap?.dispose();
      }
      detailCache.current.clear();
    },
    [],
  );

  const width = Math.min(detailWidth, compact ? 512 : 1024);
  useEffect(() => {
    if (!ready) return;
    let alive = true;
    let cancel = () => {};
    const list = idsKey ? idsKey.split('|') : [];
    const cacheKey = (id: string) => `${id}|${compact ? '1k' : '2k'}|${width}|${detailed ? 'full' : 'lite'}`;
    const build = (id: string): PlanetDetailMaps | null => {
      const v = BODY_VISUALS[id];
      if (!v) return null;
      const detail: PlanetDetailMaps = {};
      if (v.clouds) {
        const cloudImg = images[textureVariant(v.clouds, compact)];
        if (cloudImg) {
          const cloudMap = deriveCloudMap(cloudImg, compact, maxAnisotropy);
          if (cloudMap) detail.cloudMap = cloudMap;
        }
      }
      // Software WebGL and the distant solar overview skip costly normals.
      if (detailed && ((v.relief && v.relief > 0) || id === 'earth') && v.texture) {
        const img = images[textureVariant(v.texture, compact)];
        if (img) Object.assign(detail, deriveDetails(id, img, compact, maxAnisotropy, width));
      }
      return detail.cloudMap || detail.normalMap || detail.roughnessMap ? detail : null;
    };

    const initial: Record<string, PlanetDetailMaps> = {};
    const pending: string[] = [];
    for (const id of list) {
      if (!BODY_VISUALS[id]) continue;
      const hit = detailCache.current.get(cacheKey(id));
      if (hit) initial[id] = hit;
      else pending.push(id);
    }
    setDetails(initial);
    let cursor = 0;
    const run = () => {
      if (!alive) return;
      while (cursor < pending.length) {
        const id = pending[cursor++];
        const key = cacheKey(id);
        if (!detailCache.current.has(key)) {
          const built = build(id);
          if (built) {
            detailCache.current.set(key, built);
            if (alive) setDetails((prev) => ({ ...prev, [id]: built }));
          }
        }
        if (cursor < pending.length) {
          cancel = scheduleIdle(run);
          return;
        }
      }
    };
    if (pending.length) cancel = scheduleIdle(run);
    return () => {
      alive = false;
      cancel();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idsKey, ready, version, compact, detailed, width, maxAnisotropy]);

  const activeDetails = useMemo(() => {
    const wanted = new Set(idsKey ? idsKey.split('|') : []);
    const out: Record<string, PlanetDetailMaps> = {};
    for (const [id, detail] of Object.entries(details)) {
      if (wanted.has(id)) out[id] = detail;
    }
    return out;
  }, [details, idsKey]);

  return { textures, details: activeDetails, ready };
}

let glowTexture: THREE.CanvasTexture | null = null;
function getGlowTexture(): THREE.CanvasTexture {
  if (glowTexture) return glowTexture;
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,240,208,0.96)');
  g.addColorStop(0.12, 'rgba(255,224,172,0.6)');
  g.addColorStop(0.34, 'rgba(241,186,118,0.2)');
  g.addColorStop(0.65, 'rgba(206,142,86,0.055)');
  g.addColorStop(1, 'rgba(180,120,70,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  glowTexture = new THREE.CanvasTexture(canvas);
  glowTexture.colorSpace = THREE.SRGBColorSpace;
  return glowTexture;
}

const ATMO_VERT = /* glsl */ `
  varying vec3 vWorldNormal;
  varying vec3 vWorldPos;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldNormal = mat3(modelMatrix) * normal;
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;
const ATMO_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform vec3 uWarm;
  uniform vec3 uSunDir;
  uniform float uStrength;
  uniform float uPower;
  varying vec3 vWorldNormal;
  varying vec3 vWorldPos;
  void main() {
    // Back faces of the slightly larger shell form a halo around the limb.
    vec3 N = normalize(vWorldNormal);
    if (!gl_FrontFacing) N = -N;
    vec3 V = normalize(cameraPosition - vWorldPos);
    float ndv = clamp(dot(N, V), 0.0, 1.0);
    float rim = pow(1.0 - ndv, uPower);
    vec3 L = normalize(uSunDir);
    float day = smoothstep(-0.18, 0.32, dot(N, L));
    float forward = pow(clamp(dot(V, -L), 0.0, 1.0), 2.5);
    vec3 tint = mix(uColor, uWarm, forward * 0.55);
    float alpha = rim * uStrength * (0.04 + 0.96 * day);
    alpha += rim * forward * 0.16 * uStrength;
    gl_FragColor = vec4(tint * (0.9 + forward * 0.35), clamp(alpha, 0.0, 1.0));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export function Atmosphere({
  config,
  radius,
  sunDir,
}: {
  config: AtmosphereVisual;
  radius: number;
  sunDir: [number, number, number];
}) {
  const uniforms = useMemo(
    () => ({
      uColor: { value: new THREE.Color(config.color) },
      uWarm: { value: new THREE.Color(config.warm) },
      uSunDir: { value: new THREE.Vector3(...sunDir) },
      uStrength: { value: config.strength },
      uPower: { value: config.power },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [config],
  );
  uniforms.uSunDir.value.set(sunDir[0], sunDir[1], sunDir[2]).normalize();
  return (
    <mesh scale={config.scale} renderOrder={1}>
      <sphereGeometry args={[radius, 48, 32]} />
      <shaderMaterial
        vertexShader={ATMO_VERT}
        fragmentShader={ATMO_FRAG}
        uniforms={uniforms}
        transparent
        depthWrite={false}
        blending={THREE.AdditiveBlending}
        side={THREE.BackSide}
      />
    </mesh>
  );
}

const RING_VERT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  varying vec3 vCenter;
  varying float vRadius;
  uniform float uPlanetRadius;
  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vCenter = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    vRadius = uPlanetRadius * length(modelMatrix[0].xyz);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;
const RING_FRAG = /* glsl */ `
  uniform sampler2D uMap;
  uniform vec3 uSunDir;
  uniform float uOpacity;
  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  varying vec3 vCenter;
  varying float vRadius;
  void main() {
    vec4 tex = texture2D(uMap, vec2(vUv.x, 0.5));
    if (tex.a < 0.012) discard;
    vec3 L = normalize(uSunDir);
    float light = 0.72 + 0.3 * abs(dot(normalize(vWorldNormal), L));
    // Analytic planet shadow across the ring plane (no shadow map needed).
    vec3 oc = vWorldPos - vCenter;
    float along = dot(oc, L);
    float shadow = 1.0;
    if (along < 0.0) {
      float d2 = dot(oc, oc) - along * along;
      float r2 = vRadius * vRadius;
      shadow = mix(0.1, 1.0, smoothstep(r2 * 0.94, r2 * 1.08, d2));
    }
    vec3 col = tex.rgb * vec3(1.0, 0.965, 0.91) * light * shadow;
    gl_FragColor = vec4(col, tex.a * uOpacity);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

function RingMesh({
  ring,
  texture,
  radius,
  sunDir,
  lite = false,
}: {
  ring: RingVisual;
  texture: THREE.Texture;
  radius: number;
  sunDir: [number, number, number];
  lite?: boolean;
}) {
  const geometry = useMemo(() => {
    const inner = radius * ring.inner;
    const outer = radius * ring.outer;
    const g = new THREE.RingGeometry(inner, outer, 160, 1);
    const pos = g.attributes.position;
    const uv = g.attributes.uv;
    const v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      const r = Math.hypot(v.x, v.y);
      const u = (r - inner) / (outer - inner);
      uv.setXY(i, Math.min(1, Math.max(0, u)), 0.5);
    }
    uv.needsUpdate = true;
    return g;
  }, [ring.inner, ring.outer, radius]);

  useEffect(() => () => geometry.dispose(), [geometry]);

  const uniforms = useMemo(
    () => ({
      uMap: { value: texture },
      uSunDir: { value: new THREE.Vector3(...sunDir) },
      uOpacity: { value: ring.opacity },
      uPlanetRadius: { value: radius },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [texture, ring.opacity, radius],
  );
  uniforms.uSunDir.value.set(sunDir[0], sunDir[1], sunDir[2]).normalize();

  if (lite) {
    return (
      <mesh geometry={geometry} rotation={[-Math.PI / 2, 0, 0]} renderOrder={2}>
        <meshBasicMaterial
          map={texture}
          color="#dfd3bd"
          transparent
          opacity={ring.opacity}
          side={THREE.DoubleSide}
          depthWrite={false}
        />
      </mesh>
    );
  }

  return (
    <mesh geometry={geometry} rotation={[-Math.PI / 2, 0, 0]} renderOrder={2}>
      <shaderMaterial
        vertexShader={RING_VERT}
        fragmentShader={RING_FRAG}
        uniforms={uniforms}
        transparent
        depthWrite={false}
        side={THREE.DoubleSide}
      />
    </mesh>
  );
}

function spinAngle(visual: BodyVisual, timeMs: number): number {
  // A slowed-down but directionally correct spin tied to the simulated time.
  const hours = timeMs / 3_600_000;
  return (hours * (Math.PI * 2)) / visual.rotationHours * 0.004 + (visual.lonOffsetDeg * Math.PI) / 180;
}

export interface PlanetBodyProps {
  visual: BodyVisual;
  radius: number;
  timeMs: number;
  textures: Record<string, THREE.Texture>;
  detail?: PlanetDetailMaps;
  /** Unit vector from the body toward the Sun, in world space. */
  sunDir: [number, number, number];
  forceFallback?: boolean;
  /** Software WebGL fallback: Lambert shading and lower tessellation (look kept). */
  lite?: boolean;
}

/** The lit surface of one body (no position/obliquity wrapper). */
export function PlanetBody({
  visual,
  radius,
  timeMs,
  textures,
  detail,
  sunDir,
  forceFallback,
  lite = false,
}: PlanetBodyProps) {
  const map = forceFallback ? undefined : textures[visual.texture];
  const cloudMap = forceFallback ? undefined : detail?.cloudMap;
  const nightMap = forceFallback ? undefined : visual.nightMap ? textures[visual.nightMap] : undefined;
  const ring = visual.ring;
  const ringMap = forceFallback || !ring ? undefined : textures[ring.texture];
  const spin = spinAngle(visual, timeMs);
  const hasRoughnessMap = !!detail?.roughnessMap;
  const sphereW = lite ? 32 : 96;
  const sphereH = lite ? 24 : 64;
  // Textures and derived maps stream in after first paint; remount the material
  // whenever its map set changes so Three.js recompiles with the right defines.
  const materialKey = `${map ? 'map' : 'flat'}-${detail?.normalMap ? 'n' : ''}-${hasRoughnessMap ? 'r' : ''}-${lite ? 'lite' : 'std'}`;

  return (
    <>
      <mesh rotation={[0, spin, 0]}>
        <sphereGeometry args={[radius, sphereW, sphereH]} />
        {map ? (
          lite ? (
            <meshLambertMaterial key={`${materialKey}-lam`} map={map} />
          ) : (
            <meshStandardMaterial
              key={materialKey}
              map={map}
              normalMap={detail?.normalMap}
              roughnessMap={hasRoughnessMap ? detail?.roughnessMap : undefined}
              roughness={hasRoughnessMap ? 1 : visual.roughness ?? 0.9}
              metalness={0}
            />
          )
        ) : lite ? (
          <meshLambertMaterial key="fallback-lite" color={visual.fallback} />
        ) : (
          <meshStandardMaterial key="fallback" color={visual.fallback} roughness={visual.roughness ?? 0.92} metalness={0} />
        )}
      </mesh>

      {cloudMap && (
        <mesh rotation={[0, spin * 1.08 + 0.4, 0]}>
          <sphereGeometry args={[radius * 1.008, lite ? 32 : 64, lite ? 24 : 48]} />
          {lite ? (
            <meshLambertMaterial
              map={cloudMap}
              color="#ffffff"
              transparent
              opacity={0.82}
              depthWrite={false}
            />
          ) : (
            <meshStandardMaterial
              map={cloudMap}
              color="#ffffff"
              transparent
              opacity={0.82}
              depthWrite={false}
              roughness={1}
              metalness={0}
            />
          )}
        </mesh>
      )}

      {nightMap && (
        <mesh rotation={[0, spin, 0]}>
          <sphereGeometry args={[radius * 1.004, lite ? 32 : 64, lite ? 24 : 48]} />
          <meshBasicMaterial
            map={nightMap}
            color="#ffe2b8"
            transparent
            opacity={0.9}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
            toneMapped={false}
          />
        </mesh>
      )}

      {visual.atmosphere && map && (
        <Atmosphere config={visual.atmosphere} radius={radius} sunDir={sunDir} />
      )}

      {ring && ringMap && (
        <RingMesh ring={ring} texture={ringMap} radius={radius} sunDir={sunDir} lite={lite} />
      )}
    </>
  );
}

interface PlanetMeshProps extends PlanetBodyProps {
  position: [number, number, number];
}

function PlanetMesh({ position, visual, ...body }: PlanetMeshProps) {
  const tilt = (visual.obliquityDeg * Math.PI) / 180;
  return (
    <group position={position} rotation={[0, 0, tilt]}>
      <PlanetBody visual={visual} {...body} />
    </group>
  );
}

const SUN_VERT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorldNormal;
  varying vec3 vWorldPos;
  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldNormal = mat3(modelMatrix) * normal;
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;
const SUN_FRAG = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uTime;
  varying vec2 vUv;
  varying vec3 vWorldNormal;
  varying vec3 vWorldPos;
  void main() {
    // Slow two-layer drift keeps the photosphere alive without looking animated.
    float t = uTime * 0.005;
    vec3 a = texture2D(uMap, vUv + vec2(t, t * 0.25)).rgb;
    vec3 b = texture2D(uMap, vUv - vec2(t * 0.6, t * 0.1) + vec2(0.37, 0.11)).rgb;
    vec3 tex = mix(a, b, 0.32);
    vec3 N = normalize(vWorldNormal);
    vec3 V = normalize(cameraPosition - vWorldPos);
    float ndv = clamp(dot(N, V), 0.0, 1.0);
    float limb = 0.78 + 0.38 * pow(ndv, 0.55);
    vec3 hot = vec3(1.0, 0.965, 0.9);
    vec3 edge = vec3(1.0, 0.7, 0.42);
    vec3 tint = mix(edge, hot, pow(ndv, 0.55));
    vec3 col = tex * tint * limb * 1.05;
    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }
`;

function SunMesh({
  radius,
  position,
  timeMs,
  textures,
  lite = false,
}: {
  radius: number;
  position: [number, number, number];
  timeMs: number;
  textures: Record<string, THREE.Texture>;
  lite?: boolean;
}) {
  const visual = BODY_VISUALS.sun;
  const map = textures[visual.texture];
  const glow = getGlowTexture();
  const spin = spinAngle(visual, timeMs);
  const uniforms = useMemo(
    () => ({
      uMap: { value: map ?? null },
      uTime: { value: 0 },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [map],
  );
  uniforms.uMap.value = map ?? null;
  uniforms.uTime.value = timeMs / 1000;

  return (
    <group position={position}>
      <mesh rotation={[0, spin, 0]}>
        <sphereGeometry args={[radius, lite ? 32 : 96, lite ? 24 : 64]} />
        {map ? (
          lite ? (
            <meshBasicMaterial key="sun-map-lite" map={map} toneMapped={false} />
          ) : (
            <shaderMaterial
              key="sun-shader"
              vertexShader={SUN_VERT}
              fragmentShader={SUN_FRAG}
              uniforms={uniforms}
              toneMapped={false}
            />
          )
        ) : (
          <meshBasicMaterial key="sun-fallback" color="#f0d7a8" toneMapped={false} />
        )}
      </mesh>
      <sprite scale={[radius * 7.2, radius * 7.2, 1]} renderOrder={3}>
        <spriteMaterial
          map={glow}
          transparent
          opacity={0.66}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          toneMapped={false}
        />
      </sprite>
      <sprite scale={[radius * 18, radius * 18, 1]} renderOrder={2}>
        <spriteMaterial
          map={glow}
          transparent
          opacity={0.2}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          toneMapped={false}
        />
      </sprite>
    </group>
  );
}

export interface SolarBodyItem {
  id: string;
  position: [number, number, number];
}

export interface SolarSatelliteItem {
  id: string;
  position: [number, number, number];
  radius: number;
}

interface SolarProps {
  bodies: SolarBodyItem[];
  satellites?: SolarSatelliteItem[];
  fitRadius: number;
  sizeFactor: number;
  sizeMode: SizeMode;
  timeMs: number;
  textures: Record<string, THREE.Texture>;
  details: Record<string, PlanetDetailMaps>;
  lite?: boolean;
}

const overviewTextureCache = new Map<string, THREE.Texture>();

/**
 * Low-resolution procedural albedo (or the real bundled map when already
 * loaded) for satellites in the solar-system overview. Keeps first-load bytes
 * small while removing the flat-colour dots of the old overview.
 */
function overviewTextureFromSet(id: string, set: { albedo: HTMLCanvasElement }): THREE.Texture {
  const cached = overviewTextureCache.get(id);
  if (cached) return cached;
  const tex = new THREE.CanvasTexture(set.albedo);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  overviewTextureCache.set(id, tex);
  return tex;
}

/** Small lit, textured sphere for a natural satellite in the solar overview. */
function SatelliteMesh({
  id,
  position,
  radius,
  timeMs,
  textures,
  lite = false,
}: {
  id: string;
  position: [number, number, number];
  radius: number;
  timeMs: number;
  textures: Record<string, THREE.Texture>;
  lite?: boolean;
}) {
  const visual = BODY_VISUALS[id];
  const def = SATELLITE_BY_ID[id];
  const realMap = visual?.texture ? textures[visual.texture] : undefined;
  const [proceduralMap, setProceduralMap] = useState<THREE.Texture | null>(
    () => overviewTextureCache.get(id) ?? null,
  );
  useEffect(() => {
    if (!visual || !def || realMap || !(radius > 0)) return;
    if (overviewTextureCache.has(id)) {
      setProceduralMap(overviewTextureCache.get(id)!);
      return;
    }
    let alive = true;
    // Generate procedural albedo in an idle slice; the moon first paints in its
    // flat fallback colour so the overview never stalls on eleven noise fields.
    const cancel = satelliteTextureSetAsync(id, 'low', (set) => {
      if (!alive || !set) return;
      setProceduralMap(overviewTextureFromSet(id, set));
    });
    return () => {
      alive = false;
      cancel();
    };
  }, [id, visual, def, realMap, radius]);
  if (!(radius > 0)) return null;
  const map = realMap ?? proceduralMap;
  const spin = def
    ? satelliteAngleRad(def, timeMs) + ((visual?.lonOffsetDeg ?? 0) * Math.PI) / 180
    : 0;
  const shape = visual?.shape ?? [1, 1, 1];
  return (
    <group position={position} rotation={[0, spin, 0]} scale={shape}>
      <mesh>
        <sphereGeometry args={[radius, lite ? 10 : 20, lite ? 8 : 14]} />
        {map ? (
          lite ? (
            <meshLambertMaterial key="sat-map-lite" map={map} />
          ) : (
            <meshStandardMaterial key="sat-map" map={map} roughness={visual?.roughness ?? 0.94} metalness={0} />
          )
        ) : lite ? (
          <meshLambertMaterial key="sat-fallback-lite" color={visual?.fallback ?? '#a8a8a2'} />
        ) : (
          <meshStandardMaterial
            key="sat-fallback"
            color={visual?.fallback ?? '#a8a8a2'}
            roughness={visual?.roughness ?? 0.94}
            metalness={0}
          />
        )}
      </mesh>
    </group>
  );
}

/** Solar-frame bodies as real lit spheres; the Sun is at the origin. */
export function SolarBodies({
  bodies,
  satellites = [],
  fitRadius,
  sizeFactor,
  sizeMode,
  timeMs,
  textures,
  details,
  lite = false,
}: SolarProps) {
  return (
    <>
      {/* The Sun is the only key light; a trace of cool ambient keeps the night
          side from crushing to pure black while the terminator stays crisp. */}
      <ambientLight intensity={BODY_AMBIENT_INTENSITY} color="#b8c6d8" />
      <pointLight position={[0, 0, 0]} intensity={SUN_KEY_LIGHT} decay={0} color="#fff3df" />
      <directionalLight
        position={[fitRadius * 4.4, fitRadius * 5.8, fitRadius * 7.6]}
        intensity={BODY_FILL_INTENSITY}
        color="#c8d6e6"
      />
      {bodies.map((b) => {
        const visual = BODY_VISUALS[b.id];
        if (!visual) return null;
        const radius = fitRadius * solarDisplayFraction(b.id, sizeMode) * sizeFactor;
        if (b.id === 'sun') {
          return (
            <SunMesh
              key={b.id}
              radius={radius}
              position={b.position}
              timeMs={timeMs}
              textures={textures}
              lite={lite}
            />
          );
        }
        const len = Math.hypot(b.position[0], b.position[1], b.position[2]) || 1;
        const sunDir: [number, number, number] = [
          -b.position[0] / len,
          -b.position[1] / len,
          -b.position[2] / len,
        ];
        return (
          <PlanetMesh
            key={b.id}
            visual={visual}
            position={b.position}
            radius={radius}
            timeMs={timeMs}
            textures={textures}
            detail={details[b.id]}
            sunDir={sunDir}
            lite={lite}
          />
        );
      })}
      {satellites.map((sat) => (
        <SatelliteMesh
          key={sat.id}
          id={sat.id}
          position={sat.position}
          radius={sat.radius}
          timeMs={timeMs}
          textures={textures}
          lite={lite}
        />
      ))}
    </>
  );
}

interface EarthMoonProps {
  fitRadius: number;
  moonPosition: [number, number, number];
  sunDir: [number, number, number];
  timeMs: number;
  textures: Record<string, THREE.Texture>;
  details: Record<string, PlanetDetailMaps>;
  lite?: boolean;
}

/** Earth–Moon frame: textured Earth at the origin and a textured Moon. */
export function EarthMoonBodies({
  fitRadius,
  moonPosition,
  sunDir,
  timeMs,
  textures,
  details,
  lite = false,
}: EarthMoonProps) {
  const earthV = BODY_VISUALS.earth;
  const moonV = BODY_VISUALS.moon;
  const earthRadius = fitRadius * earthMoonBodyFraction('earth');
  const moonRadius = fitRadius * earthMoonBodyFraction('moon');
  const lx = sunDir[0] * fitRadius * 8;
  const ly = sunDir[1] * fitRadius * 8;
  const lz = sunDir[2] * fitRadius * 8;
  return (
    <>
      <ambientLight intensity={BODY_AMBIENT_INTENSITY} color="#b8c6d8" />
      <directionalLight position={[lx, ly, lz]} intensity={SUN_KEY_LIGHT} color="#fff3df" />
      <directionalLight
        position={[fitRadius * 4.4, fitRadius * 5.8, fitRadius * 7.6]}
        intensity={BODY_FILL_INTENSITY}
        color="#c8d6e6"
      />
      <PlanetMesh
        visual={earthV}
        position={[0, 0, 0]}
        radius={earthRadius}
        timeMs={timeMs}
        textures={textures}
        detail={details.earth}
        sunDir={sunDir}
        lite={lite}
      />
      <PlanetMesh
        visual={moonV}
        position={moonPosition}
        radius={moonRadius}
        timeMs={timeMs}
        textures={textures}
        detail={details.moon}
        sunDir={sunDir}
        lite={lite}
      />
    </>
  );
}
