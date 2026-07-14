# State Management Component

Pinia stores bridge authenticated server state, browser simulation state, lineage persistence, Garden state, and TON. [`index.js`](index.js) accepts only complete non-stale revisioned snapshots and routes game mutations through `/api/game`.

[`devSession.js`](devSession.js) is the development-only production-contract mirror. It persists economy state, idempotent events, and growth reservations in local storage, applies the same shared economy functions as the server, and must match production refill/reservation behavior.

## Growth State

The snapshot exposes `limit`, `used`, `reserved`, `remaining`, `resetsAt`, and `refillCost`. A paid growth request reserves capacity before worker execution and settles it afterward. Refill recovers an orphaned pending reservation by treating its allowance as consumed, checking the resulting coin cost, and clearing it with the capacity reset. The development session mirrors this production transition and preserves the reservation when coins are insufficient.

## TON Transactions

`flowerStore.js` validates the configured contract and connected account with `Address.parse`, pins the configured network and raw sender on every TonConnect request, and converts the contract destination to a TEP-2 user-friendly address before handing the request to a wallet. Environment configuration may use raw or friendly address syntax; that representation never leaks into a transaction message.

## Related

- [`../contracts/NEOLIT.md`](../contracts/NEOLIT.md)
- [`../components/lab/NEOLIT.md`](../components/lab/NEOLIT.md)
- [`../../api/NEOLIT.md`](../../api/NEOLIT.md)
- [`README.md`](README.md)
