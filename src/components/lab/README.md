# Lab Component

## Scope
The Lab module is the central hub of the application where the user interacts with their flowers. It allows users to view the simulation, monitor real-time statistics, and manage the evolution of their plants.

The background evaluator is monitored in the staging-only `evolution/` tab. The player Lab persists retained lineage nodes and canonical chemical contexts through the MVP backend; the selected node is a cursor and does not imply deletion of later generations or sibling branches.

## Key Components

### 1. Main View
- **`PhytoLab.vue`:** The container component for the lab view. Orchestrates the layout between the 3D renderer and the overlay UI.
  - Lab remains mounted while top-level navigation changes. Entering Garden snapshots the committed relaxed specimen before switching tabs; Garden can hydrate/select a flower before returning to Lab.
  - Mounts a bundled/default flower into the renderer immediately. Champion lookup, acquired-lineage loading, and root persistence happen while that flower is already visible; successful persistence replaces the provisional view without an empty canvas interval.

### 2. Simulation Control & Monitoring
- **`LabPanel.vue`:** Bottom-positioned flower stats/expression overlays, compact top chemistry controls, and a controlled popup for environmental chemistry and draft mutation parameters. Integrated directly into `FlowerRenderer`.
  - Default view renders wider Cells/Age cards plus Expression directly above the bottom growth controls. Chemistry shortcuts/settings remain a separate top-right group, and restoring creation chemistry uses an explicit revert icon.
  - Chemical-context mode mounts `ContextChemistryEditor.vue` inside the settings popup instead of the full-page Chemistry designer. The editor has Builder/Registry tabs, Random, a compact `PeriodicTable.vue`, sandbox molecule preview/reaction controls, Push-to-context, and saved-context loading.
  - The former evaluator library button slot is now direct context control: random chemistry and flower-born chemistry use chemical icons in a separate group, while plain regrow is owned by the bottom grow controls.
  - Context changes from the top shortcuts or saved-context modal emit a regrow request after updating the store source. `PhytoLab.vue` recreates the currently active lineage flower or draft flower from the same genotype so the new context affects ontogenesis from step zero. For a committed user-owned node, the selected genotype is relinked to that context in place; this does not create a generation. Primary descendants inherit the relink until an explicit descendant override.
  - The bottom stats overlays and top chemistry shortcuts use fixed-height no-wrap panels so stats and viewport changes do not resize or push controls onto a second line.
  - The cell stat reads the root-connected renderer component when detached topology debris exists and shows the loose-cell count inline as debris.
  - One-step grow is triggered only by a short tap on the active flower renderer canvas; `PlantEvolution.vue` filters pointer gestures by target, movement, and release time before forwarding to `PhytoLab.vue`, which grows the visible renderer through the existing `growActive(1)` path.
  - Draft/mutation growth is local and free. Complete owned-lineage specimens hydrate without replay or accounting; legacy baked-age records replay freely only during one-time migration. Only new growth beyond restored state reserves account capacity.
  - Parent and draft renderers receive separate replay targets. A restored parent's baked age never replaces the mutation draft's configured preview age, so draft controls are not blocked by a long parent replay.
  - Paid growth temporarily reserves all currently remaining cell capacity as rewrite headroom, then commits only cells actually created. Reservation size must not impose a small per-step vertex cap: multiple cells can legally rewrite in one ontogenesis step and a three-cell cap stalls otherwise viable flowers.
  - Renderer layers disable browser touch actions and overscroll. Telegram vertical swipes are disabled without mounting the SDK gesture dispatcher, preventing host gesture handling from competing with Three.js drag/tap controls.
  - Physics readouts and re-relax controls live in the global top status line, not in the lab stats panel.
  - Chemical popup injection is environment-only; the root consumes from the environment through simulation absorption instead of a UI target switch.
  - The normal popup header exposes Random and Save context actions instead of descriptive labels or Auto/Endless mode switching; stale Manual state is still normalized back to Auto when the panel mounts.
  - Default generated environment source amount and molecule count are adjustable from the popup.
  - The normal popup is chemistry-only: generated environment amount/count, current context, saved-context loading, random/save context actions, and saved-library injection.
  - The popup is constrained below the top status/lineage area and above bottom action groups so it does not sit under overlay buttons.
  - In draft mutation mode, the popup switches from chemistry controls to mutation controls and draft parameters: gene/opcode rates, flattened genotype range sliders, changed DNA counts, preview steps, generation transition, and short DNA id.
  - Saved context multiplier is capped at 10 and scales the store default context amount per saved molecule when a context is selected.
  - Saved library molecules are injected through serialized molecule graph data, not notation-only reconstruction.

### 3. Statistics
- **`LabStats.vue` / `StatsGrid.vue`:** Displays aggregate data about the lab environment.
- **`ActiveFlowerStats.vue` / `FlowerStats.vue`:** Real-time metrics for the currently selected flower (age, size, health).
- **`HealthSection.vue`:** Visualizes plant health and vital signs.
- **`DiscoveredChemicals.vue`:** Shows the list of unique chemicals produced by the current plant.

### 4. Evolution & Control
- **`PlantEvolution.vue`:** Hosts the full-bleed 3D flower renderer. During draft comparison it keeps committed parent and draft renderers mounted in parallel so both meshes can pre-grow/pre-relax and flip instantly by opacity.
  - Forwards the LabPanel Garden action and exposes the committed renderer's coherent biological/relaxation/baked specimen snapshot. Opening a Garden flower selects a hot session flower immediately or hydrates the saved snapshot without regrowth.
  - Exposes a coherent specimen snapshot combining the biological worker state with cell-id-addressed relaxed renderer coordinates. Selecting a retained generation shows its baked warm start immediately and initializes the worker from the snapshot with zero replay steps.
- **`PhylogeneticTree.vue`:** Keeps the active root-to-tip generation path as a compact horizontal carousel with a separate below-left tree trigger. Its complete parent/child view is centralized in `LineageTreeDialog.vue`, which Garden also uses for placement. Lab opens it as a dropdown from the trigger, while Garden keeps the placement sheet. Mint and chemical-context actions remain on the selected ribbon card; new-lineage and genotype subtree deletion remain tree-management workflows rather than Garden actions.
  - Generation cards use larger server-backed flower thumbnails and show compact attached/inherited chemical-context provenance. The selected card exposes a full-width text mint action, a context dropdown with context id and detachable override action, and a separate adjacent new-context draft action. Thumbnail capture fallback remains visible while upload is pending. The shared lineage tree is two-dimensional: ancestry advances left-to-right, the active/preferred continuation stays on its row, sibling branches drop through elbow connectors into their own horizontal rows, and independent roots begin separate rows. The sheet scrolls on both axes instead of compressing deep branches.
  - A local-subtree action previews the selected node and every descendant in an app-styled warning modal. Confirmation is unavailable if any included node is minted, acquired, or non-owned; successful deletion preserves the parent and sibling subtrees.
  - Receives `lineageStore.displayPath`, mapped from persisted `generation` to its display field. The branch tip is independent of the selected cursor, sibling branches are not flattened together, and exactly one node remains active.
- **`ActionButtons.vue`:** Contextual icon-only bottom action overlay for the renderer.
  - Every action consumes the shared `projectLabActions` finite-state projection. Preview/regrow remain device-local; Grow/Keep/Refill require an authenticated server connection where applicable, and mutation Keep plus refill expose seed/coin insufficiency as stable disabled states with reasons.
  - The Grow button border is the four-hour growth-capacity meter. Mutation buttons show remaining daily seeds in a separate compact corner badge without displacing the centered icon; neither budget is duplicated in the app header.
  - Normal state has four viewport-inset bottom slots for Mutate, Context, Regrow, and golden Grow 10 or Refill; one-step grow is handled by renderer tap and random lineage reset lives in the lineage tree dropdown.
  - Draft state restores viewport-inset top-corner Preview-parent and Discard buttons, with direct bottom buttons for Mutate-again, Keep, Regrow, and golden Grow 10. Draft growth is local and remains available when account growth capacity is empty. During paid growth the Grow button stays visible but disabled while its temporary reservation is settled; it does not flash the refill/coin action.
  - Chemical settings live in the compact top `LabPanel`; mint and context editing are wallet/context actions adjacent to the active generation chip, while new-lineage creation and subtree deletion are bound to the lineage tree sheet.
  - Regrow restarts the current genotype under the active chemistry from the bottom grow cluster. Grow 10 remains an explicit golden button; one-step grow is a tap gesture on the active renderer. Action colors follow the shared button semantics: accent for mutation, primary for keep, danger for discard/new lineage.
  - `PhytoLab.vue` has explicit `mutation`, `new-lineage`, and `chemical-context` draft modes. Each keeps its preview separate from committed lineage until Keep, supports hold-to-compare against the pre-relaxed current flower, and can be discarded without changing persisted lineage/context state. Keep consumes a seed only for mutation; New Lineage creates an orphan root, while Chemical Context relinks the selected manageable node in place.
  - Accepting a draft reserves one daily seed, persists a child node, and awards server-side generation/task/referral milestones idempotently.
  - Random lineage creation makes an orphan root with the active context; branching from acquired DNA preserves the global ancestor connection.
  - The effective chemical context and its attached/inherited source are visible in Lab. Changing context relinks an unminted creator/current-owner genotype instead of creating a child, and deterministic regrowth uses that stored source. Propagation stops at minted descendant boundaries. Mint preflight reconstructs missing ancestors from canonical server state before wallet interaction; minted or genuinely non-owned nodes require creating a child before chemistry can change.
  - Detaching an unminted override makes that genotype inherit its parent. If inherited descendants still use the detached context, the first linked child receives the override and its inherited subtree retains it; other inherited branches follow the parent context.
- **`GenotypeViewer.vue`:** Visualizes genetic code with human-readable opcode descriptions and a step-by-step VM tracer. Its register math mirrors the 16-slot runtime scale; compact live traces use the worker-projected four receptor responses and eight topology bytes for V2 `GC` semantics.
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

### 6. Layout
- **`LabHeader.vue`:** specific header for the lab context.
- **`GenerationTabs.vue`:** Switch between different generations or batches of flowers.

## Dependencies
- **Simulation:** Heavily relies on `src/flower/` classes (`Flower`, `Cell`, `Chemical`) passed down via props or accessed through the store.
- **Store:** `flowerStore` for global simulation state.
- **Physics:** `chemworker.js` runs d3-force-3d simulation in Web Worker for molecular layout.
