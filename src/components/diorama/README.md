# Garden Rendering (`src/components/diorama/`)

`BabylonDiorama.vue` owns the orthographic camera, shared `Raycaster`, merged static draw batching, and resource disposal. All unlocked parcel buffers produced by `terraceMesh.js` merge into a single `courtMesh` draw call (plus one merged `lockedMesh` when outer parcels are shown and one `InstancedMesh` for build/planting target frames), mapping `faceIndex -> tileIndex` via `tileByTriangle` for O(1) picking while living [flower meshes](../../flower/README.md) share one `MeshStandardMaterial` and update only during their 420 ms growth unfold.

`terraceMesh.js` orients local `+Z` toward each cardinal edge and keeps every non-cascade sub-element strictly inside `[-TILE_SIZE / 2, +TILE_SIZE / 2]` so adjacent retaining walls, arcades, stair balustrades, sanctums, and curbs never collide across seams. Open `plaza` terraces tessellate an exact 4-fold (`8`- or `12`-petal) Ishtar lotus-rosette inlay flush at `y = top` with `+Y` normals and zero coplanar overlap. Straight live channels flanked by level `plaza` or `pavilion` landings seat stone abutment bollards and a cambered cedar-and-bronze footbridge (`architecturalParts.js`). Parabolic spillway sheets (`finish = 2`) carry outward normals from the stone weir sill to the lower water level.

`terraceMaterial.js` extends `MeshStandardMaterial` with a two-component `surface` attribute (`finish` tag `0..7` and cascade progress or tuft blade height). Horizontal water (`1`) and waterfalls (`2`) share one continuous rotated world-space PBR water continuum (`roughness = 0.18`, subsurface scatter, caustic ripples, weir crest aeration, and plunge foam) animated on the GPU via `seasonTime`.

See [component ownership](../README.md) and [mesh regressions](../../../tests/mvp/README.md).
