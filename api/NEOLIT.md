# Backend Container

## Purpose
Vercel serverless functions provide the authenticated boundary for Telegram identity, gameplay resources, lineage persistence, market accounting, Stars payments, referrals, notifications, tasks, and league leaderboards. Firebase Firestore is the authoritative database.

## Technology and Authentication
- Node.js TypeScript functions, grammY bot webhook, and Firebase Admin.
- The package runs as native ESM. Relative imports inside `api/` use explicit `.js` specifiers; TypeScript resolves them to the `.ts` sources and Vercel resolves the emitted `.js` modules at runtime.
- User APIs require fresh Telegram Mini App `initData` in `Authorization`; identity is never accepted from a request body.
- Firestore transactions own all balance/resource/reward mutations. Product prices and economy constants are server-side.

## APIs
- **`POST /api/sync`** creates/refreshes the Telegram user, releases expired reservations, rolls four-hour growth and UTC-day seed/task windows, binds a referral once, and returns the sanitized `UserSnapshot`.
- **`POST /api/game`** handles idempotent daily claims, growth reserve/commit, early refill, mutation acceptance, and task claims.
- **`GET|POST /api/lineages`** saves canonical contexts/nodes, relinks an unminted user-created node context in place with primary-descendant inheritance propagation, returns bounded graph scopes, and records confirmed TON mint/purchase projections.
- **`GET|POST /api/market`** pages grid data and performs app-coin auction creation, bid escrow/refund, anti-sniping extension, and settlement.
- **`POST /api/payments`** creates server-priced Telegram Stars (`XTR`) invoice links; goods are delivered only by the bot's successful-payment handler.
- **`GET|POST /api/leaderboard`** selects the authenticated user's point league, pages 20 users, and returns the league top five.
- **`GET|POST /api/notifications`** pages notifications and marks them read.
- **`POST /api/bot`** handles `/start`, support/terms commands, pre-checkout validation, and idempotent successful-payment delivery.

## Firestore Model
- `users/{telegramId}` owns balances, premium, rolling/daily resource state, referrals, wallet binding, cumulative generations, and task cursor.
- `chemicalContexts/{hash}` stores canonical serialized molecule graphs and display summaries.
- `lineageNodes/{id}` stores genotype, parent/root ids, optional context override, effective context, TON id, and market counters.
- `lineages/{id}` groups ordered minted nodes. `users/{id}/entitlements/{nodeId}` grants permanent non-exclusive lineage access.
- `auctions/{id}` and bid subcollections store app-coin auctions. `payments/{chargeId}` and `gameEvents/{requestId}` provide idempotency.

## Core Flows
1. **Session:** Telegram launch data -> `/api/sync` verification -> resource rollover/referral processing -> actual user snapshot.
2. **Growth:** reserve remaining cell capacity -> worker grows under returned cap -> commit actual cells -> unused capacity released.
3. **Lineage:** Lab saves canonical context/node -> API resolves nearest override or propagates an in-place context relink -> Firestore tree feeds Lab/Market -> confirmed TON id attaches to the node. Minted nodes cannot be relinked because their TON context hash is immutable.
4. **Payment:** app requests catalog invoice -> Telegram pre-checkout validates payload/amount -> `successful_payment` grants premium/coins once -> snapshot refresh.
5. **Auction:** transactional bid escrows coins and refunds the prior leader -> closing-time settlement pays seller, burns fee, and grants entitlement once.

## Security Boundaries
- The MVP bounds and idempotently records client simulation telemetry but does not replay the biological engine server-side.
- Stars delivery keys on `telegram_payment_charge_id`; rewards and settlements use stable request/event ids.
- Full chemical context is verified against a canonical SHA-256 hash before storage and before TON provenance is recorded.

## Related Components
- `../src/store/NEOLIT.md`
- `../src/components/market/NEOLIT.md`
- `../src/components/social/NEOLIT.md`
- `../src/components/lab/NEOLIT.md`
