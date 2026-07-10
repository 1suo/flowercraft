# Lab Component

## Scope
The Lab module is the central hub of the application where the user interacts with their flowers. It allows users to view the simulation, monitor real-time statistics, and manage the evolution of their plants.

The background evaluator is monitored in the separate `evolution/` tab. On fresh Lab mount, the store tries to seed generation zero from the current evaluator champion (`public/evolution/status.json`), then saved best output, then bundled evaluator examples; after initialization, Lab mutation and lineage controls remain local to the active player flower.

## Key Components

### 1. Main View
- **`PhytoLab.vue`:** The container component for the lab view. Orchestrates the layout between the 3D renderer and the overlay UI.

### 2. Simulation Control & Monitoring
- **`LabPanel.vue`:** Compact top overlays for flower stats and chemical controls, plus a controlled popup for environmental chemistry and draft mutation parameters. Integrated directly into `FlowerRenderer`.
  - Default view separates flower stats into their own fixed-height panel and keeps chemistry shortcuts/settings in a neighboring panel.
  - The former evaluator library button slot is now direct context control: random chemistry and flower-born chemistry use chemical icons in a separate group, while plain regrow is owned by the bottom grow controls.
  - Context changes from the top shortcuts or saved-context modal emit a regrow request after updating the store source. `PhytoLab.vue` recreates the currently active lineage flower or draft flower from the same genotype so the new context affects ontogenesis from step zero.
  - The top lab overlays use fixed-height no-wrap panels so stats and viewport changes do not resize or push controls onto a second line.
  - The cell stat reads the root-connected renderer component when detached topology debris exists and shows the loose-cell count inline as debris.
  - One-step grow is triggered only by a short tap on the active flower renderer canvas; `PlantEvolution.vue` filters pointer gestures by target, movement, and release time before forwarding to `PhytoLab.vue`, which grows the visible renderer through the existing `growActive(1)` path.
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
- **`PhylogeneticTree.vue`:** Visualizes the ancestry of the current line with padded generation controls. Its first dice icon creates a new random lineage on tap/click and opens new-lineage genotype sizing on hold. Non-active generation buttons restore ancestors; the active generation chip stays an indicator and opens the genotype explorer on hold, while a distinct adjacent wallet button mints the active generation. `PhytoLab.vue` places it as a label-free, background-free overlay directly under the top status panel with viewport-safe side insets and hides it during draft mutation mode because draft actions replace the lineage controls.
- **`ActionButtons.vue`:** Contextual icon-only bottom action overlay for the renderer.
  - Normal state has viewport-inset bottom-corner buttons for Mutate plus Regrow and golden Grow 10 grouped on the right; one-step grow is handled by renderer tap and random lineage reset lives in the lineage bar.
  - Draft state restores viewport-inset top-corner Preview-parent and Discard buttons, with direct bottom buttons for Mutate-again, Keep, Regrow, and golden Grow 10.
  - Chemical settings live in the compact top `LabPanel`; mint is a wallet action adjacent to the active generation chip, genotype explorer access is on hold of that chip, and new-lineage genotype settings are bound to holding the dice icon.
  - Regrow restarts the current genotype under the active chemistry from the bottom grow cluster. Grow 10 remains an explicit golden button; one-step grow is a tap gesture on the active renderer. Action colors follow the shared button semantics: accent for mutation, primary for keep, danger for discard/new lineage.
  - `PhytoLab.vue` keeps mutation previews separate from committed lineage until the user confirms Keep, supports hold-to-compare against the pre-relaxed committed parent, and lineage flower worker initialization auto-grows to the configured step count.
  - Random lineage reset is immediate, and mint/reset/mutation feedback uses the global status line.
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
