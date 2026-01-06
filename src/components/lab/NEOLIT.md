# Lab Component

## Scope
The Lab module is the central hub of the application where the user interacts with their flowers. It allows users to view the simulation, monitor real-time statistics, and manage the evolution of their plants.

## Key Components

### 1. Main View
- **`PhytoLab.vue`:** The container component for the lab view. Orchestrates the layout between the 3D renderer and the overlay UI.

### 2. Simulation Control & Monitoring
- **`LabPanel.vue`:** A compact, tabbed overlay for real-time simulation control (Growth, GPU stats) and environmental management (Chemical injection). Integrated directly into `FlowerRenderer`.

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

### 5. Layout
- **`LabHeader.vue`:** specific header for the lab context.
- **`GenerationTabs.vue`:** Switch between different generations or batches of flowers.

## Dependencies
- **Simulation:** Heavily relies on `src/flower/` classes (`Flower`, `Cell`, `Chemical`) passed down via props or accessed through the store.
- **Store:** `flowerStore` for global simulation state.