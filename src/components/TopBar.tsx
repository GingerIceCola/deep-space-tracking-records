import { useAppStore } from '../store/useAppStore';

export default function TopBar() {
  const view = useAppStore((s) => s.view);
  const setView = useAppStore((s) => s.setView);
  const setAboutOpen = useAppStore((s) => s.setAboutOpen);
  const setListOpen = useAppStore((s) => s.setListOpen);
  const listOpen = useAppStore((s) => s.listOpen);

  return (
    <header className="topbar">
      <div className="brand">
        <span className="brand-mark" aria-hidden="true">
          <svg viewBox="0 0 32 32" width="26" height="26" fill="none">
            <circle cx="16" cy="16" r="3.1" fill="currentColor" />
            <ellipse cx="16" cy="16" rx="12.5" ry="5" stroke="currentColor" strokeWidth="1.1" transform="rotate(-24 16 16)" />
            <ellipse cx="16" cy="16" rx="8.6" ry="3.4" stroke="currentColor" strokeWidth="0.9" opacity="0.5" transform="rotate(38 16 16)" />
            <circle cx="26.6" cy="10.4" r="1.5" fill="var(--accent)" />
          </svg>
        </span>
        <div className="brand-text">
          <h1 className="brand-name">深空去向</h1>
          <span className="brand-sub">DEEP SPACE NOW</span>
        </div>
      </div>

      <div className="view-switch" role="group" aria-label="视图模式">
        <button
          type="button"
          aria-pressed={view === '2d'}
          className={view === '2d' ? 'is-active' : ''}
          onClick={() => setView('2d')}
        >
          2D 轨道图
        </button>
        <button
          type="button"
          aria-pressed={view === '3d'}
          className={view === '3d' ? 'is-active' : ''}
          onClick={() => setView('3d')}
        >
          3D 轨道图
        </button>
      </div>

      <div className="topbar-right">
        <button
          type="button"
          className="ghost-btn mobile-list-btn"
          onClick={() => setListOpen(!listOpen)}
          aria-expanded={listOpen}
          aria-controls="mission-list"
          aria-label={listOpen ? '关闭探测器列表' : '打开探测器列表'}
        >
          探测器
        </button>
        <span className="topbar-note" title="位置来自公开星历或明确标注的近似轨道，不是探测器发回的实时遥测">
          星历与近似轨道 · 非实时遥测
        </span>
        <button type="button" className="ghost-btn" onClick={() => setAboutOpen(true)} aria-label="打开数据说明">
          数据说明
        </button>
      </div>
    </header>
  );
}
