/**
 * Screen-space decluttering for probe markers. Points within `radius` of a
 * cluster's centroid join that cluster; locked points (selected / hovered /
 * focused) always stay on their own so their labels and click targets survive.
 */
export interface ClusterPoint {
  id: string;
  x: number;
  y: number;
  /** Higher priority seeds a cluster and is visited first. */
  priority?: number;
  locked?: boolean;
}

export interface ScreenCluster {
  ids: string[];
  x: number;
  y: number;
  locked: boolean;
}

export function clusterScreenPoints(points: ClusterPoint[], radius: number): ScreenCluster[] {
  const sorted = [...points].sort((a, b) => {
    const lockDiff = (b.locked ? 1 : 0) - (a.locked ? 1 : 0);
    if (lockDiff !== 0) return lockDiff;
    const pDiff = (b.priority ?? 0) - (a.priority ?? 0);
    if (pDiff !== 0) return pDiff;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });

  const clusters: Array<{
    ids: string[];
    x: number;
    y: number;
    locked: boolean;
    sx: number;
    sy: number;
  }> = [];
  const r2 = radius * radius;

  for (const p of sorted) {
    if (p.locked) {
      clusters.push({ ids: [p.id], x: p.x, y: p.y, locked: true, sx: p.x, sy: p.y });
      continue;
    }
    let best: (typeof clusters)[number] | null = null;
    let bestD = r2;
    for (const c of clusters) {
      if (c.locked) continue;
      const dx = c.x - p.x;
      const dy = c.y - p.y;
      const d = dx * dx + dy * dy;
      if (d <= bestD) {
        bestD = d;
        best = c;
      }
    }
    if (best) {
      best.ids.push(p.id);
      best.sx += p.x;
      best.sy += p.y;
      best.x = best.sx / best.ids.length;
      best.y = best.sy / best.ids.length;
    } else {
      clusters.push({ ids: [p.id], x: p.x, y: p.y, locked: false, sx: p.x, sy: p.y });
    }
  }

  // Centroid drift can leave two young clusters closer than the radius; fold
  // them together so badges never stack on top of each other.
  let merged = true;
  while (merged) {
    merged = false;
    outer: for (let i = 0; i < clusters.length; i++) {
      const a = clusters[i];
      if (a.locked) continue;
      for (let j = i + 1; j < clusters.length; j++) {
        const b = clusters[j];
        if (b.locked) continue;
        if (Math.hypot(a.x - b.x, a.y - b.y) > radius * 0.92) continue;
        a.ids.push(...b.ids);
        a.sx += b.sx;
        a.sy += b.sy;
        a.x = a.sx / a.ids.length;
        a.y = a.sy / a.ids.length;
        clusters.splice(j, 1);
        merged = true;
        break outer;
      }
    }
  }

  return clusters.map(({ ids, x, y, locked }) => ({ ids, x, y, locked }));
}

export interface ClusterBadgeBody {
  id?: string;
  x: number;
  y: number;
  r: number;
}

/**
 * Moves cluster badges that sit on top of planet discs a short distance
 * outward, picking an angle that stays clear of other badges and bodies so
 * both the planet globe and the probe badge remain clickable.
 */
export function placeClusterBadges<T extends { ids: string[]; x: number; y: number }>(
  clusters: T[],
  bodies: ClusterBadgeBody[],
  separation = 48,
  badgeRadius = 22,
  clearance = 2,
): T[] {
  const placed: Array<{ x: number; y: number }> = [];
  const sun = bodies.find((b) => b.id === 'sun');
  const out: T[] = [];
  for (const c of clusters) {
    const near = bodies.find(
      (b) => Math.hypot(b.x - c.x, b.y - c.y) < Math.max(b.r, 3) + badgeRadius + clearance,
    );
    const candidates: Array<{ x: number; y: number }> = [];
    if (near) {
      const radius = Math.max(near.r, 3);
      const reach = radius + badgeRadius + 8;
      let base = Math.atan2(c.y - near.y, c.x - near.x);
      if (Math.hypot(c.x - near.x, c.y - near.y) < 0.5) {
        base = sun && sun !== near ? Math.atan2(near.y - sun.y, near.x - sun.x) : -Math.PI * 0.75;
      }
      for (const reachAdd of [0, 10, 20]) {
        for (let k = 0; k < 16; k++) {
          const side = k === 0 ? 0 : k % 2 === 1 ? 1 : -1;
          const step = Math.ceil(k / 2) * (Math.PI / 8);
          const a = base + side * step;
          candidates.push({
            x: near.x + Math.cos(a) * (reach + reachAdd),
            y: near.y + Math.sin(a) * (reach + reachAdd),
          });
        }
      }
    } else {
      candidates.push({ x: c.x, y: c.y });
      for (const ring of [separation, separation * 1.6]) {
        for (let k = 0; k < 12; k++) {
          const a = (k / 12) * Math.PI * 2;
          candidates.push({ x: c.x + Math.cos(a) * ring, y: c.y + Math.sin(a) * ring });
        }
      }
    }
    const valid = (p: { x: number; y: number }) =>
      placed.every((q) => Math.hypot(q.x - p.x, q.y - p.y) >= separation) &&
      bodies.every(
        (b) => Math.hypot(b.x - p.x, b.y - p.y) >= Math.max(b.r, 3) + badgeRadius + clearance,
      );
    const pos = candidates.find(valid) ?? candidates[0];
    placed.push(pos);
    out.push({ ...c, x: pos.x, y: pos.y });
  }
  return out;
}
