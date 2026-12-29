import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { AU_KM, DAY_MS, distanceKmOfAU, sub } from '../../src/lib/astro';
import { loadMissionCatalog } from '../../scripts/lib/catalog';
import {
  localTrackIndexSchema,
  localTrackSchema,
  manifestSchema,
  snapshotSchema,
  trackIndexSchema,
  trackSchema,
  type StateSeries,
} from '../../src/lib/schema';

const dataDir = path.resolve(process.cwd(), 'public/data');
const catalog = loadMissionCatalog();
const manifest = manifestSchema.parse(JSON.parse(fs.readFileSync(path.join(dataDir, 'manifest.json'), 'utf8')));
const snapshot = snapshotSchema.parse(JSON.parse(fs.readFileSync(path.join(dataDir, 'snapshot.json'), 'utf8')));
const helioIndex = trackIndexSchema.parse(JSON.parse(fs.readFileSync(path.join(dataDir, 'tracks/index.json'), 'utf8')));
const geoIndex = trackIndexSchema.parse(JSON.parse(fs.readFileSync(path.join(dataDir, 'tracks/geo/index.json'), 'utf8')));

function pos(series: StateSeries, local: number): [number, number, number] {
  const o = local * 6;
  return [series.states[o], series.states[o + 1], series.states[o + 2]];
}

describe('committed baseline data', () => {
  it('has a consistent 6-hour rolling grid and full mission coverage', () => {
    const { window } = manifest;
    const { times } = snapshot;
    expect(times.length).toBe(Math.round((window.end - window.start) / window.stepMs) + 1);
    expect(times[0]).toBe(window.start);
    expect(times[times.length - 1]).toBe(window.end);
    expect(catalog.missions.length).toBeGreaterThan(24);
    expect(manifest.missions.length).toBe(catalog.missions.length);
    expect(manifest.bodies.length).toBe(11);
    for (const m of manifest.missions) {
      const s = snapshot.probes[m.id];
      expect(s, `snapshot series for ${m.id}`).toBeTruthy();
      expect(s.states.length % 6).toBe(0);
      expect(s.states.every(Number.isFinite)).toBe(true);
    }
  });

  it('keeps Earth–Moon and Earth–Sun distances physically plausible at every frame', () => {
    const earth = snapshot.bodies.earth;
    const moon = snapshot.bodies.moon;
    for (let i = 0; i < snapshot.times.length; i++) {
      const e = pos(earth, i);
      const m = pos(moon, i);
      const em = distanceKmOfAU(sub(m, e));
      const es = distanceKmOfAU(e);
      expect(em).toBeGreaterThan(350_000);
      expect(em).toBeLessThan(410_000);
      expect(es / AU_KM).toBeGreaterThan(0.97);
      expect(es / AU_KM).toBeLessThan(1.03);
    }
  });

  it('documents Hera as short-coverage and keeps all other ephemeris probes at +30 days', () => {
    const updated = Date.parse(manifest.updatedAt);
    const short: string[] = [];
    for (const m of manifest.missions) {
      const s = snapshot.probes[m.id];
      const n = s.states.length / 6;
      if (m.orbitMode === 'approx') {
        // Approximate orbits are generated locally for the whole display window.
        expect(n, `${m.id} approx coverage`).toBe(snapshot.times.length);
        continue;
      }
      const end = snapshot.times[s.startIndex + n - 1];
      if (end < updated + 29.5 * DAY_MS) short.push(m.id);
      expect(snapshot.times[s.startIndex]).toBeLessThanOrEqual(updated - 13.5 * DAY_MS);
    }
    expect(short).toEqual(['hera']);
  });

  it('ships heliocentric history for every mission plus Earth-centred tracks for lunar probes', () => {
    const approxIds = new Set(manifest.missions.filter((m) => m.orbitMode === 'approx').map((m) => m.id));
    const moonIds = manifest.missions
      .filter((m) => m.category === 'moon')
      .map((m) => m.id)
      .sort();
    expect(helioIndex.tracks.length).toBe(manifest.missions.length);
    expect(helioIndex.tracks.map((t) => t.id).sort()).toEqual(manifest.missions.map((m) => m.id).sort());
    expect(geoIndex.tracks.map((t) => t.id).sort()).toEqual(moonIds);
    for (const entry of helioIndex.tracks) {
      const track = trackSchema.parse(JSON.parse(fs.readFileSync(path.join(dataDir, 'tracks', `${entry.id}.json`), 'utf8')));
      expect(track.points.length).toBe(entry.points);
      expect(track.start).toBe(entry.start);
      expect(track.end).toBe(entry.end);
      if (approxIds.has(entry.id)) {
        expect(entry.approx).toBe(true);
        expect(track.approx).toBe(true);
        expect(track.points.length).toBeGreaterThan(150);
      } else {
        expect(track.points.length).toBeGreaterThan(700);
      }
    }
    for (const entry of geoIndex.tracks) {
      const track = trackSchema.parse(JSON.parse(fs.readFileSync(path.join(dataDir, 'tracks/geo', `${entry.id}.json`), 'utf8')));
      expect(track.points.length).toBe(entry.points);
      const last = track.points[track.points.length - 1];
      const r = Math.hypot(last[1], last[2], last[3]);
      if (approxIds.has(entry.id)) {
        // Approximate lunar orbits (e.g. CAPSTONE's NRHO) can swing far from the Moon and
        // fall below the Moon's own perigee distance from Earth at some orbital phases.
        expect(r).toBeGreaterThan(200_000);
        expect(r).toBeLessThan(600_000);
      } else {
        expect(r).toBeGreaterThan(340_000);
        expect(r).toBeLessThan(430_000);
      }
    }
  });

  it('ships fine planet-centred local tracks for orbiters in planetary systems', () => {
    const localIndex = localTrackIndexSchema.parse(
      JSON.parse(fs.readFileSync(path.join(dataDir, 'tracks/local/index.json'), 'utf8')),
    );
    expect(localIndex.tracks.length).toBeGreaterThanOrEqual(7);
    for (const entry of localIndex.tracks) {
      const track = localTrackSchema.parse(
        JSON.parse(fs.readFileSync(path.join(dataDir, 'tracks/local', `${entry.id}.json`), 'utf8')),
      );
      expect(track.points.length).toBe(entry.points);
      expect(track.center).toBe(entry.center);
      expect(track.points[0][0]).toBe(manifest.window.start);
      expect(track.points[track.points.length - 1][0]).toBe(manifest.window.end);
      const longPeriod = (entry.periodSec ?? 0) > 96 * 3600;
      expect(entry.stepMs).toBeLessThanOrEqual((longPeriod ? 30 : entry.approx ? 45 : 20) * 60_000);
      expect(track.points.every((p) => p.every(Number.isFinite))).toBe(true);
    }
  });

  it('labels approximate-orbit missions and makes their provenance explicit', () => {
    const approx = manifest.missions.filter((m) => m.orbitMode === 'approx');
    expect(approx.length).toBeGreaterThanOrEqual(25);
    for (const m of approx) {
      expect(m.orbitNote, `${m.id} orbitNote`).toBeTruthy();
      expect(m.command, `${m.id} should not pretend to have a Horizons command`).toBeUndefined();
      expect(helioIndex.tracks.find((t) => t.id === m.id)?.approx).toBe(true);
    }
    for (const id of ['imap', 'euclid', 'perseverance', 'tianwen-1', 'tianwen-2', 'chandrayaan-2', 'change-3', 'change-4', 'yutu-2', 'queqiao', 'aditya-l1', 'stereo-a', 'mmx', 'queqiao-2', 'chandrayaan-3-pm', 'capstone', 'change-5-orbiter', 'change-6-orbiter', 'tiandu-1', 'tiandu-2', 'dro-a', 'dro-b']) {
      expect(approx.some((m) => m.id === id), `missing approx mission ${id}`).toBe(true);
    }
  });

  it('records status verification dates and source links for every mission', () => {
    for (const m of manifest.missions) {
      expect(m.statusChecked).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(m.sources.length).toBeGreaterThanOrEqual(1);
      for (const s of m.sources) expect(s.url).toMatch(/^https:\/\//);
    }
    expect(manifest.missions.every((m) => m.id !== 'hera' || m.category === 'small')).toBe(true);
  });
});
