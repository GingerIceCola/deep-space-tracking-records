# Texture credits

All textures in this folder are bundled locally so the site does not depend on
any external image CDN at runtime. Desktop clients load the `2k_*` originals;
narrow screens (≤ 940px) load the `1k_*` downscaled derivatives generated from
the same licensed sources, and only the bodies needed by the current view are
requested.

Normal / roughness maps are derived at runtime from the albedo images in the
browser; no extra image files are downloaded or distributed. Moons without a
bundled photographic map use deterministic procedural surfaces generated in
`src/lib/satelliteTextures.ts` (see the end of this file).

## Solar System Scope (CC BY 4.0)

Source: <https://www.solarsystemscope.com/textures/>  
License: Creative Commons Attribution 4.0 International (CC BY 4.0),
<https://creativecommons.org/licenses/by/4.0/>

- `2k_sun.jpg`
- `2k_mercury.jpg`
- `2k_venus_atmosphere.jpg`
- `2k_earth_daymap.jpg`
- `2k_earth_clouds.jpg`
- `2k_earth_nightmap.jpg` (Earth city lights, used additively on the night side)
- `2k_moon.jpg`
- `2k_mars.jpg`
- `2k_jupiter.jpg`
- `2k_saturn.jpg`
- `2k_saturn_ring_alpha.png`
- `2k_uranus.jpg`
- `2k_neptune.jpg`

## NASA / New Horizons (public domain)

- `2k_pluto.jpg` — Pluto global color map, NASA/JHUAPL/SwRI, image
  `PIA11707` from the NASA Image and Video Library,
  <https://images.nasa.gov/details/PIA11707>. NASA content is generally not
  subject to copyright; credit is given to NASA, Johns Hopkins University
  Applied Physics Laboratory, and Southwest Research Institute.

## NASA / JPL / USGS moon maps (public domain)

Maps retrieved from Wikimedia Commons, downscaled to 2k/1k and (where noted)
mildly contrast-adjusted; NASA content is generally not subject to copyright.

- `2k_enceladus.jpg` — Enceladus global color map `PIA18435`,
  NASA/JPL-Caltech/Space Science Institute/Lunar and Planetary Institute
  (Commons `File:Enceladus Color Map.jpg`; resized, slightly contrast-boosted).
- `2k_tethys.jpg` — Tethys global map `PIA08416` (moon only),
  NASA/JPL/Space Science Institute (Commons
  `File:Tethys map June 2008 PIA08416 moon only.jpg`; resized).
- `2k_dione.jpg` — Dione global map, NASA/JPL/USGS (Commons
  `File:Dione map for GeoHack.jpg`; resized/upscaled from 720×360).
- `2k_rhea.jpg` — Rhea global map, Caltech/JPL/USGS (Commons
  `File:Rhea map NASA JPL Voyager.jpg`; resized).

## CC0 / CC BY-SA moon maps

These files are resized (and where noted mildly colour/contrast adjusted)
derivatives of the linked Wikimedia Commons files; the CC BY-SA derivatives
remain under CC BY-SA 3.0.

- `2k_europa.jpg` — Europa global color map by **Seek9750**, CC0 (Commons
  `File:Moon Europa color map.jpg`; resized, colour/contrast boosted).
- `2k_phobos.jpg` — Phobos texture map by **Askaniy Anpilogov & Phil Stooke**,
  CC BY-SA 3.0, <https://creativecommons.org/licenses/by-sa/3.0/> (Commons
  `File:Phobos map by Askaniy.png`; resized, contrast adjusted). Derivative
  CC BY-SA 3.0.
- `2k_deimos.jpg` — Deimos texture map by **Askaniy Anpilogov & John van Vliet**,
  CC BY-SA 3.0 (Commons `File:Deimos map by Askaniy.png`; resized, contrast
  adjusted). Derivative CC BY-SA 3.0.
- `2k_ganymede.jpg` — Ganymede texture map by **Askaniy Anpilogov, USGS,
  Björn Jónsson, NASA/JPL-Caltech/SwRI/MSSS/Brian Swift**, CC BY-SA 3.0
  (Commons `File:Ganymede map by Askaniy.png`; resized). Derivative CC BY-SA 3.0.
- `2k_callisto.jpg` — Callisto texture map by **Askaniy Anpilogov & John van
  Vliet**, CC BY-SA 3.0 (Commons `File:Callisto map by Askaniy.png`; resized,
  contrast/brightness adjusted). Derivative CC BY-SA 3.0.

## Procedurally generated surfaces (no external image)

Io, Mimas, Titan, Iapetus, Miranda, Ariel, Umbriel, Titania, Oberon, Triton and
Proteus have no bundled photographic map; their albedo, normal and roughness
maps are generated deterministically in the browser by
`src/lib/satelliteTextures.ts` from per-moon geological recipes (sulfur
volcanism, orange haze, tiger stripes, two-tone hemispheres, cantaloupe terrain,
coronae, cratered ice, etc.). They are illustrative visualizations based on
published characteristics, not real surface maps or navigation data. Mimas,
Triton, Iapetus and the Uranian moons also serve as procedural fallbacks if a
bundled map fails to load.
