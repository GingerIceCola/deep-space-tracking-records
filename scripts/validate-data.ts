/**
 * Validates public/data/manifest.json, snapshot.json and tracks/*.
 * Exits non-zero on any structural or semantic problem so CI never deploys
 * a broken map (e.g. a silently missing probe or implausible Earth–Moon distance).
 *
 *   npm run data:validate
 */
import fs from 'node:fs';
import path from 'node:path';
import { AU_KM, DAY_MS, distanceKmOfAU, sub } from '../src/lib/astro';
import { BODY_VISUALS } from '../src/lib/bodyVisuals';
import {
  localTrackIndexSchema,
  localTrackSchema,
  manifestSchema,
  snapshotSchema,
  trackIndexSchema,
  trackSchema,
  type StateSeries,
} from '../src/lib/schema';
import { formatBytes } from './lib/cli';

const dataDir = path.resolve(process.cwd(), 'public', 'data');
const issues: string[] = [];
const warnings: string[] = [];
const limitedCoverage: string[] = [];

function readJson<T>(file: string): T {
  if (!fs.existsSync(file)) throw new Error(`缺少数据文件：${path.relative(process.cwd(), file)}。请先运行 npm run data:snapshot 与 npm run data:history。`);
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
  } catch (e) {
    throw new Error(`无法解析 ${path.relative(process.cwd(), file)}：${(e as Error).message}`);
  }
}

function countOf(series: StateSeries): number {
  return series.states.length / 6;
}

function posAt(series: StateSeries, localIndex: number): [number, number, number] {
  const o = localIndex * 6;
  return [series.states[o], series.states[o + 1], series.states[o + 2]];
}

function main(): void {
  const manifest = manifestSchema.parse(readJson(path.join(dataDir, 'manifest.json')));
  const snapshot = snapshotSchema.parse(readJson(path.join(dataDir, 'snapshot.json')));
  const index = trackIndexSchema.parse(readJson(path.join(dataDir, 'tracks', 'index.json')));

  const { window, updatedAt } = manifest;
  const nowMs = Date.parse(updatedAt);
  if (!Number.isFinite(nowMs)) issues.push('manifest.updatedAt 不是有效时间');
  const { times } = snapshot;

  // ---- rolling grid ----
  const expectedFrames = Math.round((window.end - window.start) / window.stepMs) + 1;
  if (times.length !== expectedFrames) issues.push(`快照帧数 ${times.length} ≠ 预期 ${expectedFrames}`);
  if (times[0] !== window.start) issues.push('快照首帧与 window.start 不一致');
  if (times[times.length - 1] !== window.end) issues.push('快照末帧与 window.end 不一致');
  for (let i = 1; i < times.length; i++) {
    if (times[i] - times[i - 1] !== window.stepMs) {
      issues.push(`快照时间网格不均匀（第 ${i} 帧）`);
      break;
    }
  }
  if (window.pastDays !== 14 || window.futureDays !== 30) {
    warnings.push(`窗口为 -${window.pastDays} 天 / +${window.futureDays} 天（预期 -14 / +30）`);
  }
  if (nowMs < window.start || nowMs > window.end) issues.push('updatedAt 不在星历窗口内');

  // ---- missions & bodies ----
  const missionIds = new Set<string>();
  const missionById = new Map(manifest.missions.map((m) => [m.id, m]));
  for (const m of manifest.missions) {
    if (missionIds.has(m.id)) issues.push(`任务 id 重复：${m.id}`);
    missionIds.add(m.id);
  }
  if (manifest.missions.length < 1) issues.push('manifest 中没有任务');

  for (const body of manifest.bodies) {
    const series = snapshot.bodies[body.id];
    if (!series) {
      issues.push(`快照缺少天体 ${body.id}`);
      continue;
    }
    const count = countOf(series);
    if (series.states.length % 6 !== 0) issues.push(`天体 ${body.id} 状态长度不是 6 的倍数`);
    if (series.startIndex < 0 || series.startIndex + count > times.length) issues.push(`天体 ${body.id} 的 startIndex 越界`);
    if (series.states.some((v) => !Number.isFinite(v))) issues.push(`天体 ${body.id} 含非有限数值`);
    if (body.id !== 'sun' && count !== times.length) issues.push(`天体 ${body.id} 覆盖 ${count}/${times.length} 帧`);
  }

  // ---- Earth / Moon sanity ----
  const earth = snapshot.bodies.earth;
  const moon = snapshot.bodies.moon;
  let minEm = Infinity;
  let maxEm = 0;
  let minEs = Infinity;
  let maxEs = 0;
  if (!earth || !moon) {
    issues.push('缺少地球或月球星历，无法检查地月距离');
  } else if (countOf(earth) !== times.length || countOf(moon) !== times.length) {
    issues.push('地球/月球覆盖不完整');
  } else {
    for (let i = 0; i < times.length; i++) {
      const e = posAt(earth, i);
      const m = posAt(moon, i);
      const em = distanceKmOfAU(sub(m, e));
      const es = distanceKmOfAU(e);
      minEm = Math.min(minEm, em);
      maxEm = Math.max(maxEm, em);
      minEs = Math.min(minEs, es);
      maxEs = Math.max(maxEs, es);
    }
    if (minEm < 350_000 || maxEm > 410_000) issues.push(`地月距离超出合理范围：${Math.round(minEm)}–${Math.round(maxEm)} km`);
    if (minEs < 0.97 * AU_KM || maxEs > 1.03 * AU_KM) issues.push(`日地距离超出合理范围：${Math.round(minEs)}–${Math.round(maxEs)} km`);
  }

  // ---- probes ----
  for (const m of manifest.missions) {
    const series = snapshot.probes[m.id];
    if (!series) {
      issues.push(`快照缺少探测器 ${m.id}`);
      continue;
    }
    const count = countOf(series);
    if (series.states.length % 6 !== 0) issues.push(`探测器 ${m.id} 状态长度不是 6 的倍数`);
    const firstIdx = series.startIndex;
    const lastIdx = series.startIndex + count - 1;
    if (firstIdx < 0 || lastIdx >= times.length) {
      issues.push(`探测器 ${m.id} 的索引越界`);
      continue;
    }
    if (count < 2) issues.push(`探测器 ${m.id} 只有 ${count} 帧`);
    if (series.states.some((v) => !Number.isFinite(v))) issues.push(`探测器 ${m.id} 含非有限数值`);
    if (count === 0) continue;
    const covStart = times[firstIdx];
    const covEnd = times[lastIdx];
    if (m.orbitMode === 'approx') {
      // Approximate orbits are generated locally and must cover the whole display window.
      if (count !== times.length) issues.push(`近似探测器 ${m.id} 覆盖 ${count}/${times.length} 帧（应覆盖完整窗口）`);
    } else {
      if (covStart > nowMs - 13.5 * DAY_MS) issues.push(`探测器 ${m.id} 的过去覆盖不足（起点 ${new Date(covStart).toISOString()}）`);
      if (covEnd < nowMs) issues.push(`探测器 ${m.id} 的星历未覆盖当前时刻（终点 ${new Date(covEnd).toISOString()}）`);
      else if (covEnd < nowMs + 29.5 * DAY_MS) {
        // Known, honest limitation: e.g. Hera's published cruise ephemeris ends before now+30d.
        limitedCoverage.push(`${m.id} 仅覆盖到 ${new Date(covEnd).toISOString().slice(0, 10)}（其余任务覆盖 +30 天）`);
      }
    }
    for (let i = 0; i < count; i++) {
      const p = posAt(series, i);
      if (Math.hypot(p[0], p[1], p[2]) < 0.01) {
        issues.push(`探测器 ${m.id} 的位置异常（距太阳 < 0.01 AU）`);
        break;
      }
    }
  }
  for (const id of Object.keys(snapshot.probes)) {
    if (!missionIds.has(id)) issues.push(`快照中存在未登记任务的探测器：${id}`);
  }

  // ---- tracks ----
  const trackIds = new Set<string>();
  let totalPoints = 0;
  let totalTrackBytes = 0;
  for (const entry of index.tracks) {
    if (trackIds.has(entry.id)) issues.push(`轨迹索引重复：${entry.id}`);
    trackIds.add(entry.id);
    if (!missionIds.has(entry.id)) issues.push(`轨迹索引包含未知任务：${entry.id}`);
    const file = path.join(dataDir, 'tracks', `${entry.id}.json`);
    if (!fs.existsSync(file)) {
      issues.push(`缺少轨迹文件：tracks/${entry.id}.json`);
      continue;
    }
    try {
      const track = trackSchema.parse(JSON.parse(fs.readFileSync(file, 'utf8')));
      totalTrackBytes += fs.statSync(file).size;
      if (track.id !== entry.id) issues.push(`轨迹文件 id 不一致：${entry.id}`);
      if (track.points.length !== entry.points) issues.push(`轨迹点数与索引不一致：${entry.id}`);
      if (track.points[0]?.[0] !== entry.start || track.points[track.points.length - 1]?.[0] !== entry.end) {
        issues.push(`轨迹起止时间与索引不一致：${entry.id}`);
      }
      for (let i = 0; i < track.points.length; i++) {
        const p = track.points[i];
        if (!Number.isFinite(p[0]) || !Number.isFinite(p[1]) || !Number.isFinite(p[2]) || !Number.isFinite(p[3])) {
          issues.push(`轨迹含非有限数值：${entry.id} 第 ${i} 点`);
          break;
        }
        if (i > 0 && !(p[0] > track.points[i - 1][0])) {
          issues.push(`轨迹时间不是单调递增：${entry.id} 第 ${i} 点`);
          break;
        }
      }
      if (track.start < track.requestedStart - 2 * DAY_MS) issues.push(`轨迹起点早于请求起点：${entry.id}`);
      // History uses coarse steps (up to 7d for interplanetary missions); the snapshot's
      // recent window is what guarantees continuity up to "now".
      if (track.end < nowMs - 10 * DAY_MS) issues.push(`轨迹终点早于当前时间 10 天以上：${entry.id}（${new Date(track.end).toISOString()}）`);
      const mission = missionById.get(entry.id);
      if (mission?.orbitMode === 'approx') {
        if (entry.approx !== true || track.approx !== true) issues.push(`近似轨道任务的轨迹未标记 approx：${entry.id}`);
        if (track.start > window.start + 1) issues.push(`近似轨道轨迹应覆盖当前窗口起点：${entry.id}`);
        if (track.end < window.end - 1) issues.push(`近似轨道轨迹应覆盖当前窗口终点：${entry.id}`);
      }
      totalPoints += track.points.length;
    } catch (e) {
      issues.push(`轨迹 ${entry.id} 解析失败：${(e as Error).message.slice(0, 160)}`);
    }
  }
  for (const id of missionIds) {
    if (!trackIds.has(id)) issues.push(`任务缺少历史轨迹：${id}`);
  }

  // ---- geocentric tracks for lunar missions (used by the Earth–Moon view) ----
  const geoIndex = trackIndexSchema.parse(readJson(path.join(dataDir, 'tracks', 'geo', 'index.json')));
  const moonIds = manifest.missions.filter((m) => m.category === 'moon').map((m) => m.id).sort();
  const geoIds = geoIndex.tracks.map((e) => e.id).sort();
  if (JSON.stringify(moonIds) !== JSON.stringify(geoIds)) {
    issues.push(`地心轨迹索引应恰好覆盖月球任务（${moonIds.join(', ')}），实际为 ${geoIds.join(', ') || '空'}`);
  }
  let geoPoints = 0;
  for (const entry of geoIndex.tracks) {
    const file = path.join(dataDir, 'tracks', 'geo', `${entry.id}.json`);
    if (!fs.existsSync(file)) {
      issues.push(`缺少地心轨迹文件：tracks/geo/${entry.id}.json`);
      continue;
    }
    try {
      const track = trackSchema.parse(JSON.parse(fs.readFileSync(file, 'utf8')));
      geoPoints += track.points.length;
      if (track.points.length !== entry.points) issues.push(`地心轨迹点数与索引不一致：${entry.id}`);
      for (let i = 0; i < track.points.length; i++) {
        const p = track.points[i];
        const dKm = Math.hypot(p[1], p[2], p[3]);
        if (!Number.isFinite(dKm) || dKm > 6_000_000) {
          issues.push(`地心轨迹位置不合理：${entry.id} 第 ${i} 点距地 ${Math.round(dKm)} km`);
          break;
        }
        if (i > 0 && !(p[0] > track.points[i - 1][0])) {
          issues.push(`地心轨迹时间不是单调递增：${entry.id}`);
          break;
        }
      }
      if (track.end < nowMs - 10 * DAY_MS) issues.push(`地心轨迹终点过早：${entry.id}（${new Date(track.end).toISOString()}）`);
    } catch (e) {
      issues.push(`地心轨迹 ${entry.id} 解析失败：${(e as Error).message.slice(0, 160)}`);
    }
  }

  // ---- planet-centred local tracks (fine cadence, used by the system views) ----
  let localTrackCount = 0;
  let localTrackPoints = 0;
  let localTrackBytes = 0;
  const localDir = path.join(dataDir, 'tracks', 'local');
  const localIndexFile = path.join(localDir, 'index.json');
  if (!fs.existsSync(localIndexFile)) {
    issues.push('缺少局部轨迹索引：tracks/local/index.json（请运行 npm run data:local）');
  } else {
    const localIndex = localTrackIndexSchema.parse(JSON.parse(fs.readFileSync(localIndexFile, 'utf8')));
    const localIds = new Set<string>();
    const frameIndex = new Map(times.map((t, i) => [t, i] as const));
    for (const entry of localIndex.tracks) {
      if (localIds.has(entry.id)) issues.push(`局部轨迹索引重复：${entry.id}`);
      localIds.add(entry.id);
      if (!missionIds.has(entry.id)) issues.push(`局部轨迹索引包含未知任务：${entry.id}`);
      if (entry.center === 'earth' || entry.center === 'sun' || !BODY_VISUALS[entry.center]) {
        issues.push(`局部轨迹中心天体无效：${entry.id} → ${entry.center}`);
      }
      const file = path.join(localDir, `${entry.id}.json`);
      if (!fs.existsSync(file)) {
        issues.push(`缺少局部轨迹文件：tracks/local/${entry.id}.json`);
        continue;
      }
      try {
        const track = localTrackSchema.parse(JSON.parse(fs.readFileSync(file, 'utf8')));
        localTrackBytes += fs.statSync(file).size;
        if (track.id !== entry.id || track.center !== entry.center) issues.push(`局部轨迹 id/中心与索引不一致：${entry.id}`);
        if (track.points.length !== entry.points) issues.push(`局部轨迹点数与索引不一致：${entry.id}`);
        if (track.points[0]?.[0] !== entry.start || track.points[track.points.length - 1]?.[0] !== entry.end) {
          issues.push(`局部轨迹起止时间与索引不一致：${entry.id}`);
        }
        if (track.points[0]?.[0] !== window.start || track.points[track.points.length - 1]?.[0] !== window.end) {
          issues.push(`局部轨迹应覆盖整个快照窗口：${entry.id}`);
        }
        const mission = missionById.get(entry.id);
        if (mission?.orbitMode === 'approx' && track.approx !== true) {
          issues.push(`近似轨道任务的局部轨迹未标记 approx：${entry.id}`);
        }
        if (mission?.orbitMode !== 'approx' && track.approx === true) {
          issues.push(`非近似任务的局部轨迹不应标记 approx：${entry.id}`);
        }
        const body = BODY_VISUALS[track.center];
        const bodyRadiusKm = body?.radiusKm ?? 0;
        const bodySeries = snapshot.bodies[track.center];
        let minChordKm = Infinity;
        let monotonic = true;
        for (let i = 0; i < track.points.length; i++) {
          const p = track.points[i];
          if (![p[0], p[1], p[2], p[3]].every(Number.isFinite)) {
            issues.push(`局部轨迹含非有限数值：${entry.id} 第 ${i} 点`);
            break;
          }
          if (i > 0) {
            if (!(p[0] > track.points[i - 1][0])) {
              issues.push(`局部轨迹时间不是单调递增：${entry.id} 第 ${i} 点`);
              monotonic = false;
              break;
            }
            if (p[0] - track.points[i - 1][0] > entry.stepMs + 1) {
              issues.push(`局部轨迹采样间隔超过索引 stepMs：${entry.id} 第 ${i} 点`);
              monotonic = false;
              break;
            }
            // The polyline chord must stay outside the body sphere (no surface cuts).
            const a = track.points[i - 1];
            const ab = [p[1] - a[1], p[2] - a[2], p[3] - a[3]];
            const denom = ab[0] * ab[0] + ab[1] * ab[1] + ab[2] * ab[2];
            const u = denom > 0 ? Math.max(0, Math.min(1, -(a[1] * ab[0] + a[2] * ab[1] + a[3] * ab[2]) / denom)) : 0;
            const chordKm = Math.hypot(a[1] + u * ab[0], a[2] + u * ab[1], a[3] + u * ab[2]);
            if (chordKm < minChordKm) minChordKm = chordKm;
          }
        }
        if (monotonic && bodyRadiusKm > 0 && minChordKm < bodyRadiusKm) {
          issues.push(
            `局部轨迹折线切入天体表面：${entry.id}（最小 ${Math.round(minChordKm)} km < ${Math.round(bodyRadiusKm)} km）`,
          );
        }
        // Spot-check that 6h sample points land on the snapshot's body-relative state.
        const probeSeries = snapshot.probes[entry.id];
        if (bodySeries && probeSeries) {
          let maxNodeErr = 0;
          let nodeCount = 0;
          for (const p of track.points) {
            const gi = frameIndex.get(p[0]);
            if (gi === undefined) continue;
            const pi = gi - probeSeries.startIndex;
            const bi = gi - bodySeries.startIndex;
            if (pi < 0 || bi < 0) continue;
            const po = pi * 6;
            const bo = bi * 6;
            const dx = (probeSeries.states[po] - bodySeries.states[bo]) * AU_KM;
            const dy = (probeSeries.states[po + 1] - bodySeries.states[bo + 1]) * AU_KM;
            const dz = (probeSeries.states[po + 2] - bodySeries.states[bo + 2]) * AU_KM;
            const err = Math.hypot(p[1] - dx, p[2] - dy, p[3] - dz);
            if (err > maxNodeErr) maxNodeErr = err;
            nodeCount++;
          }
          if (nodeCount > 0 && maxNodeErr > 5) {
            issues.push(`局部轨迹与快照节点偏差过大：${entry.id}（最大 ${maxNodeErr.toFixed(1)} km）`);
          }
        }
        localTrackCount++;
        localTrackPoints += track.points.length;
      } catch (e) {
        issues.push(`局部轨迹 ${entry.id} 解析失败：${(e as Error).message.slice(0, 160)}`);
      }
    }
    for (const file of fs.readdirSync(localDir)) {
      if (!file.endsWith('.json') || file === 'index.json') continue;
      if (!localIds.has(file.replace(/\.json$/, ''))) {
        warnings.push(`未计入索引的局部轨迹文件：tracks/local/${file}`);
      }
    }
  }

  const snapshotFile = path.join(dataDir, 'snapshot.json');
  console.log('Deep Space Tracking & Records · 数据校验');
  console.log(`  生成时间      ${new Date(nowMs).toISOString()}`);
  console.log(`  窗口          ${new Date(window.start).toISOString()} → ${new Date(window.end).toISOString()}（${times.length} 帧 @ ${window.stepMs / 3_600_000}h）`);
  console.log(`  任务 / 天体   ${manifest.missions.length} 个探测器，${manifest.bodies.length} 个天体`);
  if (Number.isFinite(minEm)) {
    console.log(`  地月距离      ${Math.round(minEm).toLocaleString('en-US')} – ${Math.round(maxEm).toLocaleString('en-US')} km`);
    console.log(`  日地距离      ${(minEs / AU_KM).toFixed(4)} – ${(maxEs / AU_KM).toFixed(4)} AU`);
  }
  console.log(`  快照 / 轨迹   snapshot ${formatBytes(fs.statSync(snapshotFile).size)}；${index.tracks.length} 条日心轨迹，${totalPoints} 点，${formatBytes(totalTrackBytes)}；${geoIndex.tracks.length} 条地心轨迹，${geoPoints} 点`);
  console.log(`  局部轨迹      ${localTrackCount} 条环行星精细轨迹，${localTrackPoints} 点，${formatBytes(localTrackBytes)}`);
  for (const w of warnings) console.log(`  ! ${w}`);
  for (const l of limitedCoverage) console.log(`  i 覆盖有限：${l}`);
  if (issues.length) {
    console.error(`\n发现 ${issues.length} 个问题：`);
    for (const i of issues) console.error(`  ✗ ${i}`);
    process.exitCode = 1;
  } else {
    console.log('  ✓ 全部检查通过');
  }
}

try {
  main();
} catch (e) {
  console.error(`数据校验失败：${(e as Error).message}`);
  process.exitCode = 1;
}
