# System Architecture — Hanging Gardens of Babylon (Edenica)

## Project Overview
Hanging Gardens of Babylon (Edenica) is a real-time generative botanical ecosystem and breeding sanctuary built around three core simulation pillars:
1. **Procedural Molecular-Graph Chemistry (`hg-chem-1`)** — stoichiometry-conserving molecular reactions and Beer-Lambert graph-orbital chromophore optics.
2. **Cis-Regulated Genotype & Register GeneVM (`hg01`)** — compact 2-nucleotide bytecode with promoter/repressor competition, 4-slot epigenetic inheritance, and homologous 2-parent crossover.
3. **Closed 2-Manifold Mesh Hypergraph + SoA XPBD Physics** — exact genus-0 oriented triangular tissue rewrites (`tip-extrude`, `ridge-split`, `petal-fan`, `edge-flip`) relaxed at 60 FPS across 14 simultaneous terrace basins.

The application renders an authentic Ancient Babylonian 3-tier stepped Ziggurat sanctuary (sun-baked mudbrick vaulted arcades, glazed Ishtar lapis-lazuli tile friezes, flickering bronze braziers, and stone aqueduct waterfalls) through a Three.js quantized pixel-art + 4×4 ordered Bayer dither shader alongside four clear, plain-English Babylonian screens (`1. Terraces`, `2. Royal Nursery`, `3. Aqueduct Spring`, `4. Herbarium & Chain`). It runs frictionlessly in standalone web browsers (`localStorage` + portable `BABYLON1:` seed scrolls) and inside Telegram Mini Apps backed by Supabase Postgres and TON DNA Store v5 on-chain persistence.

## Tech Stack
- **Frontend:** Vue 3 (Composition API) + Vite + Pinia + Tailwind CSS (`JetBrains Mono` diegetic HUD)
- **3D & Shaders:** Three.js (`WebGLRenderTarget` quantized pixel pass, 4×4 Bayer ordered dithering, linear-depth silhouette darkening, selective emissive pixel bloom)
- **Simulation Engine:** Pure ESM + typed arrays (`Float32Array` / `Uint16Array` SoA XPBD solver; ~2.1 ms/frame across 13–14 live 3D manifold plants)
- **Backend Container:** Node.js 24 TypeScript Vercel Serverless Functions (`fra1`) + Supabase Postgres JSONB & Storage (`eu-central-1`) + grammY Telegram Bot
- **Blockchain:** TON (`@ton/core`, `@ton/ton`, `@tonconnect/ui`, cryptographic `ton_proof` sessions, DNA Store v5 smart contract)

## Containers & Components

```mermaid
flowchart LR
  UI["3D Pixel Diorama & Telemetry HUD\n(src/components/)"] --> Store["Unified Sanctuary Store\n(src/store/)"]
  Store --> Engine["Simulation & Ecology Engine\n(src/flower/)"]
  Store --> Contracts["Shared Domain Contracts\n(src/contracts/)"]
  Store --> TONUI["TonConnect Provider\n(src/tonconnect/)"]
  Store <--> API["Serverless API\n(api/)"]
  API <--> DB["Supabase Postgres & Storage\n(supabase/)"]
  API <--> TON["TON DNA Store v5"]
  TONUI <--> TON
```

### 1. Frontend Application (`src/`)
- **Simulation & Ecology Engine** ([`src/flower/README.md`](src/flower/README.md)): Procedural molecular graphs, `hg01` Genotype & GeneVM, closed 2-manifold hypergraph, SoA XPBD physics, 14-basin Babylon terrace ecology, and k-medoids artificial selection funnel.
- **3D Pixel Diorama & Diegetic HUD** ([`src/components/README.md`](src/components/README.md)): `BabylonDiorama.vue` + `pixelPostShader.js` and the floating `TelemetryHud.vue` (`Inspect`, `Breed`, `Aqueduct`, `Archive`).
- **State Management** ([`src/store/README.md`](src/store/README.md)): Dual local/Telegram session lifecycle, `markRaw` zero-proxy 60 FPS ecosystem hosting, `BABYLON1:` seed codes, and TonConnect proof/mint orchestration.
- **Shared Contracts** ([`src/contracts/README.md`](src/contracts/README.md)): Environment-neutral UUID-v4 <-> `uint128` TON node identity, workspace ownership, user snapshots, sanctuary terrace state, WebP preview digests, and TON RPC pacing.
- **TonConnect Adapter** ([`src/tonconnect/README.md`](src/tonconnect/README.md)): Singleton TonConnect UI provider and server-challenged `ton_proof` verification lifecycle.
- **Founder Seeds** ([`src/data/README.md`](src/data/README.md)): Curated `hg01` founder archetypes and Babylonian aqueduct pairings.

### 2. Backend Serverless Container (`api/`)
- **Vercel Functions** ([`api/README.md`](api/README.md)) & **Shared Utilities** ([`api/_utils/README.md`](api/_utils/README.md)): 7 strictly typed endpoints (`sync`, `lineages`, `market`, `previews`, `tonconnect-proof`, `tonconnect-manifest` + `/api/readiness`, and `bot`).
- **Database Schema** ([`supabase/README.md`](supabase/README.md)): Path-addressed Postgres JSONB document store and content-addressed WebP preview buckets.

### 3. Diagnostics & Test Suites (`scripts/`, `tests/`)
- **Simulation Invariants & Profiler** ([`scripts/README.md`](scripts/README.md)): `npm run test:core`, `npm run profile:chemistry`, and `npm run test:staging-readiness`.
- **Contract & Lifecycle Suites** ([`tests/mvp/README.md`](tests/mvp/README.md), [`tests/e2e/README.md`](tests/e2e/README.md)): `npm run test:mvp` (50 deterministic specs) and `npm run test:e2e` (API lifecycle over `memoryDatabase`).

## Critical System Workflows

### 1. Hybrid "Royal Gardener" Selection Loop
1. **Top-Down Babylonian Aqueduct Hydrology:** The Summit Fountain infuses an active `hg-chem-1` molecular context into **Tier 3 (`Crown Aqueduct`, 3 basins, light `1.0`)**, which cascades with leached plant secondary metabolites into **Tier 2 (`Hanging Arcade`, 5 basins, light `0.76`)**, and finally enriches **Tier 1 (`Sanctuary Canal`, 6 paludarium waterline basins, light `0.52`, moisture `1.0`)**.
2. **Natural Selection:** Every ecological season steps organisms top-down. Fitness emerges from solar chromophore capture, hydraulic turgor, structural stiffness vs. span, and floral bloom. Non-pinned maladapted or senescent plants compost back into basin enrichment, while thriving mature bloomers cross-pollinate and disperse mutated `hg01` seedlings into open terrace basins.
3. **Artificial Selection (Human Judgement):** From the floating Telemetry HUD, the player crowns **Royal Keepers** (`♛`, immune to natural turnover and favored in pollination), prunes unwanted specimens, tunes or brews procedural Summit Aqueduct chemistry, and synthesizes **4 phenotypically diverse k-medoids offspring** (via 1-parent mutation or 2-parent homologous crossover with `Refine / Explore / Wild` stride and `Lock Form / Lock Color` filters) for immediate terrace placement.

### 2. Portable Seeds & TON DNA Store v5 Persistence
1. Any specimen or archived lineage exports instantaneously as a self-contained `BABYLON1:<base64url>` seed string bundling its `hg01` genotype and `hg-chem-1` aqueduct chemistry.
2. When authenticated inside Telegram with a `ton_proof`-verified wallet, archiving and minting uploads a verified 256×256 WebP portrait (`<= 32 KiB`), publishes its SHA-256 digest to Supabase Storage, and submits `DeployDna` (`uint128` UUID-v4 node ID + `hg01` DNA + `hg-chem-1` canonical JSON + SHA-256 thumbnail hash) to TON DNA Store v5.
