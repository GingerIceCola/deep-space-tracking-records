import { useEffect, useState } from 'react';

export interface MapSafeShift {
  /** Screen-space shift of the map content, in CSS pixels. */
  x: number;
  y: number;
}

/**
 * Keeps the map's visual center inside the part of the viewport not covered by
 * the edge panels (library on the left, inspector on the right) and the time
 * dock. On phones the panels are bottom sheets, so only the detail sheet shifts
 * the map upward. Returns 0,0 when nothing needs to be avoided.
 */
export function useMapSafeShift(enabled: boolean, desktopYScale = 1): MapSafeShift {
  const [shift, setShift] = useState<MapSafeShift>({ x: 0, y: 0 });

  useEffect(() => {
    if (!enabled) {
      setShift((prev) => (prev.x === 0 && prev.y === 0 ? prev : { x: 0, y: 0 }));
      return;
    }

    let raf = 0;
    const measure = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const panel = document.querySelector<HTMLElement>('.detail-panel');
        const panelOpen = !!panel && panel.offsetParent !== null;
        const list = document.querySelector<HTMLElement>('.mission-list.is-open');
        const listOpen = !!list && list.offsetParent !== null;
        if (!panelOpen && !listOpen) {
          setShift((prev) => (prev.x === 0 && prev.y === 0 ? prev : { x: 0, y: 0 }));
          return;
        }
        const W = window.innerWidth;
        const H = window.innerHeight;
        let next: MapSafeShift = { x: 0, y: 0 };
        if (W <= 940) {
          if (!panelOpen || !panel) {
            setShift((prev) => (prev.x === 0 && prev.y === 0 ? prev : { x: 0, y: 0 }));
            return;
          }
          const topInset = 118;
          const bottom = panel.offsetTop - 12;
          if (bottom > topInset + 140) {
            next = { x: 0, y: Math.round((topInset + bottom) / 2 - H / 2) };
          }
        } else {
          const freeLeft = listOpen && list ? list.offsetWidth : 0;
          const freeRight = panelOpen && panel ? panel.offsetLeft - 12 : W;
          if (freeRight - freeLeft > 260) {
            const timebar = document.querySelector<HTMLElement>('.timebar');
            const topInset = 64;
            const bottom = timebar ? timebar.offsetTop - 12 : H - 100;
            const y = bottom > topInset + 200 ? Math.round((topInset + bottom) / 2 - H / 2) : 0;
            next = {
              x: Math.round((freeLeft + freeRight) / 2 - W / 2),
              y: Math.round(y * desktopYScale),
            };
          }
        }
        setShift((prev) => (prev.x === next.x && prev.y === next.y ? prev : next));
      });
    };

    measure();
    const panel = document.querySelector<HTMLElement>('.detail-panel');
    const list = document.querySelector<HTMLElement>('.mission-list');
    const timebar = document.querySelector<HTMLElement>('.timebar');
    const ro = new ResizeObserver(measure);
    if (panel) ro.observe(panel);
    if (list) ro.observe(list);
    if (timebar) ro.observe(timebar);
    window.addEventListener('resize', measure);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [enabled, desktopYScale]);

  return shift;
}
