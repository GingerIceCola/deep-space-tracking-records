import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  AU_KM,
  C_KM_S,
  DAY_MS,
  EARTH_MOON_VIEW_RADIUS_KM,
  distanceKmOfAU,
  len,
  radialMap,
  sub,
  toDisplayVec,
} from '../../src/lib/astro';
import { manifestSchema, snapshotSchema, trackIndexSchema, trackSchema, type Track } from '../../src/lib/schema';
import {
  buildFrameView,
  clipTrack,
  computeSnapshot,
  filterMissions,
  fitRadiusFor,
  isProbeInSolarView,
  matchesQuery,
  recentDisplayPaths,
  SOLAR_PLANET_MAX_AU,
  snapshotMaxHelioAU,
  sortMissions,
  trackDisplaySamples,
} from '../../src/lib/scene';

const dataDir = path.resolve(process.cwd(), 'public/data');
const manifest = manifestSchema.parse(JSON.parse(fs.readFileSync(path.join(dataDir, 'manifest.json'), 'utf8')));
const snapshot = snapshotSchema.parse(JSON.parse(fs.readFileSync(path.join(dataDir, 'snapshot.json'), 'utf8')));
const w = manifest.window;
const midTime = Date.UTC(2026, 11, 24, 20, 0, 0);

function stateAt(t: number) {
  return computeSnapshot(manifest, snapshot, t);
}

describe('snapshot computation', () => {
  it('computes all probes, bodies and derived quantities at the reference epoch', () => {
    const st = stateAt(midTime);
    expect(st.probes.length).toBe(manifest.missions.length);
    expect(st.byId['perseverance'].approx).toBe(true);
    expect(st.byId['voyager-1'].approx).toBe(false);
    expect(Object.keys(st.bodies).sort()).toEqual(
      ['earth', 'jupiter', 'mars', 'mercury', 'moon', 'neptune', 'pluto', 'saturn', 'sun', 'uranus', 'venus'].sort(),
    );
    expect(st.bodies.sun.pos).toEqual([0, 0, 0]);
    const earth = st.bodies.earth!;
    expect(distanceKmOfAU(earth.pos) / AU_KM).toBeGreaterThan(0.97);
    expect(distanceKmOfAU(earth.pos) / AU_KM).toBeLessThan(1.03);

    const v1 = st.byId['voyager-1'];
    expect(v1.available).toBe(true);
    expect(v1.distSunKm / AU_KM).toBeGreaterThan(160);
    expect(v1.distSunKm / AU_KM).toBeLessThan(180);
    expect(v1.distEarthKm / AU_KM).toBeGreaterThan(160);
    expect(v1.speedKmS).toBeGreaterThan(15.5);
    expect(v1.speedKmS).toBeLessThan(18);
    expect(v1.lightTimeS).toBeCloseTo(v1.distEarthKm / C_KM_S, 6);
    expect(v1.lightTimeS / 3600).toBeGreaterThan(22);

    const lro = st.byId['lro'];
    expect(lro.distEarthKm).toBeGreaterThan(340_000);
    expect(lro.distEarthKm).toBeLessThan(420_000);
    expect(lro.speedKmS).toBeGreaterThan(25);

    const moonRel = distanceKmOfAU(sub(st.bodies.moon!.pos, earth.pos));
    expect(moonRel).toBeGreaterThan(350_000);
    expect(moonRel).toBeLessThan(410_000);
    expect(lro.geoKm).toEqual(sub(lro.pos, earth.pos).map((v) => v * AU_KM));
  });

  it('marks Hera unavailable after its published ephemeris ends, without extrapolating', () => {
    expect(stateAt(midTime).byId['hera'].available).toBe(true);
    const after = stateAt(Date.UTC(2027, 0, 20));
    expect(after.byId['hera'].available).toBe(false);
    // Other probes still cover the far edge of the 30-day window.
    expect(after.byId['voyager-1'].available).toBe(true);
    expect(after.byId['lro'].available).toBe(true);
  });

  it('handles the edges of the ephemeris window (the UI clamps time into it)', () => {
    // Outside the window there is no Earth state, so no probe state can be derived.
    const before = stateAt(w.start - 1 * DAY_MS);
    expect(before.earthPos).toBeNull();
    expect(before.probes).toHaveLength(0);
    expect(stateAt(w.start).byId['voyager-1'].available).toBe(true);
    expect(stateAt(w.end).byId['voyager-1'].available).toBe(true);
  });
});

describe('frame views', () => {
  it('compresses only the solar frame and fits the full snapshot', () => {
    const st = stateAt(midTime);
    const solarCompressed = buildFrameView(st, snapshot, 'solar', 'full', 'compressed');
    const solarTrue = buildFrameView(st, snapshot, 'solar', 'full', 'true');
    expect(solarCompressed.compressed).toBe(true);
    expect(solarTrue.compressed).toBe(false);
    // True-distance full view fits the planetary system (Pluto), not Voyager 1 at ~173 AU.
    expect(solarTrue.fitRadius).toBeCloseTo(SOLAR_PLANET_MAX_AU * 1.08, 6);
    expect(solarCompressed.fitRadius).toBeLessThan(6.3);
    expect(fitRadiusFor('solar', 'inner', 'true', snapshot)).toBeCloseTo(2.3 * 1.08, 6);
    const v1c = solarCompressed.probeDisplayById['voyager-1'];
    expect(v1c).toEqual(toDisplayVec(st.byId['voyager-1'].pos, true));
    expect(len(v1c)).toBeLessThan(solarCompressed.fitRadius);

    const v1AU = st.byId['voyager-1'].distSunKm / AU_KM;
    const plutoAU = len(st.bodies.pluto.pos);
    expect(isProbeInSolarView(v1AU, 'full', 'compressed', snapshot)).toBe(true);
    expect(isProbeInSolarView(v1AU, 'full', 'true', snapshot)).toBe(false);
    expect(isProbeInSolarView(plutoAU, 'full', 'true', snapshot)).toBe(true);
    expect(isProbeInSolarView(plutoAU, 'inner', 'true', snapshot)).toBe(false);

    const em = buildFrameView(st, snapshot, 'earthMoon', 'full', 'compressed');
    expect(em.compressed).toBe(false);
    expect(em.fitRadius).toBe(EARTH_MOON_VIEW_RADIUS_KM);
    expect(len(em.earthDisplay)).toBeLessThan(1e-6);
    const moon = em.bodies.find((b) => b.def.id === 'moon')!;
    expect(len(moon.display)).toBeGreaterThan(350_000);
    const lro = em.probeDisplayById['lro'];
    expect(len(lro)).toBeGreaterThan(350_000);
    expect(len(lro)).toBeLessThan(420_000);
    // Solar system probes are far outside the Earth–Moon view.
    expect(len(em.probeDisplayById['voyager-1'])).toBeGreaterThan(1e10);
    expect(snapshotMaxHelioAU(snapshot)).toBeGreaterThan(170);
  });
});

describe('frame-aware recent paths', () => {
  it('keeps Earth–Moon trails near the Moon by subtracting Earth at each sample time', () => {
    const st = stateAt(midTime);
    const em = buildFrameView(st, snapshot, 'earthMoon', 'full', 'true');
    const paths = recentDisplayPaths(snapshot, 'lro', 'earthMoon', false, midTime, em.probeDisplayById['lro']);
    expect(paths.past.length).toBeGreaterThan(20);
    expect(paths.future.length).toBeGreaterThan(20);
    for (const p of paths.past) {
      const r = len(p.pos);
      expect(Number.isFinite(r)).toBe(true);
      expect(r).toBeGreaterThan(340_000);
      expect(r).toBeLessThan(430_000);
    }
    for (const p of paths.future) {
      const r = len(p.pos);
      expect(r).toBeGreaterThan(340_000);
      expect(r).toBeLessThan(430_000);
    }
    expect(len(sub(paths.past[paths.past.length - 1].pos, em.probeDisplayById['lro']))).toBeLessThan(1e-6);
    expect(len(sub(paths.future[0].pos, em.probeDisplayById['lro']))).toBeLessThan(1e-6);
    // The last segment runs exactly up to "now".
    expect(paths.past[paths.past.length - 1].t).toBe(midTime);
    expect(paths.future[0].t).toBe(midTime);
    expect(paths.past[0].t).toBeGreaterThanOrEqual(w.start);
    expect(paths.future[paths.future.length - 1].t).toBeLessThanOrEqual(w.end);
  });

  it('keeps solar trails heliocentric and compressed for display', () => {
    const st = stateAt(midTime);
    const v1 = st.byId['voyager-1'];
    const solar = buildFrameView(st, snapshot, 'solar', 'full', 'compressed');
    const paths = recentDisplayPaths(snapshot, 'voyager-1', 'solar', true, midTime, solar.probeDisplayById['voyager-1']);
    // 178 samples plus the interpolated "current" point added to each half.
    expect(paths.past.length + paths.future.length).toBe(180);
    const last = paths.past[paths.past.length - 1];
    expect(last.pos).toEqual(toDisplayVec(v1.pos, true));
    expect(len(last.pos)).toBeLessThan(solar.fitRadius);
  });
});

describe('history tracks', () => {
  const index = trackIndexSchema.parse(JSON.parse(fs.readFileSync(path.join(dataDir, 'tracks/index.json'), 'utf8')));
  const v1 = trackSchema.parse(JSON.parse(fs.readFileSync(path.join(dataDir, 'tracks/voyager-1.json'), 'utf8')));

  it('clips a track to the selected time', () => {
    const pts = v1.points;
    expect(clipTrack(v1, pts[0][0] - 1)).toEqual([]);
    expect(clipTrack(v1, pts[0][0])).toHaveLength(1);
    const mid = pts[Math.floor(pts.length / 2)][0];
    const clipped = clipTrack(v1, mid);
    expect(clipped.length).toBeGreaterThan(2);
    expect(clipped[clipped.length - 1][0]).toBeLessThanOrEqual(mid);
    expect(clipTrack(v1, pts[pts.length - 1][0] + 1)).toHaveLength(pts.length);
  });

  it('converts heliocentric tracks to AU display space and geocentric tracks to km', () => {
    const samples = trackDisplaySamples(v1, 'solar', true, Number.MAX_SAFE_INTEGER);
    expect(samples).toHaveLength(v1.points.length);
    expect(len(samples[0].pos)).toBeCloseTo(radialMap(len([v1.points[0][1], v1.points[0][2], v1.points[0][3]]), true), 10);

    const geo = trackSchema.parse(JSON.parse(fs.readFileSync(path.join(dataDir, 'tracks/geo/lro.json'), 'utf8')));
    const geoSamples = trackDisplaySamples(geo, 'earthMoon', false, Number.MAX_SAFE_INTEGER);
    const endRadius = len(geoSamples[geoSamples.length - 1].pos);
    expect(endRadius).toBeGreaterThan(340_000);
    expect(endRadius).toBeLessThan(430_000);
    expect(endRadius).toBeCloseTo(Math.hypot(...geo.points[geo.points.length - 1].slice(1)), 6);
    expect(index.tracks.length).toBe(manifest.missions.length);
  });
});

describe('list filtering and sorting', () => {
  const st = stateAt(midTime);
  const missions = manifest.missions;

  it('filters by category and free-text query (case-insensitive, multi-field)', () => {
    const moonIds = missions
      .filter((m) => m.category === 'moon')
      .map((m) => m.id)
      .sort();
    const marsCount = missions.filter((m) => m.category === 'mars').length;
    expect(filterMissions(missions, 'moon', '').map((m) => m.id).sort()).toEqual(moonIds);
    expect(filterMissions(missions, 'mars', '').length).toBe(marsCount);
    expect(matchesQuery(missions[0], '')).toBe(true);
    expect(filterMissions(missions, 'all', '旅行者').map((m) => m.id).sort()).toEqual(['voyager-1', 'voyager-2']);
    expect(filterMissions(missions, 'all', 'ESA').every((m) => /ESA/i.test(`${m.agency} ${m.nameEn}`))).toBe(true);
    expect(filterMissions(missions, 'moon', 'John').length).toBe(0);
  });

  it('sorts by Earth distance, name, or launch date', () => {
    const byDistance = sortMissions(missions, st.byId, 'distance');
    const dists = byDistance.map((m) => (st.byId[m.id].available ? st.byId[m.id].distEarthKm : Infinity));
    for (let i = 1; i < dists.length; i++) expect(dists[i]).toBeGreaterThanOrEqual(dists[i - 1]);
    // Lunar probes (orbiting or on the surface, ephemeris or approximate) are the closest at the reference epoch.
    expect(byDistance.slice(0, 5).every((m) => st.byId[m.id].distEarthKm < 420_000)).toBe(true);

    const byLaunch = sortMissions(missions, st.byId, 'launch');
    for (let i = 1; i < byLaunch.length; i++) {
      expect(byLaunch[i - 1].launchDate >= byLaunch[i].launchDate).toBe(true);
    }
    const byName = sortMissions(missions, st.byId, 'name');
    expect(byName.length).toBe(missions.length);

    // At a time when Hera has no ephemeris, it sorts last by distance.
    const later = stateAt(Date.UTC(2027, 0, 20));
    const listLater = sortMissions(missions, later.byId, 'distance');
    expect(listLater[listLater.length - 1].id).toBe('hera');
  });
});

// keep TS aware that Track is the shape being exercised
const _trackTypeCheck: Track['points'][number] = [0, 0, 0, 0];
void _trackTypeCheck;
