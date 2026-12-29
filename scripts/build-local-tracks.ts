/**
 * Builds fine-cadence planet-centred local tracks for probes in short-period
 * orbits:
 *   - Horizons missions: subdivide each 6h snapshot interval with a two-body
 *     Kepler propagation from the stored position+velocity (residual-corrected
 *     to land exactly on the next 6h ephemeris node);
 *   - approximate Kepler missions: evaluate the public orbital elements directly.
 *
 * Output: public/data/tracks/local/<id>.json + index.json
 * Points are `[unix_ms, x, y, z]` in km relative to `center` (ecliptic J2000 axes).
 *
 *   npm run data:local
 */
import fs from 'node:fs';
import path from 'node:path';
import { AU_KM, DAY_S, type Vec3 } from '../src/lib/astro';
import { BODY_VISUALS } from '../src/lib/bodyVisuals';
import {
  localTrackIndexSchema,
  localTrackSchema,
  snapshotSchema,
  type LocalTrack,
  type LocalTrackIndex,
  type LocalTrackIndexEntry,
  type Snapshot,
  type StateSeries,
} from '../src/lib/schema';
import { SYSTEM_CAPTURE_RADIUS_KM } from '../src/lib/systemProbes';
import {
  BODY_MU_KM3_S2,
  keplerRelativeAU,
  propagateTwoBodyKm,
  solveKepler,
  twoBodyPeriodSec,
} from './lib/approxOrbit';
import { loadMissionCatalog, type CatalogMission } from './lib/catalog';
import { parseCli, resolveNow } from './lib/cli';

/**
 * Fine local tracks are mainly for short-period orbiters, but long-period
 * captured probes (Juno, ~53 days at Jupiter) also need dense sampling around
 * their fast periapsis passage so the orbit does not collapse into a 6h kite.
 */
const LOCAL_MAX_PERIOD_H = 24 * 75;
const STEP_5M = 5 * 60_000;
const STEP_12M = 12 * 60_000;
const STEP_15M = 15 * 60_000;
const STEP_20M = 20 * 60_000;

/** Bodies whose system views render local probe arcs (Earth's Moon uses 地月系). */
const LOCAL_PLANETS = Object.keys(SYSTEM_CAPTURE_RADIUS_KM).filter(
  (id) => id !== 'earth' && id !== 'moon' && !!BODY_VISUALS[id],
);

function localStepFor(periodSec: number): number {
  const hours = periodSec / 3600;
  if (hours < 12) return STEP_5M;
  if (hours < 48) return STEP_12M;
  if (hours <= 96) return STEP_20M;
  return STEP_15M;
}

function round1(x: number): number {
  return Math.round(x * 10) / 10;
}

function relativeStateKm(
  snapshot: Snapshot,
  probeId: string,
  bodyId: string,
  globalIndex: number,
): { r: Vec3; v: Vec3 } | null {
  const probe = snapshot.probes[probeId];
  const body = snapshot.bodies[bodyId];
  if (!probe || !body) return null;
  return relativeStateFromSeries(probe, body, globalIndex);
}

function relativeStateFromSeries(probe: StateSeries, body: StateSeries, globalIndex: number): { r: Vec3; v: Vec3 } | null {
  const pi = globalIndex - probe.startIndex;
  const bi = globalIndex - body.startIndex;
  const pn = probe.states.length / 6;
  const bn = body.states.length / 6;
  if (pi < 0 || pi >= pn || bi < 0 || bi >= bn) return null;
  const o = pi * 6;
  const bo = bi * 6;
  const r: Vec3 = [0, 0, 0];
  const v: Vec3 = [0, 0, 0];
  for (let k = 0; k < 3; k++) {
    r[k] = (probe.states[o + k] - body.states[bo + k]) * AU_KM;
    v[k] = ((probe.states[o + 3 + k] - body.states[bo + 3 + k]) * AU_KM) / DAY_S;
  }
  return { r, v };
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

interface LocalPlan {
  mission: CatalogMission;
  center: string;
  periodSec: number;
  kind: 'horizons' | 'approx';
}

/** Picks the planet with the smallest median distance if the probe stays inside its capture radius. */
function findHorizonsCenter(snapshot: Snapshot, missionId: string): string | null {
  let best: { id: string; distance: number } | null = null;
  const probe = snapshot.probes[missionId];
  if (!probe) return null;
  const frameCount = snapshot.times.length;
  const sampleStride = Math.max(1, Math.floor(frameCount / 48));
  for (const planetId of LOCAL_PLANETS) {
    const body = snapshot.bodies[planetId];
    if (!body) continue;
    const distances: number[] = [];
    for (let gi = 0; gi < frameCount; gi += sampleStride) {
      const state = relativeStateFromSeries(probe, body, gi);
      if (!state) continue;
      distances.push(Math.hypot(state.r[0], state.r[1], state.r[2]));
    }
    if (distances.length === 0) continue;
    const d = median(distances);
    if (!best || d < best.distance) best = { id: planetId, distance: d };
  }
  if (!best) return null;
  const capture = SYSTEM_CAPTURE_RADIUS_KM[best.id] ?? 0;
  return best.distance <= capture ? best.id : null;
}

function horizonsPeriodSec(snapshot: Snapshot, missionId: string, center: string): number | null {
  const probe = snapshot.probes[missionId];
  const body = snapshot.bodies[center];
  const mu = BODY_MU_KM3_S2[center];
  if (!probe || !body || !mu) return null;
  const frameCount = snapshot.times.length;
  const sampleStride = Math.max(1, Math.floor(frameCount / 48));
  const periods: number[] = [];
  let bound = 0;
  let total = 0;
  for (let gi = 0; gi < frameCount; gi += sampleStride) {
    const state = relativeStateFromSeries(probe, body, gi);
    if (!state) continue;
    total++;
    const period = twoBodyPeriodSec(state.r, state.v, mu);
    if (period !== null && Number.isFinite(period)) {
      periods.push(period);
      bound++;
    }
  }
  if (periods.length === 0 || bound / Math.max(1, total) < 0.8) return null;
  return median(periods);
}

function planMission(snapshot: Snapshot, mission: CatalogMission): LocalPlan | null {
  if (mission.status === 'surface') return null;
  if (mission.orbitMode === 'approx') {
    if (!mission.orbit || mission.orbit.model !== 'kepler') return null;
    const center = mission.orbit.center;
    if (!LOCAL_PLANETS.includes(center)) return null;
    const mu = BODY_MU_KM3_S2[center];
    if (!mu) return null;
    const periodSec = 2 * Math.PI * Math.sqrt((mission.orbit.aKm ** 3) / mu);
    if (!(periodSec > 0) || periodSec / 3600 > LOCAL_MAX_PERIOD_H) return null;
    return { mission, center, periodSec, kind: 'approx' };
  }
  const center = findHorizonsCenter(snapshot, mission.id);
  if (!center) return null;
  const periodSec = horizonsPeriodSec(snapshot, mission.id, center);
  if (periodSec === null || periodSec / 3600 > LOCAL_MAX_PERIOD_H) return null;
  return { mission, center, periodSec, kind: 'horizons' };
}

interface BuiltLocalTrack {
  track: LocalTrack;
  entry: LocalTrackIndexEntry;
}

function buildApproxTrack(snapshot: Snapshot, plan: LocalPlan): BuiltLocalTrack | null {
  const orbit = plan.mission.orbit;
  if (!orbit || orbit.model !== 'kepler') return null;
  const mu = BODY_MU_KM3_S2[orbit.center];
  if (!mu) return null;
  const times = snapshot.times;
  const t0 = times[0];
  const t1 = times[times.length - 1];
  const epochMs = Date.parse(orbit.epoch);
  const n = Math.sqrt(mu / orbit.aKm ** 3); // rad/s
  const M0 = (orbit.m0Deg * Math.PI) / 180;
  // Sample uniformly in eccentric anomaly so eccentric orbits get dense samples
  // near periapsis (where the true anomaly sweeps fastest) and stay cheap at apocentre.
  const eccFactor = Math.sqrt((1 + orbit.e) / Math.max(1e-6, 1 - orbit.e));
  const perOrbit = Math.max(96, Math.ceil((2 * Math.PI * eccFactor) / 0.18));
  const dE = (2 * Math.PI) / perOrbit;
  const meanAt = (E: number) => E - orbit.e * Math.sin(E);
  const eccentricAt = (tMs: number): number => {
    const M = M0 + n * ((tMs - epochMs) / 1000);
    const wrapped = solveKepler(M, orbit.e);
    const turn = Math.round((M - meanAt(wrapped)) / (2 * Math.PI));
    return wrapped + 2 * Math.PI * turn;
  };
  const timeAt = (E: number): number => epochMs + ((meanAt(E) - M0) / n) * 1000;

  const points: Array<[number, number, number, number]> = [];
  const add = (ms: number) => {
    if (points.length && ms <= points[points.length - 1][0]) return;
    const rel = keplerRelativeAU(orbit, ms);
    points.push([ms, round1(rel[0] * AU_KM), round1(rel[1] * AU_KM), round1(rel[2] * AU_KM)]);
  };
  add(t0);
  const E0 = eccentricAt(t0);
  const E1 = eccentricAt(t1);
  for (let E = E0 + dE; E < E1; E += dE) {
    const ms = Math.round(timeAt(E));
    if (ms <= t0 || ms >= t1) continue;
    add(ms);
  }
  add(t1);

  let stepMs = 0;
  for (let i = 1; i < points.length; i++) {
    stepMs = Math.max(stepMs, points[i][0] - points[i - 1][0]);
  }
  const track: LocalTrack = {
    id: plan.mission.id,
    center: plan.center,
    source: `近似轨道 · 开普勒根数直接展开（非 Horizons 星历）· ${plan.center} 中心黄道 J2000 · km`,
    start: t0,
    end: t1,
    stepMs,
    periodSec: Math.round(plan.periodSec),
    approx: true,
    note: '由公开轨道根数按开普勒模型在显示窗口内展开（按偏近点角等距采样，近拱点更密）；仅用于行星系视图中的局部轨道显示。',
    points,
  };
  localTrackSchema.parse(track);
  return {
    track,
    entry: {
      id: track.id,
      center: track.center,
      points: points.length,
      start: t0,
      end: t1,
      stepMs,
      periodSec: Math.round(plan.periodSec),
      approx: true,
    },
  };
}

/**
 * Long-period, high-eccentricity probes (Juno) spend most of their orbit far
 * from the planet and whip through periapsis in a few hours. Choose a step per
 * 6h snapshot interval from the sampled closest approach so the sharp turn is
 * resolved without ballooning the file (all choices divide 6h evenly).
 */
function adaptiveStepMs(
  r0: Vec3,
  v0: Vec3,
  mu: number,
  dtFrameMs: number,
  planetRadiusKm: number,
): number {
  let rMin = Math.hypot(r0[0], r0[1], r0[2]);
  for (const frac of [0.25, 0.5, 0.75]) {
    const p = propagateTwoBodyKm(r0, v0, mu, (dtFrameMs / 1000) * frac);
    if (p) rMin = Math.min(rMin, Math.hypot(p[0], p[1], p[2]));
  }
  const ratio = rMin / planetRadiusKm;
  if (ratio < 4) return 60_000;
  if (ratio < 10) return 120_000;
  if (ratio < 25) return STEP_5M;
  if (ratio < 60) return 600_000;
  return 1_800_000;
}

function buildHorizonsTrack(snapshot: Snapshot, plan: LocalPlan): BuiltLocalTrack | null {
  const times = snapshot.times;
  const frameCount = times.length;
  const bodyId = plan.center;
  const mu = BODY_MU_KM3_S2[bodyId];
  const probe = snapshot.probes[plan.mission.id];
  const body = snapshot.bodies[bodyId];
  if (!mu || !probe || !body) return null;
  const baseStepMs = localStepFor(plan.periodSec);
  const adaptive = plan.periodSec / 3600 > 96;
  const planetRadiusKm = BODY_VISUALS[bodyId]?.radiusKm ?? 0;
  let maxStepMs = 0;
  const points: Array<[number, number, number, number]> = [];

  for (let i = 0; i < frameCount - 1; i++) {
    const s0 = relativeStateFromSeries(probe, body, i);
    const s1 = relativeStateFromSeries(probe, body, i + 1);
    if (!s0 || !s1) return null;
    const dtFrame = times[i + 1] - times[i];
    const stepMs =
      adaptive && planetRadiusKm > 0 ? adaptiveStepMs(s0.r, s0.v, mu, dtFrame, planetRadiusKm) : baseStepMs;
    const substeps = Math.round(dtFrame / stepMs);
    if (substeps < 1 || Math.abs(substeps * stepMs - dtFrame) > 1) return null;
    maxStepMs = Math.max(maxStepMs, dtFrame / substeps);
    const subDt = dtFrame / substeps;
    // Blend the forward propagation from node i with the backward propagation
    // from node i+1 using a smoothstep weight. Both approximations share the
    // same true state in the middle, so the blend cancels their first-order
    // error and keeps the curve C1-continuous at every ephemeris node.
    for (let k = 0; k < substeps; k++) {
      const t = times[i] + k * subDt;
      const frac = k / substeps;
      const w = frac * frac * (3 - 2 * frac);
      const forward = k === 0 ? s0.r : propagateTwoBodyKm(s0.r, s0.v, mu, (t - times[i]) / 1000);
      const backward = propagateTwoBodyKm(s1.r, s1.v, mu, (t - times[i + 1]) / 1000);
      if (!forward || !backward) return null;
      points.push([
        t,
        round1(forward[0] * (1 - w) + backward[0] * w),
        round1(forward[1] * (1 - w) + backward[1] * w),
        round1(forward[2] * (1 - w) + backward[2] * w),
      ]);
    }
  }
  const last = relativeStateFromSeries(probe, body, frameCount - 1);
  if (!last) return null;
  points.push([times[frameCount - 1], round1(last.r[0]), round1(last.r[1]), round1(last.r[2])]);

  // stepMs is the largest gap; adaptive tracks also contain finer intervals near periapsis.
  const stepMs = maxStepMs || baseStepMs;
  const track: LocalTrack = {
    id: plan.mission.id,
    center: bodyId,
    source: `JPL Horizons 星历（6h 节点）· ${bodyId} 中心二体开普勒细分 · 黄道 J2000 · km`,
    start: times[0],
    end: times[frameCount - 1],
    stepMs,
    periodSec: Math.round(plan.periodSec),
    note: adaptive
      ? '由 6h 快照节点的位置/速度做双向二体传播细分（相邻节点平滑混合），长周期轨道按近拱点距离自适应加密；节点与 Horizons 星历一致；仅用于行星系视图中的局部轨道显示。'
      : '由 6h 快照节点的位置/速度做双向二体传播细分（相邻节点平滑混合），节点与 Horizons 星历一致；仅用于行星系视图中的局部轨道显示。',
    points,
  };
  localTrackSchema.parse(track);
  return {
    track,
    entry: {
      id: track.id,
      center: bodyId,
      points: points.length,
      start: times[0],
      end: times[frameCount - 1],
      stepMs,
      periodSec: Math.round(plan.periodSec),
    },
  };
}

async function main(): Promise<void> {
  const args = parseCli();
  const nowMs = resolveNow(args);
  const log = (line: string) => console.log(line);
  const snapPath = path.resolve(process.cwd(), 'public', 'data', 'snapshot.json');
  if (!fs.existsSync(snapPath)) {
    throw new Error('生成局部轨迹需要先运行 npm run data:snapshot（缺少 public/data/snapshot.json）');
  }
  const snapshot: Snapshot = snapshotSchema.parse(JSON.parse(fs.readFileSync(snapPath, 'utf8')));
  const catalog = loadMissionCatalog();

  const outDir = path.resolve(process.cwd(), 'public', 'data', 'tracks', 'local');
  fs.mkdirSync(outDir, { recursive: true });

  const entries: LocalTrackIndexEntry[] = [];
  let totalPoints = 0;
  const written = new Set<string>();

  for (const mission of catalog.missions) {
    const plan = planMission(snapshot, mission);
    if (!plan) continue;
    const built = plan.kind === 'approx' ? buildApproxTrack(snapshot, plan) : buildHorizonsTrack(snapshot, plan);
    if (!built) {
      log(`  ✗ ${mission.id.padEnd(18)} 无法生成局部轨迹`);
      continue;
    }
    fs.writeFileSync(path.join(outDir, `${mission.id}.json`), JSON.stringify(built.track));
    entries.push(built.entry);
    written.add(mission.id);
    totalPoints += built.entry.points;
    log(
      `  ✓ ${mission.id.padEnd(18)} ${plan.center.padEnd(8)} ${(plan.periodSec / 3600).toFixed(1).padStart(5)}h · ${String(built.entry.points).padStart(6)} 点 · 步长 ${Math.round(built.entry.stepMs / 60000)}m · ${built.track.approx ? '近似' : 'Horizons'}`,
    );
  }

  // Remove stale track files from earlier runs (only local/ files are touched).
  for (const file of fs.readdirSync(outDir)) {
    if (!file.endsWith('.json') || file === 'index.json') continue;
    if (!written.has(file.replace(/\.json$/, ''))) fs.unlinkSync(path.join(outDir, file));
  }

  const index: LocalTrackIndex = { updatedAt: new Date(nowMs).toISOString(), tracks: entries };
  localTrackIndexSchema.parse(index);
  fs.writeFileSync(path.join(outDir, 'index.json'), JSON.stringify(index, null, 2) + '\n');
  log(`\n已写入 ${entries.length} 条局部轨迹（共 ${totalPoints} 个点），索引已更新。`);
}

main().catch((e) => {
  console.error(`\n局部轨迹生成失败：${(e as Error).message}`);
  process.exitCode = 1;
});
