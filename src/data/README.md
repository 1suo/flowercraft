# Founder & Wild Seeds Data (`src/data/`)

## Scope
Provides unbiased first-principles `hg01` genotype foraging and deterministic starter founder lineages for new sanctuaries.

## Modules
- `babylonSeeds.js`:
  - `forageWildGenotype(seed, context)`: Samples unbiased random `hg01` genomes (`2..5` genes, random lengths, uniform base probabilities, zero hardcoded opcode guilds) and screens candidates strictly for basic thermodynamic survival (`cells >= 5` and living cellular energy after 16 ticks under `context`).
  - `buildFounderLineages(seed = 2026, context)`: Produces six deterministic starter founder records via `forageWildGenotype` with neutral specimen numbers (`Founder I`–`Founder VI`).
- `exampleGenotypes.json`: Historical genotype archive retained for backward-compatible snapshot tests; active sanctuary seeding uses `babylonSeeds.js`.

## Related Components
- [`../flower/README.md`](../flower/README.md)
- [`../store/README.md`](../store/README.md)
