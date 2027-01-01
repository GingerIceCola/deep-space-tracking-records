import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { AU_KM } from '../../src/lib/astro';
import { BODY_VISUALS } from '../../src/lib/bodyVisuals';
import { formatLatLon, formatOdometer } from '../../src/lib/format';
import { resolveMissionRoute } from '../../src/lib/missionRoute';
import { probeModelFor, probeModelForOrbit } from '../../src/lib/probeModels';
import { computeSnapshot, type SnapshotState } from '../../src/lib/scene';
import {
  localTrackIndexSchema,
  localTrackSchema,
  manifestSchema,
  snapshotSchema,
  type LocalTrack,
} from '../../src/lib/schema';
import {
  SURFACE_SITES,
  primaryAsset,
  siteForMission,
  siteMapPosition,
  sitesForBody,
  surfaceAssetForMission,
} from '../../src/lib/surfaceSites';
import {
  MIN_VISUAL_ORBIT_RADII,
  SYSTEM_CAPTURE_RADIUS_KM,
  buildPlanetSystemProbes,
  inPlanetSystem,
  localTrackPositionKm,
  systemForProbe,
} from '../../src/lib/systemProbes';

const dataDir = path.resolve(process.cwd(), 'public/data');
const manifest = manifestSchema.parse(JSON.parse(fs.readFileSync(path.join(dataDir, 'manifest.json'), 'utf8')));
const snapshot = snapshotSchema.parse(JSON.parse(fs.readFileSync(path.join(dataDir, 'snapshot.json'), 'utf8')));
const midWindow = manifest.window.start + 14 * 86_400_000;
const state: SnapshotState = computeSnapshot(manifest, snapshot, midWindow);
const localIndex = localTrackIndexSchema.parse(
  JSON.parse(fs.readFileSync(path.join(dataDir, 'tracks/local/index.json'), 'utf8')),
);
const localTracks: Record<string, LocalTrack | undefined> = {};
for (const entry of localIndex.tracks) {
  localTracks[entry.id] = localTrackSchema.parse(
    JSON.parse(fs.readFileSync(path.join(dataDir, 'tracks/local', `${entry.id}.json`), 'utf8')),
  );
}

function distanceKm(a: [number, number, number], b: [number, number, number]): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) * AU_KM;
}

describe('surface site registry', () => {
  it('covers the five active surface assets across four landing sites', () => {
    expect(SURFACE_SITES).toHaveLength(4);
    const assets = SURFACE_SITES.flatMap((s) => s.assets);
    expect(assets).toHaveLength(5);
    expect(assets.map((a) => a.missionId).sort()).toEqual(
      ['change-3', 'change-4', 'curiosity', 'perseverance', 'yutu-2'].sort(),
    );
    for (const id of ['change-3', 'change-4', 'curiosity', 'perseverance', 'yutu-2']) {
      expect(manifest.missions.some((m) => m.id === id && m.status === 'surface')).toBe(true);
      expect(surfaceAssetForMission(id)).not.toBeNull();
    }
    expect(sitesForBody('mars').map((s) => s.id)).toEqual(['mars-gale', 'mars-jezero']);
    expect(sitesForBody('moon').map((s) => s.id)).toEqual(['moon-imbrium', 'moon-von-karman']);
  });

  it('stores valid coordinates, dated odometers for rovers, and scenes only for the Mars rovers', () => {
    for (const site of SURFACE_SITES) {
      expect(site.latDeg).toBeGreaterThanOrEqual(-90);
      expect(site.latDeg).toBeLessThanOrEqual(90);
      expect(site.lonDeg).toBeGreaterThan(-180);
      expect(site.lonDeg).toBeLessThanOrEqual(180);
      expect(site.landingDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(site.sources.length).toBeGreaterThanOrEqual(1);
      for (const asset of site.assets) {
        if (asset.kind === 'rover') {
          expect(asset.odometer, `${asset.missionId} odometer`).toBeDefined();
          expect(asset.odometer!.km).toBeGreaterThan(0);
          expect(asset.odometer!.asOf).toBeTruthy();
          expect(asset.odometer!.sourceUrl).toMatch(/^https:\/\//);
        } else {
          expect(asset.odometer, `${asset.missionId} lander odometer`).toBeUndefined();
          expect(asset.scene).toBeUndefined();
        }
      }
    }
    expect(surfaceAssetForMission('curiosity')?.asset.scene).toBe('gale');
    expect(surfaceAssetForMission('perseverance')?.asset.scene).toBe('jezero');
    expect(surfaceAssetForMission('curiosity')?.asset.odometer?.km).toBe(38.07);
    expect(surfaceAssetForMission('perseverance')?.asset.odometer?.km).toBe(45.22);
    expect(surfaceAssetForMission('curiosity')?.asset.odometer?.asOf).toBe('2026-10-11');
    expect(surfaceAssetForMission('yutu-2')?.asset.odometer?.km).toBe(1.69);
    expect(surfaceAssetForMission('yutu-2')?.asset.scene).toBeUndefined();
    expect(primaryAsset(siteForMission('change-4')!).missionId).toBe('change-4');
  });

  it('converts east-positive longitudes to equirectangular map positions', () => {
    const vonKarman = siteForMission('change-4')!;
    const p = siteMapPosition(vonKarman);
    expect(p.u).toBeGreaterThan(0.99);
    expect(p.v).toBeGreaterThan(0.74);
    const gale = siteMapPosition(siteForMission('curiosity')!);
    expect(gale.u).toBeCloseTo((137.4417 + 180) / 360, 5);
    expect(gale.v).toBeCloseTo((90 + 4.5895) / 180, 5);
    const west = siteMapPosition(siteForMission('change-3')!);
    expect(west.u).toBeCloseTo((-19.5014 + 180) / 360, 4);
    expect(siteMapPosition({ latDeg: 0, lonDeg: 180 }).u).toBeCloseTo(0, 6);
  });

  it('formats coordinates and odometers consistently', () => {
    expect(formatLatLon(-4.5895, 137.4417)).toBe('4.59°S · 137.44°E');
    expect(formatLatLon(44.126, -19.5014)).toBe('44.13°N · 19.50°W');
    expect(formatOdometer(38.07)).toBe('38.07 km');
    expect(formatOdometer(1.69)).toBe('1.69 km');
  });
});

describe('probe system membership', () => {
  it('has a capture radius for every enterable planetary system', () => {
    expect(SYSTEM_CAPTURE_RADIUS_KM.earth).toBe(560_000);
    expect(SYSTEM_CAPTURE_RADIUS_KM.mars).toBeGreaterThan(SYSTEM_CAPTURE_RADIUS_KM.earth);
    expect(SYSTEM_CAPTURE_RADIUS_KM.jupiter).toBeGreaterThan(SYSTEM_CAPTURE_RADIUS_KM.mars);
  });

  it('routes currently orbiting probes to their actual planetary system', () => {
    expect(systemForProbe('mro', state)).toBe('mars');
    expect(systemForProbe('mars-express', state)).toBe('mars');
    expect(systemForProbe('juno', state)).toBe('jupiter');
    expect(systemForProbe('lro', state)).toBe('earth');
    expect(systemForProbe('bepicolombo', state)).toBe('mercury');
    // Interplanetary cruisers and Sun–Earth L1/L2 observatories stay in the solar overview.
    expect(systemForProbe('juice', state)).toBeNull();
    expect(systemForProbe('europa-clipper', state)).toBeNull();
    expect(systemForProbe('jwst', state)).toBeNull();
    expect(systemForProbe('voyager-1', state)).toBeNull();
  });

  it('routes surface mission ids to their landing body, never to a random flyby', () => {
    expect(systemForProbe('curiosity', state)).toBe('mars');
    expect(systemForProbe('perseverance', state)).toBe('mars');
    expect(systemForProbe('change-3', state)).toBe('earth');
    expect(systemForProbe('change-4', state)).toBe('earth');
    expect(systemForProbe('yutu-2', state)).toBe('earth');
  });

  it('marks probes that have strayed outside their capture radius as not in-system', () => {
    const marsRadius = SYSTEM_CAPTURE_RADIUS_KM.mars;
    const mro = state.byId.mro;
    const mars = state.bodies.mars.pos;
    expect(distanceKm(mro.pos, mars)).toBeLessThan(marsRadius);
    expect(inPlanetSystem('mro', state, 'mars')).toBe(true);
    expect(inPlanetSystem('juice', state, 'jupiter')).toBe(false);
    expect(inPlanetSystem('mro', state, 'jupiter')).toBe(false);
  });
});

describe('planet-centric probe layout', () => {
  it('lists only the probes currently inside Mars and excludes surface assets', () => {
    const layout = buildPlanetSystemProbes('mars', state, snapshot, midWindow, 'visual');
    const ids = layout.probes.map((p) => p.id).sort();
    expect(ids).toEqual(expect.arrayContaining(['mro', 'mars-express', 'tgo', 'emm', 'tianwen-1']));
    expect(ids).not.toContain('curiosity');
    expect(ids).not.toContain('perseverance');
    expect(ids).not.toContain('juice');
    expect(layout.fitRadius).toBeGreaterThanOrEqual(2.4);
    for (const probe of layout.probes) {
      expect(probe.pos2.every(Number.isFinite)).toBe(true);
      expect(probe.pos3.every(Number.isFinite)).toBe(true);
      expect(probe.past2.length + probe.future2.length).toBeGreaterThan(0);
      expect(probe.past3.length + probe.future3.length).toBeGreaterThan(0);
      expect(Math.hypot(...probe.pos2)).toBeGreaterThan(1);
      expect(Math.hypot(...probe.pos3)).toBeGreaterThan(1);
    }
  });

  it('finds Juno at Jupiter and no cruise-stage Jupiter missions yet', () => {
    const jupiter = buildPlanetSystemProbes('jupiter', state, snapshot, midWindow, 'visual');
    expect(jupiter.probes.map((p) => p.id)).toEqual(['juno']);
    expect(jupiter.fitRadius).toBeGreaterThan(3);
  });

  it('keeps deterministic arcs split around the selected time and stable fit over ticks', () => {
    const a = buildPlanetSystemProbes('mars', state, snapshot, midWindow, 'visual');
    const b = buildPlanetSystemProbes('mars', state, snapshot, midWindow + 6 * 3_600_000, 'visual');
    expect(a.probes.map((p) => p.id)).toEqual(b.probes.map((p) => p.id));
    expect(a.fitRadius).toBeCloseTo(b.fitRadius, 6);
    const mroA = a.probes.find((p) => p.id === 'mro')!;
    const mroB = b.probes.find((p) => p.id === 'mro')!;
    expect(mroA.past2.length + mroA.future2.length).toBeGreaterThan(10);
    expect(
      Math.abs(mroA.past2.length + mroA.future2.length - (mroB.past2.length + mroB.future2.length)),
    ).toBeLessThanOrEqual(2);
  });
});

describe('fine planet-centred local tracks', () => {
  it('ships local tracks for the short-period Mars, Mercury and Jupiter orbiters', () => {
    expect(localIndex.tracks.map((t) => t.id).sort()).toEqual(
      ['bepicolombo', 'emm', 'juno', 'mars-express', 'mro', 'tgo', 'tianwen-1'].sort(),
    );
    for (const entry of localIndex.tracks) {
      expect(entry.start).toBe(manifest.window.start);
      expect(entry.end).toBe(manifest.window.end);
      expect(entry.center).toBe(
        entry.id === 'bepicolombo' ? 'mercury' : entry.id === 'juno' ? 'jupiter' : 'mars',
      );
      expect(entry.periodSec, `${entry.id} periodSec`).toBeGreaterThan(0);
      expect(localTracks[entry.id]!.periodSec).toBe(entry.periodSec);
      if (entry.id === 'tianwen-1') expect(entry.approx).toBe(true);
      else expect(entry.approx).toBeUndefined();
    }
  });

  it('keeps the 6h snapshot nodes exact and interpolates between them', () => {
    const track = localTracks.mro!;
    const probe = snapshot.probes.mro;
    const body = snapshot.bodies.mars;
    for (const gi of [0, 60, 120, 177]) {
      const t = snapshot.times[gi];
      const pos = localTrackPositionKm(track, t);
      const po = (gi - probe.startIndex) * 6;
      const bo = (gi - body.startIndex) * 6;
      const rel = [
        (probe.states[po] - body.states[bo]) * AU_KM,
        (probe.states[po + 1] - body.states[bo + 1]) * AU_KM,
        (probe.states[po + 2] - body.states[bo + 2]) * AU_KM,
      ];
      expect(Math.hypot(pos[0] - rel[0], pos[1] - rel[1], pos[2] - rel[2])).toBeLessThan(1);
    }
    // Linear interpolation between 5-minute samples stays on the orbit, well above the surface.
    const mid = localTrackPositionKm(track, snapshot.times[100] + 150_000);
    expect(Math.hypot(...mid)).toBeGreaterThan(BODY_VISUALS.mars.radiusKm * 1.03);
  });

  it('replaces the 6h snapshot arcs with true-shape local orbits for Mars probes', () => {
    const layout = buildPlanetSystemProbes('mars', state, snapshot, midWindow, 'visual', localTracks);
    const radiusKm = BODY_VISUALS.mars.radiusKm;

    const mro = layout.probes.find((p) => p.id === 'mro')!;
    const mroTrack = localTracks.mro!;
    const mroCur = localTrackPositionKm(mroTrack, midWindow);
    // Local short-period orbit keeps its ellipse but is lifted to a readable radius.
    const mroRatio = Math.hypot(...mroCur) / radiusKm;
    expect(Math.hypot(...mro.pos3)).toBeCloseTo(Math.max(MIN_VISUAL_ORBIT_RADII, mroRatio), 5);
    // Only one clean orbit is drawn instead of all ~540 laps of the 43-day track.
    const mroPoints = mro.past3.length + mro.future3.length;
    expect(mroPoints).toBeGreaterThan(10);
    expect(mroPoints).toBeLessThan(200);
    expect(mroPoints).toBeLessThan(mroTrack.points.length / 10);
    // Every arc vertex is outside the planet (the old 6h chords cut through it).
    for (const p of [...mro.past3, ...mro.future3]) {
      expect(Math.hypot(p[0], p[1], p[2])).toBeGreaterThan(1);
    }

    const mex = layout.probes.find((p) => p.id === 'mars-express')!;
    const mexPoints = mex.past3.length + mex.future3.length;
    expect(mexPoints).toBeGreaterThan(10);
    expect(mexPoints).toBeLessThan(500);
    for (const p of [...mex.past3, ...mex.future3]) {
      expect(Math.hypot(p[0], p[1], p[2])).toBeGreaterThan(1);
    }

    // Far-orbit EMM (apogee > 8 planet radii) keeps square-root radial compression
    // even at orbital phases where its instantaneous radius dips below 8 R_Mars.
    const emm = layout.probes.find((p) => p.id === 'emm')!;
    const emmTrack = localTracks.emm!;
    const emmCur = localTrackPositionKm(emmTrack, midWindow);
    const emmRatio = Math.hypot(...emmCur) / radiusKm;
    const emmMaxRatio = emmTrack.points.reduce(
      (max, p) => Math.max(max, Math.hypot(p[1], p[2], p[3]) / radiusKm),
      0,
    );
    expect(emmMaxRatio).toBeGreaterThan(8);
    expect(Math.hypot(...emm.pos3)).toBeCloseTo(Math.sqrt(emmRatio), 5);
  });

  it('keeps BepiColombo on real, non-intersecting ellipses around Mercury across the window', () => {
    const layout = buildPlanetSystemProbes('mercury', state, snapshot, midWindow, 'visual', localTracks);
    const bepi = layout.probes.find((p) => p.id === 'bepicolombo')!;
    const track = localTracks.bepicolombo!;
    const bepiPoints = bepi.past3.length + bepi.future3.length;
    expect(bepiPoints).toBeGreaterThan(10);
    expect(bepiPoints).toBeLessThan(track.points.length / 10);
    for (const p of [...bepi.past3, ...bepi.future3]) {
      expect(Math.hypot(p[0], p[1], p[2])).toBeGreaterThan(1);
    }
    // The marker follows the local track, not the 6h Hermite interpolation.
    const cur = localTrackPositionKm(track, midWindow);
    const bepiRatio = Math.hypot(...cur) / BODY_VISUALS.mercury.radiusKm;
    expect(Math.hypot(...bepi.pos3)).toBeCloseTo(Math.max(MIN_VISUAL_ORBIT_RADII, bepiRatio), 5);
  });

  it('samples Juno densely through perijove and keeps its 2D polar orbit in-plane', () => {
    const jupiter = BODY_VISUALS.jupiter;
    const track = localTracks.juno!;
    expect(track.center).toBe('jupiter');
    // stepMs records the largest gap (far from Jupiter); near perijove it refines to 1 minute.
    expect(track.stepMs).toBeLessThanOrEqual(30 * 60_000);
    let minGap = Infinity;
    for (let i = 1; i < track.points.length; i++) {
      minGap = Math.min(minGap, track.points[i][0] - track.points[i - 1][0]);
    }
    expect(minGap).toBeLessThanOrEqual(60_001);
    expect(track.periodSec!).toBeGreaterThan(24 * 3600 * 20);
    expect(track.periodSec!).toBeLessThan(24 * 3600 * 60);

    // 6h snapshot nodes stay exact under the two-body subdivision.
    const probe = snapshot.probes.juno;
    const body = snapshot.bodies.jupiter;
    for (const gi of [0, 30, 90, 177]) {
      const pos = localTrackPositionKm(track, snapshot.times[gi]);
      const po = (gi - probe.startIndex) * 6;
      const bo = (gi - body.startIndex) * 6;
      const rel = [0, 1, 2].map((k) => (probe.states[po + k] - body.states[bo + k]) * AU_KM);
      expect(Math.hypot(pos[0] - rel[0], pos[1] - rel[1], pos[2] - rel[2])).toBeLessThan(1);
    }

    // Perijove stays outside Jupiter and dense sampling keeps the turn smooth.
    const rs = track.points.map((p) => Math.hypot(p[1], p[2], p[3]));
    expect(Math.min(...rs) / jupiter.radiusKm).toBeGreaterThan(1.02);
    expect(Math.min(...rs) / jupiter.radiusKm).toBeLessThan(1.25);
    let maxNearPeriapsisAngle = 0;
    for (let i = 1; i < track.points.length; i++) {
      const a = track.points[i - 1];
      const b = track.points[i];
      const ra = Math.hypot(a[1], a[2], a[3]);
      const rb = Math.hypot(b[1], b[2], b[3]);
      if (Math.max(ra, rb) > jupiter.radiusKm * 8) continue;
      const cos = (a[1] * b[1] + a[2] * b[2] + a[3] * b[3]) / (ra * rb);
      const ang = (Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI;
      if (ang > maxNearPeriapsisAngle) maxNearPeriapsisAngle = ang;
    }
    expect(maxNearPeriapsisAngle).toBeLessThan(20);

    const layout = buildPlanetSystemProbes('jupiter', state, snapshot, midWindow, 'visual', localTracks);
    const juno = layout.probes.find((p) => p.id === 'juno')!;
    const cur = localTrackPositionKm(track, midWindow);
    const curRatio = Math.hypot(...cur) / jupiter.radiusKm;
    expect(Math.hypot(...juno.pos3)).toBeCloseTo(Math.max(MIN_VISUAL_ORBIT_RADII, Math.sqrt(curRatio)), 5);
    const arcPoints = juno.past3.length + juno.future3.length;
    expect(arcPoints).toBeGreaterThan(100);
    expect(arcPoints).toBeLessThan(track.points.length);
    expect(layout.fitRadius).toBeGreaterThan(8);

    // 2D follows the orbit plane phase; consecutive samples never flip across Jupiter.
    for (const arc of [juno.past2, juno.future2]) {
      for (let i = 1; i < arc.length; i++) {
        expect(Math.hypot(arc[i][0] - arc[i - 1][0], arc[i][1] - arc[i - 1][1])).toBeLessThan(1.2);
      }
    }
  });
});

describe('mission routing', () => {
  it('routes orbiters by current system and surface assets to their map body', () => {
    expect(resolveMissionRoute('juno', state)).toMatchObject({ systemId: 'jupiter', mapBodyId: null });
    expect(resolveMissionRoute('mro', state)).toMatchObject({ systemId: 'mars', mapBodyId: null });
    expect(resolveMissionRoute('lro', state)).toMatchObject({ systemId: 'earth', mapBodyId: null });
    expect(resolveMissionRoute('curiosity', state)).toMatchObject({
      systemId: 'mars',
      surfaceBodyId: 'mars',
      mapBodyId: 'mars',
    });
    expect(resolveMissionRoute('change-4', state)).toMatchObject({
      systemId: 'earth',
      surfaceBodyId: 'moon',
      mapBodyId: 'moon',
    });
    expect(resolveMissionRoute('juice', state)).toMatchObject({ systemId: null, mapBodyId: null });
  });
});

describe('surface rover models stay out of orbital close-ups', () => {
  it('keeps deep-space probe models in orbit and marks surface rovers as surface-only', () => {
    expect(probeModelFor('curiosity')?.surfaceOnly).toBe(true);
    expect(probeModelFor('perseverance')?.surfaceOnly).toBe(true);
    expect(probeModelForOrbit('curiosity')).toBeNull();
    expect(probeModelForOrbit('perseverance')).toBeNull();
    for (const id of ['voyager-1', 'juno', 'jwst', 'mro', 'lro', 'parker-solar-probe']) {
      expect(probeModelForOrbit(id), id).not.toBeNull();
    }
  });
});
