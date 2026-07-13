drop index if exists public.flowercraft_documents_points_idx;

create index if not exists flowercraft_documents_pollen_idx
  on public.flowercraft_documents (collection_path, ((data ->> 'pollen')::bigint) desc)
  where data ? 'pollen';
