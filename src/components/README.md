# Solar Lithic UI, Isometric 3D World & 3-Screen Journey (`src/components/`)

## Overview
Implements the **04 // Solar Lithic** 3D sanctuary viewport and 3-screen Customer Journey (`Garden`, `Lab`, `Codex`). Both the live garden diorama and the isolated Lab pedestal manage their own WebGPU/CPU [idle relaxation workers](../flower/README.md).

## Sub-Components
- **3D Isometric Diorama** ([`diorama/README.md`](diorama/README.md)): `BabylonDiorama.vue` renders the seeded modular architecture (`terraceMesh.js`, `architecturalParts.js`), 3-layer translucent water/waterfalls (`waterSystem.js`), volumetric sky/clouds (`skyAtmosphere.js`, `cloudVolume.js`), and living indexed plant meshes (`tissueMotion.js`), forwarding `timeOfDay` directional light and circadian pulse stimuli into `PhysicsXPBD.relax`.
- **Single-Row HUD & Unified Garden Context Dock** ([`hud/README.md`](hud/README.md)):
  - `TopSanctuaryBar.vue`: `48px` top bar with Sanctuary Level (`Lv.N`), `Pollen ✿`, `Stone ◆`, Season play/pause toggle, and Profile & Settings sheet (Simulation Speed, Time of Day, Theme, Sound, TonConnect Wallet, `+50◆` Invite, and `Explore Layouts`).
  - `GardenOverlay.vue`: 1 slim top Objective/Commission chip + 1 unified Bottom Context Dock switching cleanly between `PlantCare.vue` (with `★ Kept` / `☆ Open` per-bed ecology toggle, `+8✿` Booster, Lab/Shrine jumps, and `+12✿` Compost uproot), `ShrineChemistry.vue` (geological spring selector, `30✿` Prospect, flow slider, and `18✿` Crucible with live Before -> After delta preview), Empty Grove Seed Picker / Wild Forage (`20✿` or `0✿` Rescue) / Nursery status, Structure & Locked Parcel actions, or the 7-slot progressive Build dock (`B`).
  - `BottomCjmNav.vue`: 3-tab bottom bar (`Garden`, `Lab`, `Codex`).
- **Dedicated Screens** ([`screens/README.md`](screens/README.md)):
  - `PhytoLabScreen.vue`: Unbiased `Cross & Mutate` breeding studio (`allowStructuralDrift`, `mutateChemistry`, Pollen cost pill, 4 mature `age = 34` seedlings with drag-to-rotate 3D previews) + First-Principles Biophysical & *De Novo* Molecule readout.
  - `LineageScreen.vue` (`Codex`): 3-tab hub (`Commissions & Atlas`, `Specimens & Tree`, `Market & Seeds`).

## Related Components
- [`../world/README.md`](../world/README.md)
- [`../flower/README.md`](../flower/README.md)
- [`../store/README.md`](../store/README.md)
- [`../tonconnect/README.md`](../tonconnect/README.md)
