# API Utilities

## Scope

These modules implement the shared authenticated and persistence boundary used by the Vercel functions in `api/`. They contain no browser state and must treat Telegram, TonConnect proof sessions, TON, Supabase Postgres/Storage, and legacy IPFS according to their separate authority roles.

## Modules

- `auth.ts` verifies Telegram Mini App `initData` and derives the authenticated Telegram identity.
- `http.ts` provides bounded JSON parsing, method handling, CORS, and normalized API errors.
- `database.ts` is the path-addressed Supabase Postgres document adapter (`Pool` `max: PG_POOL_MAX || 4`, `5` transaction retry attempts with exponential jitter, batched `db.getAll` via `path = any(...)`). It owns stable collection ordering, transactional retries, parameterized membership queries, and read compatibility for legacy JSON-string documents plus string-array object shards. Physical row presence is tracked independently from the decoded JSON value, so a stored JSON `null` can be overwritten by a repair instead of being mistaken for an absent row and retried as a conflicting create. Its readiness probe verifies the canonical document table plus the private/public preview buckets and visibility flags.
- `users.ts` normalizes authoritative user records, resource windows, versioned onboarding/task state, recurring UTC `dailyQuestState`, capped `bankedPollen` (`MAX_BANKED_POLLEN = 250`), `userEnvelopeExtras`, and complete revisioned snapshots. `applyAcceptedGeneration()` is the single mutation-acceptance effect boundary used by both the compatibility game action and atomic lineage commit, keeping seed use, milestones, referral qualification/license rewards, notifications, and onboarding progression identical. Qualification accepts an invitee already beyond the threshold only when its stable `referral-qualified-{inviteeId}` notification marker is absent, making old and late-bound records idempotent.
- `economy.ts` applies transactional referral, task, payment, and resource mutations using the shared contracts under `src/contracts/`.
- `lineage.ts` validates immutable genotype/context payloads and chain projections. Canonical TON genotypes are lowercase `fc01` strings no larger than 16,000 UTF-8 bytes; canonical contexts are hash-checked bounded molecule graphs, with `fc-context-3` limited to 64 atom-matter units.
- `lineageWorkspace.ts` derives lineage/context ownership only from the authenticated account's explicit workspace objects. Workspace loading and write actions may repair any legacy context object row that already lives at `users/{userId}/contextObjects/{contextId}` by treating the authenticated document path as authority and rewriting stale or malformed embedded data before permission projection.
- `mintPending.ts` normalizes and compares the complete mint marker. A marker includes its UUID, exact immutable composition tuple, server-issued `validUntil`, and proved wallet; expiry is the transaction deadline plus a two-minute finality margin.
- `previews.ts` reads body-parser-disabled preview requests as an exact bounded byte stream, validates owner-private 256×256 static WebP captures, stores immutable private digest objects, deletes superseded private objects after a committed swap, and publishes the exact selected composition to a no-overwrite public digest path before mint preparation.
- `tonRpc.ts` creates server TON clients whose contract getter calls share the environment-neutral pacing gate in `src/contracts/tonRpc.js`. Anonymous calls are serialized above the public one-request-per-second boundary, retry rate limits boundedly, and surface exhausted limits as `503 ton_rpc_rate_limited`.
- `tonProtocol.ts` owns configured contract/RPC parsing, the typed live protocol getter, and the shared DNA Store v5 assertion used by lineage, catalog, and readiness paths.
- `readiness.ts` combines non-secret app/Telegram/database/Storage configuration checks with live database/schema and TON protocol probes (requiring `BOT_WEBHOOK_SECRET` in `production`). Client and server contract addresses and networks must match, both RPC URLs must be HTTPS, and failures retain stable codes without returning credentials. Its shared 30-second cache coalesces concurrent probes and is called by the TonConnect-manifest lambda when `/api/readiness` is rewritten there.
- `ipfs.ts` retains CIDv1/raw/sha2-256 helpers and bounded verified retrieval for legacy records. IPFS pinning is not part of the current mint path.
- `tonProof.ts` verifies the official TonConnect proof digest, application domain, timestamp, network, wallet state-init/public key, address, and signature.
- `tonCatalog.ts` reads DNA Store v5, reconstructs node/context/composition projections using targeted `db.getAll` lookups (no full-table scans), validates thumbnail bytes, quarantines deterministic invalid state, and uses a per-`db` `WeakMap` singleflight promise coalescer + 15s TTL cache (`syncTonCatalog`, bypassed on `force: true`). Transient RPC/gateway failures remain retryable.

## Critical Flows

### Mint preparation and recovery

1. The Lab requires the exact renderer preview to be captured and privately stored; upload failures stop minting with their original typed message.
2. `lineages.ts` establishes workspace ownership and canonicalizes the genotype, context, ancestry, and preview.
3. `previews.ts` publishes the exact WebP at the deterministic public Supabase digest path and returns its digest identity.
4. The lineage transaction stores a unique pending marker and returns its exact `pendingId`, `createdAt`, and `validUntil`; the client must use that `validUntil` in TonConnect.
5. Recovery queries the contract's unique `(nodeId, contextHash)` getter first. A matching chain composition is attached after full identity verification.
6. If the getter is still empty after `validUntil` plus the finality margin, cancellation transactionally rechecks the complete marker and workspace state before clearing it. A stale request cannot clear a newer mint attempt. Pre-versioned markers without ancestry or a marker UUID first use the same direct getter; a recovered entry is validated from its actual chain ancestry, while an unchanged expired marker may clear without inventing missing legacy fields.

### Catalog recovery

Each keyed request refreshes at most 24 entries, with at most eight missing entries and eight concurrent workers. Without an RPC key, the paced request processes at most four refresh identities so it stays inside the function deadline. The response reports `{ complete, remaining, total }`; the client schedules another bounded first-page read only while the completed count advances. Verified cached rows may serve a global transient TON outage, but cached thumbnails are trusted only when their canonical public path or legacy CID matches the stored digest and their bytes were verified. If the configured contract cannot answer the DNA Store v5 protocol getter, catalog and mint APIs return a typed protocol or rate-limit error instead of surfacing the raw TON transport error as an internal server failure.

## Related Components

- [`../README.md`](../README.md)
- [`../../src/store/README.md`](../../src/store/README.md)
- [`../../src/contracts/README.md`](../../src/contracts/README.md)
- [`../../supabase/README.md`](../../supabase/README.md)
