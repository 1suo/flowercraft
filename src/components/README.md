# Solar Lithic UI, Isometric 3D World & CJM Screens (`src/components/`)

Lab displays the selected cell’s turgor. Lab and the garden own their [idle compute workers](../flower/README.md).

[GardenOverlay](hud/README.md) shows a compact PlantCare toolbar when the garden camera focuses on a planted bed. App reserves the measured Build dock height and extra space below the shrine camera for chemistry controls. Build leaves planted beds available for height edits. Layouts previews a single seed-driven 3D garden.

## Garden

`diorama/BabylonDiorama.vue` renders the active ecosystem or the temporary layout preview. `terraceMesh.js` builds colored parcel geometry from adjacent heights, orientation, occupancy and seeded detail. Empty groves have ornamental palms. Ground tufts are scenery. Living specimens use the [simulation](../flower/README.md) surface.

`hud/GardenOverlay.vue` offers the current CJM guide card (including Step 5 expansion/season routing and empty-garden fallback), `PlantCare.vue` when focusing a plant (harmonized Solar Lithic dock with direct Shrine jump and 2-tap removal), `ShrineChemistry.vue` (with multi-shrine cycling, flow slider, presets, procedural brewing, and expandable stoichiometric reaction crucible + `MoleculeGraphCard` list) when focusing a Temple Spring Shrine, a 1-tap `Build grove` escape hatch when planting into full groves, building tools, expansion and layout controls. `TopSanctuaryBar.vue` provides resources, an interactive season play/pause pill, and mutually exclusive Stone Packs / Settings popovers; `BottomCjmNav.vue` provides 3-tab navigation (`Garden`, `Lab`, `Lineage`) with active-chapter indicators and clean submode resets.

## Parcel assembly

[The diorama](diorama/README.md) emits one colored architecture mesh per parcel. Build targets reuse the selection outline geometry. Selecting another ordinary tool updates markers without rebuilding the court. The mode control opens the sanctuary menu and displays the projected stone bonus or eligible seed beds.

## [Workbench](screens/README.md)

The garden and lab have separate pause controls. The garden advances only on its own screen outside layout previews. In Growth, create a random seed beside the specimen chooser. Inspection and breeding suspend automatic growth while tissue motion continues.


The Lab puts the 3D specimen pedestal alongside the primary Selection & Breeding Workbench (1-parent or 2-parent breeding, 4-offspring comparison grid, botanical cell inspection without Gene activity). Grow once pauses automatic growth. Lineage separates Specimens, interactive ancestry Tree, Goals and Account/TON actions. See the [screen guide](screens/README.md) and [shared styles](../assets/README.md).

## Related Components
- [`../world/README.md`](../world/README.md)
- [`../flower/README.md`](../flower/README.md)
- [`../store/README.md`](../store/README.md)
- [`../tonconnect/README.md`](../tonconnect/README.md)
