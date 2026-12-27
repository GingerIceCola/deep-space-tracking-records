import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  OFF_SUN_LIGHT,
  getSunLight,
  publishSunLight,
  subscribeSunLight,
  sunLightCssAngle,
  sunLightFromViewport,
  sunLightInRect,
} from '../../src/lib/sunLight';

describe('sunLightFromViewport', () => {
  it('is strongest when the Sun is comfortably inside the viewport', () => {
    const light = sunLightFromViewport(720, 450, 1440, 900);
    expect(light.x).toBe(720);
    expect(light.y).toBe(450);
    expect(light.strength).toBeCloseTo(0.95, 5);
  });

  it('is off when the Sun is outside the viewport or not visible', () => {
    expect(sunLightFromViewport(-20, 450, 1440, 900).strength).toBe(0);
    expect(sunLightFromViewport(1500, 450, 1440, 900).strength).toBe(0);
    expect(sunLightFromViewport(720, 450, 1440, 900, false)).toEqual(OFF_SUN_LIGHT);
  });

  it('fades as the Sun approaches an edge', () => {
    const fade = 900 * 0.14;
    const nearEdge = sunLightFromViewport(fade * 0.35, 450, 1440, 900);
    const inside = sunLightFromViewport(fade, 450, 1440, 900);
    expect(nearEdge.strength).toBeGreaterThan(0);
    expect(nearEdge.strength).toBeLessThan(inside.strength);
    expect(inside.strength).toBeCloseTo(0.95, 5);
  });

  it('rejects non-finite input and zero-sized viewports', () => {
    expect(sunLightFromViewport(Number.NaN, 10, 1440, 900).strength).toBe(0);
    expect(sunLightFromViewport(10, 10, 0, 900).strength).toBe(0);
  });
});

describe('sunLightInRect', () => {
  const rect = { left: 100, top: 50, width: 400, height: 200 };

  it('clamps the Sun to the nearest edge in percent coordinates', () => {
    expect(sunLightInRect(rect, { x: 0, y: 0, strength: 1 })).toEqual({ x: 0, y: 0, strength: 1 });
    expect(sunLightInRect(rect, { x: 900, y: 900, strength: 1 })).toEqual({ x: 100, y: 100, strength: 1 });
    expect(sunLightInRect(rect, { x: 300, y: 150, strength: 0.8 })).toEqual({ x: 50, y: 50, strength: 0.8 });
  });

  it('is dark for zero-sized elements', () => {
    expect(sunLightInRect({ left: 0, top: 0, width: 0, height: 10 }, { x: 5, y: 5, strength: 1 }).strength).toBe(0);
  });
});

describe('sunLightCssAngle', () => {
  const rect = { left: 100, top: 50, width: 400, height: 200 };

  it('points the gradient start at the Sun-facing side', () => {
    const center = { x: 300, y: 150, strength: 1 };
    expect(sunLightCssAngle(rect, { ...center, x: 600 })).toBeCloseTo(270, 6); // Sun right → bright right edge
    expect(sunLightCssAngle(rect, { ...center, y: 0 })).toBeCloseTo(180, 6); // Sun above → bright top edge
    expect(sunLightCssAngle(rect, { ...center, y: 400 })).toBeCloseTo(0, 6); // Sun below → bright bottom edge
    expect(sunLightCssAngle(rect, { ...center, x: 0 })).toBeCloseTo(90, 6); // Sun left → bright left edge
  });

  it('falls back to a top highlight when the Sun is exactly at the centre', () => {
    expect(sunLightCssAngle(rect, { x: 300, y: 150, strength: 1 })).toBe(180);
  });
});

describe('publishSunLight', () => {
  beforeEach(() => publishSunLight(null));

  it('ignores identical signals and treats invisible light as off', () => {
    const listener = vi.fn();
    const unsubscribe = subscribeSunLight(listener);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenLastCalledWith(OFF_SUN_LIGHT);

    publishSunLight({ x: 100.1, y: 50.1, strength: 0.8 });
    publishSunLight({ x: 100.2, y: 50, strength: 0.8 });
    expect(listener).toHaveBeenCalledTimes(2);
    expect(getSunLight().x).toBe(100);

    publishSunLight({ x: 900, y: 400, strength: 0 });
    expect(getSunLight()).toEqual(OFF_SUN_LIGHT);
    unsubscribe();
  });
});
