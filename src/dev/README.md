# Dev Inspection & Studio Entrypoints (`src/dev/`)

## Scope
Browser-only standalone Three.js diagnostic studios served directly by Vite during development without modifying production screens.

## Modules
- `beautyEvolution.js` & `beautyBreedWorker.js` (mounted by `/beauty-evolution.html`): Single-stage Three.js `OrbitControls` Lab pedestal viewer and multi-worker topological/ontogenetic evolution studio powered by `aestheticFitness.js`, `selectionCriteriaConfig.js`, `selectionExpressions.js`, and `cellDifferentiation.js`. Defaults to bit-for-bit reproduction of archived cloud evaluation trajectories (`Eval Cap` via `reproduceEvaluatedFlower` + `buildSettledExtrinsicPhysics`, with unrestricted `3k`/`8k`/`24k` caps one click away), deduplicates `roundMeta.workerChampions` / `diverseChampions` / `archiveElites`, displays both shared `referenceScore` and worker-specific `localScore`, hot-reloads new cloud checkpoints every 12s via `☁ Auto-sync`, and provides the live **Compositional Field-Operator AST** clause inspector & interactive weight editor alongside the expandable `<details>` 24-criterion **Nested Criteria Tree**, explicit Spring Mixture selector + `Mutate chem` toggle, `1..8` live WebWorkers, 7 diagnostic 3D mesh overlays (including `Proto-Organs`), and **Cloud Round Breeding (12-Core)** parent curation (`☆/★ Pick Parent` preserving both parent `genotypeHex`/`context` and co-evolved `selectionConfig.expressionProgram` + `phenotypeSignature` inside `selected-parents.json`, plus `Worker AST` inspector).
- `blocksCatalog.js` (mounted by `/blocks-catalog.html`): Interactive 3D WFC architectural prototype, hydrological block, and multi-block seam review catalog.

## Related Components
- [`../flower/README.md`](../flower/README.md)
- [`../world/README.md`](../world/README.md)
- [`../../scripts/README.md`](../../scripts/README.md)
