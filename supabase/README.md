# Supabase Database Component

## Scope
This component owns the empty-start Postgres schema used by both staging and production. No Firebase data is migrated.

## Migration
- `migrations/202607110001_edenica_documents.sql` creates `public.edenica_documents`, a path-addressed JSONB document table used only by the Vercel API. `migrations/202607130001_flower_previews_and_ton_catalog.sql` creates the private pre-mint and compatibility preview buckets, TON catalog indexes, and pollen ranking index under one unique Supabase migration version. `migrations/202607140001_edenica_rebrand.sql` renames a pre-rebrand table, indexes, and constraint in place for already-migrated databases; it is a no-op after an empty-start Edenica migration chain. `migrations/202607180001_chain_composition_workspace_indexes.sql` indexes exact TON composition, immutable genotype, auction-composition, and user-workspace-origin lookups used by v5 recovery and acquisition. `migrations/202607180002_unique_chain_composition_ton.sql` adds a partial unique expression index so one contract/network DNA id cannot be attached to multiple composition projections. `migrations/202607180003_backfill_workspace_objects.sql` backfills explicit `users/{id}/lineageObjects` and `users/{id}/contextObjects` only for legacy canonical nodes that already carry an owner and canonical context id. `migrations/202607180004_decode_legacy_chunk_documents.sql` normalizes legacy string-array JSONB shards, repeats the workspace backfill, and repairs Garden context/composition ids plus initialized current biology. `migrations/202607180005_repair_workspace_context_links.sql` restores missing user context objects from explicit selected/context/chain links on existing workspace lineage objects whose embedded owner/node identity matches their user-scoped path; it never trusts provenance, Garden, Market, or entitlement fields. `migrations/202607190001_repair_mixed_workspace_documents.sql` repairs only the observed two-part `[object, "{updatedAt}"]` workspace shard shape after exact authenticated path, canonical node/context, selected-link, and chain-link validation; it preserves every existing object field and does not infer ownership from provenance or placement.
- `path` is the document primary key; `collection_path` identifies direct children for collection queries; `data` contains the server-owned domain record. The API adapter uses `path` as the deterministic secondary order for every explicitly ordered collection query, stabilizing pagination when score or timestamp values tie.
- Expression indexes cover the exact fields used by the pollen leaderboard, market, lineage, referral, notification, payment, and reservation queries. The parent-array GIN index supports lineage graph traversal. The pollen migration replaces the obsolete point-ranking index without rewriting JSON documents; authenticated normalization migrates legacy balances.
- RLS is enabled and browser roles receive no grants. APIs connect through `SUPABASE_DATABASE_URL`; no Supabase browser key is shipped.
- Edenica does not subscribe to Supabase Realtime and owns no objects in the service-managed `realtime` schema. `realtime.subscription` errors originate outside the application schema; do not create or alter that relation from project migrations.
- Storage migrations create a private mutable pre-mint preview bucket and retain the historical public minted-preview bucket for compatibility. Vercel functions access private previews with `SUPABASE_URL` plus `SUPABASE_SERVICE_ROLE_KEY`; minted thumbnails are pinned to IPFS before the wallet request and the historical public bucket is not authoritative.
- TON projection indexes cover contract/network DNA ids, genotype/context matching, and parent-id traversal used by the chain-backed market graph.
- Composition indexes cover exact `chainCompositions.tonDnaId`, `auctions.compositionId`, and user-scoped `lineageObjects.origin` lookups introduced by immutable genotype/context workspace objects. The TON-id uniqueness constraint is scoped to valid non-negative numeric ids and leaves unlinked records unaffected.

## Deployment
- Apply migrations to separate staging and production Supabase projects.
- Vercel uses each project's transaction-pooler URI on port 6543. Postgres.js disables prepared statements for this mode.
- Migration history is source-controlled; do not create production tables manually in Table Editor.

## Related Components
- `../api/README.md`
- `../src/store/README.md`
