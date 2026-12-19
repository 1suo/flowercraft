create or replace function pg_temp.edenica_decode_workspace_document(value jsonb)
returns jsonb
language plpgsql
immutable
as $$
declare
  decoded jsonb := value;
  raw text;
begin
  for index in 1..4 loop
    exit when jsonb_typeof(decoded) <> 'string';
    raw := decoded #>> '{}';
    begin
      decoded := raw::jsonb;
    exception when others then
      return '{}'::jsonb;
    end;
  end loop;
  if jsonb_typeof(decoded) = 'object' then
    return decoded;
  end if;
  return '{}'::jsonb;
end;
$$;

with workspace_objects as (
  select
    split_part(path, '/', 2) as user_id,
    split_part(path, '/', 4) as node_id,
    pg_temp.edenica_decode_workspace_document(data) as object
  from public.edenica_documents
  where path ~ '^users/[^/]+/lineageObjects/[^/]+$'
),
linked_contexts as (
  select
    user_id,
    context_id,
    bool_or(acquired) as acquired,
    min(created_at) as created_at,
    max(updated_at) as updated_at
  from workspace_objects
  cross join lateral (
    select
      object ->> 'selectedContextId' as context_id,
      object ->> 'origin' = 'acquired-copy' as acquired
    union all
    select
      link ->> 'contextId' as context_id,
      object ->> 'origin' = 'acquired-copy'
    from jsonb_array_elements(
      case when jsonb_typeof(object -> 'contextLinks') = 'array' then object -> 'contextLinks' else '[]'::jsonb end
    ) as link
    union all
    select
      link ->> 'contextId' as context_id,
      object ->> 'origin' = 'acquired-copy' or link ->> 'source' = 'acquisition'
    from jsonb_array_elements(
      case when jsonb_typeof(object -> 'chainLinks') = 'array' then object -> 'chainLinks' else '[]'::jsonb end
    ) as link
  ) as linked
  cross join lateral (
    select
      case when object ->> 'createdAt' ~ '^[0-9]+$' then (object ->> 'createdAt')::bigint else 0 end as created_at,
      case when object ->> 'updatedAt' ~ '^[0-9]+$' then (object ->> 'updatedAt')::bigint else 0 end as updated_at
  ) as timestamps
  where user_id <> ''
    and object ->> 'ownerUserId' = user_id
    and object ->> 'nodeId' = node_id
    and context_id ~ '^[0-9a-f]{64}$'
  group by user_id, context_id
),
canonical_contexts as (
  select split_part(path, '/', 2) as context_id
  from public.edenica_documents
  where collection_path = 'chemicalContexts'
)
insert into public.edenica_documents (path, collection_path, data)
select
  format('users/%s/contextObjects/%s', linked.user_id, linked.context_id),
  format('users/%s/contextObjects', linked.user_id),
  jsonb_build_object(
    'contextId', linked.context_id,
    'ownerUserId', linked.user_id,
    'origin', case when linked.acquired then 'acquired-copy' else 'local-original' end,
    'chainOriginContextId', case when linked.acquired then linked.context_id else null end,
    'createdAt', greatest(0, linked.created_at),
    'updatedAt', greatest(0, linked.updated_at, linked.created_at)
  )
from linked_contexts as linked
join canonical_contexts using (context_id)
on conflict (path) do nothing;
