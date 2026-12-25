/**
 * Writes .cache/queries.json: every JPL Horizons URL needed for the current
 * snapshot and history build. Useful for inspecting/scheduling data fetches;
 * data:snapshot and data:history normally fetch Horizons directly.
 *
 *   npm run data:plan [-- --now=2026-12-24T20:00:00Z]
 */
import fs from 'node:fs';
import path from 'node:path';
import { loadMissionCatalog } from './lib/catalog';
import { parseCli, resolveNow } from './lib/cli';
import { planAllQueries } from './lib/queries';

const args = parseCli();
const nowMs = resolveNow(args);
const catalog = loadMissionCatalog();
const plan = planAllQueries(catalog, nowMs);
const outDir = path.resolve(process.cwd(), '.cache');
fs.mkdirSync(outDir, { recursive: true });
const outFile = path.join(outDir, 'queries.json');
fs.writeFileSync(outFile, JSON.stringify(plan, null, 2));

const counts = plan.entries.reduce<Record<string, number>>((acc, e) => {
  acc[e.kind] = (acc[e.kind] ?? 0) + 1;
  return acc;
}, {});
console.log(`参考时刻：${new Date(nowMs).toISOString()}`);
console.log(`已写入 ${path.relative(process.cwd(), outFile)}：${plan.entries.length} 条查询（${JSON.stringify(counts)}）`);
console.log('使用方式：npm run data:snapshot -- --use-cache --now=' + new Date(nowMs).toISOString());
console.log('          npm run data:history  -- --use-cache --now=' + new Date(nowMs).toISOString());
