# Dev Inspection & Studio Entrypoints (`src/dev/`)

## Scope
Browser-only standalone Three.js diagnostic studios served directly by Vite during development without modifying production screens.

## Modules
- `beautyEvolution.js` & `beautyBreedWorker.js` (mounted by `/beauty-evolution.html`): Single-stage Three.js `OrbitControls` Lab pedestal viewer and multi-worker topological/ontogenetic evolution studio powered by `aestheticFitness.js`, `selectionCriteriaConfig.js`, `selectionExpressions.js`, and `cellDifferentiation.js`. Defaults to bit-for-bit reproduction of archived cloud evaluation trajectories (`Eval Cap` via `reproduceEvaluatedFlower` + `buildSettledExtrinsicPhysics`, with unrestricted `3k`/`8k`/`24k` caps one click away) AND defaults the inspector (`Objective: Specimen's Own Evolved AST (Auto)`) to each specimen's own co-evolved `selectionConfig.expressionProgram` and exact archived `expressionEvaluation` / `localScore` (with read-only legacy botanical diagnostics collapsed underneath). Displays an interactive 12-worker **Cloud 12-Core Co-Evolution** status grid (`W1..W12` strategy, generation `gN`, fitness `F`, and AST summary, hot-reloaded every 12s via `☁ Auto-sync`), parent curation (`☆/★ Pick Parent` exporting `selected-parents.json` with parent `selectionConfig.expressionProgram` + `phenotypeSignature`), explicit Spring Mixture selector + `Mutate chem` toggle, 7 diagnostic 3D mesh overlays (including `Proto-Organs`), and a collapsible **Local Browser Sandbox Workers** drawer defaulting to Compositional ASTs.
- `blocksCatalog.js` (mounted by `/blocks-catalog.html`): Interactive 3D WFC architectural prototype, hydrological block, and multi-block seam review catalog.

## Related Components
- [`../flower/README.md`](../flower/README.md)
- [`../world/README.md`](../world/README.md)
- [`../../scripts/README.md`](../../scripts/README.md)
