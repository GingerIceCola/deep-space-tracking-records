import { Component, Suspense, lazy, type ErrorInfo, type ReactNode } from 'react';
import type { FrameKind, PresetKind, ScaleMode, SizeMode, SnapshotState } from '../lib/scene';
import type { Manifest, Snapshot } from '../lib/schema';
import type { CategoryFilter, ViewMode } from '../store/useAppStore';
import Solar2D, { type TrackMaps } from './Solar2D';

const Solar3D = lazy(() => import('./Solar3D'));

export interface MapStageProps {
  view: ViewMode;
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
  sizeMode: SizeMode;
  showAllTracks: boolean;
  showLabels: boolean;
  tracks: TrackMaps;
  onSelect: (id: string | null) => void;
  onHover: (id: string | null) => void;
  onEnterEarthMoon: () => void;
  onSwitchTo2D: () => void;
}

interface BoundaryProps {
  children: ReactNode;
  onSwitchTo2D: () => void;
}

class SceneErrorBoundary extends Component<BoundaryProps, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.warn('3D 场景渲染失败：', error, info.componentStack);
  }

  render() {
    if (this.state.failed) {
      return (
        <div className="webgl-fallback" role="alert">
          <div className="webgl-fallback-card">
            <span className="eyebrow">3D 轨道图</span>
            <h3>这台设备暂时无法渲染 3D 场景</h3>
            <p>可能是 WebGL 初始化失败或 3D 资源未能载入。2D 轨道图包含同样的数据和交互。</p>
            <button type="button" className="btn-primary" onClick={this.props.onSwitchTo2D}>
              使用 2D 轨道图
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function SceneLoading() {
  return (
    <div className="scene-loading" role="status" aria-live="polite">
      <span className="scene-loading-orbit" aria-hidden="true" />
      <span>正在载入 3D 轨道场景…</span>
    </div>
  );
}

export default function MapStage(props: MapStageProps) {
  const { view, category: _category, onSwitchTo2D, ...rest } = props;
  return (
    <div className="map-stage" data-view={view}>
      {view === '2d' ? (
        <Solar2D {...props} />
      ) : (
        <SceneErrorBoundary onSwitchTo2D={onSwitchTo2D}>
          <Suspense fallback={<SceneLoading />}>
            <Solar3D {...rest} />
          </Suspense>
        </SceneErrorBoundary>
      )}
    </div>
  );
}
