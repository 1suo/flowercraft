# Lab Component

The Lab keeps the active biological renderer, draft lifecycle, lineage cursor, and action overlays mounted across tab changes. [`PhytoLab.vue`](PhytoLab.vue) coordinates worker growth with the authoritative main store; [`ActionButtons.vue`](ActionButtons.vue) renders the shared action-state projection.

## Paid Growth

1. `PhytoLab` requests a growth reservation from the main store.
2. The worker grows with the granted maximum and reports actual created cells.
3. `PhytoLab` commits the reservation even when growth fails, releasing unused capacity.
4. The action projection swaps a capacity-blocked Grow control for Refill.
5. Refill displays a price based on used plus reserved cells, delegates atomic orphan-reservation settlement and accounting to the authoritative game action, then applies its complete snapshot.

Draft preview growth is device-local and does not consume account capacity. See [`README.md`](README.md) for the complete Lab UI and lineage contracts.

Garden navigation changes the active tab immediately, then persists the current Lab specimen in the background. The App shell owns this single preparation call for both bottom navigation and the Lab Garden action, so a slow relaxation/topology capture cannot block entry or execute twice.

## Related

- [`../../contracts/NEOLIT.md`](../../contracts/NEOLIT.md)
- [`../../store/NEOLIT.md`](../../store/NEOLIT.md)
- [`../../../api/NEOLIT.md`](../../../api/NEOLIT.md)
