# Garden rendering

The portrait keeps its initial scale until the projected canopy and planter exceed the available frame. Rotation changes the projected bounds. The view pans to include asymmetric branches and resets zoom when switching specimens.

carePortrait.js renders the selected live mesh and glazed planter. BabylonDiorama continues the season clock but suspends terrace drawing and idle updates while the portrait owns physics.

`BabylonDiorama.vue` owns the camera, picking, shared material and resource disposal, detaching and reusing live flower mesh/bloom handles across architecture rebuilds so surviving specimens keep their VBOs, camera focus identity and unfolding state, smoothly zooming onto a clicked Temple Spring Shrine (`store.controllingShrine`) while outlining its connected downstream groves, keeping automatic seasons ticking across non-garden tabs when `simSpeed > 0`, and delegating multi-second sleep/background wakeups (`rawSec >= 3.0`) to `store.advanceOfflineSeasons()`. The architecture signature tracks layout, theme, outer visibility and bed occupancy. Selection targets and [living tissue](../../flower/README.md) update separately.

`terraceMesh.js` orients local +Z toward a cardinal edge. It reads [world](../../world/README.md) neighbors to fit retaining bays, split channels, bridge abutments and level joins. Court-wide seeded dimensions align supports. Parcel streams vary details and roof choice. `architecturalParts.js` builds spans, covers, lattice and glazed trim in that same frame. Each part writes triangles into the parent buffer and restores the default finish.

`terraceMaterial.js` extends the standard Three.js shader. The surface attribute stores a finish index and two local coordinates. Grass uses blade height. Falling sheets encode progress and lateral position. Receiving water uses distance from impact and normalized width. Indices 0 through 7 select masonry, water, cascade, grass, timber, bronze, glaze and cloth respectively. World coordinates keep texture scale stable across camera zoom. A shared time uniform advances wind and water without CPU mesh updates.

Garden meshes and bloom points use one fixed scale, advance automatic seasons one planted bed per frame, and reuse bloom and vertex attributes when counts match. Water and falls share world-space color and lighting. The same fallRun sets the sheet endpoint and foam origin. Both banks and the deck use hasBridge to agree on openings at live straight channels. Only falling sheets cross tile limits. Bridge dimensions follow channel width and rose petals use a fixed mortar gap. tissueMotion.js streams interpolated positions into reusable mesh and bloom buffers for 2.2 seconds per growth step or 0.9 seconds at fast speed. It continues streaming solver positions after interpolation ends.

See [component ownership](../README.md) and [mesh regressions](../../../tests/mvp/README.md).
