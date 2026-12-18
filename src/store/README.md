# State Management (`src/store/`)

## Overview
Provides a single unified Pinia sanctuary store (`index.js`) plus transient UI state (`uiStore.js`) and the generated TON DNA Store v5 contract ABI (`DnaStore_DnaStore.ts`).

## Modules
- `index.js` (`useStore`):
  - **Dual-Mode Session Bootstrap (`initializeSession`)**: Detects Telegram Mini App `initData` via `retrieveRawInitData()`. Inside Telegram, authenticates against `/api/sync` and hydrates cloud `sanctuary` + `royalArchive` records from `/api/lineages`. Outside Telegram (standalone browser or local development), boots immediately into a durable `localStorage` session (`babylon:sanctuary:v1`, `babylon:archive:v1`) seeded with 6 founder lineages across the 14 terraces.
  - **Zero-Proxy 60 FPS Simulation Hosting**: Wraps the live `HangingGardensEcosystem` in `shallowRef(markRaw(...))` and drives computed UI projections (`terraceSlots`, `selectedTelemetry`, `ecosystemStats`, `ecosystemHistory`, `aqueductSummary`) via an explicit `simRevision` counter so Vue never proxies `Float32Array` XPBD buffers.
  - **Hybrid Selection & Aqueduct Actions**: Exposes natural season stepping, Royal Keeper pinning, composting, 1- and 2-parent `screenDiverseMutationBatch` breeding, terrace basin targeting, aqueduct preset/procedural/drift chemistry controls, and portable `BABYLON1:<base64url>` seed export/import.
  - **TonConnect Proof & DNA Store v5 Minting**: Implements challenge/verify/restore/revoke callbacks consumed by `src/tonconnect/` and `mintLineageToTon()` (`saveLineage` -> `/api/previews` 256×256 WebP upload -> `prepareMint` -> TonConnect `DeployDna` -> `attachTon`).
- `uiStore.js` (`useUiStore`): Manages active HUD tab (`inspect | breed | aqueduct | archive`), Three.js pixel shader scale (`1 | 2 | 3`), Bayer dither strength, summit hologram visibility, and short-lived status toasts.
- `DnaStore_DnaStore.ts`: Generated Tact TypeScript wrapper and BOC serializers (`storeDeployDna`, `DnaStore`) for TON DNA Store v5.

## Related Components
- [`../flower/README.md`](../flower/README.md)
- [`../contracts/README.md`](../contracts/README.md)
- [`../tonconnect/README.md`](../tonconnect/README.md)
- [`../../api/README.md`](../../api/README.md)
