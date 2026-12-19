create index if not exists edenica_documents_pollen_numeric_idx
  on public.edenica_documents (
    collection_path,
    (coalesce((data ->> 'pollen')::numeric, 0)) desc,
    path asc
  );

create index if not exists edenica_documents_updated_at_numeric_idx
  on public.edenica_documents (
    collection_path,
    (coalesce((data ->> 'updatedAt')::numeric, 0)) desc,
    path asc
  );

create index if not exists edenica_documents_status_ends_at_idx
  on public.edenica_documents (
    collection_path,
    (data ->> 'status'),
    (coalesce((data ->> 'endsAt')::numeric, 0)) asc
  );
