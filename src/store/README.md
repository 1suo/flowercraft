# State Management (`src/store/`)

New gardens start in Cultivation. showCare selects a living specimen. tendPlant spends eight Flora and credits plantsTended only after uptake succeeds.

## Overview
Provides the unified **Edenica** Pinia store (`index.js`), theme and CJM screen navigation state (`uiStore.js`), and the generated TON DNA Store v5 contract ABI (`DnaStore_DnaStore.ts`).

## Modules
- `index.js` (`useStore`):
  - **Dual-Mode Session Bootstrap (`initializeSession`)**: Detects Telegram Mini App `initData` via `retrieveRawInitData()`. Inside Telegram, syncs `/api/sync` and hydrates cloud `edenica-modular-1` sanctuary + `hg01` lineage records from `/api/lineages`. In standalone browsers, hydrates immediately from `localStorage` (`edenica:world:v2`, `edenica:lineages:v2`) or populates founder groves on a fresh `7×7` seeded world.
  - **Sanctuary Economy & CJM Milestones**: Tracks `resources` (`water`, `flora`, `stone`), `cjmProgress`, and reactive `cjmState` / `sanctuaryLevel`, automatically granting resource rewards as each of the 5 CJM chapters completes.
  - **Zero-Proxy Modular World & Phyto-Lab Hosting**: Wraps both `EdenicaModularEcosystem` (`ecosystemRef`) and the close-up `Phyto-Lab` specimen (`labFlowerRef`) in `shallowRef(markRaw(...))`, driving projections (`worldStats`, `tilesView`, `selectedTile`, `aqueductSummary`, `labTelemetry`) through `simRevision`.
  - **3-Tab CJM & Diegetic Shrine Chemistry Actions**:
    - *Garden:* Modular block placement (`buildBlockOnTile`), rotation, tier sculpting, outer parcel purchase (`unlockSelectedParcel`), seeded world regeneration (`generateNewProceduralWorld`), seasonal stepping (`stepSeason`), specimen pinning/uprooting/sowing, and per-shrine chemistry focus (`showShrine`, `controllingShrine`, `activeShrineIndex`, `activeShrineContext`, `activeShrineFedGroves`).
    - *Shrine Chemistry:* Scoped per-shrine presets (`selectSpringPreset`), procedural brewing (`brewNewMolecularSpring`), live stoichiometric crucible catalysis (`catalyzeCrucibleReaction`), mineral drift (`driftSpringChemistry`), and flow concentration (`setSpringFlowRate`), updating only specimens fed by the edited Shrine (plus the active Lab cutting when sourced from a fed grove or standalone).
    - *Phyto-Lab:* `openTileInLab`, `openLineageInLab`, `growLabSpecimen`, `regrowLabSpecimen`, 1- or 2-parent `generateLabBreedingBatch`, `adoptBredCandidate`, and `beginPlantingLineageInGarden`.
    - *Lineage & TON:* Portable `EDENICA1:<base64url>` seed export/import (with backward-compatible `BABYLON1:` import), TonConnect proof session callbacks (`x-edenica-wallet-session`), and `mintLineageToTon()`.
- `uiStore.js` (`useUiStore`): Manages `activeScreen` (`'garden' | 'lab' | 'alchemy' | 'lineage'`), `theme` (`'light'` Solar Lithic default, `'dark'` Obsidian Luxe toggle), `menuOpen`, and status `toasts`.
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

`setGardenMode` pauses automatic seasons and persists the existing naturalSelectionEnabled flag. Succession enables the flag and Cultivation clears it. No season passes during a switch. The [ecosystem](../world/README.md) computes the mode, irrigatedPlants and nurserySlots in getStats. Live garden clocks call `stepAutoSeasonFrame` to spread multi-plant growth across frames, and continuous growth ticks defer `localStorage` writes to idle time with `pagehide`/`visibilitychange` flushes. The lab remains an isolated experiment in either mode.

## Layout ownership

previewLayout builds a separate layoutPreview with references to living specimens for display. Cancel discards it. generateNewProceduralWorld reapplies its seed to the active ecosystem and schedules persistence only if there are enough groves. Regeneration replaces buildings and parcel unlocks.
