import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const HORIZONS_API = 'https://ssd.jpl.nasa.gov/api/horizons.api';
export const DEFAULT_CACHE_DIR = path.resolve(process.cwd(), '.cache/horizons-raw');
export const DAY_MS = 86_400_000;

export interface HorizonsQuery {
  command: string;
  startMs: number;
  endMs: number;
  step: string;
  center?: string;
  /** Horizons OUT_UNITS; defaults to AU-D */
  units?: 'AU-D' | 'KM-S';
}

export interface VectorRow {
  ms: number;
  jd: number;
  /** x, y, z, vx, vy, vz — AU and AU/day, heliocentric ecliptic J2000 */
  state: number[];
}

export interface VectorResult {
  url: string;
  targetName: string;
  rows: VectorRow[];
  rawText: string;
}

export class HorizonsDataError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'HorizonsDataError';
  }
}

export class CacheMissError extends Error {
  key: string;
  url: string;
  constructor(key: string, url: string) {
    super(`Horizons cache miss for key ${key}. URL: ${url}`);
    this.name = 'CacheMissError';
    this.key = key;
    this.url = url;
  }
}

export function formatHorizonsTime(ms: number): string {
  return new Date(ms).toISOString().slice(0, 16).replace('T', ' ');
}

/**
 * The query string is built by hand so spaces use %20 and quotes stay readable;
 * the exact same URL is used by the plan file, cache keys, and live requests.
 */
export function buildHorizonsUrl(q: HorizonsQuery): string {
  const params: Array<[string, string]> = [
    ['format', 'text'],
    ['COMMAND', `'${q.command}'`],
    ['OBJ_DATA', "'NO'"],
    ['MAKE_EPHEM', "'YES'"],
    ['EPHEM_TYPE', "'VECTORS'"],
    ['CENTER', `'${q.center ?? '500@10'}'`],
    ['START_TIME', `'${formatHorizonsTime(q.startMs)}'`],
    ['STOP_TIME', `'${formatHorizonsTime(q.endMs)}'`],
    ['STEP_SIZE', `'${q.step}'`],
    ['REF_PLANE', "'ECLIPTIC'"],
    ['REF_SYSTEM', "'ICRF'"],
    ['OUT_UNITS', `'${q.units ?? 'AU-D'}'`],
    ['VEC_TABLE', "'2'"],
    ['CSV_FORMAT', "'YES'"],
  ];
  return `${HORIZONS_API}?${params.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&')}`;
}

export function queryKey(url: string): string {
  return crypto.createHash('sha1').update(url).digest('hex').slice(0, 20);
}

export function cachePathFor(url: string, cacheDir = DEFAULT_CACHE_DIR): string {
  return path.join(cacheDir, `${queryKey(url)}.txt`);
}

const MONTHS: Record<string, number> = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
  jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
};

/** Parses "2026-Dec-24 00:00:00.0000" (TDB label) as a UTC millisecond value. */
export function parseHorizonsCalendarMs(text: string): number | null {
  const m = text.match(/(\d{4})-([A-Za-z]{3})-(\d{2})(?:\s+(\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?)?/);
  if (!m) return null;
  const mon = MONTHS[m[2].toLowerCase()];
  if (mon === undefined) return null;
  const frac = m[7] ? Number(`0.${m[7]}`) * 1000 : 0;
  return Date.UTC(Number(m[1]), mon, Number(m[3]), Number(m[4] ?? 0), Number(m[5] ?? 0), Number(m[6] ?? 0)) + frac;
}

function cleanErrorSnippet(text: string): string {
  // Keep continuation lines (Horizons wraps dates/times across lines, e.g. "prior to A.D.
  // 1977-SEP-05\n 13:59:24"); joining every non-empty line preserves them.
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.replace(/^[\s*]+/, '').trim())
    .filter(Boolean)
    .filter((l) => !/^API VERSION:|^API SOURCE:/i.test(l));
  return lines.join(' ').replace(/\s+/g, ' ').slice(0, 500);
}

const NUM = '([-+]?\\d+(?:\\.\\d+)?(?:[Ee][-+]?\\d+)?)';
const ROW_RE = new RegExp(
  `(\\d{7}\\.\\d+),\\s*A\\.D\\.\\s*(\\d{4})-([A-Za-z]{3})-(\\d{2})\\s+(\\d{2}):(\\d{2}):(\\d{2}(?:\\.\\d+)?),\\s*${NUM},\\s*${NUM},\\s*${NUM},\\s*${NUM},\\s*${NUM},\\s*${NUM}`,
  'g',
);

export function parseHorizonsVectors(text: string): { targetName: string; rows: VectorRow[] } {
  if (!text || !text.includes('API VERSION')) {
    throw new HorizonsDataError(`Horizons 返回了非预期内容：${cleanErrorSnippet(text || '<empty>')}`);
  }
  const headerEnd = text.indexOf('$$SOE');
  if (headerEnd < 0) {
    const msg = cleanErrorSnippet(text);
    throw new HorizonsDataError(`Horizons 未返回星历：${msg}`);
  }
  const eoe = text.indexOf('$$EOE', headerEnd);
  if (eoe < 0) throw new HorizonsDataError('Horizons 响应被截断：缺少 $$EOE 结束标记');

  const header = text.slice(0, headerEnd).replace(/\s+/g, ' ');
  const nameMatch = header.match(/Target body name:\s*(.*?)(?:\s*\{source|Center body name|$)/i);
  const targetName = (nameMatch?.[1] ?? '').replace(/\s+/g, ' ').trim();

  const chunk = text.slice(headerEnd + 5, eoe).replace(/\s+/g, ' ');
  const rows: VectorRow[] = [];
  ROW_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = ROW_RE.exec(chunk)) !== null) {
    const mon = MONTHS[m[3].toLowerCase()];
    if (mon === undefined) throw new HorizonsDataError(`无法解析 Horizons 日期：${m[0].slice(0, 80)}`);
    const [secStr, fracStr = ''] = m[7].split('.');
    const frac = fracStr ? Number(`0.${fracStr}`) * 1000 : 0;
    const ms = Date.UTC(Number(m[2]), mon, Number(m[4]), Number(m[5]), Number(m[6]), Number(secStr)) + frac;
    const state = [m[8], m[9], m[10], m[11], m[12], m[13]].map(Number);
    if (state.some((v) => !Number.isFinite(v))) {
      throw new HorizonsDataError(`Horizons 行包含非有限数值：${m[0].slice(0, 100)}`);
    }
    rows.push({ ms, jd: Number(m[1]), state });
  }
  if (rows.length === 0) {
    throw new HorizonsDataError(`Horizons 星历段为空：${cleanErrorSnippet(text.slice(0, 1600))}`);
  }
  return { targetName, rows };
}

export interface HorizonFetchOptions {
  useCache?: boolean;
  cacheDir?: string;
  paceMs?: number;
  retries?: number;
  timeoutMs?: number;
  log?: (line: string) => void;
  /** If true, return cached response even if missing without error when the caller only checks. */
  optionalCache?: boolean;
}

let lastRequestAt = 0;

async function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function directFetch(url: string, timeoutMs: number): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'user-agent': 'DeepSpaceNow/0.1 (static educational tracker; data via public JPL Horizons API)',
        accept: 'text/plain, */*',
      },
    });
    const body = await res.text();
    if (!res.ok) {
      const err = new Error(`HTTP ${res.status}: ${cleanErrorSnippet(body)}`) as Error & { status?: number };
      err.status = res.status;
      throw err;
    }
    return body;
  } finally {
    clearTimeout(timer);
  }
}

/** Fetches a Horizons text response, preferring the on-disk cache when useCache is set. */
export async function fetchHorizonsText(url: string, opts: HorizonFetchOptions = {}): Promise<string> {
  const {
    useCache = false,
    cacheDir = DEFAULT_CACHE_DIR,
    paceMs = 350,
    retries = 4,
    timeoutMs = 75_000,
    log,
  } = opts;

  if (useCache) {
    const file = cachePathFor(url, cacheDir);
    if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8');
    throw new CacheMissError(queryKey(url), url);
  }

  let lastError: unknown;
  for (let attempt = 0; attempt < retries; attempt++) {
    const wait = paceMs - (Date.now() - lastRequestAt);
    if (wait > 0) await sleep(wait);
    lastRequestAt = Date.now();
    try {
      const text = await directFetch(url, timeoutMs);
      if (!text.includes('API VERSION')) {
        throw new Error(`Horizons 返回了非 API 内容（可能被代理/限流）：${cleanErrorSnippet(text)}`);
      }
      return text;
    } catch (e) {
      lastError = e;
      if (attempt < retries - 1) {
        const backoff = 1500 * 2 ** attempt;
        log?.(`  Horizons 请求失败，${Math.round(backoff / 1000)} 秒后重试（${attempt + 1}/${retries}）：${String((e as Error).message).slice(0, 140)}`);
        await sleep(backoff);
      }
    }
  }
  throw new Error(`请求 Horizons 失败（已重试 ${retries} 次）：${String((lastError as Error)?.message ?? lastError)}`);
}

/** Fetches and parses a vector query. */
export async function fetchHorizonsVectors(
  q: HorizonsQuery,
  opts: HorizonFetchOptions = {},
): Promise<VectorResult> {
  const url = buildHorizonsUrl(q);
  const rawText = await fetchHorizonsText(url, opts);
  const { targetName, rows } = parseHorizonsVectors(rawText);
  return { url, targetName, rows, rawText };
}

/**
 * Validates that rows landed on the expected time grid and flattens them
 * into [x,y,z,vx,vy,vz, ...] with the same index as `times`.
 */
export function flattenGrid(rows: VectorRow[], times: number[], stepMs: number, label: string): number[] {
  if (rows.length !== times.length) {
    throw new HorizonsDataError(
      `${label}: Horizons 返回 ${rows.length} 个时刻，预期 ${times.length} 个（${new Date(times[0]).toISOString()} → ${new Date(times[times.length - 1]).toISOString()}）。`,
    );
  }
  const tolerance = Math.max(20 * 60_000, stepMs / 6);
  const flat: number[] = [];
  for (let i = 0; i < times.length; i++) {
    if (Math.abs(rows[i].ms - times[i]) > tolerance) {
      throw new HorizonsDataError(
        `${label}: 第 ${i} 个时刻错位（期望 ${new Date(times[i]).toISOString()}，收到 ${new Date(rows[i].ms).toISOString()}）。`,
      );
    }
    flat.push(...rows[i].state);
  }
  return flat;
}

export function floorToStep(ms: number, stepMs: number): number {
  return Math.floor(ms / stepMs) * stepMs;
}

export function ceilToStep(ms: number, stepMs: number): number {
  return Math.ceil(ms / stepMs) * stepMs;
}
