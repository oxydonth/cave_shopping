-- The record of one cooking: docs/plans/WP-6.md, "Pots marked as cooked". It merges with "cooked
-- on" in the cooking's own rows, which only the phone that cooked writes.

-- All that belongs to the cooking: ids, days and numbers, and nothing else.
create function private.is_cooking(p jsonb) returns boolean
language sql immutable strict set search_path = pg_catalog, pg_temp as $$
  select case when jsonb_typeof(p) = 'object' then coalesce(
    p - array['recipe', 'date', 'scale', 'swaps', 'swapsFor', 'ordinary', 'meals', 'without', 'guests', 'skipped'] = '{}'
      -- The foods of which the ordinary product was taken for the pot (`batches.ordinary`).
      and jsonb_typeof(p -> 'ordinary') in ('null', 'array')
      and jsonb_typeof(p -> 'recipe') = 'string' and p ->> 'recipe' <> ''
      and p ->> 'date' ~ '^\d{4}-\d{2}-\d{2}$'
      and jsonb_typeof(p -> 'scale') = 'number' and (p ->> 'scale')::numeric > 0
      and (jsonb_typeof(p -> 'swaps') = 'null' or private.is_swaps(p -> 'swaps'))
      and (jsonb_typeof(p -> 'swapsFor') = 'null' or p ->> 'swapsFor' ~ '^[1-9][0-9]{0,2}:[0-9a-f]{1,64}$')
      and jsonb_typeof(p -> 'meals') = 'object' and jsonb_typeof(p -> 'without') = 'object'
      and jsonb_typeof(p -> 'guests') = 'object' and jsonb_typeof(p -> 'skipped') = 'array'
      and not exists (
        select 1 from (select * from jsonb_each(p -> 'meals') union all select * from jsonb_each(p -> 'guests')) e
        where case when jsonb_typeof(e.value) = 'number' then (e.value #>> '{}')::numeric < 0 else true end
      )
      and not exists (select 1 from jsonb_each(p -> 'without') w where jsonb_typeof(w.value) <> 'array'), false
  ) else false end
$$;

-- The check runs with the rights of whoever writes.
grant execute on function private.is_cooking(jsonb) to authenticated;

alter table public.cook_logs add column cooking jsonb check (private.is_cooking(cooking));
update private.synced_tables set groups = jsonb_set(groups, '{log}', (groups -> 'log') || '["cooking"]')
where name = 'cook_logs';
select private.build_upsert('cook_logs');
