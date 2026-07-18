create index if not exists edenica_documents_chain_composition_ton_idx
  on public.edenica_documents (((data ->> 'tonDnaId')::bigint))
  where collection_path = 'chainCompositions' and data ? 'tonDnaId';

create index if not exists edenica_documents_lineage_genotype_idx
  on public.edenica_documents ((data ->> 'genotypeHash'))
  where collection_path = 'lineageNodes' and data ? 'genotypeHash';

create index if not exists edenica_documents_auction_composition_idx
  on public.edenica_documents ((data ->> 'compositionId'))
  where collection_path = 'auctions' and data ? 'compositionId';

create index if not exists edenica_documents_lineage_object_origin_idx
  on public.edenica_documents (collection_path, (data ->> 'origin'))
  where collection_path like 'users/%/lineageObjects' and data ? 'origin';
