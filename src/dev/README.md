# Dev Inspection & Studio Entrypoints (`src/dev/`)

## Scope
Browser-only standalone Three.js diagnostic studios served directly by Vite during development without modifying production screens.

## Modules
- In the visual AST composer, Organization controls the [structural score](../flower/README.md) for the active objective. Open and Separated report graph and pose measurements. The multiplier includes the selected weight. Editing a local objective leaves the [cloud round](../../scripts/README.md) unchanged.
- `beautyEvolution.js`, `astComposerUi.js` & `beautyBreedWorker.js` (mounted by `/beauty-evolution.html`): Single-stage Three.js `OrbitControls` Lab pedestal viewer and multi-worker topological/ontogenetic evolution studio powered by `aestheticFitness.js`, `selectionCriteriaConfig.js`, `selectionExpressions.js`, and `cellDifferentiation.js`. Defaults to bit-for-bit reproduction of archived cloud evaluation trajectories (`Eval Cap` via `reproduceEvaluatedFlower` + `buildSettledExtrinsicPhysics`, with unrestricted `3k`/`8k`/`24k` caps one click away) AND defaults the inspector (`Objective: Specimen's Own Evolved AST (Auto)`) to each specimen's own co-evolved `selectionConfig.expressionProgram` rendered via `astComposerUi.js` as human-readable visual cards with an expandable **Visual Compositional AST Builder** (add/duplicate/delete clauses, pick any of the 31 observable fields across 8 families, chain spatial transforms & `hops`/`% Diam` scales, toggle developmental `Δt`, apply `Where` quantile region masks, tune preference goals or `◎ Fit` thresholds around the active specimen, adjust `Novelty`/`Underrep` weights, or start from 4 curated compositional templates). Displays an interactive 12-worker **Cloud 12-Core Co-Evolution** status grid (`W1..W12`, hot-reloaded every 12s via `☁ Auto-sync`), parent curation (`☆/★ Pick Parent` exporting custom-composed or worker ASTs inside `selected-parents.json`), explicit Spring Mixture selector + `Mutate chem` toggle, 7 diagnostic 3D mesh overlays, and a collapsible **Local Browser Sandbox Workers** drawer.
- `blocksCatalog.js` (mounted by `/blocks-catalog.html`): Interactive 3D WFC architectural prototype, hydrological block, and multi-block seam review catalog.

## Related Components
- [`../flower/README.md`](../flower/README.md)
- [`../world/README.md`](../world/README.md)
- [`../../scripts/README.md`](../../scripts/README.md)
