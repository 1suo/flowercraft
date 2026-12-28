# State Management (`src/store/`)

The optional castleForm in a modular snapshot restores the selected generator form. Old gardens default to Auto. [Reel presets](../world/locations.js) use previewLayout with the owned base parcels and minimum capacity for existing specimens.

New gardens start in Cultivation with the overview visible. previewLayout takes a seed and transfers the preview world on acceptance. showCare selects a living specimen. tendPlant spends eight Flora and credits plantsTended only after uptake succeeds.

## Overview
Provides the unified **Edenica** Pinia store (`index.js`), durable `IndexedDB` + quota-safe `localStorage` session persistence (`localPersistence.js`), theme and CJM screen navigation state (`uiStore.js`), and the generated TON DNA Store v5 contract ABI (`DnaStore_DnaStore.ts`).

## Modules
- `localPersistence.js`: Dual local storage layer backed by `IndexedDB` (`edenica-sanctuary-v2` object store `kv`, with `1200 ms` open/read timeout + `onblocked` fallback so locked WebViews never stall startup) paired with synchronous `localStorage` mirrors (`edenica:world:v2`, `edenica:lineages:v2`, `edenica:session:v2`) and automatic coordinate-stripped compact fallback on `QuotaExceededError`.
- `index.js` (`useStore`):
  - **Local-First Session Bootstrap & Time-Budgeted Offline Catch-Up (`initializeSession`, `advanceOfflineSeasons`)**: Reads `IndexedDB` (timed) + `localStorage` first (guarded by `hydratingSession`), renders immediately when a local snapshot exists while reconciling `/api/sync` + `/api/lineages` in parallel in the background (with `AbortController` timeouts), restores full UI & Phyto-Lab session state, and advances bounded offline seasons (`advanceOfflineSeasons`, up to `60` seasons credited with at most `6` biological steps capped to a `200 ms` CPU budget and analytic harvest for any remaining seasons) so startup stays sub-second even on mature gardens.
  - **Sanctuary Economy & CJM Milestones**: Tracks `resources` (`pollen`, `stone`, migrating legacy `flora`), Telegram Stars Stone packs (`buyStonePack` with post-payment `/api/sync` retry), `cjmProgress`, and reactive `cjmState` / `sanctuaryLevel`, automatically granting resource rewards as each of the 5 CJM chapters completes.
  - **Zero-Proxy Modular World & Phyto-Lab Hosting**: Wraps both `EdenicaModularEcosystem` (`ecosystemRef`) and the close-up `Phyto-Lab` specimen (`labFlowerRef`) in `shallowRef(markRaw(...))`, driving projections (`worldStats`, `tilesView` with lazy per-tile `flowerSummary` getter, `selectedTile`, `aqueductSummary`, `labTelemetry`) through `simRevision`, debouncing interactive world snapshot writes off animation frames via `requestIdleCallback` (backed by revision-cached numeric `Flower.toSnapshot()` records while keeping `persistLocal()` synchronous for direct callers and unload handlers), throttling deferred `localStorage` session writes during high-speed auto-ticks, and supporting `growLabSpecimen(..., { silentUi })` + `flushLabUi()` so `4×`/`24×` Lab fast-forward runs at 60 FPS without per-tick telemetry/VDOM churn.
  - **3-Tab CJM & Diegetic Shrine Chemistry Actions**:
    - *Garden:* Modular block placement (`buildBlockOnTile`), direct 1-tap build brushes (`'raise'`, `'lower'`, `'rotate'`, `'clear'` with 50% stone refund, `'skybridge'` aerial second-tier gallery via `buildSkyBridgeOnTile`, `'expand'` via `sculptTileElevation`, `rotateTileAt`, `clearTileBlock`), Drag-to-Paint toggle (`buildPaintMode`), `lastBuildEvent` signal for 3D pop/dust/ripple/audio FX, 10-step build undo (`undoLastBuild`, `canUndoBuild`), non-mutating hydrology placement preview (`previewBlockPlacement` with `flowFrom`), outer parcel purchase (`unlockSelectedParcel`), seeded world regeneration (`generateNewProceduralWorld`), seasonal stepping (`stepSeason`), specimen pinning/uprooting/sowing, and per-shrine chemistry focus (`showShrine`, `controllingShrine`, `activeShrineIndex`, `activeShrineContext`, `activeShrineFedGroves`).
    - In Build, `breakOrLower(index)` routes a direct hit to `clearTileBlock` or lowers an empty plaza through `sculptTileElevation` (20 stone). Both use the same snapshot stack and save path as the toolbar. Planted beds and the sole shrine are protected from clearing.
    - *Shrine Chemistry:* Scoped per-shrine presets (`selectSpringPreset`), procedural brewing (`brewNewMolecularSpring`), live stoichiometric crucible catalysis (`catalyzeCrucibleReaction`), mineral drift (`driftSpringChemistry`), and flow concentration (`setSpringFlowRate`), updating only specimens fed by the edited Shrine (plus the active Lab cutting when sourced from a fed grove or standalone).
    - *Phyto-Lab:* `openTileInLab`, `openLineageInLab`, `growLabSpecimen`, `regrowLabSpecimen`, 1- or 2-parent `generateLabBreedingBatch`, `adoptBredCandidate`, and `beginPlantingLineageInGarden`.
    - *Lineage, Referrals & TON:* Portable `EDENICA1:<base64url>` seed export/import/share (with backward-compatible `BABYLON1:` import), Telegram referral deep links (`inviteLink`, `shareInviteLink`, `startParam` binding via `/api/sync`), TonConnect proof session callbacks (`x-edenica-wallet-session`), and `mintLineageToTon()`.
- `uiStore.js` (`useUiStore`): Manages `activeScreen` (`'garden' | 'lab' | 'lineage'`, normalizing legacy `'alchemy'` to `'garden'`), `locationId` (`'solar_lithic' | 'obsidian_luxe' | 'eco_organic' | 'golden_citadel'`, persisted via `edenica:location:v1` and mapped to `data-location` on `App.vue`), `theme` (`'light'` Solar Lithic default, `'dark'` Obsidian Luxe toggle, kept synced when switching locations), persisted `timeOfDay` (`'dawn' | 'noon' | 'sunset' | 'night'`), persisted `soundEnabled`, mutually exclusive `menuOpen` / `stoneMenuOpen` popovers (`toggleMenu`, `toggleStoneMenu`, `closeMenus`), and priority-ordered status `toasts` (`priority: 'milestone' | 'normal'`).
- `DnaStore_DnaStore.ts`: Generated Tact TypeScript wrapper and BOC serializers (`storeDeployDna`, `DnaStore`) for TON DNA Store v5.

## Related Components
- [`../world/README.md`](../world/README.md)
- [`../flower/README.md`](../flower/README.md)
- [`../contracts/README.md`](../contracts/README.md)
- [`../tonconnect/README.md`](../tonconnect/README.md)
- [`../../api/README.md`](../../api/README.md)

## Specimen ownership

createRandomSeed registers a generation-zero hg01 lineage with the current spring, then opens it at age zero through openLineageInLab. Reopening an existing lineage uses the 18-step preview. Planting remains a separate action.

Opening a garden tile copies a Flower snapshot into the lab. Growth there leaves the planted organism untouched. Lineage records store a genotype and canonical context, while planting starts a new organism under garden conditions.

`followChapter` routes both garden guidance and lineage milestones to the same workbench. Changing parents, breeding settings or spring invalidates previews. Regrowth and breeding use the lab context. Adoption saves the selected candidate’s context without changing the garden. Explicit Alchemy actions use `applySpring` to update both environments.

## Garden modes

`setGardenMode` pauses automatic seasons and persists the existing naturalSelectionEnabled flag. Succession enables the flag and Cultivation clears it. No season passes during a switch. The [ecosystem](../world/README.md) computes the mode, irrigatedPlants and nurserySlots in getStats. Live garden clocks call `stepAutoSeasonFrame` across active tabs to spread multi-plant growth across frames, flushing deferred world/session saves (`8 s` idle callback + instant session timestamp + synchronous UI watcher + `beforeunload`/`pagehide`/`visibilitychange`) and catching up elapsed seasons on tab/window resume (`advanceOfflineSeasons`). The lab remains an isolated experiment in either mode.

## Layout ownership

`pickBuildBlock(index)` samples an unlocked buildable block while in Build outside previews. Repeating the pick keeps the brush active and leaves the resource balance and undo history intact.

`previewLayout` builds an isolated 7×7 [world](../world/README.md) using the current base parcel indices, minimum bed count, seed, 3D noise controls (`layoutScale` `0..1` default `0.5` as `noiseScale`, `layoutNoiseStrength` `0..1` default `0.55` as `noiseStrength`, and `layoutFloating` `0..1` default `0.60` as `floatingAiriness`), optional `locationId`, `layoutArchetype` (`'auto'` or explicit silhouette archetype), and `layoutHeight` (`'compact' | 'balanced' | 'towering'`). `setLocation(id, { preview, seed, syncTimeOfDay = true })` supports two flows: in-place restyling (`preview: false`) updates `uiStore.locationId`, `ecosystemRef.locationId`, theme, and signature `defaultTimeOfDay` without disturbing custom player blocks, while generator preview (`preview: true`) snapshots `previewRestoreState` (`{ locationId, timeOfDay }`) and previews a freshly solved WFC layout without mutating `ecosystemRef.locationId` until Apply. Cancel (`exitGardenSubmode`) discards the preview and cleanly restores both prior `locationId` and `timeOfDay`. `generateNewProceduralWorld` adopts the exact preview and its location after checking plant capacity. Regeneration replaces buildings and retains parcel ownership.

`expansionPlan` reacts to balance and simulation changes. The [build overlay](../components/hud/README.md) displays its count and combined price. `autoExpand` buys one affordable boundary batch, increments chapter progress per parcel, and saves once. Manual unlocking remains available. A combined unlock and build checks both costs before spending.
