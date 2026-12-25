import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { BODY_VISUALS, type BodyVisual } from '../../lib/bodyVisuals';
import { useImages } from '../../lib/textures';

const SOLAR_TEXTURE_URLS = Array.from(
  new Set(
    Object.values(BODY_VISUALS).flatMap((v) =>
      [v.texture, v.clouds, v.ring?.texture].filter((x): x is string => !!x),
    ),
  ),
);

/** Builds Three.js textures from the shared, locally bundled images. */
export function useSolarTextures(): { textures: Record<string, THREE.Texture>; ready: boolean } {
  const { images, version, ready } = useImages(SOLAR_TEXTURE_URLS);
  const textures = useMemo(() => {
    const map: Record<string, THREE.Texture> = {};
    for (const [url, img] of Object.entries(images)) {
      const t = new THREE.Texture(img);
      t.colorSpace = THREE.SRGBColorSpace;
      t.wrapS = THREE.RepeatWrapping;
      t.anisotropy = 8;
      t.needsUpdate = true;
      map[url] = t;
    }
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version]);

  useEffect(
    () => () => {
      Object.values(textures).forEach((t) => t.dispose());
    },
    [textures],
  );
  return { textures, ready };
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
  g.addColorStop(0, 'rgba(255,238,202,0.95)');
  g.addColorStop(0.14, 'rgba(255,220,164,0.62)');
  g.addColorStop(0.34, 'rgba(241,186,118,0.22)');
  g.addColorStop(0.65, 'rgba(206,142,86,0.06)');
  g.addColorStop(1, 'rgba(180,120,70,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  glowTexture = new THREE.CanvasTexture(canvas);
  glowTexture.colorSpace = THREE.SRGBColorSpace;
  return glowTexture;
}

const ATMO_VERT = /* glsl */ `
  varying vec3 vNormal;
  varying vec3 vView;
  void main() {
    vNormal = normalize(normalMatrix * normal);
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vView = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`;
const ATMO_FRAG = /* glsl */ `
  varying vec3 vNormal;
  varying vec3 vView;
  uniform vec3 uColor;
  uniform float uStrength;
  void main() {
    float rim = pow(1.0 - max(dot(vNormal, vView), 0.0), 2.6);
    gl_FragColor = vec4(uColor, rim * uStrength);
  }
`;

function Atmosphere({ radius, scale = 1.045, strength = 0.55 }: { radius: number; scale?: number; strength?: number }) {
  const uniforms = useMemo(
    () => ({
      uColor: { value: new THREE.Color('#7fa6c8') },
      uStrength: { value: strength },
    }),
    [strength],
  );
  return (
    <mesh scale={scale}>
      <sphereGeometry args={[radius, 48, 32]} />
      <shaderMaterial
        vertexShader={ATMO_VERT}
        fragmentShader={ATMO_FRAG}
        uniforms={uniforms}
        transparent
        depthWrite={false}
        blending={THREE.AdditiveBlending}
      />
    </mesh>
  );
}

interface PlanetProps {
  visual: BodyVisual;
  position: [number, number, number];
  radius: number;
  timeMs: number;
  textures: Record<string, THREE.Texture>;
  forceFallback?: boolean;
}

function spinAngle(visual: BodyVisual, timeMs: number): number {
  // A slowed-down but directionally correct spin tied to the simulated time.
  const hours = timeMs / 3_600_000;
  return (hours * (Math.PI * 2)) / visual.rotationHours * 0.004 + (visual.lonOffsetDeg * Math.PI) / 180;
}

function PlanetMesh({ visual, position, radius, timeMs, textures, forceFallback }: PlanetProps) {
  const map = forceFallback ? undefined : textures[visual.texture];
  const clouds = forceFallback || !visual.clouds ? undefined : textures[visual.clouds];
  const ring = visual.ring;
  const ringMap = forceFallback || !ring ? undefined : textures[ring.texture];
  const tilt = (visual.obliquityDeg * Math.PI) / 180;
  const spin = spinAngle(visual, timeMs);
  const roughness = visual.id === 'earth' ? 0.72 : visual.id === 'jupiter' || visual.id === 'saturn' ? 0.9 : 0.95;

  const ringGeometry = useMemo(() => {
    if (!ring) return null;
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
  }, [ring, radius]);

  useEffect(() => () => ringGeometry?.dispose(), [ringGeometry]);

  return (
    <group position={position} rotation={[0, 0, tilt]}>
      <mesh rotation={[0, spin, 0]}>
        <sphereGeometry args={[radius, 64, 48]} />
        {map ? (
          <meshStandardMaterial map={map} roughness={roughness} metalness={0.02} />
        ) : (
          <meshStandardMaterial color={visual.fallback} roughness={0.92} metalness={0.02} />
        )}
      </mesh>

      {clouds && (
        <mesh rotation={[0, spin * 1.12 + 0.4, 0]}>
          <sphereGeometry args={[radius * 1.012, 48, 32]} />
          <meshStandardMaterial
            map={clouds}
            transparent
            opacity={0.5}
            depthWrite={false}
            roughness={1}
            blending={THREE.AdditiveBlending}
          />
        </mesh>
      )}

      {visual.id === 'earth' && <Atmosphere radius={radius} />}

      {ring && ringMap && ringGeometry && (
        <mesh geometry={ringGeometry} rotation={[-Math.PI / 2, 0, 0]} renderOrder={2}>
          <meshBasicMaterial
            map={ringMap}
            color="#dfd3bd"
            transparent
            opacity={ring.opacity}
            side={THREE.DoubleSide}
            depthWrite={false}
          />
        </mesh>
      )}
    </group>
  );
}

function SunMesh({
  radius,
  position,
  textures,
}: {
  radius: number;
  position: [number, number, number];
  textures: Record<string, THREE.Texture>;
}) {
  const visual = BODY_VISUALS.sun;
  const map = textures[visual.texture];
  const glow = getGlowTexture();
  return (
    <group position={position}>
      <mesh>
        <sphereGeometry args={[radius, 64, 48]} />
        {map ? (
          <meshBasicMaterial map={map} toneMapped={false} />
        ) : (
          <meshBasicMaterial color="#f0d7a8" toneMapped={false} />
        )}
      </mesh>
      <sprite scale={[radius * 8, radius * 8, 1]} renderOrder={3}>
        <spriteMaterial
          map={glow}
          transparent
          opacity={0.72}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          toneMapped={false}
        />
      </sprite>
      <sprite scale={[radius * 20, radius * 20, 1]} renderOrder={2}>
        <spriteMaterial
          map={glow}
          transparent
          opacity={0.22}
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

interface SolarProps {
  bodies: SolarBodyItem[];
  fitRadius: number;
  sizeFactor: number;
  timeMs: number;
  textures: Record<string, THREE.Texture>;
}

/** Solar-frame bodies as real lit spheres; the Sun is at the origin. */
export function SolarBodies({ bodies, fitRadius, sizeFactor, timeMs, textures }: SolarProps) {
  return (
    <>
      <ambientLight intensity={0.62} color="#c9d2dc" />
      <pointLight position={[0, 0, 0]} intensity={26} decay={0} color="#fff1dc" />
      {/* Camera-side fill: keeps the visible hemisphere readable in a fixed view. */}
      <directionalLight
        position={[fitRadius * 4.4, fitRadius * 5.8, fitRadius * 7.6]}
        intensity={1.15}
        color="#dbe4ec"
      />
      {bodies.map((b) => {
        const visual = BODY_VISUALS[b.id];
        if (!visual) return null;
        const radius = fitRadius * visual.vizRadius * sizeFactor;
        if (b.id === 'sun') {
          return <SunMesh key={b.id} radius={radius} position={b.position} textures={textures} />;
        }
        return (
          <PlanetMesh
            key={b.id}
            visual={visual}
            position={b.position}
            radius={radius}
            timeMs={timeMs}
            textures={textures}
          />
        );
      })}
    </>
  );
}

interface EarthMoonProps {
  fitRadius: number;
  moonPosition: [number, number, number];
  sunDir: [number, number, number];
  timeMs: number;
  textures: Record<string, THREE.Texture>;
}

/** Earth–Moon frame: textured Earth at the origin and a textured Moon. */
export function EarthMoonBodies({ fitRadius, moonPosition, sunDir, timeMs, textures }: EarthMoonProps) {
  const earthV = BODY_VISUALS.earth;
  const moonV = BODY_VISUALS.moon;
  const earthRadius = fitRadius * (earthV.emVizRadius ?? 0.032);
  const moonRadius = fitRadius * (moonV.emVizRadius ?? 0.0115);
  const lx = sunDir[0] * fitRadius * 8;
  const ly = sunDir[1] * fitRadius * 8;
  const lz = sunDir[2] * fitRadius * 8;
  return (
    <>
      <ambientLight intensity={0.5} color="#c9d2dc" />
      <directionalLight position={[lx, ly, lz]} intensity={3.4} color="#fff2dd" />
      <directionalLight
        position={[fitRadius * 4.4, fitRadius * 5.8, fitRadius * 7.6]}
        intensity={0.95}
        color="#d6e0e8"
      />
      <PlanetMesh
        visual={earthV}
        position={[0, 0, 0]}
        radius={earthRadius}
        timeMs={timeMs}
        textures={textures}
      />
      <PlanetMesh
        visual={moonV}
        position={moonPosition}
        radius={moonRadius}
        timeMs={timeMs}
        textures={textures}
      />
    </>
  );
}
