# Solar Lithic UI, Isometric 3D World & CJM Screens (`src/components/`)

Lab displays the selected cell’s turgor. Lab and Care each dispose their [idle compute worker](../flower/README.md) when unmounted.

GardenOverlay opens PlantCare for occupied beds. Switch specimens, inspect telemetry and offer spring compounds here. Terraces opens the map and its optional build tools.

## Garden

`diorama/BabylonDiorama.vue` renders the active ecosystem or the temporary layout preview. `terraceMesh.js` builds colored parcel geometry from adjacent heights, orientation, occupancy and seeded detail. Empty groves have ornamental palms. Ground tufts are scenery. Living specimens use the [simulation](../flower/README.md) surface.

`hud/GardenOverlay.vue` offers the current action, `PlantCare.vue` when focusing a plant, `ShrineChemistry.vue` (with multi-shrine cycling, flow slider, presets, procedural brewing, and expandable stoichiometric reaction crucible + `MoleculeGraphCard` list) when focusing a Temple Spring Shrine, building tools, expansion and layout controls. `TopSanctuaryBar.vue` provides resources and sanctuary settings, and `BottomCjmNav.vue` provides 3-tab navigation (`Garden`, `Lab`, `Lineage`).

## Parcel assembly

[The diorama](diorama/README.md) emits one colored architecture mesh per parcel. Build targets reuse the selection outline geometry. Selecting another ordinary tool updates markers without rebuilding the court. The mode control opens the sanctuary menu and displays the projected stone bonus or eligible seed beds.

## Workbench

The garden and lab have separate pause controls. The garden advances only on its own screen outside layout previews. In Growth, create a random seed beside the specimen chooser. Inspection and breeding suspend automatic growth while tissue motion continues.


`screens/PhytoLabScreen.vue` prioritizes a large 3D specimen studio (`52dvh` mobile / `lg:col-span-7` desktop) with floating corner controls, a primary `Run / Stop` toggle (replacing `+1 Step`), `Restart`, `Shrine`, and `Plant` action bar, and a `Breed` / `Stats & Genes` workbench defaulting to breeding interactions. It preserves the orbit camera and reuses geometry attributes (clearing stale `normal` buffers on resize) and bloom point materials across growth and specimen changes. Inspection resolves a raycast hit to the nearest cell on that triangle and tracks the displayed vertex through growth interpolation. Comparison cards and portraits use a fixed frame so the same physical span occupies the same space across specimens. Restart recreates the initial mesh with the current genotype and context. `LineageScreen.vue` organizes saved specimens, quick `EDENICA1:` seed import, interactive SVG ancestry tree, and milestones/TON wallet into mobile-first tabs (`Specimens`, `Tree`, `Goals & TON`). `ToastTicker.vue` anchors at the top-center below `TopSanctuaryBar.vue` so toasts never occlude bottom actions.

## Related Components
- [`../world/README.md`](../world/README.md)
- [`../flower/README.md`](../flower/README.md)
- [`../store/README.md`](../store/README.md)
- [`../tonconnect/README.md`](../tonconnect/README.md)
