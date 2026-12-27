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
