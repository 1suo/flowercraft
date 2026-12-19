# Procedural Modular World & Hydrology Engine (`src/world/`)

## Generation and persistence

`wfcGenerator.js` retains its import path. generateModularWorld constructs a seeded 5×5 court with a locked outer ring. Orientation, landing, elevation noise and water route vary by seed. The generator reserves stairs, descending channels and pools before allocating planting beds and open plots. recomputeWorldHydrology recalculates flow after edits.

`blocks.js` describes available structures. `modularEcosystem.js` owns the tile array, per-shrine `shrineContexts` map (`tileIndex -> normalizedContext`, keeping `aqueductContext` synced to the primary shrine for legacy compatibility), flow-weighted confluence blending (`blendShrineContexts` / `getContextForTile`), and `specimensByTile` map. `recomputeWorldHydrology` traces per-shrine hydraulic reach across descending/level water channels and records normalized `shrineSources` (`[{ tileIndex, weight }]`) on each tile so each Shrine feeds its connected downstream groves and blends proportionally where channels or splash zones meet. regenerateWorld checks capacity before replacing terrain, preserves ordered shrine chemistries, and assigns retained plants to the highest available groves first. Loading an existing snapshot preserves its layout and per-shrine `shrines` records (falling back to `aqueductContext` on older single-spring saves). The [store](../store/README.md) owns preview and confirmation.

## Water and seasonal ecology

`GROVE_LEDGE_RADIUS` (`0.86` simulation units, matching the `0.48` world-space inner edge of the `0.485` stone planter curb) sets the simulation boundary for new plants, transplanted seedlings and hydrated specimens. `environmentColliders.js` exports `PLANT_WORLD_SCALE` (`0.56`) and `buildGroveEnvironmentColliders(world, tileIndex)`, deriving up to 48 deterministic simulation-space AABBs (with skin padding) covering the grove's own `1.32×1.32` solid stone foundation & soil deck, its 4 raised stone planter curbs, exposed outer parapets and seeded lattice screens, plus adjacent `3×3` neighbor retaining cliffs/decks, closed water-channel bank curbs, `aqueduct`/`sluice` corner piers & bollards, solid `shrine`/`pavilion` superstructure envelopes, pillars, 5-step stairways/balustrades and bridges. `modularEcosystem.js` syncs these colliders onto planted flowers before growth and after any terrain edit or snapshot hydration, re-settling (`step(8)`) any legacy saved specimen whose vertices or stretched spans penetrate architecture (`needsEnvironmentSettle()`). `toSnapshot({ includeCoordinates })` saves each specimen's growth reference and relaxed live pose (see [flower](../flower/README.md)) and supports compact coordinate-stripped fallbacks, and `stepSeason` / `stepSeasonIncremental` accept `{ physicsStepsPerGrow }` for fast multi-season offline catch-up. The [diorama](../components/diorama/README.md) uses `PLANT_WORLD_SCALE` across beds so specimens retain their relative sizes.


`collapseChannels` uses four-bit cardinal masks. Zero denotes dry ground. Each possible branch must connect to a non-lower neighbor closer to the seeded course. Propagation enforces reciprocal ports and reserves at least eight plots for dry uses. The solver tries the smallest remaining domain first and backtracks on contradictions. WFC ends at generation. Subsequent player edits recompute hydrology without replacing blocks.

A bed can drain into an adjacent connected water tile at or below its elevation. A downhill flood fill deduplicates lower receiving beds across forks and level loops. Each season, half the upstream exudate is divided among occupied recipients before basin limits. Diagonal irrigation alone cannot carry metabolites.

Cultivation grants two stone for each occupied grove with at least 45% irrigation. Succession runs mortality (`maxNaturalAge = 220`) before choosing living parents for even-season dispersal (`grow(2)`) to a vacant bed with at least 38% irrigation, resting beds uprooted in the current season so dead plants are never instantaneously overwritten on the same frame. Both modes advance age. Pinned plants survive natural turnover. `stepSeasonIncremental` advances one occupied grove per frame during live auto-seasons and flushes any pending season before terrain edits, spring changes, atomic `stepSeason` calls or snapshots.

## Related Components
- [`../flower/README.md`](../flower/README.md)
- [`../contracts/README.md`](../contracts/README.md)
- [`../store/README.md`](../store/README.md)
- [`../components/README.md`](../components/README.md)
