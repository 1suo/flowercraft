# Supabase Database Component

## Scope
This component owns the empty-start Postgres schema used by both staging and production. No Firebase data is migrated.

## Migration
- `migrations/202607110001_edenica_documents.sql` creates `public.edenica_documents`, a path-addressed JSONB document table used only by the Vercel API. `migrations/202607130001_pollen_leaderboard.sql` replaces its legacy score index with the pollen ranking index. `migrations/202607140001_edenica_rebrand.sql` renames a pre-rebrand table, indexes, and constraint in place for already-migrated databases; it is a no-op after an empty-start Edenica migration chain.
- `path` is the document primary key; `collection_path` identifies direct children for collection queries; `data` contains the server-owned domain record. The API adapter uses `path` as the deterministic secondary order for every explicitly ordered collection query, stabilizing pagination when score or timestamp values tie.
- Expression indexes cover the exact fields used by the pollen leaderboard, market, lineage, referral, notification, payment, and reservation queries. The parent-array GIN index supports lineage graph traversal. The pollen migration replaces the obsolete point-ranking index without rewriting JSON documents; authenticated normalization migrates legacy balances.
- RLS is enabled and browser roles receive no grants. APIs connect through `SUPABASE_DATABASE_URL`; no Supabase browser key is shipped.
- Edenica does not subscribe to Supabase Realtime and owns no objects in the service-managed `realtime` schema. `realtime.subscription` errors originate outside the application schema; do not create or alter that relation from project migrations.
- Storage migrations create a private mutable preview bucket and a public minted-preview bucket. Vercel functions access them with `SUPABASE_URL` plus `SUPABASE_SERVICE_ROLE_KEY`; clients never receive the service key.
- TON projection indexes cover contract/network DNA ids, genotype/context matching, and parent-id traversal used by the chain-backed market graph.

## Deployment
- Apply migrations to separate staging and production Supabase projects.
- Vercel uses each project's transaction-pooler URI on port 6543. Postgres.js disables prepared statements for this mode.
- Migration history is source-controlled; do not create production tables manually in Table Editor.

## Related Components
- `../api/README.md`
- `../src/store/README.md`
