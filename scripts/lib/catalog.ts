import fs from 'node:fs';
import path from 'node:path';
import { parse as parseYaml } from 'yaml';
import { z } from 'zod';
import { missionSchema, type Mission } from '../../src/lib/schema';

export type ApproxOrbit =
  | {
      model: 'kepler';
      center: string;
      aKm: number;
      e: number;
      iDeg: number;
      raanDeg: number;
      argpDeg: number;
      m0Deg: number;
      epoch: string;
    }
  | { model: 'lagrange'; pair: 'sun-earth' | 'earth-moon'; point: 'l1' | 'l2'; offsetKm: number }
  | { model: 'fixed'; center: string; offsetKm?: number }
  | { model: 'earth_relative'; offsetDeg: number; radiusScale: number };

export interface CatalogMission extends Mission {
  historyStart?: string;
  /** pipeline-only approximate orbit definition (not written to manifest.json) */
  orbit?: ApproxOrbit;
}

export interface MissionCatalog {
  statusChecked: string;
  version: number;
  missions: CatalogMission[];
}

const orbitYamlSchema = z.discriminatedUnion('model', [
  z.object({
    model: z.literal('kepler'),
    center: z.string().min(1),
    a_km: z.number().positive(),
    e: z.number().min(0).max(0.999),
    i_deg: z.number(),
    raan_deg: z.number(),
    argp_deg: z.number(),
    m0_deg: z.number(),
    epoch: z.string().min(1),
  }),
  z.object({
    model: z.literal('lagrange'),
    pair: z.enum(['sun-earth', 'earth-moon']),
    point: z.enum(['l1', 'l2']),
    offset_km: z.number().positive(),
  }),
  z.object({
    model: z.literal('fixed'),
    center: z.string().min(1),
    offset_km: z.number().min(0).optional(),
  }),
  z.object({
    model: z.literal('earth_relative'),
    offset_deg: z.number(),
    radius_scale: z.number().positive(),
  }),
]);

const yamlMissionSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  name_zh: z.string().min(1),
  name_en: z.string().min(1),
  label_zh: z.string().min(1).optional(),
  agency: z.string().min(1),
  category: z.enum(['moon', 'inner', 'mars', 'small', 'outer', 'deep', 'interstellar']),
  target_zh: z.string().min(1),
  phase_zh: z.string().min(1),
  status: z.enum(['active', 'surface']),
  launch_date: z.string().min(1),
  history_start: z.string().optional(),
  history_step: z.string().optional(),
  command: z.string().min(1).optional(),
  orbit_mode: z.enum(['horizons', 'approx']).optional(),
  glyph: z.enum(['orbiter', 'flyby', 'rover', 'observatory']).optional(),
  orbit_note: z.string().optional(),
  orbit: orbitYamlSchema.optional(),
  twin: z.string().optional(),
  summary: z.string().min(1),
  data_note: z.string().optional(),
  milestones: z.array(
    z.object({ date: z.string().min(1), title: z.string().min(1), detail: z.string().optional() }),
  ),
  sources: z.array(z.object({ label: z.string().min(1), url: z.string().url() })).min(1),
});

const yamlCatalogSchema = z.object({
  meta: z.object({ status_checked: z.string().min(1), version: z.number().int().positive() }),
  missions: z.array(yamlMissionSchema).min(1),
});

/** Folded YAML blocks insert spaces at line breaks; collapse spaces between CJK characters. */
export function tidyChinese(s: string): string {
  return s
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/([\u3400-\u9fff。，；：、！？）】》])\s+(?=[\u3400-\u9fff（【《])/g, '$1');
}

export const MISSIONS_PATH = path.resolve(process.cwd(), 'data/missions.yaml');

function mapOrbit(o: z.infer<typeof orbitYamlSchema>): ApproxOrbit {
  switch (o.model) {
    case 'kepler':
      return {
        model: 'kepler',
        center: o.center,
        aKm: o.a_km,
        e: o.e,
        iDeg: o.i_deg,
        raanDeg: o.raan_deg,
        argpDeg: o.argp_deg,
        m0Deg: o.m0_deg,
        epoch: o.epoch,
      };
    case 'lagrange':
      return { model: 'lagrange', pair: o.pair, point: o.point, offsetKm: o.offset_km };
    case 'fixed':
      return { model: 'fixed', center: o.center, ...(o.offset_km !== undefined ? { offsetKm: o.offset_km } : {}) };
    case 'earth_relative':
      return { model: 'earth_relative', offsetDeg: o.offset_deg, radiusScale: o.radius_scale };
  }
}

export function loadMissionCatalog(): MissionCatalog {
  const rawText = fs.readFileSync(MISSIONS_PATH, 'utf8');
  const raw = yamlCatalogSchema.parse(parseYaml(rawText));
  const seen = new Set<string>();
  const missions: CatalogMission[] = raw.missions.map((m) => {
    if (seen.has(m.id)) throw new Error(`Duplicate mission id in missions.yaml: ${m.id}`);
    seen.add(m.id);
    const orbitMode = m.orbit_mode ?? 'horizons';
    if (orbitMode === 'horizons') {
      if (!m.command || !/^-?\d+$/.test(m.command)) {
        throw new Error(`Horizons mission ${m.id} needs a numeric command`);
      }
    } else if (!m.orbit || !m.orbit_note) {
      throw new Error(`Approximate mission ${m.id} needs both orbit and orbit_note`);
    }
    if (m.orbit && orbitMode !== 'approx') {
      throw new Error(`Mission ${m.id} defines orbit but orbit_mode is not approx`);
    }
    const base: Mission = {
      id: m.id,
      nameZh: tidyChinese(m.name_zh),
      nameEn: tidifyEnglish(m.name_en),
      ...(m.label_zh ? { labelZh: tidyChinese(m.label_zh) } : {}),
      agency: m.agency,
      category: m.category,
      targetZh: tidyChinese(m.target_zh),
      phaseZh: tidyChinese(m.phase_zh),
      status: m.status,
      statusChecked: raw.meta.status_checked,
      launchDate: m.launch_date,
      summary: tidyChinese(m.summary),
      orbitMode,
      ...(m.command ? { command: m.command } : {}),
      ...(m.glyph ? { glyph: m.glyph } : {}),
      ...(m.orbit_note ? { orbitNote: tidyChinese(m.orbit_note) } : {}),
      milestones: m.milestones.map((x) => ({
        date: x.date,
        title: tidyChinese(x.title),
        ...(x.detail ? { detail: tidyChinese(x.detail) } : {}),
      })),
      sources: m.sources,
      ...(m.twin ? { twin: m.twin } : {}),
      ...(m.data_note ? { dataNote: tidyChinese(m.data_note) } : {}),
      ...(m.history_step ? { historyStep: m.history_step } : {}),
    };
    missionSchema.parse(base);
    return {
      ...base,
      ...(m.history_start ? { historyStart: m.history_start } : {}),
      ...(m.orbit ? { orbit: mapOrbit(m.orbit) } : {}),
    };
  });
  return { statusChecked: raw.meta.status_checked, version: raw.meta.version, missions };
}

function tidifyEnglish(s: string): string {
  return s.replace(/\s+/g, ' ').trim();
}

/** Converts a YAML mission record into the public Mission shape (drops pipeline-only fields). */
export function publicMission(m: CatalogMission): Mission {
  const { historyStart: _historyStart, orbit: _orbit, ...rest } = m;
  return rest;
}

export function launchMsOf(m: CatalogMission): number {
  const d = m.historyStart ?? m.launchDate;
  const ms = Date.parse(`${d}T00:00:00Z`);
  if (!Number.isFinite(ms)) throw new Error(`Invalid launch/history date for ${m.id}: ${d}`);
  return ms;
}
