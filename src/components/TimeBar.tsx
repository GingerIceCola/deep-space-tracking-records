import { clamp } from '../lib/astro';
import { formatDate, formatShortDate, formatTime } from '../lib/format';
import type { CatalogWindow } from '../lib/schema';
import { useAppStore } from '../store/useAppStore';
import Popover from './Popover';

interface Props {
  windowRange: CatalogWindow;
  time: number;
  nowMs: number;
  expired: boolean;
  staleMessage: string | null;
}

const SPEEDS = [0.25, 1, 3, 7];
const MID_TICKS = [0.25, 0.5, 0.75];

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
  const showMode = playing || !isLive || expired;
  const modeLabel = playing
    ? '回放中'
    : expired && isLive
      ? '窗口末端'
      : isFuture
        ? '未来预测'
        : '历史回看';
  const modeClass = playing
    ? 'is-future'
    : isLive && expired
      ? 'is-past'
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

  return (
    <section className="timebar chrome-surface" aria-label="时间控制">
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
              <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
                <rect x="3.4" y="2.6" width="3.2" height="10.8" rx="0.8" fill="currentColor" />
                <rect x="9.4" y="2.6" width="3.2" height="10.8" rx="0.8" fill="currentColor" />
              </svg>
            ) : (
              <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
                <path d="M4.8 3.1l7.6 4.9-7.6 4.9z" fill="currentColor" />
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

        <div className="time-readout" title="时间为北京时间（UTC+8）">
          <span className="time-date">
            {formatDate(time)} {formatTime(time)}
          </span>
          {showMode && <span className={`mode-chip ${modeClass}`}>{modeLabel}</span>}
        </div>

        <div className="time-extra">
          <Popover
            label="回放速度"
            buttonClassName="speed-btn"
            placement="top"
            align="end"
            trigger={
              <>
                <span>{speedLabel(playSpeed)}</span>
                <svg className="speed-caret" viewBox="0 0 10 10" width="9" height="9" aria-hidden="true">
                  <path d="M2 3.8L5 6.8l3-3" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </>
            }
          >
            {(close) => (
              <div className="sort-menu speed-menu" role="menu" aria-label="回放速度">
                {SPEEDS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    role="menuitemradio"
                    aria-checked={playSpeed === s}
                    className={playSpeed === s ? 'is-active' : ''}
                    onClick={() => {
                      setPlaySpeed(s);
                      close(true);
                    }}
                  >
                    <span>{speedLabel(s)}</span>
                    {playSpeed === s && (
                      <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
                        <path d="M3 8.4l3.1 3.1L13 4.8" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    )}
                  </button>
                ))}
              </div>
            )}
          </Popover>
        </div>
      </div>

      <div className="timeline">
        <div className="timeline-ticks" aria-hidden="true">
          {MID_TICKS.map((t) => (
            <span key={t} style={{ left: `${t * 100}%` }}>
              {formatShortDate(start + t * span)}
            </span>
          ))}
        </div>
        <div className="timeline-track">
          <div className="timeline-fill" style={{ width: `${frac * 100}%` }} aria-hidden="true" />
          {nowInWindow && (
            <span className="now-tick" style={{ left: `${nowFrac * 100}%` }} aria-hidden="true" />
          )}
          <input
            type="range"
            min={0}
            max={1}
            step={0.0001}
            value={frac}
            onChange={(e) => setTimeFromUser(start + Number(e.target.value) * span)}
            aria-label="时间轴：在星历窗口内选择时刻"
            aria-valuetext={`${formatDate(time)} ${formatTime(time)} 北京时间，${showMode ? modeLabel : '实时走时'}`}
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
