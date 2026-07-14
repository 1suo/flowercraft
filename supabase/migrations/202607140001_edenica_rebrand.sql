do $$
begin
  if to_regclass('public.edenica_documents') is null then
    if to_regclass('public.flowercraft_documents') is null then
      raise exception 'Edenica document table is missing';
    end if;
    alter table public.flowercraft_documents rename to edenica_documents;
  end if;
end
$$;

alter index if exists public.flowercraft_documents_collection_idx rename to edenica_documents_collection_idx;
alter index if exists public.flowercraft_documents_data_gin_idx rename to edenica_documents_data_gin_idx;
alter index if exists public.flowercraft_documents_created_idx rename to edenica_documents_created_idx;
alter index if exists public.flowercraft_documents_points_idx rename to edenica_documents_points_idx;
alter index if exists public.flowercraft_documents_acquired_idx rename to edenica_documents_acquired_idx;
alter index if exists public.flowercraft_documents_status_idx rename to edenica_documents_status_idx;
alter index if exists public.flowercraft_documents_referral_idx rename to edenica_documents_referral_idx;
alter index if exists public.flowercraft_documents_node_idx rename to edenica_documents_node_idx;
alter index if exists public.flowercraft_documents_primary_parent_idx rename to edenica_documents_primary_parent_idx;
alter index if exists public.flowercraft_documents_parents_gin_idx rename to edenica_documents_parents_gin_idx;
alter index if exists public.flowercraft_documents_pollen_idx rename to edenica_documents_pollen_idx;
alter index if exists public.flowercraft_documents_ton_dna_idx rename to edenica_documents_ton_dna_idx;
alter index if exists public.flowercraft_documents_genotype_context_idx rename to edenica_documents_genotype_context_idx;
alter index if exists public.flowercraft_documents_ton_parents_gin_idx rename to edenica_documents_ton_parents_gin_idx;

do $$
begin
  if exists (
    select 1 from pg_constraint
    where conrelid = 'public.edenica_documents'::regclass
      and conname = 'flowercraft_path_shape'
  ) and not exists (
    select 1 from pg_constraint
    where conrelid = 'public.edenica_documents'::regclass
      and conname = 'edenica_path_shape'
  ) then
    alter table public.edenica_documents
      rename constraint flowercraft_path_shape to edenica_path_shape;
  end if;
end
$$;

comment on table public.edenica_documents is
  'Server-owned Edenica state. Telegram auth is enforced by Vercel APIs; browser roles have no access.';
