# System Architecture — Edenica

The [biological simulation engine](src/flower/README.md) grows organisms from first-principles pseudo-atomic chemistry, unbiased `hg01` cis-regulated genomes, basal-only substrate contact uptake, and closed genus-0 tissue meshes with Neo-Hookean membrane triangles and contractile muscle actuation. Growth runs on CPU; larger canopies in Care, Lab, and Garden overview can relax in a persistent WebGPU worker.

## Project Overview
**Edenica** is an emergent sanctuary cultivation, breeding, and procedural chemistry game built around four core pillars:
1. **Seeded 3D Modular World & Hydrology** ([`src/world/README.md`](src/world/README.md)) — macro-scale 3D noise + 6-face Connection-Profile WFC solve elevated courts, arcades, hanging decks, and descending watercourses with per-shrine confluence blending, sluice exudate carry, and Sun Pillar / Shade Pavilion microclimates.
2. **First-Principles Pseudo-Atomic Chemistry (`hg-chem-1`)** — procedural 8-bit `(2-bit valence, 4-bit electronegativity, 2-bit radius)` pseudo-atoms (`256..511`, with `< 256` retained strictly as a read-only deserialization shim for existing TON / Supabase records) react through universal valence-conserving graph edits (`+1 bond`, `-1 bond`, `2-bond swap`) and Beer-Lambert bond-neighborhood chromophores.
3. **Unbiased Cis-Regulated Genotype & Register GeneVM (`hg01`)** — compact 4-bit dinucleotide bytecode with 8-channel cis-promoters/repressors, 3D enzymatic active-site binding pockets `(S1, S2)`, epigenetic memory, optional structural gene duplication/deletion (`allowStructuralDrift`), and homologous 2-parent crossover with zero hardcoded organ guilds or trait-lock masks.
4. **Closed Tissue Manifold & XPBD Membrane/Muscle Physics** — local genus-0 rewrites (`vertex-split`, `ridge-split`, `tip-extrude`, T1 `edge-flip`, apoptotic `collapse`) preserve $\chi = 2$. Basal cells touching soil absorb spring solutes and diffuse them upward through cell-to-cell edges while Neo-Hookean 2D membrane triangles, hydrostatic turgor inflation, and time-of-day contractile muscles shape the live 3D posture.

Visually styled in **04 // Solar Lithic (Light)** (warm alabaster `#F5EFE4`, Lapis-Lazuli `#264B82`, and Terracotta `#C46D52`, with an optional **Obsidian Luxe** dark toggle), Edenica runs across a 3-screen Customer Journey (`Garden`, `Lab`, `Codex`) both standalone in any browser (`IndexedDB` + quota-safe `localStorage` persistence + portable `EDENICA1:` seed codes) and inside Telegram Mini Apps backed by Supabase Postgres and TON DNA Store v5 on-chain inscription.

## Tech Stack
- **Frontend:** Vue 3 (Composition API) + Vite + Pinia + Tailwind CSS with [system typography and theme tokens](src/assets/README.md)
- **3D Rendering:** Three.js (`THREE.OrthographicCamera` sunlit isometric modular block renderer with `PCFSoftShadowMap` + dedicated perspective `Phyto-Lab` 3D specimen pedestal studio)
- **Simulation & World Engine:** Pure ESM + typed arrays (`Float32Array` / `Uint16Array` SoA XPBD + WebGPU WGSL relaxation + Noise/WFC hydrology)
- **Backend Container:** Node.js 24 TypeScript Vercel Serverless Functions (`fra1`) + Supabase Postgres JSONB & Storage (`eu-central-1`) + grammY Telegram Bot
- **Blockchain:** TON (`@ton/core`, `@ton/ton`, `@tonconnect/ui`, cryptographic `ton_proof` sessions (`x-edenica-wallet-session`), DNA Store v5 smart contract)

## Containers & Components

```mermaid
flowchart LR
  UI["Solar Lithic 3D Diorama & 3 Screens\n(src/components/)"] --> Store["Unified Edenica Store\n(src/store/)"]
  Store --> World["Seeded Modular World, Microclimates & Ecology\n(src/world/)"]
  World --> Engine["Pseudo-Atom Chemistry, GeneVM, Manifold & XPBD\n(src/flower/)"]
  Store --> Engine
  Store --> Contracts["3-Layer Progression & Domain Contracts\n(src/contracts/)"]
  Store --> TONUI["TonConnect Provider\n(src/tonconnect/)"]
  Store <--> API["Serverless API\n(api/)"]
  API <--> DB["Supabase Postgres & Storage\n(supabase/)"]
  API <--> TON["TON DNA Store v5"]
  TONUI <--> TON
```

### 1. Frontend Application (`src/`)
- **World, Microclimates & Per-Bed Ecology** ([`src/world/README.md`](src/world/README.md)): Generates connected 3D courts, routes multi-shrine confluence hydrology and `75%` sluice exudate carry, applies Sun Pillar / Shade Pavilion microclimate modifiers, and runs unified per-bed seasonal ecology (`★ Kept` perennials, `☆ Open` natural turnover, and irrigated Nursery Beds).
- **Biological Simulation Engine** ([`src/flower/README.md`](src/flower/README.md)): Pseudo-atom molecular binding (`hg-chem-1`), unbiased `hg01` Genotype & GeneVM, closed 2-manifold hypergraph, Neo-Hookean membrane + contractile muscle XPBD relaxation, and first-principles biophysical observables (`observables.js`).
- **Solar Lithic UI, Isometric 3D Diorama & 3 Screens** ([`src/components/README.md`](src/components/README.md)): `BabylonDiorama.vue`, single-row `48px` `TopSanctuaryBar.vue`, `GardenOverlay.vue` unified bottom context dock, `BottomCjmNav.vue` (`Garden`, `Lab`, `Codex`), `PhytoLabScreen.vue`, and `LineageScreen.vue` (`Codex`).
- **State Management** ([`src/store/README.md`](src/store/README.md)): Strict 2-currency economy (`Pollen ✿` biological energy, `Stone ◆` architectural capital), anti-softlock wild seed rescue, 3-layer progression & Royal Commissions, `Guest Stock` fair-play tracking, dual local/Telegram persistence, and TON DNA Store v5 minting.
- **Shared Contracts** ([`src/contracts/README.md`](src/contracts/README.md)): 3-layer progression (`cjm.js`: 5-chapter Act I, 3 rotating Royal Commissions, Emergent Molecular Atlas + 6 Personal Records, `Lv 1..12` rank unlocks), `edenica-modular-1` 49-tile sanctuary records, UUID-v4 <-> `uint128` TON node identity, WebP preview rules, and TON RPC pacing.
- **TonConnect Adapter** ([`src/tonconnect/README.md`](src/tonconnect/README.md)) & **Wild Founder Seeds** ([`src/data/README.md`](src/data/README.md)).

### 2. Backend Serverless Container (`api/`)
- **Vercel Functions** ([`api/README.md`](api/README.md)) & **Shared Utilities** ([`api/_utils/README.md`](api/_utils/README.md)): 7 typed endpoints (`sync`, `lineages`, `market`, `previews`, `tonconnect-proof`, `tonconnect-manifest` + `/api/readiness`, and `bot`).
- **Database Schema** ([`supabase/README.md`](supabase/README.md)): Path-addressed Postgres JSONB store and content-addressed WebP preview bucket.

### 3. Diagnostics & Test Suites (`scripts/`, `tests/`)
- **Simulation Invariants & Profiler** ([`scripts/README.md`](scripts/README.md)): `npm run test:core`, `npm run evolve:beauty`, `npm run profile:chemistry`, and `npm run test:staging-readiness`.
- **Contract & Lifecycle Suites** ([`tests/mvp/README.md`](tests/mvp/README.md), [`tests/e2e/README.md`](tests/e2e/README.md)): `npm run test:mvp` and `npm run test:e2e`.

## Critical System Workflows

### 1. Three-Screen Customer Journey (`Garden`, `Lab`, `Codex`) & Economy Loop

Automatic garden seasons continue across tabs and advance bounded offline catch-up seasons while closed or backgrounded. Imported `EDENICA1:` seeds and TON `/api/market` cuttings enter as `Guest Stock` (`guestStock: true`): they can be planted and cross-bred in Lab to produce `'sanctuary'` (`guestStock: false`) offspring, while Royal Commissions and Atlas records strictly evaluate sanctuary-grown organisms.

1. **`Garden` (Unified Ecology, Diegetic Shrine Crucible & Progressive Build):** Living planted Groves and foraging Apiary bees generate **Pollen (`✿`)** while cultivated courts yield **Stone (`◆`)** (`+3◆` base quarry + `+3◆` per irrigated living Grove). Planted specimens default to `★ Kept` perennials; toggling a bed to `☆ Open` lets aged plants recycle into `+0.25` soil enrichment, while empty irrigated Groves (`>= 38%` irrigation) act as **Nursery Beds** catching wild bee cross-seedlings on even seasons. Tapping any Temple Spring Shrine focuses its downstream channels, prospects world-seeded geological springs (`30✿`), or catalyzes stoichiometric Crucible reactions (`18✿`) with a live Before -> After delta preview. Progressive ranks (`Lv 1..6`) unlock functional and microclimate blocks (`Grove`, `Aqueduct`, `Apiary`, `Sluice`, `Spring Shrine`, `Sun Pillar`, `Shade Pavilion`).
2. **`Lab` (Unbiased Cross & Mutate Studio):** Spends **Pollen (`✿`)** (`28✿` Subtle / `40✿` Balanced / `55✿` Wild, `+12✿` with spring chemistry drift) to recombine 1 or 2 parents into 4 mature (`age = 34`) diversity-screened seedlings alongside first-principles biophysical and *de novo* synthesized molecule readouts.
3. **`Codex` (`Commissions & Atlas`, `Specimens & Tree`, `Market & Seeds`):** Claims non-destructive rotating **Royal Commissions** (`1/season` free reroll), tracks first-discovered *de novo* molecules (`+12◆` each) and 6 Sanctuary Personal Records, explores the interactive SVG ancestry DAG, exchanges `EDENICA1:` seeds, browses `/api/market`, and mints immutable records to TON DNA Store v5.
