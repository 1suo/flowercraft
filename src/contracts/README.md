# Application Contracts (`src/contracts/`)

## Scope
Environment-neutral executable contracts shared by the Vue client (`src/store/`) and Vercel serverless functions (`api/`). Contains pure data normalization, progression projection, validation, and encoding helpers with zero I/O.

## Modules
- `SPEC.md`: Normative immutability, workspace ownership, and TON DNA Store v5 composition identity rules.
- `cjm.js` credits accepted feeding, growth, breeding, spring use and expansion independently. The first unfinished chapter supplies the guide.
- `sanctuaryState.js`: Normalizes the `49`-tile (`7×7`) `edenica-modular-1` sanctuary persistence record (`version`, `revision`, `seed`, `season`, `simSpeed`, `savedAt`, `amberYield`, `naturalSelectionEnabled`, `resources: { pollen, stone }`, `cjmProgress`, `aqueductContext`, per-shrine `shrines: [{ tileIndex, context }]`, `tiles[0..48]`, `specimens`).
- `lineage.js`: Immutable workspace lineage and context constructors (`createLineageObject`, `createContextObject`), reversible UUID-v4 <-> unsigned 128-bit TON node encoding (`nodeIdToUint128`, `nodeIdFromUint128`), and the 16,000-byte genotype cap (`MAX_CHAIN_GENOTYPE_BYTES`).
- `userState.js`: Normalizes and validates the revisioned `UserSnapshot` (`id`, `telegramId`, `name`, `username`, `photoUrl`, `walletAddress`, `stateRevision`, `amber`, `purchasedStone`, `mintedLineages`, `invitedBy`, `invitedCount`, `updatedAt`) and shared `ref_<telegramId>` referral helpers.
- `preview.js`: Shared 256×256 / 32 KiB WebP capture constants and content-addressed `minted-flower-previews/sha256/<digest>.webp` path builder.
- `tonAddress.js`: Canonical raw TON address comparison and TEP-2 user-friendly destination formatting for wallet messages.
- `tonProtocol.js`: DNA Store v5 protocol tuple validator (`version === 5`, `thumbnailCodec === 0x55`, `thumbnailHashFunction === 0x12`).
- `tonRpc.js`: Shared anonymous TON Center 1.1s getter pacing and 429 retry gate.

## Related Components
- [`../world/README.md`](../world/README.md)
- [`../store/README.md`](../store/README.md)
- [`../../api/README.md`](../../api/README.md)
