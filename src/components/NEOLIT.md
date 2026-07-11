# UI Components Component

## Scope
This directory contains the Vue 3 components that make up the user interface of the Flowercraft application. It follows an Atomic Design-inspired structure, with reusable primitives in `ui/` and feature-specific components in their respective folders.

## Structure

### 1. Feature Modules
- **Lab (`lab/`):** The primary gameplay view. Contains the flower simulation renderer, statistics, and evolution controls. The root app hides rather than unmounts it during tab navigation, preserving the grown renderer/worker state for the browser session. (See `lab/NEOLIT.md`)
  - **`LabPanel.vue`**: Separate compact top overlays for flower stats and chemistry controls, plus a chemistry/mutation settings popup. Plain regrow and draft preview/discard controls are owned by the renderer action overlay; lineage controls own mint/genotype/new-lineage sizing affordances.
- **Evolution (`evolution/`):** Live evaluator monitor and local dev control surface. Polls static JSON written by the background topology evaluator, can start/resume/pause/stop the local evaluator through Vite middleware, and renders selected best candidates without changing the active lab lineage. (See `evolution/NEOLIT.md`)
- **Chemistry (`chemistry/`):** Encyclopedia of discovered chemicals and periodic table views.
- **Guide (`../guide/`):** Mobile-first user-facing Field Guide for chemistry, ontogenesis, evolution, and application mechanics, rendered inside the app as the `GUIDE` bottom-navigation tab and separately through `guide.html`. (See `../guide/NEOLIT.md`)
- **Market (`market/`):** Fixed-price TON DNA ownership plus app-coin lineage-access auctions in graph/grid views. See `market/NEOLIT.md`.
- **Garden (`GardenTab.vue`):** Lab-internal axonometric Three.js gallery of static baked lineage-tip meshes on dedicated plinth/halo spots. It uses the shared live face and edge shaders with decoded metabolic face RGB/density plus structural edge RGB/opacity; unique display edges are reconstructed from baked triangles. Selection opens a compact action card; local unminted tips can be deleted, while minted/acquired flowers can be archived/restored and every record can reopen in Specimen.
- **Social (`social/`):** League leaderboard, sequential tasks, notifications, referrals, and premium progress. See `social/NEOLIT.md`.

### 2. Layout (`layout/`)
- `AppHeader.vue`: Authenticated Telegram avatar/name with initials fallback, account-wide coins, leaderboard score, premium state, and TonConnect. Mobile keeps the avatar visible while collapsing its name and gives the wallet a bounded 104–128 px flex slot so it cannot be squeezed off-screen; action-specific growth and mutation budgets do not live in global chrome. The single-line ticker horizontally scrolls long action/error messages and otherwise rotates current task, inbox, mint, growth, and seed summaries; persistent notifications remain in Social/Inbox.
- `BottomNavigation.vue`: Production shows Lab, premium-gated Chemistry, Market, and Social. Staging may additionally enable Evolution and Guide through build-time feature flags.

### 3. Primitives (`ui/`)
Reusable, stateless UI components implementing the design system.
- `Button.vue`, `Card.vue`, `Badge.vue`, `ProgressBar.vue`.
- `IconContainer.vue`: Wrapper for consistent icon sizing/styling.
- `ToastHost.vue`: Development-only thin physics status line backed by `uiStore`. Short-lived action feedback is rendered by `AppHeader.vue`, so it cannot cover page controls or alter the diagnostics line.
  - Backend labels distinguish `GPU XPBD Worker`, `GPU XPBD Main`, `GPU XPBD unavailable`, `CPU XPBD`, `CPU Worker`, `CPU Worker fallback`, and graph `GPU` instead of collapsing fallback paths to one ambiguous CPU label.

## Root Components
- `FlowerRenderer.vue`: The Three.js wrapper component that renders the 3D flower simulation. It bridges the Vue reactivity system with the `src/flower` simulation engine.
  - Exposes the current relaxed surface as a validated compact baked-mesh payload for Garden persistence; baking does not rerun simulation or physics.
  - Integrates `LabPanel` for simulation statistics and top-settings-triggered control popup.
  - Passes the rendered flower's serialized creation context into `LabPanel`, where top context shortcuts can restore or randomize the environment source and request that the lab recreate the current lineage/draft flower from the same genotype.
  - Exposes `grow(steps)` so the lab action overlay can grow the currently visible renderer without routing through the panel popup.
  - Routes chemistry popup injections and saved-context loads to the environment; saved-context selection updates the store-owned environment source and active renderers replace their worker environment from a cloned plain serialized payload. Root chemistry is populated by simulation absorption rather than direct UI targeting.
  - Worker initialization prefers a flower object's `creationContextSource` when present, then falls back to the active store environment. This lets read-only compare/evolution renderers replay a genotype under the chemistry context that created it without overwriting lab settings.
  - Selects renderer physics through separate `config.physics.algorithm` and `config.physics.execution` axes. The active config is GPU XPBD (`algorithm: "xpbd"`, `execution: "gpu"`): it prefers `xpbdGpuWorker.js`, then uses the same WebGPU XPBD solver on the window/main thread when worker WebGPU is unavailable. CPU XPBD is only used when explicitly configured with CPU execution. WebGPU graph relaxation is `algorithm: "graph"`, `execution: "gpu"`; d3-force-3d worker graph relaxation is `algorithm: "graph"`, `execution: "cpu"`.
  - Runs XPBD continuously after growth/restart and clamps alpha at the minimum instead of stopping physics as a substitute for convergence. Full scene rendering is still skipped while idle unless controls, physics, topology updates, resize, mutation-mode ring animation, transfer blinks, or active pollen particle animation need a new frame.
  - Preserves node positions/velocities across growth updates for display continuity. In the active GPU-worker path, `xpbdGpuWorker.js` owns the relaxed position mirror and runs `topologyHandoff.js`. The renderer keeps the currently displayed graph separate from the latest biological graph, briefly coalesces rapid topology uploads, continues accepting ticks for the displayed version, and atomically swaps Three geometry only when a matching prepared handoff arrives. A bounded sent-version map permits valid intermediate handoffs during growth bursts instead of freezing until the final rewrite.
  - Topology handoff diffs nodes, links, and faces to mark the changed two-ring patch. Preserved nodes outside it and preserved root-frame nodes receive fading temporary anchors. Locked handoff projection uses a small edge-length band; new/rewired edges carry their prepared starting length into GPU buffers and mature toward the normal band over solver ticks rather than snapping on the handoff frame. New vertices prefer the consistently wound preserved local surface normal, including on concave lobes/necks, rather than reclassifying outward direction from the global flower center.
  - CPU XPBD remains the explicit CPU reference. GPU XPBD normally runs through `xpbdGpuWorker.js`; main-thread WebGPU fallback uses the same topology preparation and relaxed-state merge. GPU XPBD batches solver ticks per readback, preserves prepared signed volume instead of forcing a sphere target, runs bounded live vertex/triangle and edge/edge collision after structural passes, periodically refreshes candidates from current positions, repairs signed triangle orientation against the prepared reference, and applies staggered symmetric nonlocal vertex-triangle proximity repair plus edge-crossing repair. Sphere-style shell inflation is disabled for branched meshes, and collision repair may leave links inside a bounded length band. Runtime mesh ticks smooth solver positions and recompute normals/bounds.
  - The status line publishes GPU XPBD topology counts (`nodes/links/faces`) and applied displacement (`d`) alongside tick/alpha. These counters distinguish “GPU backend started” from “GPU received real topology” and “GPU output moved the rendered graph.”
  - GPU XPBD initialization always passes current triangle indices when graph data already exists; otherwise it starts after the first worker topology sync. This prevents a visible `GPU XPBD` status from running an edge-only startup state without area/hinge constraints.
  - XPBD topology sync updates worker/main-GPU buffers only for structural signature changes and replaces alpha with the configured growth value. Same-topology biological updates do not rebuild solver buffers; the renderer updates existing color/alpha attributes and edge/reproductive appearance without reallocating the face geometry or recomputing normals/bounds.
  - On the first worker graph update, renderer continuity seeds any nodes without coordinates from already placed topology neighbors before physics starts. This avoids the live-app case where an auto-grown mesh arrived with non-root nodes at implicit `(0,0,0)` and XPBD had to recover from a collapsed handoff instead of from a valid shell-like initial layout.
  - Segments rendered edge lines at `PHYSICS_CONFIG.maxRelaxedEdgeLength` as a display fallback; physical linked-edge projection is owned by `src/flower/edgeConstraints.js`.
  - Draws faces on the opaque depth-writing path; cell optical density is passed as an `alpha` vertex attribute but the face shader maps it to an opaque density/saturation/value cue instead of blended transparency, because blended or dithered shell transparency causes sorting artifacts and extra render cost on dense shells. Edge lines render afterward as depth-tested transparent line segments with their own chemistry-derived alpha channel and are lifted slightly along vertex normals so wires remain visible without acting like a separate overlay layer. Edge color is intentionally weighted toward the cell structural projection rather than the face metabolic color.
  - Draws ambient glow through Three.js postprocessing (`EffectComposer` + `RenderPass` + `UnrealBloomPass` + `OutputPass`) instead of custom blur shaders or point sprites. The composer renders first as a background bloom layer, then the normal scene renders over it with depth cleared so mesh/edges stay crisp.
  - Classifies renderer graph links into the root-connected component and detached debris components. The camera target and root-area indicator use only the component connected to root cell `id: 0`, while detached pieces remain rendered and relaxed by physics without pulling focus.
  - Anchors a minimalist root-area indicator below the fixed root vertex (`id: 0`, `y: 0`): normal mode uses solid age-step circles tinted from the current flower colors, while mutation mode swaps them for a few soft wavy rings that rotate and pulse through the renderer animation loop.
  - Renders reproductive simulation projections as separate point layers: bloom halos from cell phase projection, pollen particles from emitted chemical packets, and seed points from flower-level seed artifacts. Pollen particles include serialized velocity and are locally extrapolated/faded between biological worker updates so they keep moving when mesh physics is idle; these layers are render-only and do not participate in physics.
  - Renders neighbor chemical transfer telemetry as short-lived edge blinks blended into the existing edge-line colors. Transfer blinks are render-only and do not participate in chemistry, topology, or physics.
  - Publishes physics status to `uiStore` only when `publishStatus` is enabled so hidden compare renderers can relax without overwriting the active status line.
  - Owns renderer/physics animation-frame lifecycle and resize handling.
- `GenotypeExplorer.vue`: Visualizer for the genetic code.
- `ChemicalRenderer.vue`: Interactive chemical designer and reaction simulator with context stats display from formal molecule projections (molecule count plus averaged mass, persistence, reactivity, energy, mobility, field, and motif entropy).
  - Uses `Chemical3DPreview` for main 3D view and sandbox builder preview; missing molecule coordinates are filled deterministically from graph-local node order.
  - Features: React, save/load, guarded clear context, random molecule injection, and label toggle (Off/Topology/Full)
  - Tabbed interface: Builder (periodic table + sandbox), Registry (molecule list), Logs (reaction history)
  - Saves molecule graph data for later injection instead of notation-only reconstruction.
  - Uses the global status line for reaction/save/load/delete feedback instead of blocking alerts or console-only status.

## Conventions
- **Styling:** Tailwind CSS + DaisyUI utility classes.
- **State:** Components largely derive state from `src/store/` but manage local transient UI state (like tab selection or hover states).
- **Communication:** Props down, Events up. Complex state via Pinia.
- **Feedback:** User-facing async/action feedback should use `uiStore.addToast()` and the status line, not `alert()` or floating popups.
- **Telegram gestures:** Startup posts `web_app_setup_swipe_behavior` directly with vertical swipes disabled instead of mounting the SDK swipe dispatcher. Lab renderer layers and canvases use `touch-action: none` so Three.js owns their pointer gestures.
