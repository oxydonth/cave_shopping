-- The shops a week was accepted with: docs/plans/WP-10.md, "Accepting". One row for each plan,
-- written by the phone that accepts; both phones read it and derive the same list from it. The
-- limits are far above what a week needs and keep anything else out.

create table public.accepted_weeks (
  plan_id uuid not null,
  -- By food: its shop, the grams it was compared for, the packs and what they may be bought with.
  choices jsonb check (jsonb_typeof(choices) = 'object' and octet_length(choices::text) <= 500000),
  totals jsonb check (jsonb_typeof(totals) = 'object' and octet_length(totals::text) <= 2500),
  -- The usual shop's estimate, if there is one.
  usual jsonb check (jsonb_typeof(usual) in ('object', 'null') and octet_length(usual::text) <= 500),
  accepted_at text check (length(accepted_at) <= 40)
);
select private.register_table('accepted_weeks', 72, '{plan_id}', '{
  "accepted": ["choices", "totals", "usual", "accepted_at"]
}');
alter table public.accepted_weeks
  add foreign key (household_id, plan_id) references public.week_plans (household_id, id);
