-- "Took the ordinary one": docs/plans/lactose-free.md, "Sold out". The foods of
-- which a person took the ordinary product for a pot. A group of its own, so
-- that what the other phone writes about dish and amount does not take it away.
select private.add_column('batches', 'ordinary', 'text[]', 'ordinary');
alter table public.batches add check (
  coalesce(array_ndims(ordinary), 1) = 1
  and array_position(ordinary, null) is null
  and '' <> all (ordinary)
);
