import { AU_KM, EARTH_MOON_VIEW_RADIUS_KM } from '../lib/astro';
import { CATEGORY_META } from '../lib/catalogMeta';
import {
  formatAU,
  formatDate,
  formatKm,
  formatLightTime,
  formatSpeed,
  formatTime,
} from '../lib/format';
import type { FrameKind, PresetKind, ProbeSnapshot } from '../lib/scene';
import type { Mission } from '../lib/schema';
import { useAppStore } from '../store/useAppStore';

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
  canInspectModel?: boolean;
  modelNeedsEarthMoon?: boolean;
  inspecting?: boolean;
  onPickTwin: (id: string) => void;
  onShowInView: () => void;
  onInspectModel?: () => void;
  onSwitchEarthMoon?: () => void;
  onOpenAbout: () => void;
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
  canInspectModel = false,
  modelNeedsEarthMoon = false,
  inspecting = false,
  onPickTwin,
  onShowInView,
  onInspectModel,
  onSwitchEarthMoon,
  onOpenAbout,
}: Props) {
  const selectMission = useAppStore((s) => s.selectMission);
  const meta = CATEGORY_META[mission.category];
  const available = !!probe?.available;
  const short = mission.labelZh ?? mission.nameZh;
  const approx = mission.orbitMode === 'approx';
  const isFuture = available && time > Date.now() + 60_000;
  const modeLabel = approx ? '近似轨道' : !available ? '无星历' : isFuture ? '预测位置' : isLive && !expired ? '实时推算' : '历史回看';
  const modeClass = approx
    ? 'is-approx'
    : !available
      ? 'is-missing'
      : isFuture
        ? 'is-future'
        : isLive && !expired
          ? 'is-live'
          : 'is-past';

  const au = probe ? probe.distEarthKm / AU_KM : 0;
  const helioAU = probe ? probe.distSunKm / AU_KM : 0;
  const outOfEarthMoon = frame === 'earthMoon' && available && probe.distEarthKm > EARTH_MOON_VIEW_RADIUS_KM * 1.02;
  const outOfInner = frame === 'solar' && preset === 'inner' && available && helioAU > 2.3;
  const outOfView = outOfEarthMoon || outOfInner;

  const covText = coverage ? `${formatDate(coverage[0])} — ${formatDate(coverage[1])}` : '未知';
  const coverageCoversAll = coverage && coverage[1] >= time;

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

  return (
    <aside className="detail-panel" aria-label={`${mission.nameZh} 详情`}>
      <div className="detail-scroll">
        <header className="detail-head">
          <div className="detail-eyebrow">
            <span>{meta.label}</span>
            <span className="dot-sep" aria-hidden="true">/</span>
            <span className="detail-status">{mission.status === 'surface' ? '表面巡视' : '在役'}</span>
          </div>
          <button
            type="button"
            className="icon-btn detail-close"
            onClick={() => selectMission(null)}
            aria-label="关闭详情面板"
            title="关闭"
          >
            <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">
              <path d="M3.2 3.2l9.6 9.6M12.8 3.2l-9.6 9.6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
            </svg>
          </button>
          <h2 className="detail-title">{mission.nameZh}</h2>
          <p className="detail-en">{mission.nameEn}</p>
          <p className="detail-agency">
            {mission.agency} <span className="dot-sep" aria-hidden="true">·</span> 发射 {mission.launchDate}
            <span className="dot-sep" aria-hidden="true">·</span> 目标 {mission.targetZh}
          </p>
          {(modelNeedsEarthMoon && onSwitchEarthMoon) || (canInspectModel && onInspectModel) ? (
            <button
              type="button"
              className={`detail-model-btn ${!modelNeedsEarthMoon && inspecting ? 'is-active' : ''}`}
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
              <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
                <path
                  d="M2.2 5.6V2.6h3M10.8 2.6h3v3M13.8 10.4v3h-3M5.2 13.4h-3v-3"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <circle cx="8" cy="8" r="1.8" fill="none" stroke="currentColor" strokeWidth="1.4" />
              </svg>
              {modelNeedsEarthMoon
                ? '切到地月系看 3D 模型'
                : inspecting
                  ? '退出模型特写'
                  : '近看 3D 模型'}
            </button>
          ) : null}
        </header>

        <section className={`now-card ${available ? '' : 'is-missing'}`} aria-label="当前位置">
          <div className="now-top">
            <span className="now-kicker">当前位置</span>
            <span className={`mode-chip ${modeClass}`}>{modeLabel}</span>
          </div>
          {available && probe ? (
            <>
              <p className="now-sentence">
                {short}目前{mission.phaseZh}。
              </p>
              <p className="now-sub">
                距地球约 <strong>{formatKm(probe.distEarthKm)}</strong>
                <span className="now-sub-aux">{formatAU(au)}</span>
              </p>
            </>
          ) : (
            <div className="now-missing-box">
              <p className="now-sentence">这个时刻没有公开星历。</p>
              <p className="now-sub">
                {short}的公开星历覆盖 {covText}；超出范围不显示位置，也不做无依据的外推。
              </p>
              {coverage && (
                <p className="now-meta">
                  可查看至 {formatDate(coverage[1])} {formatTime(coverage[1])}
                </p>
              )}
            </div>
          )}

          {outOfView && (
            <div className="out-of-view-box" role="note">
              <p>
                {outOfEarthMoon
                  ? `当前在地月系视野之外（距地约 ${formatKm(probe!.distEarthKm)}）`
                  : `当前已飞出内太阳系视野（距太阳约 ${formatAU(helioAU)}）`}
              </p>
              <button type="button" className="link-btn" onClick={onShowInView}>
                切到太阳系全景
              </button>
            </div>
          )}
        </section>

        <div className="stat-grid">
          {stats.map((s) => (
            <div className="stat-card" key={s.label}>
              <span className="stat-label">{s.label}</span>
              <span className="stat-value">{s.value}</span>
              {s.sub && <span className="stat-sub">{s.sub}</span>}
            </div>
          ))}
        </div>

        <section className="detail-section">
          <h3>关于任务</h3>
          <p className="detail-summary">{mission.summary}</p>
          {mission.dataNote && <p className="detail-datanote">{mission.dataNote}</p>}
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
                  <svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true">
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
      </div>
    </aside>
  );
}
