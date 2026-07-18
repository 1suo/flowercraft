create or replace function pg_temp.edenica_decode_document(value jsonb)
returns jsonb
language plpgsql
immutable
as $$
declare
  decoded jsonb := value;
  raw text;
  part jsonb;
  merged jsonb;
  all_objects boolean;
begin
  for index in 1..4 loop
    if jsonb_typeof(decoded) = 'array' then
      merged := '{}'::jsonb;
      all_objects := true;
      for raw in select jsonb_array_elements_text(decoded) loop
        begin
          part := raw::jsonb;
        exception when others then
          all_objects := false;
          exit;
        end;
        if jsonb_typeof(part) <> 'object' then
          all_objects := false;
          exit;
        end if;
        merged := merged || part;
      end loop;
      if all_objects then
        decoded := merged;
      else
        return '{}'::jsonb;
      end if;
    elsif jsonb_typeof(decoded) = 'string' then
      raw := decoded #>> '{}';
      begin
        decoded := raw::jsonb;
      exception when others then
        return '{}'::jsonb;
      end;
    else
      exit;
    end if;
  end loop;
  if jsonb_typeof(decoded) = 'object' then
    return decoded;
  end if;
  return '{}'::jsonb;
end;
$$;

update public.edenica_documents
set data = pg_temp.edenica_decode_document(data),
    updated_at = now()
where collection_path in ('lineageNodes', 'chemicalContexts')
  and jsonb_typeof(data) in ('array', 'string')
  and jsonb_typeof(pg_temp.edenica_decode_document(data)) = 'object';

with decoded_nodes as (
  select
    split_part(path, '/', 2) as node_id,
    pg_temp.edenica_decode_document(data) as node
  from public.edenica_documents
  where collection_path = 'lineageNodes'
),
owned_nodes as (
  select
    node_id,
    coalesce(node ->> 'ownerUserId', node ->> 'creatorId', node ->> 'createdByUserId') as user_id,
    coalesce(nullif(node ->> 'effectiveContextId', ''), nullif(node ->> 'contextOverrideId', '')) as context_id,
    greatest(0, coalesce((node ->> 'createdAt')::bigint, 0)) as created_at,
    greatest(0, coalesce((node ->> 'updatedAt')::bigint, (node ->> 'createdAt')::bigint, 0)) as updated_at,
    node
  from decoded_nodes
),
valid_owned_nodes as (
  select *
  from owned_nodes
  where user_id is not null
    and user_id <> ''
    and context_id ~ '^[0-9a-f]{64}$'
)
insert into public.edenica_documents (path, collection_path, data)
select
  format('users/%s/contextObjects/%s', user_id, context_id),
  format('users/%s/contextObjects', user_id),
  jsonb_build_object(
    'contextId', context_id,
    'ownerUserId', user_id,
    'origin', 'local-original',
    'chainOriginContextId', null,
    'createdAt', created_at,
    'updatedAt', updated_at
  )
from valid_owned_nodes
on conflict (path) do nothing;

with decoded_nodes as (
  select
    split_part(path, '/', 2) as node_id,
    pg_temp.edenica_decode_document(data) as node
  from public.edenica_documents
  where collection_path = 'lineageNodes'
),
owned_nodes as (
  select
    node_id,
    coalesce(node ->> 'ownerUserId', node ->> 'creatorId', node ->> 'createdByUserId') as user_id,
    coalesce(nullif(node ->> 'effectiveContextId', ''), nullif(node ->> 'contextOverrideId', '')) as context_id,
    greatest(0, coalesce((node ->> 'createdAt')::bigint, 0)) as created_at,
    greatest(0, coalesce((node ->> 'updatedAt')::bigint, (node ->> 'createdAt')::bigint, 0)) as updated_at,
    node
  from decoded_nodes
),
valid_owned_nodes as (
  select *
  from owned_nodes
  where user_id is not null
    and user_id <> ''
    and context_id ~ '^[0-9a-f]{64}$'
)
insert into public.edenica_documents (path, collection_path, data)
select
  format('users/%s/lineageObjects/%s', user_id, node_id),
  format('users/%s/lineageObjects', user_id),
  jsonb_build_object(
    'nodeId', node_id,
    'ownerUserId', user_id,
    'origin', 'local-original',
    'selectedContextId', context_id,
    'contextLinks', jsonb_build_array(jsonb_build_object(
      'contextId', context_id,
      'kind', 'explicit',
      'parentNodeId', null,
      'linkedAt', created_at
    )),
    'chainLinks', case
      when (node ->> 'tonDnaId') ~ '^[0-9]+$' then jsonb_build_array(jsonb_build_object(
        'contextId', context_id,
        'compositionId', format('%s~%s', node_id, context_id),
        'tonDnaId', (node ->> 'tonDnaId')::bigint,
        'source', 'mint',
        'linkedAt', updated_at,
        'mintedByUserId', user_id
      ))
      else '[]'::jsonb
    end,
    'previewsByContext', '{}'::jsonb,
    'preview', null,
    'mintPending', null,
    'createdAt', created_at,
    'updatedAt', updated_at
  )
from valid_owned_nodes
on conflict (path) do nothing;

with garden_docs as (
  select
    path,
    split_part(path, '/', 2) as user_id,
    split_part(path, '/', 4) as node_id,
    pg_temp.edenica_decode_document(data) as garden
  from public.edenica_documents
  where path like 'users/%/garden/%'
),
node_docs as (
  select
    split_part(path, '/', 2) as node_id,
    pg_temp.edenica_decode_document(data) as node
  from public.edenica_documents
  where collection_path = 'lineageNodes'
),
repairable as (
  select
    garden_docs.path,
    garden_docs.node_id,
    garden_docs.garden,
    coalesce(
      nullif(garden_docs.garden ->> 'contextId', ''),
      nullif(node_docs.node ->> 'effectiveContextId', ''),
      nullif(node_docs.node ->> 'contextOverrideId', '')
    ) as context_id
  from garden_docs
  left join node_docs on node_docs.node_id = garden_docs.node_id
),
updates as (
  select
    path,
    garden
      || jsonb_build_object(
        'contextId', context_id,
        'compositionId', format('%s~%s', node_id, context_id)
      )
      || case
        when garden #> '{gardenSpecimen,biology}' is not null then jsonb_build_object('growthInitialized', true)
        else '{}'::jsonb
      end as data
  from repairable
  where context_id ~ '^[0-9a-f]{64}$'
)
update public.edenica_documents
set data = updates.data,
    updated_at = now()
from updates
where public.edenica_documents.path = updates.path;
