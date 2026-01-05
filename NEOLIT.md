# System Architecture

## Project Overview
Flowercraft is a generative flower breeding and simulation game where players grow, evolve, and trade digital flowers.
The core engine is a digital-native simulation of emergent ontogenesis, modeling flower growth through genotype-driven cell division, procedural chemistry, and hypergraph-based structure.
The project integrates with the TON blockchain to persist and trade unique flower genotypes (DNA).

## Tech Stack
- **Frontend Framework:** Vue 3 (Composition API) + Vite
- **Language:** JavaScript / TypeScript
- **Styling:** Tailwind CSS + DaisyUI
- **State Management:** Pinia
- **3D Rendering:** Three.js
- **Physics/Layout:** d3-force-3d
- **Blockchain:** @ton/ton, @telegram-apps/sdk-vue (TON Blockchain integration)
- **Backend/Services:** Firebase (Auth/Persistence), Local Simulation Engine

## Containers & Components

### 1. Frontend Application (`src/`)
Single deployable web application.

- **Simulation Engine** (`src/flower/`)
  - Core domain logic.
  - Independent of UI frameworks.
  - Handles Genetics, Chemistry, Cell Biology, and Hypergraph topology.
  - **Key Files:** `flower.js`, `chemical.js`, `cell.js`, `hypergraph.js`.

- **State Management** (`src/store/`)
  - Pinia stores bridging UI and Simulation.
  - Handles Blockchain interactions (TON).
  - **Key Files:** `flowerStore.js`.

- **UI Components** (`src/components/`)
  - **Lab:** (`src/components/lab/`) Main simulation view (Growth, Stats, Evolution).
  - **Chemistry:** (`src/components/chemistry/`) Encyclopedia and chemical visualization.
  - **Market:** (`src/components/market/`) DNA marketplace.
  - **Social:** (`src/components/social/`) Leaderboards and tasks.

### 2. Blockchain (External)
- **Network:** TON Testnet
- **Contract:** DNA Storage Contract (`kQCWMbeNKUUZWzjLEa5t8AoMGnExGS7z1NxBrgx1Jb-DIPO0`)
- **Interaction:** Via `flowerStore.js` and TonConnect.

## Critical Workflows

### 1. Flower Growth Loop
1. `Flower` instance instantiated within `bioWorker.js` with a `Genotype`.
2. UI sends `grow(steps)` message to worker.
3. `grow()` loop triggers `Cell.tick()` for all cells every frame:
   - **Absorption & Signaling:** Handshake-based chemical transfer gated by descriptors.
   - **Execution:** `GeneVM` interprets the genotype, sensing the 8-byte descriptor and potentially modifying chemistry or topology.
   - **Reaction:** Deterministic background reactions based on molecular topology hashes (no RNG).
   - **Update:** 64-bit Descriptor recomputed to sync physical and metabolic state.
4. Worker sends `update` message with serialized state back to main thread.
5. Physics Worker and Renderer sync with the Hypergraph structure and Cell descriptors received from `bioWorker.js`.

### 2. Genotype Evolution
1. `Genotype` is a binary sequence of opcodes/nucleotides.
2. `mutate()` applies bit-level mutations.
3. `crossover()` recombines two genotypes.
4. New Genotype is used to seed a new `Flower`.

### 3. Blockchain Persistence
1. User selects a successful Genotype.
2. `flowerStore` serializes Genotype to Hex string.
3. Transaction sent to TON contract to store DNA on-chain.
