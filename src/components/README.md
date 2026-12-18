# UI & 3D Diorama Components (`src/components/`)

## Overview
Presents the unified single-screen **Hanging Gardens of Babylon** experience: a real-time Three.js 3-tier Mesopotamian Ziggurat paludarium rendered through a quantized pixel-art + 4×4 Bayer ordered dither shader, paired with a floating diegetic Telemetry & Breeding HUD tablet.

## Design System
- `src/designTokens.js` and `src/assets/base.css` define the obsidian-navy void (`#070d14`), Mesopotamian sandstone/terracotta & Ishtar lapis-lazuli architectural tones, cyan/amber/magenta/emerald telemetry accents, `JetBrains Mono` typography, and crisp white pixel-corner HUD primitives (`.hg-tablet`, `.hg-subcard`, `.hg-btn`).

## Component Structure

### 1. 3D Pixel Diorama (`diorama/`)
- `pixelPostShader.js`: Offscreen `THREE.WebGLRenderTarget` (`NearestFilter` downsampled by `pixelScale` `1× | 2× | 3×`) with `DepthTexture` silhouette/crease darkening, selective 8-tap pixel emissive bloom, and 4×4 Bayer ordered dithering + color quantization.
- `BabylonDiorama.vue`: Full-viewport Three.js scene hosting:
  - Circular white/ivory & cyan-vented bio-pod pedestal base over a dithered radial floor glow.
  - Stepped sandstone, terracotta, gold, and glazed Ishtar Lapis-Lazuli Ziggurat tiers (`Sanctuary Canal` paludarium waterline with shimmering cyan meniscus, `Hanging Arcade` colonnade, and `Crown Aqueduct` summit fountain).
  - Three animated aqueduct waterfall chutes with falling pixel foam droplets and drifting chamber pollen motes.
  - Top lid hologram projector rendering a rotating cyan wireframe hologram of the currently selected terrace specimen.
  - 14 raycast-interactive planter basins updating live closed-2-manifold `Flower` vertex-colored geometries, blossom points, Royal Keeper crown gems (`♛`), and 256×256 `image/webp` (`<= 32 KiB`) portrait capture (`captureSelectedPortraitBlob()`) for TON DNA Store v5 minting.

### 2. Diegetic Telemetry & Breeding HUD (`hud/`)
- `TopSanctuaryBar.vue`: Compact floating header displaying active aqueduct infusion, Season counter, occupied flora count, mean fitness, Royal Amber yield (`✦`), simulation transport (`⏸`, `1×`, `3×`, `+1S`), Natural Selection toggle (`ECO:AUTO/HOLD`), Pixel scale (`PX 2×/3×/1×`), Hologram toggle, and singleton `TonConnectButton`.
- `TelemetryHud.vue`: Floating right-hand diegetic tablet (collapsible bottom sheet on mobile viewports) with 4 tabs:
  - **`INSPECT`**: Rotating pixel specimen viewport (`SpecimenMiniPreview.vue`), cyan ecosystem fitness area sparkline, segmented chromophore-matched fitness ring gauge, molecular spectrum equalizer bar chart, 4 horizontal vital bars (`SOLAR`, `HYDRO`, `TURGOR`, `BLOOM`), Royal Gardener actions (`+GROW`, `♛ KEEP`, `× MATE`, `❖ SAVE`, `✂ CULL`), and the 3-tier 14-basin terrace selector matrix.
  - **`BREED`**: Artificial selection bench supporting 1-parent mutation and 2-parent cross-pollination (`Refine / Explore / Wild` stride, `Lock Form`, `Lock Color`, `Drift Chem`), rendering a 2×2 grid of screened k-medoids offspring with trait badges, novelty %, instant planting, and 3D Ziggurat basin targeting.
  - **`AQUEDUCT`**: Summit chemical infusion presets, procedural molecule brewer, mineral drift, flow-rate slider, and live SVG covalent graph cards (`MoleculeGraphCard.vue`).
  - **`ARCHIVE`**: Saved Royal Lineages, portable `BABYLON1:` seed code copy/import, TON DNA Store v5 on-chain inscription trigger, and recent Sanctuary Chronicle events.
- `SpecimenMiniPreview.vue`: Zero-WebGL-context 2D quantized pixel-canvas renderer projecting live 3D `Flower` triangle facets with painter depth sorting and blossom highlights.
- `MoleculeGraphCard.vue`: Planar spring-relaxed SVG molecular graph inspector displaying element atoms, bond orders, molarity, and graph-orbital RGB chromophore bars.
- `ToastTicker.vue`: Non-intrusive bottom-left pixel toast stack.

## Related Components
- [`../flower/README.md`](../flower/README.md)
- [`../store/README.md`](../store/README.md)
- [`../tonconnect/README.md`](../tonconnect/README.md)
