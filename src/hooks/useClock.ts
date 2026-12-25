import { useEffect } from 'react';
import { clamp } from '../lib/astro';
import type { CatalogWindow } from '../lib/schema';
import { useAppStore } from '../store/useAppStore';

const DAY_MS = 86_400_000;

/**
 * One clock for the whole app:
 *  - live mode keeps `time` in step with the real clock (updates about once per second)
 *  - playback advances simulated time at `playSpeed` days per real second
 *
 * requestAnimationFrame drives smooth playback; a low-frequency interval keeps
 * time moving when rAF is paused (background tabs / embedded previews).
 */
export function useClock(windowRange: CatalogWindow | null): void {
  useEffect(() => {
    if (!windowRange) return;
    let raf = 0;
    let timer = 0;
    let last = performance.now();
    let acc = 0;
    let stopped = false;

    const step = (nowPerf: number) => {
      if (stopped) return;
      const dt = Math.min(1, Math.max(0, (nowPerf - last) / 1000));
      last = nowPerf;
      acc += dt;
      if (acc < 0.06) return;
      const delta = acc;
      acc = 0;
      const s = useAppStore.getState();
      if (s.playing) {
        const cur = clamp(s.time, windowRange.start, windowRange.end);
        const next = cur + delta * s.playSpeed * DAY_MS;
        if (next >= windowRange.end) {
          useAppStore.setState({ time: windowRange.end, isLive: false, playing: false });
        } else {
          useAppStore.setState({ time: next, isLive: false });
        }
      } else if (s.isLive) {
        const now = Date.now();
        if (Math.abs(now - s.time) > 900) useAppStore.setState({ time: now });
      }
    };

    const tick = (t: number) => {
      raf = requestAnimationFrame(tick);
      step(t);
    };
    raf = requestAnimationFrame(tick);
    timer = window.setInterval(() => step(performance.now()), 200);
    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      window.clearInterval(timer);
    };
  }, [windowRange]);
}

/** Store time clamped to the available ephemeris window. */
export function useEffectiveTime(windowRange: CatalogWindow): number {
  const time = useAppStore((s) => s.time);
  return clamp(time, windowRange.start, windowRange.end);
}
