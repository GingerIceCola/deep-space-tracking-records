import { z } from 'zod';

export const categorySchema = z.enum([
  'moon',
  'inner',
  'mars',
  'small',
  'outer',
  'deep',
  'interstellar',
]);

export const orbitModeSchema = z.enum(['horizons', 'approx']);
export const probeGlyphSchema = z.enum(['orbiter', 'flyby', 'rover', 'observatory']);

export const orbitElementsSchema = z.object({
  a: z.number().positive(),
  e: z.number().min(0).max(1),
  i: z.number(),
  om: z.number(),
  wbar: z.number(),
});

export const bodyDefSchema = z.object({
  id: z.string().min(1),
  nameZh: z.string().min(1),
  nameEn: z.string().min(1),
  kind: z.enum(['star', 'planet', 'dwarf', 'moon']),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  markerSize: z.number().positive(),
  orbit: orbitElementsSchema.optional(),
});

export const milestoneSchema = z.object({
  date: z.string().min(1),
  title: z.string().min(1),
  detail: z.string().optional(),
});

export const sourceLinkSchema = z.object({
  label: z.string().min(1),
  url: z.string().url(),
});

export const missionSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  nameZh: z.string().min(1),
  nameEn: z.string().min(1),
  labelZh: z.string().min(1).optional(),
  agency: z.string().min(1),
  category: categorySchema,
  targetZh: z.string().min(1),
  phaseZh: z.string().min(1),
  status: z.enum(['active', 'surface']),
  statusChecked: z.string().min(1),
  launchDate: z.string().min(1),
  summary: z.string().min(1),
  command: z.string().min(1).optional(),
  orbitMode: orbitModeSchema.default('horizons'),
  glyph: probeGlyphSchema.optional(),
  orbitNote: z.string().optional(),
  milestones: z.array(milestoneSchema),
  sources: z.array(sourceLinkSchema).min(1),
  twin: z.string().optional(),
  dataNote: z.string().optional(),
  historyStep: z.string().optional(),
});

export const windowSchema = z.object({
  start: z.number(),
  end: z.number(),
  stepMs: z.number().positive(),
  pastDays: z.number().positive(),
  futureDays: z.number().positive(),
});

export const manifestSchema = z.object({
  version: z.number().int().positive(),
  updatedAt: z.string().min(1),
  statusChecked: z.string().min(1),
  window: windowSchema,
  frame: z.object({
    name: z.string(),
    distanceUnit: z.string(),
    timeScaleNote: z.string(),
  }),
  attribution: z.object({
    data: z.string(),
    text: z.string(),
    disclaimer: z.string(),
  }),
  bodies: z.array(bodyDefSchema),
  missions: z.array(missionSchema),
});

export const stateSeriesSchema = z.object({
  startIndex: z.number().int().min(0),
  states: z.array(z.number()).refine((v) => v.length % 6 === 0, 'states must be x,y,z,vx,vy,vz tuples'),
});

export const snapshotSchema = z.object({
  version: z.number().int().positive(),
  times: z.array(z.number()).min(2),
  bodies: z.record(z.string(), stateSeriesSchema),
  probes: z.record(z.string(), stateSeriesSchema),
});

export const trackSchema = z.object({
  id: z.string().min(1),
  source: z.string().min(1),
  start: z.number(),
  end: z.number(),
  requestedStart: z.number(),
  approx: z.boolean().optional(),
  note: z.string().optional(),
  points: z.array(z.array(z.number()).length(4)).min(1),
});

export const trackIndexEntrySchema = z.object({
  id: z.string().min(1),
  points: z.number().int().positive(),
  start: z.number(),
  end: z.number(),
  requestedStart: z.number(),
  startFellBack: z.boolean(),
  approx: z.boolean().optional(),
  note: z.string().optional(),
});

export const trackIndexSchema = z.object({
  updatedAt: z.string().min(1),
  tracks: z.array(trackIndexEntrySchema),
});

/**
 * Fine-cadence planet-centred track (km, ecliptic J2000 axes) for probes in a
 * short-period local orbit. `center` is the body id the coordinates are relative to.
 */
export const localTrackSchema = z.object({
  id: z.string().min(1),
  center: z.string().min(1),
  source: z.string().min(1),
  start: z.number(),
  end: z.number(),
  stepMs: z.number().positive(),
  /** Two-body orbital period (seconds) used to show a single orbit instead of every lap in the window. */
  periodSec: z.number().positive().optional(),
  approx: z.boolean().optional(),
  note: z.string().optional(),
  points: z.array(z.array(z.number()).length(4)).min(1),
});

export const localTrackIndexEntrySchema = z.object({
  id: z.string().min(1),
  center: z.string().min(1),
  points: z.number().int().positive(),
  start: z.number(),
  end: z.number(),
  stepMs: z.number().positive(),
  periodSec: z.number().positive().optional(),
  approx: z.boolean().optional(),
});

export const localTrackIndexSchema = z.object({
  updatedAt: z.string().min(1),
  tracks: z.array(localTrackIndexEntrySchema),
});

export type MissionCategory = z.infer<typeof categorySchema>;
export type OrbitElements = z.infer<typeof orbitElementsSchema>;
export type BodyDef = z.infer<typeof bodyDefSchema>;
export type Milestone = z.infer<typeof milestoneSchema>;
export type SourceLink = z.infer<typeof sourceLinkSchema>;
export type Mission = z.infer<typeof missionSchema>;
export type CatalogWindow = z.infer<typeof windowSchema>;
export type Manifest = z.infer<typeof manifestSchema>;
export type StateSeries = z.infer<typeof stateSeriesSchema>;
export type Snapshot = z.infer<typeof snapshotSchema>;
export type Track = z.infer<typeof trackSchema>;
export type TrackIndexEntry = z.infer<typeof trackIndexEntrySchema>;
export type TrackIndex = z.infer<typeof trackIndexSchema>;
export type LocalTrack = z.infer<typeof localTrackSchema>;
export type LocalTrackIndexEntry = z.infer<typeof localTrackIndexEntrySchema>;
export type LocalTrackIndex = z.infer<typeof localTrackIndexSchema>;
