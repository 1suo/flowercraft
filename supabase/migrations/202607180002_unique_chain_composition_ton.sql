create unique index if not exists edenica_documents_chain_composition_ton_unique_idx
  on public.edenica_documents (((data ->> 'tonDnaId')::bigint))
  where collection_path = 'chainCompositions'
    and data ? 'tonDnaId'
    and (data ->> 'tonDnaId') ~ '^(0|[1-9][0-9]{0,15})$';
