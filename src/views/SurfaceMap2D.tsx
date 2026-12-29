import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { BODY_VISUALS } from '../lib/bodyVisuals';
import { formatDate, formatLatLon, formatOdometer } from '../lib/format';
import type { Manifest } from '../lib/schema';
import {
  SURFACE_BODY_META,
  primaryAsset,
  siteMapPosition,
  sitesForBody,
  surfaceAssetForMission,
  type SurfaceAssetKind,
  type SurfaceBodyId,
  type SurfaceSite,
} from '../lib/surfaceSites';
import { textureVariant, useCompactTextures } from '../lib/textures';
import { useAppStore } from '../store/useAppStore';

interface Props {
  manifest: Manifest;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
}

const KIND_LABEL: Record<SurfaceAssetKind, string> = {
  rover: '巡视器',
  lander: '着陆器',
};

function missionLabel(manifest: Manifest, missionId: string): string {
  const m = manifest.missions.find((x) => x.id === missionId);
  return m?.labelZh ?? m?.nameZh ?? missionId;
}

function pinLabel(manifest: Manifest, site: SurfaceSite): string {
  return site.assets.map((a) => missionLabel(manifest, a.missionId)).join(' / ');
}

function pinOdometer(site: SurfaceSite): string | null {
  const readings = site.assets.filter((a) => a.odometer);
  if (readings.length === 0) return null;
  if (readings.length === 1) return formatOdometer(readings[0].odometer!.km);
  return readings.map((a) => formatOdometer(a.odometer!.km)).join(' · ');
}

function ExternalIcon() {
  return (
    <svg viewBox="0 0 12 12" width="11" height="11" aria-hidden="true">
      <path
        d="M4 2h6v6M10 2L2.5 9.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">
      <path
        d="M3.2 3.2l9.6 9.6M12.8 3.2l-9.6 9.6"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

export default function SurfaceMap2D({ manifest, selectedId, onSelect }: Props) {
  const mapBodyId = useAppStore((s) => s.mapBodyId);
  const openSurfaceScene = useAppStore((s) => s.openSurfaceScene);
  const compact = useCompactTextures();
  const bodyId = (mapBodyId ?? 'mars') as SurfaceBodyId;
  const bodyMeta = SURFACE_BODY_META[bodyId];
  const visual = BODY_VISUALS[bodyId];
  const sites = useMemo(() => sitesForBody(bodyId), [bodyId]);

  const selectedRef = selectedId ? surfaceAssetForMission(selectedId) : null;
  const selected = selectedRef && selectedRef.site.bodyId === bodyId ? selectedRef : null;
  const selectedSite = selected?.site ?? null;

  const innerRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const popRef = useRef<HTMLElement>(null);
  const pinRefs = useRef(new Map<string, HTMLButtonElement>());
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [popPos, setPopPos] = useState<{ left: number; top: number; maxHeight: number } | null>(null);

  useEffect(() => {
    const el = innerRef.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      setBox((prev) => {
        const w = Math.max(1, Math.round(r.width));
        const h = Math.max(1, Math.round(r.height));
        return prev.w === w && prev.h === h ? prev : { w, h };
      });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener('resize', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);

  const mapW = Math.max(0, Math.min(box.w, box.h * 2));
  const mapH = mapW / 2;

  // Anchor the desktop popover beside the selected pin, flipping / clamping at edges.
  useLayoutEffect(() => {
    if (!selectedSite) {
      setPopPos(null);
      return;
    }
    const place = () => {
      if (window.matchMedia('(max-width: 940px)').matches) return;
      const stage = stageRef.current;
      const pin = pinRefs.current.get(selectedSite.id);
      const pop = popRef.current;
      if (!stage || !pin) return;
      const s = stage.getBoundingClientRect();
      const p = pin.getBoundingClientRect();
      const sheetEl = pin.closest<HTMLElement>('.surface-map-sheet');
      const sheet = sheetEl?.getBoundingClientRect();
      const timebar = document.querySelector<HTMLElement>('.timebar')?.getBoundingClientRect();
      const popW = pop?.offsetWidth ?? 332;
      const popH = pop?.offsetHeight ?? 380;
      const gap = 26;

      const sheetL = sheet ? sheet.left - s.left : 0;
      const sheetR = sheet ? sheet.right - s.left : s.width;
      const sheetT = sheet ? sheet.top - s.top : 0;
      // Keep the card below the map's title pill so it never fights the caption.
      const topMin = Math.max(12, sheetT + 54);
      const bottomLimit = Math.min(
        s.height - 12,
        sheet ? sheet.bottom - s.top - 8 : s.height - 12,
        timebar && timebar.height > 0 ? timebar.top - s.top - 12 : s.height - 12,
      );
      const maxHeight = Math.max(220, bottomLimit - topMin);
      const pinTop = p.top - s.top;
      const pinBottom = p.bottom - s.top;
      const pinLeft = p.left - s.left;
      const pinRight = p.right - s.left;

      // Other pins (dot + label) are obstacles: open the card on whichever side
      // leaves every other landing marker clickable.
      const obstacles: Array<{ l: number; t: number; r: number; b: number }> = [];
      for (const [id, el] of pinRefs.current) {
        if (id === selectedSite.id) continue;
        const dot = el.getBoundingClientRect();
        obstacles.push({
          l: dot.left - s.left,
          r: dot.right - s.left,
          t: dot.top - s.top,
          b: dot.bottom - s.top,
        });
        const label = el.querySelector<HTMLElement>('.surface-pin-label');
        if (label) {
          const lr = label.getBoundingClientRect();
          if (lr.width > 0) {
            obstacles.push({ l: lr.left - s.left, r: lr.right - s.left, t: lr.top - s.top, b: lr.bottom - s.top });
          }
        }
      }
      const overlap = (r: { l: number; t: number; r: number; b: number }) => {
        let area = 0;
        for (const o of obstacles) {
          const w = Math.min(r.r, o.r) - Math.max(r.l, o.l);
          const h = Math.min(r.b, o.b) - Math.max(r.t, o.t);
          if (w > 0 && h > 0) area += w * h;
        }
        return area;
      };

      const clampX = (x: number) => Math.max(Math.max(12, sheetL + 10), Math.min(x, Math.min(s.width - 12, sheetR - 10) - popW));
      const clampY = (y: number) =>
        Math.max(topMin, Math.min(y, Math.max(topMin, bottomLimit - Math.min(popH, maxHeight))));
      const rawCandidates = [
        // Beside the marker
        { left: pinRight + gap, top: pinTop - 18 },
        { left: pinLeft - gap - popW, top: pinTop - 18 },
        // Below / above the marker
        { left: pinLeft + p.width / 2 - popW / 2, top: pinBottom + gap },
        { left: pinLeft + p.width / 2 - popW / 2, top: pinTop - gap - popH },
        // Corners of the map sheet (below the title pill)
        { left: sheetR - popW - 14, top: topMin },
        { left: sheetL + 14, top: topMin },
        { left: sheetR - popW - 14, top: Math.max(topMin, bottomLimit - popH) },
        { left: sheetL + 14, top: Math.max(topMin, bottomLimit - popH) },
      ];
      let best: { left: number; top: number; score: number; order: number } | null = null;
      rawCandidates.forEach((c, order) => {
        const left = clampX(c.left);
        const top = clampY(c.top);
        const rect = { l: left, t: top, r: left + popW, b: top + Math.min(popH, maxHeight) };
        const score = overlap(rect);
        // Prefer zero-overlap candidates; among those, keep the natural order
        // (right, left, then sheet corners).
        if (!best || score < best.score - 0.5 || (Math.abs(score - best.score) <= 0.5 && order < best.order)) {
          best = { left, top, score, order };
        }
      });
      if (!best) return;
      const chosen = best as { left: number; top: number };
      const left = chosen.left;
      const top = chosen.top;
      setPopPos((prev) =>
        prev &&
        Math.abs(prev.left - left) < 0.5 &&
        Math.abs(prev.top - top) < 0.5 &&
        Math.abs(prev.maxHeight - maxHeight) < 0.5
          ? prev
          : { left, top, maxHeight },
      );
    };
    place();
    const raf = requestAnimationFrame(place);
    const raf2 = requestAnimationFrame(() => requestAnimationFrame(place));
    const pop = popRef.current;
    const ro = pop ? new ResizeObserver(place) : null;
    if (pop && ro) ro.observe(pop);
    window.addEventListener('resize', place);
    return () => {
      cancelAnimationFrame(raf);
      cancelAnimationFrame(raf2);
      ro?.disconnect();
      window.removeEventListener('resize', place);
    };
  }, [selectedSite, selectedId, box.w, box.h]);

  if (!visual) return null;

  const mapUrl = textureVariant(visual.texture, compact);
  const selectedMission = selected ? manifest.missions.find((m) => m.id === selected.asset.missionId) ?? null : null;
  const odometer = selected?.asset.odometer ?? null;
  const sceneAsset = selected?.asset.scene ? selected.asset : null;

  return (
    <div
      ref={stageRef}
      className={`view2d surface-map ${selected ? 'has-popover' : ''}`}
      data-body={bodyId}
      aria-label={`${bodyMeta.nameZh}全球平面图`}
    >
      <div className="surface-map-inner" ref={innerRef}>
        <div
          className="surface-map-sheet"
          style={{ width: mapW || undefined, height: mapH || undefined }}
          onClick={(e) => {
            const target = e.target as HTMLElement;
            if (target.closest('button, a, .surface-popover')) return;
            onSelect(null);
          }}
        >
          <img className="surface-map-texture" src={mapUrl} alt={`${bodyMeta.nameZh}等距圆柱全球地图`} draggable={false} />
          <div className="surface-map-shade" aria-hidden="true" />
          <div className="surface-map-heading">
            <span className="surface-map-kicker">{bodyMeta.nameEn}</span>
            <span className="surface-map-title">{bodyMeta.nameZh}全球图</span>
            <span className="surface-map-count">{sites.length} 个着陆点</span>
          </div>
          <div className="surface-map-pins">
            {sites.map((site) => {
              const p = siteMapPosition(site);
              const isSelSite = selectedSite?.id === site.id;
              const isSelAsset = Boolean(selected && site.assets.some((a) => a.missionId === selected.asset.missionId));
              const odo = pinOdometer(site);
              return (
                <button
                  key={site.id}
                  ref={(el) => {
                    if (el) pinRefs.current.set(site.id, el);
                    else pinRefs.current.delete(site.id);
                  }}
                  type="button"
                  className={`surface-pin ${isSelSite ? 'is-selected' : ''} ${p.u > 0.62 ? 'is-left' : ''}`}
                  style={{ left: `${p.u * 100}%`, top: `${p.v * 100}%` }}
                  aria-label={`${site.nameZh}：${pinLabel(manifest, site)}${odo ? `，累计行驶 ${odo}` : ''}`}
                  aria-pressed={isSelAsset}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (isSelAsset) return;
                    const asset = primaryAsset(site);
                    onSelect(asset.missionId);
                  }}
                >
                  <span className="surface-pin-dot" aria-hidden="true">
                    <span />
                  </span>
                  <span className="surface-pin-label">
                    <span className="surface-pin-name">{pinLabel(manifest, site)}</span>
                    {odo && <span className="surface-pin-odo">{odo}</span>}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {selected && selectedSite && selectedMission && (
        <aside
          ref={popRef}
          className="surface-popover panel-surface is-raised"
          role="dialog"
          aria-label={`${selectedMission.nameZh}着陆点信息`}
          style={
            popPos
              ? { left: popPos.left, top: popPos.top, maxHeight: popPos.maxHeight }
              : undefined
          }
        >
          <button
            type="button"
            className="icon-btn surface-pop-close"
            aria-label="关闭着陆点浮窗"
            onClick={() => onSelect(null)}
          >
            <CloseIcon />
          </button>
          <p className="eyebrow surface-pop-eyebrow">
            {bodyMeta.nameZh} · {KIND_LABEL[selected.asset.kind]}
          </p>
          <h2 className="surface-pop-title">{selectedMission.labelZh ?? selectedMission.nameZh}</h2>
          {selectedSite.assets.length > 1 && (
            <div className="surface-pop-assets" role="group" aria-label="同址任务">
              {selectedSite.assets.map((asset) => {
                const m = manifest.missions.find((x) => x.id === asset.missionId);
                if (!m) return null;
                const active = asset.missionId === selected.asset.missionId;
                return (
                  <button
                    key={asset.missionId}
                    type="button"
                    className={`surface-pop-asset ${active ? 'is-active' : ''}`}
                    aria-pressed={active}
                    onClick={() => onSelect(asset.missionId)}
                  >
                    <span>{m.labelZh ?? m.nameZh}</span>
                    <span className="surface-pop-asset-kind">{KIND_LABEL[asset.kind]}</span>
                  </button>
                );
              })}
            </div>
          )}
          <p className="surface-pop-site">{selectedSite.nameZh}</p>

          {odometer ? (
            <div className="surface-pop-metric">
              <span className="surface-pop-metric-label">累计行驶</span>
              <span className="surface-pop-metric-value">{formatOdometer(odometer.km)}</span>
              <span className="surface-pop-metric-asof">截至 {odometer.asOf}</span>
            </div>
          ) : (
            <p className="surface-pop-kindline">着陆器 · 就位探测，无行驶里程</p>
          )}

          <dl className="surface-pop-facts">
            <div>
              <dt>着陆坐标</dt>
              <dd>{formatLatLon(selectedSite.latDeg, selectedSite.lonDeg)}</dd>
            </div>
            <div>
              <dt>着陆日期</dt>
              <dd>{formatDate(Date.parse(`${selectedSite.landingDate}T00:00:00Z`), 'UTC')}</dd>
            </div>
            {selectedSite.elevationM !== undefined && (
              <div>
                <dt>高程</dt>
                <dd>{selectedSite.elevationM.toLocaleString('en-US')} m</dd>
              </div>
            )}
          </dl>

          {(odometer?.note || selectedSite.coordinateNote) && (
            <p className="surface-pop-note">{odometer?.note ?? selectedSite.coordinateNote}</p>
          )}

          {sceneAsset ? (
            <button
              type="button"
              className="btn-primary surface-pop-cta"
              onClick={() => openSurfaceScene(sceneAsset.missionId)}
            >
              进入地表
            </button>
          ) : (
            <p className="surface-pop-unavailable">暂无 3D 地表场景</p>
          )}

          <div className="surface-pop-source">
            {odometer ? (
              <a href={odometer.sourceUrl} target="_blank" rel="noreferrer noopener">
                {odometer.sourceLabel}
                <ExternalIcon />
              </a>
            ) : (
              selectedSite.sources[0] && (
                <a href={selectedSite.sources[0].url} target="_blank" rel="noreferrer noopener">
                  {selectedSite.sources[0].label}
                  <ExternalIcon />
                </a>
              )
            )}
          </div>
        </aside>
      )}
    </div>
  );
}
