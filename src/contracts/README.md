# Application Contracts (`src/contracts/`)

## Scope
Environment-neutral executable contracts shared by the Vue client (`src/store/`) and Vercel serverless functions (`api/`). Contains pure data normalization, progression projection, validation, and encoding helpers with zero I/O.

## Modules
- `SPEC.md`: Normative immutability, workspace ownership, and TON DNA Store v5 composition identity rules.
- `cjm.js`: Defines the 5 independently credited **Edenica** Customer Journey Map milestones (`CJM_CHAPTERS`: `Aqueduct Ascent`, `Phyto-Lab Ontogenesis`, `Artificial Selection`, `Molecular Spring`, `Hanging Gardens Expansion`), sanctuary level formula (`computeSanctuaryLevel`, `LVL 01..12`), and pure state projector (`projectCjmState`). The active chapter is the first incomplete milestone or `null` after completion.
- `sanctuaryState.js`: Normalizes the `49`-tile (`7×7`) `edenica-modular-1` sanctuary persistence record (`version`, `revision`, `seed`, `season`, `amberYield`, `naturalSelectionEnabled`, `resources: { water, flora, stone }`, `cjmProgress`, `aqueductContext`, `tiles[0..48]`, `specimens`).
- `lineage.js`: Immutable workspace lineage and context constructors (`createLineageObject`, `createContextObject`), reversible UUID-v4 <-> unsigned 128-bit TON node encoding (`nodeIdToUint128`, `nodeIdFromUint128`), and the 16,000-byte genotype cap (`MAX_CHAIN_GENOTYPE_BYTES`).
- `userState.js`: Normalizes and validates the revisioned `UserSnapshot` (`id`, `telegramId`, `name`, `username`, `photoUrl`, `walletAddress`, `stateRevision`, `amber`, `mintedLineages`, `updatedAt`).
- `preview.js`: Shared 256×256 / 32 KiB WebP capture constants and content-addressed `minted-flower-previews/sha256/<digest>.webp` path builder.
- `tonAddress.js`: Canonical raw TON address comparison and TEP-2 user-friendly destination formatting for wallet messages.
- `tonProtocol.js`: DNA Store v5 protocol tuple validator (`version === 5`, `thumbnailCodec === 0x55`, `thumbnailHashFunction === 0x12`).
- `tonRpc.js`: Shared anonymous TON Center 1.1s getter pacing and 429 retry gate.

## Related Components
- [`../world/README.md`](../world/README.md)
- [`../store/README.md`](../store/README.md)
- [`../../api/README.md`](../../api/README.md)
