-- The tables of this package. Each is created with its own columns only and then
-- registered; the groups are the conflict rule and match src/sync/tables.ts.
-- Columns outside `fixed` stay nullable: a phone may send a row without them.
-- Times are text, so that they come back exactly as they were sent.

create table public.people (
  position smallint not null check (position > 0),
  display_name text,
  language text check (language in ('en', 'de', 'fa')),
  daily_kcal numeric,
  protein_min_g numeric,
  slot_shares jsonb,
  buffer_kcal numeric,
  rules_answered boolean
);
select private.register_table('people', 10, '{position}', '{
  "name": ["display_name"],
  "language": ["language"],
  "target": ["daily_kcal", "protein_min_g", "slot_shares"],
  "buffer": ["buffer_kcal"],
  "rules": ["rules_answered"]
}');

-- Who shares what; written by private.set_share only.
create table public.person_shares (
  person_id uuid not null,
  table_name text not null,
  shared boolean not null
);
select private.register_table('person_shares', 11, '{person_id,table_name}',
  '{"share": ["shared"]}', writer => 'server');

create table public.exclusions (
  person_id uuid not null,
  kind text not null check (kind in ('label', 'recipe')),
  ref text not null
);
select private.register_table('exclusions', 20, '{person_id,kind,ref}', '{}');

create table public.avoids (
  person_id uuid not null,
  kind text not null check (kind in ('ingredient', 'family')),
  ref text not null,
  "when" text check ("when" in ('always', 'raw', 'cooked'))
);
select private.register_table('avoids', 21, '{person_id,kind,ref}', '{"when": ["when"]}');

create table public.usual_meals (
  person_id uuid not null,
  slot text not null check (slot in ('breakfast', 'lunch', 'snack')),
  recipe_id text,
  servings numeric check (servings >= 0)
);
select private.register_table('usual_meals', 22, '{person_id,slot}', '{"usual": ["recipe_id", "servings"]}');

create table public.settings (
  key text not null,
  value jsonb
);
select private.register_table('settings', 23, '{key}', '{"value": ["value"]}');

create table public.chains (
  slug text not null,
  name text,
  enabled boolean,
  branch_code text,
  reader text check (reader in ('auto', 'manual')),
  has_card boolean,
  has_app boolean,
  resumed_at text
);
select private.register_table('chains', 24, '{slug}', '{
  "name": ["name"],
  "enabled": ["enabled"],
  "branch": ["branch_code", "reader"],
  "cards": ["has_card", "has_app"],
  "resumed": ["resumed_at"]
}');

create table public.pots (
  name text,
  empty_g numeric check (empty_g >= 0)
);
select private.register_table('pots', 25, '{}', '{"name": ["name"], "weight": ["empty_g"]}');

create table public.week_plans (
  week_start date not null,
  shopping_day date,
  chosen boolean,
  chains text[]
);
select private.register_table('week_plans', 30, '{week_start}', '{
  "shoppingDay": ["shopping_day"],
  "chosen": ["chosen"],
  "chains": ["chains"]
}');

create table public.batches (
  plan_id uuid not null,
  recipe_id text,
  scale numeric check (scale >= 0),
  cooked_on date,
  cook_date date
);
select private.register_table('batches', 31, '{plan_id}', '{
  "what": ["recipe_id", "scale", "cooked_on"],
  "when": ["cook_date"]
}');
alter table public.batches
  add foreign key (household_id, plan_id) references public.week_plans (household_id, id);

create table public.meals (
  plan_id uuid not null,
  person_id uuid not null,
  date date not null,
  slot text not null check (slot in ('breakfast', 'lunch', 'dinner', 'snack')),
  kind text check (kind in ('batch', 'eatenOut', 'skipped')),
  batch_id uuid,
  share numeric check (share between 0 and 1),
  without text[],
  kcal_assumed numeric
);
select private.register_table('meals', 32, '{plan_id,person_id,date,slot}', '{
  "choice": ["kind", "batch_id", "share", "without", "kcal_assumed"]
}');
alter table public.meals
  add foreign key (household_id, plan_id) references public.week_plans (household_id, id),
  add foreign key (household_id, person_id) references public.people (household_id, id),
  add foreign key (household_id, batch_id) references public.batches (household_id, id);

create table public.guest_meals (
  plan_id uuid not null,
  date date not null,
  slot text not null check (slot in ('breakfast', 'lunch', 'dinner', 'snack')),
  batch_id uuid not null,
  servings numeric check (servings >= 0)
);
select private.register_table('guest_meals', 33, '{plan_id,date,slot,batch_id}', '{"servings": ["servings"]}');
alter table public.guest_meals
  add foreign key (household_id, plan_id) references public.week_plans (household_id, id),
  add foreign key (household_id, batch_id) references public.batches (household_id, id);

create table public.cook_logs (
  batch_id uuid not null,
  "group" text,
  cooked_on date,
  net_g numeric check (net_g >= 0),
  pot_id uuid
);
select private.register_table('cook_logs', 34, '{batch_id,group}', '{"log": ["cooked_on", "net_g", "pot_id"]}');
alter table public.cook_logs
  add foreign key (household_id, batch_id) references public.batches (household_id, id);

create table public.list_items (
  plan_id uuid,
  source text not null check (source in ('plan', 'manual')),
  list text not null check (list in ('week', 'stockUp')),
  part int not null,
  ingredient_id text,
  text text,
  packs jsonb,
  needed_g numeric,
  dropped boolean,
  chain text,
  checked boolean,
  checked_packs jsonb,
  finished jsonb
);
select private.register_table('list_items', 35, '{plan_id,source,list,part}', '{
  "what": ["ingredient_id", "text", "packs", "needed_g", "dropped"],
  "chain": ["chain"],
  "checked": ["checked", "checked_packs"],
  "finished": ["finished"]
}');
alter table public.list_items
  add foreign key (household_id, plan_id) references public.week_plans (household_id, id);

create table public.stock_lots (
  ingredient_id text not null,
  origin text not null check (origin in ('entry', 'bought', 'split')),
  ref text not null,
  number int not null,
  from_lot uuid,
  got_on date not null,
  pack_grams numeric not null check (pack_grams >= 0),
  place text check (place in ('fridge', 'freezer', 'cupboard')),
  moved_on date,
  thawed_on date,
  opened_on date,
  use_by date,
  use_by_for text check (use_by_for in ('closed', 'opened', 'frozen'))
);
select private.register_table('stock_lots', 40,
  '{ingredient_id,origin,ref,number,from_lot,got_on,pack_grams}', '{
  "place": ["place", "moved_on"],
  "thawed": ["thawed_on"],
  "opened": ["opened_on"],
  "useBy": ["use_by", "use_by_for"]
}');

create table public.stock_moves (
  lot_id uuid not null,
  kind text not null check (kind in ('add', 'count', 'use', 'waste', 'split')),
  ref text not null,
  op text not null,
  to_lot uuid,
  grams numeric check (grams >= 0),
  rough boolean
);
select private.register_table('stock_moves', 41, '{lot_id,kind,ref,op,to_lot}', '{"amount": ["grams", "rough"]}');
alter table public.stock_moves
  add foreign key (household_id, lot_id) references public.stock_lots (household_id, id);

create table public.household_items (
  text text,
  place text check (place in ('fridge', 'freezer', 'cupboard')),
  level text check (level in ('exact', 'plenty', 'some', 'low')),
  use_by date,
  grams numeric check (grams >= 0),
  thrown_on date
);
select private.register_table('household_items', 42, '{}', '{
  "text": ["text"],
  "place": ["place"],
  "level": ["level"],
  "useBy": ["use_by"],
  "grams": ["grams"],
  "thrown": ["thrown_on"]
}');

create table public.receipts (
  chain text,
  bought_on date,
  total_cents int,
  state text check (state in ('draft', 'done')),
  slip_key text,
  "distinct" boolean,
  plan_id uuid,
  trip int
);
select private.register_table('receipts', 50, '{}', '{
  "slip": ["chain", "bought_on", "total_cents"],
  "state": ["state", "slip_key"],
  "distinct": ["distinct"],
  "trip": ["plan_id", "trip"]
}');

create table public.receipt_lines (
  receipt_id uuid not null,
  kind text check (kind in ('item', 'nonFood', 'deposit', 'discount')),
  text text,
  packs numeric,
  pack_grams numeric,
  loose boolean,
  cents int,
  price_from text check (price_from in ('predicted', 'typed', 'confirmed')),
  promo boolean,
  usual_cents int,
  for_line_id uuid,
  ingredient_id text,
  title_key text,
  list_item_id uuid,
  to_stock boolean
);
select private.register_table('receipt_lines', 51, '{receipt_id}', '{
  "line": ["kind", "text", "packs", "pack_grams", "loose", "cents", "price_from", "promo", "usual_cents",
           "for_line_id"],
  "match": ["ingredient_id", "title_key", "list_item_id"],
  "stock": ["to_stock"]
}');
alter table public.receipt_lines
  add foreign key (household_id, receipt_id) references public.receipts (household_id, id);

create table public.price_points (
  chain text not null,
  ingredient_id text not null,
  seen_on date not null,
  source text not null check (source in ('receipt', 'shelf', 'leafletUsual', 'leafletOffer')),
  ref text not null,
  pack_grams numeric,
  pack_count int,
  loose boolean,
  organic boolean,
  price_cents int,
  promo boolean,
  title_key text
);
select private.register_table('price_points', 52, '{chain,ingredient_id,seen_on,source,ref}', '{
  "price": ["pack_grams", "pack_count", "loose", "organic", "price_cents", "promo", "title_key"]
}');

create table public.match_decisions (
  chain text not null,
  title_key text not null,
  ingredient_ids text[],
  verdict text check (verdict in ('is', 'never')),
  decided_by uuid,
  cents_per_kg numeric
);
select private.register_table('match_decisions', 53, '{chain,title_key}', '{
  "decision": ["ingredient_ids", "verdict", "decided_by", "cents_per_kg"]
}');

create table public.manual_offers (
  chain text,
  title text,
  brand text,
  price_cents int,
  usual_cents int,
  pack jsonb,
  pack_count int,
  pack_text text,
  article_no text,
  hints text[],
  fat_percent numeric,
  valid_from date,
  valid_to date,
  valid_to_assumed boolean,
  condition text check (condition in ('none', 'card', 'app', 'multiBuy')),
  source text check (source in ('auto', 'manual')),
  fetched_at text
);
select private.register_table('manual_offers', 54, '{}', '{
  "offer": ["chain", "title", "brand", "price_cents", "usual_cents", "pack", "pack_count", "pack_text",
            "article_no", "hints", "fat_percent", "valid_from", "valid_to", "valid_to_assumed", "condition",
            "source", "fetched_at"]
}');

create table public.manual_coverage (
  chain text not null,
  valid_on date not null,
  status text check (status in ('complete', 'partial', 'unchecked')),
  confirmed boolean,
  checked_at text
);
select private.register_table('manual_coverage', 55, '{chain,valid_on}', '{
  "coverage": ["status", "confirmed", "checked_at"]
}');

-- Weight, goals and what follows from them belong to one person. Weigh-ins can be
-- shared; the rest is the owner's alone. Both people read the ratings.
create table public.weight_entries (
  person_id uuid not null,
  date date not null,
  kg numeric check (kg between 20 and 400)
);
select private.register_table('weight_entries', 80, '{person_id,date}', '{"kg": ["kg"]}',
  owner => 'person_id', read => 'shareable');

create table public.weight_prefs (
  person_id uuid not null,
  enabled boolean,
  advice_on boolean,
  height_cm numeric,
  restart_on date,
  declined_on date,
  checked_kg numeric,
  checked_on date,
  hidden_too_fast_until date,
  hidden_falling_until date,
  hidden_unplanned_until date,
  hidden_underweight_until date
);
select private.register_table('weight_prefs', 81, '{person_id}', '{
  "enabled": ["enabled"],
  "adviceOn": ["advice_on"],
  "height": ["height_cm"],
  "restart": ["restart_on"],
  "declined": ["declined_on"],
  "checkedKg": ["checked_kg"],
  "checkedOn": ["checked_on"],
  "hiddenTooFast": ["hidden_too_fast_until"],
  "hiddenFalling": ["hidden_falling_until"],
  "hiddenUnplanned": ["hidden_unplanned_until"],
  "hiddenUnderweight": ["hidden_underweight_until"]
}', owner => 'person_id', read => 'owner');

create table public.weight_goals (
  person_id uuid not null,
  date date not null,
  goal text check (goal in ('none', 'lose', 'hold', 'gain'))
);
select private.register_table('weight_goals', 82, '{person_id,date}', '{"goal": ["goal"]}',
  owner => 'person_id', read => 'owner');

create table public.target_notes (
  person_id uuid not null,
  date date not null,
  daily_kcal numeric,
  buffer_kcal numeric,
  accepted_from numeric,
  answer text check (answer in ('accepted', 'seen'))
);
select private.register_table('target_notes', 83, '{person_id,date}', '{
  "numbers": ["daily_kcal", "buffer_kcal", "accepted_from"],
  "answer": ["answer"]
}', owner => 'person_id', read => 'owner');

create table public.ratings (
  person_id uuid not null,
  recipe_id text not null,
  value smallint check (value between -1 and 1),
  rated_on date not null
);
select private.register_table('ratings', 84, '{person_id,recipe_id}', '{"rating": ["value", "rated_on"]}',
  owner => 'person_id');

-- Written by the offer job only, through private.replace_offers.
create table public.offers (
  chain text not null,
  title text,
  brand text,
  price_cents int,
  usual_cents int,
  pack jsonb,
  pack_count int,
  pack_text text,
  article_no text,
  hints text[],
  fat_percent numeric,
  valid_from date,
  valid_to date,
  valid_to_assumed boolean,
  condition text check (condition in ('none', 'card', 'app', 'multiBuy')),
  source text,
  fetched_at text,
  withdrawn boolean
);
select private.register_table('offers', 90, '{chain}', '{
  "offer": ["title", "brand", "price_cents", "usual_cents", "pack", "pack_count", "pack_text",
            "article_no", "hints", "fat_percent", "valid_from", "valid_to", "valid_to_assumed", "condition",
            "source", "fetched_at", "withdrawn"]
}', writer => 'server');

create table public.offer_coverage (
  chain text not null,
  valid_on date not null,
  status text check (status in ('complete', 'partial', 'unchecked')),
  checked_at text
);
select private.register_table('offer_coverage', 91, '{chain,valid_on}',
  '{"coverage": ["status", "checked_at"]}', writer => 'server');

create table public.offer_sources (
  chain text not null,
  state text check (state in ('ok', 'failed', 'refused', 'never')),
  reason text,
  last_try text,
  last_good text,
  food_count int,
  failures int,
  robots_at text
);
select private.register_table('offer_sources', 92, '{chain}', '{
  "source": ["state", "reason", "last_try", "last_good", "food_count", "failures", "robots_at"]
}', writer => 'server');
