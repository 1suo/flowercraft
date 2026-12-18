# Founder Seeds Data (`src/data/`)

## Scope
Provides deterministic biological founder lineages for new Hanging Gardens of Babylon sanctuaries.

## Modules
- `babylonSeeds.js` exports buildFounderLineages(seed = 2026). Each of six genomes samples a nucleotide distribution and variable gene lengths. Seed numbers identify records only.
- `exampleGenotypes.json`: Legacy evaluator checkpoint archive retained for historical reference; active sanctuary seeding uses `babylonSeeds.js`.

## Related Components
- [`../flower/README.md`](../flower/README.md)
- [`../store/README.md`](../store/README.md)
