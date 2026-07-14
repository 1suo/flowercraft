create table if not exists public.edenica_documents (
  path text primary key,
  collection_path text not null,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  constraint edenica_path_shape check (path <> '' and collection_path <> '')
);

create index if not exists edenica_documents_collection_idx
  on public.edenica_documents (collection_path);
create index if not exists edenica_documents_data_gin_idx
  on public.edenica_documents using gin (data jsonb_path_ops);
create index if not exists edenica_documents_created_idx
  on public.edenica_documents (collection_path, ((data ->> 'createdAt')::bigint) desc)
  where data ? 'createdAt';
create index if not exists edenica_documents_points_idx
  on public.edenica_documents (collection_path, ((data ->> 'points')::bigint) desc)
  where data ? 'points';
create index if not exists edenica_documents_acquired_idx
  on public.edenica_documents (collection_path, ((data ->> 'acquiredAt')::bigint) desc)
  where data ? 'acquiredAt';
create index if not exists edenica_documents_status_idx
  on public.edenica_documents (collection_path, (data ->> 'status'));
create index if not exists edenica_documents_referral_idx
  on public.edenica_documents ((data ->> 'referralCode'))
  where data ? 'referralCode';
create index if not exists edenica_documents_node_idx
  on public.edenica_documents (collection_path, (data ->> 'nodeId'));
create index if not exists edenica_documents_primary_parent_idx
  on public.edenica_documents (collection_path, (data ->> 'primaryParentNodeId'));
create index if not exists edenica_documents_parents_gin_idx
  on public.edenica_documents using gin ((data -> 'parentNodeIds'))
  where data ? 'parentNodeIds';

alter table public.edenica_documents enable row level security;
revoke all on public.edenica_documents from anon, authenticated;

comment on table public.edenica_documents is
  'Server-owned Edenica state. Telegram auth is enforced by Vercel APIs; browser roles have no access.';
