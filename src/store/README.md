# State Management (`src/store/`)

## Overview
Provides the unified **Edenica** Pinia store (`index.js`), durable `IndexedDB` + quota-safe `localStorage` session persistence (`localPersistence.js`), theme and 3-screen navigation state (`uiStore.js`), and the generated TON DNA Store v5 contract ABI (`DnaStore_DnaStore.ts`).

## Modules
- `localPersistence.js`: Dual local storage layer backed by `IndexedDB` (`edenica-sanctuary-v2` object store `kv` with `1200 ms` open/read timeout) paired with synchronous `localStorage` mirrors (`edenica:world:v2`, `edenica:lineages:v2`, `edenica:session:v2`) and automatic coordinate-stripped compact fallback on `QuotaExceededError`.
- `index.js` (`useStore`):
  - **Local-First Bootstrap & Bounded Offline Catch-Up (`initializeSession`, `advanceOfflineSeasons`):** Hydrates `IndexedDB`/`localStorage` immediately while reconciling `/api/sync` + `/api/lineages` in parallel in the background, restoring full UI/Lab state and advancing up to 60 elapsed offline seasons within a `200 ms` CPU growth budget.
  - **Strict 2-Currency Economy & Anti-Softlock Rescue:**
    - **Pollen (`✿`) sinks:** Lab 4-seedling breeding (`BREED_COSTS`: `28✿` Subtle / `40✿` Balanced / `55✿` Wild, `+12✿` `CHEM_DRIFT_SURCHARGE` when `mutateChemistry` is enabled), `forageWildSeed` (`20✿`, dropping automatically to **`0✿` Free Rescue** via `forageSeedCost` whenever `plantedCount === 0 && lineages.length === 0` or `plantedCount === 0 && pollen < 20`), Shrine Crucible catalysis (`CRUCIBLE_REACTION_COST = 18✿`), geological spring prospecting (`PROSPECT_SPRING_COST = 30✿`), and direct plant booster feeding (`tendPlant`, `8✿`, debited only when basal membrane uptake succeeds). Uprooting a specimen composts `+12✿` (`UPROOT_COMPOST_POLLEN`).
    - **Stone (`◆`) sources & sinks:** Earned from Act I chapters, rotating Royal Commissions (`claimRoyalCommission`), first-discovered *de novo* molecules (`ATLAS_DISCOVERY_STONE = +12◆` per new `structuralKey` in `scanSanctuaryObservables`), seasonal sanctuary upkeep (`+3◆` base + `+3◆` per irrigated living Grove), referrals (`+50◆`), and Telegram Stars packs (`buyStonePack`). Pays for progressive blocks (`isBlockUnlocked` gating `unlockLevel` against `sanctuaryLevel`), parcel expansion (`unlockSelectedParcel`, `autoExpand`), elevation sculpting (`20◆`), and aerial `Sky Decks` (`65◆`, `Lv 6`).
  - **3-Layer Progression & Fair-Play `Guest Stock`:** Projects `cjmState`, `sanctuaryLevel` (`1..12`), and 3 rotating `royalCommissions` (`claimRoyalCommission`, `rerollRoyalCommissions` once per season for free). Imported `EDENICA1:` seeds (`importSeedCode`) and TON market cuttings (`fetchTonMarket`, `importMarketSpecimen`) carry `guestStock: true` (`provenance = 'imported'` / `'market'`); planting and cross-breeding them in Lab produces `'sanctuary'` (`guestStock: false`) offspring, while `scanSanctuaryObservables` strictly evaluates `'sanctuary'` specimens for Royal Commissions, Atlas `+12◆` discoveries, and Personal Records.
  - **Zero-Proxy World, Diegetic Shrine Chemistry & Unbiased Phyto-Lab:** Hosts `EdenicaModularEcosystem` (`ecosystemRef`) and the isolated Lab specimen (`labFlowerRef`) in `shallowRef(markRaw(...))`. Supports 10-step Build Undo (`undoLastBuild`), non-mutating hydrology placement previews (`previewBlockPlacement`), per-shrine world-seeded spring presets (`selectSpringPreset`, `geologicalSprings`), prospecting (`brewNewMolecularSpring`), Crucible reactions (`catalyzeCrucibleReaction`), and unbiased 1- or 2-parent breeding (`generateLabBreedingBatch` with `allowStructuralDrift` & `mutateChemistry`, growing 4 diversity-screened seedlings to mature `age = 34`, plus live `labObservables`).
- `uiStore.js` (`useUiStore`): Manages `activeScreen` (`'garden' | 'lab' | 'lineage'`, normalizing `'codex'` -> `'lineage'` and legacy `'alchemy'` -> `'garden'`), `theme` (`'light' | 'dark'`), `timeOfDay` (`'dawn' | 'noon' | 'sunset' | 'night'`), `soundEnabled`, mutually exclusive `menuOpen` / `stoneMenuOpen` sheets, and priority-ordered `toasts`.
- `DnaStore_DnaStore.ts`: Generated Tact TypeScript wrapper and BOC serializers (`storeDeployDna`, `DnaStore`) for TON DNA Store v5.

## Related Components
- [`../world/README.md`](../world/README.md)
- [`../flower/README.md`](../flower/README.md)
- [`../contracts/README.md`](../contracts/README.md)
- [`../tonconnect/README.md`](../tonconnect/README.md)
- [`../../api/README.md`](../../api/README.md)
