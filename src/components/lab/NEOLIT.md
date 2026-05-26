# Lab Component

## Scope
The Lab module is the central hub of the application where the user interacts with their flowers. It allows users to view the simulation, monitor real-time statistics, and manage the evolution of their plants.

## Key Components

### 1. Main View
- **`PhytoLab.vue`:** The container component for the lab view. Orchestrates the layout between the 3D renderer and the overlay UI.

### 2. Simulation Control & Monitoring
- **`LabPanel.vue`:** A compact, tabbed overlay for real-time simulation control (Growth, GPU stats) and environmental management (Chemical injection). Integrated directly into `FlowerRenderer`.
  - Saved library molecules are injected through serialized molecule graph data, not notation-only reconstruction.

### 3. Statistics
- **`LabStats.vue` / `StatsGrid.vue`:** Displays aggregate data about the lab environment.
- **`ActiveFlowerStats.vue` / `FlowerStats.vue`:** Real-time metrics for the currently selected flower (age, size, health).
- **`HealthSection.vue`:** Visualizes plant health and vital signs.
- **`DiscoveredChemicals.vue`:** Shows the list of unique chemicals produced by the current plant.

### 4. Evolution & Control
- **`PlantEvolution.vue`:** Interface for evolving the plant (mutations, crossover).
- **`PhylogeneticTree.vue`:** Visualizes the ancestry of the current line.
- **`ActionButtons.vue`:** Contextual actions for the user (e.g., "Harvest", "Breed").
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
