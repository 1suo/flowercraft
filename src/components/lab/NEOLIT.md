# Lab Component

## Scope
The Lab module is the central hub of the application where the user interacts with their flowers. It allows users to view the simulation, monitor real-time statistics, and manage the evolution of their plants.

## Key Components

### 1. Main View
- **`PhytoLab.vue`:** The container component for the lab view. Orchestrates the layout between the 3D renderer and the overlay UI.

### 2. Simulation Control & Monitoring
- **`LabPanel.vue`:** A compact overlay for real-time simulation control and environmental chemistry. Integrated directly into `FlowerRenderer`.
  - Default view exposes user-facing status only: cells, age, the GeneVM Expression coverage bar, shared growth step count, a manual grow button, and a folded chemistry drawer.
  - The top lab overlay uses a fixed-height no-wrap grid so grow/loading text and mode changes do not resize or push controls onto a second line.
  - The shared grow step count is executed as streamed one-step updates by the bio worker; auto-grow and manual multi-step grow are not collapsed into a single final renderer update.
  - Physics readouts and re-relax controls live in the global top status line, not in the lab stats panel.
  - Chemical drawer injection is environment-only; the root consumes from the environment through simulation absorption instead of a UI target switch.
  - Chemical context mode exposes Auto / Endless settings; stale Manual state is normalized back to Auto when the drawer mounts.
  - Default generated environment source amount and molecule count are adjustable from the chemistry drawer.
  - The normal chemistry drawer has Context / Genotype tabs; Genotype controls set gene count and gene size for the next random/new lineage with both slider and numeric entry.
  - In draft mutation mode, the drawer switches from chemistry controls to mutation controls and draft parameters: gene/opcode rates, flattened genotype range sliders, changed DNA counts, preview steps, generation transition, and short DNA id. The folded mutation header keeps a compact gene-rate slider available.
  - Random chemistry injection is capped at 250 and saved context multiplier is capped at 10.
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
  - Normal state places Mint/DNA in the top corners and Mutate/Random in the bottom corners.
  - Draft state places Preview-parent (hold)/Discard in the top corners and Mutate-again/Keep in the bottom corners.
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
