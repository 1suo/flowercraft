# UI & 3D Diorama Components (`src/components/`)

## Overview
Presents the **Hanging Gardens of Babylon** sanctuary across a full-viewport Three.js 3-tier Mesopotamian Ziggurat rendered through a quantized pixel-art + 4×4 Bayer ordered dither shader, paired with four dedicated, plain-English Babylonian interface screens.

## Design System
- `src/designTokens.js` and `src/assets/base.css` define the warm Mesopotamian twilight backdrop (`#110d14`), carved basalt/obsidian panels, Ishtar Gate lapis-lazuli banners, Babylonian gold-ochre & verdigris-jade action buttons (`.babylon-panel`, `.babylon-lapis-banner`, `.babylon-card`, `.babylon-btn`), `Cinzel` display headings, `Inter` body copy, and `JetBrains Mono` numeric readouts.

## Component Structure

### 1. 3D Ancient Babylon Diorama (`diorama/`)
- `pixelPostShader.js`: Offscreen `THREE.WebGLRenderTarget` (`NearestFilter` downsampled by `pixelScale` `1× | 2× | 3×`) with `DepthTexture` crease darkening, selective pixel emissive bloom, and 4×4 Bayer ordered dithering.
- `BabylonDiorama.vue`: Full-viewport Three.js scene hosting:
  - Stepped sun-baked mudbrick and carved sandstone foundation plinth over a warm torch-amber floor glow.
  - Glazed Ishtar Gate lapis-lazuli tile friezes, gold trim bands, crenellated merlons, ceremonial stone stairways, vaulted Babylonian brick arcades, and an upper cedar-and-lapis temple spring pergola.
  - Four flickering bronze corner fire braziers and three stone aqueduct waterfall channels pouring into the lower Euphrates Lotus Canal.
  - 14 raycast-interactive carved stone planter basins with hover tooltips and equilibrium-locked 2-manifold `Flower` geometries (`syncPlantMeshes` interpolates `prev → target` smoothly over `420 ms` during growth, then locks vertex buffers at exact static equilibrium with zero idle jitter), plus 256×256 `image/webp` (`<= 32 KiB`) portrait capture (`captureSelectedPortraitBlob()`) for TON DNA Store v5 minting.

### 2. Four Babylonian Interface Screens (`hud/`)
- `TopSanctuaryBar.vue`: Lapis-and-gold header displaying Season count, planted terrace count, active spring water, navigation tabs for the four primary screens (`1. Terraces`, `2. Royal Nursery`, `3. Aqueduct Spring`, `4. Herbarium & Chain`), primary `Advance Season` trigger, `Auto-Seasons (Off / Gentle / Fast)` toggle, and pixel mosaic resolution switch.
- `TelemetryHud.vue`: Renders the active screen:
  - **`1. Terraces` (`gardens`)**: Side/bottom Gardener panel with the 3-tier 14-basin terrace switcher, rotating specimen portrait (`SpecimenMiniPreview.vue`), plain-English adaptation bars (`Sunlight Capture`, `Water & Leaf Turgor`, `Stem & Arch Strength`, `Blossom & Seed Readiness`), synthesized plant pigment swatches, full-word actions (`Crossbreed & Select Offspring in Nursery`, `Nurture (+6 Growth)`, `Protect Plant / Royal Keeper ★`, `Save to Herbarium`, `Uproot & Compost`), 1-click founder seed sowing on empty stone basins, and the Natural Terrace Evolution toggle + Chronicle.
  - **`2. Royal Nursery` (`nursery`)**: Spacious centered breeding workbench with Seed Parent and optional Pollen Mate selectors, variation strength (`Subtle`, `Balanced`, `Wild`), trait preservation checkboxes, and a 2×2 grid of cultivated k-medoids offspring cards (`Plant on Terrace` or `Choose 3D Basin`).
  - **`3. Aqueduct Spring` (`aqueduct`)**: Dedicated water-chemistry workbench with the 4 Signature Babylonian Waters, flow-strength slider, procedural spring synthesis, mineral drift, and 2D covalent graph cards (`MoleculeGraphCard.vue`).
  - **`4. Herbarium & Chain` (`herbarium`)**: Saved Royal Lineages manager, portable `BABYLON1:` Seed Scroll export/import, and TON DNA Store v5 wallet connection (`TonConnectButton`) & on-chain inscription.
- `SpecimenMiniPreview.vue`: Zero-WebGL-context 2D pixel-canvas renderer projecting settled 3D `Flower` triangle facets and blossom highlights.
- `MoleculeGraphCard.vue`: Planar spring-relaxed SVG molecular graph card displaying element atoms, covalent bond orders, plain-English biological roles, and graph-orbital pigment bars.
- `ToastTicker.vue`: Warm bottom-left status toast stack.

## Related Components
- [`../flower/README.md`](../flower/README.md)
- [`../store/README.md`](../store/README.md)
- [`../tonconnect/README.md`](../tonconnect/README.md)
