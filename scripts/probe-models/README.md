# Probe model asset pipeline

One-off, offline tooling for the five GLB files in `public/models/probes/`. It is **not** a runtime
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
- desaturates colours, deepens whites, caps metalness / floors roughness and resizes textures to the
  presentation budget;
- writes `public/models/probes/{voyager,juno,jwst,parker,osiris-rex}.glb`.

## Sources and credits

See `public/models/CREDITS.md`. Raw downloads stay in `.cache/probes/raw/` (gitignored).

| output | raw source | NASA page |
| --- | --- | --- |
| `voyager.glb` | `Voyager Probe (B).glb` | <https://science.nasa.gov/3d-resources/voyager-probe-b/> |
| `juno.glb` | `Juno (A).glb` | <https://science.nasa.gov/3d-resources/juno-a/> |
| `jwst.glb` | `James Webb Space Telescope (B).glb` | <https://science.nasa.gov/3d-resources/james-webb-space-telescope-b/> |
| `parker.glb` | `Parker Solar Probe.glb` | <https://science.nasa.gov/3d-resources/parker-solar-probe/> |
| `osiris-rex.glb` | `OSIRIS-REx.glb` | <https://science.nasa.gov/3d-resources/origins-spectral-interpretation-resource-identification-and-security-regolith-explorer-osiris-rex/> |

## Run

Requires Node 22+ and network access only while downloading the originals / installing dev tooling.

```bash
# 1. Download the raw GLBs (URLs are on the NASA pages above) into .cache/probes/raw/
#    using these exact filenames:
#      voyager-b.glb  juno-a.glb  jwst-b.glb  parker.glb  osiris-rex.glb
mkdir -p .cache/probes/raw .cache/probes/decoded

# 2. Decode Draco -> temporary GLBs (the script expects these decoded names)
npx --yes @gltf-transform/cli copy ".cache/probes/raw/voyager-b.glb" .cache/probes/decoded/voyager-b.glb
npx --yes @gltf-transform/cli copy ".cache/probes/raw/juno-a.glb" .cache/probes/decoded/juno-a.glb
npx --yes @gltf-transform/cli copy ".cache/probes/raw/jwst-b.glb" .cache/probes/decoded/jwst-b.glb
npx --yes @gltf-transform/cli copy ".cache/probes/raw/parker.glb" .cache/probes/decoded/parker.glb
npx --yes @gltf-transform/cli copy ".cache/probes/raw/osiris-rex.glb" .cache/probes/decoded/osiris-rex.glb

# 3. Install the one-off tooling and build all five outputs
cd scripts/probe-models
npm install
npm run prepare                 # or: npm run prepare -- --only voyager
```

Outputs (current batch, total ≈ 4.8 MB):

| file | tris | size | notes |
| --- | ---: | ---: | --- |
| `voyager.glb` | 20,390 | ~0.7 MB | 1024² base texture, 2 materials |
| `juno.glb` | 17,124 | ~1.2 MB | 7 JPEG base textures (solar array at 1024²) |
| `jwst.glb` | 27,940 | ~0.9 MB | untextured, smooth normals rebuilt |
| `parker.glb` | 28,290 | ~0.8 MB | 2 tiny procedural textures |
| `osiris-rex.glb` | 89,064 | ~1.3 MB | untextured; many tiny disconnected parts limit meshopt |

## Tuning in the app

Sizes, aim axes and curated close-up camera angles live in `src/lib/probeModels.ts`. If a model is
reprocessed with a different normalisation, update `bounds` there (printed by the script as
`bounds radius`).
