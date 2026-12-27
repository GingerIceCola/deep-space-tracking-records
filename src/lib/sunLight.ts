export interface SunLight {
  /** Sun position in viewport CSS pixels. */
  x: number;
  y: number;
  /** 0 = no visible sun, 1 = fully lit rim. */
  strength: number;
}

export interface RectLike {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface LocalSunLight {
  /** Position inside the element, in percent. */
  x: number;
  y: number;
  strength: number;
}

export const OFF_SUN_LIGHT: SunLight = Object.freeze({ x: 0, y: 0, strength: 0 });
const MAX_STRENGTH = 0.95;

type Listener = (light: SunLight) => void;

let current: SunLight = OFF_SUN_LIGHT;
const listeners = new Set<Listener>();

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

/**
 * Turn the Sun's viewport position into a soft light signal. The rim is full
 * strength once the Sun is comfortably inside the viewport, fades over a
 * margin near the edges, and is off when there is no visible Sun.
 */
export function sunLightFromViewport(
  x: number,
  y: number,
  width: number,
  height: number,
  visible = true,
): SunLight {
  if (!visible || !Number.isFinite(x) || !Number.isFinite(y) || width <= 0 || height <= 0) {
    return OFF_SUN_LIGHT;
  }
  const clampedX = clamp(x, 0, width);
  const clampedY = clamp(y, 0, height);
  const edgeDistance = Math.min(x, width - x, y, height - y);
  if (edgeDistance <= 0) return { x: clampedX, y: clampedY, strength: 0 };

  const fade = Math.max(24, Math.min(width, height) * 0.14);
  const t = clamp(edgeDistance / fade, 0, 1);
  const eased = t * t * (3 - 2 * t);
  return { x: clampedX, y: clampedY, strength: eased * MAX_STRENGTH };
}

/** Where the Sun sits inside one chrome element, clamped to its bounds. */
export function sunLightInRect(rect: RectLike, light: SunLight): LocalSunLight {
  if (rect.width <= 0 || rect.height <= 0) return { x: 50, y: 0, strength: 0 };
  return {
    x: clamp(((light.x - rect.left) / rect.width) * 100, 0, 100),
    y: clamp(((light.y - rect.top) / rect.height) * 100, 0, 100),
    strength: light.strength,
  };
}

/** CSS gradient angle whose bright end faces the Sun (0deg = to top). */
export function sunLightCssAngle(rect: RectLike, light: SunLight): number {
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const dx = light.x - cx;
  const dy = light.y - cy;
  if (Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6) return 180;
  const deg = (Math.atan2(-dx, dy) * 180) / Math.PI;
  return ((deg % 360) + 360) % 360;
}

function quantize(light: SunLight): SunLight {
  if (light.strength <= 0.004) return OFF_SUN_LIGHT;
  return {
    x: Math.round(light.x * 2) / 2,
    y: Math.round(light.y * 2) / 2,
    strength: Math.round(light.strength * 500) / 500,
  };
}

export function sameSunLight(a: SunLight, b: SunLight): boolean {
  return a.x === b.x && a.y === b.y && a.strength === b.strength;
}

/** Publish the latest Sun signal. Identical values are ignored. */
export function publishSunLight(next: SunLight | null): void {
  const value = next ? quantize(next) : OFF_SUN_LIGHT;
  if (sameSunLight(value, current)) return;
  current = value;
  for (const listener of listeners) listener(current);
}

export function getSunLight(): SunLight {
  return current;
}

export function subscribeSunLight(listener: Listener): () => void {
  listeners.add(listener);
  listener(current);
  return () => {
    listeners.delete(listener);
  };
}
