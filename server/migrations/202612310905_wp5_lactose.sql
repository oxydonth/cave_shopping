-- Lactose-free versions: docs/plans/lactose-free.md, "What the database stores".
-- The first migration after the base, before any phone holds data: three of the
-- columns need a group that `add_column` does not give them.

-- Food id to the food used instead: a slug or a UUID, not checked against a list.
create function private.is_swaps(p jsonb) returns boolean
language sql immutable strict set search_path = pg_catalog, pg_temp as $$
  select case when jsonb_typeof(p) = 'object' then not exists (
    select 1 from jsonb_each(p) s
    where s.key = '' or jsonb_typeof(s.value) <> 'string' or s.value #>> '{}' in ('', s.key)
  ) else false end
$$;

-- What went into a kept portion: `recipeId` and `swaps`, nothing else.
create function private.is_made_of(p jsonb) returns boolean
language sql immutable strict set search_path = pg_catalog, pg_temp as $$
  select case when jsonb_typeof(p) = 'object' then coalesce(
    jsonb_typeof(p -> 'recipeId') = 'string' and p ->> 'recipeId' <> ''
      and private.is_swaps(p -> 'swaps')
      and p - array['recipeId', 'swaps'] = '{}', false
  ) else false end
$$;

-- The checks run with the rights of whoever writes.
grant execute on function private.is_swaps(jsonb), private.is_made_of(jsonb) to authenticated;

-- The answer about milk, and what is fine of foods with little lactose: one
-- group, so that the two never disagree. The list is there exactly for
-- `lactoseFree`, with each word at most once.
alter table public.people
  add column milk text check (milk in ('all', 'lactoseFree', 'none')),
  add column milk_fine text[] check (
    coalesce(array_ndims(milk_fine), 1) = 1
    and milk_fine <@ array['butter', 'ripened', 'hidden']
    and cardinality(milk_fine) = (milk_fine @> array['butter'])::int
      + (milk_fine @> array['ripened'])::int + (milk_fine @> array['hidden'])::int
  ),
  add check ((milk is not distinct from 'lactoseFree') = (milk_fine is not null));

-- With the dish and "cooked": an app that does not know of swaps clears them
-- where it changes those, and its pot counts as ordinary.
alter table public.batches add column swaps jsonb check (private.is_swaps(swaps));

update private.synced_tables set groups = groups || '{"milk": ["milk", "milk_fine"]}'
where name = 'people';
update private.synced_tables set groups = jsonb_set(groups, '{what}', (groups -> 'what') || '["swaps"]')
where name = 'batches';
select private.build_upsert('people'), private.build_upsert('batches');

select private.add_column('household_items', 'made_of', 'jsonb', 'madeOf');
alter table public.household_items add check (private.is_made_of(made_of));

-- "No milk at all" is `people.milk`, and comes only from there.
alter table public.exclusions add check (kind <> 'label' or ref <> 'lactose');
