# Backend Container

Vercel functions authenticate Telegram Mini App requests and mutate Supabase-backed document records transactionally. [`game.ts`](game.ts) owns idempotent economy actions; [`sync.ts`](sync.ts) performs resource-window rollover and expires abandoned growth reservations.

## Growth Records and Flow

- The user record stores `growth.usedCells`, `growth.reservedCells`, and `growth.windowStartedAt`.
- `users/{id}/growthReservations/{requestId}` stores the granted capacity, status, and expiry.
- `reserveGrowth` creates the reservation and increments `reservedCells` in one transaction.
- `commitGrowth` consumes the actual cells and releases the unused portion.
- `refillGrowth` atomically marks current-window pending reservations `settled_by_refill`, charges their full allowance as consumed, prices total consumption using [`../src/contracts/economy.js`](../src/contracts/economy.js), spends coins, and resets the window. This is the recovery transition for a browser that lost its reservation id; an unsettled concurrent reservation makes the caller retry.
- [`sync.ts`](sync.ts) expires timed-out reservations and reconciles their reserved capacity.

All successful actions advance `stateRevision`, store their idempotent event result, and return the complete user snapshot. See [`README.md`](README.md) for the complete API and persistence model.

Session synchronization treats the verified Telegram id and the `users/{id}` document path as authoritative. It repairs legacy/malformed embedded `id` and `telegramId` fields before snapshot validation and persistence, so an otherwise valid existing account cannot be locked out by missing identity metadata.

Market TON projections retain `mintedByUserId` from the attached canonical lineage. Grid and graph responses also enrich bounded TON rows from the current canonical lineage records before applying the shared ownership contract, so stale projection-cache data cannot suppress the minter's preview or access-auction maintenance permission after minting clears mutable `ownerUserId`.

## Related

- [`../src/contracts/NEOLIT.md`](../src/contracts/NEOLIT.md)
- [`../src/store/NEOLIT.md`](../src/store/NEOLIT.md)
- [`../src/components/lab/NEOLIT.md`](../src/components/lab/NEOLIT.md)
