import { Matrix4, Quaternion, Vector3 } from 'three';
import type { Vec3 } from './astro';
import type { FrameKind } from './scene';

/**
 * Presentation-only registry for the 3D probe models.
 *
 * The ephemeris pipeline has no idea these exist: a mission id maps to one
 * bundled GLB, a per-model size, and how the model should be aimed. Only the
 * selected mission ever draws its model in 3D; every other mission — and the
 * whole 2D map — keeps the existing line glyph.
 */
export type ProbeModelAsset =
  | 'voyager'
  | 'juno'
  | 'jwst'
  | 'parker'
  | 'osiris'
  | 'europa'
  | 'perseverance'
  | 'curiosity'
  | 'mro'
  | 'lro'
  | 'ace'
  | 'wind'
  | 'dscovr'
  | 'stereo';

export type ProbeModelAim = 'earth' | 'sun';

export type ProbeEmphasis = 'idle' | 'hover' | 'selected';

export interface ProbeModelSpec {
  asset: ProbeModelAsset;
  /** Local bundled GLB, already normalised to Y-up with its aim axis on +Z. */
  url: string;
  /** RMS diameter of the model as a fraction of the scene fit radius. */
  size: number;
  /** Bounding radius around the model origin, in asset units (RMS diameter 1). */
  bounds: number;
  aim: ProbeModelAim;
  /** Slow spin around the local +Z axis, radians per second. */
  spin?: number;
  /** Curated 3/4 camera direction in model-local space for the “近看” close-up. */
  showcase: Vec3;
  /** Distance multiplier for that close-up (smaller = tighter framing). */
  closeup: number;
  /** Views in which the model replaces the glyph (default: both). */
  frames?: FrameKind[];
  /** Surface rovers render only in their dedicated surface scene, never in orbit. */
  surfaceOnly?: boolean;
}

/** Render layer used for probes so they stay in front of the exaggerated planets. */
export const PROBE_LAYER = 1;

export const PROBE_MODEL_CREDITS: Record<ProbeModelAsset, string> = {
  voyager: 'NASA/Michael D. Carbajal',
  juno: 'NASA 3D Resources',
  jwst: 'NASA/Christopher R. Meaney',
  parker: 'NASA/Matthew J. Garcia',
  osiris: 'NASA/Christopher R. Meaney',
  europa: 'NASA Visualization Technology Applications and Development (VTAD)',
  perseverance: 'NASA Visualization Technology Applications and Development (VTAD)',
  curiosity: 'NASA Visualization Technology Applications and Development (VTAD)',
  mro: 'NASA/JPL-Caltech',
  lro: 'NASA/Christopher R. Meaney',
  ace: 'NASA/Christopher R. Meaney',
  wind: 'NASA/Christopher R. Meaney',
  dscovr: 'NASA 3D Resources',
  stereo: 'NASA 3D Resources',
};

const MODEL_FILES: Record<ProbeModelAsset, string> = {
  voyager: 'voyager.glb',
  juno: 'juno.glb',
  jwst: 'jwst.glb',
  parker: 'parker.glb',
  osiris: 'osiris-rex.glb',
  europa: 'europa-clipper.glb',
  perseverance: 'perseverance.glb',
  curiosity: 'curiosity.glb',
  mro: 'mro.glb',
  lro: 'lro.glb',
  ace: 'ace.glb',
  wind: 'wind.glb',
  dscovr: 'dscovr.glb',
  stereo: 'stereo-a.glb',
};

function model(
  asset: ProbeModelAsset,
  opts: {
    size: number;
    bounds: number;
    aim: ProbeModelAim;
    showcase: Vec3;
    closeup: number;
    spin?: number;
    frames?: FrameKind[];
    surfaceOnly?: boolean;
  },
): ProbeModelSpec {
  return { asset, url: `/models/probes/${MODEL_FILES[asset]}`, ...opts };
}

/**
 * First batch: six missions, five models. Sizes are fraction-of-fitRadius and
 * get tuned so the model reads at overview scale without swallowing its host
 * planet (JWST sits almost on top of Earth in compressed views).
 */
export const PROBE_MODELS: Readonly<Record<string, ProbeModelSpec>> = {
  'voyager-1': model('voyager', {
    size: 0.045, bounds: 2.31, aim: 'earth', showcase: [0.6, 0.32, 0.73], closeup: 0.68, spin: 0.22,
  }),
  'voyager-2': model('voyager', {
    size: 0.045, bounds: 2.31, aim: 'earth', showcase: [0.6, 0.32, 0.73], closeup: 0.68, spin: 0.22,
  }),
  juno: model('juno', {
    size: 0.038, bounds: 1.13, aim: 'earth', showcase: [0.45, 0.42, 0.79], closeup: 0.98,
  }),
  jwst: model('jwst', {
    // +Z is the sun-facing shield normal, +Y the mirror boresight: view from
    // above and slightly anti-sun so the gold mirror sits in front of the shield.
    // Kept small at overview because L2 sits only a hair from Earth when compressed.
    size: 0.02, bounds: 1.18, aim: 'sun', showcase: [0.4, 0.82, -0.42], closeup: 0.84,
  }),
  'parker-solar-probe': model('parker', {
    size: 0.034, bounds: 1.96, aim: 'sun', showcase: [0.65, 0.38, 0.66], closeup: 0.74,
  }),
  'osiris-apex': model('osiris', {
    size: 0.04, bounds: 0.96, aim: 'earth', showcase: [0.55, 0.4, 0.73], closeup: 0.95,
  }),
  // ---- Second batch: NASA 3D Resources + VTAD ----
  'europa-clipper': model('europa', {
    size: 0.04, bounds: 0.98, aim: 'sun', showcase: [0.4, 0.35, 0.85], closeup: 0.95,
  }),
  perseverance: model('perseverance', {
    size: 0.034, bounds: 0.943, aim: 'sun', showcase: [0.55, 0.35, 0.76], closeup: 0.92, surfaceOnly: true,
  }),
  curiosity: model('curiosity', {
    size: 0.034, bounds: 0.939, aim: 'sun', showcase: [0.55, 0.35, 0.76], closeup: 0.92, surfaceOnly: true,
  }),
  mro: model('mro', {
    size: 0.04, bounds: 1.04, aim: 'earth', showcase: [0.45, 0.35, 0.82], closeup: 0.9,
  }),
  lro: model('lro', {
    // The Moon is only drawn in the Earth–Moon frame; keep this model there so it
    // never appears to sit beside Earth in the solar view.
    size: 0.018, bounds: 1.142, aim: 'earth', showcase: [0.55, 0.35, 0.76], closeup: 0.9,
    frames: ['earthMoon'],
  }),
  ace: model('ace', {
    size: 0.045, bounds: 1.56, aim: 'sun', spin: 0.12, showcase: [0.45, 0.35, 0.82], closeup: 0.78,
  }),
  wind: model('wind', {
    size: 0.034, bounds: 1.847, aim: 'sun', showcase: [0.45, 0.35, 0.82], closeup: 0.36,
  }),
  dscovr: model('dscovr', {
    size: 0.04, bounds: 0.955, aim: 'earth', showcase: [0.45, 0.35, 0.82], closeup: 0.9,
  }),
  'stereo-a': model('stereo', {
    size: 0.04, bounds: 1.947, aim: 'sun', showcase: [0.45, 0.35, 0.82], closeup: 0.7,
  }),
};

export function probeModelSupportsFrame(spec: ProbeModelSpec, frame: FrameKind): boolean {
  return !spec.frames || spec.frames.includes(frame);
}

export const PROBE_MODEL_URLS: readonly string[] = Array.from(
  new Set(Object.values(PROBE_MODELS).map((spec) => spec.url)),
);

const EMPHASIS_SCALE: Record<ProbeEmphasis, number> = {
  idle: 1,
  hover: 1.12,
  selected: 1.5,
};

export function probeModelFor(missionId: string): ProbeModelSpec | null {
  return PROBE_MODELS[missionId] ?? null;
}

/** Orbit / orbit-close-up lookup: excludes surface-only rover models. */
export function probeModelForOrbit(missionId: string): ProbeModelSpec | null {
  const spec = PROBE_MODELS[missionId];
  return spec && !spec.surfaceOnly ? spec : null;
}

/** World-space diameter (scene units) for a model normalised to RMS diameter 1. */
export function probeModelWorldSize(fitRadius: number, spec: ProbeModelSpec, emphasis: ProbeEmphasis = 'idle'): number {
  return fitRadius * spec.size * EMPHASIS_SCALE[emphasis];
}

/** World-space bounding radius around the model origin, used to frame close-ups. */
export function probeModelWorldBounds(fitRadius: number, spec: ProbeModelSpec, emphasis: ProbeEmphasis = 'selected'): number {
  return fitRadius * spec.size * spec.bounds * EMPHASIS_SCALE[emphasis];
}

/**
 * Builds the quaternion for a probe model: local +Z points along `aimDir`,
 * local +Y is rolled toward `up` (ecliptic north), with an optional spin about
 * local +Z. Pure so it can be unit-tested without a WebGL context.
 */
export function probeAttitudeQuaternion(
  aimDir: Vec3,
  up: Vec3,
  spinAngle = 0,
): [number, number, number, number] {
  const forward = new Vector3(aimDir[0], aimDir[1], aimDir[2]);
  if (forward.lengthSq() < 1e-12) forward.set(0, 0, 1);
  forward.normalize();

  const hint = new Vector3(up[0], up[1], up[2]);
  if (hint.lengthSq() < 1e-12) hint.set(0, 1, 0);
  hint.normalize();

  const right = new Vector3().crossVectors(hint, forward);
  if (right.lengthSq() < 1e-8) {
    // Looking straight along the roll reference: fall back to any stable axis.
    const fallback = Math.abs(forward.y) < 0.9 ? new Vector3(0, 1, 0) : new Vector3(1, 0, 0);
    right.crossVectors(fallback, forward);
  }
  right.normalize();
  const trueUp = new Vector3().crossVectors(forward, right).normalize();

  const c = Math.cos(spinAngle);
  const s = Math.sin(spinAngle);
  const xAxis = right.clone().multiplyScalar(c).addScaledVector(trueUp, s);
  const yAxis = trueUp.clone().multiplyScalar(c).addScaledVector(right, -s);

  const basis = new Matrix4().makeBasis(xAxis, yAxis, forward);
  const q = new Quaternion().setFromRotationMatrix(basis);
  return [q.x, q.y, q.z, q.w];
}

/**
 * Direction the probe's aim axis should point, in three.js scene coordinates.
 * Declared on the presentation layer so the camera and renderer agree.
 */
export function probeAimDirection(
  aim: ProbeModelAim,
  position: Vec3,
  earthPosition: [number, number, number],
  sunDirectionFromEarth: [number, number, number],
  frame: FrameKind,
): Vec3 {
  let x: number, y: number, z: number;
  if (aim === 'earth') {
    x = earthPosition[0] - position[0];
    y = earthPosition[1] - position[1];
    z = earthPosition[2] - position[2];
  } else if (frame === 'earthMoon') {
    [x, y, z] = sunDirectionFromEarth;
  } else {
    // Solar frame: the Sun sits at the origin.
    x = -position[0];
    y = -position[1];
    z = -position[2];
  }
  const l = Math.hypot(x, y, z);
  return l > 1e-9 ? [x / l, y / l, z / l] : [0, 0, 1];
}

/**
 * Curated 3/4 close-up camera direction in world space: the local `showcase`
 * vector is carried through the same attitude used to draw the model.
 */
export function probeShowcaseViewDir(spec: ProbeModelSpec, aimDir: Vec3): [number, number, number] {
  const q = probeAttitudeQuaternion(aimDir, [0, 1, 0], 0);
  const dir = new Vector3(spec.showcase[0], spec.showcase[1], spec.showcase[2]).normalize();
  dir.applyQuaternion(new Quaternion(q[0], q[1], q[2], q[3]));
  return [dir.x, dir.y, dir.z];
}
