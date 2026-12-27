import { useAppStore } from '../store/useAppStore';

interface Props {
  missionCount: number;
}

export default function TopBar({ missionCount }: Props) {
  const setAboutOpen = useAppStore((s) => s.setAboutOpen);
  const setListOpen = useAppStore((s) => s.setListOpen);
  const listOpen = useAppStore((s) => s.listOpen);
  const resetView = useAppStore((s) => s.resetView);

  return (
    <header className="topbar">
      <h1 className="brand">
        <button
          type="button"
          className="brand-home"
          onClick={resetView}
          aria-label="DSTR · 回到初始视图"
          title="回到初始视图"
        >
          <span className="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 32 32" width="24" height="24" fill="none">
              <circle cx="16" cy="16" r="2.8" fill="currentColor" />
              <ellipse cx="16" cy="16" rx="12.5" ry="5" stroke="currentColor" strokeWidth="1.15" transform="rotate(-24 16 16)" />
              <ellipse cx="16" cy="16" rx="8.4" ry="3.3" stroke="currentColor" strokeWidth="1" opacity="0.55" transform="rotate(38 16 16)" />
              <circle cx="26.6" cy="10.4" r="1.6" fill="var(--accent)" />
            </svg>
          </span>
          <span className="brand-name">DSTR</span>
          <span className="sr-only">Deep Space Tracking &amp; Records</span>
        </button>
      </h1>

      <div className="topbar-actions chrome-surface">
        <button
          type="button"
          className={`top-action ${listOpen ? 'is-active' : ''}`}
          onClick={() => setListOpen(!listOpen)}
          aria-expanded={listOpen}
          aria-controls="mission-list"
          aria-label={listOpen ? '关闭探测器列表' : '打开探测器列表'}
          title={listOpen ? '关闭探测器列表' : '打开探测器列表'}
        >
          <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
            <circle cx="7" cy="7" r="4.3" fill="none" stroke="currentColor" strokeWidth="1.5" />
            <path d="M10.3 10.3L14 14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
          <span className="top-action-label">探测器</span>
          <span className="top-action-count">{missionCount}</span>
        </button>
        <span className="top-divider" aria-hidden="true" />
        <button
          type="button"
          className="top-action top-action-icon"
          onClick={() => setAboutOpen(true)}
          aria-label="数据说明"
          title="数据说明"
        >
          <svg viewBox="0 0 16 16" width="17" height="17" aria-hidden="true">
            <circle cx="8" cy="8" r="6.1" fill="none" stroke="currentColor" strokeWidth="1.4" />
            <path d="M8 7.2v3.6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            <circle cx="8" cy="4.9" r="0.85" fill="currentColor" />
          </svg>
        </button>
      </div>
    </header>
  );
}
