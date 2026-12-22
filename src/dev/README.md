# Dev Inspection & Studio Entrypoints (`src/dev/`)

## Scope
Browser-only standalone Three.js diagnostic studios served directly by Vite during development without modifying production CJM screens.

## Modules
- `beautyEvolution.js` & `beautyBreedWorker.js` (mounted by `/beauty-evolution.html`): Clean single-stage Three.js `OrbitControls` Lab pedestal viewer and heterogeneous multi-worker evolution studio for the 4-stage climax (`age = 560`, `~1,650–2,150` vertex, live cell ceiling `8,000` cyclable up to `24,000`, pedestal-level `maxCascadeDrop: 0.28`) MAP-Elites archive (`/evolution/beauty-archive.json`), pairing `PhytoLabScreen`-identical rate-matched `PhysicsXPBD.relax(dt, compute, { rate })` + `displaySmoothing(dt, rate)` `updateTissuePositions` unfolding (`Grow once`, `Auto`, `1×/4×/24×`, `Restart`, `Mature (560)`, `Cap 3k/8k/24k`, `Breed 8`, `Start/Stop Evolve` continuous `1..8` WebWorkers sharing common evolution settings — parent source, stride, trait lock, climax age, chemistry mutation rate — while each worker runs its own independent/randomizable Nested Criteria Tree with top-weight summary, `View` into editor, `🎲` per-worker and `Randomize Criteria` all-worker controls, `Auto-focus best`, and `Export JSON`, plus `Pigments / Territories / Folding K / Gems & Veins / Hop Rings / Degree` overlays) with an interactive expandable `<details>` Nested Criteria Tree configurator (presets, `🎲` active criteria randomizer, per-branch/leaf checkboxes & weight sliders, and editable `Config JSON`) and 2D force-directed SVG `hg-chem-1` spring-mixture and synthesized-molecule cards.
- `blocksCatalog.js` (mounted by `/blocks-catalog.html`): Interactive 3D WFC architectural prototype, hydrological block, and multi-block seam review catalog.

## Related Components
- [`../flower/README.md`](../flower/README.md)
- [`../world/README.md`](../world/README.md)
- [`../../scripts/README.md`](../../scripts/README.md)
