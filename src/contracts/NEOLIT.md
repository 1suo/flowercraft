# Shared Contracts Component

This directory contains environment-neutral contracts consumed by both browser and backend code.

- [`economy.js`](economy.js) owns resource limits, reset windows, and refill pricing.
- [`actionState.js`](actionState.js) projects visible controls into `ready`, `busy`, `disconnected`, `unavailable`, or `insufficient`; click handlers consume the same projection and missing actions fail closed.
- Other modules normalize ownership, progression, snapshot revisions, TON identity, and Garden reconciliation. TON identity uses raw canonical form for equality/database fields and TEP-2 user-friendly form for outgoing wallet message destinations. Minted lineage maintenance recognizes the authenticated confirmed minter through `mintedByUserId`; clearing mutable ownership during attachment does not remove that user's preview or access-auction permission.

Lab growth projections account for server-owned used and reserved capacity. The refill price shown to the user includes both because the server/development recovery transition conservatively settles pending reservation allowance as consumed.

## Related

- [`../store/NEOLIT.md`](../store/NEOLIT.md)
- [`../components/lab/NEOLIT.md`](../components/lab/NEOLIT.md)
- [`../../api/NEOLIT.md`](../../api/NEOLIT.md)
- [`README.md`](README.md)
