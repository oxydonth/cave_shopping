-- Accounts, the person behind a session, the merge rule and the only two ways to
-- add a table or a column. Runs as caveshop_owner, like every migration.

-- Nobody may run a function unless a migration says so.
alter default privileges revoke execute on functions from public;

grant usage on schema public to authenticated;
grant usage on schema private to authenticated, caveshop_app, caveshop_offers;

create table private.migrations (
  name text primary key,
  sha256 text not null,
  applied_at timestamptz not null default now()
);

create table private.households (
  id uuid primary key default gen_random_uuid()
);

create table private.accounts (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  salt bytea not null check (length(salt) >= 16),
  -- SHA-256 of the scrypt result; never handed out.
  key_hash bytea not null check (length(key_hash) = 32),
  -- The phone's account in the private network, as the service's HMAC of it.
  network_hash bytea unique check (length(network_hash) = 32)
);

create table private.members (
  user_id uuid primary key references private.accounts on delete cascade,
  household_id uuid not null references private.households on delete cascade,
  person_id uuid,
  -- The person the server's owner took back from this account.
  revoked uuid,
  unique (household_id, person_id)
);

create table private.sessions (
  -- SHA-256 of the number in the cookie.
  token_hash bytea primary key check (length(token_hash) = 32),
  user_id uuid not null references private.accounts on delete cascade,
  created_at timestamptz not null default now(),
  last_used timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '180 days',
  -- The transaction in which the password was last checked.
  confirmed_tx xid8
);

create table private.attempts (
  name_hash bytea not null,
  network_hash bytea not null,
  failures int not null,
  -- Counted tries whose password has not been compared yet.
  open int not null,
  updated_at timestamptz not null,
  blocked_until timestamptz,
  primary key (name_hash, network_hash)
);

-- One row per household. Its lock makes commit order equal the order of numbers.
create table private.sync_clock (
  household_id uuid primary key references private.households on delete cascade,
  seq bigint not null default 0
);

create table private.epochs (
  n bigint generated always as identity primary key,
  household_id uuid not null references private.households on delete cascade,
  epoch uuid not null default gen_random_uuid(),
  kind text not null check (kind in ('new', 'wiped', 'restored')),
  at timestamptz not null default now(),
  unique (household_id, epoch)
);

create table private.meta (
  one boolean primary key default true check (one),
  -- Apps below this are asked to update.
  min_client int not null
);
insert into private.meta (min_client) values (1);

create table private.synced_tables (
  name text primary key,
  position int not null unique,
  fixed text[] not null,
  -- {group: [column, …]}, `life` included.
  groups jsonb not null,
  owner_column text,
  read_by text not null check (read_by in ('household', 'shareable', 'owner')),
  writer text not null check (writer in ('people', 'server')),
  upsert text not null default ''
);

-- The person ------------------------------------------------------------------

-- The service sets both for one transaction, as hex.
create function private.session_hash() returns bytea
language sql stable set search_path = pg_catalog, pg_temp as $$
  select decode(nullif(current_setting('caveshop.session', true), ''), 'hex')
$$;

create function private.network_hash() returns bytea
language sql stable set search_path = pg_catalog, pg_temp as $$
  select decode(nullif(current_setting('caveshop.network', true), ''), 'hex')
$$;

create function private.current_user_id() returns uuid
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select s.user_id
  from private.sessions s
  join private.accounts a on a.id = s.user_id
  where s.token_hash = private.session_hash()
    and a.network_hash = private.network_hash()
    and s.expires_at > now()
$$;

create function private.my_household() returns uuid
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select household_id from private.members where user_id = private.current_user_id()
$$;

create function private.my_person() returns uuid
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select person_id from private.members where user_id = private.current_user_id()
$$;

-- Who of the caller's household shares a table with the other person.
create function private.shared_people(p_table text) returns uuid[]
language plpgsql stable security definer set search_path = pg_catalog, pg_temp as $$
begin
  return coalesce((
    select array_agg(s.person_id)
    from public.person_shares s
    where s.household_id = private.my_household()
      and s.table_name = p_table and s.shared and not s.deleted
  ), '{}');
end $$;

-- Numbers ---------------------------------------------------------------------

create function private.next_seq(p_household uuid) returns bigint
language sql security definer set search_path = pg_catalog, pg_temp as $$
  update private.sync_clock set seq = seq + 1 where household_id = p_household returning seq
$$;

-- Holds the household until the transaction ends; returns the last number given.
create function private.lock_household() returns bigint
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  return (
    select c.seq from private.sync_clock c
    where c.household_id = private.my_household()
    for update
  );
end $$;

-- The merge rule --------------------------------------------------------------

create function private.merge_row() returns trigger
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  groups jsonb;
  g text;
  c text;
  v text;
  stamps jsonb := '{}';
  incoming jsonb;
  patch jsonb;
  forward boolean := false;
  now_ms bigint := floor(extract(epoch from clock_timestamp()) * 1000);
begin
  if new.household_id is distinct from private.my_household() then
    raise exception 'not this household' using errcode = '42501';
  end if;
  -- set_share: the other phone must get the row again, unchanged.
  if tg_op = 'UPDATE' and new.seq = -1 then
    new := old;
    new.seq := private.next_seq(old.household_id);
    return new;
  end if;

  select t.groups into groups from private.synced_tables t where t.name = tg_table_name;
  for g in select jsonb_object_keys(groups) loop
    v := new.stamps ->> g;
    -- A missing stamp counts as the lowest; only `life` must have one.
    if v is null and g <> 'life' then continue; end if;
    if v is null or v !~ '^[0-2]-[0-9]{13}-[0-9]{4}-[0-9a-f]{8}$' then
      raise exception 'malformed stamp' using errcode = '22023';
    end if;
    -- Far ahead of the server: now, with the next number as counter, so that the
    -- order of such changes stays.
    if substr(v, 3, 13)::bigint > now_ms + 120000 then
      v := substr(v, 1, 2) || lpad(now_ms::text, 13, '0') || '-'
        || lpad((
             (select k.seq + 1 from private.sync_clock k where k.household_id = new.household_id) % 10000
           )::text, 4, '0')
        || substr(v, 21);
    end if;
    stamps := stamps || jsonb_build_object(g, v);
  end loop;
  new.deleted := coalesce(new.deleted, false);

  if tg_op = 'INSERT' then
    new.stamps := stamps;
  else
    -- Start from the old row and copy each group whose stamp is higher.
    incoming := to_jsonb(new);
    patch := jsonb_build_object('stamps', old.stamps);
    for g in select jsonb_object_keys(groups) loop
      if coalesce(stamps ->> g, '') collate "C" > coalesce(old.stamps ->> g, '') collate "C" then
        forward := true;
        patch := jsonb_set(patch, array['stamps', g], to_jsonb(stamps ->> g));
        for c in select jsonb_array_elements_text(groups -> g) loop
          patch := patch || jsonb_build_object(c, incoming -> c);
        end loop;
      end if;
    end loop;
    if not forward then return old; end if;
    new := jsonb_populate_record(old, patch);
  end if;
  new.updated_at := now();
  new.seq := private.next_seq(new.household_id);
  return new;
end $$;

-- Tables written by the server only.
create function private.take_seq() returns trigger
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  new.updated_at := now();
  new.seq := private.next_seq(new.household_id);
  return new;
end $$;

-- Tables and columns ----------------------------------------------------------

create function private.build_upsert(p_table text) returns void
language plpgsql set search_path = pg_catalog, pg_temp as $$
declare
  cols text;
  sets text;
  key text;
begin
  select
    string_agg(format('%I', a.attname), ', ' order by a.attnum),
    string_agg(format('%1$I = excluded.%1$I', a.attname), ', ' order by a.attnum)
      filter (where a.attname not in ('household_id', 'id'))
  into cols, sets
  from pg_catalog.pg_attribute a
  where a.attrelid = format('public.%I', p_table)::regclass and a.attnum > 0 and not a.attisdropped;

  select case when t.owner_column is null then 'household_id, id'
              else format('household_id, %I, id', t.owner_column) end
  into key from private.synced_tables t where t.name = p_table;

  update private.synced_tables set upsert = format(
    'insert into public.%1$I as x (%2$s) select %2$s from jsonb_populate_record(null::public.%1$I, $1) '
      'on conflict (%3$s) do update set %4$s returning to_jsonb(x.*)',
    p_table, cols, key, sets)
  where name = p_table;
end $$;

-- `pull` is one statement over every table: several could see different states.
create function private.build_pull() returns void
language plpgsql set search_path = pg_catalog, pg_temp as $build$
declare parts text;
begin
  select string_agg(format(
    '(select %L::text as t, x.seq, to_jsonb(x.*) as r from public.%I x '
      'where x.household_id = h and x.seq > since order by x.seq limit 2001)', name, name),
    ' union all ' order by position)
  into parts from private.synced_tables;

  execute $head$
    create or replace function public.pull(p_since bigint, p_epoch uuid, p_client int, p_wipes uuid[] default '{}')
    returns jsonb language plpgsql stable security invoker set search_path = pg_catalog, pg_temp as $pull$
    declare
      head jsonb := private.context(p_epoch, p_client, p_wipes);
      since bigint := coalesce(p_since, 0);
      h uuid;
      found_rows jsonb;
    begin
      if head ->> 'status' <> 'ok' then return head; end if;
      h := (head ->> 'household_id')::uuid;
      with a as ($head$ || parts || $tail$),
      p as (select * from a order by seq limit 2001),
      k as (select * from p order by seq fetch first 2000 rows only)
      select jsonb_build_object(
        'rows', coalesce(jsonb_agg(jsonb_build_object('table', t, 'row', r) order by seq), '[]'),
        'next', coalesce(max(seq), since),
        'more', (select count(*) from p) > count(*))
      into found_rows from k;
      return head || found_rows;
    end $pull$
  $tail$;
  execute 'grant execute on function public.pull(bigint, uuid, int, uuid[]) to authenticated';
end $build$;

-- The only way to add a table. Create it with its own columns only, then call
-- this: it adds the standard columns, key, index, row-level security, grants,
-- policies and trigger. Every column is fixed or in exactly one merge group.
-- `position` puts parents before their children: push writes in this order, and
-- wiping deletes in reverse.
create function private.register_table(
  name text,
  "position" int,
  fixed text[],
  groups jsonb,
  owner text default null,
  read text default 'household',
  writer text default 'people'
) returns void
language plpgsql set search_path = pg_catalog, pg_temp as $$
#variable_conflict use_variable
declare
  t text := format('public.%I', name);
  all_groups jsonb := groups || '{"life": ["deleted"]}';
  key text;
  wrong text;
  household text := 'household_id = (select private.my_household())';
  own text;
  changes text;
begin
  if read not in ('household', 'shareable', 'owner') or writer not in ('people', 'server') then
    raise exception 'unknown read or writer';
  end if;
  if owner is null and read <> 'household' then raise exception 'rows of one person need an owner'; end if;
  if owner is not null and (writer <> 'people' or owner <> all (fixed)) then
    raise exception 'the owner column is a fixed column of a table that people write';
  end if;
  if groups ? 'life' then raise exception 'the group life is added here'; end if;

  execute format(
    'alter table %s '
    'add column household_id uuid not null references private.households on delete cascade, '
    'add column id uuid not null, '
    'add column deleted boolean not null default false, '
    'add column stamps jsonb not null default ''{}'', '
    'add column seq bigint not null, '
    'add column updated_at timestamptz not null default now()', t);

  -- Columns in none or two places, names listed that are no column, and names
  -- the phones could not give back.
  with listed as (
    select unnest(fixed) as col
    union all
    select jsonb_array_elements_text(value) from jsonb_each(all_groups)
  ),
  present as (
    select a.attname::text as col from pg_catalog.pg_attribute a
    where a.attrelid = t::regclass and a.attnum > 0 and not a.attisdropped
      and a.attname not in ('household_id', 'id', 'stamps', 'seq', 'updated_at')
  )
  select string_agg(col, ', ') into wrong from (
    select p.col from present p where (select count(*) from listed l where l.col = p.col) <> 1
    union
    select l.col from listed l where l.col not in (select p.col from present p)
    union
    select p.col from present p where p.col !~ '^[a-z][a-z0-9]*(_[a-z][a-z0-9]*)*$'
  ) bad;
  if wrong is not null then
    raise exception 'columns of %: not exactly fixed or in one group, or badly named: %', name, wrong;
  end if;

  key := case when owner is null then 'household_id, id' else format('household_id, %I, id', owner) end;
  execute format('alter table %s add primary key (%s)', t, key);
  execute format('create index on %s (household_id, seq)', t);
  execute format('alter table %s enable row level security', t);
  execute format('revoke all on %s from public', t);

  if writer = 'server' then
    execute format('grant select on %s to authenticated', t);
    execute format('create policy r on %s for select to authenticated using (%s)', t, household);
    execute format(
      'create trigger seq before insert or update on %s for each row execute function private.take_seq()', t);
  else
    -- Never delete: a removal is a flag, so that the other phone hears of it.
    execute format('grant select, insert, update on %s to authenticated', t);
    changes := household;
    if owner is not null then
      own := format('%I = (select private.my_person())', owner);
      changes := household || ' and ' || own;
    end if;
    execute format('create policy r on %s for select to authenticated using (%s)', t,
      case read
        when 'household' then household
        when 'owner' then changes
        else format('%s and (%s or %I = any ((select private.shared_people(%L))::uuid[]))',
                    household, own, owner, name)
      end);
    execute format('create policy i on %s for insert to authenticated with check (%s)', t, changes);
    execute format('create policy u on %s for update to authenticated using (%s) with check (%s)',
                   t, changes, changes);
    execute format(
      'create trigger merge before insert or update on %s for each row execute function private.merge_row()', t);
  end if;

  insert into private.synced_tables values (name, "position", fixed, all_groups, owner, read, writer);
  perform private.build_upsert(name);
  perform private.build_pull();
end $$;

-- The only way to add a column: nullable and a merge group of its own, so that an
-- app that does not know it can never clear it.
create function private.add_column(p_table text, p_column text, p_type regtype, p_group text) returns void
language plpgsql set search_path = pg_catalog, pg_temp as $$
begin
  if not exists (select 1 from private.synced_tables where name = p_table) then
    raise exception 'unknown table %', p_table;
  end if;
  if exists (select 1 from private.synced_tables where name = p_table and groups ? p_group) then
    raise exception 'a new column needs a group of its own';
  end if;
  if p_column !~ '^[a-z][a-z0-9]*(_[a-z][a-z0-9]*)*$' then raise exception 'badly named column'; end if;
  execute format('alter table public.%I add column %I %s', p_table, p_column, p_type);
  update private.synced_tables set groups = groups || jsonb_build_object(p_group, jsonb_build_array(p_column))
  where name = p_table;
  perform private.build_upsert(p_table);
end $$;

create function private.registry() returns setof private.synced_tables
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select * from private.synced_tables order by position
$$;

grant execute on function
  private.session_hash(), private.network_hash(), private.current_user_id(), private.my_household(),
  private.my_person(), private.shared_people(text), private.lock_household(), private.registry()
to authenticated;
