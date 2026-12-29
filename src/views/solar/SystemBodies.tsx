import { useEffect, useState } from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { Line } from '@react-three/drei';
import { BODY_VISUALS } from '../../lib/bodyVisuals';
import { satelliteAngleRad, type SatelliteDef } from '../../lib/satellites';
import { satelliteTextureSetAsync, type MoonTextureQuality, type MoonTextureSet } from '../../lib/satelliteTextures';
import type { PlanetSystemLayout } from '../../lib/systemView';
import {
  Atmosphere,
  BODY_AMBIENT_INTENSITY,
  BODY_FILL_INTENSITY,
  PlanetBody,
  SUN_KEY_LIGHT,
  type PlanetDetailMaps,
} from './BodyMeshes';

interface MoonMaterialMaps {
  map: THREE.Texture;
  normalMap?: THREE.Texture;
  roughnessMap?: THREE.Texture;
}

const moonCanvasCache = new Map<string, MoonMaterialMaps>();

/** Converts a generated moon canvas set into cached Three.js textures. */
function moonMaterialFromSet(
  id: string,
  quality: MoonTextureQuality,
  set: MoonTextureSet,
  anisotropy: number,
): MoonMaterialMaps {
  const key = `${id}:${quality}`;
  const cached = moonCanvasCache.get(key);
  if (cached) return cached;
  const map = new THREE.CanvasTexture(set.albedo);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.anisotropy = anisotropy;
  map.needsUpdate = true;
  let normalMap: THREE.CanvasTexture | undefined;
  if (set.normal) {
    normalMap = new THREE.CanvasTexture(set.normal);
    normalMap.colorSpace = THREE.NoColorSpace;
    normalMap.wrapS = THREE.RepeatWrapping;
    normalMap.anisotropy = anisotropy;
    normalMap.needsUpdate = true;
  }
  let roughnessMap: THREE.CanvasTexture | undefined;
  if (set.roughness) {
    roughnessMap = new THREE.CanvasTexture(set.roughness);
    roughnessMap.colorSpace = THREE.NoColorSpace;
    roughnessMap.wrapS = THREE.RepeatWrapping;
    roughnessMap.anisotropy = anisotropy;
    roughnessMap.needsUpdate = true;
  }
  const entry: MoonMaterialMaps = { map, normalMap, roughnessMap };
  moonCanvasCache.set(key, entry);
  return entry;
}

interface MoonSphereProps {
  def: SatelliteDef;
  position?: [number, number, number];
  radius: number;
  timeMs: number;
  textures: Record<string, THREE.Texture>;
  detail?: PlanetDetailMaps;
  /** Unit vector from the moon toward the Sun (for atmosphere shells). */
  sunDir?: [number, number, number];
  lite?: boolean;
  detailed?: boolean;
}

function MoonSphere({
  def,
  position = [0, 0, 0],
  radius,
  timeMs,
  textures,
  detail,
  sunDir = [0, 0.4, 1],
  lite = false,
  detailed = false,
}: MoonSphereProps) {
  const gl = useThree((s) => s.gl);
  const maxAnisotropy = Math.min(16, gl.capabilities.getMaxAnisotropy() || 8);
  const visual = BODY_VISUALS[def.id];
  const realTexture = visual?.texture ? textures[visual.texture] : undefined;
  const [material, setMaterial] = useState<MoonMaterialMaps | null>(null);
  useEffect(() => {
    if (realTexture) {
      setMaterial({
        map: realTexture,
        normalMap: detail?.normalMap,
        roughnessMap: detail?.roughnessMap,
      });
      return;
    }
    let alive = true;
    // One idle-slice generation per moon; the sphere paints in its fallback
    // colour immediately instead of blocking the first frame on noise/craters.
    const quality: MoonTextureQuality = lite || !detailed ? 'low' : 'standard';
    const cancel = satelliteTextureSetAsync(def.id, quality, (set) => {
      if (!alive || !set) return;
      setMaterial(moonMaterialFromSet(def.id, quality, set, maxAnisotropy));
    });
    return () => {
      alive = false;
      cancel();
    };
  }, [def.id, realTexture, detail, maxAnisotropy, detailed, lite]);

  const map = material?.map ?? null;
  const normalMap = lite ? undefined : material?.normalMap;
  const roughnessMap = lite ? undefined : material?.roughnessMap;
  const hasRoughness = !!roughnessMap;
  // Tidally locked: spin follows the orbital phase (plus an optional texture offset).
  const spin = satelliteAngleRad(def, timeMs) + ((visual?.lonOffsetDeg ?? 0) * Math.PI) / 180;
  const shape = visual?.shape ?? [1, 1, 1];
  const segments = detailed ? (lite ? 32 : 96) : lite ? 16 : 48;
  const atmoRadius = radius * Math.max(shape[0], shape[1], shape[2]);

  return (
    <group position={position}>
      <group rotation={[0, spin, 0]} scale={shape}>
        <mesh>
          <sphereGeometry args={[radius, segments, Math.max(8, Math.round(segments / 2))]} />
          {map ? (
            lite ? (
              <meshLambertMaterial key="moon-map-lite" map={map} />
            ) : (
              <meshStandardMaterial
                key={`moon-map-${normalMap ? 'n' : ''}${roughnessMap ? 'r' : ''}`}
                map={map}
                normalMap={normalMap}
                roughnessMap={roughnessMap}
                roughness={hasRoughness ? 1 : visual?.roughness ?? 0.94}
                metalness={0}
              />
            )
          ) : lite ? (
            <meshLambertMaterial key="moon-fallback-lite" color={visual?.fallback ?? def.color} />
          ) : (
            <meshStandardMaterial
              key="moon-fallback"
              color={visual?.fallback ?? def.color}
              roughness={visual?.roughness ?? 0.94}
              metalness={0}
            />
          )}
        </mesh>
      </group>
      {visual?.atmosphere && map && (
        <Atmosphere config={visual.atmosphere} radius={atmoRadius} sunDir={sunDir} />
      )}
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
      <ambientLight intensity={BODY_AMBIENT_INTENSITY} color="#b8c6d8" />
      <directionalLight
        position={[sunDir[0] * 10, sunDir[1] * 10, sunDir[2] * 10]}
        intensity={SUN_KEY_LIGHT}
        color="#fff3df"
      />
      <directionalLight
        position={[-sunDir[0] * 10, -sunDir[1] * 10, -sunDir[2] * 10]}
        intensity={BODY_FILL_INTENSITY}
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
              detail={details[moon.def.id]}
              sunDir={sunDir}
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
  details: Record<string, PlanetDetailMaps>;
  sunDir: [number, number, number];
  lite?: boolean;
}

/** Satellite close-up: the moon fills the view at the origin. */
export function MoonFocusBodies({
  def,
  timeMs,
  textures,
  details,
  lite = false,
}: MoonFocusSceneProps) {
  // The close-up is a showcase view with a fixed camera offset; a curated
  // three-quarter key light keeps every moon well lit instead of showing its
  // night side depending on where its parent happens to be in its orbit.
  const showcaseSun: [number, number, number] = [-0.45, 0.38, 0.8];
  const sunLen = Math.hypot(showcaseSun[0], showcaseSun[1], showcaseSun[2]);
  const sunDir: [number, number, number] = [
    showcaseSun[0] / sunLen,
    showcaseSun[1] / sunLen,
    showcaseSun[2] / sunLen,
  ];
  return (
    <>
      <ambientLight intensity={BODY_AMBIENT_INTENSITY} color="#b8c6d8" />
      <directionalLight
        position={[sunDir[0] * 10, sunDir[1] * 10, sunDir[2] * 10]}
        intensity={SUN_KEY_LIGHT}
        color="#fff6e8"
      />
      <directionalLight
        position={[-sunDir[0] * 10, -sunDir[1] * 10, -sunDir[2] * 10]}
        intensity={BODY_FILL_INTENSITY}
        color="#a9b8d0"
      />
      <MoonSphere
        def={def}
        radius={1}
        timeMs={timeMs}
        textures={textures}
        detail={details[def.id]}
        sunDir={sunDir}
        lite={lite}
        detailed
      />
    </>
  );
}
