# Lab Component

## Scope
The Lab module is the central hub of the application where the user interacts with their flowers. It allows users to view the simulation, monitor real-time statistics, and manage the evolution of their plants.

The background evaluator is monitored in the staging-only `evolution/` tab. The player Lab persists retained lineage nodes and canonical chemical contexts through the MVP backend; the selected node is a cursor and does not imply deletion of later generations or sibling branches.

## Key Components

### 1. Main View
- **`PhytoLab.vue`:** The container component for the lab view. Orchestrates the layout between the 3D renderer and the overlay UI.
  - Lab remains mounted while top-level navigation changes. `App.vue` passes its active-page state so hidden Lab menus, dialogs, comparison state, and teleported lineage overlays close without destroying the renderer. Entering Garden snapshots the committed relaxed specimen before switching tabs; Garden can hydrate/select a flower before returning to Lab.
  - Mounts a bundled/default flower into the renderer immediately. Champion lookup, acquired-lineage loading, and root persistence happen while that flower is already visible; successful persistence replaces the provisional view without an empty canvas interval.

### 2. Simulation Control & Monitoring
- **`LabPanel.vue`:** Bottom-positioned flower stats/expression overlays and a controlled popup for chemical-context, mutation, and new-lineage draft parameters. Integrated directly into `FlowerRenderer`.
  - Default view renders Cells and Age at exactly one shared bottom-action slot each, with Expression spanning exactly two slots below them. The cluster uses the same responsive slot size, gap, and edge inset as the five-button action row instead of an unrelated fixed width. Under the centered lineage ribbon, Tree stays left while compact fixed-width Mint and Chemistry controls stay right. The absolutely positioned navigator derives its width from the Lab's left/right insets rather than combining those insets with `width: 100%`; toolbar padding therefore remains visible at both screen edges. Overflow stays visible for Tree's offset count badge without stretching the right action group.
  - Chemical-context mode mounts `ContextChemistryEditor.vue` inside the settings popup instead of the full-page Chemistry designer. The editor is a single builder surface with current-context chips, saved molecule chips, sandbox preview/actions, Push-to-context, and a readable compact `PeriodicTable.vue` whose matrix owns the only table scroll. Chemical context randomization is the bottom mode action, not a duplicate popup control. Genotype-local context selection stays in the right-side lineage context dropdown.
  - Context rows selected from the active lineage dropdown apply directly to the selected manageable genotype through `lineageStore.relinkContext()` and return Lab to normal mode; they do not open the chemical editor. New context opens a chemical-context draft, and Keep relinks the selected genotype in place after editing. Primary descendants inherit the relink until an explicit descendant override.
  - The bottom stats overlays and top lineage controls use fixed-height no-wrap regions so stats and viewport changes do not move controls. Entering any draft mode hides the normal lineage ribbon and replaces that space with the mode indicator; settings stay closed until the centered Settings button is pressed. Lineage tree, chemistry menu, and Lab settings are mutually exclusive, and all transient overlays close when the user changes top-level tabs.
  - The cell stat reads the root-connected renderer component when detached topology debris exists and shows the loose-cell count inline as debris.
  - One-step grow is triggered only by a short tap on the active flower renderer canvas; `PlantEvolution.vue` filters pointer gestures by target, movement, and release time before forwarding to `PhytoLab.vue`, which grows the visible renderer through the existing `growActive(1)` path.
  - Draft/mutation growth is local and free. Complete owned-lineage specimens hydrate without replay or accounting; legacy baked-age records replay freely only during one-time migration. Only new growth beyond restored state reserves account capacity.
  - Parent and draft renderers receive separate replay targets. A restored parent's baked age never replaces the mutation draft's configured preview age, so draft controls are not blocked by a long parent replay.
  - Paid growth temporarily reserves all currently remaining cell capacity as rewrite headroom, then commits only cells actually created. Reservation size must not impose a small per-step vertex cap: multiple cells can legally rewrite in one ontogenesis step and a three-cell cap stalls otherwise viable flowers.
  - Renderer layers disable browser touch actions and overscroll. Telegram vertical swipes are disabled without mounting the SDK gesture dispatcher, preventing host gesture handling from competing with Three.js drag/tap controls.
  - Physics readouts and re-relax controls live in the global top status line, not in the lab stats panel.
  - Chemical-context editing is environment-only; the root consumes from the environment through simulation absorption instead of a UI target switch.
  - The normal Lab popup no longer renders a fallback context panel or owns context list/load/save controls. Genotype-local contexts are selected or created from the right-side lineage context dropdown; molecule-level editing happens only while a chemical-context draft is open.
  - The popup is constrained below the top status/lineage area and above bottom action groups so it does not sit under overlay buttons.
  - In draft mutation mode, the popup switches from chemistry controls to mutation controls and draft parameters: gene/opcode rates, flattened genotype range sliders, changed DNA counts, preview steps, generation transition, and short DNA id.
  - Context variants stored on the active genotype are selected from its dropdown and relink the genotype immediately. The chemical-context draft path is reserved for New context/editing before Keep.
  - Saved library molecules are pushed into the draft context through serialized molecule graph data, not notation-only reconstruction.

### 3. Statistics
- **`LabPanel.vue`:** Owns the active Lab overlay stats: root-connected Cells, Age, and Expression positioned as a compact right-corner cluster above the bottom growth controls.
- **`LabStats.vue` / `StatsGrid.vue`:** Legacy reusable stat panel components retained for non-active surfaces.
- **`ActiveFlowerStats.vue`:** Reusable real-time metrics component for a selected flower.
- **`HealthSection.vue`:** Visualizes plant health and vital signs.

### 4. Evolution & Control
- **`PlantEvolution.vue`:** Hosts the full-bleed 3D flower renderer. During draft comparison it keeps committed parent and draft renderers mounted in parallel so both meshes can pre-grow/pre-relax and flip instantly by opacity.
  - Forwards the LabPanel Garden action and exposes the committed renderer's coherent biological/relaxation/baked specimen snapshot. Opening a Garden flower selects a hot session flower immediately or hydrates the saved snapshot without regrowth.
  - Exposes a coherent specimen snapshot combining the biological worker state with cell-id-addressed relaxed renderer coordinates. Selecting a retained generation shows its baked warm start immediately and initializes the worker from the snapshot with zero replay steps.
- **`PhylogeneticTree.vue`:** Keeps the active lineage path as a transparent top ribbon directly under the header/status area. Cards use safe centering when the path is narrower than the viewport and horizontal scrolling for longer paths. Its complete parent/child view is centralized in `LineageTreeDialog.vue`, which Garden also uses for placement. Lab opens it as a dropdown from the in-flow Tree/Mint/Chemistry toolbar, while Garden keeps the placement sheet.
  - Mint is a transaction action only when the configured TON wallet is ready. When no wallet is connected, the otherwise eligible Mint control opens TonConnect instead of presenting a disabled dead end; unavailable ownership/network states remain disabled.
  - Generation cards use larger server-backed flower thumbnails and compact chemistry hashes. The chemistry trigger is content-width: flask, effective-context ID, and chevron, with its accessible label carrying the action name. Its viewport-clamped picker opens directly on selectable context rows without a title, redundant genotype label, or count badges. Each row shows its compact ID, Default/Local/Linked state, and up to three real serialized molecule notations with stored amounts. Tapping a row applies it directly. The default and final remaining local context cannot be deleted; an active inherited override provides an icon-only unlink action, while inactive non-default variants provide deletion. `Other contexts` expands a deduplicated list from other retained genotypes, marked by source generation, and the plus action starts a new chemistry draft.
  - `LineageTreeDialog.vue` keeps New and the icon-only close control in the header. Subtree deletion is a danger icon attached to the selected genotype card and sends that exact node ID through the event chain before opening confirmation.
  - A local-subtree action previews the selected node and every descendant in a vertically centered warning modal that stays clear of shell navigation. Confirmation is unavailable if any included node is minted, acquired, or non-owned; successful deletion preserves the parent and sibling subtrees. An owned contextless node that failed before server persistence uses the same preview/confirmation locally and does not require a server connection merely to be removed. The shared tree advances ancestry left-to-right, keeps the active continuation on its row, and drops sibling branches through elbow connectors.
  - Receives `lineageStore.displayPath`, mapped from persisted `generation` to its display field. The branch tip is independent of the selected cursor, sibling branches are not flattened together, and exactly one node remains active.
- **`ActionButtons.vue`:** Contextual icon-only bottom action overlay for the renderer.
  - Every action consumes the shared `projectLabActions` finite-state projection in both presentation and its event handler. Missing action entries fail closed. Context selection/deletion, subtree deletion, restoration, and minting use the same projection as the bottom controls; minting includes canonical TON wallet/network readiness and ownership capability.
  - Preview/regrow remain device-local; Grow/Keep/Refill require an authenticated server connection where applicable, and mutation Keep plus refill expose seed/coin insufficiency as stable disabled states with reasons. The biology worker reports when a legal topology rewrite is blocked specifically by remaining account cell capacity. Lab then replaces the stalled Grow 10 slot with Refill even when a few unusable cells remain. Refill pricing includes current reserved cells; the authoritative action can atomically settle an orphaned reservation left by reload/interruption and then clears the capacity-blocked state.
  - The Grow button border is the four-hour growth-capacity meter. Mutation buttons show remaining daily seeds in a separate compact corner badge without displacing the centered icon; neither budget is duplicated in the app header.
  - Normal state restores the floating icon layout: Mutate at bottom-left and Regrow plus Grow/Refill at bottom-right. Draft mode adds Keep beside variation, Settings at bottom-center, and Preview-parent/Discard at the top corners. The five bottom positions use 24 px icons, 8 px side insets/gaps, and `clamp(48px, (100vw - 48px) / 5, 68px)`, so controls use all available mobile width without overlap. There is no spanning toolbar, empty slot, or redundant visible action label; `title` and `aria-label` carry the exact action name.
  - Buttons use the local Edenica `fc-control` roles documented in `../ui/README.md`: variation is filled rose, Keep is the positive filled commit, repeatable Grow uses muted biological green with the capacity ring, refill is commerce amber, utilities are dark, and Discard is red-tinted. Garden Buy and Lab Refill use the same compact 2x2 coin glyph beside their numeric amount. Filled red remains reserved for confirmed subtree deletion.
  - Chemical settings live in the draft `LabPanel`; the Settings trigger is hidden while the popup is open, New chemistry is inside the lineage toolbar menu, and new-lineage creation plus selected-genotype subtree deletion are bound to the tree.
  - Regrow restarts the current genotype under the active chemistry. Grow 10 remains explicit; one-step grow is a tap gesture on the active renderer. Draft growth is local and remains available when account growth capacity is empty; during paid growth Grow stays visible but disabled while its reservation settles.
  - `PhytoLab.vue` has explicit `mutation`, `new-lineage`, and `chemical-context` draft modes. Each keeps its preview separate from committed lineage until Keep, supports hold-to-compare against the pre-relaxed current flower, and can be discarded without changing persisted lineage/context state. Keep consumes a seed only for mutation; New Lineage creates an orphan root, while Chemical Context relinks the selected manageable node in place.
  - Accepting a draft reserves one daily seed, persists a child node, and awards server-side generation/task/referral milestones idempotently.
  - Random lineage creation makes an orphan root with the active context; branching from acquired DNA preserves the global ancestor connection.
  - The effective chemical context and its attached/inherited source are visible in Lab. Changing context relinks an unminted creator/current-owner genotype instead of creating a child, and deterministic regrowth uses that stored source. Propagation stops at minted descendant boundaries. Mint preflight reconstructs missing ancestors from canonical server state before wallet interaction; minted or genuinely non-owned nodes require creating a child before chemistry can change.
  - Detaching an unminted override makes that genotype inherit its parent. If inherited descendants still use the detached context, the first linked child receives the override and its inherited subtree retains it; other inherited branches follow the parent context.
- **`GenotypeViewer.vue`:** Visualizes genetic code with human-readable opcode descriptions and a step-by-step VM tracer on the same solid surface/control primitives as other detail dialogs. Its register math mirrors the 16-slot runtime scale; compact live traces use the worker-projected four receptor responses and eight topology bytes for V2 `GC` semantics.
- **`CellViewer.vue`:** Component for individual cell inspection, not currently opened by renderer cell taps. Uses accordions to organize data:
  - **Descriptor**: Breakdown of the hot 8-byte biological projection used by VM, renderer, growth, and physics.
  - **Formal chemistry ecology**: Compact named fields from the cached formal ecology view (`reactionAffinity`, `transportAffinity`, `reproductionAffinity`, regulatory tension, rigidity/mobility/energy/field, motif and site summaries). Worker-rendered cells receive this compact view from `bioWorker` instead of the full 64-slot ecology vector.
  - **Gene VM Trace**: Steps through the last expressed gene and receives its receptor responses, topology bytes, regulation decision, and reaction telemetry from the worker cell projection.
  - **Chemistry**: List of internal compounds with integer amounts.
  - **Growth History**: Expandable historical snapshots allowing users to view past states.
  - Rehydrates chemistry from serialized molecule graph snapshots when available.

### 5. Chemical Visualization
- **`Chemical3DPreview.vue`:** Centralized 3D molecular visualization component using Three.js with physics simulation.
  - Renders single chemical or multiple chemicals with atoms (points), bonds (lines), and labels (CSS2D)
  - Integrates d3-force-3d physics worker (`chemworker.js`) for molecular layout
  - Supports label modes: Off (0), Short (1), Full (2) with valence dots
  - Missing molecule coordinates are filled with deterministic graph-local positions, not random jitter, so preview remounts do not imply chemical variation.
  - Used by `ChemicalRenderer.vue`, `MoleculePreview.vue`
- **`MoleculePreview.vue`:** Compact wrapper around `Chemical3DPreview` for displaying single molecules without physics.
- **`PeriodicTable.vue`:** Interactive periodic table for atom selection in chemical builder.

## Dependencies
- **Simulation:** Heavily relies on `src/flower/` classes (`Flower`, `Cell`, `Chemical`) passed down via props or accessed through the store.
- **Store:** `flowerStore` for global simulation state.
- **Physics:** `chemworker.js` runs d3-force-3d simulation in Web Worker for molecular layout.
