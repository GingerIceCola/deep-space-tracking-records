import { describe, expect, it } from 'vitest';
import { clusterScreenPoints } from '../../src/lib/cluster';

describe('clusterScreenPoints', () => {
  it('merges nearby points and keeps the centroid', () => {
    const out = clusterScreenPoints(
      [
        { id: 'a', x: 100, y: 100 },
        { id: 'b', x: 112, y: 100 },
        { id: 'c', x: 400, y: 300 },
      ],
      24,
    );
    expect(out).toHaveLength(2);
    const merged = out.find((c) => c.ids.length === 2)!;
    expect([...merged.ids].sort()).toEqual(['a', 'b']);
    expect(merged.x).toBeCloseTo(106, 6);
    expect(merged.y).toBe(100);
  });

  it('never merges a locked point into a cluster', () => {
    const out = clusterScreenPoints(
      [
        { id: 'a', x: 100, y: 100 },
        { id: 'b', x: 104, y: 100 },
        { id: 'sel', x: 101, y: 100, locked: true },
      ],
      30,
    );
    const locked = out.find((c) => c.locked)!;
    expect(locked.ids).toEqual(['sel']);
    const other = out.find((c) => c.ids.includes('a'))!;
    expect(other.ids.sort()).toEqual(['a', 'b']);
  });

  it('splits points that are farther apart than the radius', () => {
    const out = clusterScreenPoints(
      [
        { id: 'a', x: 0, y: 0 },
        { id: 'b', x: 40, y: 0 },
      ],
      20,
    );
    expect(out).toHaveLength(2);
    expect(out.every((c) => c.ids.length === 1)).toBe(true);
  });

  it('is deterministic regardless of input order', () => {
    const points = [
      { id: 'z', x: 10, y: 10 },
      { id: 'a', x: 16, y: 10 },
      { id: 'm', x: 100, y: 100 },
    ];
    const a = clusterScreenPoints(points, 20);
    const b = clusterScreenPoints([...points].reverse(), 20);
    expect(b).toEqual(a);
  });
});
