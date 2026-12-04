-- Phase 5a: one active flow per recommendation PER PLATFORM (owner answer
-- OQ-51 = A, 2026-12-04). Append-only (D-19): 20261205000000 is not edited.
-- Runs ONCE as one script in the Supabase SQL Editor, after
-- 20261205000000_phase5a_platforms.sql (it needs flows.platform). Guarded:
-- a re-run finds the index already on (recommendation_id, platform) and does
-- nothing. Creates no extensions and no cron jobs. Holds no secret values.
--
-- Safe on existing data: the new key (recommendation_id, platform) is wider
-- than the old one (recommendation_id), so every row that satisfied the old
-- index satisfies the new one. The drop and re-create run in one DO block
-- (one transaction), so no committed state is without the index. flows is a
-- small table; the brief lock during the build is acceptable.
-- POST /api/recommendations/generate turns a racing insert's unique violation
-- into "A flow for <Label> already exists for this recommendation."
-- RLS, grants, delete_project, expire_stale_jobs and claim_job are unchanged.

do $$
begin
  if not exists (
    select 1 from pg_indexes
    where schemaname = 'public'
      and tablename = 'flows'
      and indexname = 'flows_active_recommendation_key'
      and indexdef like '%(recommendation_id, platform)%'
  ) then
    drop index if exists public.flows_active_recommendation_key;
    create unique index flows_active_recommendation_key
      on public.flows (recommendation_id, platform)
      where status in ('generating', 'ready');
  end if;
end
$$;
