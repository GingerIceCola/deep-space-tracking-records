/**
 * Fetches the rolling snapshot (now-14d → now+30d, 6h steps) from JPL Horizons
 * and writes public/data/manifest.json + public/data/snapshot.json.
 *
 *   npm run data:snapshot
 *   npm run data:snapshot -- --use-cache --now=2026-12-24T20:00:00Z
 */
import fs from 'node:fs';
import path from 'node:path';
import { ATTRIBUTION, BODIES, BODY_COMMANDS } from '../src/lib/bodies';
import { manifestSchema, snapshotSchema, type Manifest, type Snapshot, type StateSeries } from '../src/lib/schema';
import { buildApproxSeries } from './lib/approxOrbit';
import { loadMissionCatalog, publicMission } from './lib/catalog';
import { flagBool, formatBytes, parseCli, resolveNow, useCacheFrom } from './lib/cli';
import {
  CacheMissError,
  HorizonsDataError,
  fetchHorizonsVectors,
  flattenGrid,
  parseHorizonsCalendarMs,
  type HorizonFetchOptions,
  type VectorResult,
} from './lib/horizons';
import { SNAPSHOT_STEP, buildSnapshotPlan } from './lib/queries';

async function main(): Promise<void> {
  const args = parseCli();
  const nowMs = resolveNow(args);
  const useCache = useCacheFrom(args);
  const log = (line: string) => console.log(line);
  const fetchOpts: HorizonFetchOptions = { useCache, log };

  const catalog = loadMissionCatalog();
  const plan = buildSnapshotPlan(catalog, nowMs);
  const { window, times } = plan;
  log(`滚动快照：${new Date(window.start).toISOString()} → ${new Date(window.end).toISOString()}（${times.length} 帧，步长 6h）`);
  log(`模式：${useCache ? '缓存（.cache/horizons-raw）' : '直接请求 JPL Horizons'}`);

  const snapshot: Snapshot = {
    version: catalog.version,
    times,
    bodies: {},
    probes: {},
  };
  const missing: Array<{ key: string; url: string; id: string }> = [];

  // Sun is the origin of the heliocentric frame.
  snapshot.bodies.sun = { startIndex: 0, states: new Array(times.length * 6).fill(0) };

  for (const q of plan.bodyQueries) {
    try {
      const res = await fetchHorizonsVectors(
        { command: q.command, startMs: q.startMs, endMs: q.endMs, step: SNAPSHOT_STEP },
        fetchOpts,
      );
      const states = flattenGrid(res.rows, times, window.stepMs, `天体 ${q.id}`);
      const series: StateSeries = { startIndex: 0, states };
      snapshot.bodies[q.id] = series;
      log(`  ✓ ${q.id.padEnd(10)} ${res.targetName.slice(0, 46)}  (${res.rows.length} 帧)`);
    } catch (e) {
      if (e instanceof CacheMissError) {
        missing.push({ key: e.key, url: e.url, id: `body:${q.id}` });
        continue;
      }
      throw new Error(`抓取天体 ${q.id} 失败：${(e as Error).message}`);
    }
  }

  for (const q of plan.probeQueries) {
    let endMs = q.endMs;
    let limitedNote = '';
    try {
      let res: VectorResult | null = null;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          res = await fetchHorizonsVectors(
            { command: q.command, startMs: q.startMs, endMs, step: SNAPSHOT_STEP },
            fetchOpts,
          );
          break;
        } catch (e) {
          // A few missions (e.g. Hera during arrival) have published ephemerides that end
          // before now+30d. Keep the real coverage we do have instead of extrapolating.
          if (e instanceof HorizonsDataError && attempt === 0 && /after/i.test(e.message)) {
            const limit = parseHorizonsCalendarMs(e.message);
            if (limit !== null && limit > nowMs && limit < endMs) {
              log(`  … ${q.id}: 公开星历只到 ${new Date(limit).toISOString()}，将截断到可用范围`);
              endMs = limit;
              limitedNote = `公开星历仅覆盖到 ${new Date(limit).toISOString().slice(0, 10)}`;
              continue;
            }
          }
          throw e;
        }
      }
      if (!res) throw new Error('未取得星历响应');
      if (!res.targetName) log(`  ! ${q.id}: 响应中没有目标名称，但已解析 ${res.rows.length} 帧`);
      // Rows always start at plan.window.start, so a shorter response is a prefix of the grid.
      const coveredTimes = times.slice(0, res.rows.length);
      if (res.rows.length < 2) throw new Error(`覆盖帧数不足（${res.rows.length}）`);
      const states = flattenGrid(res.rows, coveredTimes, window.stepMs, `探测器 ${q.id}`);
      snapshot.probes[q.id] = { startIndex: 0, states };
      const covEnd = coveredTimes[coveredTimes.length - 1];
      log(
        `  ✓ ${q.id.padEnd(18)} ${res.targetName.slice(0, 42)}  (${res.rows.length}/${times.length} 帧${limitedNote ? '，' + limitedNote : ''})`,
      );
      if (covEnd < q.endMs) {
        log(`    ↳ ${q.id} 在 ${new Date(covEnd).toISOString().slice(0, 10)} 之后没有公开星历，届时界面会显示“无该时段星历”。`);
      }
    } catch (e) {
      if (e instanceof CacheMissError) {
        missing.push({ key: e.key, url: e.url, id: q.id });
        continue;
      }
      throw new Error(`抓取探测器 ${q.id}（Horizons ${q.command}）失败：${(e as Error).message}`);
    }
  }

  if (missing.length) {
    const file = path.resolve(process.cwd(), '.cache', 'missing.json');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(missing, null, 2));
    console.error(`缓存缺少 ${missing.length} 条响应，已写入 .cache/missing.json：`);
    for (const m of missing) console.error(`  ${m.id}  ${m.key}  ${m.url}`);
    process.exitCode = 2;
    return;
  }

  // Approximate orbits are computed locally from the freshly loaded body states;
  // they never call Horizons and are clearly marked in the manifest.
  for (const mission of catalog.missions) {
    if (mission.orbitMode !== 'approx') continue;
    if (!mission.orbit) throw new Error(`近似轨道任务 ${mission.id} 缺少 orbit 配置`);
    snapshot.probes[mission.id] = buildApproxSeries(mission.orbit, mission.id, times, snapshot.bodies);
    log(`  ≈ ${mission.id.padEnd(18)} 近似轨道（非星历，${times.length} 帧）`);
  }

  const manifest: Manifest = {
    version: catalog.version,
    updatedAt: new Date(nowMs).toISOString(),
    statusChecked: catalog.statusChecked,
    window,
    frame: {
      name: '日心黄道坐标系 J2000（Heliocentric Ecliptic J2000）',
      distanceUnit: 'AU',
      timeScaleNote: '时刻按 UTC 标注；Horizons 原始时标为 TDB，分钟级差异不影响展示。',
    },
    attribution: { ...ATTRIBUTION },
    bodies: BODIES,
    missions: catalog.missions.map(publicMission),
  };

  manifestSchema.parse(manifest);
  snapshotSchema.parse(snapshot);

  const outDir = path.resolve(process.cwd(), 'public', 'data');
  fs.mkdirSync(outDir, { recursive: true });
  const manifestFile = path.join(outDir, 'manifest.json');
  const snapshotFile = path.join(outDir, 'snapshot.json');
  fs.writeFileSync(manifestFile, JSON.stringify(manifest, null, 2) + '\n');
  fs.writeFileSync(snapshotFile, JSON.stringify(snapshot));
  if (flagBool(args, 'verbose')) {
    log(`天体编号：${Object.keys(BODY_COMMANDS).join(', ')}`);
  }
  log(`已写入 manifest.json（${formatBytes(fs.statSync(manifestFile).size)}）与 snapshot.json（${formatBytes(fs.statSync(snapshotFile).size)}）`);
  log(`共 ${manifest.missions.length} 个探测器、${times.length} 个时刻。`);
}

main().catch((e) => {
  console.error(`\n快照生成失败：${(e as Error).message}`);
  process.exitCode = 1;
});
