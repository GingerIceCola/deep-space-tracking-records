import { useEffect } from 'react';
import {
  getSunLight,
  subscribeSunLight,
  sunLightCssAngle,
  sunLightInRect,
  type SunLight,
} from '../lib/sunLight';

/**
 * Writes the Sun-driven rim position onto every chrome surface. Styles are
 * updated directly so camera movement never re-renders React.
 */
export function useSunLight(): void {
  useEffect(() => {
    const apply = (light: SunLight) => {
      const surfaces = document.querySelectorAll<HTMLElement>('.chrome-surface');
      for (const el of surfaces) {
        if (light.strength <= 0.004) {
          el.style.setProperty('--sun-light', '0');
          continue;
        }
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) {
          el.style.setProperty('--sun-light', '0');
          continue;
        }
        const local = sunLightInRect(rect, light);
        el.style.setProperty('--sun-x', `${local.x.toFixed(1)}%`);
        el.style.setProperty('--sun-y', `${local.y.toFixed(1)}%`);
        el.style.setProperty('--sun-angle', `${sunLightCssAngle(rect, light).toFixed(1)}deg`);
        el.style.setProperty('--sun-light', local.strength.toFixed(3));
      }
    };

    const unsubscribe = subscribeSunLight(apply);
    const onResize = () => apply(getSunLight());
    window.addEventListener('resize', onResize);
    return () => {
      unsubscribe();
      window.removeEventListener('resize', onResize);
    };
  }, []);
}
