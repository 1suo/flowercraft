# Solar Lithic UI, Isometric 3D World & CJM Screens (`src/components/`)

## Overview
Implements **Edenica**'s **04 // Solar Lithic (Light)** editorial interface (with optional **02 // Obsidian Luxe** dark theme) across a sunlit isometric Three.js modular block world and four dedicated Customer Journey Map (CJM) screens (`Garden`, `Phyto-Lab`, `Alchemy`, `Lineage`).

## Design System
- `src/designTokens.js` and `src/assets/base.css` define CSS custom properties for `[data-theme='light']` (default warm alabaster `#F5EFE4`, crisp white cards `#FFFFFF`, Lapis-Lazuli `#264B82` pills/CTAs, Terracotta `#C46D52` pills/friezes) and `[data-theme='dark']`, paired with `Plus Jakarta Sans` UI typography, `Cinzel` display accents, and `JetBrains Mono` numeric readouts.

## Component Structure

### 1. Isometric Modular 3D Diorama (`diorama/`)
- `BabylonDiorama.vue`: High-DPI anti-aliased `THREE.OrthographicCamera` isometric renderer with `PCFSoftShadowMap` directional sunlight:
  - Renders all `7×7` (`49`) modular terrace tiles: stepped alabaster foundations with terracotta friezes, locked outer stone parcels, fluted pillars, 4-column colonnade pavilions, summit temple spring shrines, 6-step staircases, `N/E/S/W` auto-joining turquoise aqueduct channels, vertical waterfall sluices with animated foam particles, lotus canal pools, and date-palm clusters on unplanted groves.
  - Renders living closed-2-manifold `Flower` geometries on planted groves (`syncFlowerGeometries` interpolates `prev → target` smoothly over `420 ms` during growth, then holds exact static equilibrium with zero idle jitter).
  - Exposes `captureLineagePortraitBlob(lineageRecord)` to render verified 256×256 `<= 32 KiB` `image/webp` portraits for TON DNA Store v5 minting.

  - Camera framing fits the unlocked core. Changes to the simulation revision, planting mode or theme invalidate the cached architecture signature. Rebuilding releases the previous group’s geometries and materials.

### 2. Persistent Bars, Garden HUD & Shared Visual Cards (`hud/`)
- `TopSanctuaryBar.vue`: Editorial top bar with `EDENICA · LVL 0X`, `WATER`, `FLORA`, and `STONE` resource pills, `Season · Grow` trigger, and `☰` sanctuary menu (`Auto-Seasons`, `Solar Lithic / Obsidian Luxe` theme toggle, `Natural Selection` toggle, and `Regenerate terraces`).
- `GardenOverlay.vue`: Shows one of the milestone guide, tile inspector or planting prompt. The build palette closes during planting and the diorama outlines empty groves.
- `BlockIsoIcon.vue`: Illustrated isometric SVG icons for `inspect`, `pillar`, `aqueduct`, `grove`, `sluice`, `stair`, `canal`, `pavilion`, and `shrine`.
- `BottomCjmNav.vue`: 4-tab bottom navigation bar (`Garden`, `Phyto-Lab`, `Alchemy`, `Lineage`).
- `SpecimenMiniPreview.vue`: Zero-WebGL-context 2D canvas projection of settled 3D `Flower` triangle facets on an alabaster plinth for 2×2 breeding cards.
- `MoleculeGraphCard.vue`: Force-directed 2D SVG covalent molecular graph card showing element nodes, bond orders, Hill formula, botanical role, and Beer-Lambert chromophore bar.
- `ToastTicker.vue`: Shows the latest status above the active controls.

### 3. Dedicated CJM Screens (`screens/`)
- `PhytoLabScreen.vue` (`lab`): Split-view 3D perspective specimen pedestal studio (`OrbitControls`, `+1 / +5 Steps`, `Regrow`, `Plant in Garden`) + workbench switching between **Ontogenesis & GeneVM** (4 ecological fitness bars, compiled opcode counts, activation thresholds and last-step gene activity, expressed cellular chromophores) and **Artificial Selection** (1- or 2-parent homologous crossover, `Subtle / Balanced / Wild` stride, trait locks, and 2×2 `SpecimenMiniPreview` seedling cards with `Keep in Lab` & `Keep & Plant`).
- `AlchemyScreen.vue` (`alchemy`): Active `hg-chem-1` spring inspector & concentration slider, 4 Signature Sanctuary Waters, procedural spring synthesis, live **Stoichiometric Reaction Crucible** (`condense`, `cyclize`, `chelate`, `cleave`), and `MoleculeGraphCard` grid.
- `LineageScreen.vue` (`lineage`): Interactive SVG phylogenetic ancestry DAG laid out by generation with Bezier parent links, saved lineage manager (`Lab`, `Plant`, `Seed`, `Mint TON`, `Delete`), 5-chapter Sanctuary CJM checklist, `EDENICA1:` seed exchange, and `TonConnectButton` wallet verification.

## Related Components
- [`../world/README.md`](../world/README.md)
- [`../flower/README.md`](../flower/README.md)
- [`../store/README.md`](../store/README.md)
- [`../tonconnect/README.md`](../tonconnect/README.md)
