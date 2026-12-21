# System Architecture — Edenica

The [tissue engine](src/flower/README.md) derives turgor from mobile compounds. Growth runs on CPU. Larger specimens in Care and Lab can relax in a WebGPU worker.

## Project Overview
**Edenica** is a plant care and breeding game with a procedural chemistry studio and optional terrace construction built around four core pillars:
1. A seeded terrace generator sets out the stairway and main watercourse. Wave function collapse (WFC) solves connecting channels. The renderer assembles architecture around those connections.
2. Generated binding sites form molecular graphs whose reactions and absorption affect growing tissue.
3. **Cis-Regulated Genotype & Register GeneVM (`hg01`)** — compact bytecode with 8-channel cis-promoters/repressors, epigenetic memory, trait-locked mutation, and homologous 2-parent crossover.
4. **Closed tissue mesh and XPBD physics** — triangular rewrites preserve spherical topology. Growth establishes the reference shape. The live mesh continues relaxing under light and tissue pressure between growth steps. Selecting a specimen zooms the garden camera to its living mesh. Build allows eight terrace levels. [Layouts](src/world/README.md) combines lower courts and raised galleries in one generator.

Visually styled in **04 // Solar Lithic (Light)** (warm alabaster `#F5EFE4`, Lapis-Lazuli `#264B82`, and Terracotta `#C46D52`, with an optional **Obsidian Luxe** dark toggle), Edenica guides players through a clear 3-screen Customer Journey Map (`Garden` with diegetic Shrine Chemistry, `Lab`, `Lineage`). It runs standalone in any browser (`IndexedDB` + quota-safe `localStorage` persistence + portable `EDENICA1:` seed codes) and inside Telegram Mini Apps backed by Supabase Postgres and TON DNA Store v5 on-chain inscription.

## Tech Stack
- **Frontend:** Vue 3 (Composition API) + Vite + Pinia + Tailwind CSS with [system typography and theme tokens](src/assets/README.md)
- **3D Rendering:** Three.js (`THREE.OrthographicCamera` sunlit isometric modular block renderer with `PCFSoftShadowMap` + dedicated perspective `Phyto-Lab` 3D specimen pedestal studio)
- **Simulation & World Engine:** Pure ESM + typed arrays (`Float32Array` / `Uint16Array` SoA XPBD + Noise/WFC hydrology)
- **Backend Container:** Node.js 24 TypeScript Vercel Serverless Functions (`fra1`) + Supabase Postgres JSONB & Storage (`eu-central-1`) + grammY Telegram Bot
- **Blockchain:** TON (`@ton/core`, `@ton/ton`, `@tonconnect/ui`, cryptographic `ton_proof` sessions (`x-edenica-wallet-session`), DNA Store v5 smart contract)

## Containers & Components

```mermaid
flowchart LR
  UI["Solar Lithic 3D Isometric World & 4 CJM Screens\n(src/components/)"] --> Store["Unified Edenica Store\n(src/store/)"]
  Store --> World["Seeded Modular World & Hydrology\n(src/world/)"]
  World --> Engine["Chemistry, GeneVM, Manifold & XPBD\n(src/flower/)"]
  Store --> Engine
  Store --> Contracts["CJM & Domain Contracts\n(src/contracts/)"]
  Store --> TONUI["TonConnect Provider\n(src/tonconnect/)"]
  Store <--> API["Serverless API\n(api/)"]
  API <--> DB["Supabase Postgres & Storage\n(supabase/)"]
  API <--> TON["TON DNA Store v5"]
  TONUI <--> TON
```

### 1. Frontend Application (`src/`)
- [World and hydrology](src/world/README.md) generate connected courts and manage planted organisms.
- **Biological Simulation Engine** ([`src/flower/README.md`](src/flower/README.md)): Local molecular binding, procedural graphs (`hg-chem-1`), `hg01` Genotype & GeneVM, closed 2-manifold hypergraph, continuous constrained motion, and viability and diversity screening for four offspring.
- **Solar Lithic UI, Isometric 3D Diorama & CJM Screens** ([`src/components/README.md`](src/components/README.md)): `BabylonDiorama.vue`, `TopSanctuaryBar.vue`, `GardenOverlay.vue`, `BottomCjmNav.vue`, and dedicated screens (`PhytoLabScreen.vue`, `AlchemyScreen.vue`, `LineageScreen.vue`).
- **State Management** ([`src/store/README.md`](src/store/README.md)): Resource economy (`pollen`, `stone`), Telegram Stars Stone packs, CJM milestone progression, dual local/Telegram persistence, referral invites & `EDENICA1:` seed exchange, and TON DNA Store v5 minting.
- **Shared Contracts** ([`src/contracts/README.md`](src/contracts/README.md)): 5-chapter CJM progression (`cjm.js`), `edenica-modular-1` 49-tile sanctuary records, UUID-v4 <-> `uint128` TON node identity, WebP preview rules, and TON RPC pacing.
- **TonConnect Adapter** ([`src/tonconnect/README.md`](src/tonconnect/README.md)) & **Founder Seeds** ([`src/data/README.md`](src/data/README.md)).

### 2. Backend Serverless Container (`api/`)
- **Vercel Functions** ([`api/README.md`](api/README.md)) & **Shared Utilities** ([`api/_utils/README.md`](api/_utils/README.md)): 7 typed endpoints (`sync`, `lineages`, `market`, `previews`, `tonconnect-proof`, `tonconnect-manifest` + `/api/readiness`, and `bot`).
- **Database Schema** ([`supabase/README.md`](supabase/README.md)): Path-addressed Postgres JSONB store and content-addressed WebP preview bucket.

### 3. Diagnostics & Test Suites (`scripts/`, `tests/`)
- **Simulation Invariants & Profiler** ([`scripts/README.md`](scripts/README.md)): `npm run test:core`, `npm run profile:chemistry`, and `npm run test:staging-readiness`.
- **Contract & Lifecycle Suites** ([`tests/mvp/README.md`](tests/mvp/README.md), [`tests/e2e/README.md`](tests/e2e/README.md)): `npm run test:mvp` and `npm run test:e2e`.

## Critical System Workflows

### 1. Four-Screen Customer Journey Map (CJM)

The guide starts with building, then leads through growth, selection, spring chemistry and expansion. Actions count in any order. Automatic garden seasons continue across tabs and advance bounded offline catch-up seasons while the app is closed or backgrounded. Lab growth runs on its own copy and pauses for cell inspection and breeding. Keeping a seedling preserves its genotype and chemistry, while planting tests that genotype under current garden conditions.

1. **Garden & Shrine Chemistry** — Place a grove on a highlighted terrace. Tap any Temple Spring Shrine in the 3D garden to zoom onto it, outline its connected downstream groves, infuse presets or procedural mixtures, adjust flow rate, or open its stoichiometric reaction crucible (blending automatically where channels from multiple Shrines meet). Choose Cultivation for manual planting and stone income or Succession for dispersal and turnover. Shuffle solves the full 7×7 board with a seed-selected height. Applying a shuffle replaces buildings and retains plants and purchased plots. Expand can buy an affordable batch of adjacent plots at the displayed total.
2. **Lab** — Create a random seed or grow an isolated copy, inspect cells on the mesh or breed and select offspring.
3. **`Lineage` (Phylogenetic Tree, `EDENICA1:` Seeds & TON Chain):** Explore the interactive SVG ancestry DAG, track the 5 CJM architect milestones, exchange offline-verifiable `EDENICA1:<base64url>` seed strings, and mint immutable `DeployDna` records + 256×256 WebP portraits to TON DNA Store v5.
