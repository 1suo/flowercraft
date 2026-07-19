create or replace function pg_temp.edenica_decode_mixed_workspace_document(value jsonb)
returns jsonb
language plpgsql
immutable
as $$
declare
  tail jsonb;
begin
  if jsonb_typeof(value) <> 'array' then
    return null;
  end if;

  if jsonb_array_length(value) <> 2
    or jsonb_typeof(value -> 0) <> 'object'
    or jsonb_typeof(value -> 1) <> 'string' then
    return null;
  end if;

  begin
    tail := (value ->> 1)::jsonb;
  exception when others then
    return null;
  end;

  if jsonb_typeof(tail) <> 'object'
    or tail <> jsonb_build_object('updatedAt', tail -> 'updatedAt')
    or jsonb_typeof(tail -> 'updatedAt') <> 'number'
    or tail ->> 'updatedAt' !~ '^[0-9]+$' then
    return null;
  end if;

  return (value -> 0) || tail;
end;
$$;

with mixed_contexts as (
  select
    document.path,
    split_part(document.path, '/', 2) as user_id,
    split_part(document.path, '/', 4) as context_id,
    pg_temp.edenica_decode_mixed_workspace_document(document.data) as workspace_object
  from public.edenica_documents as document
  where document.path ~ '^users/[^/]+/contextObjects/[0-9a-f]{64}$'
    and document.collection_path = format('users/%s/contextObjects', split_part(document.path, '/', 2))
    and jsonb_typeof(document.data) = 'array'
),
repairable_contexts as (
  select mixed.path, mixed.workspace_object
  from mixed_contexts as mixed
  join public.edenica_documents as canonical
    on canonical.path = format('chemicalContexts/%s', mixed.context_id)
    and canonical.collection_path = 'chemicalContexts'
    and canonical.data ->> 'id' = mixed.context_id
    and canonical.data ->> 'hash' = mixed.context_id
  where mixed.workspace_object is not null
    and mixed.workspace_object ->> 'ownerUserId' = mixed.user_id
    and mixed.workspace_object ->> 'contextId' = mixed.context_id
    and mixed.workspace_object ->> 'origin' in ('local-original', 'acquired-copy')
)
update public.edenica_documents as document
set data = repairable.workspace_object,
    updated_at = now()
from repairable_contexts as repairable
where document.path = repairable.path
  and jsonb_typeof(document.data) = 'array';

with mixed_lineages as (
  select
    document.path,
    split_part(document.path, '/', 2) as user_id,
    split_part(document.path, '/', 4) as node_id,
    pg_temp.edenica_decode_mixed_workspace_document(document.data) as workspace_object
  from public.edenica_documents as document
  where document.path ~ '^users/[^/]+/lineageObjects/[^/]+$'
    and document.collection_path = format('users/%s/lineageObjects', split_part(document.path, '/', 2))
    and jsonb_typeof(document.data) = 'array'
),
repairable_lineages as (
  select mixed.path, mixed.workspace_object
  from mixed_lineages as mixed
  join public.edenica_documents as canonical_node
    on canonical_node.path = format('lineageNodes/%s', mixed.node_id)
    and canonical_node.collection_path = 'lineageNodes'
    and canonical_node.data ->> 'id' = mixed.node_id
  join public.edenica_documents as context_object
    on context_object.path = format(
      'users/%s/contextObjects/%s',
      mixed.user_id,
      mixed.workspace_object ->> 'selectedContextId'
    )
    and context_object.collection_path = format('users/%s/contextObjects', mixed.user_id)
    and context_object.data ->> 'ownerUserId' = mixed.user_id
    and context_object.data ->> 'contextId' = mixed.workspace_object ->> 'selectedContextId'
  join public.edenica_documents as canonical_context
    on canonical_context.path = format(
      'chemicalContexts/%s',
      mixed.workspace_object ->> 'selectedContextId'
    )
    and canonical_context.collection_path = 'chemicalContexts'
    and canonical_context.data ->> 'id' = mixed.workspace_object ->> 'selectedContextId'
    and canonical_context.data ->> 'hash' = mixed.workspace_object ->> 'selectedContextId'
  where mixed.workspace_object is not null
    and mixed.workspace_object ->> 'ownerUserId' = mixed.user_id
    and mixed.workspace_object ->> 'nodeId' = mixed.node_id
    and mixed.workspace_object ->> 'origin' in ('local-original', 'acquired-copy')
    and mixed.workspace_object ->> 'selectedContextId' ~ '^[0-9a-f]{64}$'
    and jsonb_typeof(mixed.workspace_object -> 'contextLinks') = 'array'
    and exists (
      select 1
      from jsonb_array_elements(
        case
          when jsonb_typeof(mixed.workspace_object -> 'contextLinks') = 'array'
            then mixed.workspace_object -> 'contextLinks'
          else '[]'::jsonb
        end
      ) as context_link
      where context_link ->> 'contextId' = mixed.workspace_object ->> 'selectedContextId'
        and context_link ->> 'kind' in ('explicit', 'inherited')
    )
    and jsonb_typeof(mixed.workspace_object -> 'chainLinks') = 'array'
    and not exists (
      select 1
      from jsonb_array_elements(
        case
          when jsonb_typeof(mixed.workspace_object -> 'chainLinks') = 'array'
            then mixed.workspace_object -> 'chainLinks'
          else '[]'::jsonb
        end
      ) as chain_link
      where not coalesce(chain_link ->> 'contextId' ~ '^[0-9a-f]{64}$', false)
        or chain_link ->> 'compositionId' is distinct from format(
          '%s~%s',
          mixed.node_id,
          chain_link ->> 'contextId'
        )
        or not coalesce(chain_link ->> 'tonDnaId' ~ '^[0-9]+$', false)
    )
)
update public.edenica_documents as document
set data = repairable.workspace_object,
    updated_at = now()
from repairable_lineages as repairable
where document.path = repairable.path
  and jsonb_typeof(document.data) = 'array';
