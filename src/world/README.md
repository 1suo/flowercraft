# Procedural Modular World & Hydrology Engine (`src/world/`)

## Generation and persistence

`wfcGenerator.js` retains its import path. generateModularWorld constructs a seeded 5×5 court with a locked outer ring. Orientation, landing, elevation noise and water route vary by seed. The generator reserves stairs, descending channels and pools before allocating planting beds and open plots. recomputeWorldHydrology recalculates flow after edits.

`blocks.js` describes available structures. `modularEcosystem.js` owns the tile array, spring context and specimensByTile map. regenerateWorld checks capacity before replacing terrain and assigns retained plants to the highest available groves first. Loading an existing snapshot preserves its layout. The [store](../store/README.md) owns preview and confirmation.

## Water and seasonal ecology

GROVE_LEDGE_RADIUS sets the simulation boundary for new plants, transplanted seedlings and hydrated specimens. The [diorama](../components/diorama/README.md) uses a fixed scale across beds so specimens retain their relative sizes.


`collapseChannels` uses four-bit cardinal masks. Zero denotes dry ground. Each possible branch must connect to a non-lower neighbor closer to the seeded course. Propagation enforces reciprocal ports and reserves at least eight plots for dry uses. The solver tries the smallest remaining domain first and backtracks on contradictions. WFC ends at generation. Subsequent player edits recompute hydrology without replacing blocks.

A bed can drain into an adjacent connected water tile at or below its elevation. A downhill flood fill deduplicates lower receiving beds across forks and level loops. Each season, half the upstream exudate is divided among occupied recipients before basin limits. Diagonal irrigation alone cannot carry metabolites.

Cultivation grants two stone for each occupied grove with at least 45% irrigation. Succession runs mortality before choosing living parents for even-season dispersal to a vacant bed with at least 38% irrigation. Both modes advance age. Pinned plants survive natural turnover. `stepSeasonIncremental` advances one occupied grove per frame during live auto-seasons and flushes any pending season before terrain edits, spring changes, atomic `stepSeason` calls or snapshots.

## Related Components
- [`../flower/README.md`](../flower/README.md)
- [`../contracts/README.md`](../contracts/README.md)
- [`../store/README.md`](../store/README.md)
- [`../components/README.md`](../components/README.md)
