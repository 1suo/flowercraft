# System Architecture — Edenica

## Project Overview
**Edenica** is a sunlit isometric Hanging Gardens world-builder, procedural chemistry studio, and generative botanical breeding sanctuary built around four core pillars:
1. **Procedural Modular World & Hydrology (`edenica-modular-1`)** — 2D multi-octave Noise stepped terraces (`7×7`), Wave Function Collapse (WFC) modular Mesopotamian architecture, live downhill river/aqueduct/sluice hydrology, and unlockable/purchasable architectural units & outer parcels.
2. **Procedural Molecular-Graph Chemistry (`hg-chem-1`)** — 10-element covalent graphs with 3-round Weisfeiler-Lehman canonical signatures, atom- and charge-conserving reactions (`condense`, `cyclize`, `chelate`, `cleave`), and Beer-Lambert graph-orbital chromophore optics.
3. **Cis-Regulated Genotype & Register GeneVM (`hg01`)** — compact bytecode with 8-channel cis-promoters/repressors, epigenetic memory, trait-locked mutation, and homologous 2-parent crossover.
4. **Closed 2-Manifold Mesh Hypergraph + Static-Equilibrium XPBD Physics** — exact genus-0 oriented triangular tissue rewrites ($\chi = V - E + F = 2$) annealed to zero-jitter static equilibrium during `grow()` (`~0.33 ms/frame` at 60 FPS).

Visually styled in **04 // Solar Lithic (Light)** (warm alabaster `#F5EFE4`, Lapis-Lazuli `#264B82`, and Terracotta `#C46D52`, with an optional **Obsidian Luxe** dark toggle), Edenica guides players through a clear 4-screen Customer Journey Map (`Garden`, `Phyto-Lab`, `Alchemy`, `Lineage`). It runs standalone in any browser (`localStorage` + portable `EDENICA1:` seed codes) and inside Telegram Mini Apps backed by Supabase Postgres and TON DNA Store v5 on-chain inscription.

## Tech Stack
- **Frontend:** Vue 3 (Composition API) + Vite + Pinia + Tailwind CSS (`Plus Jakarta Sans`, `Cinzel`, `JetBrains Mono`)
- **3D Rendering:** Three.js (`THREE.OrthographicCamera` sunlit isometric modular block renderer with `PCFSoftShadowMap` + dedicated perspective `Phyto-Lab` 3D specimen pedestal studio)
- **Simulation & World Engine:** Pure ESM + typed arrays (`Float32Array` / `Uint16Array` SoA XPBD + Noise/WFC hydrology)
- **Backend Container:** Node.js 24 TypeScript Vercel Serverless Functions (`fra1`) + Supabase Postgres JSONB & Storage (`eu-central-1`) + grammY Telegram Bot
- **Blockchain:** TON (`@ton/core`, `@ton/ton`, `@tonconnect/ui`, cryptographic `ton_proof` sessions (`x-edenica-wallet-session`), DNA Store v5 smart contract)

## Containers & Components

```mermaid
flowchart LR
  UI["Solar Lithic 3D Isometric World & 4 CJM Screens\n(src/components/)"] --> Store["Unified Edenica Store\n(src/store/)"]
  Store --> World["Noise + WFC Modular World & Hydrology\n(src/world/)"]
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
- **Modular World & WFC Hydrology** ([`src/world/README.md`](src/world/README.md)): Stepped Noise elevation, WFC modular block placement, live downhill shrine-to-canal hydrology, unlockable/purchasable blocks & parcels, and `EdenicaModularEcosystem`.
- **Biological Simulation Engine** ([`src/flower/README.md`](src/flower/README.md)): Procedural molecular graphs (`hg-chem-1`), `hg01` Genotype & GeneVM, closed 2-manifold hypergraph, zero-jitter annealed XPBD physics, and viability and diversity screening for four offspring.
- **Solar Lithic UI, Isometric 3D Diorama & CJM Screens** ([`src/components/README.md`](src/components/README.md)): `BabylonDiorama.vue`, `TopSanctuaryBar.vue`, `GardenOverlay.vue`, `BottomCjmNav.vue`, and dedicated screens (`PhytoLabScreen.vue`, `AlchemyScreen.vue`, `LineageScreen.vue`).
- **State Management** ([`src/store/README.md`](src/store/README.md)): Resource economy (`water`, `flora`, `stone`), CJM milestone progression, dual local/Telegram persistence, `EDENICA1:` seed exchange, and TON DNA Store v5 minting.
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

The guide starts with building, then leads through growth, selection, spring chemistry and expansion. Actions count in any order. Garden seasons advance the planted population. Lab steps advance a separate specimen. Keeping a seedling preserves its genotype and chemistry, while planting tests that genotype under current garden conditions.

1. **`Garden` (Modular Architecture & Natural Selection):** Inspect and sculpt the isometric `7×7` Hanging Gardens. Spend harvested `Stone`, `Water`, and `Flora` in the build palette to build `Pillar`, `Aqueduct`, `Palm Grove`, `Sluice`, `Stairway`, `Canal`, `Colonnade Pavilion` (LVL 02), and `Temple Spring Shrine` (LVL 03) blocks or unlock outer parcels. Advancing seasons routes spring water and upstream plant metabolites downhill while natural selection disperses fit seedlings into irrigated groves.
2. **`Phyto-Lab` (Ontogenesis, GeneVM & Artificial Selection):** Inspect any specimen on a close-up 3D pedestal (`+1 / +5 Steps`, `Regrow`), view the last growth step’s gene activity and ecological fitness, crossbreed 1 or 2 parents into **4 seedlings selected for viability and diversity**, and keep or plant your chosen heir in an empty grove.
3. **`Alchemy` (Molecular Graphs & Stoichiometric Crucible):** Tune spring concentration, infuse signature Mesopotamian waters, or run live atom/charge-conserving reactions (`condense`, `cyclize`, `chelate`, `cleave`) between dissolved molecular graphs to synthesize novel floral chromophores.
4. **`Lineage` (Phylogenetic Tree, `EDENICA1:` Seeds & TON Chain):** Explore the interactive SVG ancestry DAG, track the 5 CJM architect milestones, exchange offline-verifiable `EDENICA1:<base64url>` seed strings, and mint immutable `DeployDna` records + 256×256 WebP portraits to TON DNA Store v5.
