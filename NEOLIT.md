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
- **Physics/Layout:** CPU XPBD closed-surface relaxation, WebGPU graph relaxation, and d3-force-3d worker graph relaxation
- **Icons/Feedback:** lucide-vue-next + in-app status line
- **Blockchain:** @ton/ton, @telegram-apps/sdk-vue (TON Blockchain integration)
- **Backend/Services:** Firebase (Auth/Persistence), Local Simulation Engine

## Containers & Components

### 1. Frontend Application (`src/`)
Single deployable web application.
- **Simulation Engine** (`src/flower/`) ...
- **State Management** (`src/store/`) ...
- **UI Components** (`src/components/`) ...
- **Project Wiki** (`src/wiki/`): Shared static wiki content rendered as an in-app tab and as a standalone static entry.
- **Generated Data** (`src/data/`) ...

### 2. Backend Services (`api/`)
Vercel Serverless Functions providing server-side logic and persistence.
- **Telegram Bot** (`api/bot.ts`): grammY-based bot for user onboarding and web app entry.
- **Sync API** (`api/sync.ts`): Secure user data persistence via Telegram auth and Firebase.
- **Leaderboard API** (`api/leaderboard.ts`): Aggregated global rankings from Firestore.
- **Utilities** (`api/_utils/`): Telegram initData verification and Firebase Admin initialization.

### 3. Diagnostic Scripts (`scripts/`)
Node-side validation, profiling, and projection audit harnesses for the local simulation engine. See `scripts/NEOLIT.md`.

### 4. Blockchain (External)
- **Network:** TON Testnet
- **Contract:** DNA Storage Contract (`kQCWMbeNKUUZWzjLEa5t8AoMGnExGS7z1NxBrgx1Jb-DIPO0`)
- **Interaction:** Via `flowerStore.js` and TonConnect.

## Critical Workflows

### 1. Flower Growth Loop
1. `Flower` instance instantiated within `bioWorker.js` with a `Genotype`.
2. UI or mutation preview flow sends `grow(steps)` message to worker.
3. Lab-created flowers and worker previews receive a store-owned environment context source. The default random source is generated once and reused across regeneration/mutation until the user selects a saved context or edits generated-context dimensions. Flower identity is derived from genotype plus the maintained source context, so deterministic pollen/seed side effects follow the active chemistry source rather than construction order.
4. `grow()` first maintains the outer chemical context according to the active mode (`autoinject`, `endless`, or `manual`), then triggers `Cell.tick()` for all cells:
   - **Absorption & Transfer:** Chemical transfer to hypergraph neighbors is concentration/permeability-driven, descriptor-gated, deterministic, and emitted as bounded transfer events for render-only edge blinks; runtime growth does not use hidden stochastic rounding.
   - **Execution:** Each cell computes a deterministic expression address directly from its descriptor bytes, local topology bytes, division phase, and generation, then executes the addressed gene normally. There is no cyclic scan, no promoter-prefix probe, and no guaranteed full-genotype coverage.
   - **Growth Control:** Topology growth continues only when repeated `GG` executions pass the cell growth-potential gate and then apply a topology-situated hypergraph rewrite. In closed-surface mode, the existing raw action bits are treated as procedural patch intent: add/connect/remove/subdivide/stitch flags synthesize closed triangular surface patches such as fan subdivisions, two-child face patches, edge splits, edge flips, and guarded collapses. The configurable local-topology constraint layer then rejects and rolls back rewrites that would leave invalid tissue neighborhoods; triangular surface faces must form closed 2-manifold incidence where every validated face pair is shared by exactly two triangles. Expression coverage is telemetry, not a stop condition.
   - **Reaction:** Deterministic background reactions and synthesis based on molecular topology, descriptor bytes, topology context, and VM action state (no runtime RNG).
   - **Update:** 64-bit Descriptor recomputed to sync physical and metabolic state.
   - **Reproductive Flux:** Descriptor/topology/VM phase projections can emit pollen particles as chemical mass leaving cells and can condense seeds as flower-level genotype+chemistry artifacts; seed variation uses deterministic context-derived mutation drivers.
5. Worker sends `update` message with serialized state back to main thread.
6. Physics Worker and Renderer sync with sanitized Hypergraph graph data:
   - Physics links are unique unordered pairs; self-links are not emitted.
   - Existing node positions/velocities are preserved by id, while new nodes are seeded near connected preserved neighbors.
   - Renderer physics is selected by two separate config axes: `config.physics.algorithm` (`xpbd` or `graph`) and `config.physics.execution` (`cpu` or `gpu`). The active config is GPU XPBD (`algorithm: "xpbd"`, `execution: "gpu"`). It tries worker-hosted WebGPU first and falls back to the same WebGPU XPBD solver on the window/main thread when worker WebGPU is unavailable; it does not switch to CPU XPBD unless explicitly configured for CPU execution. WebGPU graph relaxation is `algorithm: "graph"`, `execution: "gpu"`; d3 worker graph relaxation is `algorithm: "graph"`, `execution: "cpu"`. CPU XPBD consumes graph nodes, unique links, and triangle indices, then solves edge length, triangle area, closed volume, hinge bending, vertex separation, edge-edge collision, and bounded vertex-face/nonlocal segment-triangle collision constraints before updating the Three.js mesh. GPU XPBD runs the same constraint categories as node-owned WebGPU Jacobi kernels: gravity/integration, linked-edge projection, triangle area, closed volume, hinge/opposite-vertex bending, topology-aware vertex separation, vertex-face collision, edge-edge collision, and explicit nonlocal segment-triangle repair.
7. Chemical state crossing worker/UI boundaries uses explicit molecule graph serialization (`nodes`, `edges`, metadata). Rational notation is retained for display/cold storage, not hot simulation reconstruction.

### 2. Genotype Evolution
1. `Genotype` is a binary sequence of opcodes/nucleotides. New random lineages default to `config.genotype.defaults` (`96` genes x `64` nucleotides), while sliders can still shape future random lineages.
2. `toHexString()` writes a self-describing `fc01` genotype encoding with per-gene lengths; legacy fixed `32 x 34` hex payloads still decode.
3. `mutate()` applies opcode mutations using configured gene/opcode rates, an optional flattened genotype range, and optional RNG injection for seeded/evaluated reproduction.
4. The lab UI previews mutated flowers as drafts and auto-grows them to the configured preview age before committing them to lineage.
5. `crossover()` recombines two genotypes.
6. New Genotype is used to seed a new `Flower`.
7. Evaluator-generated winner genotypes are saved in `src/data/exampleGenotypes.json`; the first saved champion seeds the default active genotype. Lab no longer exposes a winner picker.

### 3. Core Diagnostics
1. `npm run test:core` runs deterministic invariants for simulation contracts that should not regress.
2. `npm run evaluate:topology` runs an open-ended dual-surface champion hill-climber and continuously checkpoints selected unique winners to `src/data/exampleGenotypes.json`; the store consumes the first winner as the default champion genotype. `status.current` is the selected champion, while `status.evaluating` is the child being tested. Winner export keeps the highest score entries with unique genotypes only; there is no topology-class diversity cap. The evaluator treats genotype and chemical context as an evolved pair. Pass `-- --from-current-winner=true` to seed the first initial candidate from the highest saved winner in `src/data/exampleGenotypes.json` (or `-- --winner-in=path` for another saved result) while filling the rest of the initial population randomly. Fitness is staged: viability gates connected closed growth, regularity is the strongest post-viability pressure and rewards smooth or coherent root-shell neighbor counts, outward branch counts, shell transition/ring sizes, and topology signatures, body-plan scoring favors broad lobed closed bodies over thin branches or single compact amoeba blobs, pattern scoring favors coherent curvature/growth-front organization, and chemistry scoring favors growth-front role separation, useful context uptake, controlled reactivity/transport, metabolic efficiency, internal ecology, and robustness proxies. The previous flat inner/boundary ratio is still serialized as legacy context inside `stagedFitness`, but no longer selects winners by itself. Default exploration is broad: `64` children per round with roughly `42%` local mutations, `30%` medium mutations, `12%` archive-parent mutations, and `16%` fresh random children. In local Vite dev, the Evolution tab can start/resume, pause, or stop the evaluator through `/evolution/control`, which writes `public/evolution/control.json`; static hosting remains monitor-only. A shared `.tmp/evolution.pid` lock prevents multiple local evaluator processes from writing the same outputs. Pass a finite `--rounds=N` only for bounded diagnostics.
3. `npm run profile:chemistry` profiles organic and synthetic grow scenarios for CPU hot paths.
4. `npm run audit:projections` emits a seeded JSON report for chemistry-to-descriptor/color, genotype/VM execution, VM-to-hypergraph rewrites, tissue signatures, and renderer edge-cap projection.

### 4. Wiki Publishing
1. Wiki source content lives in `src/wiki/content.js`.
2. The main app renders the same content through the `wiki` bottom-navigation tab.
3. `npm run build:wiki` uses `vite.wiki.config.js` and `wiki.html` to build a standalone static wiki into `dist-wiki` without Telegram/TonConnect startup or simulation workers.

### 5. Blockchain Persistence
1. User selects a successful Genotype.
2. `flowerStore` serializes Genotype to Hex string.
3. Transaction sent to TON contract to store DNA on-chain.
