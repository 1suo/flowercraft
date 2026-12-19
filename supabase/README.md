# Supabase Database Component

## Scope
This component owns the empty-start Postgres schema used by both staging and production. No Firebase data is migrated.

## Migration
- `migrations/202607110001_edenica_documents.sql` ... `migrations/202607240001_referral_invites_index.sql` indexes `users` collection rows by direct inviter for bounded roster and counter-repair sync queries. `migrations/202612020001_query_indexes_and_market_perf.sql` adds expression indexes matching `database.ts` `coalesce((data ->> 'pollen')::numeric, 0)`, `coalesce((data ->> 'updatedAt')::numeric, 0)`, and active auction expiry queries `(collection_path, (data ->> 'status'), coalesce((data ->> 'endsAt')::numeric, 0))`.
- `path` is the document primary key; `collection_path` identifies direct children for collection queries; `data` contains the server-owned domain record. The API adapter uses `path` as the deterministic secondary order for every explicitly ordered collection query, stabilizing pagination when score or timestamp values tie.
- Expression indexes cover the exact fields used by the pollen leaderboard, market, lineage, referral, notification, payment, and reservation queries. The parent-array GIN index supports lineage graph traversal. The pollen migration replaces the obsolete point-ranking index without rewriting JSON documents; authenticated normalization migrates legacy balances.
- RLS is enabled and browser roles receive no grants. APIs connect through `SUPABASE_DATABASE_URL`; no Supabase browser key is shipped.
- Edenica does not subscribe to Supabase Realtime and owns no objects in the service-managed `realtime` schema. `realtime.subscription` errors originate outside the application schema; do not create or alter that relation from project migrations.
- Storage migrations create the private pre-mint bucket and public `minted-flower-previews` bucket. Vercel functions access them with `SUPABASE_URL` plus `SUPABASE_SERVICE_ROLE_KEY`. Private captures and public minted thumbnails use content-addressed paths; a successful replacement deletes the superseded private object. Mint publication writes `sha256/<digest>.webp` without overwrite and serves its stable public URL with one-year caching. Both buckets retain the existing 32 KiB limit, so increasing dimensions to 256 px requires no migration.
- TON projection indexes cover contract/network DNA ids, genotype/context matching, and parent-id traversal used by the chain-backed market graph.
- Composition indexes cover exact `chainCompositions.tonDnaId`, `auctions.compositionId`, and user-scoped `lineageObjects.origin` lookups introduced by immutable genotype/context workspace objects. The TON-id uniqueness constraint is scoped to valid non-negative numeric ids and leaves unlinked records unaffected.

## Deployment
- Apply migrations to separate staging and production Supabase projects.
- Vercel uses each project's transaction-pooler URI on port 6543. Postgres.js disables prepared statements for this mode.
- Migration history is source-controlled; do not create production tables manually in Table Editor.

## Related Components
- `../api/README.md`
- `../src/store/README.md`
