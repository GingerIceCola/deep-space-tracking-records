import fs from 'node:fs';
import path from 'node:path';
import { Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import {
  PROBE_MODELS,
  PROBE_MODEL_URLS,
  probeAimDirection,
  probeAttitudeQuaternion,
  probeModelFor,
  probeModelSupportsFrame,
  probeModelWorldBounds,
  probeModelWorldSize,
  probeShowcaseViewDir,
} from '../../src/lib/probeModels';

const publicDir = path.resolve(process.cwd(), 'public');
const manifest = JSON.parse(fs.readFileSync(path.join(publicDir, 'data/manifest.json'), 'utf8')) as {
  missions: Array<{ id: string; orbitMode?: string }>;
};
const MODELED_MISSION_IDS = [
  'ace',
  'curiosity',
  'dscovr',
  'europa-clipper',
  'juno',
  'jwst',
  'lro',
  'mro',
  'osiris-apex',
  'parker-solar-probe',
  'perseverance',
  'stereo-a',
  'voyager-1',
  'voyager-2',
  'wind',
];
const EARTH_MOON_ONLY = ['lro'];

function glbJson(file: string): { extensionsUsed?: string[]; extensionsRequired?: string[] } {
  const buf = fs.readFileSync(file);
  expect(buf.toString('ascii', 0, 4)).toBe('glTF');
  const jsonLength = buf.readUInt32LE(12);
  return JSON.parse(buf.toString('utf8', 20, 20 + jsonLength).replace(/\0+$/, ''));
}

function rotated(q: [number, number, number, number], v: [number, number, number]) {
  return new Vector3(v[0], v[1], v[2]).applyQuaternion(new Quaternion(q[0], q[1], q[2], q[3]));
}

describe('probe model registry', () => {
  it('maps only real in-service catalog missions, including approximate-orbit ones', () => {
    const byId = new Map(manifest.missions.map((m) => [m.id, m]));
    expect(Object.keys(PROBE_MODELS).sort()).toEqual(MODELED_MISSION_IDS);
    for (const id of Object.keys(PROBE_MODELS)) {
      const mission = byId.get(id);
      expect(mission, `unknown mission ${id}`).toBeDefined();
      expect(['horizons', 'approx']).toContain(mission?.orbitMode ?? 'horizons');
      expect(probeModelFor(id)).not.toBeNull();
    }
    expect(probeModelFor('new-horizons')).toBeNull();
    expect(probeModelFor('imap')).toBeNull();
  });

  it('reuses one Voyager asset for both probes and ships fourteen unique local GLBs', () => {
    expect(PROBE_MODELS['voyager-1'].url).toBe(PROBE_MODELS['voyager-2'].url);
    expect(PROBE_MODEL_URLS).toHaveLength(14);
    for (const url of PROBE_MODEL_URLS) {
      expect(url).toMatch(/^\/models\/probes\/[\w-]+\.glb$/);
      const file = path.join(publicDir, url.replace(/^\/+/, ''));
      expect(fs.existsSync(file), `missing model ${url}`).toBe(true);
      const bytes = fs.statSync(file).size;
      // DSCOVR is a tiny colour-only model; Europa Clipper is the heaviest
      // allowed now that normal and metalness/roughness maps are retained.
      expect(bytes).toBeGreaterThan(100_000);
      expect(bytes).toBeLessThan(3_000_000);
      const gltf = glbJson(file);
      // No Draco/KTX2/WebP extensions: the browser must not need a decoder or CDN.
      expect(gltf.extensionsRequired ?? []).not.toContain('KHR_draco_mesh_compression');
      expect(gltf.extensionsRequired ?? []).not.toContain('KHR_texture_basisu');
      expect((gltf.extensionsUsed ?? []).filter((e) => e !== 'KHR_mesh_quantization')).toEqual([]);
    }
  });

  it('keeps moon-only models out of the solar frame', () => {
    for (const id of Object.keys(PROBE_MODELS)) {
      const spec = probeModelFor(id)!;
      expect(probeModelSupportsFrame(spec, 'solar'), id).toBe(!EARTH_MOON_ONLY.includes(id));
      expect(probeModelSupportsFrame(spec, 'earthMoon'), id).toBe(true);
    }
  });

  it('keeps model sizes proportional to the scene and emphasises hover/selection', () => {
    for (const spec of Object.values(PROBE_MODELS)) {
      const idle = probeModelWorldSize(2, spec, 'idle');
      const hover = probeModelWorldSize(2, spec, 'hover');
      const selected = probeModelWorldSize(2, spec, 'selected');
      expect(idle).toBeGreaterThan(0);
      expect(hover).toBeGreaterThan(idle);
      expect(selected).toBeGreaterThan(hover);
      expect(probeModelWorldSize(4, spec, 'idle')).toBeCloseTo(idle * 2, 10);
      expect(probeModelWorldBounds(2, spec, 'selected')).toBeGreaterThan(selected * 0.5);
    }
  });
});

describe('probe orientation helpers', () => {
  it('maps local +Z onto the aim direction and rolls +Y toward ecliptic north', () => {
    const aim = new Vector3(0.3, -0.4, 0.8).normalize();
    const up = new Vector3(0, 1, 0);
    const q = probeAttitudeQuaternion([aim.x, aim.y, aim.z], [0, 1, 0]);
    expect(Math.hypot(...q)).toBeCloseTo(1, 10);
    const z = rotated(q, [0, 0, 1]);
    expect(z.x).toBeCloseTo(aim.x, 6);
    expect(z.y).toBeCloseTo(aim.y, 6);
    expect(z.z).toBeCloseTo(aim.z, 6);
    const y = rotated(q, [0, 1, 0]);
    // +Y is the component of ecliptic north perpendicular to the aim axis.
    expect(y.length()).toBeCloseTo(1, 8);
    expect(y.dot(aim)).toBeCloseTo(0, 8);
    expect(y.y).toBeCloseTo(up.clone().projectOnPlane(aim).normalize().y, 8);
    expect(y.y).toBeGreaterThan(0);
    expect(up.length()).toBe(1);
  });

  it('stays valid when the aim direction is parallel to the roll reference', () => {
    const q = probeAttitudeQuaternion([0, 1, 0], [0, 1, 0]);
    expect(Math.hypot(...q)).toBeCloseTo(1, 8);
    const z = rotated(q, [0, 0, 1]);
    expect(z.x).toBeCloseTo(0, 6);
    expect(z.y).toBeCloseTo(1, 6);
    expect(z.z).toBeCloseTo(0, 6);
  });

  it('spins about local +Z without changing the aim direction', () => {
    const aim: [number, number, number] = [0.2, 0.5, -0.84];
    const a = new Vector3(...aim).normalize();
    const base = probeAttitudeQuaternion([a.x, a.y, a.z], [0, 1, 0], 0);
    const spun = probeAttitudeQuaternion([a.x, a.y, a.z], [0, 1, 0], Math.PI / 2);
    const z0 = rotated(base, [0, 0, 1]);
    const z1 = rotated(spun, [0, 0, 1]);
    expect(z1.distanceTo(z0)).toBeLessThan(1e-6);
    const y0 = rotated(base, [0, 1, 0]);
    const y1 = rotated(spun, [0, 1, 0]);
    expect(y1.distanceTo(y0)).toBeGreaterThan(0.5);
  });

  it('resolves earth/sun aim directions in the solar and Earth–Moon frames', () => {
    const earth: [number, number, number] = [10, 0, 0];
    const earthAim = probeAimDirection('earth', [1, 2, 3], earth, [-1, 0, 0], 'solar');
    expect(earthAim[0]).toBeGreaterThan(0);
    expect(Math.hypot(...earthAim)).toBeCloseTo(1, 10);

    const sunAim = probeAimDirection('sun', [1, 2, 3], earth, [-1, 0, 0], 'solar');
    expect(sunAim[0]).toBeLessThan(0);
    expect(sunAim[1]).toBeLessThan(0);
    expect(sunAim[2]).toBeLessThan(0);

    const emAim = probeAimDirection('sun', [1, 2, 3], [0, 0, 0], [-0.6, 0, 0.8], 'earthMoon');
    expect(emAim).toEqual([-0.6, 0, 0.8]);
  });

  it('produces a unit close-up camera direction from each showcase vector', () => {
    for (const spec of Object.values(PROBE_MODELS)) {
      const dir = probeShowcaseViewDir(spec, [0, 0, 1]);
      expect(Math.hypot(...dir)).toBeCloseTo(1, 8);
      const local = new Vector3(spec.showcase[0], spec.showcase[1], spec.showcase[2]).normalize();
      const q = probeAttitudeQuaternion([0, 0, 1], [0, 1, 0]);
      const expected = rotated(q, [local.x, local.y, local.z]);
      expect(dir[0]).toBeCloseTo(expected.x, 6);
      expect(dir[1]).toBeCloseTo(expected.y, 6);
      expect(dir[2]).toBeCloseTo(expected.z, 6);
    }
  });
});
