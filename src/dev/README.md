# Dev Inspection & Studio Entrypoints (`src/dev/`)

## Scope
Browser-only standalone Three.js diagnostic studios served directly by Vite during development without modifying production screens.

## Modules
- `beautyEvolution.js` & `beautyBreedWorker.js` (mounted by `/beauty-evolution.html`): Single-stage Three.js `OrbitControls` Lab pedestal viewer and multi-worker emergent morphology explorer driven by first-principles `observables.js` (`extractEmergentObservables`, `createGraphOnlyFlower`, `runEmergentExploration`) and world-seeded geological springs (`generateGeologicalSprings`), supporting live `PhysicsXPBD.relax(dt, compute, { rate })` unfolding (`Grow once`, `Auto`, `1×/4×/24×`, `Restart`, `Mature`, `Cap 3k/8k/24k`, `Breed 8`, `Start/Stop Evolve` across `1..8` WebWorkers, `Export JSON`, diagnostic mesh overlays, and 2D SVG `hg-chem-1` spring and *de novo* synthesized molecule graphs).
- `blocksCatalog.js` (mounted by `/blocks-catalog.html`): Interactive 3D WFC architectural prototype, hydrological block, and multi-block seam review catalog.

## Related Components
- [`../flower/README.md`](../flower/README.md)
- [`../world/README.md`](../world/README.md)
- [`../../scripts/README.md`](../../scripts/README.md)
