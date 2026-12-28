# Procedural Modular World, Microclimates & Ecology (`src/world/`)

## Generation and Persistence

The layout solver combines macro-scale 2-octave 3D fBm noise (`noise.js`), four 360° sculptural massing archetypes (`citadel`, `twin_peaks`, `cloister`, `cascade_ridge`), a 2-pass 3D Cellular Automata shaping pass (`B456/S23456`), and a 6-face Connection-Profile + 3D-diagonal-pattern WFC solver (`wfc3d.js`, 37 directed prototypes across `wall`, `column`, `hanging` decks, `arcade`, `buttress`, `loggia`, `stair`, and `air`). Multi-layer playable surfaces (`tiles[0..48]` plus stacked upper tiles at `index >= 49`) feed 3D hydrology (`recomputeWorldHydrology`), allowing gardens and waterfalls across stacked levels in the same `(x, z)` column. Snapshots retain elevations, `voxelColumn` prototype stacks, per-shrine `shrines` chemistry records, and living specimen coordinates/poses.

New sanctuaries start on the unlocked 3×3 central court while shuffles (`generateModularWorld`) solve all 49 base columns across 4–8 tiers using owned `parcels` and `noiseScale` (`0..1`). `ownedParcels()` excludes stacked upper decks from parcel prices, `expansionPlan` quotes sequential cardinal boundary batches, and `unlockParcels` joins foundations, masks, hydrology, and colliders atomically.

## Progressive Blocks, Confluence Hydrology & Microclimates

`blocks.js` defines the architectural catalog with **zero passive currency printing** (`yieldPerSeason: { pollen: 0, stone: 0 }` on every block) and rank-gated unlocks (`unlockLevel`):
- **Core & Hydraulic (`Lv 1..4`):** `grove` (`Lv 1`, `25◆`), `aqueduct` (`Lv 1`, `30◆`), `canal` (`Lv 1`, `25◆`), `stair` (`Lv 1`, `35◆`), `apiary` (`Lv 2`, `55◆`, `+35%` pollination radius `2`), `sluice` (`Lv 3`, `50◆`, `75%` upstream metabolite `exudateCarry` vs `50%` on ordinary channels), and `shrine` (`Lv 4`, `150◆ + 80✿`, spring source & Crucible reactor).
- **Microclimate Modifiers (`Lv 5..6`):** `pillar` (**Sun Pillar**, `Lv 5`, `65◆`, `+22%` light radius `1`) and `pavilion` (**Shade Pavilion**, `Lv 6`, `95◆ + 40✿`, `-18%` sun, `+20%` moisture retention, `+25%` pollination aura radius `1`).

`recomputeWorldHydrology` (`wfcGenerator.js`) computes descending/level water reach, normalized multi-shrine `shrineSources` (`[{ tileIndex, weight }]`) for proportional confluence blending (`blendShrineContexts`), `upstreamCarry` (`0.75` when routed through a `sluice`, `0.5` otherwise) for downhill root-exudate transfer across connected beds, and per-tile `microclimate` (`lightMod` clamped `0.55..1.45`, `moistureMod` clamped `0.75..1.40`) applied directly to planted `Flower` photosynthesis and evaporation rates. `modularEcosystem.js` derives world-seeded geological springs (`getGeologicalSprings()` via `generateGeologicalSprings(this.seed, 4)`), manages per-shrine `shrineContexts`, and syncs up to 48 deterministic simulation-space AABBs per grove (`environmentColliders.js`, `GROVE_LEDGE_RADIUS = 0.86`, `PLANT_WORLD_SCALE = 0.56`).

## Unified Per-Bed Seasonal Ecology & Pollinators

There is no global Cultivation vs Succession mode switch; every bed runs under one unified seasonal loop (`stepSeason` / `stepSeasonIncremental`):
- **Pollen & Stone Upkeep:** Only living planted Groves and nearby foraging Apiary bees (`pollinators.js`, initialized with neutral `[0.5, 0.5, 0.5]` color preference that drifts toward high-nectar flowers) yield **Pollen (`✿`)**. Cultivated courts yield **Stone (`◆`)** purely from active stewardship (`+3◆` base sanctuary quarry + `+3◆` per irrigated living Grove with `irrigation >= 0.35`).
- **`★ Kept` (`pinned: true`) vs `☆ Open` (`pinned: false`) & Nursery Beds:** Manually planted/sown specimens default to `★ Kept` (`pinned: true`), surviving indefinitely as perennials. Unpinned (`☆ Open`) specimens turn over naturally past `maxNaturalAge = 220`, enriching bed soil by `+0.25` (`soilEnrichment`, resting the bed for the current season). On even seasons, empty Groves with `irrigation >= 0.38` act as **Nursery Beds**, catching wild bee cross-seedlings (`pinned: false`, `grow(2)`) from living sanctuary parents.

## Related Components
- [`../flower/README.md`](../flower/README.md)
- [`../contracts/README.md`](../contracts/README.md)
- [`../store/README.md`](../store/README.md)
- [`../components/README.md`](../components/README.md)
