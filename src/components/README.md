# Solar Lithic UI, Isometric 3D World & CJM Screens (`src/components/`)

## Garden

`diorama/BabylonDiorama.vue` renders the active ecosystem or the temporary layout preview. `terraceMesh.js` builds colored parcel geometry from adjacent heights, orientation, occupancy and seeded detail. Empty groves have ornamental palms. Ground tufts are scenery. Living specimens use the [simulation](../flower/README.md) surface.

`hud/GardenOverlay.vue` offers the current action, building tools, expansion and layout controls. TopSanctuaryBar and BottomCjmNav provide resources and navigation.

## Workbench

`screens/PhytoLabScreen.vue` fits the camera to the specimen. Inspection pauses rotation and resolves a raycast hit to the nearest cell on that triangle. Restart recreates the initial mesh with the current genotype and context. AlchemyScreen exposes Spring mixtures and reaction previews through MoleculeGraphCard. LineageScreen handles ancestry and seed exchange.

## Related Components
- [`../world/README.md`](../world/README.md)
- [`../flower/README.md`](../flower/README.md)
- [`../store/README.md`](../store/README.md)
- [`../tonconnect/README.md`](../tonconnect/README.md)
