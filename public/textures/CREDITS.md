# Texture credits

All planet textures in this folder are bundled locally so the site does not
depend on any external image CDN at runtime. Desktop clients load the `2k_*`
originals; narrow screens (≤ 940px) load the `1k_*` downscaled derivatives
generated from the same licensed sources, and only the bodies needed by the
current view are requested.

The 3D relief (normal) and Earth ocean-roughness maps are derived at runtime
from these same albedo images in the browser; no extra texture files are
downloaded or distributed.

## Solar System Scope (CC BY 4.0)

Source: <https://www.solarsystemscope.com/textures/>  
License: Creative Commons Attribution 4.0 International (CC BY 4.0),
<https://creativecommons.org/licenses/by/4.0/>

- `2k_sun.jpg`
- `2k_mercury.jpg`
- `2k_venus_atmosphere.jpg`
- `2k_earth_daymap.jpg`
- `2k_earth_clouds.jpg`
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
