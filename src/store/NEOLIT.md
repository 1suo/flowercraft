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
  - `fetchLeaderboard()`: Updates `topBreeders` from `/api/leaderboard`.

### 2. UI Store (`uiStore.js`)
**Role:** Global transient UI state.
- **State:**
  - `selectedChemical`, `isModalOpen`: Chemical insight modal state.
  - `toasts`: Non-blocking notification queue rendered by `ToastHost.vue`.
- **Actions:**
  - `openChemicalModal(chemical)` / `closeModal()`: Manage chemical details.
  - `addToast({ type, title, message, duration })`: Adds success/error/warning/info feedback and auto-dismisses by default.
  - `dismissToast(id)`: Removes a toast manually.

### 3. Flower Store (`flowerStore.js`)
**Role:** Main application state.
- **State:**
  - `flowers`: Array of active `Flower` simulation instances.
  - `activeGenotype`: The `Genotype` currently selected or being designed.
- **Actions:**
  - `createFlower(genotype)`: Instantiates a new simulation.
  - `generateGenotype(genes)`: Factory for Genotype objects.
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
The store acts as the factory for the simulation. The UI requests a new flower via `createFlower`, and the store returns the instance. The UI then typically holds a reference to this instance for the render loop (managed outside the store in the component, usually).

### Blockchain Integration
1. **Serialization:** `activeGenotype.toHexString()` converts the DNA to a format suitable for on-chain storage.
2. **Transaction:** `deployActiveDna` constructs a payload for the specific smart contract (`kQCWM...`) and delegates the signing/sending to `tonConnectUI` (passed from the view layer).
3. **Error Handling:** Market views surface contract read/write failures in the UI instead of relying only on console logs.

## Conventions
- **Framework:** Pinia (Vue 3).
- **Asynchrony:** Blockchain operations are async (`deployActiveDna`).
