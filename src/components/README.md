# Solar Lithic UI, Isometric 3D World & CJM Screens (`src/components/`)

## Garden

`diorama/BabylonDiorama.vue` fills the viewport between `TopSanctuaryBar.vue` (`48px`) and `BottomCjmNav.vue` (`52px`), rendering the active ecosystem or temporary layout preview. [The diorama](diorama/README.md) merges unlocked parcel geometry from `terraceMesh.js` into a single static draw call while mounting living [simulation](../flower/README.md) meshes at `GARDEN_FLOWER_SCALE` on occupied groves.

`hud/GardenOverlay.vue` presents the selected parcel inspector (including `Clear` back to open terrace, elevation sculpting, rotation, pinning, and sowing), active milestone prompt, layout seed preview, and bottom build dock. `TopSanctuaryBar.vue` displays resource balances, season count, and click-dismissible global settings (`Garden mode`, `Auto-seasons`, `Theme`).

## Lab, Spring & Lineage

- `screens/PhytoLabScreen.vue`: Close-up 3D pedestal studio with raycast cell inspection (`Inspect cells`), `+1/+5/Reset` stepping, `Plant in Garden`, vitality bars, a compact visual genome expression strip, intracellular compound swatches, and 4-seedling crossover/mutation breeding (`SpecimenMiniPreview.vue`).
- `screens/AlchemyScreen.vue`: Active spring infusion slider, four deterministic presets, pathway-first reaction runner (hiding `Compound B` for single-compound pathways and previewing product formulas/tints), and 2D molecular graphs (`MoleculeGraphCard.vue`).
- `screens/LineageScreen.vue`: Interactive SVG ancestry DAG, lineage cards showing human parentage and spring provenance, milestone progress, `EDENICA1:` seed import/share, and TonConnect DNA Store v5 minting.

## Related Components
- [`../world/README.md`](../world/README.md)
- [`../flower/README.md`](../flower/README.md)
- [`../store/README.md`](../store/README.md)
- [`../tonconnect/README.md`](../tonconnect/README.md)
