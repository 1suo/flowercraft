drop index if exists public.edenica_documents_points_idx;

create index if not exists edenica_documents_pollen_idx
  on public.edenica_documents (collection_path, ((data ->> 'pollen')::bigint) desc)
  where data ? 'pollen';
