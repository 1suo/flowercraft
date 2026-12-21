# Lab and lineage screens

[App.vue](../../App.vue) mounts one of these screens over the garden. [Navigation](../hud/README.md) uses the UI store. [Chapter routing](../../contracts/cjm.js) calls the [store](../../store/README.md) to choose the next action.

[PhytoLabScreen.vue](PhytoLabScreen.vue) owns a separate Three.js camera and specimen renderer. The store holds the active cutting, breeding parents, trait locks and screened candidates. The animation loop advances growth, while raycasting maps a mesh face back to a cell for inspection.

[LineageScreen.vue](LineageScreen.vue) groups saved specimens by generation for its SVG ancestry view. It delegates planting, breeding, seed import and chapter actions to the store. Mint requests go through App for portrait capture. Shrine chemistry lives in the garden overlay.

Grow once stops the Lab timer and advances one step. Automatic growth pauses during inspection and breeding. Screening scrolls the comparison grid into view. The Lineage tabs separate Specimens, Tree, Goals and Account on both mobile and desktop. Each specimen exposes Lab and Plant directly, with export, ancestry, minting and removal in its actions menu.
