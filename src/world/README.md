# Procedural Modular World & Hydrology Engine (`src/world/`)

## Generation and persistence

`wfcGenerator.js` retains its import path. generateModularWorld constructs a seeded 5×5 court with a locked outer ring. Orientation, landing, elevation noise and water route vary by seed. The generator reserves stairs, descending channels and pools before allocating planting beds and open plots. recomputeWorldHydrology recalculates flow after edits.

`blocks.js` describes available structures. `modularEcosystem.js` owns the tile array, spring context and specimensByTile map. regenerateWorld checks capacity before replacing terrain and assigns retained plants to the highest available groves first. Loading an existing snapshot preserves its layout. The [store](../store/README.md) owns preview and confirmation.

## Related Components
- [`../flower/README.md`](../flower/README.md)
- [`../contracts/README.md`](../contracts/README.md)
- [`../store/README.md`](../store/README.md)
- [`../components/README.md`](../components/README.md)
