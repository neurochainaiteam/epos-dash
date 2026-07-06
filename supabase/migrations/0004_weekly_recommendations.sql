-- 0004_weekly_recommendations.sql
-- Durable store for the weekly Recommendations set: one generated payload per
-- (week, location). The app generates once per week from that week's data and
-- reads it back; only the current week is shown (old weeks are pruned client-
-- side today, or can be deleted server-side — see the optional cleanup below).
--
-- NOT YET APPLIED. Reversible, non-destructive. Review, then run in
-- Supabase → SQL Editor. Until applied, the app persists the same
-- { weekId, locationId, generatedAt, cards } shape in localStorage
-- (src/lib/weeklyRecs.js), so the feature already works.

create table if not exists public.weekly_recommendations (
  id           uuid primary key default gen_random_uuid(),
  week_start   date        not null,              -- Monday (UK local) identifying the week
  location_id  text        not null,              -- branch id ('bham'/'leic'/'cov') or 'all' rollup
  generated_at timestamptz not null default now(),
  payload      jsonb       not null,              -- the generated cards array (same shape as the UI)
  unique (week_start, location_id)                -- one set per week per location (upsert target)
);

-- location_id is intentionally NOT a FK to public.locations(id): it also stores
-- the 'all' rollup value, which isn't a real location row.

create index if not exists weekly_recommendations_week_idx
  on public.weekly_recommendations (week_start);

alter table public.weekly_recommendations enable row level security;

-- Any signed-in user of the branch may read/regenerate the current week's set.
create policy "weekly_recs: read"
  on public.weekly_recommendations for select to authenticated
  using (true);
create policy "weekly_recs: write"
  on public.weekly_recommendations for all to authenticated
  using (true) with check (true);

-- Optional housekeeping (safe, has a WHERE — run manually or on a schedule):
--   delete from public.weekly_recommendations where week_start < date_trunc('week', now())::date;

-- Reverse:
--   drop table if exists public.weekly_recommendations;
