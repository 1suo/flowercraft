# Founder Seeds Data (`src/data/`)

## Scope
Provides deterministic biological founder lineages for new Hanging Gardens of Babylon sanctuaries.

## Modules
- `babylonSeeds.js`: Exports `buildFounderLineages()`, producing 6 curated `hg01` GeneVM founder genotypes (`Ishtar Star Lotus`, `Marduk Solar Frond`, `Euphrates Hanging Vine`, `Chaldean Lapis Fern`, `Akitu Coral Plume`, `Nocturne Canal Calyx`) paired with their signature `hg-chem-1` Babylonian aqueduct infusions across Tiers 3, 2, and 1.
- `exampleGenotypes.json`: Legacy evaluator checkpoint archive retained for historical reference; active sanctuary seeding uses `babylonSeeds.js`.

## Related Components
- [`../flower/README.md`](../flower/README.md)
- [`../store/README.md`](../store/README.md)
