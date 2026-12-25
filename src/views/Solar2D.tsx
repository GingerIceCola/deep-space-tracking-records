import { useEffect, useMemo, useRef, useState } from 'react';
import { select, type Selection } from 'd3-selection';
import {
  zoom as d3zoom,
  zoomIdentity,
  type D3ZoomEvent,
  type ZoomBehavior,
  type ZoomTransform,
} from 'd3-zoom';
import {
  EARTH_MOON_VIEW_RADIUS_KM,
  clamp,
  len,
  moonGeocentricRing,
  orbitPolyline,
  toDisplayVec,
  type Vec3,
} from '../lib/astro';
import { BODY_VISUALS, type BodyVisual } from '../lib/bodyVisuals';
import { FONT_STACK, probeGlyphKind, type ProbeGlyphKind } from '../lib/catalogMeta';
import { formatAU, formatKm } from '../lib/format';
import {
  buildFrameView,
  recentDisplayPaths,
  trackDisplaySamples,
  type FrameKind,
  type PresetKind,
  type ScaleMode,
  type SnapshotState,
  type DisplaySample,
} from '../lib/scene';
import type { Manifest, Mission, Snapshot, Track } from '../lib/schema';
import type { CategoryFilter } from '../store/useAppStore';
import {
  SPRITE_METRICS,
  ensureBodySprite,
  ensureRingSprites,
  getCachedBodySprite,
  getCachedRingSprites,
} from './bodySprites';

export interface TrackMaps {
  helio: Record<string, Track | undefined>;
  geo: Record<string, Track | undefined>;
}

interface Props {
  manifest: Manifest;
  snapshot: Snapshot;
  time: number;
  state: SnapshotState;
  selectedId: string | null;
  hoverId: string | null;
  category: CategoryFilter;
  matchIds: Set<string>;
  frame: FrameKind;
  preset: PresetKind;
  scaleMode: ScaleMode;
  showAllTracks: boolean;
  showLabels: boolean;
  tracks: TrackMaps;
  onSelect: (id: string | null) => void;
  onHover: (id: string | null) => void;
  onEnterEarthMoon: () => void;
}

interface Hit {
  kind: 'probe' | 'edge' | 'earth';
  id: string;
  x: number;
  y: number;
}

interface LabelCand {
  x: number;
  y: number;
  r: number;
  text: string;
  color: string;
  size: number;
  weight: number;
  priority: number;
  force?: boolean;
  above?: boolean;
}

const BG = '#0f1519';
const INK = '#ece6d9';
const MUTED = '#a7afa9';
const ACCENT = '#d2a07f';
const TRAIL = '#9ba5a1';
const ORBIT_RGB = '224,216,200';
const SOLAR_BODY_IDS = [
  'sun',
  'mercury',
  'venus',
  'earth',
  'mars',
  'jupiter',
  'saturn',
  'uranus',
  'neptune',
  'pluto',
];
const MAJOR_BODY_IDS = new Set(['jupiter', 'saturn', 'uranus', 'neptune', 'pluto']);

function rgb(hex: string, a = 1): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

function mixHex(hex: string, target: [number, number, number], t: number): string {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.round(((n >> 16) & 255) * (1 - t) + target[0] * t);
  const g = Math.round(((n >> 8) & 255) * (1 - t) + target[1] * t);
  const b = Math.round((n & 255) * (1 - t) + target[2] * t);
  return `rgb(${r},${g},${b})`;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeStars(n: number): Array<{ x: number; y: number; r: number; a: number; warm: boolean }> {
  const rnd = mulberry32(0x51f15e);
  return Array.from({ length: n }, () => ({
    x: rnd(),
    y: rnd(),
    r: 0.35 + rnd() * rnd() * 1.25,
    a: 0.08 + rnd() * rnd() * 0.42,
    warm: rnd() > 0.74,
  }));
}

function shortDateLabel(iso: string): string {
  const m = iso.match(/^(\d{4})-(\d{2})/);
  return m ? `${m[1]}.${m[2]}` : iso;
}

function nearestDisplayPoint(samples: DisplaySample[], tMs: number): { t: number; pos: Vec3 } | null {
  if (samples.length === 0) return null;
  let lo = 0;
  let hi = samples.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (samples[mid].t <= tMs) lo = mid;
    else hi = mid;
  }
  return samples[lo];
}

/** Draws a monochrome hairline spacecraft glyph, mirroring <ProbeGlyph>. */
function traceGlyph(ctx: CanvasRenderingContext2D, kind: ProbeGlyphKind): void {
  ctx.beginPath();
  if (kind === 'orbiter') {
    ctx.rect(9.5, 9, 5, 6);
    ctx.rect(2, 10.2, 5.6, 3.6);
    ctx.rect(16.4, 10.2, 5.6, 3.6);
    ctx.moveTo(7.6, 12);
    ctx.lineTo(9.5, 12);
    ctx.moveTo(14.5, 12);
    ctx.lineTo(16.4, 12);
    ctx.moveTo(12, 9);
    ctx.lineTo(12, 6.2);
    ctx.moveTo(9.8, 6.2);
    ctx.lineTo(14.2, 6.2);
    ctx.moveTo(13.2, 4.4);
    ctx.arc(12, 4.4, 1.2, 0, Math.PI * 2);
  } else if (kind === 'flyby') {
    ctx.moveTo(12, 3.2);
    ctx.bezierCurveTo(15.1, 3.2, 17.4, 5.3, 17.4, 7.8);
    ctx.lineTo(6.6, 7.8);
    ctx.bezierCurveTo(6.6, 5.3, 8.9, 3.2, 12, 3.2);
    ctx.closePath();
    ctx.moveTo(12, 7.8);
    ctx.lineTo(12, 15.2);
    ctx.moveTo(8.4, 15.2);
    ctx.lineTo(15.6, 15.2);
    ctx.lineTo(14.1, 18.3);
    ctx.lineTo(9.9, 18.3);
    ctx.closePath();
    ctx.moveTo(12, 7.8);
    ctx.lineTo(7.4, 11);
    ctx.moveTo(12, 7.8);
    ctx.lineTo(16.6, 11);
    ctx.moveTo(9.8, 4.8);
    ctx.lineTo(14.2, 4.8);
    ctx.moveTo(12, 4.8);
    ctx.arc(12, 5.9, 0.9, 0, Math.PI * 2);
  } else if (kind === 'rover') {
    ctx.moveTo(4.5, 12.5);
    ctx.lineTo(17.7, 12.5);
    ctx.lineTo(19.1, 16.7);
    ctx.lineTo(5.9, 16.7);
    ctx.closePath();
    ctx.moveTo(5.7, 17.6);
    ctx.arc(7.4, 17.6, 1.7, 0, Math.PI * 2);
    ctx.moveTo(13.1, 17.6);
    ctx.arc(14.8, 17.6, 1.7, 0, Math.PI * 2);
    ctx.moveTo(9.2, 12.5);
    ctx.lineTo(9.2, 7.2);
    ctx.moveTo(8, 7.2);
    ctx.lineTo(10.4, 7.2);
    ctx.moveTo(10.3, 5.9);
    ctx.arc(9.2, 5.9, 1.1, 0, Math.PI * 2);
    ctx.moveTo(7, 10.2);
    ctx.lineTo(5.2, 8.6);
    ctx.moveTo(12.6, 10.2);
    ctx.lineTo(14.4, 8.6);
    ctx.moveTo(4.5, 14.6);
    ctx.lineTo(17.7, 14.6);
  } else {
    ctx.moveTo(12, 3.4);
    ctx.lineTo(18.6, 7.2);
    ctx.lineTo(18.6, 14.8);
    ctx.lineTo(12, 18.6);
    ctx.lineTo(5.4, 14.8);
    ctx.lineTo(5.4, 7.2);
    ctx.closePath();
    ctx.moveTo(12, 6.4);
    ctx.lineTo(16, 8.7);
    ctx.lineTo(16, 13.3);
    ctx.lineTo(12, 15.6);
    ctx.lineTo(8, 13.3);
    ctx.lineTo(8, 8.7);
    ctx.closePath();
    ctx.moveTo(12, 8.6);
    ctx.lineTo(12, 15);
    ctx.moveTo(8, 9.8);
    ctx.lineTo(16, 14.2);
    ctx.moveTo(16, 9.8);
    ctx.lineTo(8, 14.2);
    ctx.moveTo(12, 18.6);
    ctx.lineTo(12, 20.8);
    ctx.moveTo(8.4, 20.8);
    ctx.lineTo(15.6, 20.8);
  }
}

function drawProbeGlyph(
  ctx: CanvasRenderingContext2D,
  kind: ProbeGlyphKind,
  x: number,
  y: number,
  size: number,
  color: string,
  approx = false,
): void {
  const s = size / 24;
  ctx.save();
  ctx.translate(x - 12 * s, y - 12 * s);
  ctx.scale(s, s);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (approx) ctx.setLineDash([2.6 / s, 2.2 / s]);
  traceGlyph(ctx, kind);
  ctx.lineWidth = 3.4 / s;
  ctx.strokeStyle = 'rgba(9,14,17,0.82)';
  ctx.stroke();
  traceGlyph(ctx, kind);
  ctx.lineWidth = 1.45 / s;
  ctx.strokeStyle = color;
  ctx.stroke();
  ctx.restore();
}

export default function Solar2D(props: Props) {
  const {
    manifest,
    snapshot,
    time,
    state,
    selectedId,
    hoverId,
    matchIds,
    frame,
    preset,
    scaleMode,
    showAllTracks,
    showLabels,
    tracks,
    onSelect,
    onHover,
    onEnterEarthMoon,
  } = props;
  const atEarthMoon = frame === 'earthMoon';

  const view = useMemo(
    () => buildFrameView(state, snapshot, frame, preset, scaleMode),
    [state, snapshot, frame, preset, scaleMode],
  );
  const planetOrbits = useMemo(
    () =>
      manifest.bodies
        .filter((b) => b.orbit)
        .map((b) => ({ id: b.id, points: orbitPolyline(b.orbit!, 200) })),
    [manifest],
  );
  const moonRing = useMemo(() => (atEarthMoon ? moonGeocentricRing(snapshot) : []), [atEarthMoon, snapshot]);
  const stars = useMemo(() => makeStars(170), []);
  const [, setSpriteVersion] = useState(0);

  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const transformRef = useRef<ZoomTransform>(zoomIdentity);
  const zoomRef = useRef<ZoomBehavior<HTMLCanvasElement, unknown> | null>(null);
  const selectionRef = useRef<Selection<HTMLCanvasElement, unknown, null, undefined> | null>(null);
  const hitsRef = useRef<Hit[]>([]);
  const drawRef = useRef<() => void>(() => {});
  const rafRef = useRef(0);
  const clickRef = useRef<(x: number, y: number) => void>(() => {});
  const hoverRef = useRef<(x: number | null, y: number | null) => void>(() => {});
  const gestureRef = useRef({ active: false, click: false, moved: false, downX: 0, downY: 0 });
  const hoverIdRef = useRef<string | null>(hoverId);
  hoverIdRef.current = hoverId;

  const resetKey = `${frame}|${preset}|${scaleMode}`;

  const requestDraw = () => {
    if (rafRef.current) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = 0;
      drawRef.current();
    });
  };

  // Bake textured sphere sprites once per frame; redraw when they are ready.
  useEffect(() => {
    let alive = true;
    const ids = atEarthMoon ? ['earth', 'moon'] : SOLAR_BODY_IDS;
    const tasks: Array<Promise<unknown>> = ids.map((id) => ensureBodySprite(id));
    if (!atEarthMoon) tasks.push(ensureRingSprites());
    Promise.allSettled(tasks).then(() => {
      if (alive) setSpriteVersion((v) => v + 1);
    });
    return () => {
      alive = false;
    };
  }, [atEarthMoon]);

  // Keep the canvas pixel size in sync with its container.
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const r = entries[0].contentRect;
      const w = Math.max(1, Math.round(r.width));
      const h = Math.max(1, Math.round(r.height));
      setSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Pan & zoom via d3-zoom. Zoom transforms are applied in screen space so
  // probes and labels keep a constant readable size.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || size.w === 0 || size.h === 0) return;

    const selection = select(canvas);
    const zoomBehavior = d3zoom<HTMLCanvasElement, unknown>()
      .scaleExtent([0.32, 90])
      .extent([
        [0, 0],
        [size.w, size.h],
      ])
      .on('start', (event: D3ZoomEvent<HTMLCanvasElement, unknown>) => {
        const r = canvas.getBoundingClientRect();
        const p = localPoint(event.sourceEvent, r);
        const g = gestureRef.current;
        if (p && event.sourceEvent && /(pointerdown|mousedown|touchstart)/.test(event.sourceEvent.type)) {
          g.active = true;
          g.click = true;
          g.moved = false;
          g.downX = p.x;
          g.downY = p.y;
        } else {
          g.active = false;
          g.click = false;
        }
      })
      .on('zoom', (event: D3ZoomEvent<HTMLCanvasElement, unknown>) => {
        const g = gestureRef.current;
        const se = event.sourceEvent;
        if (g.active && se) {
          if (se.type === 'wheel') {
            g.click = false;
          } else {
            const r = canvas.getBoundingClientRect();
            const p = localPoint(se, r);
            if (p && Math.hypot(p.x - g.downX, p.y - g.downY) > 5) g.moved = true;
            if (se.type === 'touchmove') g.moved = true;
          }
        }
        transformRef.current = event.transform;
        requestDraw();
      })
      .on('end', (event: D3ZoomEvent<HTMLCanvasElement, unknown>) => {
        const g = gestureRef.current;
        const se = event.sourceEvent;
        if (g.active && g.click && !g.moved && se && /(pointerup|mouseup|touchend)/.test(se.type)) {
          const p = localPoint(se, canvas.getBoundingClientRect());
          if (p) clickRef.current(p.x, p.y);
        }
        g.active = false;
        g.click = false;
      });
    selection.call(zoomBehavior).on('dblclick.zoom', null);
    selectionRef.current = selection;
    zoomRef.current = zoomBehavior;
    transformRef.current = zoomIdentity;
    selection.property('__zoom', zoomIdentity);

    const onMove = (ev: PointerEvent) => {
      if (ev.buttons) return;
      const p = localPoint(ev, canvas.getBoundingClientRect());
      if (p) hoverRef.current(p.x, p.y);
    };
    const onLeave = () => hoverRef.current(null, null);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerleave', onLeave);
    requestDraw();
    return () => {
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerleave', onLeave);
      selection.on('.zoom', null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size.w, size.h]);

  // Reset the pan/zoom whenever the frame, preset or distance scale changes.
  useEffect(() => {
    transformRef.current = zoomIdentity;
    if (selectionRef.current && zoomRef.current) {
      selectionRef.current.call(zoomRef.current.transform, zoomIdentity);
    }
    requestDraw();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetKey]);

  const zoomBy = (factor: number) => {
    if (selectionRef.current && zoomRef.current) {
      selectionRef.current.call(zoomRef.current.scaleBy, factor);
    }
  };
  const resetZoom = () => {
    if (selectionRef.current && zoomRef.current) {
      selectionRef.current.call(zoomRef.current.transform, zoomIdentity);
    }
  };

  // ---------------------------------------------------------------------------
  // Draw
  // ---------------------------------------------------------------------------
  const draw = () => {
    const canvas = canvasRef.current;
    if (!canvas || size.w === 0 || size.h === 0) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const W = size.w;
    const H = size.h;
    const pxW = Math.round(W * dpr);
    const pxH = Math.round(H * dpr);
    if (canvas.width !== pxW || canvas.height !== pxH) {
      canvas.width = pxW;
      canvas.height = pxH;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    // Stars: sparse, muted, screen-space.
    for (const s of stars) {
      ctx.fillStyle = s.warm ? `rgba(241,226,200,${s.a})` : `rgba(206,214,214,${s.a})`;
      if (s.r > 1.05) {
        ctx.beginPath();
        ctx.arc(s.x * W, s.y * H, s.r, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillRect(s.x * W, s.y * H, s.r + 0.4, s.r + 0.4);
      }
    }

    const v = view;
    const fit = v.fitRadius;
    const base = (Math.min(W, H) * 0.45) / fit;
    const cx = W / 2;
    const cy = H / 2;
    const tr = transformRef.current;
    const k = tr.k;
    const toBase = (p: Vec3): [number, number] => [cx + p[0] * base, cy - p[1] * base];
    const toScreen = (p: Vec3): [number, number] => {
      const [bx, by] = toBase(p);
      return [k * bx + tr.x, k * by + tr.y];
    };
    const onCanvas = (x: number, y: number, margin = 2): boolean =>
      x >= -margin && x <= W + margin && y >= -margin && y <= H + margin;

    const hits: Hit[] = [];
    const labels: LabelCand[] = [];

    const strokeDisplayPath = (
      pts: Array<{ pos: Vec3 }>,
      style: { color: string; alpha: number; width: number; dash?: number[] },
    ) => {
      if (pts.length < 2) return;
      ctx.save();
      ctx.globalAlpha = style.alpha;
      ctx.strokeStyle = style.color;
      ctx.lineWidth = style.width;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      if (style.dash) ctx.setLineDash(style.dash);
      ctx.beginPath();
      for (let i = 0; i < pts.length; i++) {
        const [sx, sy] = toScreen(pts[i].pos);
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.stroke();
      ctx.restore();
    };

    // ---- reference orbits ----
    ctx.save();
    if (!atEarthMoon) {
      for (const ring of planetOrbits) {
        const display = ring.points.map((p) => toDisplayVec(p, v.compressed));
        const isEarth = ring.id === 'earth';
        strokeDisplayPath(
          display.map((pos) => ({ pos })),
          {
            color: `rgb(${ORBIT_RGB})`,
            alpha: isEarth ? 0.27 : 0.14,
            width: 1,
          },
        );
      }
    } else if (moonRing.length > 2) {
      strokeDisplayPath(
        moonRing.map((pos) => ({ pos })),
        { color: `rgb(${ORBIT_RGB})`, alpha: 0.26, width: 1, dash: [3, 6] },
      );
    }
    ctx.restore();

    // ---- full history tracks ----
    const drawHistoryFor = (mission: Mission, selected: boolean) => {
      // Multi-year geocentric histories of lunar probes collapse into a thick
      // band around the Moon; recent paths already tell the local story.
      if (atEarthMoon && mission.category === 'moon') return;
      const track = atEarthMoon ? tracks.geo[mission.id] : tracks.helio[mission.id];
      if (!track) return;
      const approx = mission.orbitMode === 'approx';
      const color = selected ? ACCENT : TRAIL;
      const samples = trackDisplaySamples(track, frame, v.compressed, time);
      if (samples.length < 2) return;
      const denseBand = atEarthMoon && mission.category === 'moon';
      strokeDisplayPath(samples, {
        color,
        alpha: approx
          ? selected
            ? 0.55
            : 0.2
          : selected
            ? denseBand
              ? 0.055
              : 0.4
            : denseBand
              ? 0.03
              : 0.1,
        width: selected ? (denseBand ? 1 : 1.35) : 1,
        ...(approx ? { dash: selected ? [3, 4] : [2, 4] } : {}),
      });

      if (selected) {
        ctx.save();
        for (const ms of mission.milestones) {
          const msTime = Date.parse(ms.date);
          if (!Number.isFinite(msTime) || msTime > time) continue;
          const pt = nearestDisplayPoint(samples, msTime);
          if (!pt) continue;
          const [sx, sy] = toScreen(pt.pos);
          if (!onCanvas(sx, sy, -20)) continue;
          ctx.beginPath();
          ctx.arc(sx, sy, 3.1, 0, Math.PI * 2);
          ctx.fillStyle = BG;
          ctx.fill();
          ctx.lineWidth = 1.25;
          ctx.strokeStyle = ACCENT;
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(sx, sy, 1.05, 0, Math.PI * 2);
          ctx.fillStyle = ACCENT;
          ctx.fill();
          labels.push({
            x: sx,
            y: sy,
            r: 4,
            text: `${shortDateLabel(ms.date)} · ${ms.title}`,
            color: '#aeb5b0',
            size: 10.5,
            weight: 500,
            priority: 48,
          });
        }
        ctx.restore();
      }
    };

    const selectedMission = selectedId ? manifest.missions.find((m) => m.id === selectedId) ?? null : null;
    if (showAllTracks) {
      for (const m of manifest.missions) {
        if (m.id === selectedId) continue;
        if (!matchIds.has(m.id)) continue;
        if (atEarthMoon && !tracks.geo[m.id]) continue;
        drawHistoryFor(m, false);
      }
    }
    if (selectedMission) drawHistoryFor(selectedMission, true);

    // ---- recent paths (past solid, future dashed) ----
    const drawRecent = (item: { state: SnapshotState['probes'][number]; display: Vec3 }) => {
      const p = item.state;
      if (!p.available) return;
      const id = p.mission.id;
      const isSel = id === selectedId;
      const isHover = id === hoverId;
      const isMatch = matchIds.has(id) || isSel || isHover;
      if (!isMatch) return;
      const [rx, ry] = toScreen(item.display);
      if (!isSel && !onCanvas(rx, ry, 90)) return;
      const { past, future } = recentDisplayPaths(snapshot, id, frame, v.compressed, time, item.display);
      const approx = p.approx;
      if (isSel) {
        strokeDisplayPath(past, {
          color: ACCENT,
          alpha: approx ? 0.86 : 0.92,
          width: approx ? 1.8 : 2,
          ...(approx ? { dash: [2.5, 4] } : {}),
        });
        strokeDisplayPath(future, { color: ACCENT, alpha: 0.76, width: 1.6, dash: approx ? [4, 4] : [4, 5] });
      } else if (isHover) {
        strokeDisplayPath(past, {
          color: '#d7d1c5',
          alpha: 0.62,
          width: 1.45,
          ...(approx ? { dash: [2.5, 4] } : {}),
        });
        strokeDisplayPath(future, { color: '#d7d1c5', alpha: 0.42, width: 1.15, dash: approx ? [4, 4] : [4, 5] });
      } else {
        strokeDisplayPath(past, {
          color: approx ? '#9daeb5' : TRAIL,
          alpha: approx ? 0.28 : 0.32,
          width: 1,
          ...(approx ? { dash: [2.5, 4] } : {}),
        });
        strokeDisplayPath(future, { color: approx ? '#9daeb5' : TRAIL, alpha: approx ? 0.16 : 0.17, width: 1, dash: approx ? [4, 4] : [3, 5] });
      }
    };
    for (const item of v.probes) {
      if (item.state.mission.id === selectedId) continue;
      drawRecent(item);
    }
    const selItem = v.probes.find((x) => x.state.mission.id === selectedId);
    if (selItem) drawRecent(selItem);

    // ---- bodies: real textured spheres ----
    const bodyList = v.bodies.filter((b) =>
      atEarthMoon ? b.def.id === 'earth' || b.def.id === 'moon' : b.def.id !== 'moon',
    );
    const earthHelio = state.bodies.earth?.pos ?? ([1, 0, 0] as Vec3);
    // Direction from Earth toward the Sun in screen space (Earth–Moon frame).
    const emSunAngle = Math.atan2(earthHelio[1], -earthHelio[0]);
    const solarZoom = clamp(Math.pow(k, 0.32), 0.86, 2.4);
    const emZoom = clamp(Math.pow(k, 0.5), 0.8, 2.8);

    const drawRing = (which: 'back' | 'front', sx: number, sy: number, rad: number) => {
      const rs = getCachedRingSprites();
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(-0.34);
      if (rs) {
        const s = SPRITE_METRICS.SIZE * (rad / rs.unitRadius);
        ctx.drawImage(which === 'back' ? rs.back : rs.front, -s / 2, -s / 2, s, s);
      } else {
        ctx.strokeStyle = 'rgba(214,201,180,0.4)';
        ctx.lineWidth = Math.max(1, rad * 0.3);
        ctx.beginPath();
        ctx.ellipse(0, 0, rad * 1.66, rad * 1.66 * 0.34, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    };

    const drawPlanet = (id: string, sx: number, sy: number, rad: number, sunAngle: number) => {
      const visual: BodyVisual | undefined = BODY_VISUALS[id];
      if (!visual) return;
      if (visual.ring) drawRing('back', sx, sy, rad);

      if (id === 'earth') {
        const gg = ctx.createRadialGradient(sx, sy, rad * 0.82, sx, sy, rad * 1.55);
        gg.addColorStop(0, 'rgba(126,160,192,0)');
        gg.addColorStop(0.72, 'rgba(126,160,192,0.18)');
        gg.addColorStop(1, 'rgba(126,160,192,0)');
        ctx.fillStyle = gg;
        ctx.beginPath();
        ctx.arc(sx, sy, rad * 1.55, 0, Math.PI * 2);
        ctx.fill();
      }

      const sprite = getCachedBodySprite(id);
      const hx = sx + Math.cos(sunAngle) * rad * 0.55;
      const hy = sy + Math.sin(sunAngle) * rad * 0.55;

      ctx.save();
      if (sprite) {
        const s = rad * (SPRITE_METRICS.SIZE / SPRITE_METRICS.RADIUS);
        ctx.beginPath();
        ctx.arc(sx, sy, rad, 0, Math.PI * 2);
        ctx.clip();
        ctx.drawImage(sprite, sx - s / 2, sy - s / 2, s, s);
        if (id !== 'sun') {
          const g = ctx.createRadialGradient(hx, hy, rad * 0.03, hx, hy, rad * 1.85);
          g.addColorStop(0, '#ffffff');
          g.addColorStop(0.28, '#f7f4ed');
          g.addColorStop(0.5, '#b1b5b2');
          g.addColorStop(0.72, '#454d50');
          g.addColorStop(0.92, '#182024');
          g.addColorStop(1, '#10161a');
          ctx.globalCompositeOperation = 'multiply';
          ctx.fillStyle = g;
          ctx.fillRect(sx - rad - 1, sy - rad - 1, rad * 2 + 2, rad * 2 + 2);
        }
      } else if (id === 'sun') {
        const g = ctx.createRadialGradient(sx, sy, 0, sx, sy, rad);
        g.addColorStop(0, '#fff5e0');
        g.addColorStop(0.55, '#f2d6a3');
        g.addColorStop(1, '#c48a4d');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(sx, sy, rad, 0, Math.PI * 2);
        ctx.fill();
      } else {
        const base = visual.fallback;
        const g = ctx.createRadialGradient(hx, hy, rad * 0.03, hx, hy, rad * 1.85);
        g.addColorStop(0, mixHex(base, [255, 250, 240], 0.62));
        g.addColorStop(0.42, base);
        g.addColorStop(0.78, mixHex(base, [12, 17, 21], 0.72));
        g.addColorStop(1, '#11171b');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(sx, sy, rad, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      if (visual.ring) drawRing('front', sx, sy, rad);
    };

    // Draw the Sun first (glow behind everything), then planets.
    const sunBody = bodyList.find((b) => b.def.id === 'sun');
    if (sunBody && !atEarthMoon) {
      const [sx, sy] = toScreen(sunBody.display);
      const sunR = (BODY_VISUALS.sun.discPx ?? 14.5) * solarZoom;
      if (onCanvas(sx, sy, -sunR * 8)) {
        const glowR = sunR * 5.6;
        const g = ctx.createRadialGradient(sx, sy, sunR * 0.2, sx, sy, glowR);
        g.addColorStop(0, 'rgba(255,232,190,0.55)');
        g.addColorStop(0.22, 'rgba(243,202,142,0.25)');
        g.addColorStop(0.55, 'rgba(206,146,88,0.08)');
        g.addColorStop(1, 'rgba(180,120,70,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(sx, sy, glowR, 0, Math.PI * 2);
        ctx.fill();
        drawPlanet('sun', sx, sy, sunR, 0);
        labels.push({
          x: sx,
          y: sy,
          r: sunR + 2,
          text: '太阳',
          color: '#f1e2c6',
          size: 12,
          weight: 600,
          priority: 150,
        });
      }
    }

    for (const b of bodyList) {
      if (b.def.id === 'sun') continue;
      const [sx, sy] = toScreen(b.display);
      const visual = BODY_VISUALS[b.def.id];
      if (!visual) continue;
      const rad = (atEarthMoon ? (visual.emDiscPx ?? 8) : visual.discPx) * (atEarthMoon ? emZoom : solarZoom);
      if (!onCanvas(sx, sy, -rad * 4 - 30)) continue;
      const sunAngle = atEarthMoon ? emSunAngle : Math.atan2(b.display[1], -b.display[0]);
      drawPlanet(b.def.id, sx, sy, rad, sunAngle);

      if (b.def.id === 'earth' && !atEarthMoon) {
        hits.push({ kind: 'earth', id: 'earth', x: sx, y: sy });
        labels.push({
          x: sx,
          y: sy,
          r: rad + 2,
          text: '地球',
          color: INK,
          size: 12,
          weight: 600,
          priority: 158,
        });
      } else if (b.def.id === 'earth' && atEarthMoon) {
        labels.push({
          x: sx,
          y: sy,
          r: rad + 3,
          text: '地球',
          color: INK,
          size: 12.5,
          weight: 600,
          priority: 168,
          above: true,
        });
      } else if (b.def.id === 'moon' && atEarthMoon) {
        // Lunar orbiters sit within a few hundred km of the Moon: name them together.
        const orbiting = v.probes.filter((item) => {
          if (!item.state.available || !matchIds.has(item.state.mission.id)) return false;
          const [px, py] = toScreen(item.display);
          return Math.hypot(px - sx, py - sy) < rad * 1.8 + 5;
        });
        const names = orbiting.map(
          (item) => `${item.state.approx ? '≈ ' : ''}${item.state.mission.labelZh ?? item.state.mission.nameZh}`,
        );
        const selOrb = orbiting.find((item) => item.state.mission.id === selectedId);
        const selName = selOrb
          ? `${selOrb.state.approx ? '≈ ' : ''}${selOrb.state.mission.labelZh ?? selOrb.state.mission.nameZh}`
          : null;
        const clusterText =
          names.length === 0
            ? '月球'
            : names.length <= 3
              ? `月球 · ${names.join(' / ')}`
              : selName
                ? `月球 · ${selName} 等 ${names.length} 个`
                : `月球 · ${names.length} 个探测器`;
        labels.push({
          x: sx,
          y: sy,
          r: rad + 3,
          text: clusterText,
          color: INK,
          size: 12,
          weight: 600,
          priority: 160,
          above: true,
        });
      } else {
        const innerLabel = preset === 'inner' || k >= 1.55;
        const show = MAJOR_BODY_IDS.has(b.def.id) || innerLabel;
        if (show) {
          labels.push({
            x: sx,
            y: sy,
            r: rad + 2,
            text: b.def.nameZh,
            color: '#dcd8ce',
            size: 11,
            weight: 500,
            priority: 100 + visual.vizRadius * 1000,
          });
        }
      }
    }

    // ---- probe markers: monochrome spacecraft glyphs ----
    const mobile = typeof window !== 'undefined' && window.innerWidth <= 940;
    const edgeRect = mobile
      ? { l: 18, r: W - 18, t: 22, b: Math.max(180, Math.round(H * 0.42)) }
      : { l: 24, r: W - 24, t: 24, b: H - 24 };

    const drawEdgePin = (id: string, mission: Mission, rawX: number, rawY: number) => {
      const { l, r, t, b } = edgeRect;
      const ex0 = (l + r) / 2;
      const ey0 = (t + b) / 2;
      const dx = rawX - ex0;
      const dy = rawY - ey0;
      const sx = dx !== 0 ? ((dx > 0 ? r : l) - ex0) / dx : Infinity;
      const sy = dy !== 0 ? ((dy > 0 ? b : t) - ey0) / dy : Infinity;
      const s = Math.min(sx > 0 ? sx : Infinity, sy > 0 ? sy : Infinity);
      const x = Number.isFinite(s) ? ex0 + dx * s : ex0;
      const y = Number.isFinite(s) ? ey0 + dy * s : ey0;
      const ang = Math.atan2(dy, dx);
      ctx.save();
      ctx.strokeStyle = ACCENT;
      ctx.fillStyle = ACCENT;
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(ang) * 11, y + Math.sin(ang) * 11);
      ctx.lineTo(x + Math.cos(ang + 2.45) * 8.5, y + Math.sin(ang + 2.45) * 8.5);
      ctx.lineTo(x + Math.cos(ang - 2.45) * 8.5, y + Math.sin(ang - 2.45) * 8.5);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.arc(x, y, 2.2, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
      hits.push({ kind: 'edge', id, x, y });
      labels.push({
        x,
        y,
        r: 10,
        text: `${mission.orbitMode === 'approx' ? '≈ ' : ''}${mission.labelZh ?? mission.nameZh} · 视野之外`,
        color: ACCENT,
        size: 11.5,
        weight: 600,
        priority: 230,
        force: true,
      });
    };

    const drawProbe = (item: { state: SnapshotState['probes'][number]; display: Vec3 }) => {
      const p = item.state;
      const id = p.mission.id;
      const isSel = id === selectedId;
      if (!p.available) return;
      const raw = toScreen(item.display);
      const visibleNow = onCanvas(raw[0], raw[1], 0);
      if (!visibleNow) {
        if (isSel) drawEdgePin(id, p.mission, raw[0], raw[1]);
        return;
      }
      const isHover = id === hoverId;
      const isMatch = matchIds.has(id) || isSel || isHover;
      const dim = !isMatch;
      const approx = p.approx;
      const color = isSel ? ACCENT : isHover ? '#f1ebe0' : approx ? '#b3c0c5' : '#c6cdc8';
      const kind = probeGlyphKind(p.mission);
      const glyphSize = isSel ? 17 : isHover ? 15 : 12.5;
      const [x, y] = raw;

      ctx.save();
      ctx.globalAlpha = dim ? 0.26 : 1;
      if (isSel || isHover) {
        const ringR = isSel ? 12 : 10.5;
        const g = ctx.createRadialGradient(x, y, ringR * 0.5, x, y, ringR * 2.1);
        g.addColorStop(0, isSel ? 'rgba(210,160,127,0.24)' : 'rgba(236,230,217,0.16)');
        g.addColorStop(1, 'rgba(236,230,217,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, y, ringR * 2.1, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = isSel ? 'rgba(210,160,127,0.72)' : 'rgba(236,230,217,0.42)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(x, y, ringR, 0, Math.PI * 2);
        ctx.stroke();
      }
      drawProbeGlyph(ctx, kind, x, y, glyphSize, color, approx);
      ctx.restore();

      hits.push({ kind: 'probe', id, x, y });

      if (dim) return;
      if (atEarthMoon && !isSel && !isHover) {
        const moonBody = v.bodies.find((b) => b.def.id === 'moon');
        if (moonBody) {
          const [mx, my] = toScreen(moonBody.display);
          if (Math.hypot(x - mx, y - my) < 18) return;
        }
      }
      const farLabel = atEarthMoon || preset === 'inner' || len(p.pos) > 2.3;
      if (isSel || isHover || (showLabels && farLabel)) {
        labels.push({
          x,
          y,
          r: glyphSize * 0.55 + 3,
          text: `${approx ? '≈ ' : ''}${p.mission.labelZh ?? p.mission.nameZh}`,
          color: isSel ? ACCENT : isHover ? '#f4efe4' : approx ? '#c6d2d6' : '#d2d8d3',
          size: isSel ? 12.5 : 11,
          weight: isSel || isHover ? 600 : 500,
          priority: isSel ? 220 : isHover ? 210 : 60,
          force: isSel || isHover,
        });
      }
    };

    for (const item of v.probes) {
      if (item.state.mission.id === selectedId || item.state.mission.id === hoverId) continue;
      drawProbe(item);
    }
    const hoverItem = v.probes.find((x) => x.state.mission.id === hoverId && x.state.mission.id !== selectedId);
    if (hoverItem) drawProbe(hoverItem);
    if (selItem) drawProbe(selItem);

    // ---- labels with collision avoidance (plain text, no pills) ----
    labels.sort((a, b) => b.priority - a.priority);
    const placed: Array<{ x: number; y: number; w: number; h: number }> = [];
    const overlaps = (box: { x: number; y: number; w: number; h: number }) =>
      placed.some(
        (p) => box.x < p.x + p.w + 4 && box.x + box.w + 4 > p.x && box.y < p.y + p.h + 3 && box.y + box.h + 3 > p.y,
      );

    for (const c of labels) {
      ctx.save();
      ctx.font = `${c.weight} ${c.size}px ${FONT_STACK}`;
      const textW = ctx.measureText(c.text).width;
      const w = textW;
      const h = c.size + 6;
      let bx: number;
      let by: number;
      if (c.above) {
        bx = c.x - w / 2;
        by = c.y - c.r - h - 4;
      } else {
        bx = c.x + c.r + 6;
        by = c.y - h / 2;
        if (bx + w > W - 8) bx = c.x - c.r - 6 - w;
      }
      bx = Math.max(8, Math.min(W - 8 - w, bx));
      by = Math.max(8, Math.min(H - 8 - h, by));
      const box = { x: bx, y: by, w, h };
      if (!c.force && overlaps(box)) {
        ctx.restore();
        continue;
      }
      placed.push(box);
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      const ty = by + h / 2 + 0.5;
      ctx.lineJoin = 'round';
      ctx.lineWidth = 3.2;
      ctx.strokeStyle = 'rgba(9,14,17,0.86)';
      ctx.strokeText(c.text, bx, ty, w + 4);
      ctx.fillStyle = c.color;
      ctx.fillText(c.text, bx, ty, w + 4);
      ctx.restore();
    }

    hitsRef.current = hits;
  };

  drawRef.current = draw;

  // Redraw whenever React state that affects the picture changes.
  useEffect(() => {
    requestDraw();
  });

  // Hover and click handlers always read the latest closures through refs.
  clickRef.current = (x, y) => {
    const hits = hitsRef.current;
    let best: Hit | null = null;
    let bestD = Infinity;
    for (const h of hits) {
      const d = Math.hypot(h.x - x, h.y - y);
      const limit = h.kind === 'probe' ? 13 : 18;
      if (d <= limit && d < bestD) {
        best = h;
        bestD = d;
      }
    }
    if (!best) {
      onSelect(null);
      return;
    }
    if (best.kind === 'probe') {
      onSelect(best.id);
    } else if (best.kind === 'earth' && frame === 'solar') {
      onEnterEarthMoon();
    }
  };

  hoverRef.current = (x, y) => {
    if (x === null || y === null) {
      if (hoverIdRef.current !== null) onHover(null);
      return;
    }
    const hits = hitsRef.current;
    let best: Hit | null = null;
    let bestD = Infinity;
    for (const h of hits) {
      const d = Math.hypot(h.x - x, h.y - y);
      const limit = h.kind === 'probe' ? 12 : 16;
      if (d <= limit && d < bestD) {
        best = h;
        bestD = d;
      }
    }
    if (best?.kind === 'probe') {
      if (hoverIdRef.current !== best.id) onHover(best.id);
    } else {
      if (hoverIdRef.current !== null) onHover(null);
    }
  };

  // Cursor feedback.
  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    c.style.cursor = hoverId ? 'pointer' : 'grab';
  }, [hoverId]);

  const selected = selectedId ? state.byId[selectedId] : null;

  return (
    <div
      ref={wrapRef}
      className="view2d"
      data-earth-moon={atEarthMoon ? 'true' : 'false'}
      onDoubleClick={(e) => e.preventDefault()}
    >
      <canvas
        ref={canvasRef}
        className="view2d-canvas"
        role="img"
        aria-label={
          atEarthMoon
            ? '地月系二维轨道图：地球、月球与附近探测器的位置和轨迹'
            : '太阳系二维轨道图：行星与现役深空探测器的当前位置和轨迹'
        }
      />
      <div className="zoom-controls" role="group" aria-label="二维视图缩放">
        <button type="button" onClick={() => zoomBy(1.5)} aria-label="放大" title="放大">
          +
        </button>
        <button type="button" onClick={() => zoomBy(1 / 1.5)} aria-label="缩小" title="缩小">
          −
        </button>
        <button type="button" onClick={resetZoom} aria-label="复位视图" title="复位视图">
          <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
            <path
              d="M2.5 8a5.5 5.5 0 1 1 1.7 4M2.5 12.2V8.2h4"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
      </div>
      <span className="sr-only" aria-live="polite">
        {selected
          ? `${selected.mission.nameZh}：距地球 ${formatKm(selected.distEarthKm)}，距太阳 ${formatAU(selected.distSunKm / 149597870.7)}`
          : ''}
      </span>
    </div>
  );
}

function localPoint(ev: Event | null | undefined, rect: DOMRect): { x: number; y: number } | null {
  if (!ev) return null;
  const anyEv = ev as unknown as {
    clientX?: number;
    clientY?: number;
    touches?: ArrayLike<{ clientX: number; clientY: number }>;
    changedTouches?: ArrayLike<{ clientX: number; clientY: number }>;
  };
  const p = anyEv.changedTouches?.[0] ?? anyEv.touches?.[0] ?? anyEv;
  if (typeof p.clientX !== 'number' || typeof p.clientY !== 'number') return null;
  return { x: p.clientX - rect.left, y: p.clientY - rect.top };
}
