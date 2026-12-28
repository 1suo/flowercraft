# Application Contracts (`src/contracts/`)

## Scope
Environment-neutral executable contracts shared by the Vue client (`src/store/`) and Vercel serverless functions (`api/`). Contains pure data normalization, 3-layer progression & Royal Commission projection, validation, and encoding helpers with zero I/O.

## Modules
- `SPEC.md`: Normative immutability, workspace ownership, and TON DNA Store v5 composition identity rules.
- `cjm.js`: Defines the **3-Layer Progression & Fair-Play Contract** (`Lv 1..12`):
  - **Layer 1 — Act I Sanctuary Foundations (`CJM_CHAPTERS`):** 5 onboarding chapters (`channel-waters`, `apiary-harvest`, `royal-breeding`, `alchemical-spring`, `hanging-grandeur`) crediting irrigation/tending, seasonal pollen harvest, Lab offspring adoption, Shrine spring infusion/catalysis, and parcel expansion/elevation sculpting in any order.
  - **Layer 2 — Rotating Royal Commissions (`projectRoyalCommissions`, `COMMISSION_ARCHETYPES`):** Deterministic 3-slot commission board (`seed`, `completedCount`, `rerollNonce`, `claimedIds`) evaluating non-destructive emergent biophysical observables (`observables.js`: *de novo* molecular synthesis, vascular canopy reach, spectral purity, structural complexity, pigment density, cyclic ring synthesis, kinetic turgor vitality, and multi-lineage harmony) strictly across `'sanctuary'` (`!guestStock`) living specimens.
  - **Layer 3 — Emergent Molecular Atlas & Rank Unlocks (`RANK_UNLOCK_TRACK`, `normalizeAtlasRecords`):** Tracks unique *de novo* synthesized molecular `structuralKey` discoveries (`discoveredMolecules`), 6 Sanctuary Personal Records (`maxCells`, `maxHeight`, `maxMolecularComplexity`, `maxSpectralPurity`, `maxSynthesizedCount`, `maxSymmetry`), and `sanctuaryLevel` (`1..12`) unlocking progressive blocks (`Apiary`, `Sluice`, `Spring Shrine`, `Sun Pillar`, `Shade Pavilion`, `Sky Deck`).
- `sanctuaryState.js`: Normalizes the `49`-tile (`7×7`) `edenica-modular-1` sanctuary persistence record (`version`, `revision`, `seed`, `season`, `simSpeed`, `savedAt`, `amberYield`, `resources: { pollen, stone }`, `cjmProgress` via `normalizeCjmProgress` including `commissionsClaimed`, `commissionRerollNonce`, `lastRerollSeason`, `claimedCommissionIds`, `discoveredMolecules`, and `personalRecords`, `aqueductContext`, per-shrine `shrines: [{ tileIndex, context }]`, `tiles`, `specimens`).
- `lineage.js`: Immutable workspace lineage and context constructors (`createLineageObject`, `createContextObject`), reversible UUID-v4 <-> unsigned 128-bit TON node encoding (`nodeIdToUint128`, `nodeIdFromUint128`), and the 16,000-byte genotype cap (`MAX_CHAIN_GENOTYPE_BYTES`).
- `userState.js`: Normalizes and validates the revisioned `UserSnapshot` and shared `ref_<telegramId>` referral helpers.
- `preview.js`: Shared 256×256 / 32 KiB WebP capture constants and content-addressed `minted-flower-previews/sha256/<digest>.webp` path builder.
- `tonAddress.js`, `tonProtocol.js`, `tonRpc.js`: Canonical raw/TEP-2 TON address helpers, DNA Store v5 protocol tuple validator, and shared TON Center 1.1s getter pacing.

## Related Components
- [`../world/README.md`](../world/README.md)
- [`../store/README.md`](../store/README.md)
- [`../../api/README.md`](../../api/README.md)
