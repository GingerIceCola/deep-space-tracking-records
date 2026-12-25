import { clamp } from '../lib/astro';
import { formatDate, formatShortDate, formatTime } from '../lib/format';
import type { CatalogWindow } from '../lib/schema';
import { useAppStore } from '../store/useAppStore';

interface Props {
  windowRange: CatalogWindow;
  time: number;
  nowMs: number;
  expired: boolean;
  staleMessage: string | null;
}

const SPEEDS = [0.25, 1, 3, 7];

function speedLabel(daysPerSecond: number): string {
  if (daysPerSecond < 1) return '6 小时/秒';
  return `${daysPerSecond} 天/秒`;
}

export default function TimeBar({ windowRange, time, nowMs, expired, staleMessage }: Props) {
  const isLive = useAppStore((s) => s.isLive);
  const playing = useAppStore((s) => s.playing);
  const playSpeed = useAppStore((s) => s.playSpeed);
  const togglePlay = useAppStore((s) => s.togglePlay);
  const setPlaying = useAppStore((s) => s.setPlaying);
  const goLive = useAppStore((s) => s.goLive);
  const setTimeFromUser = useAppStore((s) => s.setTimeFromUser);
  const setPlaySpeed = useAppStore((s) => s.setPlaySpeed);

  const { start, end } = windowRange;
  const span = end - start;
  const frac = clamp((time - start) / span, 0, 1);
  const nowInWindow = nowMs >= start && nowMs <= end;
  const nowFrac = clamp((nowMs - start) / span, 0, 1);

  const isFuture = time > nowMs + 60_000;
  const modeLabel = playing
    ? '回放中'
    : isLive && !expired
      ? '实时走时'
      : expired && isLive
        ? '窗口末端'
        : isFuture
          ? '未来预测'
          : '历史回看';
  const modeClass = playing
    ? 'is-future'
    : isLive && !expired
      ? 'is-live'
      : isFuture
        ? 'is-future'
        : 'is-past';

  const handlePlay = () => {
    if (playing) {
      setPlaying(false);
      return;
    }
    if (time >= end - 500) setTimeFromUser(start);
    togglePlay();
  };

  const cycleSpeed = () => {
    const idx = SPEEDS.indexOf(playSpeed);
    const next = SPEEDS[(idx + 1) % SPEEDS.length];
    setPlaySpeed(next);
  };

  return (
    <section className="timebar" aria-label="时间控制">
      {staleMessage && (
        <div className="timebar-warning" role="status">
          <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
            <path d="M8 1.8l6.2 11H1.8z" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
            <path d="M8 6v3.4" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
            <circle cx="8" cy="11.4" r="0.8" fill="currentColor" />
          </svg>
          {staleMessage}
        </div>
      )}
      <div className="timebar-row">
        <div className="time-controls">
          <button
            type="button"
            className={`play-btn ${playing ? 'is-playing' : ''}`}
            onClick={handlePlay}
            aria-label={playing ? '暂停回放' : '播放回放'}
            title={playing ? '暂停回放' : '播放回放（在当前星历窗口内）'}
          >
            {playing ? (
              <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                <rect x="3.4" y="2.6" width="3.2" height="10.8" rx="0.6" fill="currentColor" />
                <rect x="9.4" y="2.6" width="3.2" height="10.8" rx="0.6" fill="currentColor" />
              </svg>
            ) : (
              <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                <path d="M4.6 2.8l8 5.2-8 5.2z" fill="currentColor" />
              </svg>
            )}
          </button>
          <button
            type="button"
            className={`live-btn ${isLive && !playing ? 'is-live' : ''}`}
            onClick={goLive}
            aria-pressed={isLive && !playing}
            title="回到此刻并跟随真实时间"
          >
            <span className="live-dot" aria-hidden="true" />
            现在
          </button>
        </div>

        <div className="time-readout">
          <div className="time-main">
            <span className="time-date">{formatDate(time)} {formatTime(time)}</span>
            <span className="time-zone">北京时间</span>
            <span className={`mode-chip ${modeClass}`}>{modeLabel}</span>
          </div>
        </div>

        <div className="time-extra">
          <button
            type="button"
            className="speed-btn"
            onClick={cycleSpeed}
            title="回放速度，点击切换"
            aria-label={`回放速度 ${speedLabel(playSpeed)}，点击切换`}
          >
            {speedLabel(playSpeed)}
          </button>
        </div>
      </div>

      <div className="timeline">
        <div className="timeline-track">
          <div className="timeline-fill" style={{ width: `${frac * 100}%` }} aria-hidden="true" />
          {nowInWindow && (
            <span className="now-tick" style={{ left: `${nowFrac * 100}%` }} aria-hidden="true">
              <em>现在</em>
            </span>
          )}
          <input
            type="range"
            min={0}
            max={1}
            step={0.0001}
            value={frac}
            onChange={(e) => setTimeFromUser(start + Number(e.target.value) * span)}
            aria-label="时间轴：在星历窗口内选择时刻"
            aria-valuetext={`${formatDate(time)} ${formatTime(time)} 北京时间，${modeLabel}`}
            title="拖动时间轴查看过去 14 天或未来 30 天"
          />
        </div>
        <div className="timeline-labels" aria-hidden="true">
          <span>{formatShortDate(start)} {formatTime(start)}</span>
          <span>{formatShortDate(end)} {formatTime(end)}</span>
        </div>
      </div>
    </section>
  );
}
