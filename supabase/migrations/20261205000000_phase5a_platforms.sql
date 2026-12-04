-- Phase 5a: platforms (docs/contract.md sections 5 and 11 "Phase 5a" B2;
-- D-117..D-124). Append-only (D-19): earlier migrations are never edited.
-- Runs ONCE as one script in the Supabase SQL Editor, after
-- 20261204000000_phase4_test_engine.sql; every statement is guarded so an
-- accidental re-run is harmless. Creates no extensions and no cron jobs.
-- Holds no secret values.
--
-- Owner design change 2026-12-04: analysis is platform-neutral, so only
-- flows get a platform (chosen at generate). Safe on existing data: the
-- column gets the constant default 'n8n' (no table rewrite on Postgres 11+),
-- so every existing flow reads 'n8n', which passes the check. The check lists the four known ids
-- (PLATFORM_IDS); which of them are live is a code rule, so making a platform
-- live needs no migration. No index: the column is never filtered alone.
-- RLS, grants, delete_project, expire_stale_jobs and claim_job are unchanged.

alter table public.flows add column if not exists platform text not null default 'n8n';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'flows_platform_check'
      and conrelid = 'public.flows'::regclass
  ) then
    alter table public.flows
      add constraint flows_platform_check
      check (platform in ('n8n', 'make', 'activepieces', 'zapier'));
  end if;
end
$$;
