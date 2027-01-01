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
-- where it changes those, and its pot counts as ordinary. With them what they
-- were worked out from, a version and a fingerprint, which says nothing else.
alter table public.batches
  add column swaps jsonb check (private.is_swaps(swaps)),
  add column swaps_for text check (swaps_for ~ '^[1-9][0-9]{0,2}:[0-9a-f]{1,64}$');

update private.synced_tables set groups = groups || '{"milk": ["milk", "milk_fine"]}'
where name = 'people';
update private.synced_tables set groups = jsonb_set(groups, '{what}', (groups -> 'what') || '["swaps", "swaps_for"]')
where name = 'batches';
select private.build_upsert('people'), private.build_upsert('batches');

select private.add_column('household_items', 'made_of', 'jsonb', 'madeOf');
alter table public.household_items add check (private.is_made_of(made_of));

-- "No milk at all" is `people.milk`, and comes only from there. An older database,
-- also a restored one, may say it with a label: that becomes the answer first, as
-- of when it was ticked. A label that was taken back just goes. The trigger knows
-- of no household here, so the number for the phones is given by hand.
alter table public.people disable trigger merge;
update public.people p set
  milk = 'none',
  stamps = p.stamps || jsonb_build_object('milk', e.at),
  seq = private.next_seq(p.household_id),
  updated_at = now()
from (
  select household_id, person_id, max(stamps ->> 'life' collate "C") as at
  from public.exclusions
  where kind = 'label' and ref = 'lactose' and not deleted
  group by household_id, person_id
) e
where p.household_id = e.household_id and p.id = e.person_id;
alter table public.people enable trigger merge;

delete from public.exclusions where kind = 'label' and ref = 'lactose';
alter table public.exclusions add check (kind <> 'label' or ref <> 'lactose');
