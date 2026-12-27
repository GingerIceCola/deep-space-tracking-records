# Probe model asset pipeline

One-off, offline tooling for the fourteen GLB files in `public/models/probes/`. It is **not** a runtime
dependency and is **not** run in CI — the processed models are committed.

## Why a pipeline?

NASA's ready-made GLBs are Draco-compressed, often exported as unwelded triangle soup, and carry
colours tuned for Blender renders rather than the dark observatory plate. Loading Draco in the browser
would mean shipping a decoder or hitting a CDN, both of which break the site's zero-network rule. The
script therefore:

- decodes once offline, then writes standard glTF 2.0 with only `KHR_mesh_quantization` (supported
  natively by three.js, no decoder needed);
- bakes node transforms, drops cameras / lights / animations / extra texture slots;
- welds and simplifies (dropping normals/UVs on the untextured JWST and OSIRIS-REx meshes, then
  rebuilding crease-aware smooth normals so simplification can actually work);
- normalises each model to Y-up, aim axis `+Z`, origin at the area-weighted centroid, RMS radius 0.5;
- lightly grades colours (saturation 0.88, gentle highlight roll-off) and grades materials by
  name / colour: gold, brass and silver foils become metals, solar cells stay glossy dielectrics,
  black and matte thermal surfaces stay rough; authored metallic-roughness maps stay authoritative;
- keeps base-colour, normal and metalness/roughness (and occlusion, if present) texture slots,
  dropping emissive and everything unreferenced; resizes each role to its `texMax` / `normalMax` /
  `mrMax` budget and re-encodes as JPEG (base colour graded; normal and metalness/roughness at 4:4:4
  chroma quality 88/86);
- writes `public/models/probes/{voyager,juno,jwst,parker,osiris-rex,europa-clipper,perseverance,curiosity,mro,lro,ace,wind,dscovr,stereo-a}.glb`.

Textured models that are triangle-soup exports use `stripNormalsKeepUv` (drops normals only, keeps
UVs) so welding and simplification can work without losing their maps; untextured ones use
`stripNormals`. Textures survive pruning only when a material still references them.

## Sources and credits

See `public/models/CREDITS.md`. Raw downloads stay in `.cache/probes/raw/` (gitignored).

| output | raw source | page |
| --- | --- | --- |
| `voyager.glb` | `Voyager Probe (B).glb` | <https://science.nasa.gov/3d-resources/voyager-probe-b/> |
| `juno.glb` | `Juno (A).glb` | <https://science.nasa.gov/3d-resources/juno-a/> |
| `jwst.glb` | `James Webb Space Telescope (B).glb` | <https://science.nasa.gov/3d-resources/james-webb-space-telescope-b/> |
| `parker.glb` | `Parker Solar Probe.glb` | <https://science.nasa.gov/3d-resources/parker-solar-probe/> |
| `osiris-rex.glb` | `OSIRIS-REx.glb` | <https://science.nasa.gov/3d-resources/origins-spectral-interpretation-resource-identification-and-security-regolith-explorer-osiris-rex/> |
| `europa-clipper.glb` | VTAD `clipper_spacecraft.glb` (34 MB) | <https://science.nasa.gov/resource/europa-clipper-3d-model/> |
| `perseverance.glb` | VTAD `25042_Perseverance.glb` (11.15 MB; chosen over 3D Resources 4.76 MB GLB) | <https://science.nasa.gov/resource/mars-perseverance-rover-3d-model/> |
| `curiosity.glb` | VTAD `Curiosity_static.glb` (11.31 MB; 3D Resources has .blend only) | <https://science.nasa.gov/resource/curiosity-3d-model/> |
| `mro.glb` | VTAD `24884_MRO.glb` (4.20 MB; chosen over 3D Resources A 2.53 MB) | <https://science.nasa.gov/resource/mars-reconnaissance-orbiter-3d-model/> |
| `lro.glb` | 3D Resources `Lunar Reconnaissance Orbiter (A).glb` (639 KB; chosen over B) | <https://science.nasa.gov/3d-resources/lunar-reconnaissance-orbiter-a/> |
| `ace.glb` | `Advanced Composition Explorer.glb` (1.94 MB) | <https://science.nasa.gov/3d-resources/advanced-composition-explorer/> |
| `wind.glb` | `Wind.glb` (228 KB) | <https://science.nasa.gov/3d-resources/wind/> |
| `dscovr.glb` | `Deep Space Climate Observatory (DSCOVR) (Triana).glb` (110 KB) | <https://science.nasa.gov/3d-resources/deep-space-climate-observatory-dscovr-triana/> |
| `stereo-a.glb` | GitHub `3D Models/Solar TErrestrial RElations Observatory (STEREO)/...STEREO.glb` (346 KB) | <https://github.com/nasa/NASA-3D-Resources/tree/master/3D%20Models/Solar%20TErrestrial%20RElations%20Observatory%20(STEREO)> |

## Run

Requires Node 22+ and network access only while downloading the originals / installing dev tooling.

```bash
# 1. Download the raw GLBs (URLs are on the pages above) into .cache/probes/raw/
#    using these names (first batch + second batch):
#      voyager-b.glb juno-a.glb jwst-b.glb parker.glb osiris-rex.glb
#      europa-clipper-vtad.glb perseverance-vtad.glb curiosity-vtad.glb mro-vtad.glb
#      lro-3dr-a.glb ace-3dr.glb wind-3dr.glb dscovr-3dr.glb stereo-3dr.glb
mkdir -p .cache/probes/raw .cache/probes/decoded

# 2. Decode Draco -> temporary GLBs (the script expects these decoded names)
npx --yes @gltf-transform/cli copy ".cache/probes/raw/voyager-b.glb" .cache/probes/decoded/voyager-b.glb
npx --yes @gltf-transform/cli copy ".cache/probes/raw/juno-a.glb" .cache/probes/decoded/juno-a.glb
npx --yes @gltf-transform/cli copy ".cache/probes/raw/jwst-b.glb" .cache/probes/decoded/jwst-b.glb
npx --yes @gltf-transform/cli copy ".cache/probes/raw/parker.glb" .cache/probes/decoded/parker.glb
npx --yes @gltf-transform/cli copy ".cache/probes/raw/osiris-rex.glb" .cache/probes/decoded/osiris-rex.glb
npx --yes @gltf-transform/cli copy ".cache/probes/raw/europa-clipper-vtad.glb" .cache/probes/decoded/europa-clipper.glb
npx --yes @gltf-transform/cli copy ".cache/probes/raw/perseverance-vtad.glb" .cache/probes/decoded/perseverance-vtad.glb
npx --yes @gltf-transform/cli copy ".cache/probes/raw/curiosity-vtad.glb" .cache/probes/decoded/curiosity.glb
npx --yes @gltf-transform/cli copy ".cache/probes/raw/mro-vtad.glb" .cache/probes/decoded/mro-vtad.glb
npx --yes @gltf-transform/cli copy ".cache/probes/raw/lro-3dr-a.glb" .cache/probes/decoded/lro-a.glb
npx --yes @gltf-transform/cli copy ".cache/probes/raw/ace-3dr.glb" .cache/probes/decoded/ace.glb
npx --yes @gltf-transform/cli copy ".cache/probes/raw/wind-3dr.glb" .cache/probes/decoded/wind.glb
npx --yes @gltf-transform/cli copy ".cache/probes/raw/dscovr-3dr.glb" .cache/probes/decoded/dscovr.glb
npx --yes @gltf-transform/cli copy ".cache/probes/raw/stereo-3dr.glb" .cache/probes/decoded/stereo.glb

# 3. Install the one-off tooling and build all fourteen outputs
cd scripts/probe-models
npm install
npm run prepare                 # or: npm run prepare -- --only europa
```

Outputs (current batch, 14 sets, total ≈ 13.6 MiB):

| file | tris | size | notes |
| --- | ---: | ---: | --- |
| `voyager.glb` | 20,390 | ~0.7 MB | 1024² base texture, 2 materials |
| `juno.glb` | 17,124 | ~1.2 MB | 7 JPEG base textures (solar array at 1024²) |
| `jwst.glb` | 27,940 | ~0.9 MB | untextured, smooth normals rebuilt |
| `parker.glb` | 28,290 | ~0.8 MB | 2 tiny procedural textures |
| `osiris-rex.glb` | 89,064 | ~1.4 MB | untextured; many tiny disconnected parts limit meshopt |
| `europa-clipper.glb` | 42,484 | ~1.9 MB | 13 base-colour JPEGs ≤1024²; textured triangle-soup |
| `perseverance.glb` | 35,874 | ~1.8 MB | 13 base-colour JPEGs ≤512²; VTAD no-animation version |
| `curiosity.glb` | 36,967 | ~1.5 MB | 6 base-colour JPEGs ≤512²; VTAD GLB |
| `mro.glb` | 14,777 | ~0.4 MB | 2 base-colour JPEGs; VTAD GLB |
| `lro.glb` | 33,283 | ~0.9 MB | colour-only; simplified from LRO A |
| `ace.glb` | 25,778 | ~1.0 MB | colour-only; spin axis rotated onto +Z |
| `wind.glb` | 25,844 | ~0.9 MB | colour-only; thin wire antennas |
| `dscovr.glb` | 8,786 | ~0.3 MB | colour-only |
| `stereo-a.glb` | 24,560 | ~0.7 MB | colour-only; simplified |

## Tuning in the app

Sizes, aim axes and curated close-up camera angles live in `src/lib/probeModels.ts`. If a model is
reprocessed with a different normalisation, update `bounds` there (printed by the script as
`bounds radius`).
