# State Management Component

## Scope
Pinia stores bridge authenticated MVP state, retained lineage/context data, the biological simulation, and TON. Server-owned progression is never replaced with local sample values.

## Stores

### Main Store (`index.js`)
- Owns authentication readiness plus the returned revisioned `UserSnapshot`: Telegram id/name/username/photo, monotonic `stateRevision`, license, coins, pollen, growth energy/reset, seeds/reset, referral progress, tasks, unread notifications, and pollen league. `applySnapshot()` first separates session-only metadata, then requires the core object and its nested records to match the exact complete schema; unknown legacy fields cannot leak into Pinia or equal-revision comparison. It accepts only a snapshot whose revision is at least as new and not contradictory at the same revision, so partial or out-of-order action responses cannot reset resources or rewards. Semantic validation also enforces shared economy, progression, and wallet-identity invariants. The referral share URL and acquired-node id list returned by session sync are stored separately because later economy responses do not reload those collections; replacing the core snapshot therefore cannot erase them. Lineage attachment/acquisition responses apply their complete user snapshot and append an explicitly returned new entitlement id without re-querying the whole collection. The store also observes the highest Garden `placementRevision` returned by any lineage action, allowing deletion or tip-transfer responses outside the Garden view to invalidate older listings without coupling components together. Legacy `premium` and `points` fields are consumed once by server normalization and are not emitted in the current contract. The Vite development server uses a local development snapshot when Telegram launch data is absent so the browser mock workflow can render the app; its versioned `localStorage` record restores user resources, the claimed daily UTC day, successful game-event results, all shared launch-task progress, contexts, lineage nodes, Garden metadata/slots, purchased spot count, placement revision, and pending reservations after reload. Reload rolls expired growth and seed windows, releases obsolete mock reservations, restores daily claimability at the next UTC day, and advances the revision once when visible resources change. Refill mirrors production recovery by charging a retained pending reservation as consumed, clearing it, and resetting capacity only after the coin check succeeds. Development game actions replay by production-equivalent semantic identity for daily/task/mint events and by the main store request id for other mutations, so a lost success response cannot consume or reward twice. Its lineage adapter uses the same user-scoped ownership evidence and permission projection as the API for listing, loading, branching, context changes, placement, mint preparation, attachment, acquisition, and deletion; derived capability flags are projected on response and stripped from persisted canonical nodes. Existing-node saves are identity-preserving replays and cannot overwrite minted DNA. Development entitlements/referral metadata remain outside that revisioned snapshot, malformed cached user state is rejected as one unit, and every successful development mutation feeds a cloned complete snapshot back through `applySnapshot()` so Vue observes the same replacement boundary as production. Its resource limits/windows/rewards/prices, Garden mutations, and sequential task projection consume the same executable contracts as production. Large specimen geometry remains in the existing browser-local specimen/mesh stores. Deployed builds never use this fallback.
- `syncData()` reads the signed credential with the installed SDK's `retrieveRawInitData()` API and accepts a referral from either `tgWebAppStartParam` or the `?ref=` query emitted by the bot's `/start` Play button, then authenticates deployed builds and replaces the snapshot. Parsed `tgWebAppData` is never substituted for the raw HMAC-bearing query string. Server sync advances the revision when its rollover or verified Telegram fields change user-visible snapshot content, so a late pre-rollover response cannot share the same revision. Authentication loss and accepted identity changes clear account-scoped entitlement/referral/Garden-revision metadata, leaderboard pages, notification rows, and their loading/error state together; `App.vue` also resets hydrated lineage/Garden state and terminates their pending local workers on an accepted identity change. Store epochs prevent completions started for the previous account from repopulating the new session. Read revisions likewise prevent prior-account leaderboard and notification responses from applying. Leaderboard and notification paging expose current loading/failure state and apply only the latest response, notification pages deduplicate by id, and a successful mark-read invalidates reads started on either side of the mutation so stale unread rows cannot return locally. That invalidation also settles the obsolete loading flag immediately; a stale read cannot leave the inbox permanently busy. Shared request helpers attach authorization and refresh state after game, payment, task, notification, and market actions. In Vite development without `initData`, `syncData()` installs the local development snapshot instead of showing the Telegram authentication gate.
- Failed requests normalize both Edenica's `{ error, message }` payloads and Vercel's nested `{ error: { code, message } }` payloads before exposing a user-facing error; objects are never coerced to `[object Object]`.
- Leaderboard state contains the current league/page and highlighted league top five; failures produce explicit unavailable/authentication states.

### UI Store (`uiStore.js`)
- Owns chemical modal state, short-lived status messages, renderer physics status, and restart intent.
- User-facing async failures and confirmations use the global status line rather than alerts or console-only output.

### Flower Store (`flowerStore.js`)
- Creates simulation `Flower` instances from genotype plus the resolved serialized environment context.
- New environments come from the versioned sparse-inventory generator rather than equal high-amount random molecules. The store preserves exact fractional quantities and consumes every persisted replay field: version selects the envelope contract, while mode/rate configure environmental supply. Generator inventory/speciation diagnostics are not persisted as runtime semantics.
- Owns mutation/context/new-lineage controls and the active genotype used by the renderer.
- TON network, RPC, DNA Store v3 address, and manifest URL come from build environment variables. The configured contract may use raw or friendly syntax internally, but transaction messages always send its parsed TEP-2 user-friendly form (including the test-only flag on testnet) because wallet message destinations do not accept raw `workchain:hex` addresses consistently.
- Exposes one immutable TON connection projection for the configured contract/network. Chain/Market controls consume its missing-wallet, unconfigured-contract, wrong-network, invalid-address, and ready states; transaction execution reuses the same projection before parsing/sending.
- Uses generated v3 ABI helpers for deploy, price, sale, buy, and on-chain context-registry reads; no contract payload is hand-coded.
- Before opening a mint wallet prompt, round-trips the generated payload, verifies live protocol v3, and resolves every referenced parent from the configured contract. Stale database ancestry or a wrong contract environment therefore fails with a specific app error instead of reaching the native wallet SDK. The app validates the connected account chain locally but omits TonConnect's redundant optional `network` and `from` request hints for Tonkeeper Android compatibility. Transactions use the current official UI/SDK client through `src/tonconnect/`.

### Lineage Store (`lineageStore.js`)
- Stores retained nodes by id and a selected cursor. Selecting an ancestor never deletes descendants; mutation creates a child branch.
- Tracks the displayed branch tip separately from the selected cursor. Selecting an ancestor changes only the active flower; the generation strip continues through the retained descendants on that branch. Selecting a node outside that branch moves the displayed tip to that node.
- Root, child, and context changes update local Lab state immediately with client UUIDs. A serialized background queue persists them in parent-before-child order; nodes expose pending/synced/error state, and minting waits for queued persistence. If legacy/stale local metadata reuses a server UUID that is now canonical minted DNA, the client hydrates that canonical record; if it collides with another user's unminted row, the API allocates a fresh UUID and the client atomically remaps local parent/root references plus retained Lab/Garden caches.
- Each retained node keeps a local `contextLibrary` of selectable context variants for that genotype. The server still stores one canonical effective/override context for minting and inheritance; the library lets the Lab dropdown apply previously saved variants directly to that genotype without treating the global chemical registry as the lineage picker. New-context relink drafts use a temporary local id and are replaced with the persisted context id after `setContext`, while saved-context relinks reuse their existing context id so choosing a row cannot create or overwrite the wrong variant. Removing an inactive library row is local-only and cannot remove the active/effective context; deleting the active override uses `clearContext`.
- Every new unminted node also receives a private random ownership key persisted with its IndexedDB specimen. Bootstrap uses it to reclaim/normalize a retained node before management. A legacy keyless server node owned by the authenticated creator/current owner (or backed by that user's local Garden row) accepts one retained-DNA migration and immediately becomes keyed; unowned legacy rows still require comparable genotype equality.
- Roots attach a canonical context. Children inherit `effectiveContextId` unless they carry `contextOverrideId`; acquired nodes may seed connected user branches.
- Relinking a committed genotype first restores retained unminted ownership evidence when a private key is present, then saves a canonical context and sends the retained key with `setContext` so the API authorizes the same local-DNA capability used by save/claim/mint paths. It updates that node in place, locally updates un-overridden unminted descendants immediately, and then refreshes affected inherited descendants returned by the API. `clearContext` sends the same key evidence, restores parent inheritance, and transfers a still-used override to the first linked child. Mutation remains the normal action that creates a generation.
- Persists contexts/nodes through `/api/lineages`, queries bounded graph scopes, and orchestrates resumable root-to-selected TON minting one generation at a time. Minting validates the shared TON connection projection before waiting for persistence or performing server preflight, then calls `prepareMint`, hydrates missing Garden-reloaded ancestors and their contexts, and fails authorization before opening a wallet transaction.
- Immediately before mint preflight, the store idempotently replays only the user's unminted selected-path continuation in parent-first order. Canonical minted ancestors are never re-saved: an acquired minted copy remains a shared parent, while all of this user's local descendants through the selected tip are minted sequentially. A wholly local path mints a new root; a missing oldest parent turns only an owned unminted boundary into a context-attached orphan root. If a retained parent exists but has no effective chemical context, the first affected child persists its retained context source as an explicit canonical override instead of attempting to inherit an unresolved context.
- Mint replay always continues under the server-reconciled UUID; the obsolete UUID is not reinserted after a collision repair, and re-saving existing descendants persists their rewritten server ancestry. Preflight sends retained private capabilities for the traversed unminted path so the API can verify local ownership and repair stale Telegram owner metadata without weakening access to foreign nodes. A first mint performs no historical TON scan. The client marks the exact next-DNA boundary before opening the wallet, clears it on wallet cancellation, and leaves it only after an uncertain submission so a later retry can recover a bounded chain range without duplicating DNA. Both direct attachment and bounded recovery persist the authenticated minter, so a legitimate assigned/local owner receives the same idempotent mint task progress as the original creator.
- Exposes persistence flushing for Garden baking and rejects context relinks locally for minted or non-owned nodes using the normalized contract-derived `canManage` permission exclusively; raw creator/owner fields cannot bypass it. This prevents an invalid context write from surfacing later as a mint failure.
- Exposes `ensurePersisted(nodeId)` for operations that require a canonical server lineage. It recursively restores the primary ancestor chain, first claiming any existing unminted row with the retained private ownership key and creating/reconciling it after a confirmed not-found or genotype-mismatch response. Missing root/override contexts are persisted before creation; Garden upload and placement never assume that an IndexedDB-restored node already exists remotely or that a stale `creatorId` means the retained keyed flower is foreign.
- Bootstraps an enumerable user-scoped IndexedDB lineage/specimen catalog before the network request, then merges canonical server metadata into it. A listing failure cannot empty locally retained lineages. The active session keeps hydrated flowers hot by node id; compact selection metadata alone uses `localStorage`.
- IndexedDB and worker boundaries receive JSON-plain specimen records. Snapshots attached to Pinia become Vue proxies and must be deproxied before `IDBObjectStore.put()` or `Worker.postMessage()`; proxy objects are never passed to the structured-clone algorithm.
- Active device persistence uses the `edenica:` localStorage namespace and the `edenica-specimens` IndexedDB database. On first access, migration adapters copy missing pre-rebrand values without overwriting current Edenica state, remove migrated legacy keys, and delete the old specimen database only after every record has been copied.

### Garden Store (`gardenStore.js`)
- A placed active flower owns a Garden growth state separate from its retained Lab target: current coordinate-free biological snapshot/age, target snapshot/age, minute timestamp, optimistic revision, and pending pollen/seed yields. Unplaced flowers pause. Existing pre-growth records migrate as already at target.
- Every accepted placed record is passed through the same idempotent growth initializer, including records that receive a slot by lineage-tip inheritance or arrive from an earlier interrupted save. Initialization is not exclusive to the manual placement action, so a placed `growthInitialized: false` record cannot remain permanently outside the elapsed-growth loop. Age-zero/current batches without renderable triangles retain the separate grown target specimen and last usable mesh; current growth can replace that visual cache only after it produces another baked surface.
- A dedicated worker executes elapsed deterministic growth steps, counts actual pollen/seed creation from monotonic simulation ids, and locally relaxes each completed batch. IndexedDB receives the resulting current snapshot; the server checkpoints every ten accumulated steps plus collection, backgrounding, exit, and target completion. Revision conflicts discard incompatible speculative snapshots and reload the canonical record.
- Collection is an idempotent server economy action. Confirmed on-chain flowers increment the persistent pollen balance; local flowers expose `Mint to activate` and never accumulate a retroactive pollen backlog. Biological seeds reduce the existing daily mutation `used` count only to zero, with overflow left pending on the flower.
- Loads server biological/topology records plus server-owned slot assignments, spot count, and price; purchasing and placement are separate, so unplaced flowers remain available. Initial, cached, and missing-response price fallbacks all derive from the shared economy contract rather than duplicating the current price. Spot purchase relies on the main lineage-action boundary to apply its complete user snapshot once, while Garden updates only its spot projection.
- Placement inventory is the union of Garden records and retained lineage nodes with complete grown specimens. A grown current flower is available for placement even before it has a server Garden row; placement first synchronizes that specimen, follows any lineage UUID returned by reconciliation, then saves/assigns the resolved Garden record.
- Reopening selects an already hydrated session flower synchronously when available. Otherwise it loads canonical lineage metadata and hydrates server biological state directly; locally cached relaxation is applied only when its topology signature matches.
- Garden label minting reuses `openInLab()` only to hydrate/select the requested specimen, without navigating away, then calls the lineage store's existing `mintSelected()` orchestration. It does not implement a second TON transaction path.
- Bakes are cached only under per-user/per-node `localStorage` keys and attached as visual warm starts. Complete local specimens, including cell-id relaxation coordinates, use IndexedDB; large biological payloads are never mirrored into `localStorage`.
- New cache entries include genotype hex and complete chemical context as a restoration fallback. Garden prefers canonical `loadNode`, but can rebuild a fresh Flower locally when that request fails and a complete cached lineage snapshot exists.
- A separate per-user local Garden-state mirror stores inventory metadata, slot assignments/count, price, and the last `placementRevision` without duplicating mesh blobs. This metadata remains valid when the mesh cache is absent or evicted. Garden hydrates it immediately, reconciles with API state, and rewrites it after purchase, placement, bake, reset, or lineage deletion.
- If API reconciliation fails after local hydration, the cached Garden remains interactive without a blocking error; an error is raised only when neither local nor server state can be loaded.
- After an accepted non-stale listing, server records own persisted membership and placement. At response arrival, Garden compares the listing against both its persisted revision and the main store's latest lineage-action revision. An older response is discarded before item reconciliation, so a late load cannot erase a newer confirmed slot map or resurrect a deleted branch. Only explicit local pending/error records survive when absent from an accepted server response; this prevents stale browser rows from restoring superseded flowers or old slots.
- Spot count/assignment always reload from the API; client state is only a mirror. Lineage-tip replacement preserves display placement server-side rather than relying on a local scene rebuild.
- Baking waits for lineage persistence, stores relaxation/baked coordinates locally, uploads only biological state/topology, and supersedes its primary parent's Garden record so each retained branch shows its latest flower.
- Garden is the cross-device biological-state tier; relaxed geometry is deliberately device-local. A server-only record is hydrated and relaxed in `specimenRelaxationWorker.js`, then its baked mesh and relaxation nodes are cached locally without changing age or consuming growth capacity.
- The browser cache has separate retained-target and Garden-current mesh keys. Current Garden relaxation never calls lineage specimen persistence, and Lab restoration accepts a cached target mesh only when its biological age matches the retained target; incompatible historical caches fall back to relaxing target topology.
- The Garden worker boundary JSON-clones biological snapshots before `postMessage()` and awaits every asynchronous `Flower.grow()` step. Worker failures are isolated per flower so one malformed specimen cannot stop elapsed growth for the remaining Garden.
- Cache writes distinguish a retained target mesh from a Garden-current mesh explicitly. Opening a partially grown Garden flower can warm the Lab only from an age-matching retained target and must never promote the current Garden mesh into the target cache.

### Local Subtree Deletion
- The selected creator-owned unminted node can request an authoritative descendant preview and then delete its complete local subtree (bounded to 200 nodes so lineage plus Garden deletes remain within one transaction). Any minted/acquired/non-owned node blocks the operation. Server deletion removes lineage/Garden records transactionally; the client removes matching IndexedDB/mesh/session records and selects the surviving parent.
- Before previewing retained Garden-backed lineages, the lineage store flushes queued writes and persists locally known unminted descendants so the server preview cannot omit an offline child. The Garden store then forgets every deleted id from its local metadata mirror; a later server merge cannot resurrect the removed branch.
- An owned contextless lineage whose persistence failed before node creation has no authoritative server subtree to preview. Its complete contextless local subtree is previewed and deleted locally after the same ownership/minted checks, so missing chemistry never makes an invalid local genotype impossible to remove.

### Market Store (`marketStore.js`)
- Owns grid/graph filters and pagination, fixed-price TON actions, app-coin auctions, and market loading/error state.
- Confirms changed TON ownership before requesting the acquired entitlement projection.
- Consumes chain-backed market ids and TON-parent graph scopes. Supabase lineage/context/preview data enriches a chain entry but is not required for it to appear.

### Preview Store (`previewStore.js`)
- Serializes one thumbnail capture/upload per lineage node. Every session installs the captured WebP as an immediate object URL, then production replaces it with the authenticated server URL after upload; failed/unconfigured Storage therefore degrades to session-only thumbnails instead of blank listings. Object URLs are revoked when replaced.
- Preview metadata returned by lineage, Garden, and market APIs contains a resolved URL. Signed private URLs are response-only and never persisted in IndexedDB or Supabase documents.

### Chemical Store (`chemicalStore.js`)
- Keeps session-only named contexts using complete serialized molecule graphs and display statistics. The Chemistry designer labels them as volatile session data and does not imply cross-session persistence.
- Server persistence canonicalizes context sources into content-addressed records used by lineage inheritance.

### Generated DNA Store (`DnaStore_DnaStore.ts`)
- Generated from `../../edenica-contract/contracts/dna_store.tact` through the contract build.
- Exposes DNA Store v2 types, message serializers, getters, and contract wrapper; it must be regenerated after ABI changes.

## Key Workflows

### State Tiers
- Pinia is the live session graph: hydrated `Flower` instances, selected/displayed lineage cursors, mutation draft, active chemistry, Garden mirror, and server resource snapshot. UI actions update this tier first where safe.
- IndexedDB is durable device-local simulation/cache state: retained target biological specimens, Garden-current specimens, relaxed/baked coordinates, and lineage ownership capabilities. It is not the authority for economy, copy access, canonical lineage identity, or TON attachment.
- `localStorage` holds only compact device/session metadata such as selected lineage id, displayed branch tip, Garden layout/cache keys, and the development-only Telegram mock snapshot. Production identity and durable cross-device state never originate there.
- Supabase through `/api/*` is authoritative for Telegram user/economy state, canonical contexts and lineage nodes, per-user entitlement/Garden copy edges, coordinate-free biological checkpoints, previews, and TON projections. TON is authoritative for canonical minted DNA, ancestry/context hashes, prices, and current wallet ownership.

### Ownership Model

```text
UNMINTED LOCAL DNA

Browser retained specimen
  lineage.id
  genotypeHex
  ownershipKey --------------+
  contextSource              |
                             v
Supabase lineageNodes/{id} --+-- ownershipKeyHash
  creatorId                      ownerUserId
  tonDnaId = null                effectiveContextId
  contextOverrideId

Permissions for matching user/key:
  view + extend + place + mint + changeContext + delete

Allowed writes:
  saveNode / claimLocalNode / setContext / clearContext / prepareMint

Rule:
  The private retained key is a user-scoped local-DNA capability.
  creatorId and ownerUserId are metadata evidence, not the only proof.
```

```text
MINTED CANONICAL DNA

TON DNA Store
  dnaId
  owner wallet
  parent ids
  effective context hash
          |
          v
Supabase lineageNodes/{id}
  tonDnaId != null
  ownerUserId = null
  mintedByUserId = provenance only
  creatorId = provenance only

Permissions:
  creator/minter copy: view + extend + place + updatePreview + sellAccess
  entitlement copy:    view + extend + place
  Garden copy:         view + extend + place

Denied:
  changeContext, delete, reminting same canonical row, mutable owner rewrite

Rule:
  Minted DNA has no singular app owner. Access is copy/entitlement based.
```

```text
ACQUIRED / RETAINED COPY

TON owner or auction/buy action
          |
          v
users/{userId}/entitlements/{nodeId}
          |
          +--> lineageOwnership(..., entitlement: true)
                    |
                    v
              view + extend + place

users/{userId}/garden/{nodeId}
          |
          +--> lineageOwnership(..., gardenCopy: true)
                    |
                    v
              view + extend + place

Acquired canonical ancestor
          |
          v
New child mutation/saveNode
          |
          v
User-owned unminted continuation
  ownerUserId = userId
  ownershipKeyHash = retained key
```

### Lineage Lifecycle

```text
New root in Lab
  |
  v
createRoot()
  - generate client UUID
  - generate ownershipKey
  - attach current context source
  - select local pending node immediately
  |
  v
queuePersistence()
  |
  +--> saveContext(source) -> chemicalContexts/{hash}
  |
  +--> saveNode(nodeId, genotypeHex, contextOverrideId, ownershipKey)
            |
            +-- if UUID free:
            |     create lineageNodes/{nodeId}
            |
            +-- if UUID is accessible minted same DNA:
            |     hydrate canonical row, do not overwrite it
            |
            +-- if UUID collides with another local/keyless different DNA:
                  allocate fresh UUID
                  rekey local lineage/specimen/Garden caches

Mutation
  |
  v
createChild(parent)
  - child inherits parent effectiveContextId unless override supplied
  - child gets its own ownershipKey
  - saveNode verifies parent access by creator/entitlement/Garden copy

Context relink
  |
  v
relinkContext(node)
  - ensurePersisted(node.id)
  - send ownershipKey to setContext
  - API accepts creator/current-owner/local-Garden/matching-key evidence
  - update selected node override
  - propagate to unoverridden unminted descendants only
  - stop at minted descendants

Mint selected path
  |
  v
persist unminted selected-path nodes parent-first
  |
  v
prepareMint(nodeId, wallet)
  - minted ancestors are shared inputs
  - unminted continuation must be locally owned/proven by key
  |
  v
TonConnect transaction
  |
  v
attach confirmed TON DNA
  - set tonDnaId
  - clear ownerUserId
  - record mintedByUserId provenance
  - publish preview
```

### Simulation and Resources
1. Main store syncs actual rolling growth and daily seed state.
2. A grow action starts renderer growth in parallel with its server capacity reservation, records both outcomes even if either fails, and settles every successful reservation with the actual cell count (or zero after failed local growth) before unlocking Lab actions. The commit uses a reservation-derived idempotency key so retrying a lost response cannot double-charge. If interruption loses that client settlement path, refill closes the current-window reservation as fully consumed and includes it in the displayed/server price before resetting capacity. The server remains authoritative for totals.
3. Mutation preview is local; Keep consumes a server seed before persisting the child lineage node.
4. Lab and Garden controls use the shared finite action projections. Connection, in-flight work, selected object, and resource requirements resolve to one stable state before a handler can run.

### Context-aware Lineage
1. A new orphan root persists the current context as an override.
2. A normal mutation inherits its parent's effective context; an explicit chemistry change relinks the selected node in place and updates descendants that do not define their own override.
3. A flower is always recreated using the selected node's resolved context source.
4. Minting resumes from the first unminted selected-path node and records each confirmed TON DNA id before minting its child. Any server reconciliation that replaces a retained stale UUID is applied back into the in-flight mint path; subsequent descendant saves persist the rewritten parent ids, and preflight proves each retained unminted ancestor with its local private capability before recovery, pending markers, attachment, or task recording use the id. The wallet chain and connected address must match before a TonConnect request is created. The request uses the minimal compatible shape (`validUntil` plus messages) and omits optional `network` and `from`; chain validation uses the connected account's TonConnect string `CHAIN` value before submission, and the SDK supplies the connected account as sender. The client records a bounded recovery marker before opening the wallet and clears it if signing is cancelled. After TonConnect returns a signed BOC, the client first confirms that wallet message on-chain and then waits for the matching DNA; a missing broadcast, a bounced wallet transaction, and a delayed contract-index confirmation are reported separately. Only a marked uncertain transaction scans TON, and only from its recorded next-DNA boundary. Recovery/attachment accepts equivalent canonical genotype encodings but requires the exact owner, effective/override context, complete parent set, and primary parent; retrying a late successful transaction therefore does not mint a duplicate.
5. TON DNA Store v3 auto-registers each effective context hash on first use and increments its DNA reference count; the client/API verify the same canonical hash against Supabase's full context source.
6. Retained Lab bootstrap and context relinking complete unminted ownership restoration before server mutations, so changing context or minting does not depend on stale `canManage` fields from an earlier session. Garden placement also falls through to retained-node reconciliation when a stale UUID points at different keyless DNA, preserving the old row and assigning the local flower a fresh canonical id.
7. Each genotype-local `contextLibrary` preserves its first attached source as `isDefault`; later attached or imported contexts remain removable only when another local option exists. This client-side metadata is for picker safety and does not alter canonical server context identity or inheritance.

### Garden
1. Navigation from Lab to Garden snapshots the selected renderer's already-relaxed positions, colors, and triangle indices.
2. `/api/lineages` validates and stores biological state/topology plus the user-scoped Garden layout, never relaxed coordinates. Garden/Lab use a matching local coordinate cache when available or relax the server topology and populate that cache otherwise.
3. Garden has no archive or lineage-deletion UI. Removing a placed flower calls `resetGardenPlacement`, clears its slot and pending output, and restores its Garden-current specimen to age zero while retaining the lineage and target specimen.

### Garden Flower Lifecycle and Geometry Cache

```text
Retained Lab flower
  node id
  target biological specimen
  optional retained target relaxation/baked mesh in IndexedDB
          |
          | place / bakeSelected()
          v
ensurePersisted(node.id)
  - claim/reconcile retained ownership key
  - follow any server UUID replacement
          |
          v
saveGarden(nodeId, specimen without bakedMesh)
  |
  +--> Supabase users/{userId}/garden/{nodeId}
  |      nodeId, slotIndex, protection
  |      current biological specimen
  |      target biological specimen
  |      age, lastGrowthAt, pending pollen/seeds
  |      no relaxed coordinates
  |
  +--> Browser cache
         IndexedDB:
           retained target specimen + relaxation nodes
           Garden-current specimen + relaxation nodes
         localStorage:
           compact Garden metadata
           baked mesh warm starts

Garden render load
  |
  +-- matching local baked mesh exists?
  |      |
  |      +-- yes -> draw immediately
  |               use server biology as authority
  |
  +-- no -> hydrate server biological topology
           run specimenRelaxationWorker
           cache relaxation + baked mesh locally
           do not grow or charge capacity

Elapsed passive growth
  |
  v
gardenGrowthWorker
  - hydrate current biological specimen
  - run deterministic Flower.grow() for elapsed minutes
  - count pollen/seeds by monotonic ids
  - relax completed topology locally
  |
  +--> IndexedDB current specimen/cache
  |
  +--> periodic saveGardenCheckpoint()
         server stores biology + age + output only

Open in Lab
  |
  +-- hot session flower exists -> select it
  |
  +-- cached retained target mesh matches target age/topology
  |      -> warm start Lab renderer
  |
  +-- otherwise load canonical node/context and relax from biology

Remove from Garden
  |
  v
resetGardenPlacement()
  - clear slot
  - reset Garden-current biology/output to age zero
  - keep lineage node and retained Lab target
  - local current mesh cache may be discarded
```

```text
Geometry authority boundary

Supabase:
  biology/topology/chemistry/reproduction/age/output/slots

IndexedDB:
  full local specimens
  cell-id relaxation coordinates
  retained-target cache
  Garden-current cache

localStorage:
  compact Garden mirror
  baked mesh warm starts

Renderer:
  may display cached geometry immediately
  must not make geometry the server truth
  must replace or rebuild cache when topology signature/age does not match
```

### Commerce
1. Fixed-price TON actions use the generated wrapper and environment-selected v2 address.
2. Supabase Postgres market projections add access counts, bids, contexts, filters, and graph scope.
3. Coin-auction settlement grants non-exclusive access; TON purchase confirmation records ownership-derived access.

## Related Components
- `../../api/README.md`
- `../components/lab/README.md`
- `../components/market/README.md`
- `../components/social/README.md`
- `../contracts/README.md`
