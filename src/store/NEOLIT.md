# State Management Component

## Scope
This directory contains the Pinia stores that manage the application's global state, bridging the UI components with the core simulation engine and external services (Blockchain).

## Stores

### 1. Main Store (`index.js`)
**Role:** Global application state and backend synchronization.
- **State:**
  - `level`, `dnaPoints`: User progress metrics.
  - `referralCode`, `referrals`: Referral program state.
  - `topBreeders`: Cached leaderboard data.
- **Actions:**
  - `syncData()`: Authenticates with `/api/sync` using Telegram `initData` and persists user stats.
  - `fetchLeaderboard()`: Updates `topBreeders` from `/api/leaderboard` when JSON is available; keeps local defaults for dev/static fallbacks.

### 2. UI Store (`uiStore.js`)
**Role:** Global transient UI state.
- **State:**
  - `selectedChemical`, `isModalOpen`: Chemical insight modal state.
  - `toasts`: Short-lived notification queue rendered as the global status line by `ToastHost.vue`.
  - `simulationStatus`: Active renderer physics backend, tick, alpha, and run/stop state for the global status line.
  - `simulationRestartToken`: Monotonic signal incremented by the status-line restart control and consumed by `FlowerRenderer.vue`.
- **Actions:**
  - `openChemicalModal(chemical)` / `closeModal()`: Manage chemical details.
  - `addToast({ type, title, message, duration })`: Adds success/error/warning/info feedback to the status line and auto-dismisses by default.
  - `dismissToast(id)`: Removes a queued status manually.
  - `updateSimulationStatus(status)` / `requestSimulationRestart()`: Bridge renderer physics telemetry and restart intent into global app chrome.

### 3. Flower Store (`flowerStore.js`)
**Role:** Main application state.
- **State:**
  - `flowers`: Array of active `Flower` simulation instances.
  - `activeGenotype`: The `Genotype` currently selected or being designed. On fresh Lab initialization, `loadCurrentChampionDefault()` first tries the live `/evolution/status.json` champion, then `/evolution/best.json`, then the bundled first evaluator example from `src/data/exampleGenotypes.json`; a champion `contextSource` also becomes the Lab environment source.
  - Simulation settings: chemical context mode, context flux rate, mutation preview age, mutation gene/opcode rates, mutation range, active chemistry target, default generated context amount/count, new-lineage gene count/size, saved-context multiplier, and the active serialized environment context source.
- **Actions:**
  - `createFlower(genotype)`: Instantiates a new simulation from the active environment source and stamps `flower.creationContextSource` with the serialized source used at creation time.
  - `generateGenotype(genes)`: Factory for Genotype objects; without explicit genes it uses the new-lineage gene count/size settings.
  - `genotypeFromHexString(hex)`: Decodes saved/minted genotype payloads through `Genotype.fromHexString()`.
  - `setContextMode(mode)` / `setMutationAutoGrowAge(age)`: Configure the worker-backed lab simulation.
  - `setMutationGeneRate(rate)` / `setMutationOpcodeRate(rate)` / `setMutationRangeStart(start)` / `setMutationRangeEnd(end)`: Configure draft mutation generation.
  - `setNewLineageGeneCount(count)` / `setNewLineageGeneLength(length)`: Configure future random/new lineage genotype dimensions.
  - `getMutationSettings(genomeLength)`: Returns mutation settings clamped to the active flattened genotype length.
  - `setEnvironmentContextSource(source)`: Stores serialized source molecules used by current and future worker previews and returns the stored clone for UI feedback.
  - `regenerateEnvironmentContextSource()`: Explicitly replaces the generated environment source with a new random molecule set using the current default amount/count controls.
  - `getSimulationSettings()`: Ensures the default generated environment source exists once and returns a plain serialized clone for worker initialization. Generated source molecules are reused across regeneration/mutation; changing generated amount/count updates that generated source without randomizing existing molecules.
  - `deployActiveDna(tonConnectUI)`: **Blockchain Transaction**. Verifies wallet readiness, serializes the active genotype, and sends a transaction to the TON network to mint it as a digital asset.
- **Dependencies:**
  - `src/flower/`: Imports `Flower`, `Genotype`.
  - `@ton/ton`: TON SDK for blockchain interactions.

### 4. Dna Store (`DnaStore_DnaStore.ts`)
**Role:** Contract Wrapper / Type Definition.
- Likely a generated or manual wrapper for the specific TON smart contract used for DNA storage.
- Used by `flowerStore` to format contract calls.

## Key Workflows

### Simulation Bridge
The store acts as the factory and settings source for the simulation. The Lab calls `loadCurrentChampionDefault()` before creating generation zero so the current evaluator champion becomes the default genome when available. The UI requests a new flower via `createFlower`, and `FlowerRenderer` passes store settings to `bioWorker` on init and context-mode changes. Mutation previews use `mutationAutoGrowAge` as the worker grow step target. The store owns the lab environment source: it lazily creates one generated default source, reuses it for new/random/mutated flowers, and replaces it when a saved context, random context shortcut, flower-creation-context shortcut, or champion context is selected. Every flower created through the store keeps the serialized source it was born with so lineage and draft flowers can restore their own creation chemistry later.

### Blockchain Integration
1. **Serialization:** `activeGenotype.toHexString()` converts the DNA to a format suitable for on-chain storage.
2. **Transaction:** `deployActiveDna` constructs a payload for the specific smart contract (`kQCWM...`) and delegates the signing/sending to `tonConnectUI` (passed from the view layer).
3. **Error Handling:** Market views surface contract read/write failures in the UI instead of relying only on console logs.

## Conventions
- **Framework:** Pinia (Vue 3).
- **Asynchrony:** Blockchain operations are async (`deployActiveDna`).
