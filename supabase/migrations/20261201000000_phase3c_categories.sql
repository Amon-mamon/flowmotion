-- Phase 3c: automation category, size estimate and "How it works" on
-- recommendations (docs/contract.md sections 5 and 11 "Phase 3c"; D-72..D-74).
-- Append-only (D-19): earlier migrations are never edited. Runs ONCE as one
-- script in the Supabase SQL Editor, after 20261126000000_phase3_flows.sql;
-- every statement is guarded so an accidental re-run is harmless. Creates no
-- extensions and no cron jobs. Holds no secret values.
--
-- Safe on existing data: the three columns are nullable with no default, so
-- adding them rewrites nothing and every existing row passes the checks (all
-- null). No backfill: older rows read as category "other", no size estimate,
-- no "How it works". No index, no RLS or function change, nothing on flows.

alter table public.recommendations add column if not exists category text;
alter table public.recommendations add column if not exists size_estimate text;
alter table public.recommendations add column if not exists how_it_works jsonb;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'recommendations_category_check'
      and conrelid = 'public.recommendations'::regclass
  ) then
    alter table public.recommendations
      add constraint recommendations_category_check
      check (category is null or category in (
        'reminders', 'notifications', 'reports', 'customer_emails', 'data_sync',
        'monitoring', 'approvals', 'integrations', 'other'
      ));
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'recommendations_size_estimate_check'
      and conrelid = 'public.recommendations'::regclass
  ) then
    alter table public.recommendations
      add constraint recommendations_size_estimate_check
      check (size_estimate is null or size_estimate in ('quick', 'standard', 'advanced'));
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'recommendations_how_it_works_check'
      and conrelid = 'public.recommendations'::regclass
  ) then
    alter table public.recommendations
      add constraint recommendations_how_it_works_check
      check (how_it_works is null or jsonb_typeof(how_it_works) = 'object');
  end if;
end
$$;
