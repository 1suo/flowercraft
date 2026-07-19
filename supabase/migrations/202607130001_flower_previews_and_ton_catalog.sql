insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('flower-previews', 'flower-previews', false, 32768, array['image/webp']),
  ('minted-flower-previews', 'minted-flower-previews', true, 32768, array['image/webp'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create index if not exists edenica_documents_ton_dna_idx
  on public.edenica_documents (
    collection_path,
    (data ->> 'network'),
    (data ->> 'contractAddress'),
    ((data ->> 'tonDnaId')::bigint)
  )
  where data ? 'tonDnaId';

create index if not exists edenica_documents_genotype_context_idx
  on public.edenica_documents (
    collection_path,
    (data ->> 'genotypeHash'),
    (data ->> 'effectiveContextId')
  )
  where data ? 'genotypeHash' and data ? 'effectiveContextId';

create index if not exists edenica_documents_ton_parents_gin_idx
  on public.edenica_documents using gin ((data -> 'parentTonDnaIds'))
  where data ? 'parentTonDnaIds';

drop index if exists public.edenica_documents_points_idx;

create index if not exists edenica_documents_pollen_idx
  on public.edenica_documents (collection_path, ((data ->> 'pollen')::bigint) desc)
  where data ? 'pollen';
