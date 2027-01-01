import { BODY_COMMANDS } from '../../src/lib/bodies';
import type { CatalogWindow } from '../../src/lib/schema';
import { launchMsOf, type CatalogMission, type MissionCatalog } from './catalog';
import {
  buildHorizonsUrl,
  ceilToStep,
  floorToStep,
  queryKey,
  type HorizonsQuery,
} from './horizons';

export const DAY_MS = 86_400_000;
export const HOUR_MS = 3_600_000;
export const SNAPSHOT_STEP_MS = 6 * HOUR_MS;
export const PAST_DAYS = 14;
export const FUTURE_DAYS = 30;
export const SNAPSHOT_STEP = '6h';

export interface QueryPlanEntry {
  key: string;
  url: string;
  command: string;
  startMs: number;
  endMs: number;
  step: string;
}

export interface SnapshotPlan {
  nowMs: number;
  window: CatalogWindow;
  times: number[];
  bodyQueries: Array<QueryPlanEntry & { id: string }>;
  probeQueries: Array<QueryPlanEntry & { id: string; mission: CatalogMission }>;
}

export interface HistoryPlanEntry extends QueryPlanEntry {
  id: string;
  mission: CatalogMission;
  requestedStartMs: number;
}

function entry(q: HorizonsQuery): QueryPlanEntry {
  const url = buildHorizonsUrl(q);
  return { key: queryKey(url), url, command: q.command, startMs: q.startMs, endMs: q.endMs, step: q.step };
}

export function buildSnapshotPlan(catalog: MissionCatalog, nowMs: number): SnapshotPlan {
  const start = floorToStep(nowMs, SNAPSHOT_STEP_MS) - PAST_DAYS * DAY_MS;
  const end = ceilToStep(nowMs, SNAPSHOT_STEP_MS) + FUTURE_DAYS * DAY_MS;
  const times: number[] = [];
  for (let t = start; t <= end; t += SNAPSHOT_STEP_MS) times.push(t);
  const window: CatalogWindow = {
    start,
    end,
    stepMs: SNAPSHOT_STEP_MS,
    pastDays: PAST_DAYS,
    futureDays: FUTURE_DAYS,
  };
  const bodyQueries = Object.entries(BODY_COMMANDS).map(([id, command]) => ({
    ...entry({ command, startMs: start, endMs: end, step: SNAPSHOT_STEP }),
    id,
  }));
  const probeQueries = catalog.missions
    .filter((mission) => mission.orbitMode !== 'approx')
    .map((mission) => ({
      ...entry({ command: mission.command!, startMs: start, endMs: end, step: SNAPSHOT_STEP }),
    id: mission.id,
    mission,
  }));
  return { nowMs, window, times, bodyQueries, probeQueries };
}

/**
 * Picks a readable Horizons step so a mission's full path stays around 1.5k points.
 * Capped at 7 days: Horizons only emits points on the START_TIME + k*STEP grid, so
 * the last history point can sit up to one step before "now". validate-data rejects
 * tracks ending more than 10 days before now, which a 14d step violated for Voyager 1/2.
 */
export function autoHistoryStep(days: number): string {
  const raw = Math.max(0.25, days / 1600);
  if (raw <= 0.25) return '6h';
  if (raw <= 1) return '12h';
  const nice = [1, 2, 3, 5, 7];
  for (const n of nice) if (n >= raw) return `${n}d`;
  return '7d';
}

export function historyStepFor(mission: CatalogMission, startMs: number, endMs: number): string {
  if (mission.historyStep) return mission.historyStep;
  return autoHistoryStep((endMs - startMs) / DAY_MS);
}

export function buildHistoryPlans(catalog: MissionCatalog, nowMs: number): HistoryPlanEntry[] {
  const endMs = ceilToStep(nowMs, SNAPSHOT_STEP_MS);
  return catalog.missions
    .filter((mission) => mission.orbitMode !== 'approx')
    .map((mission) => {
      const requestedStartMs = launchMsOf(mission);
      const step = historyStepFor(mission, requestedStartMs, endMs);
      const q: HorizonsQuery = { command: mission.command!, startMs: requestedStartMs, endMs, step };
    return { ...entry(q), id: mission.id, mission, requestedStartMs };
  });
}

export function planAllQueries(catalog: MissionCatalog, nowMs: number): {
  generatedAt: string;
  nowMs: number;
  entries: Array<QueryPlanEntry & { kind: 'body' | 'probe' | 'history'; id: string }>;
} {
  const snapshot = buildSnapshotPlan(catalog, nowMs);
  const history = buildHistoryPlans(catalog, nowMs);
  const entries: Array<QueryPlanEntry & { kind: 'body' | 'probe' | 'history'; id: string }> = [
    ...snapshot.bodyQueries.map((q) => ({ ...q, kind: 'body' as const, id: `body:${q.id}` })),
    ...snapshot.probeQueries.map((q) => ({ ...q, kind: 'probe' as const, id: q.id })),
    ...history.map((q) => ({ ...q, kind: 'history' as const, id: `history:${q.id}` })),
  ];
  return { generatedAt: new Date(nowMs).toISOString(), nowMs, entries };
}
