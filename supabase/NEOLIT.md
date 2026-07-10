# Supabase Database Component

## Scope
This component owns the empty-start Postgres schema used by both staging and production. No Firebase data is migrated.

## Migration
- `migrations/202607110001_flowercraft_documents.sql` creates `public.flowercraft_documents`, a path-addressed JSONB document table used only by the Vercel API.
- `path` is the document primary key; `collection_path` identifies direct children for collection queries; `data` contains the server-owned domain record.
- Expression indexes cover the exact fields used by leaderboard, market, lineage, referral, notification, payment, and reservation queries. The parent-array GIN index supports lineage graph traversal.
- RLS is enabled and browser roles receive no grants. APIs connect through `SUPABASE_DATABASE_URL`; no Supabase browser key is shipped.

## Deployment
- Apply migrations to separate staging and production Supabase projects.
- Vercel uses each project's transaction-pooler URI on port 6543. Postgres.js disables prepared statements for this mode.
- Migration history is source-controlled; do not create production tables manually in Table Editor.

## Related Components
- `../api/NEOLIT.md`
- `../src/store/NEOLIT.md`
