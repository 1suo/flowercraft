# State Management Component

## Scope
Pinia stores bridge authenticated MVP state, retained lineage/context data, the biological simulation, and TON. Server-owned progression is never replaced with local sample values.

## Stores

### Main Store (`index.js`)
- Owns authentication readiness plus the returned revisioned `UserSnapshot`: Telegram id/name/username/photo, monotonic `stateRevision`, license, coins, pollen, growth energy/reset, seeds/reset, referral progress, versioned launch tasks/onboarding, unread notifications, and pollen league. `applySnapshot()` first separates session-only metadata, then requires the core object and its nested records to match the exact complete schema; unknown legacy fields cannot leak into Pinia or equal-revision comparison. It accepts only a snapshot whose revision is at least as new and not contradictory at the same revision, so partial or out-of-order action responses cannot reset resources or rewards. Semantic validation also enforces shared economy, progression, onboarding, and wallet-identity invariants. The referral share URL, bounded direct-invite summaries, and acquired-node id list returned by session sync are stored separately because later economy responses do not reload those collections; replacing the core snapshot therefore cannot erase them. Lineage attachment/acquisition responses apply their complete user snapshot and append an explicitly returned acquired node id without re-querying the collection. The store also observes the highest Garden `placementRevision` returned by any lineage action, allowing deletion or tip-transfer responses outside the Garden view to invalidate older listings without coupling components together. Legacy `premium`, `points`, and numeric task indexes are consumed once by normalization and are not emitted in the current contract. The Vite development server uses a local development snapshot when Telegram launch data is absent so the browser mock workflow can render the app; its versioned `localStorage` record restores user resources, claimed task ids/progress, onboarding, immutable contexts/genotypes, user lineage/context objects, exact chain compositions, Garden metadata/slots, pending reservations, and mutation replay events across reloads. Its lineage adapter mirrors workspace ownership, exact-composition, canonical-context, atomic mutation, thumbnail, acquisition-copy, and revision boundaries for local UI testing, but the development session cannot obtain a server wallet proof and therefore cannot perform a real mint. Large specimen geometry remains in the existing browser-local specimen/mesh stores. Deployed builds never use this fallback.
- `syncData()` reads the signed credential with the installed SDK's `retrieveRawInitData()` API and accepts a referral from either `tgWebAppStartParam` or the `?ref=` query emitted by the bot's `/start` Play button, then authenticates deployed builds and replaces the snapshot. `refreshSession()` reuses the accepted credential and sync revision gate without entering authentication loading/error state or clearing a valid session on failure; Tasks and Invites call it when mounted. Parsed `tgWebAppData` is never substituted for the raw HMAC-bearing query string. Server sync advances the revision when rollover or verified Telegram fields change user-visible snapshot content. Authentication loss and identity changes clear account-scoped acquired-node/referral/Garden-revision metadata, leaderboard pages, notifications, hydrated lineage/Garden state, and pending local workers. Epochs and read revisions prevent prior-account responses from repopulating the new session. In Vite development without `initData`, `syncData()` installs the local development snapshot instead of showing the Telegram authentication gate.
- Owns the Telegram-scoped proved-wallet session used by API requests. It requests a one-time challenge, submits the TonConnect proof, restores or revokes the resulting session, and adds `x-edenica-wallet-session` automatically. Only non-secret proof metadata is reactive; the raw token remains closure-local and is persisted under the current Telegram id so an account switch cannot reuse it. Each tab retains the token it actually accepted, validates it with the server immediately before protected actions, and conditionally updates/removes shared storage only when it still contains that exact token; stale verify/restore/revoke completions and other-wallet tabs cannot clear a newer in-memory session.
- Failed requests normalize both Edenica's `{ error, message }` payloads and Vercel's nested `{ error: { code, message } }` payloads before exposing a user-facing error; objects are never coerced to `[object Object]`.
- Leaderboard state contains the current league/page and highlighted league top five; failures produce explicit unavailable/authentication states.

### UI Store (`uiStore.js`)
- Owns chemical modal state, short-lived status messages, renderer physics status, and restart intent.
- User-facing async failures and confirmations use the global status line rather than alerts or console-only output.

### Flower Store (`flowerStore.js`)
- Creates simulation `Flower` instances from genotype plus the resolved serialized environment context.
- New environments come from the versioned sparse-inventory generator rather than equal high-amount random molecules. The store preserves exact fractional quantities and consumes every persisted replay field: version selects the envelope contract, while mode/rate configure environmental supply. Generator inventory/speciation diagnostics are not persisted as runtime semantics.
- `flowerStore.js` manages breeding controls (`mutationAutoGrowAge = 24`, `mutationStride`: `'refine' | 'explore' | 'wild'`, `lockShape`, `lockColor`, `secondaryParentNodeId`, `activeFormSummary`), validates/clamps mutated `fc-context-3` child environments within the 64-atom matter budget (`validateContextChemistry`), offloads `screenDiverseMutationBatch()` to `phenotypeSelectionWorker.js` (`cancelMutationSelection` terminates superseded runs), hydrates all candidates + parent with pre-grown V2 `previewSpecimenSnapshot` + `traitBadges` / `noveltyPercent` / `formLabel`, passes `secondaryParentNodeId` to `lineageStore.commitMutationCandidate`, and supports `{ streamUpdates: false }` batch growth.
- `lineageStore.js` checks `isCurrentSpecimenVersion` (`morphogenesisVersion >= 2`) during bootstrap/hydration and clears stale pre-V2 IndexedDB specimens automatically so users regrow V2 flowers without deleting nodes or genotypes.
- `gardenStore.js` separates non-destructive Vault `pausePlacement(item)` (`setGardenSlot(slotIndex, null)`) from destructive `resetGardenPlacement()`, while `index.js` and `devSession.js` hydrate recurring `dailyQuests`, `bankedPollen` (capped at `250`, unlocked on TON attach/recover), `claimDailyQuest(questId)`, and `purchaseStarsProduct(productId)`.
- TON network, RPC, DNA Store v5 address, optional legacy IPFS gateway, and manifest URL come from environment variables. The configured contract may use raw or friendly syntax internally, but transaction messages always send its parsed TEP-2 user-friendly form (including the test-only flag on testnet) because wallet message destinations do not accept raw `workchain:hex` addresses consistently.
- Exposes one immutable TON connection projection for the configured contract/network. Chain/Market controls consume its missing-wallet, unconfigured-contract, wrong-network, invalid-address, and ready states; transaction execution reuses the same projection before parsing/sending.
- Uses generated v5 ABI helpers for deploy, exact mint-value quotes, stable-node/composition lookups, price, sale, buy, canonical context reads, and storage usage; no contract payload is hand-coded.
- Contract getters use the shared TON RPC gate when no browser RPC key is configured. The pre-wallet sequence is serialized above the anonymous provider limit and boundedly retries 429 responses; post-submit polling retains its existing confirmation cadence. The server RPC key is never copied into browser configuration.
- Mint orchestration publishes the exact composition thumbnail before calling this store. The store round-trips the generated payload, verifies live protocol v5, maps the UUID v4 node id to its exact unsigned 128-bit chain identity, enforces the 16,000-byte application genotype limit, and checks the contract's unique `(nodeId, contextHash)` index. A first composition supplies and validates the node's complete genotype/ancestry; a later context must match and reuse the registered node. The store also resolves parent effective contexts and supplies canonical context serialization only on first use. Stale database ancestry, mismatched chemistry/thumbnail data, mixed inherited parent contexts, a duplicate composition, or a wrong contract environment therefore fails with a specific app error instead of reaching the native wallet SDK. The app validates the connected account chain locally but omits TonConnect's redundant optional `network` and `from` request hints for Tonkeeper Android compatibility. Transactions use the current official UI/SDK client through `src/tonconnect/`.

### Lineage Store (`lineageStore.js`)
- Stores retained nodes by id and a selected cursor. Selecting an ancestor never deletes descendants; mutation creates a child branch.
- Tracks the displayed branch tip separately from the selected cursor. Selecting an ancestor changes only the active flower; the generation strip continues through the retained descendants on that branch. Selecting a node outside that branch moves the displayed tip to that node.
- Root, child, and context changes update local Lab state immediately with client UUIDs. A serialized background queue persists immutable genotype/context records and matching user-owned workspace objects in parent-before-child order; roots, relinks, and retained-node retries materialize the exact selected context object before saving a node that references it. A 64-hex content id is identity only, never evidence that the user-scoped context object exists. Failed queue operations remain retryable, nodes expose pending/synced/error state, and minting waits for persistence. Existing canonical records are accepted only when their immutable identity matches.
- Each retained node keeps a local `contextLibrary` for presentation, while its server lineage object owns explicit/inherited context links and one selected context. New chemistry is content-addressed and becomes another immutable context object; selection updates only the relation. Preview state is keyed by selected context because one genotype can form several compositions.
- Roots link a canonical context explicitly. Children receive an inherited link to the primary parent's selected context unless another owned context is selected explicitly. Acquired lineage/context objects may seed new local branches and alternative compositions without modifying their chain source.
- Persists contexts/nodes and workspace relations through `/api/lineages`, queries bounded graph scopes, and orchestrates resumable root-to-selected TON minting one generation at a time. Mutation selection calls `commitMutationCandidate` with stable request, batch, candidate, and node ids; the response stores the returned child immediately and applies the complete user snapshot before the next batch is derived from that child. Every mutation is authorized by matching authenticated lineage/context objects; creator/minter fields and Garden/browser state cannot bypass that boundary.
- Mint preflight walks only the selected unlinked continuation and stops at an already chain-linked exact composition. It publishes every composition preview before TonConnect, returns verified canonical context bytes plus the thumbnail digest, and records those values with a unique marker id, the exact parent DNA set, Telegram-scoped proved wallet, and server-issued transaction deadline. Legacy markers may retain an optional CID, but provider metadata is excluded from new marker identity. The wallet request must reuse that exact `validUntil`. Only a definitive wallet rejection clears the exact current marker immediately; transport or confirmation uncertainty retains it while recovery queries the unique composition index. If the getter remains empty after the deadline plus the finality margin, a transactionally revalidated exact marker may expire so the user can retry. Pre-versioned markers without ancestry fields recover against the actual entry ancestry or expire unchanged instead of blocking descendants forever. Recovery accepts only the matching owner, stable node id, genotype, ancestry, context, and thumbnail digest.
- Exposes persistence flushing for Garden baking and rejects context or mint operations when the normalized workspace-derived permission is unavailable. `ensurePersisted(nodeId)` recursively creates missing immutable ancestors and their owned context/link objects before operations that require canonical server lineage.
- Bootstraps an enumerable user-scoped IndexedDB lineage/specimen catalog before the network request, then merges canonical server metadata into it. A listing failure cannot empty locally retained lineages. The active session keeps hydrated flowers hot by node id; compact selection metadata alone uses `localStorage`.
- IndexedDB and worker boundaries receive JSON-plain specimen records. Snapshots attached to Pinia become Vue proxies and must be deproxied before `IDBObjectStore.put()` or `Worker.postMessage()`; proxy objects are never passed to the structured-clone algorithm.
- Active device persistence uses the `edenica:` localStorage namespace and the `edenica-specimens` IndexedDB database. On first access, migration adapters copy missing pre-rebrand values without overwriting current Edenica state, remove migrated legacy keys, and delete the old specimen database only after every record has been copied.

### Garden Store (`gardenStore.js`)
- A placed active flower owns a Garden growth state separate from its retained Lab target: current coordinate-free biological snapshot/age, target snapshot/age, minute timestamp, optimistic revision, and pending pollen/seed yields. Unplaced flowers pause. Existing pre-growth records migrate as already at target.
- Every accepted placed record is passed through the same idempotent growth initializer, including records that receive a slot by lineage-tip inheritance or arrive from an earlier interrupted save. Initialization is not exclusive to manual placement, so a placed `growthInitialized: false` record cannot remain outside elapsed growth. Age-zero/pre-surface biology renders a small seed marker and never borrows the retained Lab target mesh; each later surface mesh must come from that exact Garden-current age.
- A dedicated worker executes elapsed deterministic growth steps, counts actual pollen/seed creation from monotonic simulation ids, and locally relaxes each completed batch. IndexedDB receives the resulting current snapshot; the server checkpoints every ten accumulated steps plus collection, backgrounding, exit, and target completion. Revision conflicts discard incompatible speculative snapshots and reload the canonical record.
- Collection is an idempotent server economy action. Confirmed on-chain flowers increment the persistent pollen balance; local flowers expose `Mint to activate` and never accumulate a retroactive pollen backlog. Biological seeds reduce the existing daily mutation `used` count only to zero, with overflow left pending on the flower.
- Loads server biological/topology records plus server-owned slot assignments, spot count, and price; purchasing and placement are separate, so unplaced flowers remain available. A successful listing replaces cached capacity. The API repairs `gardenState.spotCount` from the retained normalized user count and assigned slots, and purchase writes both records, so older staging purchases remain placeable without trusting browser state. Legacy Garden rows without `contextId` resolve the retained composition from the canonical lineage node before ownership filtering; every ownership-verified identity mismatch is persisted even when no geometry cleanup is needed, and removal repeats that resolution for cached listings. Price fallbacks derive from the shared economy contract.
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
- The browser cache has separate retained-target and Garden-current mesh keys. Cache v2 invalidates entries written by the former target-as-current fallback. Current Garden relaxation never calls lineage specimen persistence, and Lab restoration accepts only the target cache; incompatible or missing entries fall back to relaxing the corresponding biological topology. Removing a Garden placement does not require a local Garden-current biological snapshot; when the browser cannot derive an age-zero reset specimen it calls the API without one and accepts the server-derived reset or cleared current state.
- The Garden worker boundary JSON-clones biological snapshots before `postMessage()` and awaits every asynchronous `Flower.grow()` step. Worker failures are isolated per flower so one malformed specimen cannot stop elapsed growth for the remaining Garden.
- Cache writes distinguish a retained target mesh from a Garden-current mesh explicitly. Opening a partially grown Garden flower can warm the Lab only from an age-matching retained target and must never promote the current Garden mesh into the target cache.

### Workspace Subtree Deletion
- The selected owned lineage object can request an authoritative descendant preview and delete its complete local workspace subtree (bounded to 200 nodes so lineage-object plus Garden deletes remain within one transaction). Deletion removes only that account's objects/links and local caches; immutable chain sources and other users' objects are never deleted. It is a workspace-object action and remains available for a deletable node even when its selected/effective context is missing or stale.
- Before previewing retained Garden-backed lineages, the lineage store flushes queued writes and best-effort persists locally known unminted descendants so the server preview includes every saveable child. A descendant that cannot be persisted because its local context is missing or invalid is still included in the deletion preview as a local workspace record, and confirmation removes it from Pinia/IndexedDB without blocking on context repair. The Garden store then forgets every deleted id from its local metadata mirror; a later server merge cannot resurrect the removed branch.
- Minted and acquired app copies remain deletable from the authenticated workspace because deletion does not alter TON. A subtree containing an unresolved mint marker is blocked until confirmation recovery completes, preventing deletion of the only local record that can safely identify an uncertain wallet submission.

### Market Store (`marketStore.js`)
- Owns grid/graph filters and pagination, fixed-price TON actions, app-coin auctions, and market loading/error state.
- Confirms changed TON ownership before requesting acquired lineage/context workspace objects.
- Consumes chain-backed market ids and TON-parent graph scopes. Supabase lineage/context/preview data enriches a chain entry but is not required for it to appear.
- Tracks bounded catalog-recovery progress separately from ordinary pagination. While completed chain identities advance, it replaces canonical page one after a short delay and schedules the next bounded request; completion, a stall, error, reset, account change, or unmount cancels continuation. This prevents stale first-page order and false empty states during cold projection recovery.

### Preview Store (`previewStore.js`)
- Serializes one thumbnail capture/upload per exact `(nodeId, contextId)` composition and exposes exact composition lookup. Every session installs the captured WebP as an immediate object URL and keeps it after upload, so the UI does not download its own bytes back from Supabase. Context changes cannot reuse another composition's image. Background captures remain best-effort, while mint and Garden placement explicitly require capture/private upload and surface the original failure.
- The API stores private captures at immutable per-composition digest paths, transactionally swaps metadata, and deletes the superseded private object. Before minting it publishes the verified bytes once to `minted-flower-previews/sha256/<digest>.webp`; stable public URLs use a one-year cache lifetime. The new mint marker binds only the digest. Verified CID metadata remains optional compatibility for old records.

### Chemical Store (`chemicalStore.js`)
- Keeps session-only named contexts using complete serialized molecule graphs and display statistics. The Chemistry designer labels them as volatile session data and does not imply cross-session persistence.
- Server persistence canonicalizes context sources into content-addressed records used by lineage inheritance.

### Generated DNA Store (`DnaStore_DnaStore.ts`)
- Generated from the sibling `edenica-contract` checkout's `contracts/dna_store.tact` (`edenica-store` package).
- Exposes DNA Store v5 types, message serializers, stable-node/composition getters, and contract wrapper; it must be regenerated after ABI changes.

## Key Workflows

### State Tiers
- Pinia is the live session graph: hydrated `Flower` instances, selected/displayed lineage cursors, mutation draft, active chemistry, Garden mirror, and server resource snapshot. UI actions update this tier first where safe.
- IndexedDB is durable device-local simulation/cache state: retained target biological specimens, Garden-current specimens, relaxed/baked coordinates, and enumerable retained-lineage snapshots. It is not ownership evidence and is not the authority for economy, copy access, canonical lineage identity, or TON attachment.
- `localStorage` holds only compact device/session metadata such as selected lineage id, displayed branch tip, Garden layout/cache keys, and the development-only Telegram mock snapshot. Production identity and durable cross-device state never originate there.
- Supabase through `/api/*` is authoritative for Telegram user/economy state, unminted workspace objects and links, per-user Garden state, coordinate-free biological checkpoints, content-addressed thumbnail bytes, and replaceable chain projections. TON is authoritative for minted DNA, ancestry, canonical serialized contexts, thumbnail digests, prices, and current wallet ownership; IPFS is an optional legacy thumbnail source.

### Ownership Model

```text
immutable global records                 authenticated user workspace

lineageNodes/{nodeId}              <--- users/{userId}/lineageObjects/{nodeId}
  genotype + ancestry                     origin: local-original | acquired-copy
                                           selectedContextId
chemicalContexts/{contextId}       <---   contextLinks[]
  canonical source + exact bytes          chainLinks[] by exact context
                                    <--- users/{userId}/contextObjects/{contextId}

chainCompositions/{nodeId~contextId}
  TON DNA id + context id + thumbnail digest + verified preview location
```

`lineageOwnership()` grants app actions only when both matching user-scoped objects exist. Local and acquired objects can be composed, branched, placed, deleted from that workspace, and minted when the selected exact composition lacks a chain link. TON wallet ownership separately controls transfer/listing/buy actions. Creator/minter fields are provenance only; Garden rows are placement state only.

### Lineage Lifecycle

```text
create/branch in Lab
  -> create immutable genotype + owned lineage/context objects
  -> persist parent-first and validate immutable identity
  -> select an explicit or inherited context link
  -> capture exact 256x256 WebP (<=32 KiB) for (nodeId, contextId)
  -> prepareMint stops at the nearest exact chain-linked composition
  -> server publishes preview at its public digest path and verifies context bytes/hash
  -> TonConnect submits the generated v5 DeployDna payload with stable node id
  -> attachment verifies proved owner, node id, genotype, ancestry, context, and digest
  -> workspace receives an exact chain link; source app objects remain
```

### Simulation and Resources
1. Main store syncs actual rolling growth and daily seed state.
2. A paid grow action first reserves all remaining server capacity as rewrite headroom. Only a successful reservation may advance local biology; the client then settles actual cells, age, and cell count (or zero after failed local growth) before unlocking Lab actions. Settlement retries three times under one reservation-derived idempotency key, so a lost response cannot double-charge or lose task metrics. If interruption loses that client settlement path, refill closes the current-window reservation as fully consumed and includes it in the displayed/server price before resetting capacity. The server remains authoritative for totals.
3. Mutation preview is local. Tapping a ready child atomically persists that child/context and consumes one server seed with accepted-generation effects; preview/specimen capture follows as best-effort local enrichment and cannot undo the accepted generation.
4. Lab and Garden controls use the shared finite action projections. Connection, in-flight work, selected object, and resource requirements resolve to one stable state before a handler can run.

### Context-aware Lineage
1. A new orphan root persists the current context as an override.
2. A normal mutation receives an inherited context link; an explicit chemistry selection changes only the user-owned link/selection relation and never mutates the genotype or context object.
3. A flower is always recreated using the selected node's resolved context source.
4. Minting resumes from the first unminted selected-path node and records each confirmed TON DNA id before minting its child. The authenticated server workspace objects, not browser capabilities or creator metadata, authorize the path. Before any protected mint API call, TonConnect must match the server-proved wallet address and chain. The transaction request uses the minimal compatible shape (`validUntil` plus messages) and omits optional `network` and `from`; the SDK supplies the connected account as sender. Immediately before the wallet opens, a serializable transaction locks the selected composition, exact parent DNA links, published preview digest, proved wallet, unique pending id, and server-issued `validUntil`. A definitive rejection clears only that exact marker; bridge, broadcast, or confirmation uncertainty retains it. Recovery uses the direct unique composition getter and accepts only the exact owner, node id, canonical genotype, effective/override context, complete parent set, primary parent, and thumbnail digest. When no composition exists after the exact deadline plus the two-minute finality margin, cancellation transactionally rechecks the complete marker and current workspace before permitting a retry, preventing both duplicate minting and stale async cleanup.
5. TON DNA Store v5 stores the exact canonical serialized context on first use of its hash and increments its DNA reference count thereafter. It separately registers each stable node's genotype and exact ancestry once, allowing other contexts without duplicating or changing that node. The client/API supply context serialization only when absent, verify every hash, and can rebuild a missing Supabase projection from chain getters.
6. Retained Lab bootstrap hydrates explicit lineage/context workspace objects before server mutations, so changing context or minting never depends on creator/minter metadata or stale projected capability fields.
7. Each genotype-local `contextLibrary` preserves its first attached source as `isDefault`; later attached or imported contexts remain removable only when another local option exists. This client-side metadata is for picker safety and does not alter canonical server context identity or inheritance.

### Garden
1. Navigation from Lab to Garden snapshots the selected renderer's already-relaxed positions, colors, and triangle indices.
2. `/api/lineages` validates and stores biological state/topology plus the user-scoped Garden layout, never relaxed coordinates. Same-composition saves raise the retained target age monotonically from transaction-fresh data while preserving current Garden biology, revision, placement, elapsed-growth cursor, and pending output. Garden/Lab use a matching local coordinate cache when available or relax the server topology and populate that cache otherwise.
3. Garden has no archive or lineage-deletion UI. Removing a placed flower calls `resetGardenPlacement`, clears its slot and pending output, and restores its Garden-current specimen to age zero while retaining the lineage and target specimen.
4. A Garden listing can finish concurrently with Lab snapshot persistence. Client reconciliation compares target ages and keeps the newest local/server target while accepting authoritative current Garden state, so an older listing cannot hide further Lab growth.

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
  - persist immutable genotype/context records
  - create authenticated workspace objects and links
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
1. Fixed-price TON actions use the generated wrapper and environment-selected v5 address. API-side ownership filtering and acquisition also require the Telegram-scoped proved-wallet session.
2. Supabase Postgres market projections add access counts, bids, contexts, filters, and graph scope.
3. Coin-auction settlement grants non-exclusive access; TON purchase confirmation records ownership-derived access. A confirmed owner can retry **Add to Lab** independently of the purchase transaction. Acquisition hydrates the server-selected composition, preserves any existing local context library, and merges the newly acquired exact context as another variant; it does not silently switch a parent context beneath inherited descendants.

## Related Components
- `../../api/README.md`
- `../components/lab/README.md`
- `../components/market/README.md`
- `../components/social/README.md`
- `../contracts/README.md`
