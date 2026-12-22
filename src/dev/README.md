# Dev Inspection & Studio Entrypoints (`src/dev/`)

## Scope
Browser-only standalone Three.js diagnostic studios served directly by Vite during development without modifying production CJM screens.

## Modules
- `beautyEvolution.js` (mounted by `/beauty-evolution.html`): Interactive Three.js studio for the coordinate-free Mesh-Graph Aesthetic Fitness Landscape and 64-niche MAP-Elites archive (`/evolution/beauty-archive.json`). Pairs a Hero 3D Growth Timeline Player (`Age 0..80` checkpoint-cached timeline scrubber, `⏮ 0`, `◀ -1`, `▶ Play/Pause`, `+1`, `+5`, `0.5×..12×` speeds, continuous 60 Hz `PhysicsXPBD.relax(dt)` + `updateTissuePositions` smoothing on stone plinths) with a 2D force-directed SVG Molecular Graph & Beer-Lambert Chemistry Inspector showing both the co-evolved `hg-chem-1` Spring Mixture Used (`infusionRate`, formulas, molar concentrations, open valences, traits) and live in-cell synthesized reaction products at the current age, plus gallery spring-mixture strips and live in-browser MAP-Elites stepping.
- `blocksCatalog.js` (mounted by `/blocks-catalog.html`): Interactive 3D WFC architectural prototype, hydrological block, and multi-block seam review catalog.

## Related Components
- [`../flower/README.md`](../flower/README.md)
- [`../world/README.md`](../world/README.md)
- [`../../scripts/README.md`](../../scripts/README.md)
