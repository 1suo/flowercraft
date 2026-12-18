# Garden rendering

`BabylonDiorama.vue` owns the camera, picking, shared material and resource disposal. The architecture signature tracks layout, theme, outer visibility and bed occupancy. Selection targets and [living tissue](../../flower/README.md) update separately.

`terraceMesh.js` orients local +Z toward a cardinal edge. It reads [world](../../world/README.md) neighbors to fit retaining bays, split channels, bridge abutments and level joins. Court-wide seeded dimensions align supports. Parcel streams vary details and roof choice. `architecturalParts.js` builds spans, covers, lattice and glazed trim in that same frame. Each part writes triangles into the parent buffer and restores the default finish.

`terraceMaterial.js` extends the standard Three.js shader. The two-component surface attribute stores the finish index and blade displacement weight or cascade progress. Indices 0 through 7 select masonry, water, cascade, grass, timber, bronze, glaze and cloth respectively. World coordinates keep texture scale stable across camera zoom. A shared time uniform advances wind and water without CPU mesh updates.

Water and falls share world-space color and lighting. Only falling sheets cross tile limits. Bridge dimensions follow channel width and rose petals use a fixed mortar gap. After growth interpolation, tissueMotion.js writes live coordinates into the existing mesh and bloom buffers in both views.

See [component ownership](../README.md) and [mesh regressions](../../../tests/mvp/README.md).
