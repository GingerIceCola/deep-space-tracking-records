import { useAppStore } from '../store/useAppStore';
import Popover from './Popover';

function SlidersIcon() {
  return (
    <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">
      <path
        d="M2.5 4.5h5M10.5 4.5h3M2.5 11.5h3M8.5 11.5h5"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <circle cx="9" cy="4.5" r="1.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <circle cx="7" cy="11.5" r="1.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

export default function SceneToolbar() {
  const view = useAppStore((s) => s.view);
  const frame = useAppStore((s) => s.frame);
  const preset = useAppStore((s) => s.preset);
  const scaleMode = useAppStore((s) => s.scaleMode);
  const sizeMode = useAppStore((s) => s.sizeMode);
  const showAllTracks = useAppStore((s) => s.showAllTracks);
  const showLabels = useAppStore((s) => s.showLabels);
  const setView = useAppStore((s) => s.setView);
  const setFrame = useAppStore((s) => s.setFrame);
  const setPreset = useAppStore((s) => s.setPreset);
  const setScaleMode = useAppStore((s) => s.setScaleMode);
  const setSizeMode = useAppStore((s) => s.setSizeMode);
  const setShowAllTracks = useAppStore((s) => s.setShowAllTracks);
  const setShowLabels = useAppStore((s) => s.setShowLabels);
  const solarView = frame === 'solar';
  const adjusted =
    showAllTracks || !showLabels || (solarView && (scaleMode === 'true' || sizeMode === 'real'));

  return (
    <div className="scene-toolbar" role="toolbar" aria-label="视图与场景控制">
      <div className="scene-pill chrome-surface">
        <div className="segmented view-segmented" role="group" aria-label="视图模式">
          <button
            type="button"
            aria-pressed={view === '2d'}
            aria-label="2D 轨道图"
            className={view === '2d' ? 'is-active' : ''}
            onClick={() => setView('2d')}
          >
            2D
          </button>
          <button
            type="button"
            aria-pressed={view === '3d'}
            aria-label="3D 轨道图"
            className={view === '3d' ? 'is-active' : ''}
            onClick={() => setView('3d')}
          >
            3D
          </button>
        </div>

        <span className="scene-divider" aria-hidden="true" />

        <div className="segmented" role="group" aria-label="场景范围">
          <button
            type="button"
            aria-pressed={solarView && preset === 'inner'}
            className={solarView && preset === 'inner' ? 'is-active' : ''}
            onClick={() => setPreset('inner')}
            title="内太阳系（约 2.3 AU）"
          >
            内太阳系
          </button>
          <button
            type="button"
            aria-pressed={solarView && preset === 'full'}
            aria-label="太阳系全景"
            className={solarView && preset === 'full' ? 'is-active' : ''}
            onClick={() => setPreset('full')}
            title="太阳系全景"
          >
            全景
          </button>
          <button
            type="button"
            aria-pressed={!solarView}
            className={!solarView ? 'is-active' : ''}
            onClick={() => setFrame('earthMoon')}
            title="地月系（真实距离，单位 km）"
          >
            地月系
          </button>
        </div>

        <span className="scene-divider" aria-hidden="true" />

        <Popover
          label="视图选项"
          buttonClassName={`scene-options-btn ${adjusted ? 'has-indicator' : ''}`}
          trigger={<SlidersIcon />}
        >
          {() => (
            <div className="view-options">
              {solarView ? (
                <>
                  <div className="pop-section">
                    <span className="pop-label">距离比例</span>
                    <div className="pop-segmented" role="group" aria-label="距离比例">
                      <button
                        type="button"
                        aria-pressed={scaleMode === 'compressed'}
                        className={scaleMode === 'compressed' ? 'is-active' : ''}
                        onClick={() => setScaleMode('compressed')}
                      >
                        压缩
                      </button>
                      <button
                        type="button"
                        aria-pressed={scaleMode === 'true'}
                        className={scaleMode === 'true' ? 'is-active' : ''}
                        onClick={() => setScaleMode('true')}
                      >
                        真实
                      </button>
                    </div>
                  </div>
                  <div className="pop-section">
                    <span className="pop-label">星球大小</span>
                    <div className="pop-segmented" role="group" aria-label="星球大小">
                      <button
                        type="button"
                        aria-pressed={sizeMode === 'visual'}
                        className={sizeMode === 'visual' ? 'is-active' : ''}
                        onClick={() => setSizeMode('visual')}
                      >
                        视觉
                      </button>
                      <button
                        type="button"
                        aria-pressed={sizeMode === 'real'}
                        className={sizeMode === 'real' ? 'is-active' : ''}
                        onClick={() => setSizeMode('real')}
                      >
                        真实大小
                      </button>
                    </div>
                    {sizeMode === 'real' && <p className="pop-note">真实大小下行星极小，可放大查看</p>}
                  </div>
                </>
              ) : (
                <p className="pop-note">地月系按真实距离与半径比显示</p>
              )}

              <div className="pop-section pop-switches">
                <button
                  type="button"
                  role="switch"
                  aria-checked={showLabels}
                  className="pop-toggle"
                  onClick={() => setShowLabels(!showLabels)}
                >
                  <span>探测器标签</span>
                  <span className="switch" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  role="switch"
                  aria-checked={showAllTracks}
                  className="pop-toggle"
                  onClick={() => setShowAllTracks(!showAllTracks)}
                >
                  <span>完整轨迹</span>
                  <span className="switch" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}
        </Popover>
      </div>
    </div>
  );
}
