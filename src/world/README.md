# Procedural Modular World & Hydrology Engine (`src/world/`)

## Overview
Implements **Edenica**'s procedural isometric Hanging Gardens world generator, modular building blocks catalog, Wave Function Collapse (WFC) architectural solver, directed downhill river/aqueduct hydrology, and seasonal botanical ecosystem (`EdenicaModularEcosystem`).

## Core Modules
- `noise.js`: Deterministic 2D gradient noise (`valueNoise2D`), multi-octave fractional Brownian motion (`fbm2D`), and `generateSteppedElevationGrid(size, seed)` producing stepped `0..3` acropolis terrace elevations across the `7×7` (`49`-tile) sanctuary grid (inner `5×5` unlocked at start; outer `24` parcels purchasable).
- `blocks.js`: Modular unit catalog (`BLOCK_TYPES`, `BUILDABLE_BLOCK_LIST`, `getBlockDef`, `parcelUnlockCost`) with build costs (`stone`, `water`, `flora`), level gates (`unlockLevel`), seasonal yields, and hydrological/prestige traits:
  - **Level 01:** `plaza` (Alabaster Terrace), `pillar` (Fluted Pillar, +18% neighbor prestige), `aqueduct` (Lapis Aqueduct channel), `grove` (Palm Grove / Botanical planter bed), `sluice` (Waterfall Sluice cascade), `stair` (Terrace Stairway), `canal` (Lotus Canal Basin).
  - **Level 02:** `pavilion` (Colonnade Pavilion, 4-column sanctuary +35% aura).
  - **Level 03:** `shrine` (Temple Spring Shrine, perennial water source +40% aura).
- `wfcGenerator.js`:
  - `generateModularWorld({ seed, size })`: Combines stepped Noise elevation with a seeded search for a five-tile route avoiding the central pavilion. The channel descends through tiers 3, 3, 2, 1 and 0. Higher ground faces away from the initial camera. Generation uses, elevation-transition `stair` placement, and minimum-domain Wave Function Collapse over remaining tiles. Dry core channels become plazas. Starter beds are chosen using computed irrigation, with six groves and at least two receiving 45% water or more.
  - `recomputeWorldHydrology(world)`: Live Breadth-First Search propagating water downhill from every `shrine` (`flow = 1.0`) through `aqueduct`, `sluice`, and `canal` blocks (`N/E/S/W` connection bitmask + vertical `waterfallDrop`), computing grove `irrigation`, `sunlight`, `prestigeBonus`, and `upstreamIndices` for top-down secondary metabolite cascades.
- `modularEcosystem.js` (`EdenicaModularEcosystem`):
  - Hosts living `Flower` organisms (`src/flower/`) on `grove` tiles, modular block placement/rotation/elevation sculpting (`setTileBlock`, `rotateTile`, `raiseOrLowerTileElevation`), and outer territory expansion (`unlockTileParcel`).
  - `stepSeason()` harvests architectural and hydrological `water / flora / stone` yields, grows planted groves top-down (`elevation 3 -> 0`) with leached upstream chromophore cascades, protects pinned specimens, composts senescent/maladapted unpinned plants, and disperses cross-pollinated `hg01` seeds into open irrigated groves.
  - `canPlant` accepts empty unlocked groves. Construction protects occupied beds and the last unlocked shrine. Regeneration leaves the world unchanged if the new layout cannot house every living specimen.
  - Serializes and restores complete worlds via `edenica-modular-1` snapshots (`toSnapshot`, `hydrateFromSnapshot`).

## Related Components
- [`../flower/README.md`](../flower/README.md)
- [`../contracts/README.md`](../contracts/README.md)
- [`../store/README.md`](../store/README.md)
- [`../components/README.md`](../components/README.md)
