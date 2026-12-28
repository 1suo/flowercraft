# Garden Rendering (`src/components/diorama/`)

`BabylonDiorama.vue` owns the orthographic camera, parcel picking, shared materials, and WebGL resource lifecycle, detaching and reusing live flower mesh/bloom VBO handles across architecture rebuilds so surviving specimens preserve their focus identity and unfolding state. Clicking a Temple Spring Shrine (`store.controllingShrine`) zooms smoothly onto the shrine while outlining its connected downstream groves. Automatic seasons advance one planted bed per frame across active tabs when `simSpeed > 0`, and multi-second background wakeups (`rawSec >= 3.0`) delegate bounded catch-up to `store.advanceOfflineSeasons()`. `carePortrait.js` renders the close-up glazed planter portrait when inspecting a garden specimen.

Each frame, `BabylonDiorama.vue` maps `ui.timeOfDay` (`dawn`, `noon`, `sunset`, `night`) to directional sun vectors, light levels, and circadian oscillation amplitudes (`STIMULUS_BY_TOD`) and passes them as `stimulus` into `physics.relax(...)`, driving live phototropic leaning, nyctinastic opening/closing, and subtle circumnutation on unlignified turgid tissue. The tile selection outline (`selectionFrame`) appears whenever Build mode is open, a Shrine is controlled, a seed is awaiting planting, or a non-planted tile is explicitly inspected in Garden overview.

`terraceMesh.js` and `architecturalParts.js` assemble colored parcel geometry from adjacent heights, WFC face masks, water channels, and seeded architectural details (`finish 5` illuminated windows/portals feeding `collectLitWindows`, `collectEdgeSpillways` feeding `CLOUD_Y` sky-edge waterfalls). `waterSystem.js` draws the translucent Gerstner/Beer-Lambert water surface, parabolic waterfall ribbons, and pooled GPU splash/mist particles. `skyAtmosphere.js` and `cloudVolume.js` share `skySunPositions` with the PCF shadow light (`1024` coarse / `2048` desktop) and ray-march a seeded `160 × 64 × 160` self-shadowed cloud volume clipped against `prepareDepth` terrace foundations.

`renderScale.js` caps high-DPI drawing buffers (`≤ 1.5×` without MSAA at `dpr ≥ 1.5`, preserving MSAA at DPR 1) and adapts in `0.25` steps if >30% of a 60-frame window exceeds `22 ms` (`?aa=1|0`, `?dpr=<cap>`, `?adaptive=0`). `tissueMotion.js` streams interpolated growth and live XPBD solver coordinates through a per-vertex low-pass filter (`DISPLAY_SMOOTHING_SEC = 0.12 s`) directly into indexed Three.js `BufferGeometry` attributes; the focused specimen relaxes every frame (with WebGPU acceleration above 512 vertices), while background beds step staggered every third frame (`BACKGROUND_RELAX_INTERVAL`) until settled. `soundscape.js` synthesizes optional WebAudio water and build effects.

## Related Components
- [`../README.md`](../README.md)
- [`../hud/README.md`](../hud/README.md)
- [`../../world/README.md`](../../world/README.md)
- [`../../flower/README.md`](../../flower/README.md)
