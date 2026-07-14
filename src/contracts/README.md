# Application Contracts Component

## Scope

This component contains environment-neutral, executable contracts shared by Vue stores/components and server handlers. It defines persisted model semantics and state transitions; it does not perform I/O or own reactive state.

## Contracts

- `lineage.js` classifies a lineage node from canonical node fields plus user-scoped evidence. Unminted creator/owner copies are local and mutable; minted nodes are immutable; entitlements and retained Garden records grant use of canonical minted DNA without changing its owner fields. Permissions for viewing, extending, placing, minting, changing context, preview maintenance, selling non-exclusive access, and deletion are derived by that classification. Preview and access-sale maintenance belongs to the creator, authenticated confirmed minter, or an unminted local owner; acquired copy evidence alone grants neither capability. Confirmed attachment records `mintedByUserId`, which remains authoritative after minting clears mutable `ownerUserId` and also owns reward/task attribution with creator fallback for historical records.
- `userState.js` validates the exact complete revisioned `UserSnapshot`, including nullable canonical raw TON wallet identity and task/league semantics from shared progression, normalizes snapshot revisions, and applies only newer snapshots or equal-revision snapshots with identical core content. Unknown legacy/top-level or nested fields are rejected rather than silently becoming part of revision comparison. A malformed, partial, semantically contradictory, stale, or conflicting equal-revision response cannot replace valid economy/task/resource state. Independently loaded session metadata, such as the referral share URL and entitlement id list, is split before core validation and is not part of this revisioned snapshot.
- `actionState.js` is a small finite-state projection for UI actions. Each action resolves to exactly one of `ready`, `busy`, `disconnected`, `unavailable`, or `insufficient`, with a stable reason suitable for disabled-state help. Resource checks fail closed on malformed values or negative requirements while retaining explicit infinite capacity for local/non-resource actions. It exposes Lab, Garden, Market, and account/social projections so visible controls and click handlers share the same connection/resource/ownership checks. Lab includes draft/growth/refill, restoration, context management, subtree deletion, and mint states; missing component state entries fail closed. Persisted subtree deletion requires the authenticated server, while an owned contextless node that failed before persistence is a local deletion action. Lab, Market, and Garden mint wallet actions distinguish a missing wallet from a connected-but-wrong/unconfigured TON network. Bid projection charges only the increase above the authenticated bidder's existing escrow and distinguishes closed/seller/minimum/resource failures. Listing and auction creation also validate their entered amounts. Account projections cover daily/task claims, leaderboard paging/retry, notification loading/reads, referral sharing, and Stars purchases including Telegram capability and active-license checks. Garden exposes placement remove/reset, collect, mint, place, and spot purchase actions; lineage deletion remains in the Lab lineage tree contract instead of Garden.
- `gardenState.js` normalizes Garden placement revisions, rejects a listing older than the store's accepted revision, and reconciles an accepted server listing with local pending records in node-keyed linear time. Accepted server records own placement; browser-only pending/error records remain available for retry.
- `tonAddress.js` canonicalizes raw and friendly TON address encodings to the same raw identity. Chain filtering and wallet-ownership actions never compare display strings directly.
- `progression.js` owns immutable launch task definitions, immutable pollen leagues, and sequential task projection. Backend snapshots and the development session consume the same task ids, metrics, targets, rewards, upcoming list, and completion semantics.
- `commerce.js` owns the immutable Stars product catalog consumed by invoice validation and purchase UI. Both the map/visible array and every product record are frozen, so a consumer cannot mutate later validation in-process. Visible product ids, titles, descriptions, prices, rewards, and the legacy hidden id cannot drift between client and server. The historical `premium` id is derived from the canonical license record, whose resource-benefit copy is formatted from `economy.js` limits.
- `economy.js` owns resource windows/limits, UTC-day boundaries, rewards, referral thresholds, auction parameters, refill conversion, and Garden spot price. It projects license-specific resource limits, computes the next UTC reset, prices a refill from consumed growth cells, and derives the opening/rebid minimum; backend mutations/snapshots, development state, Market UI, and snapshot semantic validation consume those same functions. Lab adds current reserved cells to the displayed refill price because server recovery conservatively settles an orphaned reservation as consumed.

## Data Flow

1. API transactions mutate canonical records and increment the relevant revision.
2. API responses expose normalized contracts rather than ad-hoc ownership booleans.
3. Pinia stores accept only non-stale revisions and retain browser-only drafts explicitly.
4. Components derive button appearance and enabled state from action projections.

## Related Components

- [`../store/README.md`](../store/README.md)
- [`../../api/README.md`](../../api/README.md)
- [`../components/lab/README.md`](../components/lab/README.md)
