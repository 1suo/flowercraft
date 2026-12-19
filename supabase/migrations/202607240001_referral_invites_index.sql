create index if not exists edenica_documents_referred_by_idx
  on public.edenica_documents (collection_path, (data ->> 'referredBy'))
  where data ? 'referredBy';
