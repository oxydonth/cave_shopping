-- The head of every reply, `push`, "I am …" and sharing. `pull` is built by
-- private.build_pull whenever a table is added.

create function private.context(p_epoch uuid, p_client int, p_wipes uuid[]) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, pg_temp as $$
declare
  h uuid := private.my_household();
  wipes uuid[] := coalesce(array_remove(p_wipes, null), '{}');
  current_epoch uuid;
  status text := 'ok';
begin
  if h is null then return jsonb_build_object('status', 'no_household'); end if;
  select e.epoch into current_epoch from private.epochs e where e.household_id = h order by e.n desc limit 1;

  if coalesce(p_client, 0) < (select m.min_client from private.meta m) then
    status := 'upgrade';
  -- A wipe the phone has not heard of: it must not bring anything back. Whether it
  -- knows the epoch does not matter, only whether it knows the wipes.
  elsif p_epoch <> current_epoch and exists (
    select 1 from private.epochs e
    where e.household_id = h and e.kind = 'wiped' and e.epoch <> all (wipes)
  ) then
    status := 'reset';
  -- A wipe the server has not heard of: it was set up from an older copy.
  elsif exists (
    select 1 from unnest(wipes) w
    where not exists (select 1 from private.epochs e where e.household_id = h and e.epoch = w)
  ) then
    status := 'wipeUnknown';
  elsif p_epoch <> current_epoch then
    status := 'restored';
  end if;

  return jsonb_build_object(
    'status', status,
    'household_id', h,
    'person_id', private.my_person(),
    'revoked', (select m.revoked from private.members m where m.user_id = private.current_user_id()),
    'epoch', current_epoch,
    'wipes', (select coalesce(jsonb_agg(e.epoch order by e.n), '[]')
              from private.epochs e where e.household_id = h and e.kind = 'wiped'),
    'server_now', floor(extract(epoch from clock_timestamp()) * 1000)::bigint);
end $$;

-- The rows arrive as `json`: each is converted on its own, so that a NUL character
-- or half an emoji refuses that row only.
create function public.push(p_epoch uuid, p_client int, p_rows json, p_wipes uuid[] default '{}')
returns jsonb
language plpgsql security invoker set search_path = pg_catalog, pg_temp as $$
declare
  start_seq bigint;
  head jsonb;
  h uuid;
  item json;
  parsed jsonb;
  good jsonb[] := '{}';
  -- Arrays: appending to a jsonb value copies all of it, for every row.
  done jsonb[] := '{}';
  rejected jsonb[] := '{}';
  entry record;
  data jsonb;
  merged jsonb;
  to_household boolean := false;
  to_person boolean := false;
  i int := -1;
begin
  -- First the lock, then session and epoch: nothing lands in a household that was
  -- emptied in between.
  start_seq := private.lock_household();
  head := private.context(p_epoch, p_client, p_wipes);
  -- A phone that has not heard of a wipe writes nothing, not even one that has
  -- lost its epoch or never had one.
  if head ->> 'status' = 'ok' and exists (
    select 1 from jsonb_array_elements_text(head -> 'wipes') w
    where w.value::uuid <> all (coalesce(array_remove(p_wipes, null), '{}'))
  ) then
    head := head || '{"status": "reset"}';
  end if;
  if head ->> 'status' <> 'ok' then return head; end if;
  h := (head ->> 'household_id')::uuid;

  if json_typeof(p_rows) is distinct from 'array' then
    raise exception 'rows: not a list' using errcode = '22023';
  end if;
  if exists (select 1 from json_array_elements(p_rows) offset 2000 rows) then
    raise exception 'rows: more than 2000 rows' using errcode = '22023';
  end if;
  for item in select value from json_array_elements(p_rows) loop
    i := i + 1;
    begin
      parsed := item::jsonb;
      if jsonb_typeof(parsed -> 'row') is distinct from 'object' then
        rejected := rejected || jsonb_build_object(
          'index', i, 'table', parsed -> 'table', 'id', null, 'code', '22023');
      elsif not exists (select 1 from private.registry() r where r.name = parsed ->> 'table') then
        rejected := rejected || jsonb_build_object(
          'index', i, 'table', parsed -> 'table', 'id', parsed -> 'row' -> 'id', 'code', 'unknown_table');
      else
        good := good || (parsed || jsonb_build_object('index', i));
      end if;
    exception when data_exception then
      rejected := rejected || jsonb_build_object('index', i, 'table', null, 'id', null, 'code', sqlstate);
    end;
  end loop;

  -- Parents first.
  for entry in
    select g.value as item, r.name, r.read_by, r.writer, r.upsert
    from unnest(good) g(value)
    join private.registry() r on r.name = g.value ->> 'table'
    order by r.position, (g.value ->> 'index')::int
  loop
    data := entry.item -> 'row';
    if entry.writer = 'server' then
      rejected := rejected || jsonb_build_object(
        'index', entry.item -> 'index', 'table', entry.name, 'id', data -> 'id', 'code', 'read_only');
    elsif data ? 'household_id' and data ->> 'household_id' is distinct from h::text then
      rejected := rejected || jsonb_build_object(
        'index', entry.item -> 'index', 'table', entry.name, 'id', data -> 'id', 'code', '42501');
    else
      begin
        execute entry.upsert into merged
          using data || jsonb_build_object('household_id', h, 'seq', null, 'updated_at', null);
        done := done || jsonb_build_object('table', entry.name, 'row', merged);
        if (merged ->> 'seq')::bigint > start_seq then
          if entry.read_by = 'owner' or (entry.read_by = 'shareable' and not coalesce(
               (head ->> 'person_id')::uuid = any (private.shared_people(entry.name)), false)) then
            to_person := true;
          else
            to_household := true;
          end if;
        end if;
      exception when others then
        -- A bad value, a broken rule or a missing right refuses the row; anything
        -- else ends the call.
        if left(sqlstate, 2) not in ('22', '23', '42') then raise; end if;
        rejected := rejected || jsonb_build_object(
          'index', entry.item -> 'index', 'table', entry.name, 'id', data -> 'id', 'code', sqlstate);
      end;
    end if;
  end loop;

  -- The signal says only who should look. Person ids repeat in every household.
  if to_household then
    perform pg_catalog.pg_notify('caveshop', 'household:' || h);
  elsif to_person then
    perform pg_catalog.pg_notify('caveshop', 'person:' || h || ':' || (head ->> 'person_id'));
  end if;
  return head || jsonb_build_object('rows', to_jsonb(done), 'rejected', to_jsonb(rejected));
end $$;

-- Once per account, and only for an existing, free person.
create function private.claim_person(p_person uuid) returns boolean
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  h uuid := private.my_household();
begin
  if h is null then return false; end if;
  perform private.lock_household();
  if not exists (select 1 from public.people p where p.household_id = h and p.id = p_person and not p.deleted) then
    return false;
  end if;
  update private.members set person_id = p_person, revoked = nullif(revoked, p_person)
  where user_id = private.current_user_id() and person_id is null;
  return found;
exception when unique_violation then
  return false;
end $$;

-- Only for the caller's own person and for tables whose rows can be shared.
create function private.set_share(p_table text, p_on boolean) returns boolean
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  h uuid := private.my_household();
  me uuid;
  owner text;
  turned_on boolean := coalesce(p_on, false);
begin
  if h is null then return false; end if;
  perform private.lock_household();
  me := private.my_person();
  select t.owner_column into owner from private.synced_tables t where t.name = p_table and t.read_by = 'shareable';
  if me is null or owner is null then return false; end if;

  insert into public.person_shares as s (household_id, id, person_id, table_name, shared)
  values (h, md5(me::text || ':' || p_table)::uuid, me, p_table, turned_on)
  on conflict (household_id, id) do update set shared = excluded.shared, deleted = false
  where s.shared is distinct from excluded.shared or s.deleted;
  -- New numbers, or the other phone's cursor would skip the older rows.
  if turned_on then
    execute format('update public.%I set seq = -1 where household_id = $1 and %I = $2', p_table, owner)
      using h, me;
  end if;
  perform pg_catalog.pg_notify('caveshop', 'household:' || h);
  return true;
end $$;

grant execute on function
  private.context(uuid, int, uuid[]), private.claim_person(uuid), private.set_share(text, boolean),
  public.push(uuid, int, json, uuid[])
to authenticated;
