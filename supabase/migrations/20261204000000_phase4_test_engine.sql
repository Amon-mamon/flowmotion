-- Phase 4: test engine before export (docs/contract.md sections 5 and 11
-- "Phase 4" B2; D-102..D-110). Append-only (D-19): earlier migrations are
-- never edited. Runs ONCE as one script in the Supabase SQL Editor, after
-- 20261201000000_phase3c_categories.sql; every statement is guarded so an
-- accidental re-run is harmless. Creates no extensions and no cron jobs.
-- Holds no secret values.
--
-- Safe on existing data: flows.test_spec is nullable with no default (Phase 3
-- flows stay null until their first test run); flow_test_runs.source gets the
-- constant default 'generation' (no table rewrite on Postgres 11+), and no
-- run rows exist before Phase 4 (results default '{}' passes the object
-- check). RLS, grants, delete_project, expire_stale_jobs and claim_job are
-- unchanged: test runs cascade with their flow, clients keep select only,
-- and every write goes through the service role.

alter table public.flows add column if not exists test_spec jsonb;

alter table public.flow_test_runs
  add column if not exists source text not null default 'generation';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'flows_test_spec_object'
      and conrelid = 'public.flows'::regclass
  ) then
    alter table public.flows
      add constraint flows_test_spec_object
      check (test_spec is null or jsonb_typeof(test_spec) = 'object');
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'flow_test_runs_source_check'
      and conrelid = 'public.flow_test_runs'::regclass
  ) then
    alter table public.flow_test_runs
      add constraint flow_test_runs_source_check
      check (source in ('generation', 'user'));
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'flow_test_runs_results_object'
      and conrelid = 'public.flow_test_runs'::regclass
  ) then
    alter table public.flow_test_runs
      add constraint flow_test_runs_results_object
      check (jsonb_typeof(results) = 'object');
  end if;
end
$$;

-- Newest run per flow (FlowDetail.latestTestRun, the list's testLevel /
-- testPassed, and the keep-newest-10 retention delete).
create index if not exists flow_test_runs_flow_id_created_at_idx
  on public.flow_test_runs (flow_id, created_at desc);
