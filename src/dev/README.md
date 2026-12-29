# Dev Inspection & Studio Entrypoints (`src/dev/`)

## Scope
Browser-only standalone Three.js diagnostic studios served directly by Vite during development without modifying production screens.

## Modules
- `beautyEvolution.js` & `beautyBreedWorker.js` (mounted by `/beauty-evolution.html`): Single-stage Three.js `OrbitControls` Lab pedestal viewer and multi-worker topological/ontogenetic evolution studio powered by `aestheticFitness.js`, `selectionCriteriaConfig.js`, and `cellDifferentiation.js`. Features the expandable `<details>` **Nested Criteria Tree** configurator (5 presets + `🎲` randomizer + JSON config editor), explicit Spring Mixture selector + `Mutate chem` toggle + 2D SVG molecule graphs, `1..8` live WebWorkers with independent per-worker randomized criteria (`Start/Stop Evolve`, `Breed 8`), 7 diagnostic 3D mesh overlays (`Pigments`, `Proto-Organs`, `Territories`, `Folding K`, `Gems & Veins`, `Hop Rings`, `Degree`), fast-substepped `age = 1000` preview loading, and the **Cloud Round Breeding (12-Core)** curation panel (`☆/★ Pick Parent`, `Worker Tree` inspector, `selected-parents.json` export, and copyable `scripts/evolve-round.mjs` next-round launch command).
- `blocksCatalog.js` (mounted by `/blocks-catalog.html`): Interactive 3D WFC architectural prototype, hydrological block, and multi-block seam review catalog.

## Related Components
- [`../flower/README.md`](../flower/README.md)
- [`../world/README.md`](../world/README.md)
- [`../../scripts/README.md`](../../scripts/README.md)
