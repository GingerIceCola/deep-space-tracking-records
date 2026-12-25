import { useAppStore } from '../store/useAppStore';

export default function SceneToolbar() {
  const frame = useAppStore((s) => s.frame);
  const preset = useAppStore((s) => s.preset);
  const scaleMode = useAppStore((s) => s.scaleMode);
  const showAllTracks = useAppStore((s) => s.showAllTracks);
  const showLabels = useAppStore((s) => s.showLabels);
  const setFrame = useAppStore((s) => s.setFrame);
  const setPreset = useAppStore((s) => s.setPreset);
  const setScaleMode = useAppStore((s) => s.setScaleMode);
  const setShowAllTracks = useAppStore((s) => s.setShowAllTracks);
  const setShowLabels = useAppStore((s) => s.setShowLabels);
  const solarView = frame === 'solar';

  return (
    <div className="scene-toolbar" role="toolbar" aria-label="场景范围与图层">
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
          className={solarView && preset === 'full' ? 'is-active' : ''}
          onClick={() => setPreset('full')}
          title="太阳系全景"
        >
          太阳系全景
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

      <span className="toolbar-sep" aria-hidden="true" />

      {solarView ? (
        <div className="scale-toggle" role="group" aria-label="距离比例">
          <button
            type="button"
            aria-pressed={scaleMode === 'compressed'}
            className={scaleMode === 'compressed' ? 'is-active' : ''}
            onClick={() => setScaleMode('compressed')}
            title="径向压缩；读数仍为真实距离"
          >
            压缩距离
          </button>
          <button
            type="button"
            aria-pressed={scaleMode === 'true'}
            className={scaleMode === 'true' ? 'is-active' : ''}
            onClick={() => setScaleMode('true')}
            title="按真实距离比例显示"
          >
            真实距离
          </button>
        </div>
      ) : (
        <span className="toolbar-chip">真实距离 · km</span>
      )}

      <span className="toolbar-sep" aria-hidden="true" />

      <button
        type="button"
        className={`layer-toggle ${showAllTracks ? 'is-on' : ''}`}
        aria-pressed={showAllTracks}
        onClick={() => setShowAllTracks(!showAllTracks)}
        title="显示全部探测器的完整轨迹"
      >
        完整轨迹
      </button>
      <button
        type="button"
        className={`layer-toggle ${showLabels ? 'is-on' : ''}`}
        aria-pressed={showLabels}
        onClick={() => setShowLabels(!showLabels)}
        title="显示或隐藏探测器名称"
      >
        标签
      </button>
    </div>
  );
}
