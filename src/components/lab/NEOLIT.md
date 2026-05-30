# Lab Component

## Scope
The Lab module is the central hub of the application where the user interacts with their flowers. It allows users to view the simulation, monitor real-time statistics, and manage the evolution of their plants.

## Key Components

### 1. Main View
- **`PhytoLab.vue`:** The container component for the lab view. Orchestrates the layout between the 3D renderer and the overlay UI.

### 2. Simulation Control & Monitoring
- **`LabPanel.vue`:** A compact overlay for real-time simulation status and environmental chemistry. Integrated directly into `FlowerRenderer`.
  - Default view exposes user-facing status only: cells, age, the GeneVM Expression coverage bar, and a folded chemistry drawer.
  - The top lab overlay uses a fixed-height no-wrap grid so stats and viewport changes do not resize or push controls onto a second line.
  - Manual grow actions are owned by `ActionButtons.vue` and are executed through the visible `PlantEvolution` renderer as streamed one-step worker updates.
  - Physics readouts and re-relax controls live in the global top status line, not in the lab stats panel.
  - Chemical drawer injection is environment-only; the root consumes from the environment through simulation absorption instead of a UI target switch.
  - Chemical context mode exposes Auto / Endless settings; stale Manual state is normalized back to Auto when the drawer mounts.
  - Default generated environment source amount and molecule count are adjustable from the chemistry drawer.
  - The normal chemistry drawer has Context / Genotype tabs; Genotype controls set gene count and gene size for the next random/new lineage with both slider and numeric entry. The folded drawer header exposes saved-context loading and a compact genome-length slider for random/new lineage setup.
  - In draft mutation mode, the drawer switches from chemistry controls to mutation controls and draft parameters: gene/opcode rates, flattened genotype range sliders, changed DNA counts, preview steps, generation transition, and short DNA id. The folded mutation header keeps a compact gene-rate slider available.
  - Saved context multiplier is capped at 10.
  - Saved library molecules are injected through serialized molecule graph data, not notation-only reconstruction.

### 3. Statistics
- **`LabStats.vue` / `StatsGrid.vue`:** Displays aggregate data about the lab environment.
- **`ActiveFlowerStats.vue` / `FlowerStats.vue`:** Real-time metrics for the currently selected flower (age, size, health).
- **`HealthSection.vue`:** Visualizes plant health and vital signs.
- **`DiscoveredChemicals.vue`:** Shows the list of unique chemicals produced by the current plant.

### 4. Evolution & Control
- **`PlantEvolution.vue`:** Hosts the full-bleed 3D flower renderer. During draft comparison it keeps committed parent and draft renderers mounted in parallel so both meshes can pre-grow/pre-relax and flip instantly by opacity.
- **`PhylogeneticTree.vue`:** Visualizes the ancestry of the current line with touch-sized generation restore controls.
- **`ActionButtons.vue`:** Contextual icon-only action overlay for the renderer.
  - Normal state places Mint/DNA in the top corners and a Mutate/Grow/Grow 10/Random row near the bottom; the random action uses a dice icon.
  - Draft state places Preview-parent (hold)/Discard in the top corners and a Mutate-again/Grow/Grow 10/Keep row near the bottom.
  - Grow actions are separate same-size row buttons: one streams 1 worker step and the other streams 10 worker steps. Action colors follow the shared button semantics: primary for growth/keep, accent for mutation, secondary for mint, outline/glass for DNA/preview, danger for discard/random.
  - `PhytoLab.vue` keeps mutation previews separate from committed lineage until the user confirms Keep, supports hold-to-compare against the pre-relaxed committed parent, and lineage flower worker initialization auto-grows to the configured step count.
  - Random lineage reset is immediate, and mint/reset/mutation feedback uses the global status line.
- **`GenotypeViewer.vue`:** Visualizes genetic code with human-readable opcode descriptions and a Step-by-Step VM execution tracer.
- **`CellViewer.vue`:** An interactive inspector for individual cells. Uses accordions to organize data:
  - **Descriptor**: Breakdown of biological traits with metabolic/structural color coding.
  - **Gene VM Trace**: Live step-through of the cell's active gene logic.
  - **Chemistry**: List of internal compounds with integer amounts.
  - **Growth History**: Expandable historical snapshots allowing users to view past states.
  - Rehydrates chemistry from serialized molecule graph snapshots when available.

### 5. Chemical Visualization
- **`Chemical3DPreview.vue`:** Centralized 3D molecular visualization component using Three.js with physics simulation.
  - Renders single chemical or multiple chemicals with atoms (points), bonds (lines), and labels (CSS2D)
  - Integrates d3-force-3d physics worker (`chemworker.js`) for molecular layout
  - Supports label modes: Off (0), Short (1), Full (2) with valence dots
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
