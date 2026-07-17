# Lineage, Genotype, and Chemical Context Contract

## Status

This document defines the target product contract. `MUST`, `MUST NOT`, and `MAY` are normative. An implementation that contradicts these rules is incomplete or defective.

## Core Model

1. Every genotype or chemical context shown in a user's Lab, phylogenetic tree, or Garden MUST be a user-scoped app copy owned by that Telegram account. Global Market/catalog results are not owned until acquired.
2. A flower is the pair `(genotype copy, selected chemical context)`. Genotype ancestry and context identity are related but independent.
3. Visibility inside the user workspace is sufficient app-ownership evidence. Workspace actions MUST NOT reject an item because its original creator, minter, or current chain owner is different.
4. Shared on-chain records remain immutable. Editing a user copy MUST NOT rewrite an existing on-chain genotype/context pair or another user's copy.
5. Ownership is assigned when a local draft is created, not when it is later persisted.

## Ownership Authorities

| Object | Owner | Authority |
| --- | --- | --- |
| New-lineage draft | Telegram account | Edit genotype/context, keep, or discard |
| Local genotype copy | Telegram account | Link/select contexts, branch, place, delete, or mint |
| Local context copy | Telegram account | Edit, link, unlink, or use for minting |
| Acquired app copy | Telegram account | Same workspace rights as a locally created copy |
| Garden placement and growth state | Telegram account | Place, remove, resume, and collect |
| TON DNA asset | Current wallet | Chain transfer, sale, and other chain-owner actions |
| Canonical chain projection | No mutable app owner | Shared immutable genotype/context/ancestry reference |

Creator and minter fields are provenance. They MUST NOT replace app-copy ownership or current wallet ownership.

## New-Lineage Lifecycle

1. `New Lineage` MUST immediately create a user-owned draft with a draft id, genotype, and selected context.
2. The user MUST be able to create, edit, link, and select chemical contexts while the new-lineage draft is active.
3. `Keep` MUST persist the same draft as a user-owned unminted genotype copy and preserve its selected context.
4. `Discard` MUST delete only the draft and MUST NOT alter the previously selected lineage.
5. Persistence, reload, reconciliation, or Garden placement MUST NOT remove ownership of an unminted user copy.

## Genotype and Lineage Lifecycle

1. Creating, mutating, or crossing genotypes produces a user-owned genotype copy.
2. A lineage edge records genotype ancestry. A child defaults to its primary parent's selected context but MAY link or select another context.
3. Acquiring a TON genotype MUST materialize a user-scoped genotype copy and the chemical context referenced by the acquired chain entry.
4. The acquired copy MUST preserve its immutable chain origin while remaining editable inside the user's workspace.
5. Branches from local or acquired copies are user-owned. When minted, missing intermediate lineage entries MUST be attached in ancestry order; already linked chain ancestors MUST be reused.
6. Deleting a user copy MUST NOT delete a canonical chain record, another user's copy, or descendants that were not explicitly included in the deletion.

## Chemical Context Lifecycle

1. Chemical contexts exist independently of genotypes and have stable identities.
2. A genotype copy MAY link many context copies and MUST identify one selected context for its active flower.
3. Context links MUST record whether they are explicit or inherited and, when inherited, the parent link they depend on.
4. Selecting another linked context changes the active flower pair without changing genotype ancestry.
5. Changing context on a chain-linked genotype copy changes only the user's app copy. The existing chain pair remains immutable; the newly selected pair is unlinked from chain until independently minted or matched to an existing chain entry.
6. A context link MAY be removed only when no child still inherits through it. The user MUST first reassign dependent children or give them explicit context links.
7. A context copy MAY be deleted only after all links to it have been removed.
8. UI labels MUST expose concrete relation state: selected, linked, inherited from a named parent, or chain-linked. `Local` and `linked` alone are insufficient ownership descriptions.

## Minting and Acquisition

1. Any user-owned genotype/context pair that has no chain link MAY be minted. Mint authorization MUST depend on ownership of the app copy, not original creator provenance.
2. A pair that already has a chain link is already minted; it MUST be presented as such rather than rejected by an ownership gate.
3. Minting MUST attach the selected genotype, selected context hash, and required ancestry. It MUST NOT remove or transfer the user's app copy.
4. The resulting TON DNA asset is owned by the minting wallet. Transferring that asset changes wallet ownership but does not silently delete previously acquired app copies.
5. Acquiring a chain asset or non-exclusive lineage access creates a Telegram-account app copy. Chain-owner-only operations still require proof from the current wallet.
6. Full chemical-context graphs remain in Supabase under their canonical hash. The current DNA contract stores and references that hash; it does not make the context a separately transferable asset.
7. Standalone context assets are deferred. If introduced, minting one will create a wallet-owned chain asset while preserving the Telegram user's app copy and existing context links.

## Garden Lifecycle

1. Any genotype copy in the user's workspace MAY be placed in that user's Garden.
2. Placement MUST bind a specific linked chemical context and capture the Lab target biological snapshot and target age.
3. A placed flower starts Garden-current growth at age zero and advances at most one biological step per elapsed minute until target age.
4. Context changes made elsewhere MUST NOT silently rewrite an active placement. The user must remove/re-place or explicitly replace the placement context.
5. Removing a flower MUST clear its slot, reset Garden-current age and pending output, and retain the genotype copy, context links, and Lab target snapshot.
6. Garden growth checkpoints MUST be bounded and revisioned. The client MAY batch steps, but MUST checkpoint at target completion, collection, background/exit, and before destructive placement changes.

## Garden Geometry Cache

Supabase is authoritative for:

- Garden slot, selected context, current age, target age, and growth revision.
- Current and target biological snapshots, including cells, chemistry, and topology/connectivity.
- Pending server-validated pollen and seed output.

The browser is authoritative only for disposable geometry caches:

- Relaxed node coordinates and velocities.
- Baked render mesh, colors, and indices.
- Renderer warm-start data.

A geometry cache key MUST include the user copy, selected context, biological age, topology identity, and relaxation/renderer version. On load:

1. A matching local cache MAY render immediately.
2. A missing or stale cache MUST hydrate the Supabase biological snapshot, relax it on the client without advancing biology, and write a new local cache.
3. Supabase MUST NOT require relaxed coordinates or a baked mesh for cross-device Garden recovery.

## Authorization Invariants

1. APIs MUST scope workspace records by authenticated Telegram account. A user-scoped record is ownership evidence for ordinary app actions.
2. Market/catalog visibility MUST NOT insert a foreign canonical record directly into the workspace; acquisition must first materialize the user's copy.
3. Ownership failures are valid only for objects outside the user's workspace or for wallet-exclusive chain actions.
4. Operations on owned copies MAY still fail for malformed data, missing dependencies, resource limits, revision conflicts, or wallet/network failures, but MUST NOT report those failures as lack of ownership.

## Acceptance Criteria

- A new-lineage draft can select or create its context before Keep.
- Every genotype shown in Lab, the phylogenetic tree, or Garden can be placed and can select contexts through its user-owned copy.
- Acquiring DNA also acquires/materializes its referenced context and permits local branching and context selection.
- Minting preserves the app copy and links the exact selected genotype/context pair to chain.
- Context-link deletion cannot orphan inherited descendants.
- Garden removal resets Garden growth without deleting lineage or context data.
- A second device can reconstruct the current Garden flower from Supabase biology by running client relaxation without server-stored baked geometry.
