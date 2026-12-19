# Lineage, Genotype, and Chemical Context Contract

## Status

This document defines the target product contract. `MUST`, `MUST NOT`, and `MAY` are normative. An implementation that contradicts these rules is incomplete or defective.

## Core Model

1. Every genotype or chemical context shown in a user's Lab, phylogenetic tree, or Garden MUST be owned by that Telegram account. Global Market/catalog results are not owned until acquired.
2. A locally created genotype or context is an original user-owned app object, not a copy.
3. Genotypes and chemical contexts are immutable. Mutation, crossover, or chemical editing creates a new object with a new identity; it never rewrites an existing object.
4. In the application, a flower composition is identified exactly by `(nodeId, contextId)`: one immutable genotype node and one selected immutable chemical context. The genotype, context, and lineage ancestry remain immutable; links and selection between them are separate relations.
5. Visibility inside the user workspace is sufficient app-ownership evidence. Workspace actions MUST NOT reject an object because its creator, minter, or current chain owner is different.
6. Ownership is assigned when a local draft is created, not when it is later persisted.

## Object Terminology

- **Local original:** An immutable genotype or context first created in the user's app workspace.
- **Acquired app copy:** An immutable app object materialized for the user from an existing chain object or acquired lineage access.
- **Chain copy:** An immutable TON object created by minting a selected app genotype/context composition.
- **Link:** A mutable user-owned relation between immutable objects. Context selection, inheritance, chain provenance, and Garden placement are links or state records, not mutations of genotype/context objects.

## Ownership Authorities

| Object | Owner | Allowed operations |
| --- | --- | --- |
| New-lineage draft | Telegram account | Select referenced context, keep, replace, or discard draft contents |
| Local genotype original | Telegram account | Link/select contexts, branch, place, delete, or mint |
| Local context original | Telegram account | Link, unlink, delete when unused, or mint when supported |
| Acquired genotype/context copy | Telegram account | Link/select, branch, place, delete locally, or use in a mintable composition |
| Garden placement and growth state | Telegram account | Place, remove, resume, and collect |
| TON DNA asset | Current wallet | Chain transfer, sale, and other chain-owner actions |
| Canonical chain projection | No mutable app owner | Shared immutable genotype/context/ancestry reference |

Creator and minter fields are provenance. They MUST NOT replace ownership of app objects or current wallet ownership.

## New-Lineage Lifecycle

1. `New Lineage` MUST immediately create a user-owned draft containing a draft id, a newly created immutable genotype original, and a selected context reference.
2. The draft MAY replace its genotype or selected context reference, but replacement MUST NOT mutate any genotype or context object.
3. The user MUST be able to create a context, link an existing context, and select the draft's context before Keep.
4. `Keep` MUST persist the draft genotype as a user-owned local original and preserve the selected context link.
5. `Discard` MUST delete only the draft and MUST NOT alter the previously selected lineage or any immutable object already retained elsewhere.
6. Persistence, reload, reconciliation, or Garden placement MUST NOT remove ownership of a user-owned object.

## Genotype and Lineage Lifecycle

1. Creating a genotype produces a local original. Mutating or crossing existing genotypes produces another local original with immutable ancestry links to its parent genotype(s).
2. Existing genotype bytes and ancestry MUST NOT change after creation.
3. A child defaults to a link to its primary parent's selected context but MAY link or select another context.
4. Acquiring TON DNA MUST materialize an acquired genotype copy and an acquired context copy for the referenced chain composition.
5. Acquired copies are immutable. Their chain-origin links are preserved, while the user MAY add context links, select another context, place the resulting composition, or create new local descendants.
6. A branch from either a local original or an acquired copy creates a new user-owned local original.
7. When a branch is minted, missing intermediate lineage objects MUST be attached in ancestry order and existing chain ancestors MUST be reused.
8. Deleting an app object MUST NOT delete its chain source, another user's object, or descendants not explicitly included in the deletion.

## Chemical Context Lifecycle

1. A chemical context is an immutable, independently identified molecular graph.
2. Creating or editing chemistry produces a new local context original with a new identity/hash. It MUST NOT rewrite the source context.
3. A genotype MAY have links to many contexts and MUST identify one selected context for its active flower composition.
4. Context links MUST record whether they are explicit or inherited and, when inherited, the parent link on which they depend.
5. Selecting another linked context changes the active composition without changing either immutable object or genotype ancestry.
6. Selecting a new context for a chain-linked genotype creates a new app composition. The existing chain composition remains unchanged; the new composition has no chain link until minted or matched to an existing chain entry.
7. A context link MAY be removed only when no child still inherits through it. Dependent children MUST first be reassigned or given explicit context links.
8. A context app object MAY be deleted only after all of that user's links to it are removed. Deletion MUST NOT affect a chain object or another user's copy.
9. UI labels MUST expose concrete relation state: selected, linked, inherited from a named parent, or chain-linked. `Local` and `linked` alone are insufficient ownership descriptions.

## Minting and Acquisition

1. Any composition of a user-owned genotype object and user-owned context object MAY be minted when that exact composition has no chain link.
2. A composition that already has a chain link is already minted and MUST be presented as such rather than rejected by an ownership gate.
3. Every app `nodeId` sent to chain MUST be a UUID v4 mapped reversibly to one unsigned 128-bit value. The first composition for that id registers its immutable genotype, complete parent DNA set, and primary parent; every later composition MUST match and reuse the registered node record.
4. DNA Store MUST enforce at most one DNA entry for each `(nodeId, contextHash)` pair. Because both original and acquired app copies may create alternative compositions, the first valid chain transaction for an unminted pair claims that global pair; app preflight does not reserve it. Preflight and uncertain-transaction recovery MUST query that exact composition index instead of inferring identity from genotype or scanning historical DNA ranges.
5. Minting creates an immutable chain copy containing the stable node id, selected genotype, selected context hash, required ancestry, and exact thumbnail content digest, then records a provenance link back to the app objects.
6. Minting MUST NOT convert, mutate, remove, or transfer the local original or acquired app copy used as its source.
7. The resulting TON DNA asset is owned by the minting wallet. Transferring it changes wallet ownership but does not silently delete previously retained app objects.
8. Acquiring a chain asset or non-exclusive lineage access creates immutable Telegram-account app copies. Every API operation that relies on current TON ownership MUST require a cryptographic wallet proof bound to the authenticated Telegram account, expected application domain, and configured network; a caller-supplied address is not proof.
9. On first use of a context hash, minting MUST supply the exact canonical serialized context whose SHA-256 is that hash. The DNA contract stores that serialization once in its immutable shared context registry; later DNA references the existing registry entry and MUST NOT overwrite it.
10. A registered context is canonical chain data shared by every referencing DNA, not a separately transferable wallet asset. Standalone transferable context assets are deferred.
11. A thumbnail belongs to one exact application `(nodeId, contextId)` chain composition. Before a wallet request opens, the server MUST validate the exact static 256×256 WebP bytes, bounded to 32 KiB, and publish them at `minted-flower-previews/sha256/<digest>.webp` without overwriting different bytes.
12. The mint message MUST contain that thumbnail's SHA-256 digest. The public Supabase object path MUST be derivable from the digest, so a hosting URL or provider token is never part of chain identity. Existing CIDv1/raw/sha2-256 records MAY remain readable through a configured legacy gateway.
13. Mint attachment and recovery MUST verify proved owner, stable node id, genotype, exact ancestry, effective context, and thumbnail digest before linking a chain copy to app records.
14. Supabase Postgres MAY project/cache canonical chain chemistry and composition links, but a missing projection MUST be rebuilt from TON. Projection MUST retrieve the deterministic public Storage object and verify its exact bytes against the chain digest before catalog eligibility; legacy IPFS retrieval is an optional fallback. Deterministically invalid entries MUST be excluded without treating transient Storage, gateway, or RPC failures as permanent corruption.
15. An application mint marker MUST bind a unique marker id, proved wallet, complete immutable composition tuple, and the exact server-issued TonConnect `validUntil`. Uncertain submission MUST query the unique composition first; an empty result permits marker expiry only after the transaction deadline plus a finality margin and an atomic comparison with the complete current marker.
16. Edenica MUST reject a canonical `fc01` application genotype larger than 16,000 UTF-8 bytes before wallet submission, even when the lower-level contract cell limit could accept it.

## Garden Lifecycle

1. Any user-owned genotype/context composition MAY be placed in that user's Garden.
2. Placement MUST bind that exact immutable genotype and context and capture the Lab target biological snapshot and target age.
3. A placed flower starts Garden-current growth at age zero and advances at most one biological step per elapsed minute until target age.
4. Later context selection elsewhere MUST NOT rewrite an active placement. The user must remove/re-place or explicitly replace the placement.
5. Removing a flower MUST clear its slot, reset Garden-current age and pending output, and retain the genotype, context, links, and Lab target snapshot.
6. Garden growth checkpoints MUST be bounded and revisioned. The client MAY batch steps, but MUST checkpoint at target completion, collection, background/exit, and before destructive placement changes.

## Garden Geometry Cache

Supabase is authoritative for:

- Garden slot, bound genotype/context identities, current age, target age, and growth revision.
- Current and target biological snapshots, including cells, chemistry, and topology/connectivity.
- Pending server-validated pollen and seed output.

The browser is authoritative only for disposable geometry caches:

- Relaxed node coordinates and velocities.
- Baked render mesh, colors, and indices.
- Renderer warm-start data.

A geometry cache key MUST include the user-owned composition, biological age, topology identity, and relaxation/renderer version. On load:

1. A matching local cache MAY render immediately.
2. A missing or stale cache MUST hydrate the Supabase biological snapshot, relax it on the client without advancing biology, and write a new local cache.
3. Supabase MUST NOT require relaxed coordinates or a baked mesh for cross-device Garden recovery.

## Authorization Invariants

1. APIs MUST scope workspace objects and links by authenticated Telegram account. A user-scoped record is ownership evidence for ordinary app actions.
2. Market/catalog visibility MUST NOT insert a foreign canonical record directly into the workspace; acquisition must first materialize immutable app copies.
3. Ownership failures are valid only for objects outside the user's workspace or for wallet-exclusive chain actions.
4. Operations on owned objects MAY still fail for malformed data, missing dependencies, resource limits, revision conflicts, or wallet/network failures, but MUST NOT report those failures as lack of ownership.

## Acceptance Criteria

- A new-lineage draft owns its newly created genotype immediately and can select or create its context before Keep.
- No operation rewrites genotype bytes, context graphs, or persisted ancestry; mutation and editing create new immutable objects.
- Every genotype shown in Lab, the phylogenetic tree, or Garden can be placed and can participate in context compositions because it is user-owned.
- Acquiring DNA materializes immutable genotype and context app copies and permits local composition, branching, and placement.
- Minting preserves its source app objects and links the exact selected genotype/context composition to an immutable chain copy.
- A stable node can be minted under multiple contexts while its chain genotype and ancestry remain identical, and the same exact node/context composition cannot be minted twice.
- Clearing Supabase Postgres projections does not remove chain discovery: valid DNA, canonical chemistry, exact ancestry, and thumbnail digest identity can be reconstructed from TON; exact thumbnail bytes are verified from content-addressed public Storage or a legacy IPFS gateway.
- No wallet-sensitive API action trusts an address supplied by the caller; the address must come from a valid Telegram-scoped TonConnect proof session.
- Context-link deletion cannot orphan inherited descendants.
- Garden removal resets Garden growth without deleting genotype, context, or lineage data.
- A second device can reconstruct the current Garden flower from Supabase biology by running client relaxation without server-stored baked geometry.
