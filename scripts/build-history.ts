/**
 * Builds full-mission paths for every probe:
 *   - heliocentric (launch → reference time)  → public/data/tracks/<id>.json
 *   - geocentric (km, for lunar probes)        → public/data/tracks/geo/<id>.json
 * plus index.json files for both sets.
 *
 *   npm run data:history
 *   npm run data:history -- --use-cache --now=2026-12-24T20:00:00Z
 */
import fs from 'node:fs';
import path from 'node:path';
import { AU_KM } from '../src/lib/astro';
import {
  snapshotSchema,
  trackIndexSchema,
  trackSchema,
  type Snapshot,
  type Track,
  type TrackIndex,
  type TrackIndexEntry,
} from '../src/lib/schema';
import { buildApproxSeries } from './lib/approxOrbit';
import { loadMissionCatalog, type CatalogMission } from './lib/catalog';
import { flagBool, formatBytes, parseCli, resolveNow, useCacheFrom } from './lib/cli';
import {
  CacheMissError,
  HorizonsDataError,
  fetchHorizonsVectors,
  formatHorizonsTime,
  parseHorizonsCalendarMs,
  type HorizonFetchOptions,
  type VectorResult,
} from './lib/horizons';
import { buildHistoryPlans, type HistoryPlanEntry } from './lib/queries';

type Variant = 'helio' | 'geo';

interface MissingQuery {
  id: string;
  key: string;
  url: string;
  kind: Variant;
}

interface TrackBuildResult {
  entry?: TrackIndexEntry;
  missing?: MissingQuery;
  failure?: { id: string; message: string };
  log?: string;
  pointCount?: number;
  bytes?: number;
}

async function buildOne(
  plan: HistoryPlanEntry,
  variant: Variant,
  outDir: string,
  fetchOpts: HorizonFetchOptions,
  log: (line: string) => void,
): Promise<TrackBuildResult> {
  const mission: CatalogMission = plan.mission;
  const geo = variant === 'geo';
  let startMs = plan.requestedStartMs;
  let fellBack = false;
  let result: VectorResult | null = null;
  let failureMessage = '';
  let cacheMiss: MissingQuery | null = null;

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      result = await fetchHorizonsVectors(
        {
          command: mission.command!,
          startMs,
          endMs: plan.endMs,
          step: plan.step,
          ...(geo ? { center: '500@399', units: 'KM-S' as const } : {}),
        },
        fetchOpts,
      );
      break;
    } catch (e) {
      if (e instanceof CacheMissError) {
        cacheMiss = { id: mission.id, key: e.key, url: e.url, kind: variant };
        break;
      }
      if (e instanceof HorizonsDataError && attempt === 0 && /prior to/i.test(e.message)) {
        const fallback = parseHorizonsCalendarMs(e.message);
        const retryStart = fallback === null ? NaN : fallback + 60_000;
        if (Number.isFinite(retryStart) && retryStart > startMs && retryStart < plan.endMs) {
          log(`  … ${geo ? 'geo:' : ''}${mission.id}: 起点回退到 ${formatHorizonsTime(retryStart)}`);
          startMs = retryStart;
          fellBack = true;
          continue;
        }
      }
      failureMessage = (e as Error).message;
      break;
    }
  }

  if (cacheMiss) return { missing: cacheMiss };
  if (!result) return { failure: { id: `${geo ? 'geo:' : ''}${mission.id}`, message: failureMessage } };

  const rows = result.rows;
  if (rows.length < 2) return { failure: { id: mission.id, message: `仅返回 ${rows.length} 个轨迹点` } };
  for (let i = 1; i < rows.length; i++) {
    if (!(rows[i].ms > rows[i - 1].ms)) {
      return { failure: { id: mission.id, message: `轨迹时刻不是单调递增（第 ${i} 行）` } };
    }
  }

  const points = rows.map((r) => [r.ms, r.state[0], r.state[1], r.state[2]]);
  const firstMs = points[0][0];
  const lastMs = points[points.length - 1][0];
  const note = fellBack
    ? `JPL Horizons 的公开星历自 ${new Date(firstMs).toISOString().slice(0, 10)} 起可用，更早的阶段没有公开数据。`
    : undefined;
  const track: Track = {
    id: mission.id,
    source: geo
      ? 'NASA/JPL Horizons VECTORS · Earth-centered ecliptic J2000 · km'
      : 'NASA/JPL Horizons VECTORS · heliocentric ecliptic J2000 · AU',
    start: firstMs,
    end: lastMs,
    requestedStart: plan.requestedStartMs,
    ...(note ? { note } : {}),
    points: points as Array<[number, number, number, number]>,
  };
  trackSchema.parse(track);

  const dir = geo ? path.join(outDir, 'geo') : outDir;
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${mission.id}.json`);
  fs.writeFileSync(file, JSON.stringify(track));
  const bytes = fs.statSync(file).size;
  const entry: TrackIndexEntry = {
    id: mission.id,
    points: points.length,
    start: firstMs,
    end: lastMs,
    requestedStart: plan.requestedStartMs,
    startFellBack: fellBack,
    ...(note ? { note } : {}),
  };
  return {
    entry,
    pointCount: points.length,
    bytes,
    log: `  ✓ ${(geo ? 'geo:' : '') + mission.id.padEnd(18)} ${String(points.length).padStart(5)} 点 · ${mission.launchDate} → ${new Date(lastMs).toISOString().slice(0, 10)} · 步长 ${plan.step}${fellBack ? ' · 起点已回退' : ''} · ${formatBytes(bytes)}`,
  };
}


const APPROX_NOTE =
  '近似轨道仅覆盖当前显示窗口，不含发射以来的完整轨迹；由公开轨道根数/任务阶段近似外推，并非公开星历。';

function writeApproxTracks(
  catalogMissions: CatalogMission[],
  outDir: string,
  log: (line: string) => void,
): { helio: TrackIndexEntry[]; geo: TrackIndexEntry[] } {
  const approxMissions = catalogMissions.filter((m) => m.orbitMode === 'approx');
  const helio: TrackIndexEntry[] = [];
  const geo: TrackIndexEntry[] = [];
  if (approxMissions.length === 0) return { helio, geo };
  const snapPath = path.resolve(process.cwd(), 'public', 'data', 'snapshot.json');
  if (!fs.existsSync(snapPath)) {
    throw new Error('生成近似轨道轨迹需要先运行 npm run data:snapshot（缺少 public/data/snapshot.json）');
  }
  const snap: Snapshot = snapshotSchema.parse(JSON.parse(fs.readFileSync(snapPath, 'utf8')));
  const times = snap.times;
  const earth = snap.bodies.earth;
  if (!earth) throw new Error('快照缺少地球状态，无法生成近似轨道');

  for (const mission of approxMissions) {
    if (!mission.orbit) throw new Error(`近似轨道任务 ${mission.id} 缺少 orbit 配置`);
    const series = buildApproxSeries(mission.orbit, mission.id, times, snap.bodies);
    const posAt = (i: number): [number, number, number] => {
      const o = i * 6;
      return [series.states[o], series.states[o + 1], series.states[o + 2]];
    };

    const variants: Variant[] = mission.category === 'moon' ? ['helio', 'geo'] : ['helio'];
    for (const variant of variants) {
      const isGeo = variant === 'geo';
      const points = times.map((ms, i) => {
        const p = posAt(i);
        if (!isGeo) return [ms, p[0], p[1], p[2]] as [number, number, number, number];
        const eo = (earth.startIndex + i) * 6;
        return [
          ms,
          (p[0] - earth.states[eo]) * AU_KM,
          (p[1] - earth.states[eo + 1]) * AU_KM,
          (p[2] - earth.states[eo + 2]) * AU_KM,
        ] as [number, number, number, number];
      });
      const track: Track = {
        id: mission.id,
        source: isGeo
          ? '近似轨道 · 轨道根数外推（非 Horizons 星历）· 地心黄道 J2000 · km'
          : '近似轨道 · 轨道根数外推（非 Horizons 星历）· 日心黄道 J2000 · AU',
        start: times[0],
        end: times[times.length - 1],
        requestedStart: times[0],
        approx: true,
        note: APPROX_NOTE,
        points,
      };
      trackSchema.parse(track);
      const dir = isGeo ? path.join(outDir, 'geo') : outDir;
      fs.mkdirSync(dir, { recursive: true });
      const file = path.join(dir, `${mission.id}.json`);
      fs.writeFileSync(file, JSON.stringify(track));
      const entry: TrackIndexEntry = {
        id: mission.id,
        points: points.length,
        start: times[0],
        end: times[times.length - 1],
        requestedStart: times[0],
        startFellBack: false,
        approx: true,
        note: APPROX_NOTE,
      };
      (isGeo ? geo : helio).push(entry);
      log(`  ≈ ${(isGeo ? 'geo:' : '') + mission.id.padEnd(18)} ${String(points.length).padStart(5)} 点 · 近似轨道（窗口内）`);
    }
  }
  return { helio, geo };
}

async function main(): Promise<void> {
  const args = parseCli();
  const nowMs = resolveNow(args);
  const useCache = useCacheFrom(args);
  const allowMissing = flagBool(args, 'allow-missing');
  const log = (line: string) => console.log(line);
  const fetchOpts: HorizonFetchOptions = { useCache, log, paceMs: 300, timeoutMs: 120_000 };

  const catalog = loadMissionCatalog();
  const plans = buildHistoryPlans(catalog, nowMs);
  const geoPlans = plans.filter((p) => p.mission.category === 'moon');
  log(`历史轨迹：${plans.length} 条日心轨迹 + ${geoPlans.length} 条以地球为中心的月面任务轨迹，终点不晚于 ${new Date(plans[0]?.endMs ?? nowMs).toISOString()}`);
  log(`模式：${useCache ? '缓存（.cache/horizons-raw）' : '直接请求 JPL Horizons'}`);

  const outDir = path.resolve(process.cwd(), 'public', 'data', 'tracks');
  fs.mkdirSync(outDir, { recursive: true });

  const helioEntries: TrackIndexEntry[] = [];
  const geoEntries: TrackIndexEntry[] = [];
  const missing: MissingQuery[] = [];
  const failures: Array<{ id: string; message: string }> = [];

  const run = async (plan: HistoryPlanEntry, variant: Variant): Promise<void> => {
    const r = await buildOne(plan, variant, outDir, fetchOpts, log);
    if (r.missing) {
      missing.push(r.missing);
      log(`  ○ ${(variant === 'geo' ? 'geo:' : '') + plan.mission.id.padEnd(18)} 缓存缺失 ${r.missing.key}`);
    } else if (r.failure) {
      failures.push(r.failure);
      log(`  ✗ ${r.failure.id.padEnd(22)} ${r.failure.message.slice(0, 150)}`);
    } else if (r.entry) {
      if (variant === 'geo') geoEntries.push(r.entry);
      else helioEntries.push(r.entry);
      log(r.log ?? '');
    }
  };

  for (const plan of plans) await run(plan, 'helio');
  if (geoPlans.length) log('\n以地球为中心的月面任务轨迹（供“地月系”视图使用）：');
  for (const plan of geoPlans) await run(plan, 'geo');

  if (missing.length) {
    const file = path.resolve(process.cwd(), '.cache', 'missing-history.json');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(missing, null, 2));
    console.error(`\n缓存缺少 ${missing.length} 条历史轨迹响应，已写入 .cache/missing-history.json：`);
    for (const m of missing) console.error(`  ${m.kind}:${m.id}  ${m.key}  ${m.url}`);
    process.exitCode = 2;
    return;
  }

  // Approximate missions never call Horizons; their window-length tracks are computed locally.
  try {
    const approx = writeApproxTracks(catalog.missions, outDir, log);
    helioEntries.push(...approx.helio);
    geoEntries.push(...approx.geo);
  } catch (e) {
    failures.push({ id: 'approx', message: (e as Error).message });
  }

  if (failures.length) {
    console.error(`\n${failures.length} 条历史轨迹生成失败：`);
    for (const f of failures) console.error(`  - ${f.id}: ${f.message}`);
    if (!allowMissing) {
      console.error('未更新轨迹索引；修复后重跑，或临时加 --allow-missing 跳过失败项。');
      process.exitCode = 1;
      return;
    }
  }

  const updatedAt = new Date(nowMs).toISOString();
  const helioIndex: TrackIndex = { updatedAt, tracks: helioEntries };
  const geoIndex: TrackIndex = { updatedAt, tracks: geoEntries };
  trackIndexSchema.parse(helioIndex);
  trackIndexSchema.parse(geoIndex);
  fs.writeFileSync(path.join(outDir, 'index.json'), JSON.stringify(helioIndex, null, 2) + '\n');
  if (geoPlans.length) {
    fs.mkdirSync(path.join(outDir, 'geo'), { recursive: true });
    fs.writeFileSync(path.join(outDir, 'geo', 'index.json'), JSON.stringify(geoIndex, null, 2) + '\n');
  }
  const totalPoints = [...helioEntries, ...geoEntries].reduce((s, e) => s + e.points, 0);
  log(`\n已写入 ${helioEntries.length} 条日心轨迹 + ${geoEntries.length} 条地心轨迹，共 ${totalPoints} 个点，索引已更新。`);
}

main().catch((e) => {
  console.error(`\n历史轨迹生成失败：${(e as Error).message}`);
  process.exitCode = 1;
});
