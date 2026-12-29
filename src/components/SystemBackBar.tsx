import { useEffect } from 'react';
import { BODY_MAP } from '../lib/bodies';
import { SATELLITE_BY_ID } from '../lib/satellites';
import { useAppStore } from '../store/useAppStore';

/**
 * Apple-style one-level back control for the star-map drill-down:
 * "‹ 火星" returns to the parent level while the current title sits beside it.
 */
export default function SystemBackBar() {
  const frame = useAppStore((s) => s.frame);
  const systemId = useAppStore((s) => s.systemId);
  const moonId = useAppStore((s) => s.moonId);
  const inspecting = useAppStore((s) => s.inspecting);
  const exitMoon = useAppStore((s) => s.exitMoon);
  const exitSystem = useAppStore((s) => s.exitSystem);
  const moon = moonId ? SATELLITE_BY_ID[moonId] : null;
  const active = Boolean(moon || systemId || frame === 'earthMoon');

  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const t = e.target as HTMLElement | null;
      if (
        t &&
        (t.tagName === 'INPUT' ||
          t.tagName === 'TEXTAREA' ||
          t.tagName === 'SELECT' ||
          t.isContentEditable)
      ) {
        return;
      }
      const s = useAppStore.getState();
      if (s.aboutOpen || s.listOpen || s.inspecting) return;
      if (s.moonId) s.exitMoon();
      else if (s.systemId || s.frame === 'earthMoon') s.exitSystem();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [active]);

  if (!active || inspecting) return null;

  let parentLabel = '太阳系';
  let title = '地月系';
  let onBack = exitSystem;
  if (moon) {
    parentLabel =
      moon.parentId === 'earth'
        ? '地月系'
        : BODY_MAP[moon.parentId]?.nameZh ?? moon.parentId;
    title = moon.nameZh;
    onBack = exitMoon;
  } else if (systemId) {
    title = BODY_MAP[systemId]?.nameZh ?? systemId;
    onBack = exitSystem;
  }

  return (
    <nav className="system-nav chrome-surface" aria-label="行星系导航">
      <button type="button" className="system-back" onClick={onBack} aria-label={`返回${parentLabel}`}>
        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
          <path
            d="M10 3.5L5.5 8l4.5 4.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        <span>{parentLabel}</span>
      </button>
      <span className="system-nav-divider" aria-hidden="true" />
      <span className="system-nav-title" aria-current="page">
        {title}
      </span>
    </nav>
  );
}
