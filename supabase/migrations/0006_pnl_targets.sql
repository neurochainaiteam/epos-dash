-- 0006_pnl_targets.sql
-- Per-location P&L targets / budget (revenue, net-margin %, COGS, labour,
-- overheads) for the "budget vs actual" comparison on the P&L page.
--
-- NOT YET APPLIED. Reversible, non-destructive. Review, then run in
-- Supabase → SQL Editor. Until applied, targets persist in localStorage
-- (src/lib/targetsStore.js), so budget-vs-actual works now.
--
-- Key/value shape (one row per location per metric) so new target lines can be
-- added without a schema change.

create table if not exists public.pnl_targets (
  location_id  text    not null references public.locations(id),
  metric       text    not null,   -- 'revenue' | 'netMarginPct' | 'cogs' | 'labour' | 'overheads'
  target_value numeric not null,
  updated_at   timestamptz not null default now(),
  primary key (location_id, metric)
);

alter table public.pnl_targets enable row level security;

-- Read for any signed-in user; only directors set targets.
create policy "pnl_targets: read" on public.pnl_targets for select to authenticated using (true);
create policy "pnl_targets: director write" on public.pnl_targets for all to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'director'))
  with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'director'));

-- Reverse:
--   drop table if exists public.pnl_targets;
