-- The prices a shop publishes for its own range, written by the price job. The tries of
-- that job lie in private.offer_runs under the chain with "#prices" behind it, so a
-- wipe takes them and the offer job's history never sees them.

create table public.shop_prices (
  chain text not null,
  article_no text,
  title text,
  brand text,
  price_cents int,
  pack jsonb,
  pack_count int,
  pack_text text,
  hints text[],
  fat_percent numeric,
  seen_on date
);
select private.register_table('shop_prices', 93, '{chain}', '{
  "price": ["article_no", "title", "brand", "price_cents", "pack", "pack_count", "pack_text", "hints", "fat_percent",
            "seen_on"]
}', writer => 'server');

create function private.price_job_config()
returns table (
  household_id uuid, chain text, enabled boolean, refused boolean,
  state text, last_try text, failures int, product_counts int[],
  refused_at text, resumed_at text, held jsonb
)
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select c.household_id, c.slug, coalesce(c.enabled, false) and coalesce(c.reader = 'auto', false),
    -- a refusal of either job holds until "turn on again"
    coalesce(s.state = 'refused' and coalesce(c.resumed_at, '') <= coalesce(s.last_try, ''), false),
    last.state, last.at,
    (select count(*)::int from private.offer_runs r
     where r.household_id = c.household_id and r.chain = c.slug || '#prices'
       and r.run ->> 'state' is distinct from 'ok'
       and r.at > coalesce((
         select max(g.at) from private.offer_runs g
         where g.household_id = r.household_id and g.chain = r.chain and g.run ->> 'state' = 'ok'),
         '-infinity')),
    array(
      select (r.run -> 'counts' ->> 'products')::int
      from private.offer_runs r
      where r.household_id = c.household_id and r.chain = c.slug || '#prices'
        and r.run ->> 'state' = 'ok'
      order by r.at desc
      limit 8
    ),
    case when s.state = 'refused' then s.last_try end,
    c.resumed_at,
    -- recent rows only, so that a run refused as a jump does not stand in the way for ever
    (select coalesce(jsonb_object_agg(o.article_no, o.price_cents), '{}')
     from public.shop_prices o
     where o.household_id = c.household_id and o.chain = c.slug and not o.deleted
       and o.article_no is not null and o.seen_on > (now() at time zone 'Europe/Berlin')::date - 35)
  from public.chains c
  left join public.offer_sources s on s.household_id = c.household_id and s.chain = c.slug
  left join lateral (
    select r.run ->> 'state' as state, private.utc_text(r.at) as at from private.offer_runs r
    where r.household_id = c.household_id and r.chain = c.slug || '#prices'
    order by r.at desc
    limit 1
  ) last on true
  where not c.deleted
$$;

create function private.begin_price_run(p_household uuid, p_chain text) returns boolean
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  perform 1 from private.sync_clock k where k.household_id = p_household for update;
  if not exists (
    select 1 from public.chains c
    where c.household_id = p_household and c.slug = p_chain and c.enabled and not c.deleted
  ) or exists (
    select 1 from private.offer_runs r
    where r.household_id = p_household and r.chain = p_chain || '#prices'
      and (r.at at time zone 'Europe/Berlin')::date >= (now() at time zone 'Europe/Berlin')::date
  ) then
    return false;
  end if;
  insert into private.offer_runs (household_id, chain) values (p_household, p_chain || '#prices');
  return true;
end $$;

-- Stores a run. Nothing is taken away because it is missing: a price goes out by its age.
create function private.replace_shop_prices(p_household uuid, p_chain text, p_run jsonb) returns void
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  products jsonb := coalesce(p_run -> 'products', '[]');
  today date := (now() at time zone 'Europe/Berlin')::date;
  ran text := private.utc_text(now());
begin
  -- Limits of a run that stand on their own, whatever the job has checked.
  if octet_length(p_run::text) > 3000000 or jsonb_array_length(products) > 3000
      or coalesce(p_run ->> 'state', '') not in ('ok', 'failed', 'refused', 'jumped')
      or length(p_run ->> 'reason') > 40
      or octet_length((p_run -> 'counts')::text) > 1000
      or (p_run -> 'counts' ->> 'products') !~ '^[0-9]{1,6}$'
      or exists (
        select 1 from jsonb_array_elements(products) x
        where coalesce(length(x ->> 'articleNo'), 0) not between 1 and 20
          or coalesce(length(x ->> 'title'), 0) not between 1 and 200
          or length(x ->> 'brand') > 200 or length(x ->> 'packText') > 200
          or jsonb_array_length(coalesce(x -> 'hints', '[]')) > 50
          or exists (
            select 1 from jsonb_array_elements_text(coalesce(x -> 'hints', '[]')) h
            where h is null or length(h) > 40)
          or (x ->> 'priceCents') is null or (x ->> 'priceCents')::numeric not between 1 and 100000
          or (x ->> 'packCount')::numeric not between 1 and 100
          or (x ->> 'fatPercent')::numeric not between 0 and 100
          or (coalesce(jsonb_typeof(x -> 'pack'), 'null') <> 'null' and not coalesce(
            (x -> 'pack') - '{amount,unit,loose}'::text[] = '{}'
            and (x -> 'pack' ->> 'amount')::numeric > 0 and (x -> 'pack' ->> 'amount')::numeric <= 100000
            and (x -> 'pack' ->> 'unit') in ('g', 'ml', 'piece')
            and jsonb_typeof(x -> 'pack' -> 'loose') = 'boolean', false))) then
    raise exception 'price run over a limit' using errcode = 'CS001';
  end if;
  perform 1 from private.sync_clock k where k.household_id = p_household for update;
  update private.offer_runs r set done = true, run = (
    select coalesce(jsonb_object_agg(e.key, e.value), '{}') from jsonb_each(p_run) e
    where e.key in ('state', 'reason', 'counts'))
  where r.household_id = p_household and r.chain = p_chain || '#prices' and not r.done
    and r.at > now() - interval '1 hour';
  if not found then raise exception 'no run was started' using errcode = '22023'; end if;

  if p_run ->> 'state' = 'ok' then
    insert into public.shop_prices as o (
      household_id, id, chain, article_no, title, brand, price_cents, pack, pack_count, pack_text, hints,
      fat_percent, seen_on)
    select p_household, md5('shop:' || p_chain || ':' || (x ->> 'articleNo'))::uuid, p_chain,
      x ->> 'articleNo', x ->> 'title', x ->> 'brand', (x ->> 'priceCents')::int, nullif(x -> 'pack', 'null'::jsonb),
      (x ->> 'packCount')::int, x ->> 'packText',
      array(select jsonb_array_elements_text(coalesce(x -> 'hints', '[]'))),
      (x ->> 'fatPercent')::numeric, today
    from jsonb_array_elements(products) x
    on conflict (household_id, id) do update set
      (article_no, title, brand, price_cents, pack, pack_count, pack_text, hints, fat_percent, seen_on, deleted)
      = (excluded.article_no, excluded.title, excluded.brand, excluded.price_cents, excluded.pack, excluded.pack_count,
         excluded.pack_text, excluded.hints, excluded.fat_percent, excluded.seen_on, false);
    -- as the price book forgets
    update public.shop_prices o set deleted = true
    where o.household_id = p_household and o.chain = p_chain and not o.deleted and o.seen_on < today - 365;
  elsif p_run ->> 'state' = 'refused' then
    -- the shop refused: the offer job stops too, and the household sees it
    insert into public.offer_sources as s (household_id, id, chain, state, reason, last_try, failures)
    values (p_household, md5('source:' || p_chain)::uuid, p_chain, 'refused', p_run ->> 'reason', ran, 1)
    on conflict (household_id, id) do update
      set state = 'refused', reason = excluded.reason, last_try = excluded.last_try;
  end if;
  perform pg_catalog.pg_notify('caveshop', 'household:' || p_household);
end $$;

-- As in the migration of the offer job, but for one thing: a run that began before a
-- refusal must not end it with its own "ok".
create or replace function private.replace_offers(p_household uuid, p_chain text, p_run jsonb) returns void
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
    -- the run began as 'failed', so 'refused' here is the price job's answer of meanwhile
    state = case when s.state = 'refused' then s.state else p_run ->> 'state' end,
    reason = case when s.state = 'refused' then s.reason else p_run ->> 'reason' end,
    failures = case when good then 0 else s.failures end,
    last_good = case when good then ran else s.last_good end,
    food_count = case when good then (p_run -> 'counts' ->> 'food')::int else s.food_count end,
    robots_at = coalesce(p_run ->> 'robotsAt', s.robots_at)
  where s.household_id = p_household and s.chain = p_chain;
  perform pg_catalog.pg_notify('caveshop', 'household:' || p_household);
end $$;

grant execute on function
  private.price_job_config(), private.begin_price_run(uuid, text),
  private.replace_shop_prices(uuid, text, jsonb)
to caveshop_offers;
