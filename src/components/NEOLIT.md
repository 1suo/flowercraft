# UI Components Component

## Scope
This directory contains the Vue 3 components that make up the user interface of the Flowercraft application. It follows an Atomic Design-inspired structure, with reusable primitives in `ui/` and feature-specific components in their respective folders.

## Structure

### 1. Feature Modules
- **Lab (`lab/`):** The primary gameplay view. Contains the flower simulation renderer, statistics, and evolution controls. (See `lab/NEOLIT.md`)
  - **`LabPanel.vue`**: A compact, tabbed interface for controlling simulation parameters (Grow amount), viewing statistics (Cells, Genes), and managing environmental chemicals.
- **Chemistry (`chemistry/`):** Encyclopedia of discovered chemicals and periodic table views.
- **Market (`market/`):** Marketplace for buying/selling DNA and items.
- **Social (`social/`):** Leaderboards, tasks, and referral systems.

### 2. Layout (`layout/`)
- `AppHeader.vue`: Top navigation and status.
- `BottomNavigation.vue`: Main tab switching logic for mobile-first navigation.

### 3. Primitives (`ui/`)
Reusable, stateless UI components implementing the design system.
- `Button.vue`, `Card.vue`, `Badge.vue`, `ProgressBar.vue`.
- `IconContainer.vue`: Wrapper for consistent icon sizing/styling.

## Root Components
- `FlowerRenderer.vue`: The Three.js wrapper component that renders the 3D flower simulation. It bridges the Vue reactivity system with the `src/flower` simulation engine.
  - Integrates `LabPanel` for simulation control and statistics.
  - Runs the physics relaxation loop on WebGPU (`PhysicsGPUOctree`) with a d3-force-3d worker fallback.
  - Preserves node positions/velocities across growth updates and seeds new nodes near connected preserved neighbors.
  - Owns renderer/physics animation-frame lifecycle and resize handling.
- `GenotypeExplorer.vue`: Visualizer for the genetic code.
- `ChemicalRenderer.vue`: Interactive chemical designer and reaction simulator with context stats display (Mols, Mass, Stab).
  - Uses `Chemical3DPreview` for main 3D view and sandbox builder preview
  - Features: React button, Delete button, Labels toggle (Off/Short/Full)
  - Tabbed interface: Builder (periodic table + sandbox), Registry (molecule list), Logs (reaction history)
  - Saves molecule graph data for later injection instead of notation-only reconstruction.

## Conventions
- **Styling:** Tailwind CSS + DaisyUI utility classes.
- **State:** Components largely derive state from `src/store/` but manage local transient UI state (like tab selection or hover states).
- **Communication:** Props down, Events up. Complex state via Pinia.
