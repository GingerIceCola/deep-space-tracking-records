import { AU_KM } from './astro';
import type { Mission } from './schema';

const nf0 = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const nf2 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const nf3 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 });

const dtfCache = new Map<string, Intl.DateTimeFormat>();
function getDtf(timeZone: string): Intl.DateTimeFormat {
  let f = dtfCache.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('zh-CN', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
    dtfCache.set(timeZone, f);
  }
  return f;
}

function partsOf(ms: number, timeZone: string): Record<string, string> {
  const parts = getDtf(timeZone).formatToParts(new Date(ms));
  const out: Record<string, string> = {};
  for (const p of parts) out[p.type] = p.value;
  return out;
}

/** 2026.12.25 03:12:08 */
export function formatDateTime(ms: number, timeZone = 'Asia/Shanghai'): string {
  const p = partsOf(ms, timeZone);
  const hour = p.hour === '24' ? '00' : p.hour;
  return `${p.year}.${p.month}.${p.day} ${hour}:${p.minute}:${p.second}`;
}

/** 2026.12.25 */
export function formatDate(ms: number, timeZone = 'Asia/Shanghai'): string {
  const p = partsOf(ms, timeZone);
  return `${p.year}.${p.month}.${p.day}`;
}

/** 12.25 */
export function formatShortDate(ms: number, timeZone = 'Asia/Shanghai'): string {
  const p = partsOf(ms, timeZone);
  return `${p.month}.${p.day}`;
}

/** 03:12 */
export function formatTime(ms: number, timeZone = 'Asia/Shanghai'): string {
  const p = partsOf(ms, timeZone);
  const hour = p.hour === '24' ? '00' : p.hour;
  return `${hour}:${p.minute}`;
}

export function formatKm(km: number): string {
  if (!Number.isFinite(km)) return '—';
  if (km < 1_000_000) return `${nf0.format(km)} km`;
  if (km < 100_000_000) return `${nf1.format(km / 10_000)} 万 km`;
  return `${nf1.format(km / 100_000_000)} 亿 km`;
}

export function formatKmExact(km: number): string {
  if (!Number.isFinite(km)) return '—';
  if (km >= 100_000_000) return `${nf0.format(km)} km`;
  return `${nf0.format(km)} km`;
}

export function formatAU(au: number): string {
  if (!Number.isFinite(au)) return '—';
  if (au < 0.01) return `${nf3.format(au)} AU`;
  return `${nf2.format(au)} AU`;
}

export function formatKmFromAU(au: number): string {
  return formatKm(au * AU_KM);
}

export function formatLightTime(seconds: number): string {
  if (!Number.isFinite(seconds)) return '—';
  if (seconds < 60) return `${nf1.format(seconds)} 秒`;
  if (seconds < 3600) {
    const m = Math.floor(seconds / 60);
    const s = Math.round(seconds - m * 60);
    return s === 0 ? `${m} 分` : `${m} 分 ${s} 秒`;
  }
  if (seconds < 86_400) {
    const h = Math.floor(seconds / 3600);
    const m = Math.round((seconds - h * 3600) / 60);
    return m === 0 ? `${h} 小时` : `${h} 小时 ${m} 分`;
  }
  const d = Math.floor(seconds / 86_400);
  const h = Math.round((seconds - d * 86_400) / 3600);
  return h === 0 ? `${d} 天` : `${d} 天 ${h} 小时`;
}

export function formatSpeed(kmS: number): string {
  if (!Number.isFinite(kmS)) return '—';
  if (kmS >= 100) return `${nf0.format(kmS)} km/s`;
  return `${nf2.format(kmS)} km/s`;
}

export function formatCoord(v: number, digits = 2): string {
  return v.toFixed(digits);
}

/** Compact geographic coordinate: "4.59°S · 137.44°E". Longitude is east-positive. */
export function formatLatLon(latDeg: number, lonDeg: number, digits = 2): string {
  const lat = `${Math.abs(latDeg).toFixed(digits)}°${latDeg < 0 ? 'S' : 'N'}`;
  const lon = `${Math.abs(lonDeg).toFixed(digits)}°${lonDeg < 0 ? 'W' : 'E'}`;
  return `${lat} · ${lon}`;
}

/** Cumulative rover odometer in kilometres (the curated data unit). */
export function formatOdometer(km: number): string {
  if (!Number.isFinite(km)) return '—';
  return `${nf2.format(km)} km`;
}

export function formatRelativeAge(updatedAt: string, nowMs = Date.now()): string {
  const t = Date.parse(updatedAt);
  if (!Number.isFinite(t)) return '更新时间未知';
  const mins = Math.max(0, Math.round((nowMs - t) / 60_000));
  if (mins < 1) return '刚刚更新';
  if (mins < 60) return `${mins} 分钟前更新`;
  const hours = Math.round(mins / 60);
  if (hours < 48) return `${hours} 小时前更新`;
  return `${Math.round(hours / 24)} 天前更新`;
}

export function missionColor(_m: Mission): string {
  return '#8e5440';
}

export function statusLabel(m: Mission): string {
  return m.status === 'surface' ? '表面巡视' : '在役';
}

export function formatLatencyNote(seconds: number): string {
  return `单程光行时 ${formatLightTime(seconds)}`;
}

export function pct(part: number, total: number): number {
  if (!Number.isFinite(part) || !Number.isFinite(total) || total === 0) return 0;
  return Math.min(1, Math.max(0, part / total));
}
