import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AU_KM, EARTH_MOON_VIEW_RADIUS_KM } from '../lib/astro';
import { CATEGORY_META } from '../lib/catalogMeta';
import {
  formatAU,
  formatDate,
  formatKm,
  formatLatLon,
  formatLightTime,
  formatOdometer,
  formatSpeed,
  formatTime,
} from '../lib/format';
import type { FrameKind, PresetKind, ProbeSnapshot } from '../lib/scene';
import type { Mission } from '../lib/schema';
import { surfaceAssetForMission, type SurfaceAssetKind } from '../lib/surfaceSites';
import { useAppStore, type ViewMode } from '../store/useAppStore';

interface Props {
  mission: Mission;
  probe: ProbeSnapshot | null | undefined;
  coverage: [number, number] | null;
  trackNote?: string;
  twinMission?: Mission | null;
  time: number;
  isLive: boolean;
  expired: boolean;
  frame: FrameKind;
  preset: PresetKind;
  viewMode: ViewMode;
  canInspectModel?: boolean;
  modelNeedsEarthMoon?: boolean;
  inspecting?: boolean;
  onPickTwin: (id: string) => void;
  onShowInView: () => void;
  onInspectModel?: () => void;
  onSwitchEarthMoon?: () => void;
  onEnterSurface?: () => void;
  onShowSurfaceMap?: () => void;
  onOpenAbout: () => void;
}

const SURFACE_KIND_LABEL: Record<SurfaceAssetKind, string> = {
  rover: '表面巡视',
  lander: '表面就位',
};

function CloseIcon() {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
      <path d="M3.2 3.2l9.6 9.6M12.8 3.2l-9.6 9.6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

function InspectIcon() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
      <path d="M2.2 5.6V2.6h3M10.8 2.6h3v3M13.8 10.4v3h-3M5.2 13.4h-3v-3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="8" cy="8" r="1.8" fill="none" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

function ArrowIcon() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
      <path d="M3 8h10M9 4l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function focusListTrigger() {
  window.requestAnimationFrame(() => {
    document
      .querySelector<HTMLButtonElement>('.topbar-actions button[aria-controls="mission-list"]')
      ?.focus();
  });
}

export default function MissionDetail({
  mission,
  probe,
  coverage,
  trackNote,
  twinMission,
  time,
  isLive,
  expired,
  frame,
  preset,
  viewMode,
  canInspectModel = false,
  modelNeedsEarthMoon = false,
  inspecting = false,
  onPickTwin,
  onShowInView,
  onInspectModel,
  onSwitchEarthMoon,
  onEnterSurface,
  onShowSurfaceMap,
  onOpenAbout,
}: Props) {
  const selectMission = useAppStore((s) => s.selectMission);
  const [view, setView] = useState<'summary' | 'dossier'>('summary');
  const panelRef = useRef<HTMLElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  const dossierBtnRef = useRef<HTMLButtonElement>(null);
  const fromSizeRef = useRef<{ width: number; height: number } | null>(null);
  const summaryScrollRef = useRef(0);
  const focusAfterViewRef = useRef<'summary' | 'dossier' | null>(null);

  const meta = CATEGORY_META[mission.category];
  const available = !!probe?.available;
  const short = mission.labelZh ?? mission.nameZh;
  const approx = mission.orbitMode === 'approx';
  const isFuture = available && time > Date.now() + 60_000;

  const modeLabel = approx
    ? '≈ 近似轨道'
    : !available
      ? '无星历'
      : isFuture
        ? '预测位置'
        : isLive && !expired
          ? null
          : '历史回看';
  const modeClass = approx
    ? 'is-approx'
    : !available
      ? 'is-missing'
      : isFuture
        ? 'is-future'
        : 'is-past';

  const au = probe ? probe.distEarthKm / AU_KM : 0;
  const helioAU = probe ? probe.distSunKm / AU_KM : 0;
  const outOfEarthMoon = frame === 'earthMoon' && available && probe.distEarthKm > EARTH_MOON_VIEW_RADIUS_KM * 1.02;
  const outOfInner = frame === 'solar' && preset === 'inner' && available && helioAU > 2.3;
  const outOfView = outOfEarthMoon || outOfInner;

  const covText = coverage ? `${formatDate(coverage[0])} — ${formatDate(coverage[1])}` : '未知';
  const coverageCoversAll = coverage && coverage[1] >= time;
  const surfaceRef = mission.status === 'surface' ? surfaceAssetForMission(mission.id) : null;
  const statusLabel = surfaceRef ? SURFACE_KIND_LABEL[surfaceRef.asset.kind] : mission.status === 'surface' ? '表面巡视' : '在役';

  const stats = [
    {
      label: '距地球',
      value: available && probe ? formatKm(probe.distEarthKm) : '—',
      sub: available && probe ? formatAU(au) : null,
    },
    {
      label: '距太阳',
      value: available && probe ? formatAU(helioAU) : '—',
      sub: available && probe ? formatKm(probe.distSunKm) : null,
    },
    {
      label: '速度',
      value: available && probe ? formatSpeed(probe.speedKmS) : '—',
      sub: null,
    },
    {
      label: '单程光行时',
      value: available && probe ? formatLightTime(probe.lightTimeS) : '—',
      sub: null,
    },
  ];

  const heroMetric = stats[0];
  const secondaryMetrics = [stats[2], stats[3]];

  // Move focus to the inspector when a new mission opens so keyboard users don't
  // lose their place when the list closes.
  useEffect(() => {
    panelRef.current?.focus({ preventScroll: true });
  }, []);

  const openDossier = () => {
    const el = panelRef.current;
    if (el) fromSizeRef.current = { width: el.offsetWidth, height: el.offsetHeight };
    summaryScrollRef.current = scrollRef.current?.scrollTop ?? 0;
    focusAfterViewRef.current = 'dossier';
    setView('dossier');
  };

  const backToSummary = () => {
    const el = panelRef.current;
    if (el) fromSizeRef.current = { width: el.offsetWidth, height: el.offsetHeight };
    focusAfterViewRef.current = 'summary';
    setView('summary');
  };

  const closePanel = () => {
    selectMission(null);
    focusListTrigger();
  };

  useLayoutEffect(() => {
    const el = panelRef.current;
    const from = fromSizeRef.current;
    fromSizeRef.current = null;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (el && from && !reduce && typeof el.animate === 'function') {
      const toWidth = el.offsetWidth;
      const toHeight = el.offsetHeight;
      if (Math.abs(from.width - toWidth) > 0.5 || Math.abs(from.height - toHeight) > 0.5) {
        el.animate(
          [
            { width: `${from.width}px`, height: `${from.height}px` },
            { width: `${toWidth}px`, height: `${toHeight}px` },
          ],
          { duration: 300, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
        );
      }
    }
    const scroller = scrollRef.current;
    if (scroller) {
      scroller.scrollTop = view === 'summary' ? summaryScrollRef.current : 0;
    }
    if (focusAfterViewRef.current === view) {
      if (view === 'dossier') backRef.current?.focus({ preventScroll: true });
      else dossierBtnRef.current?.focus({ preventScroll: true });
      focusAfterViewRef.current = null;
    }
  }, [view]);

  return (
    <aside
      ref={panelRef}
      className={`detail-panel panel-surface ${view === 'dossier' ? 'is-dossier' : 'is-summary'}`}
      aria-label={`${mission.nameZh} 详情`}
      tabIndex={-1}
    >
      <div className="detail-scroll" ref={scrollRef}>
        <div className="detail-view" key={view}>
          {view === 'summary' ? (
            <>
              <header className="detail-head">
                <button
                  type="button"
                  className="icon-btn detail-close"
                  onClick={closePanel}
                  aria-label="关闭详情面板"
                  title="关闭"
                >
                  <CloseIcon />
                </button>
                <p className="detail-meta-line">
                  {statusLabel} <span className="dot-sep" aria-hidden="true">·</span> 目标 {mission.targetZh}
                </p>
                <h2 className="detail-title">{mission.nameZh}</h2>
                <p className="detail-en">{mission.nameEn}</p>
              </header>

              {modeLabel && (
                <div className="summary-flags">
                  <span className={`mode-chip ${modeClass}`}>{modeLabel}</span>
                </div>
              )}

              {surfaceRef ? (
                <section className="detail-surface-card" aria-label="着陆点与里程">
                  <div className="detail-surface-head">
                    <span className="surface-card-kicker">着陆点</span>
                    <span className="surface-card-site">{surfaceRef.site.nameZh}</span>
                  </div>
                  {surfaceRef.asset.odometer ? (
                    <div className="surface-card-odometer">
                      <span className="surface-card-label">累计行驶</span>
                      <div className="surface-card-value-row">
                        <span className="surface-card-value">{formatOdometer(surfaceRef.asset.odometer.km)}</span>
                        <span className="surface-card-asof">截至 {surfaceRef.asset.odometer.asOf}</span>
                      </div>
                    </div>
                  ) : (
                    <p className="surface-card-lander">着陆器 · 就位探测，无行驶里程</p>
                  )}
                  <dl className="surface-card-facts">
                    <div>
                      <dt>坐标</dt>
                      <dd>{formatLatLon(surfaceRef.site.latDeg, surfaceRef.site.lonDeg)}</dd>
                    </div>
                    <div>
                      <dt>着陆日期</dt>
                      <dd>{formatDate(Date.parse(`${surfaceRef.site.landingDate}T00:00:00Z`), 'UTC')}</dd>
                    </div>
                  </dl>
                  {surfaceRef.asset.odometer && (
                    <p className="surface-card-source">
                      来源：{surfaceRef.asset.odometer.sourceLabel} · 累计行驶距离，不是直线位移
                    </p>
                  )}
                </section>
              ) : (
                <section className="summary-metrics" aria-label="关键数据">
                  <div className="summary-hero">
                    <span className="summary-label">{heroMetric.label}</span>
                    <div className="summary-value-row">
                      <span className="summary-value">{heroMetric.value}</span>
                      {heroMetric.sub && <span className="summary-sub">{heroMetric.sub}</span>}
                    </div>
                  </div>
                  <div className="summary-row">
                    {secondaryMetrics.map((s) => (
                      <div className="summary-metric" key={s.label}>
                        <span className="summary-label">{s.label}</span>
                        <span className="summary-metric-value">{s.value}</span>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {surfaceRef && (
                <section className="summary-metrics is-surface-secondary" aria-label="轨道背景数据">
                  <div className="summary-row">
                    <div className="summary-metric">
                      <span className="summary-label">距地球</span>
                      <span className="summary-metric-value">
                        {available && probe ? formatKm(probe.distEarthKm) : '—'}
                      </span>
                    </div>
                    <div className="summary-metric">
                      <span className="summary-label">速度</span>
                      <span className="summary-metric-value">
                        {available && probe ? formatSpeed(probe.speedKmS) : '—'}
                      </span>
                    </div>
                  </div>
                </section>
              )}

              {!available ? (
                <div className="summary-notice" role="note">
                  <p>这个时刻没有公开星历。</p>
                  <p className="summary-notice-sub">
                    {short}的公开星历覆盖 {covText}；超出范围不显示位置，也不做无依据的外推。
                  </p>
                  {coverage && (
                    <p className="summary-notice-meta">
                      可查看至 {formatDate(coverage[1])} {formatTime(coverage[1])}
                    </p>
                  )}
                </div>
              ) : outOfView ? (
                <div className="summary-notice out-of-view-box" role="note">
                  <p>
                    {outOfEarthMoon
                      ? `当前在地月系视野之外（距地约 ${formatKm(probe!.distEarthKm)}）`
                      : `当前已飞出内太阳系视野（距太阳约 ${formatAU(helioAU)}）`}
                  </p>
                  <button type="button" className="link-btn" onClick={onShowInView}>
                    切到太阳系全景
                  </button>
                </div>
              ) : null}

              <div className="summary-actions">
                {surfaceRef ? (
                  <>
                    {surfaceRef.asset.scene && onEnterSurface && (
                      <button
                        type="button"
                        className="btn-primary detail-model-btn"
                        onClick={onEnterSurface}
                        title={`进入${mission.targetZh.startsWith('火星') ? '火星' : ''}地表场景`}
                      >
                        <InspectIcon />
                        进入地表
                      </button>
                    )}
                    {viewMode === '3d' && onShowSurfaceMap && (
                      <button
                        type="button"
                        className="btn-secondary detail-surface-map-btn"
                        onClick={onShowSurfaceMap}
                      >
                        切到 2D 地表图
                      </button>
                    )}
                  </>
                ) : (modelNeedsEarthMoon && onSwitchEarthMoon) || (canInspectModel && onInspectModel) ? (
                  <button
                    type="button"
                    className={`btn-primary detail-model-btn ${!modelNeedsEarthMoon && inspecting ? 'is-active' : ''}`}
                    aria-pressed={modelNeedsEarthMoon ? undefined : inspecting}
                    onClick={modelNeedsEarthMoon ? onSwitchEarthMoon : onInspectModel}
                    title={
                      modelNeedsEarthMoon
                        ? '切到地月系查看这颗探测器的 3D 模型'
                        : inspecting
                          ? '退出模型特写，回到全景'
                          : '在 3D 视图中飞到这颗探测器的模型特写'
                    }
                  >
                    <InspectIcon />
                    {modelNeedsEarthMoon
                      ? '切到地月系看 3D 模型'
                      : inspecting
                        ? '退出模型特写'
                        : '近看 3D 模型'}
                  </button>
                ) : null}
                <button
                  ref={dossierBtnRef}
                  type="button"
                  className="btn-secondary detail-dossier-btn"
                  onClick={openDossier}
                >
                  完整档案
                  <ArrowIcon />
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="dossier-top">
                <button
                  ref={backRef}
                  type="button"
                  className="dossier-back"
                  onClick={backToSummary}
                  aria-label="返回摘要"
                >
                  <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">
                    <path d="M10 3.5L5.5 8l4.5 4.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                  摘要
                </button>
                <button
                  type="button"
                  className="icon-btn detail-close"
                  onClick={closePanel}
                  aria-label="关闭详情面板"
                  title="关闭"
                >
                  <CloseIcon />
                </button>
              </div>

              <header className="dossier-head">
                <span className="dossier-kicker">完整档案 · {meta.label}</span>
                <h2 className="detail-title">{mission.nameZh}</h2>
                <p className="detail-en">{mission.nameEn}</p>
                <p className="detail-agency">
                  {mission.agency} <span className="dot-sep" aria-hidden="true">·</span> 发射 {mission.launchDate}
                  <span className="dot-sep" aria-hidden="true">·</span> 目标 {mission.targetZh}
                </p>
                {modeLabel && (
                  <div className="summary-flags">
                    <span className={`mode-chip ${modeClass}`}>{modeLabel}</span>
                  </div>
                )}
              </header>

              <section className="detail-section">
                <h3>关于任务</h3>
                <p className="detail-phase">当前阶段 · {mission.phaseZh}</p>
                <p className="detail-summary">{mission.summary}</p>
                {mission.dataNote && <p className="detail-datanote">{mission.dataNote}</p>}
              </section>

              {surfaceRef && (
                <section className="detail-section">
                  <h3>着陆点</h3>
                  <dl className="dossier-stats">
                    <div>
                      <dt>站点</dt>
                      <dd>
                        <span className="dossier-stat-value">{surfaceRef.site.nameZh}</span>
                      </dd>
                    </div>
                    <div>
                      <dt>坐标</dt>
                      <dd>
                        <span className="dossier-stat-value">
                          {formatLatLon(surfaceRef.site.latDeg, surfaceRef.site.lonDeg)}
                        </span>
                        <span className="dossier-stat-sub">
                          {formatDate(Date.parse(`${surfaceRef.site.landingDate}T00:00:00Z`), 'UTC')} 着陆
                        </span>
                      </dd>
                    </div>
                    {surfaceRef.asset.odometer && (
                      <div>
                        <dt>累计行驶</dt>
                        <dd>
                          <span className="dossier-stat-value">
                            {formatOdometer(surfaceRef.asset.odometer.km)}
                          </span>
                          <span className="dossier-stat-sub">截至 {surfaceRef.asset.odometer.asOf}</span>
                        </dd>
                      </div>
                    )}
                  </dl>
                  <p className="detail-datanote">
                    {surfaceRef.asset.odometer
                      ? `里程为累计行驶距离，不是与着陆点的直线位移。来源：${surfaceRef.asset.odometer.sourceLabel}。`
                      : surfaceRef.site.coordinateNote}
                  </p>
                </section>
              )}

              <section className="detail-section">
                <h3>完整数据</h3>
                <dl className="dossier-stats">
                  {stats.map((s) => (
                    <div key={s.label}>
                      <dt>{s.label}</dt>
                      <dd>
                        <span className="dossier-stat-value">{s.value}</span>
                        {s.sub && <span className="dossier-stat-sub">{s.sub}</span>}
                      </dd>
                    </div>
                  ))}
                </dl>
              </section>

              <section className="detail-section">
                <h3>里程碑</h3>
                <ol className="milestones">
                  {mission.milestones.map((ms, i) => (
                    <li key={`${ms.date}-${ms.title}-${i}`}>
                      <span className="ms-date">{ms.date}</span>
                      <span className="ms-dot" aria-hidden="true" />
                      <span className="ms-body">
                        <strong>{ms.title}</strong>
                      </span>
                    </li>
                  ))}
                </ol>
              </section>

              <section className="detail-section coverage-section">
                <h3>{approx ? '轨道与来源' : '星历与轨迹'}</h3>
                {approx && mission.orbitNote && <p className="detail-datanote orbit-note">{mission.orbitNote}</p>}
                <dl className="coverage-list">
                  {approx ? (
                    <div>
                      <dt>轨道来源</dt>
                      <dd>公开根数 · 近似外推（非星历）</dd>
                    </div>
                  ) : (
                    <div>
                      <dt>星历覆盖</dt>
                      <dd>
                        {covText}
                        {coverage && !coverageCoversAll && <span className="coverage-warn">所选时刻超出</span>}
                      </dd>
                    </div>
                  )}
                  <div>
                    <dt>状态核验</dt>
                    <dd>{mission.statusChecked}</dd>
                  </div>
                  {trackNote && (
                    <div>
                      <dt>{approx ? '轨迹范围' : '历史轨迹'}</dt>
                      <dd>{trackNote}</dd>
                    </div>
                  )}
                </dl>
              </section>

              {twinMission && (
                <button type="button" className="twin-link" onClick={() => onPickTwin(twinMission.id)}>
                  <span>查看双子探测器 · {twinMission.nameZh}</span>
                  <span aria-hidden="true">→</span>
                </button>
              )}

              <section className="detail-section sources">
                <h3>来源</h3>
                <ul>
                  {mission.sources.map((s) => (
                    <li key={s.url}>
                      <a href={s.url} target="_blank" rel="noreferrer noopener">
                        {s.label}
                        <svg viewBox="0 0 12 12" width="11" height="11" aria-hidden="true">
                          <path d="M4 2h6v6M10 2L2.5 9.5" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                      </a>
                    </li>
                  ))}
                </ul>
              </section>

              <footer className="detail-foot">
                <button type="button" className="link-btn" onClick={onOpenAbout}>
                  数据来源、精度与比例说明
                </button>
              </footer>
            </>
          )}
        </div>
      </div>
    </aside>
  );
}
