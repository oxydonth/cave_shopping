-- The offer job. Role caveshop_offers reaches these three functions and nothing
-- else. The job checks every offer before it hands it over.

-- One row per try: the daily limit and the run log, kept 90 days.
create table private.offer_runs (
  household_id uuid not null references private.households on delete cascade,
  chain text not null,
  at timestamptz not null default now(),
  done boolean not null default false,
  run jsonb not null default '{"state": "failed", "reason": "interrupted"}'
);

create function private.utc_text(p_at timestamptz) returns text
language sql stable set search_path = pg_catalog, pg_temp as $$
  select to_char(p_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
$$;

create function private.offer_job_config()
returns table (
  household_id uuid, chain text, enabled boolean, reader text, branch_code text, resumed_at text,
  state text, reason text, last_try text, robots_at text, failures int, food_counts int[]
)
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select c.household_id, c.slug, coalesce(c.enabled, false), c.reader, c.branch_code, c.resumed_at,
    coalesce(s.state, 'never'), s.reason, s.last_try, s.robots_at, coalesce(s.failures, 0),
    array(
      select (r.run -> 'counts' ->> 'food')::int
      from private.offer_runs r
      where r.household_id = c.household_id and r.chain = c.slug and r.done
        and r.run -> 'counts' ->> 'food' is not null
      order by r.at desc
      limit 8
    )
  from public.chains c
  left join public.offer_sources s on s.household_id = c.household_id and s.chain = c.slug
  where not c.deleted
$$;

-- Records the try before the first request: a run that is killed stays visible
-- and is not repeated the same day.
create function private.begin_offer_run(p_household uuid, p_chain text) returns boolean
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  started text := private.utc_text(now());
begin
  perform 1 from private.sync_clock k where k.household_id = p_household for update;
  if not exists (
    select 1 from public.chains c
    where c.household_id = p_household and c.slug = p_chain and c.enabled and not c.deleted
  ) then
    return false;
  end if;
  insert into public.offer_sources as s (household_id, id, chain, state, reason, last_try, failures)
  values (p_household, md5('source:' || p_chain)::uuid, p_chain, 'failed', 'interrupted', started, 1)
  on conflict (household_id, id) do update
    set state = 'failed', reason = 'interrupted', last_try = excluded.last_try,
        failures = coalesce(s.failures, 0) + 1
    where s.last_try is null
      or (s.last_try::timestamptz at time zone 'Europe/Berlin')::date
         < (now() at time zone 'Europe/Berlin')::date;
  if not found then return false; end if;
  delete from private.offer_runs r where r.at < now() - interval '90 days';
  insert into private.offer_runs (household_id, chain) values (p_household, p_chain);
  perform pg_catalog.pg_notify('caveshop', 'household:' || p_household);
  return true;
end $$;

-- Limits of a run that stand on their own, whatever the job has checked: a job
-- gone wrong, or whoever holds its role, cannot fill the database. A run over one
-- of them is refused whole. Internal: no grant.
create function private.check_offer_run(p_run jsonb) returns void
language plpgsql stable set search_path = pg_catalog, pg_temp as $$
declare
  offers jsonb := coalesce(p_run -> 'offers', '[]');
  coverage jsonb := coalesce(p_run -> 'coverage', '[]');
  weeks jsonb := coalesce(p_run -> 'withdrawIn', '[]');
  counts jsonb := coalesce(nullif(p_run -> 'counts', 'null'), '{}');
  -- A day, and for `at` a time with its zone: a cast alone also takes "now".
  day constant text := '^\d{4}-\d\d-\d\d';
  clock constant text := 'T\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d(:?\d\d)?)';
  ran date := (coalesce(
    case when p_run ->> 'at' ~ (day || clock || '$') then (p_run ->> 'at')::timestamptz end,
    now()) at time zone 'UTC')::date;
  over text;
begin
  if octet_length(p_run::text) > 5000000 then
    over := 'size';
  elsif jsonb_array_length(offers) > 3000 then
    over := 'offers';
  elsif jsonb_array_length(coverage) > 100 or jsonb_array_length(weeks) > 20
      or (select count(*) from jsonb_object_keys(counts)) > 30 then
    over := 'entries';
  elsif coalesce(p_run ->> 'state', '') not in ('ok', 'failed', 'refused')
      or length(p_run ->> 'reason') > 40 or length(p_run ->> 'at') > 40 or length(p_run ->> 'robotsAt') > 40
      or p_run ->> 'at' !~ (day || clock || '$')
      or p_run ->> 'robotsAt' !~ (day || '(' || clock || ')?$')
      or exists (select 1 from jsonb_object_keys(counts) k where length(k) > 40) then
    over := 'text';
  -- Counts are whole numbers, written as such: `offer_job_config` reads them so.
  elsif (p_run ->> 'ms')::numeric not between 0 and 3600000
      or exists (
        select 1 from jsonb_each(counts) c
        where jsonb_typeof(c.value) <> 'null'
          and not (jsonb_typeof(c.value) = 'number' and c.value #>> '{}' ~ '^([0-9]{1,6}|1000000)$')) then
    over := 'number';
  elsif ran not between date '2025-01-01' and date '2099-12-31'
      or (p_run ->> 'robotsAt')::timestamptz not between '2025-01-01Z' and '2099-12-31Z'
      or exists (
        select 1 from jsonb_array_elements_text(weeks) w
        where w is null or length(w) <> 10 or w::date not between ran - 62 and ran + 62) then
    over := 'date';
  else
    select c.over into over from (
      select case
        when length(x ->> 'validOn') <> 10 or (x ->> 'validOn') is null
          or (x ->> 'validOn')::date not between ran - 62 and ran + 62 then 'date'
        when coalesce(length(x ->> 'status'), 0) not between 1 and 20 then 'text'
      end as over
      from jsonb_array_elements(coverage) x
      union all
      select case
        when coalesce(length(x ->> 'id'), 0) not between 1 and 100
          or coalesce(length(x ->> 'title'), 0) not between 1 and 200
          or length(x ->> 'brand') > 200 or length(x ->> 'packText') > 200
          or length(x ->> 'articleNo') > 40 or length(x ->> 'condition') > 20 then 'text'
        when jsonb_array_length(coalesce(x -> 'hints', '[]')) > 50 or exists (
          select 1 from jsonb_array_elements_text(coalesce(x -> 'hints', '[]')) h
          where h is null or length(h) > 40) then 'hints'
        when (x ->> 'priceCents') is null or (x ->> 'priceCents')::numeric not between 1 and 100000
          or (x ->> 'usualCents')::numeric not between 1 and 100000 then 'price'
        when (x ->> 'packCount')::numeric not between 1 and 100
          or (x ->> 'fatPercent')::numeric not between 0 and 100 then 'number'
        when coalesce(jsonb_typeof(x -> 'pack'), 'null') <> 'null' and not coalesce(
          (x -> 'pack') - '{amount,unit,loose}'::text[] = '{}'
          and (x -> 'pack' ->> 'amount')::numeric > 0 and (x -> 'pack' ->> 'amount')::numeric <= 100000
          and (x -> 'pack' ->> 'unit') in ('g', 'ml', 'piece')
          and jsonb_typeof(x -> 'pack' -> 'loose') = 'boolean', false) then 'pack'
        when length(x ->> 'validFrom') <> 10 or length(x ->> 'validTo') <> 10
          or (x ->> 'validFrom') is null or (x ->> 'validTo') is null
          or (x ->> 'validFrom')::date not between ran - 62 and ran + 62
          or (x ->> 'validTo')::date not between (x ->> 'validFrom')::date and (x ->> 'validFrom')::date + 31
          then 'date'
      end
      from jsonb_array_elements(offers) x
    ) c
    where c.over is not null
    limit 1;
  end if;
  if over is not null then
    raise exception 'offer run over a limit: %', over using errcode = 'CS001';
  end if;
end $$;

create function private.replace_offers(p_household uuid, p_chain text, p_run jsonb) returns void
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  good boolean := coalesce(p_run ->> 'state', '') = 'ok';
  ran text := coalesce(p_run ->> 'at', private.utc_text(now()));
begin
  perform private.check_offer_run(p_run);
  perform 1 from private.sync_clock k where k.household_id = p_household for update;
  -- The log keeps what is known and checked above, nothing else.
  update private.offer_runs r set done = true, run = (
    select coalesce(jsonb_object_agg(e.key, e.value), '{}') from jsonb_each(p_run) e
    where e.key in ('state', 'reason', 'at', 'ms', 'robotsAt', 'withdrawIn', 'counts'))
  where r.household_id = p_household and r.chain = p_chain and not r.done
    and r.at > now() - interval '1 hour';
  if not found then raise exception 'no run was started' using errcode = '22023'; end if;

  if good then
    insert into public.offers as o (
      household_id, id, chain, title, brand, price_cents, usual_cents, pack, pack_count, pack_text,
      article_no, hints, fat_percent, valid_from, valid_to, valid_to_assumed, condition, source,
      fetched_at, withdrawn)
    select p_household, md5('offer:' || p_chain || ':' || (x ->> 'id'))::uuid, p_chain, x ->> 'title',
      x ->> 'brand', (x ->> 'priceCents')::int, (x ->> 'usualCents')::int,
      nullif(x -> 'pack', 'null'::jsonb), (x ->> 'packCount')::int, x ->> 'packText', x ->> 'articleNo',
      array(select jsonb_array_elements_text(coalesce(x -> 'hints', '[]'))),
      (x ->> 'fatPercent')::numeric, (x ->> 'validFrom')::date, (x ->> 'validTo')::date,
      (x ->> 'validToAssumed')::boolean, x ->> 'condition', 'auto', ran, false
    from jsonb_array_elements(p_run -> 'offers') x
    on conflict (household_id, id) do update set
      (title, brand, price_cents, usual_cents, pack, pack_count, pack_text, article_no, hints,
       fat_percent, valid_from, valid_to, valid_to_assumed, condition, fetched_at, withdrawn, deleted)
      = (excluded.title, excluded.brand, excluded.price_cents, excluded.usual_cents, excluded.pack,
         excluded.pack_count, excluded.pack_text, excluded.article_no, excluded.hints,
         excluded.fat_percent, excluded.valid_from, excluded.valid_to, excluded.valid_to_assumed,
         excluded.condition, excluded.fetched_at, false, false)
    -- Unchanged offers keep their number, so phones do not fetch them again.
    where (o.title, o.brand, o.price_cents, o.usual_cents, o.pack, o.pack_count, o.pack_text,
           o.article_no, o.hints, o.fat_percent, o.valid_from, o.valid_to, o.valid_to_assumed,
           o.condition, o.withdrawn, o.deleted)
      is distinct from
          (excluded.title, excluded.brand, excluded.price_cents, excluded.usual_cents, excluded.pack,
           excluded.pack_count, excluded.pack_text, excluded.article_no, excluded.hints,
           excluded.fat_percent, excluded.valid_from, excluded.valid_to, excluded.valid_to_assumed,
           excluded.condition, false, false);

    -- Missing offers go only in weeks that were read completely.
    update public.offers o set withdrawn = true
    where o.household_id = p_household and o.chain = p_chain and not o.withdrawn
      and o.valid_from - (extract(isodow from o.valid_from)::int - 1) in (
        select w::date from jsonb_array_elements_text(coalesce(p_run -> 'withdrawIn', '[]')) w)
      and o.id not in (
        select md5('offer:' || p_chain || ':' || (x ->> 'id'))::uuid
        from jsonb_array_elements(p_run -> 'offers') x);

    insert into public.offer_coverage as k (household_id, id, chain, valid_on, status, checked_at)
    select p_household, md5('coverage:' || p_chain || ':' || (x ->> 'validOn'))::uuid, p_chain,
      (x ->> 'validOn')::date, x ->> 'status', ran
    from jsonb_array_elements(coalesce(p_run -> 'coverage', '[]')) x
    on conflict (household_id, id) do update
      set status = excluded.status, checked_at = excluded.checked_at;
  end if;

  update public.offer_sources s set
    state = p_run ->> 'state',
    reason = p_run ->> 'reason',
    failures = case when good then 0 else s.failures end,
    last_good = case when good then ran else s.last_good end,
    food_count = case when good then (p_run -> 'counts' ->> 'food')::int else s.food_count end,
    robots_at = coalesce(p_run ->> 'robotsAt', s.robots_at)
  where s.household_id = p_household and s.chain = p_chain;
  perform pg_catalog.pg_notify('caveshop', 'household:' || p_household);
end $$;

grant execute on function
  private.offer_job_config(), private.begin_offer_run(uuid, text), private.replace_offers(uuid, text, jsonb)
to caveshop_offers;
