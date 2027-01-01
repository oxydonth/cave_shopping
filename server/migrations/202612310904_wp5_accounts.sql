-- Sign-in, wiping, and what only the server's owner may do. The service hashes
-- passwords with scrypt; the database stores SHA-256 of the result and compares.

-- Sign-in ----------------------------------------------------------------------

-- Whoever writes for one account locks its row first, then counts tries, then
-- touches sessions, so that no two of them can wait for each other.

-- Counts the try before anything is compared; returns the seconds to wait.
create function private.attempt_begin(p_name text, p_network bytea) returns int
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  hashed bytea := sha256(convert_to(p_name, 'UTF8'));
  a private.attempts;
begin
  if p_network is null then raise exception 'no network' using errcode = '22023'; end if;
  delete from private.attempts where updated_at < now() - interval '1 day';
  insert into private.attempts as t (name_hash, network_hash, failures, open, updated_at)
  values (hashed, p_network, 1, 1, now())
  on conflict (name_hash, network_hash) do update set
    failures = case
      when t.blocked_until > now() then t.failures
      when t.blocked_until is not null or t.updated_at < now() - interval '15 minutes' then 1
      else t.failures + 1 end,
    open = case
      when t.blocked_until > now() then t.open
      when t.blocked_until is not null or t.updated_at < now() - interval '15 minutes' then 1
      else t.open + 1 end,
    updated_at = case when t.blocked_until > now() then t.updated_at else now() end,
    blocked_until = case when t.blocked_until > now() then t.blocked_until end
  returning * into a;
  if a.blocked_until is not null then return ceil(extract(epoch from a.blocked_until - now())); end if;
  -- The fifth try is still compared; the pause starts with it.
  if a.failures >= 5 then
    update private.attempts set blocked_until = now() + interval '15 minutes'
    where name_hash = hashed and network_hash = p_network;
  end if;
  return 0;
end $$;

-- One comparison for each counted try, so that parallel guesses gain nothing.
create function private.check_key(p_user uuid, p_name text, p_network bytea, p_key bytea) returns boolean
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  hashed bytea := sha256(convert_to(p_name, 'UTF8'));
begin
  update private.attempts set open = open - 1
  where name_hash = hashed and network_hash = p_network and open > 0;
  if not found then return false; end if;
  if exists (select 1 from private.accounts where id = p_user and name = p_name and key_hash = sha256(p_key)) then
    delete from private.attempts where name_hash = hashed and network_hash = p_network;
    return true;
  end if;
  return false;
end $$;

-- `salt` is null for an unknown name; the service invents one and goes on alike.
create function private.signin_start(p_name text, p_network bytea) returns table (wait_s int, salt bytea)
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  wait int := private.attempt_begin(p_name, p_network);
begin
  return query select wait, case when wait = 0 then (select a.salt from private.accounts a where a.name = p_name) end;
end $$;

create function private.signin_finish(
  p_name text, p_network bytea, p_key bytea, p_token_hash bytea, p_old_hash bytea, p_confirm boolean default false
) returns text
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  a private.accounts;
begin
  select * into a from private.accounts where name = p_name for no key update;
  if not private.check_key(a.id, p_name, p_network, p_key) then return 'wrong'; end if;
  -- Only after a correct password: one network account belongs to one account.
  if a.network_hash is distinct from p_network and (
    a.network_hash is not null or exists (select 1 from private.accounts where network_hash = p_network)
  ) then
    return 'other_phone';
  end if;
  if a.network_hash is null and not coalesce(p_confirm, false) then return 'confirm'; end if;
  begin
    update private.accounts set network_hash = p_network where id = a.id;
  -- Another account took this network account at the same moment.
  exception when unique_violation then
    return 'other_phone';
  end;
  delete from private.sessions where token_hash = p_old_hash or expires_at < now();
  insert into private.sessions (token_hash, user_id) values (p_token_hash, a.id);
  delete from private.sessions where user_id = a.id and token_hash not in (
    select token_hash from private.sessions where user_id = a.id
    order by (token_hash = p_token_hash) desc, created_at desc limit 10);
  return 'ok';
end $$;

-- Before the password of the signed-in person is checked again.
create function private.password_start() returns table (wait_s int, salt bytea)
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  a private.accounts;
  wait int;
begin
  select * into a from private.accounts where id = private.current_user_id();
  if a.id is null then return; end if;
  wait := private.attempt_begin(a.name, private.network_hash());
  return query select wait, case when wait = 0 then a.salt end;
end $$;

-- A right answer counts for the running transaction only.
create function private.password_confirm(p_key bytea) returns boolean
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  a private.accounts;
begin
  select * into a from private.accounts where id = private.current_user_id() for no key update;
  if a.id is null or not private.check_key(a.id, a.name, private.network_hash(), p_key) then return false; end if;
  update private.sessions set confirmed_tx = pg_current_xact_id() where token_hash = private.session_hash();
  return true;
end $$;

create function private.password_change(p_key bytea, p_salt bytea, p_key_hash bytea, p_token_hash bytea)
returns boolean
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  me uuid := private.current_user_id();
begin
  if not private.password_confirm(p_key) then return false; end if;
  update private.accounts set salt = p_salt, key_hash = p_key_hash where id = me;
  delete from private.sessions where user_id = me;
  insert into private.sessions (token_hash, user_id) values (p_token_hash, me);
  perform pg_catalog.pg_notify('caveshop', 'sessions');
  return true;
end $$;

-- Ends the session that the cookie names, under whatever network login: a
-- session that could not be ended would work again once that login is back.
create function private.signout() returns void
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  delete from private.sessions where token_hash = private.session_hash();
  if found then perform pg_catalog.pg_notify('caveshop', 'sessions'); end if;
end $$;

create function private.session_info()
returns table (user_id uuid, name text, household_id uuid, person_id uuid, renewed boolean)
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
#variable_conflict use_column
declare
  me uuid := private.current_user_id();
  was_renewed boolean;
begin
  if me is null then return; end if;
  update private.sessions s set last_used = now(), expires_at = now() + interval '180 days'
  where s.token_hash = private.session_hash() and s.last_used < now() - interval '1 day';
  was_renewed := found;
  return query
    select a.id, a.name, m.household_id, m.person_id, was_renewed
    from private.accounts a left join private.members m on m.user_id = a.id
    where a.id = me;
end $$;

grant execute on function
  private.session_info(), private.signin_start(text, bytea),
  private.signin_finish(text, bytea, bytea, bytea, bytea, boolean), private.password_start(),
  private.password_confirm(bytea), private.password_change(bytea, bytea, bytea, bytea), private.signout()
to caveshop_app;

-- Wiping -----------------------------------------------------------------------

create function private.password_confirmed() returns boolean
language sql security definer set search_path = pg_catalog, pg_temp as $$
  select exists (
    select 1 from private.sessions
    where token_hash = private.session_hash() and user_id = private.current_user_id()
      and confirmed_tx = pg_current_xact_id()
  )
$$;

-- Every synced row of one household, children first. No grant: internal.
create function private.erase_household(p_household uuid) returns void
language plpgsql set search_path = pg_catalog, pg_temp as $$
declare
  t record;
begin
  for t in select name from private.synced_tables order by position desc loop
    execute format('delete from public.%I where household_id = $1', t.name) using p_household;
  end loop;
  delete from private.offer_runs where household_id = p_household;
  update private.members set person_id = null where household_id = p_household;
end $$;

-- "Delete all data". Accounts stay.
create function private.wipe_household() returns boolean
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  h uuid := private.my_household();
begin
  perform private.lock_household();
  if h is null or not private.password_confirmed() then
    raise exception 'denied' using errcode = '42501';
  end if;
  perform private.erase_household(h);
  insert into private.epochs (household_id, kind) values (h, 'wiped');
  perform pg_catalog.pg_notify('caveshop', 'household:' || h);
  return true;
end $$;

-- Answers `wipeUnknown`: the phone knows of wipes made after the server's copy.
create function private.settle_wipe(p_wipes uuid[], p_keep_deleted boolean) returns boolean
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  h uuid := private.my_household();
begin
  perform private.lock_household();
  if h is null or not private.password_confirmed() then
    raise exception 'denied' using errcode = '42501';
  end if;
  if cardinality(p_wipes) > 100 or p_keep_deleted is null or not exists (
    select 1 from unnest(p_wipes) w
    where w is not null and not exists (select 1 from private.epochs e where e.household_id = h and e.epoch = w)
  ) then
    return false;
  end if;
  if p_keep_deleted then perform private.erase_household(h); end if;
  insert into private.epochs (household_id, epoch, kind)
  select h, w, case when p_keep_deleted then 'wiped' else 'restored' end
  from (select w, min(i) as i from unnest(p_wipes) with ordinality u(w, i) where w is not null group by w) u
  where not exists (select 1 from private.epochs e where e.household_id = h and e.epoch = u.w)
  order by i;
  insert into private.epochs (household_id, kind) values (h, 'restored');
  perform pg_catalog.pg_notify('caveshop', 'household:' || h);
  return true;
end $$;

-- The service confirms the password as caveshop_app, then wipes as `authenticated`
-- in the same transaction.
grant execute on function private.wipe_household(), private.settle_wipe(uuid[], boolean) to authenticated;

-- The server's owner only: no grants -------------------------------------------

create function private.create_household(p_names text[], p_salts bytea[], p_hashes bytea[]) returns uuid
language plpgsql set search_path = pg_catalog, pg_temp as $$
declare
  h uuid;
begin
  insert into private.households default values returning id into h;
  insert into private.sync_clock (household_id) values (h);
  insert into private.epochs (household_id, kind) values (h, 'new');
  with created as (
    insert into private.accounts (name, salt, key_hash)
    select n, s, k from unnest(p_names, p_salts, p_hashes) q(n, s, k)
    returning id
  )
  insert into private.members (user_id, household_id) select id, h from created;
  return h;
end $$;

-- A new password; ends the sessions and the network binding.
create function private.reset_account(p_name text, p_salt bytea, p_key_hash bytea) returns boolean
language plpgsql set search_path = pg_catalog, pg_temp as $$
declare
  u uuid;
begin
  update private.accounts set salt = p_salt, key_hash = p_key_hash, network_hash = null
  where name = p_name returning id into u;
  if u is null then return false; end if;
  delete from private.sessions where user_id = u;
  delete from private.attempts where name_hash = sha256(convert_to(p_name, 'UTF8'));
  perform pg_catalog.pg_notify('caveshop', 'sessions');
  return true;
end $$;

-- Corrects a wrong "I am …": that person's private rows and shares go, the link
-- is cleared and remembered, so that the wrong phone erases its copy.
create function private.unclaim(p_name text) returns boolean
language plpgsql set search_path = pg_catalog, pg_temp as $$
declare
  m private.members;
  t record;
begin
  select x.* into m from private.members x join private.accounts a on a.id = x.user_id where a.name = p_name;
  if m.person_id is null then return false; end if;
  perform 1 from private.sync_clock k where k.household_id = m.household_id for update;
  for t in select name, owner_column from private.synced_tables where read_by <> 'household' loop
    execute format('delete from public.%I where household_id = $1 and %I = $2', t.name, t.owner_column)
      using m.household_id, m.person_id;
  end loop;
  -- Turned off rather than deleted, so that the other phone hears of it.
  update public.person_shares set shared = false
  where household_id = m.household_id and person_id = m.person_id and shared;
  update private.members set person_id = null, revoked = m.person_id where user_id = m.user_id;
  perform pg_catalog.pg_notify('caveshop', 'household:' || m.household_id);
  return true;
end $$;

create function private.list_epochs() returns jsonb
language sql stable set search_path = pg_catalog, pg_temp as $$
  select coalesce(
    jsonb_agg(jsonb_build_object('household_id', household_id, 'epoch', epoch, 'kind', kind, 'at', at) order by n),
    '[]')
  from private.epochs
$$;

-- Run on a restored copy before the service starts, with list_epochs() of the
-- database it replaces.
create function private.after_restore(p_old jsonb default '[]') returns void
language plpgsql set search_path = pg_catalog, pg_temp as $$
begin
  delete from private.sessions;
  delete from private.attempts;
  -- A new machine has a new server key, so old bindings could never match.
  update private.accounts set network_hash = null;
  update public.person_shares set shared = false where shared;
  -- Wipes made after the copy count as undone: the owner agreed to that.
  insert into private.epochs (household_id, epoch, kind, at)
  select h.id, (o.v ->> 'epoch')::uuid, 'restored', (o.v ->> 'at')::timestamptz
  from jsonb_array_elements(p_old) with ordinality o(v, i)
  join private.households h on h.id = (o.v ->> 'household_id')::uuid
  where not exists (
    select 1 from private.epochs e where e.household_id = h.id and e.epoch = (o.v ->> 'epoch')::uuid)
  order by o.i;
  insert into private.epochs (household_id, kind) select id, 'restored' from private.households;
end $$;
