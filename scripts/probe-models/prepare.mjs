// Offline asset pipeline for the first batch of NASA 3D probe models.
//
// Input:  .cache/probes/decoded/<name>.glb  (raw downloads decoded with
//         `npx @gltf-transform/cli copy`, because NASA ships Draco-compressed GLBs)
// Output: public/models/probes/*.glb        (no Draco, quantized, graded)
//
// See README.md in this folder for the exact download + run commands and
// public/models/CREDITS.md for sources and licences.

import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, KHRMeshQuantization } from '@gltf-transform/extensions';
import {
  flatten, prune, dedup, weld, simplify, quantize, transformMesh,
} from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';

const ROOT = process.env.PROBE_ROOT ?? path.resolve(import.meta.dirname, '../..');
const DECODED = path.join(ROOT, '.cache/probes/decoded');
const OUT = path.join(ROOT, 'public/models/probes');
const ONLY = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1] : null;

const CONFIG = {
  voyager: {
    src: 'voyager-b.glb', out: 'voyager.glb', rotX: 90, rotY: 0, simplify: null,
    texMax: { default: 512, Voyager_tex_01: 1024 },
  },
  juno: {
    src: 'juno-a.glb', out: 'juno.glb', rotX: 90, rotY: 0, simplify: null,
    texMax: { default: 512, Juno_Texture_Solar: 1024, Juno_Texture: 512, Juno_Texture_Solar2: 512 },
  },
  jwst: {
    src: 'jwst-b.glb', out: 'jwst.glb', rotX: -90, rotY: 0,
    stripNormals: true, creaseDeg: 46, simplify: { ratio: 0.3, error: 1.0, targetTris: 28000 }, texMax: {},
  },
  parker: {
    src: 'parker.glb', out: 'parker.glb', rotX: 0, rotY: 180, simplify: { ratio: 0.66, error: 0.002, targetTris: 26000 }, texMax: { default: 256 },
  },
  osiris: {
    src: 'osiris-rex.glb', out: 'osiris-rex.glb', rotX: 0, rotY: -90,
    stripNormals: true, creaseDeg: 46, simplify: { ratio: 0.06, error: 1.0, targetTris: 30000 }, texMax: {},
  },
  // ---- Second batch (NASA 3D Resources + VTAD) ----
  europa: {
    src: 'europa-clipper.glb', out: 'europa-clipper.glb', rotX: 0, rotY: 0,
    stripNormalsKeepUv: true, creaseDeg: 46,
    simplify: { ratio: 0.16, error: 1.0, targetTris: 36000 },
    texMax: { default: 512, clipper_solar_cells_albedo: 1024 },
    normalMax: {
      default: 256,
      clipper_solar_cells_chassis: 512,
      clipper_blanket_hard: 512,
      clipper_blanket_hidable: 512,
      clipper_blanket_soft: 512,
      clipper_bus_exposed: 512,
      clipper_telecom: 512,
    },
    mrMax: { default: 256, clipper_solar_cells_chassis: 512 },
  },
  perseverance: {
    src: 'perseverance-vtad.glb', out: 'perseverance.glb', rotX: 0, rotY: 0,
    stripNormalsKeepUv: true, creaseDeg: 46,
    simplify: { ratio: 0.18, error: 1.0, targetTris: 38000 },
    texMax: { default: 512 },
    normalMax: { default: 512 },
    mrMax: { default: 512 },
  },
  curiosity: {
    src: 'curiosity.glb', out: 'curiosity.glb', rotX: 0, rotY: 0,
    simplify: { ratio: 0.65, error: 1.0, targetTris: 34000 }, texMax: { default: 512 },
    normalMax: { default: 512 },
    mrMax: { default: 512 },
  },
  mro: {
    src: 'mro-vtad.glb', out: 'mro.glb', rotX: 90, rotY: 0, simplify: null, texMax: { default: 512 },
    normalMax: { default: 512 },
    mrMax: { default: 512 },
  },
  lro: {
    src: 'lro-a.glb', out: 'lro.glb', rotX: 0, rotY: 0,
    stripNormals: true, creaseDeg: 46, simplify: { ratio: 0.45, error: 1.0, targetTris: 34000 }, texMax: {},
  },
  ace: {
    src: 'ace.glb', out: 'ace.glb', rotX: 90, rotY: 0, simplify: null, texMax: {},
  },
  wind: {
    src: 'wind.glb', out: 'wind.glb', rotX: 90, rotY: 0, simplify: null, texMax: {},
  },
  dscovr: {
    src: 'dscovr.glb', out: 'dscovr.glb', rotX: 0, rotY: 0, simplify: null, texMax: {},
  },
  stereo: {
    src: 'stereo.glb', out: 'stereo-a.glb', rotX: 90, rotY: 0,
    stripNormals: true, creaseDeg: 46, simplify: { ratio: 0.65, error: 1.0, targetTris: 26000 }, texMax: {},
  },
};

// ---------- small matrix helpers (column-major glTF convention) ----------
const mul = (a, b) => {
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
      o[c * 4 + r] = s;
    }
  }
  return o;
};
const identity = () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const rotX = (deg) => {
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1];
};
const rotY = (deg) => {
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1];
};
const translation = (x, y, z) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
const scaling = (s) => [s, 0, 0, 0, 0, s, 0, 0, 0, 0, s, 0, 0, 0, 0, 1];

// ---------- colour helpers ----------
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const linearToSrgb = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);
const srgbToLinear = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
const lum = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

function gradeColor(rgba) {
  const a = rgba[3] ?? 1;
  let rgb = [rgba[0], rgba[1], rgba[2]].map((c) => clamp01(linearToSrgb(c)));
  // Light perceptual desaturation so gold foil and solar cells keep their hue.
  let l = lum(...rgb);
  rgb = rgb.map((c) => l + (c - l) * 0.88);
  // Gently tame pure-white highlights without darkening the whole part.
  l = lum(...rgb);
  let k = 1;
  if (l > 0.55) k = 0.97 - (l - 0.55) * 0.32;
  else if (l < 0.1) k = 1.05;
  rgb = rgb.map((c) => clamp01(c * k));
  // Barely warm the neutrals so they sit with the paper/terracotta palette.
  rgb = [clamp01(rgb[0] * 1.012), rgb[1], clamp01(rgb[2] * 0.988)];
  return [...rgb.map(srgbToLinear), a];
}

/** Warm, fairly saturated base colours usually mean gold/brass foil or anodised metal. */
function warmMetalColor(f) {
  const [r, g, b] = f;
  const l = lum(r, g, b);
  if (l < 0.035 || l > 0.82) return false;
  return r >= g * 0.98 && g >= b * 0.9 && r - b > 0.09 && (r - Math.min(g, b)) / Math.max(r, 1e-4) > 0.22;
}

function gradeMaterial(mat) {
  const name = (mat.getName() || 'material').toLowerCase();
  const factor = mat.getBaseColorFactor();
  const hasBaseTex = !!mat.getBaseColorTexture();
  const hasMR = !!mat.getMetallicRoughnessTexture();
  const hasNormal = !!mat.getNormalTexture();
  const warm = warmMetalColor(factor);

  // Start from a painted/coated dielectric; material names then move toward
  // metal, glossy solar cells or matte black thermal surfaces.
  let metal = hasBaseTex ? 0.16 : 0.26;
  let rough = hasBaseTex ? 0.58 : 0.52;
  if (/glass|lens/.test(name)) {
    metal = 0; rough = 0.12;
  } else if (/(black|dark).*(alumin|anod)|alumin.*(black|dark)/.test(name)) {
    metal = 0.62; rough = 0.4;
  } else if (/krinkle/.test(name)) {
    metal = /black/.test(name) ? 0.08 : 0.55;
    rough = /black/.test(name) ? 0.68 : 0.46;
  } else if (/solar|gpmcore/.test(name)) {
    if (/backing|back(?!.*box)/.test(name) && !/frame/.test(name)) { metal = 0.08; rough = 0.68; }
    else if (/frame|trim|gold|bronze/.test(name)) { metal = 0.82; rough = 0.36; }
    else { metal = 0.2; rough = 0.32; }
  } else if (/(white|lambert|default|paint)/.test(name)) {
    metal = 0.08; rough = 0.62;
  } else if (/(black|matte|dark|rubber|velcro|blanket|purpley)/.test(name)) {
    metal = 0.06; rough = 0.72;
  } else if (/(gold|bronze|brass|copper)/.test(name) || (warm && !/sun|tile|thermal/.test(name))) {
    metal = 0.87; rough = 0.37;
  } else if (/(silver|alumin|chrome|steel|titanium|metal|foil|dish|shiny|reflect|mirror|puck)/.test(name)) {
    metal = 0.78; rough = 0.38;
  } else if (/thermal|radiator|insul/.test(name)) {
    metal = 0.55; rough = 0.48;
  }
  // Textured MLI blankets (Europa Clipper) are aluminium-kapton laminates.
  if (/blanket/.test(name) && hasNormal) { metal = 0.82; rough = 0.32; }
  // Foil layers keep a metallic sheen even when the colour is a tinted kapton.
  if (/foil/.test(name) && !/black/.test(name)) {
    metal = Math.max(metal, 0.72);
    rough = Math.min(rough, 0.42);
  }
  // Glossy solar cells on rovers and probes.
  if (/^(solar_panels|shiny_panels)$/.test(name)) { metal = 0.2; rough = 0.26; }
  // Specific named parts where the generic keywords are ambiguous.
  if (/\bwheels\b/.test(name)) { metal = 0.78; rough = 0.36; }
  if (/\b(spring|hub)\b/.test(name)) { metal = 0.72; rough = 0.4; }
  // Fully textured metallic-roughness materials carry their own values.
  if (hasMR) {
    metal = mat.getMetallicFactor();
    rough = mat.getRoughnessFactor();
  }
  const mode = mat.getAlphaMode();
  // None of the first-batch parts rely on cut-out transparency; force OPAQUE so
  // stray MASK/BLEND artifacts in the NASA export cannot introduce sorting flicker.
  if (mode !== 'OPAQUE') mat.setAlphaMode('OPAQUE');
  if (hasBaseTex) {
    mat.setBaseColorFactor([1, 1, 1, 1]);
  } else {
    const g = gradeColor(factor);
    mat.setBaseColorFactor([g[0], g[1], g[2], 1]);
  }
  mat.setMetallicFactor(clamp01(metal));
  mat.setRoughnessFactor(Math.min(1, Math.max(0.1, rough)));
  return { name, metal, rough, hasTex: hasBaseTex, maps: `${hasBaseTex ? 'B' : ''}${hasNormal ? 'N' : ''}${hasMR ? 'MR' : ''}` };
}

// ---------- geometry helpers ----------
function forEachTriangle(mesh, cb) {
  for (const prim of mesh.listPrimitives()) {
    if (prim.getMode() !== 4) continue;
    const pos = prim.getAttribute('POSITION');
    if (!pos) continue;
    const arr = pos.getArray();
    const idx = prim.getIndices();
    const ia = idx ? idx.getArray() : null;
    const n = idx ? idx.getCount() : pos.getCount();
    for (let i = 0; i + 2 < n; i += 3) {
      const a = (ia ? ia[i] : i) * 3, b = (ia ? ia[i + 1] : i + 1) * 3, c = (ia ? ia[i + 2] : i + 2) * 3;
      cb(arr[a], arr[a + 1], arr[a + 2], arr[b], arr[b + 1], arr[b + 2], arr[c], arr[c + 1], arr[c + 2]);
    }
  }
}

function surfaceStats(meshes) {
  let area = 0, cx = 0, cy = 0, cz = 0;
  const accumulate = (cb) => {
    for (const mesh of meshes) {
      forEachTriangle(mesh, (ax, ay, az, bx, by, bz, dx, dy, dz) => {
        const ux = bx - ax, uy = by - ay, uz = bz - az;
        const vx = dx - ax, vy = dy - ay, vz = dz - az;
        const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        const a = 0.5 * Math.hypot(nx, ny, nz);
        if (a > 0) cb(a, ax, ay, az, bx, by, bz, dx, dy, dz);
      });
    }
  };
  accumulate((a, ax, ay, az, bx, by, bz, dx, dy, dz) => {
    area += a;
    cx += (a * (ax + bx + dx)) / 3;
    cy += (a * (ay + by + dy)) / 3;
    cz += (a * (az + bz + dz)) / 3;
  });
  if (area === 0) throw new Error('no surface area');
  cx /= area; cy /= area; cz /= area;
  let integral = 0;
  accumulate((a, ax, ay, az, bx, by, bz, dx, dy, dz) => {
    const p = [ax - cx, ay - cy, az - cz], q = [bx - cx, by - cy, bz - cz], r = [dx - cx, dy - cy, dz - cz];
    const p2 = p[0] * p[0] + p[1] * p[1] + p[2] * p[2];
    const q2 = q[0] * q[0] + q[1] * q[1] + q[2] * q[2];
    const r2 = r[0] * r[0] + r[1] * r[1] + r[2] * r[2];
    const pq = p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
    const pr = p[0] * r[0] + p[1] * r[1] + p[2] * r[2];
    const qr = q[0] * r[0] + q[1] * r[1] + q[2] * r[2];
    integral += (a * (p2 + q2 + r2 + pq + pr + qr)) / 6;
  });
  return { area, c: [cx, cy, cz], rms: Math.sqrt(integral / area) };
}

/**
 * Rebuilds smooth normals (area-weighted vertex normals, split at creases) on welded,
 * position-only primitives. Exporting hard-surface files as unwelded triangle soup defeats
 * meshoptimizer entirely; dropping normals/UVs lets weld+simplify actually collapse surfaces.
 */
function rebuildNormals(doc, creaseDeg) {
  const creaseCos = Math.cos((creaseDeg * Math.PI) / 180);
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      if (prim.getMode() !== 4) continue;
      const pos = prim.getAttribute('POSITION');
      if (!pos) continue;
      const p = pos.getArray();
      const idxAcc = prim.getIndices();
      let idx = idxAcc ? idxAcc.getArray() : null;
      if (!idx) {
        idx = new Uint32Array(pos.getCount());
        for (let i = 0; i < idx.length; i++) idx[i] = i;
      }
      const nTri = Math.floor(idx.length / 3);
      const face = new Float32Array(nTri * 3);
      const acc = new Float32Array(pos.getCount() * 3);
      for (let t = 0; t < nTri; t++) {
        const ia = idx[t * 3] * 3, ib = idx[t * 3 + 1] * 3, ic = idx[t * 3 + 2] * 3;
        const ux = p[ib] - p[ia], uy = p[ib + 1] - p[ia + 1], uz = p[ib + 2] - p[ia + 2];
        const vx = p[ic] - p[ia], vy = p[ic + 1] - p[ia + 1], vz = p[ic + 2] - p[ia + 2];
        const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        face[t * 3] = nx; face[t * 3 + 1] = ny; face[t * 3 + 2] = nz;
        for (const v of [ia, ib, ic]) {
          acc[v] += nx; acc[v + 1] += ny; acc[v + 2] += nz;
        }
      }
      const vn = new Float32Array(pos.getCount() * 3);
      for (let v = 0; v < pos.getCount(); v++) {
        const x = acc[v * 3], y = acc[v * 3 + 1], z = acc[v * 3 + 2];
        const l = Math.hypot(x, y, z) || 1;
        vn[v * 3] = x / l; vn[v * 3 + 1] = y / l; vn[v * 3 + 2] = z / l;
      }
      const uv = prim.getAttribute('TEXCOORD_0');
      const uva = uv ? uv.getArray() : null;
      const outPos = [], outNrm = [], outIdx = [], outUv = [];
      const remap = new Map();
      for (let t = 0; t < nTri; t++) {
        let fx = face[t * 3], fy = face[t * 3 + 1], fz = face[t * 3 + 2];
        const fl = Math.hypot(fx, fy, fz);
        if (fl < 1e-12) continue;
        fx /= fl; fy /= fl; fz /= fl;
        for (let k = 0; k < 3; k++) {
          const vi = idx[t * 3 + k];
          const nx = vn[vi * 3], ny = vn[vi * 3 + 1], nz = vn[vi * 3 + 2];
          const smooth = nx * fx + ny * fy + nz * fz > creaseCos;
          const nxo = smooth ? nx : fx, nyo = smooth ? ny : fy, nzo = smooth ? nz : fz;
          const key = `${vi}|${Math.round(nxo * 48)},${Math.round(nyo * 48)},${Math.round(nzo * 48)}`;
          let oi = remap.get(key);
          if (oi === undefined) {
            oi = outPos.length / 3;
            remap.set(key, oi);
            outPos.push(p[vi * 3], p[vi * 3 + 1], p[vi * 3 + 2]);
            outNrm.push(nxo, nyo, nzo);
            if (uva) outUv.push(uva[vi * 2], uva[vi * 2 + 1]);
          }
          outIdx.push(oi);
        }
      }
      pos.setArray(new Float32Array(outPos));
      prim.setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array(outNrm)));
      if (uva) {
        prim.setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(new Float32Array(outUv)));
      }
      const idxArr = outPos.length / 3 > 65535 ? new Uint32Array(outIdx) : new Uint16Array(outIdx);
      if (idxAcc) idxAcc.setArray(idxArr);
      else prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(idxArr));
    }
  }
}

function countTris(meshes) {
  let tris = 0;
  for (const mesh of meshes) {
    for (const prim of mesh.listPrimitives()) {
      tris += (prim.getIndices() ? prim.getIndices().getCount() : prim.getAttribute('POSITION').getCount()) / 3;
    }
  }
  return Math.round(tris);
}

function boundsRadius(meshes) {
  let r2 = 0;
  for (const mesh of meshes) {
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION');
      if (!pos) continue;
      const a = pos.getArray();
      for (let i = 0; i < a.length; i += 3) r2 = Math.max(r2, a[i] * a[i] + a[i + 1] * a[i + 1] + a[i + 2] * a[i + 2]);
    }
  }
  return Math.sqrt(r2);
}

async function processOne(key, cfg) {
  const t0 = Date.now();
  const readIO = new NodeIO().registerExtensions(ALL_EXTENSIONS);
  const doc = await readIO.read(path.join(DECODED, cfg.src));
  const root = doc.getRoot();
  // Drop extension payloads we do not ship (texture WebP wrappers, material extras);
  // the base glTF fallbacks stay in place and textures are re-encoded below.
  for (const ext of [...root.listExtensionsUsed()]) doc.disposeExtension(ext.extensionName);

  for (const a of root.listAnimations()) a.dispose();
  for (const c of root.listCameras()) c.dispose();
  for (const s of root.listSkins()) s.dispose();

  await doc.transform(flatten(), prune({ keepLeaves: false, keepAttributes: true }), dedup());

  // Bake each node's world transform into its (unique) mesh and flatten the node matrix.
  const meshes = new Set();
  for (const node of root.listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const users = root.listNodes().filter((n) => n.getMesh() === mesh);
    if (users.length > 1) throw new Error(`${key}: shared mesh not supported`);
    transformMesh(mesh, Array.from(node.getMatrix()));
    node.setMatrix(identity());
    meshes.add(mesh);
  }
  const meshList = [...meshes];
  console.log(`\n[${key}] ${cfg.src}: ${countTris(meshList)} tris, ${meshList.length} meshes, ${root.listMaterials().length} materials, ${root.listTextures().length} textures`);

  // Unweld triangle-soup exports and strip attributes that block welding/simplification.
  // `stripNormalsKeepUv` keeps TEXCOORD_0 so textured models can be rebuilt with their maps.
  const stripMode = cfg.stripNormals ? 'noUv' : cfg.stripNormalsKeepUv ? 'keepUv' : null;
  if (stripMode) {
    const attrs =
      stripMode === 'keepUv'
        ? ['TEXCOORD_1', 'TANGENT', 'COLOR_0', 'NORMAL']
        : ['TEXCOORD_0', 'TEXCOORD_1', 'TANGENT', 'COLOR_0', 'NORMAL'];
    for (const mesh of meshList) {
      for (const prim of mesh.listPrimitives()) {
        for (const attr of attrs) prim.setAttribute(attr, null);
      }
    }
    await doc.transform(prune({ keepLeaves: false, keepAttributes: stripMode === 'keepUv' }));
  }

  // Weld first so simplification can collapse across former vertex splits.
  await doc.transform(weld({}));
  if (cfg.simplify) {
    await MeshoptSimplifier.ready;
    const triNow = countTris(meshList);
    const ratio = Math.min(cfg.simplify.ratio, cfg.simplify.targetTris / triNow);
    await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio, error: cfg.simplify.error, lockBorder: false }));
    console.log(`  simplified ${triNow} → ${countTris(meshList)} tris (ratio ${ratio.toFixed(3)}, error ${cfg.simplify.error})`);
  }
  if (stripMode) {
    rebuildNormals(doc, cfg.creaseDeg ?? 46);
    console.log(`  rebuilt smooth normals at ${cfg.creaseDeg ?? 46}° crease${stripMode === 'keepUv' ? ' (UV kept)' : ''}`);
  }
  await doc.transform(dedup());

  // Rotate aim axis onto +Z, centre on area-weighted centroid, normalise RMS radius to 0.5.
  const stats = surfaceStats(meshList);
  const R = mul(rotY(cfg.rotY), rotX(cfg.rotX));
  const S = scaling(0.5 / stats.rms);
  const M = mul(S, mul(R, translation(-stats.c[0], -stats.c[1], -stats.c[2])));
  for (const mesh of meshList) transformMesh(mesh, M);
  const rad = boundsRadius(meshList);
  console.log(`  centroid ${stats.c.map((v) => v.toFixed(2)).join(', ')}  rms ${stats.rms.toFixed(3)}  →  bounds radius ${rad.toFixed(3)} (unit: rms radius 0.5)`);

  let bad = 0;
  for (const mesh of meshList) {
    for (const prim of mesh.listPrimitives()) {
      if (prim.getMode() !== 4 || !prim.getAttribute('NORMAL') || !prim.getAttribute('POSITION')) bad++;
    }
  }
  if (bad) console.log(`  WARNING: ${bad} primitives missing normals or non-triangle mode`);

  // Materials: keep authored PBR maps, grade colours and converge factors.
  for (const mat of root.listMaterials()) {
    const info = gradeMaterial(mat);
    if (mat.getEmissiveTexture()) mat.setEmissiveTexture(null);
    mat.setEmissiveFactor([0, 0, 0]);
    console.log(`  mat ${info.name}: metal ${info.metal.toFixed(2)} rough ${info.rough.toFixed(2)}${info.maps ? ' ' + info.maps : ''}`);
  }

  // Texture budget: keep the maps that carry material identity (base colour,
  // normals, metalness/roughness, occlusion) and drop everything unreferenced.
  const baseTex = new Set();
  const normalTex = new Set();
  const mrTex = new Set();
  const aoTex = new Set();
  for (const mat of root.listMaterials()) {
    if (mat.getBaseColorTexture()) baseTex.add(mat.getBaseColorTexture());
    if (mat.getNormalTexture()) normalTex.add(mat.getNormalTexture());
    if (mat.getMetallicRoughnessTexture()) mrTex.add(mat.getMetallicRoughnessTexture());
    const ao = mat.getOcclusionTexture();
    if (ao && !mrTex.has(ao)) aoTex.add(ao);
  }
  const usedTextures = new Set([...baseTex, ...normalTex, ...mrTex, ...aoTex]);
  for (const tex of root.listTextures()) {
    if (!usedTextures.has(tex)) tex.dispose();
  }
  for (const tex of usedTextures) {
    const img = tex.getImage();
    if (!img) continue;
    const name = tex.getName() || '';
    const meta = await sharp(Buffer.from(img)).metadata();
    const role = baseTex.has(tex) ? 'base' : normalTex.has(tex) ? 'normal' : mrTex.has(tex) ? 'mr' : 'ao';
    const table = role === 'base' ? cfg.texMax : role === 'normal' ? cfg.normalMax : role === 'mr' ? cfg.mrMax : cfg.aoMax;
    const overrideKey = table ? Object.keys(table).find((k) => k !== 'default' && name.includes(k)) : undefined;
    const fallback = role === 'base' ? 512 : role === 'normal' ? 512 : 256;
    const maxSize = (overrideKey ? table[overrideKey] : table?.default) ?? fallback;
    const before = img.byteLength;
    let pipe = sharp(Buffer.from(img));
    if (role === 'base') pipe = pipe.rotate();
    pipe = pipe.resize({ width: maxSize, height: maxSize, fit: 'inside', withoutEnlargement: true });
    let buf;
    if (role === 'base') {
      pipe = pipe.modulate({ saturation: 0.9, brightness: 0.97 });
      buf = await pipe.jpeg({ quality: 84, chromaSubsampling: '4:2:0' }).toBuffer();
    } else {
      // 4:4:4 keeps all three components aligned; normals use a higher quality.
      buf = await pipe.jpeg({ quality: role === 'normal' ? 88 : 86, chromaSubsampling: '4:4:4' }).toBuffer();
    }
    tex.setMimeType('image/jpeg');
    tex.setImage(new Uint8Array(buf));
    console.log(`  tex[${role}] ${name || '?'}: ${meta.width}x${meta.height} ${meta.format} ${(before / 1024).toFixed(0)}KB → ${(buf.byteLength / 1024).toFixed(0)}KB @${maxSize}`);
  }

  await doc.transform(dedup(), prune({ keepLeaves: false, keepAttributes: false }), quantize());
  fs.mkdirSync(OUT, { recursive: true });
  const outPath = path.join(OUT, cfg.out);
  const writeIO = new NodeIO().registerExtensions([KHRMeshQuantization]);
  await writeIO.write(outPath, doc);
  const bytes = fs.statSync(outPath).size;
  const finalMeshes = [...new Set(root.listNodes().map((n) => n.getMesh()).filter(Boolean))];
  console.log(`  wrote ${path.relative(ROOT, outPath)} — ${(bytes / 1024).toFixed(0)} KB, ${countTris(finalMeshes)} tris (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
}

for (const [key, cfg] of Object.entries(CONFIG)) {
  if (ONLY && key !== ONLY) continue;
  await processOne(key, cfg);
}
