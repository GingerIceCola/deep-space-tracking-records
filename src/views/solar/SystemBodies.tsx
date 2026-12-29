import * as THREE from 'three';
import { Line } from '@react-three/drei';
import { BODY_VISUALS } from '../../lib/bodyVisuals';
import { satelliteTextureCanvas } from '../../lib/satelliteTextures';
import type { SatelliteDef } from '../../lib/satellites';
import type { PlanetSystemLayout } from '../../lib/systemView';
import { PlanetBody, SUN_KEY_LIGHT, type PlanetDetailMaps } from './BodyMeshes';

const satelliteTextureCache = new Map<string, THREE.Texture>();

function satelliteTexture(
  def: SatelliteDef,
  textures: Record<string, THREE.Texture>,
): THREE.Texture | null {
  const visual = BODY_VISUALS[def.id];
  if (visual?.texture && textures[visual.texture]) return textures[visual.texture];
  const cached = satelliteTextureCache.get(def.id);
  if (cached) return cached;
  const canvas = satelliteTextureCanvas(def.id);
  if (!canvas) return null;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  satelliteTextureCache.set(def.id, tex);
  return tex;
}

function MoonSphere({
  def,
  position = [0, 0, 0],
  radius,
  timeMs,
  textures,
  lite = false,
  detailed = false,
}: {
  def: SatelliteDef;
  position?: [number, number, number];
  radius: number;
  timeMs: number;
  textures: Record<string, THREE.Texture>;
  lite?: boolean;
  detailed?: boolean;
}) {
  const map = satelliteTexture(def, textures);
  const spin = (timeMs / (def.periodDays * 86_400_000)) * Math.PI * 2;
  const segments = detailed ? (lite ? 32 : 64) : lite ? 16 : 32;
  return (
    <group position={position} rotation={[0, spin, 0]}>
      <mesh>
        <sphereGeometry args={[radius, segments, Math.max(8, Math.round(segments / 2))]} />
        {lite ? (
          map ? (
            <meshLambertMaterial map={map} />
          ) : (
            <meshLambertMaterial color={def.color} />
          )
        ) : map ? (
          <meshStandardMaterial map={map} roughness={0.94} metalness={0} />
        ) : (
          <meshStandardMaterial color={def.color} roughness={0.94} metalness={0} />
        )}
      </mesh>
    </group>
  );
}

function orbitRingPoints(
  orbitRadius: number,
  obliquityDeg: number,
  segments = 128,
): Array<[number, number, number]> {
  const tilt = (obliquityDeg * Math.PI) / 180;
  const ct = Math.cos(tilt);
  const st = Math.sin(tilt);
  const points: Array<[number, number, number]> = [];
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    const x = Math.cos(a);
    const z = Math.sin(a);
    points.push([x * ct * orbitRadius, x * st * orbitRadius, z * orbitRadius]);
  }
  return points;
}

export interface SystemSceneProps {
  layout: PlanetSystemLayout;
  timeMs: number;
  textures: Record<string, THREE.Texture>;
  details: Record<string, PlanetDetailMaps>;
  sunDir: [number, number, number];
  lite?: boolean;
}

/** Focused planet system: the planet at the origin with its moons and orbits. */
export function PlanetSystemBodies({
  layout,
  timeMs,
  textures,
  details,
  sunDir,
  lite = false,
}: SystemSceneProps) {
  const visual = layout.planet;
  const tilt = (visual.obliquityDeg * Math.PI) / 180;
  return (
    <>
      <ambientLight intensity={0.24} color="#b8c6d8" />
      <directionalLight
        position={[sunDir[0] * 10, sunDir[1] * 10, sunDir[2] * 10]}
        intensity={SUN_KEY_LIGHT}
        color="#fff3df"
      />
      <directionalLight
        position={[-sunDir[0] * 10, -sunDir[1] * 10, -sunDir[2] * 10]}
        intensity={0.32}
        color="#a9b8d0"
      />
      <group rotation={[0, 0, tilt]}>
        <PlanetBody
          visual={visual}
          radius={layout.planetRadius}
          timeMs={timeMs}
          textures={textures}
          detail={details[layout.planetId]}
          sunDir={sunDir}
          forceFallback={!textures[visual.texture]}
          lite={lite}
        />
      </group>
      {layout.moons.map((moon) => {
        const pos: [number, number, number] = [
          moon.direction3[0] * moon.orbitRadius,
          moon.direction3[1] * moon.orbitRadius,
          moon.direction3[2] * moon.orbitRadius,
        ];
        const ring = orbitRingPoints(moon.orbitRadius, visual.obliquityDeg);
        return (
          <group key={moon.def.id}>
            <Line
              points={ring}
              color="#dfe4ec"
              lineWidth={1}
              transparent
              opacity={0.2}
            />
            <MoonSphere
              def={moon.def}
              position={pos}
              radius={moon.radius}
              timeMs={timeMs}
              textures={textures}
              lite={lite}
            />
          </group>
        );
      })}
    </>
  );
}

export interface MoonFocusSceneProps {
  def: SatelliteDef;
  timeMs: number;
  textures: Record<string, THREE.Texture>;
  sunDir: [number, number, number];
  lite?: boolean;
}

/** Satellite close-up: the moon fills the view at the origin. */
export function MoonFocusBodies({
  def,
  timeMs,
  textures,
  sunDir,
  lite = false,
}: MoonFocusSceneProps) {
  return (
    <>
      <ambientLight intensity={0.22} color="#b8c6d8" />
      <directionalLight
        position={[sunDir[0] * 10, sunDir[1] * 10, sunDir[2] * 10]}
        intensity={SUN_KEY_LIGHT}
        color="#fff3df"
      />
      <directionalLight
        position={[-sunDir[0] * 10, -sunDir[1] * 10, -sunDir[2] * 10]}
        intensity={0.38}
        color="#a9b8d0"
      />
      <MoonSphere
        def={def}
        radius={1}
        timeMs={timeMs}
        textures={textures}
        lite={lite}
        detailed
      />
    </>
  );
}
