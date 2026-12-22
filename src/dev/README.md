# Dev Inspection & Studio Entrypoints (`src/dev/`)

## Scope
Browser-only standalone Three.js diagnostic studios served directly by Vite during development without modifying production CJM screens.

## Modules
- `beautyEvolution.js` (mounted by `/beauty-evolution.html`): Interactive Three.js multi-viewport studio for the coordinate-free Mesh-Graph Aesthetic Fitness Landscape and 64-niche MAP-Elites archive (`/evolution/beauty-archive.json`), supporting live in-browser evolution steps, color-mode switching (`Pigments`, `Geodesic Hop Rings`, `Degree Curvature`), and 1-click toggling between pure topological graph embeddings and live `PhysicsXPBD` 3D tissue meshes.
- `blocksCatalog.js` (mounted by `/blocks-catalog.html`): Interactive 3D WFC architectural prototype, hydrological block, and multi-block seam review catalog.

## Related Components
- [`../flower/README.md`](../flower/README.md)
- [`../world/README.md`](../world/README.md)
- [`../../scripts/README.md`](../../scripts/README.md)
