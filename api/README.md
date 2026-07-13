# Backend Container

## Purpose
Vercel serverless functions provide the authenticated boundary for Telegram identity, gameplay resources, lineage persistence, market accounting, Stars payments, referrals, notifications, tasks, and league leaderboards. Supabase Postgres is the authoritative database.

## Technology and Authentication
- Node.js 24 TypeScript functions in Vercel `fra1`, grammY bot webhook, and Postgres.js connected to the colocated Supabase Frankfurt transaction pooler with prepared statements disabled. The root `package.json` pins `engines.node` to `24.x` so legacy Vercel project settings cannot deploy these functions on deprecated Node 20.
- The package runs as native ESM. Relative imports inside `api/` use explicit `.js` specifiers; TypeScript resolves them to the `.ts` sources and Vercel resolves the emitted `.js` modules at runtime.
- User APIs require fresh Telegram Mini App `initData` in `Authorization`; identity is never accepted from a request body.
- Verified Telegram profile photos are accepted only as bounded HTTPS URLs and returned in the user snapshot for the header avatar.
- SQL transactions own all balance/resource/reward mutations. Product prices and economy constants are server-side.
- The JSONB compatibility adapter merges top-level fields only. Domain handlers that change nested specimen state must write a complete updated top-level specimen object; Firestore-style dotted field names would otherwise become literal JSON keys.

## APIs
- **`POST /api/sync`** creates/refreshes the Telegram user, releases expired reservations, rolls four-hour growth and UTC-day seed/task windows, binds a referral once, and returns the sanitized `UserSnapshot`.
- **`POST /api/game`** handles idempotent daily claims, growth reserve/commit, early refill, mutation acceptance, Garden pollen/seed collection, and task claims.
- **`GET|POST /api/lineages`** lists lineage ancestry, saves contexts/nodes, relinks or clears an unminted owned context override, preflights mint ancestry, and owns Garden snapshots, checkpoints, spot placement/purchase, and reset-on-remove. Clearing an override transfers it to the first linked child when descendants still use it. Lineage persistence accepts historical DNA and retained keyed claims authorize by private capability.
- **`GET|POST /api/market`** pages grid data and performs app-coin auction creation, bid escrow/refund, anti-sniping extension, and settlement. Auction creation uses the shared lineage ownership contract with Garden-local evidence instead of raw owner fields.
- **`GET|POST /api/previews`** accepts bounded authenticated WebP thumbnails, returns owner-only signed URLs for unminted DNA, and publishes immutable public copies after verified TON attachment. Preview mutation is limited to the lineage creator or local owner derived by the shared ownership contract.
- **`POST /api/payments`** creates server-priced Telegram Stars (`XTR`) invoice links; goods are delivered only by the bot's successful-payment handler.
- **`GET|POST /api/leaderboard`** selects the authenticated user's pollen league, pages 20 users, and returns the league top five.
- **`GET|POST /api/notifications`** pages notifications and marks them read.
- **`POST /api/bot`** handles `/start`, support/terms commands, pre-checkout validation, and idempotent successful-payment delivery.

## Supabase Model
- `public.flowercraft_documents` stores path-addressed JSONB documents and their direct collection path. This preserves the existing domain paths (`users/{telegramId}`, `chemicalContexts/{hash}`, `lineageNodes/{id}`, auctions, bids, entitlements, notifications, payments, and game events) without retaining a Firebase dependency. `lineageNodes` is canonical for global minted DNA and singularly owned only while unminted; `users/{id}/entitlements/{nodeId}` is the many-to-many ownership/access edge for acquired minted copies.
- Global records are `chemicalContexts/{hash}` (content-addressed chemistry), `lineageNodes/{uuid}` (off-chain node plus optional canonical TON id), and `tonDna/{contractKey:id}` (refreshable chain projection). User records are `users/{telegramId}` (economy/profile plus monotonic `stateRevision`), `users/{id}/entitlements/{nodeId}` (non-exclusive acquired access), and `users/{id}/garden/{nodeId}` (that user's retained biological copy, layout, and growth checkpoint). Any Garden record is a copy/access edge; its `protection` value controls mutation/deletion semantics, not whether the user can load or branch from the copy.
- `listUserLineages` unions creator-owned unminted nodes, entitlements, and Garden copy node ids, then supplies canonical ancestry plus permissions derived by the shared lineage contract. A shared minted node therefore appears once globally while any number of users can retain independent copies and create separately owned unminted children.
- The compatibility adapter decodes JSON-string payloads returned by the transaction pooler before exposing document data. Full user writes replace the canonical bounded schema instead of JSONB-merging unknown fields, preventing corrupt payload retention and stale default state.
- GIN and expression indexes cover JSONB containment, collection scans, numeric score/time ordering, status, referral code, node id, primary parent, and parent arrays.
- Row-level security is enabled with no client policies. Only the server-side Postgres pooler credential can access state; Telegram remains the user authentication boundary.
- `supabase/migrations/202607110001_flowercraft_documents.sql` is the source of truth. Staging and production use separate Supabase projects and apply the same migration.

## Core Flows
1. **Session:** Telegram launch data -> `/api/sync` verification -> resource rollover/referral processing -> actual user snapshot.
2. **Growth:** reserve remaining cell capacity -> worker grows under returned cap -> commit actual cells -> unused capacity released.
3. **Lineage:** Lab assigns a client UUID and updates locally -> its serialized persistence queue saves canonical context/node idempotently -> API resolves nearest override or propagates an in-place context relink -> Postgres tree feeds Lab/Market -> confirmed TON id attaches to the node. A node's creator/current owner may relink an unminted context; propagation stops at minted descendants because their committed context hashes form immutable inheritance boundaries. Before any wallet transaction, `prepareMint` authorizes every user-owned unminted ancestor and returns its genotype plus full canonical context so Garden-reloaded paths can be reconstructed. Minted ancestors are immutable shared sources: access comes from a creator copy, entitlement, or user-scoped Garden copy, never by overwriting canonical `ownerUserId` during acquisition.
   - New unminted nodes register a private 256-bit ownership capability alongside authenticated creator/owner metadata. Retained local specimens persist the capability. For pre-capability nodes, authenticated creator/current-owner metadata or a user-scoped local Garden row authorizes one migration to the retained DNA encoding and registers the key; an otherwise unowned legacy row still requires exact comparable DNA. The claim normalizes stale Telegram ownership before context/mint actions. For existing unminted nodes, authenticated creator/current-owner or local-Garden evidence may rotate a stale retained capability, while a matching capability may repair stale owner metadata; genotype equality remains mandatory. During retained-local persistence, a stale UUID that resolves to accessible canonical minted DNA hydrates that canonical node, while a UUID occupied by another user's unminted row is transparently replaced with a fresh user-owned UUID and the user's Garden record follows it. Ownership conflicts are therefore internal reconciliation, not a user-facing terminal state.
   - Mint replays the locally available selected path parent-first before `prepareMint`. If an unminted owned boundary references an ancestor that no longer exists locally or server-side, the boundary is promoted to an orphan root with its existing effective context so the retained branch remains mintable.
   - Ordinary mint preflight never scans historical TON records. Immediately before opening the wallet, the client records the contract's next DNA id and wallet as a pending mint marker. Wallet cancellation clears it; an uncertain submitted transaction retains it so retry scans only that bounded id range. Attachment canonicalizes equivalent genotype encodings, validates effective/override context and the complete parent set, rejects a TON id already attached elsewhere, clears singular `ownerUserId`, and clears the pending marker.
4. **Garden:** Lab uploads validated biological topology into a user-scoped Garden copy; baked coordinates stay browser-local. One spot is implicit and purchases add cells. Placement clears a prior occupant. `resetGardenPlacement` atomically unplaces a flower, resets its current biology to age zero, increments its growth revision, and clears pending pollen/seeds without deleting the retained target or lineage.
   - `gardenSpotCount` is part of normalized user state and survives every Telegram sync. Pre-field accounts receive one compensating second spot. Saving a newer lineage tip transfers the parent's display slot to it; deleting that tip transfers the slot back. `loadNode` accepts the user's locally stored record as access evidence before returning canonical genotype/context.
   - The authoritative capacity and slot map are isolated in `users/{id}/gardenState/config`. Each placement transaction serializes through this document, advances `placementRevision`, clears the displaced occupant, and persists the complete slot-to-node map. List/purchase/placement migrate legacy user fields and assigned rows; general user synchronization cannot overwrite this document.
4. **Payment:** app requests catalog invoice -> Telegram pre-checkout validates payload/amount -> `successful_payment` grants a lifetime license or coins once -> snapshot refresh. Historical `premium` orders and account fields migrate to the license contract on read.
5. **Auction:** transactional bid escrows coins and refunds the prior leader -> closing-time settlement pays seller, burns fee, and grants entitlement once.
6. **TON catalog:** market reads reconcile bounded DNA Store entries into `tonDna` projection documents. Exact genotype/context/parent matches repair missed lineage attachments; unmatched chain entries remain visible with limited off-chain actions. Authenticated mint recovery additionally requires the connected owner address and refuses a TON id already attached to another lineage node.
7. **Preview:** a client captures the current coherent renderer revision -> `/api/previews` validates and stores an owner-private WebP -> mint attachment copies the same content-addressed object into the public minted bucket.

## Security Boundaries
- The MVP bounds and idempotently records client simulation telemetry but does not replay the biological engine server-side.
- Garden checkpoints additionally require elapsed server time, the expected optimistic revision/age, monotonic pollen/seed id deltas, and per-cell/step yield ceilings. Seed yield is credited for every placed flower; pollen is credited only when the Garden record references a confirmed TON DNA and the lineage projection agrees. Pre-mint pollen is discarded rather than banked for later minting.
- Stars delivery keys on `telegram_payment_charge_id`; rewards and settlements use stable request/event ids.
- Economy/task/resource responses contain the complete bounded user snapshot and a monotonic revision; stale client responses are ignored as a unit.
- Full chemical context is verified against a canonical SHA-256 hash before storage and before TON provenance is recorded.
- A matching retained specimen capability, or a user-scoped Garden record marked `local`, may repair stale `ownerUserId` metadata for the same unminted node during management/mint preflight; acquired and minted records never grant this repair path.
- The application does not use Supabase Realtime. The `realtime` schema is Supabase service-owned; errors involving `realtime.subscription` are not repaired by FlowerCraft migrations and do not belong in the application data model.

## Related Components
- `../src/store/README.md`
- `../src/components/market/README.md`
- `../src/components/social/README.md`
- `../src/components/lab/README.md`
- `../src/contracts/README.md`
