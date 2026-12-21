# Garden controls

[GardenOverlay.vue](GardenOverlay.vue) reads the [Pinia store](../../store/README.md) for the active build tool, tile inspector, costs and layout preview. [TopSanctuaryBar.vue](TopSanctuaryBar.vue) displays the Neo-Mesopotamian medallion ([EdenicaEmblem.vue](EdenicaEmblem.vue)), resource pills and settings/layouts menu. The [diorama](../diorama/README.md) owns picking and displays either the active ecosystem or the temporary preview. PlantCare and ShrineChemistry take over the overlay during focused interactions.

Build cards come from [block definitions](../../world/blocks.js). Unlocking, building and applying layouts go through store actions so resource accounting, chapter progress and saves stay together.

Expand displays a single affordable batch and its total price alongside manual selection. Layouts shows the seed, a `Relief` (`Broad`–`Intricate`) noise-scale slider, and capacity before the [store](../../store/README.md) adopts the preview. Care keeps feeding and Lab access visible, with saving, pinning and removal under Manage. Shrine chemistry opens reactions on demand.
