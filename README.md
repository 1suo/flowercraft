# System Architecture

## Project Overview
Edenica is a generative flower breeding and simulation game where players grow, evolve, and trade digital flowers.
The core engine is a digital-native simulation of emergent ontogenesis, modeling flower growth through genotype-driven cell division, procedural chemistry, and hypergraph-based structure.
The project integrates with the TON blockchain to persist and trade unique flower genotypes (DNA).

## Tech Stack
- **Frontend Framework:** Vue 3 (Composition API) + Vite
- **Language:** JavaScript / TypeScript
- **Styling:** Tailwind CSS + DaisyUI
- **State Management:** Pinia
- **3D Rendering:** Three.js
- **Physics/Layout:** CPU XPBD closed-surface relaxation, WebGPU graph relaxation, and d3-force-3d worker graph relaxation
- **Icons/Feedback:** lucide-vue-next + compact header notification ticker; staging-only physics diagnostics remain a separate status line
- **Brand/UI tokens:** `public/logo.svg` is the canonical Edenica mark and `src/designTokens.js` is the source for its neon-green/magenta brand anchors, neutral surfaces, semantic action palettes, and chemistry preview swatches consumed by Tailwind, shared primitives, and non-CSS renderers.
- **Blockchain:** @ton/ton, official @tonconnect/ui client, @telegram-apps/sdk-vue
- **Backend/Services:** Node.js 24 Vercel Functions in Frankfurt (`fra1`), colocated with Supabase Postgres in `eu-central-1`; Telegram Mini App authentication; Local Simulation Engine

## Containers & Components

### 1. Frontend Application (`src/`)
Single deployable web application.
- **Application shell** (`src/App.vue`, `src/components/layout/`): Authenticated tabs share one persistent header and one TonConnect button root; switching pages updates header metadata without resetting the wallet widget.
- **Simulation Engine** (`src/flower/`) ...
- **State Management** (`src/store/`) ...
- **TonConnect** (`src/tonconnect/`): Vue provider/button adapter around the official TonConnect UI client; DNA transaction validation and execution remain in the state layer.
- **Application Contracts** (`src/contracts/`): Environment-neutral ownership, snapshot revision, Garden reconciliation, and UI action-state projections shared by the frontend and API.
- **UI Components** (`src/components/`) ...
- **Garden** (`src/components/GardenTab.vue`, `src/store/gardenStore.js`): A top-level passive-growth view backed server-side by target/current biological state and authoritative purchased layout capacity. Placement initializes independent age-zero biology; only an exact current-age browser mesh may render, while the retained Lab mesh remains separate. Removing a flower resets Garden growth/output without deleting its lineage.
- **Field Guide** (`src/guide/`): Shared static guide content rendered as an in-app tab and as a standalone static entry.
- **Generated Data** (`src/data/`) ...

### 2. Backend Services (`api/`)
Vercel Serverless Functions providing server-side logic and persistence.
- **Deployment topology:** One Vercel project, `edenica`, owns both environments. Automated Git deployments are limited to `staging` and `main`; commits remain on `local` until they are merged into an environment branch. The production branch uses `edenica.vercel.app`; the staging branch uses `edenica-staging.vercel.app` with Preview-scoped environment values. The test and production Telegram bots use their matching branch URL and credentials.
- **Telegram Bot** (`api/bot.ts`): grammY-based bot for user onboarding and web app entry.
- **Sync API** (`api/sync.ts`): Secure user data persistence via Telegram auth and Supabase Postgres.
- **Leaderboard API** (`api/leaderboard.ts`): League-filtered rankings from indexed Postgres documents.
- **Utilities** (`api/_utils/`): Telegram initData verification and a transactional Postgres document adapter.

### 3. Diagnostic Scripts (`scripts/`)
Node-side validation, profiling, chemistry context analysis, and projection audit harnesses for the local simulation engine. See `scripts/README.md`.

### 4. Database Migrations (`supabase/`)
Tracked Supabase Postgres schema and indexes. See `supabase/README.md`.

### 5. Blockchain (External)
- **Networks:** TON testnet for staging and TON mainnet for production.
- **Contract source:** `../edenica-contract/contracts/dna_store.tact` (DNA Store v3).
- **Interaction:** Environment-selected Edenica DNA Store v2 via `flowerStore.js` and TonConnect. The contract owns fixed-price transfers; Supabase Postgres owns app-coin lineage-access auctions.

### 6. MVP Persistence and Economy
- Supabase Postgres stores Telegram-authenticated user resources, lineage/context projections, acquired lineage access, tasks, notifications, payments, and off-chain auctions in an indexed JSONB document table. Pollen is the sole ranking score and is harvestable only from confirmed on-chain Garden flowers; seeds remain available to local flowers. There is no Firebase data migration; the Supabase database starts empty.
- The server is authoritative for coins, pollen, licenses, growth capacity, seeds, referral rewards, task claims, and payment delivery. Client event requests are bounded and idempotent.
- Every authoritative user mutation advances `stateRevision`; the client replaces economy/task/resource state only with a complete snapshot whose revision is not older than the current one. This prevents late concurrent responses from restoring spent resources or hiding rewards.
- A global lineage is a tree of genotype nodes. Each root has a chemical-context reference; descendants inherit the nearest ancestor context unless they attach an override. Full molecule graphs remain off-chain while TON stores the matching 256-bit context hash.
- Lineage ownership is derived by `src/contracts/lineage.js`: only unminted local copies are mutable/mintable/deletable; canonical minted nodes are immutable, while creator, entitlement, and Garden copy edges grant placement and extension without writing a singular app owner onto minted DNA.

## Critical Workflows

### Chemistry/GeneVM V2
- Existing `fc01` sequences keep their serialized bytes but use promoter/receptor execution semantics. Chemistry/topology/development state addresses a local genotype window, promoter affinity ranks that window, and genes sense molecule/site/motif affinity to catalyze legal conserved transitions instead of directly constructing molecules.
- Runtime reactions convert cell Celsius temperature to Kelvin, conserve weighted atom inventory and formal charge, and make bond order/formal charge reachable. Accepted allocating growth rewrites convert a quoted chemical payment into structural cell mass; rejected/no-op rewrites consume nothing.
- Rendering derives cached 400-700 nm optics from the molecular graph rather than assigning color to aggregate traits. Unsaturated, charged, cyclic, strained, and exposed free-valence sites form the optical basis; atom electronegativity/formal and partial charge, polarity context, strain, and motif context set on-site energy, while bond order/covalent fit/strain/cyclic coupling set graph coupling. Eigenvalue gaps plus graph-local transition moments produce oscillator strengths. Saturated carrier molecules normally remain visibly transparent. Cell-level molecular absorption/scattering coefficients mix by local chromophore weight and use Kubelka-Munk reflectance before D65/CIE XYZ integration to linear sRGB, then blend with the same molecules' graph-derived RGB competition so weak carriers cannot wash every cell into one muddy color. A per-cell sparse motif-fingerprint signal of the cell's internal absorbed/reacted molecules can increase local contrast, but it never assigns hue or replaces molecular RGB channel ordering; the selected global context is never used as a shared color. Boundary orbitals independently respond to accessible charge/free-valence and exposed-bond coupling, so edges can match or differ without a hue offset. Hue/S/V remain diagnostics only; genotype position, cell id, cell age, and tissue topology add no tint. Audits separately report orbital transitions, isolated-molecule gamut, and whole-cell mixture hue/saturation/value.
- The CPU hot path uses O(1) registry reuse for known molecules, direct formal-field reaction energy, revision-keyed ecology caches, staggered bounded reaction attempts, batched chemistry revision invalidation, and synchronous pre/post-absorption chemistry snapshots. Neighbor flux is iteration-order independent, while renderer-only transfer telemetry is spatially rotated and bounded independently from the transported chemistry.

### 1. Flower Growth Loop
The authenticated application keeps the Lab component mounted while other tabs are visible, preserving its renderer, worker, grown flower, draft, and local lineage cursor for the browser session. The shell still signals inactive page state so Lab closes transient menus, teleported sheets, dialogs, and comparison overlays on navigation. If synchronization accepts a different Telegram identity, the shell resets the account-scoped Lab/Garden stores and terminates their pending local workers before the new account is rendered.

1. `Flower` instance instantiated within `bioWorker.js` with a `Genotype`.
2. UI or mutation preview flow sends `grow(steps)` message to worker.
3. Lab-created flowers and worker previews receive a store-owned environment context source. The default random source is generated once and reused across regeneration/mutation until the user selects a saved context or edits generated-context dimensions. Flower identity is derived from genotype plus the maintained source context, so deterministic pollen/seed side effects follow the active chemistry source rather than construction order.
4. `grow()` first maintains per-cell exterior surface reservoirs according to the active mode (`autoinject`, `endless`, or `manual`), then triggers `Cell.tick()` for all cells:
  - **Absorption & Transfer:** Each closed-surface cell absorbs from its own exterior reservoir, not from one shared global bucket. `autoinject` refills local reservoirs toward exposure-scaled source proportions, `endless` gives each cell a non-depleting source clone for that absorption pass, and `manual` lets local reservoirs deplete until changed by context replacement or refill. Daughters split the parent's local exterior reservoir instead of receiving a fresh full context. Oversized legacy contexts and low-total generated envelopes are normalized only into bounded exterior availability while preserving proportions; default synthetic contexts and snapshot replay keep exact amounts. Cells then absorb selectively according to effective membrane state and molecule mobility/size/field/accessibility. Effective membrane permeability/transport/field are descriptor-gated and recomputed from live chemical ecology, so chemistry affects membrane behavior without letting explicit zero-permeability cells absorb. Chemical transfer to hypergraph neighbors is deterministic, molecule-transferability-gated, and down-gradient into receptive neighbors; runtime growth snapshots membrane/mass/view state for each transport phase instead of recomputing it for every species/neighbor pair.
   - **Execution:** Each cell computes a deterministic expression address from descriptor bytes, promoter-field chemistry, local topology bytes, cell age, division phase, and generation, then promoter-ranks the addressed genotype window and executes one selected gene normally. There is no cyclic scan, no promoter-prefix probe, and no guaranteed full-genotype coverage.
   - **Growth Control:** Topology growth continues only when repeated `GG` executions pass the cell growth-potential gate and then apply a topology-situated hypergraph rewrite. In closed-surface mode, the existing raw action bits are treated as procedural patch intent: add/connect/remove/subdivide/stitch flags synthesize closed triangular surface patches such as fan subdivisions, two-child face patches, edge splits, edge flips, and guarded collapses. The configurable local-topology constraint layer then rejects and rolls back rewrites that would leave invalid tissue neighborhoods; triangular surface faces must form closed 2-manifold incidence where every validated face pair is shared by exactly two triangles. Expression coverage is telemetry, not a stop condition.
   - **Reaction:** Deterministic background reactions and synthesis based on molecular topology, descriptor bytes, topology context, and VM action state (no runtime RNG).
   - **Update:** 64-bit Descriptor recomputed to sync physical and metabolic state.
   - **Reproductive Flux:** Descriptor/topology/VM phase projections can emit pollen particles as chemical mass leaving cells and can condense seeds as flower-level genotype+chemistry artifacts; seed variation uses deterministic context-derived mutation drivers.
5. Worker sends an `update` after every requested grow step and a final `growComplete`. The optional `maxNewCells` budget is unbounded when omitted/null; only an explicit finite value caps new topology during that request. Capacity-rejected hypergraph rewrites report their required allocation width through `capacityBlockedRequired`; Lab uses that signal to replace a repeatedly no-op Grow 10 action with the authoritative early-refill action even when a small unusable remainder exists.
6. Physics Worker and Renderer sync with sanitized Hypergraph graph data:
   - Physics links are unique unordered pairs; self-links are not emitted.
   - Existing node positions/velocities are preserved by id, while new nodes are seeded near connected preserved neighbors.
   - Renderer physics is selected by two separate config axes: `config.physics.algorithm` (`xpbd` or `graph`) and `config.physics.execution` (`cpu` or `gpu`). The active config is GPU XPBD (`algorithm: "xpbd"`, `execution: "gpu"`). It tries worker-hosted WebGPU first and falls back to the same WebGPU XPBD solver on the window/main thread when worker WebGPU is unavailable; it does not switch to CPU XPBD unless explicitly configured for CPU execution. GPU topology handoff diffs the changed surface patch, preserves untouched/root-frame tissue with fading anchors, carries the previous local surface normal into rewritten faces, and matures new edge/area/hinge rest shapes instead of globally snapping to regular targets. The live area constraint compares signed area to the triangle orientation at the start of the current solver tick, preventing a face from collapsing through itself while allowing that temporal reference to rotate with the mesh on the next tick. Signed volume preserves the prepared branched shape; bounded collision includes exact local fold/piercing contacts beyond directly adjacent faces and uses a wider edge band so clearance is not immediately pulled back into overlap. CPU XPBD cleanup scans are capped for diagnostic runs, and GPU readback repair is throttled after alpha drops while visual readback continues. Piercing endpoints move together toward the wound outside; ordinary exterior proximity uses the shortest contact vector to avoid contact-induced branch torque. The renderer double-buffers displayed and pending topology so the previous valid mesh can keep receiving physics frames until a versioned handoff atomically replaces it. Same-topology chemistry updates use an appearance-only mesh update.
7. Chemical state crossing worker/UI boundaries uses explicit molecule graph serialization (`nodes`, `edges`, metadata). Generated source entries persist exact graphs/quantities plus a small versioned envelope containing only the supply mode and proportional refill rate consumed by runtime; the UI/worker payload preserves that envelope so runtime can distinguish generated low-total sources from legacy high-amount sources. Specimen snapshots also carry cell-id-addressed exterior reservoirs so local depletion survives Lab/Garden hydration; `externalChemicals` is only the average environment view sent to UI and legacy readers. Generator seed, inventory ledger, and speciation diagnostics are not replay fields. Worker transfer and autoinject refill preserve positive fractional quantities. Rational notation is retained for display/cold storage, not hot simulation reconstruction.
8. The server specimen contract captures biological topology, deduplicated molecule graphs, per-cell chemistry/development, environment, and reproductive state, but never relaxed or baked coordinates. Browser IndexedDB may augment that state with cell-id-addressed relaxation and a baked visual warm start. When those local coordinates are absent, Lab/Garden hydrate the biological topology and run relaxation without ontogenesis or capacity accounting, then cache coordinates locally.

### 2. Genotype Evolution
1. `Genotype` is a binary sequence of opcodes/nucleotides. New random lineages default to `config.genotype.defaults` (`256` genes x `64` nucleotides), and the configurable maximum is also `256`.
2. `toHexString()` writes a self-describing `fc01` genotype encoding with per-gene lengths; legacy fixed `32 x 34` hex payloads still decode.
3. `mutate()` applies opcode mutations using configured gene/opcode rates, an optional flattened genotype range, and optional RNG injection for seeded/evaluated reproduction.
4. The lab UI previews mutated flowers as drafts and auto-grows them to the configured preview age before committing them to lineage.
5. `crossover()` recombines two genotypes.
6. New Genotype is used to seed a new `Flower`.
7. Evaluator-generated winner genotypes are saved in `src/data/exampleGenotypes.json`; the first saved champion seeds the default active genotype. Lab no longer exposes a winner picker.

### 3. Core Diagnostics
1. `npm run test:core` runs deterministic invariants for simulation contracts that should not regress.
2. `npm run evaluate:topology` runs an open-ended champion hill-climber and continuously checkpoints selected unique genotype/context winners to `src/data/exampleGenotypes.json`; the first winner seeds a fresh Lab. Structurally invalid candidates are ranked below integrity-eligible closed surfaces, then eligible candidates are selected by configurable geodesic-band architecture, connected terminal lobes, tissue order, sparse-snapshot developmental coherence, and band-aligned color gradients. Surface size is a small saturating bonus rather than the dominant objective, while thin tissue remains a fixed suppressing gate. Band count, outward size direction/change rate, lobe count, and gradient amount are phenotype targets rather than genotype ranges. Morphology/color analysis runs once on the final biological graph; development reuses snapshots collected only at `snapshotEvery`. The evaluator does not import renderer, XPBD, geometry relaxation, coordinates, or collision handling, and no longer installs per-cell growth telemetry wrappers. Default exploration remains `64` children per round across local, medium, archive, and fresh-random lanes. The local Evolution tab passes grouped controls through `/evolution/control`; static hosting remains monitor-only. A shared `.tmp/evolution.pid` lock prevents concurrent writers. Pass `--rounds=N` for bounded diagnostics.
3. `npm run profile:chemistry` profiles organic and synthetic grow scenarios for CPU hot paths.
4. `npm run preview:motifs` prints a small development preview of live sparse motif fingerprints for four concrete large molecule graphs, including feature highlights, pairwise sparse distances, and explanation slices without category labels.
5. `npm run audit:projections` emits a seeded observational report for chemistry convergence, sparse coupled motif-fingerprint weight/sketch dispersion, exploratory provisional response geometry, reaction-to-C64/Descriptor8/receptor/fixed-genotype correspondence, color, genotype/VM execution, VM-to-hypergraph rewrites, tissue signatures, and renderer edge-cap projection. Response geometry now uses the `fc-chemical-response-fingerprint-1` paired chemistry fingerprint: assumed diagnostic volumes/concentrations, fixed source-independent probes, source-only/probe-only/empty controls, and no genotype or UI class labels. The routine audit runs only a small smoke sample; it does not declare context categories or qualification.

### 4. Field Guide Publishing
1. Guide source content lives in `src/guide/content.js`.
2. The main app renders the same content through the `guide` bottom-navigation tab.
3. `npm run build:guide` uses `vite.guide.config.js` and `guide.html` to build a standalone static guide into `dist-guide` without Telegram/TonConnect startup or simulation workers.

### 6. Blockchain Persistence
1. The Lab persists retained local branches and canonical chemical contexts in Supabase Postgres.
2. A minted TON DNA node is one canonical global genotype/context record. User ownership of a usable copy is many-to-many through user-scoped entitlements and Garden/Lab records; acquiring it never rewrites a singular owner onto the canonical node.
3. Each user's unminted descendants remain private account-owned nodes. Minting skips any canonical minted ancestors, then walks only the selected path's unminted continuation in order so each child references the already-minted ancestor or newly confirmed parent id. A wholly local root therefore creates a new TON tree, while a branch from an acquired genotype extends that global ancestor.
   Normal first-time minting performs no historical-chain scan. A pending marker stores the wallet and exact next-DNA boundary only around wallet submission; uncertain submissions recover within that bounded range, while cancelled prompts clear the marker.
4. Root DNA supplies a context hash; descendants inherit the primary parent's effective hash unless they override it.
5. The ordered nodes become a global lineage. Acquired DNA may seed any number of independent user-owned local branches.
6. Staging and production use separate TON configuration inside the single `edenica` Vercel project. Staging's Preview-scoped `APP_URL` and TonConnect manifest identify `edenica-staging.vercel.app`; production must not receive the testnet contract address or RPC endpoint.
7. The first DNA using a canonical context hash automatically registers that hash on TON with its first minter/time; every later DNA increments its reference count. Supabase retains the full canonical molecule graph under the same SHA-256 because large graph payloads are not duplicated on-chain.
8. Market discovery is chain-backed: the API reads the configured DNA Store and keeps a Supabase projection for paging, reverse-child traversal, contexts, auctions, and previews. A failed post-mint projection write cannot hide DNA that exists on TON.
9. Browser-rendered 128 px WebP previews are stored privately in Supabase Storage while DNA is unminted. Mint confirmation publishes an immutable copy; IndexedDB may cache previews but is not their durable source.

### 7. MVP Commerce and Progression
1. Telegram `initData` bootstraps the server-owned user snapshot through `/api/sync`. When Vite development has no launch data, the store uses a compile-time development-only snapshot so the local Telegram mock workflow remains usable; that mock session persists user, lineage, Garden-layout, and economy metadata in versioned browser storage across reloads. Deployed builds always require verified `initData` and use the server database instead.
2. Telegram Stars invoices sell lifetime premium and fixed coin packs; the bot grants goods only after an idempotently recorded successful payment.
3. Fixed-price TON purchases transfer ownership and pay the protocol fee. Coin auctions grant non-exclusive in-app lineage access without changing TON ownership.
4. Growth consumes rolling four-hour cell capacity; accepted mutations consume daily seeds. Referrals, daily claims, milestone generations, spending, and tasks update coins/points transactionally.
