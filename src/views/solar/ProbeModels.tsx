import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import { Environment, Lightformer } from '@react-three/drei';
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import {
  PROBE_LAYER,
  probeAimDirection,
  probeAttitudeQuaternion,
  probeModelFor,
  probeModelSupportsFrame,
  probeModelWorldSize,
  type ProbeModelSpec,
} from '../../lib/probeModels';
import type { FrameKind, FrameView } from '../../lib/scene';

const UP: [number, number, number] = [0, 1, 0];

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
      if (m instanceof THREE.MeshStandardMaterial) {
        m.metalness = Math.min(m.metalness ?? 0, 0.55);
        m.roughness = Math.max(m.roughness ?? 0.5, 0.3);
        m.envMapIntensity = 0.95;
      }
    }
  });
  strip.forEach((obj) => obj.removeFromParent());
  return { scene };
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
}

/** The single visible 3D model: always the currently selected probe. */
function SelectedProbeModel({ spec, template, position, aimDir, fitRadius }: SelectedProbeModelProps) {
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
        if (c instanceof THREE.MeshStandardMaterial) {
          c.metalness = Math.min(c.metalness ?? 0, 0.55);
          c.roughness = Math.max(c.roughness ?? 0.5, 0.3);
          c.envMapIntensity = 0.95;
        }
        c.transparent = false;
        c.opacity = 1;
        c.depthWrite = true;
        return c;
      });
      obj.material = Array.isArray(obj.material) ? mats : mats[0];
      cloned.push(...mats);
    });
    return { object: clone, materials: cloned };
  }, [template]);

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

interface ProbeModelsProps {
  /** The selected probe, if it is currently inside the frame. Null for unmodeled missions. */
  item: FrameView['probes'][number] | null;
  fitRadius: number;
  frame: FrameKind;
  /** Earth centre in three.js scene coordinates. */
  earthPosition: [number, number, number];
  /** Unit vector pointing from the Earth–Moon frame toward the Sun. */
  sunDirection: [number, number, number];
  /** Reports the mission id whose model is on screen, or null while loading/failed/absent. */
  onReady: (missionId: string | null) => void;
}

/**
 * Draws a 3D model only for the probe the visitor is actually looking at.
 * Unselected probes stay as their monochrome glyphs, so the 3D view keeps its
 * calm overview and no GLB is fetched until a modeled mission is selected.
 */
export default function ProbeModels({
  item,
  fitRadius,
  frame,
  earthPosition,
  sunDirection,
  onReady,
}: ProbeModelsProps) {
  const missionId = item?.state.mission.id ?? null;
  const spec = missionId ? probeModelFor(missionId) : null;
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

  const position = toThree(item.display);
  const aimDir = probeAimDirection(spec.aim, position, earthPosition, sunDirection, frame);

  return (
    <>
      {/* Local procedural studio reflections: no HDR file and no network request. */}
      <Environment resolution={64} frames={1} environmentIntensity={0.65}>
        <color attach="background" args={['#10171b']} />
        <Lightformer
          form="rect"
          intensity={2.3}
          color="#fff0d8"
          position={[4, 4, 5]}
          scale={[5, 5, 1]}
          target={[0, 0, 0]}
        />
        <Lightformer
          form="rect"
          intensity={1.05}
          color="#a9c2d8"
          position={[-5, 1, -4]}
          scale={[5, 4, 1]}
          target={[0, 0, 0]}
        />
        <Lightformer
          form="ring"
          intensity={0.7}
          color="#e9e1d3"
          position={[0, 5, 0]}
          scale={3.2}
          target={[0, 0, 0]}
        />
      </Environment>
      <SelectedProbeModel
        key={missionId}
        spec={spec}
        template={loaded.asset.scene}
        position={position}
        aimDir={aimDir}
        fitRadius={fitRadius}
      />
    </>
  );
}
