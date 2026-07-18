# State Management Component

## Scope
Pinia stores bridge authenticated MVP state, retained lineage/context data, the biological simulation, and TON. Server-owned progression is never replaced with local sample values.

## Stores

### Main Store (`index.js`)
- Owns authentication readiness plus the returned revisioned `UserSnapshot`: Telegram id/name/username/photo, monotonic `stateRevision`, license, coins, pollen, growth energy/reset, seeds/reset, referral progress, tasks, unread notifications, and pollen league. `applySnapshot()` first separates session-only metadata, then requires the core object and its nested records to match the exact complete schema; unknown legacy fields cannot leak into Pinia or equal-revision comparison. It accepts only a snapshot whose revision is at least as new and not contradictory at the same revision, so partial or out-of-order action responses cannot reset resources or rewards. Semantic validation also enforces shared economy, progression, and wallet-identity invariants. The referral share URL and acquired-node id list returned by session sync are stored separately because later economy responses do not reload those collections; replacing the core snapshot therefore cannot erase them. Lineage attachment/acquisition responses apply their complete user snapshot and append an explicitly returned acquired node id without re-querying the collection. The store also observes the highest Garden `placementRevision` returned by any lineage action, allowing deletion or tip-transfer responses outside the Garden view to invalidate older listings without coupling components together. Legacy `premium` and `points` fields are consumed once by server normalization and are not emitted in the current contract. The Vite development server uses a local development snapshot when Telegram launch data is absent so the browser mock workflow can render the app; its versioned `localStorage` record restores user resources, tasks, immutable contexts/genotypes, user lineage/context objects, exact chain compositions, Garden metadata/slots, and pending reservations after reload. Its lineage adapter applies the same workspace-only ownership contract, exact composition minting, v4 context serialization, thumbnail digest/CID checks, acquisition copies, and revision replacement boundary as production. Large specimen geometry remains in the existing browser-local specimen/mesh stores. Deployed builds never use this fallback.
- `syncData()` reads the signed credential with the installed SDK's `retrieveRawInitData()` API and accepts a referral from either `tgWebAppStartParam` or the `?ref=` query emitted by the bot's `/start` Play button, then authenticates deployed builds and replaces the snapshot. Parsed `tgWebAppData` is never substituted for the raw HMAC-bearing query string. Server sync advances the revision when rollover or verified Telegram fields change user-visible snapshot content. Authentication loss and identity changes clear account-scoped acquired-node/referral/Garden-revision metadata, leaderboard pages, notifications, hydrated lineage/Garden state, and pending local workers. Epochs and read revisions prevent prior-account responses from repopulating the new session. In Vite development without `initData`, `syncData()` installs the local development snapshot instead of showing the Telegram authentication gate.
- Failed requests normalize both Edenica's `{ error, message }` payloads and Vercel's nested `{ error: { code, message } }` payloads before exposing a user-facing error; objects are never coerced to `[object Object]`.
- Leaderboard state contains the current league/page and highlighted league top five; failures produce explicit unavailable/authentication states.

### UI Store (`uiStore.js`)
- Owns chemical modal state, short-lived status messages, renderer physics status, and restart intent.
- User-facing async failures and confirmations use the global status line rather than alerts or console-only output.

### Flower Store (`flowerStore.js`)
- Creates simulation `Flower` instances from genotype plus the resolved serialized environment context.
- New environments come from the versioned sparse-inventory generator rather than equal high-amount random molecules. The store preserves exact fractional quantities and consumes every persisted replay field: version selects the envelope contract, while mode/rate configure environmental supply. Generator inventory/speciation diagnostics are not persisted as runtime semantics.
- Owns mutation/context/new-lineage controls and the active genotype used by the renderer.
- TON network, RPC, DNA Store v4 address, IPFS gateway, and manifest URL come from environment variables. The configured contract may use raw or friendly syntax internally, but transaction messages always send its parsed TEP-2 user-friendly form (including the test-only flag on testnet) because wallet message destinations do not accept raw `workchain:hex` addresses consistently.
- Exposes one immutable TON connection projection for the configured contract/network. Chain/Market controls consume its missing-wallet, unconfigured-contract, wrong-network, invalid-address, and ready states; transaction execution reuses the same projection before parsing/sending.
- Uses generated v4 ABI helpers for deploy, exact mint-value quotes, price, sale, buy, canonical context reads, and storage usage; no contract payload is hand-coded.
- Before opening a mint wallet prompt, pins the exact composition thumbnail, round-trips the generated payload, verifies live protocol v4, resolves every referenced parent, and checks whether the canonical context serialization must be supplied on first use. Stale database ancestry, mismatched chemistry/thumbnail data, or a wrong contract environment therefore fails with a specific app error instead of reaching the native wallet SDK. The app validates the connected account chain locally but omits TonConnect's redundant optional `network` and `from` request hints for Tonkeeper Android compatibility. Transactions use the current official UI/SDK client through `src/tonconnect/`.

### Lineage Store (`lineageStore.js`)
- Stores retained nodes by id and a selected cursor. Selecting an ancestor never deletes descendants; mutation creates a child branch.
- Tracks the displayed branch tip separately from the selected cursor. Selecting an ancestor changes only the active flower; the generation strip continues through the retained descendants on that branch. Selecting a node outside that branch moves the displayed tip to that node.
- Root, child, and context changes update local Lab state immediately with client UUIDs. A serialized background queue persists immutable genotype/context records and matching user-owned workspace objects in parent-before-child order; nodes expose pending/synced/error state, and minting waits for queued persistence. Existing canonical records are accepted only when their immutable identity matches.
- Each retained node keeps a local `contextLibrary` for presentation, while its server lineage object owns explicit/inherited context links and one selected context. New chemistry is content-addressed and becomes another immutable context object; selection updates only the relation. Preview state is keyed by selected context because one genotype can form several compositions.
- Roots link a canonical context. Children inherit an explicit parent link unless another owned context is selected. Acquired lineage/context objects may seed new local branches and alternative compositions without modifying their chain source.
- Persists contexts/nodes and workspace relations through `/api/lineages`, queries bounded graph scopes, and orchestrates resumable root-to-selected TON minting one generation at a time. Every mutation is authorized by matching authenticated lineage/context objects; creator/minter fields and Garden/browser state cannot bypass that boundary.
- Mint preflight walks only the selected unlinked continuation and stops at an already chain-linked exact composition. It pins every composition preview before TonConnect, returns verified canonical context bytes plus digest/CID, and records those exact values with the bounded next-DNA marker. Cancellation clears the marker; uncertain submission recovery accepts only the matching owner, genotype, ancestry, context, and thumbnail digest.
- Exposes persistence flushing for Garden baking and rejects context or mint operations when the normalized workspace-derived permission is unavailable. `ensurePersisted(nodeId)` recursively creates missing immutable ancestors and their owned context/link objects before operations that require canonical server lineage.
- Bootstraps an enumerable user-scoped IndexedDB lineage/specimen catalog before the network request, then merges canonical server metadata into it. A listing failure cannot empty locally retained lineages. The active session keeps hydrated flowers hot by node id; compact selection metadata alone uses `localStorage`.
- IndexedDB and worker boundaries receive JSON-plain specimen records. Snapshots attached to Pinia become Vue proxies and must be deproxied before `IDBObjectStore.put()` or `Worker.postMessage()`; proxy objects are never passed to the structured-clone algorithm.
- Active device persistence uses the `edenica:` localStorage namespace and the `edenica-specimens` IndexedDB database. On first access, migration adapters copy missing pre-rebrand values without overwriting current Edenica state, remove migrated legacy keys, and delete the old specimen database only after every record has been copied.

### Garden Store (`gardenStore.js`)
- A placed active flower owns a Garden growth state separate from its retained Lab target: current coordinate-free biological snapshot/age, target snapshot/age, minute timestamp, optimistic revision, and pending pollen/seed yields. Unplaced flowers pause. Existing pre-growth records migrate as already at target.
- Every accepted placed record is passed through the same idempotent growth initializer, including records that receive a slot by lineage-tip inheritance or arrive from an earlier interrupted save. Initialization is not exclusive to manual placement, so a placed `growthInitialized: false` record cannot remain outside elapsed growth. Age-zero/pre-surface biology renders a small seed marker and never borrows the retained Lab target mesh; each later surface mesh must come from that exact Garden-current age.
- A dedicated worker executes elapsed deterministic growth steps, counts actual pollen/seed creation from monotonic simulation ids, and locally relaxes each completed batch. IndexedDB receives the resulting current snapshot; the server checkpoints every ten accumulated steps plus collection, backgrounding, exit, and target completion. Revision conflicts discard incompatible speculative snapshots and reload the canonical record.
- Collection is an idempotent server economy action. Confirmed on-chain flowers increment the persistent pollen balance; local flowers expose `Mint to activate` and never accumulate a retroactive pollen backlog. Biological seeds reduce the existing daily mutation `used` count only to zero, with overflow left pending on the flower.
- Loads server biological/topology records plus server-owned slot assignments, spot count, and price; purchasing and placement are separate, so unplaced flowers remain available. A successful listing replaces cached capacity. The API repairs `gardenState.spotCount` from the retained normalized user count and assigned slots, and purchase writes both records, so older staging purchases remain placeable without trusting browser state. Price fallbacks derive from the shared economy contract.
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
- The browser cache has separate retained-target and Garden-current mesh keys. Cache v2 invalidates entries written by the former target-as-current fallback. Current Garden relaxation never calls lineage specimen persistence, and Lab restoration accepts only the target cache; incompatible or missing entries fall back to relaxing the corresponding biological topology.
- The Garden worker boundary JSON-clones biological snapshots before `postMessage()` and awaits every asynchronous `Flower.grow()` step. Worker failures are isolated per flower so one malformed specimen cannot stop elapsed growth for the remaining Garden.
- Cache writes distinguish a retained target mesh from a Garden-current mesh explicitly. Opening a partially grown Garden flower can warm the Lab only from an age-matching retained target and must never promote the current Garden mesh into the target cache.

### Local Subtree Deletion
- The selected owned lineage object can request an authoritative descendant preview and delete its complete local workspace subtree (bounded to 200 nodes so lineage-object plus Garden deletes remain within one transaction). Deletion removes only that account's objects/links and local caches; immutable chain sources and other users' objects are never deleted.
- Before previewing retained Garden-backed lineages, the lineage store flushes queued writes and persists locally known unminted descendants so the server preview cannot omit an offline child. The Garden store then forgets every deleted id from its local metadata mirror; a later server merge cannot resurrect the removed branch.
- An owned contextless lineage whose persistence failed before node creation has no authoritative server subtree to preview. Its complete contextless local subtree is previewed and deleted locally after the same ownership/minted checks, so missing chemistry never makes an invalid local genotype impossible to remove.

### Market Store (`marketStore.js`)
- Owns grid/graph filters and pagination, fixed-price TON actions, app-coin auctions, and market loading/error state.
- Confirms changed TON ownership before requesting acquired lineage/context workspace objects.
- Consumes chain-backed market ids and TON-parent graph scopes. Supabase lineage/context/preview data enriches a chain entry but is not required for it to appear.

### Preview Store (`previewStore.js`)
- Serializes one thumbnail capture/upload per exact `(nodeId, contextId)` composition. Every session installs the captured WebP as an immediate object URL, then production replaces it with the authenticated server URL after upload; object URLs are revoked when replaced.
- Before minting, the API pins the stored exact bytes to IPFS and returns their deterministic CIDv1/raw/sha2-256 identity and digest. Signed private Supabase URLs and gateway URLs are response-only; minted records persist the digest/CID metadata and can rebuild a gateway URL without Supabase.

### Chemical Store (`chemicalStore.js`)
- Keeps session-only named contexts using complete serialized molecule graphs and display statistics. The Chemistry designer labels them as volatile session data and does not imply cross-session persistence.
- Server persistence canonicalizes context sources into content-addressed records used by lineage inheritance.

### Generated DNA Store (`DnaStore_DnaStore.ts`)
- Generated from the sibling `edenica-contract` checkout's `contracts/dna_store.tact` (`edenica-store` package).
- Exposes DNA Store v4 types, message serializers, getters, and contract wrapper; it must be regenerated after ABI changes.

## Key Workflows

### State Tiers
- Pinia is the live session graph: hydrated `Flower` instances, selected/displayed lineage cursors, mutation draft, active chemistry, Garden mirror, and server resource snapshot. UI actions update this tier first where safe.
- IndexedDB is durable device-local simulation/cache state: retained target biological specimens, Garden-current specimens, relaxed/baked coordinates, and lineage ownership capabilities. It is not the authority for economy, copy access, canonical lineage identity, or TON attachment.
- `localStorage` holds only compact device/session metadata such as selected lineage id, displayed branch tip, Garden layout/cache keys, and the development-only Telegram mock snapshot. Production identity and durable cross-device state never originate there.
- Supabase through `/api/*` is authoritative for Telegram user/economy state, unminted workspace objects and links, per-user Garden state, coordinate-free biological checkpoints, and replaceable chain projections. TON is authoritative for minted DNA, ancestry, canonical serialized contexts, thumbnail digests, prices, and current wallet ownership; IPFS is the durable source of minted thumbnail bytes.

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
  TON DNA id + context id + thumbnail digest/CID
```

`lineageOwnership()` grants app actions only when both matching user-scoped objects exist. Local and acquired objects can be composed, branched, placed, deleted from that workspace, and minted when the selected exact composition lacks a chain link. TON wallet ownership separately controls transfer/listing/buy actions. Creator/minter fields are provenance only; Garden rows are placement state only.

### Lineage Lifecycle

```text
create/branch in Lab
  -> create immutable genotype + owned lineage/context objects
  -> persist parent-first and validate immutable identity
  -> select an explicit or inherited context link
  -> capture exact 128x128 WebP for (nodeId, contextId)
  -> prepareMint stops at the nearest exact chain-linked composition
  -> server pins preview and verifies canonical context bytes/hash
  -> TonConnect submits the generated v4 DeployDna payload
  -> attachment verifies owner, genotype, ancestry, context, and digest
  -> workspace receives an exact chain link; source app objects remain
```

### Simulation and Resources
1. Main store syncs actual rolling growth and daily seed state.
2. A grow action starts renderer growth in parallel with its server capacity reservation, records both outcomes even if either fails, and settles every successful reservation with the actual cell count (or zero after failed local growth) before unlocking Lab actions. The commit uses a reservation-derived idempotency key so retrying a lost response cannot double-charge. If interruption loses that client settlement path, refill closes the current-window reservation as fully consumed and includes it in the displayed/server price before resetting capacity. The server remains authoritative for totals.
3. Mutation preview is local; Keep consumes a server seed before persisting the child lineage node.
4. Lab and Garden controls use the shared finite action projections. Connection, in-flight work, selected object, and resource requirements resolve to one stable state before a handler can run.

### Context-aware Lineage
1. A new orphan root persists the current context as an override.
2. A normal mutation receives an inherited context link; an explicit chemistry selection changes only the user-owned link/selection relation and never mutates the genotype or context object.
3. A flower is always recreated using the selected node's resolved context source.
4. Minting resumes from the first unminted selected-path node and records each confirmed TON DNA id before minting its child. Any server reconciliation that replaces a retained stale UUID is applied back into the in-flight mint path; subsequent descendant saves persist the rewritten parent ids, and preflight proves each retained unminted ancestor with its local private capability before recovery, pending markers, attachment, or task recording use the id. The wallet chain and connected address must match before a TonConnect request is created. The request uses the minimal compatible shape (`validUntil` plus messages) and omits optional `network` and `from`; chain validation uses the connected account's TonConnect string `CHAIN` value before submission, and the SDK supplies the connected account as sender. The client records a bounded recovery marker before opening the wallet and clears it if signing is cancelled. After TonConnect returns a signed BOC, the client first confirms that wallet message on-chain and then waits for the matching DNA; a missing broadcast, a bounced wallet transaction, and a delayed contract-index confirmation are reported separately. Only a marked uncertain transaction scans TON, and only from its recorded next-DNA boundary. Recovery/attachment accepts equivalent canonical genotype encodings but requires the exact owner, effective/override context, complete parent set, and primary parent; retrying a late successful transaction therefore does not mint a duplicate.
5. TON DNA Store v4 stores the exact canonical serialized context on first use of its hash and increments its DNA reference count thereafter. The client/API supply the serialization only when absent, verify every hash, and can rebuild a missing Supabase context projection from the chain getter.
6. Retained Lab bootstrap hydrates explicit lineage/context workspace objects before server mutations, so changing context or minting never depends on creator/minter metadata or stale projected capability fields.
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
