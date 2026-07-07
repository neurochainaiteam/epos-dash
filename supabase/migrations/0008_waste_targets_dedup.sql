-- 0008_waste_targets_dedup.sql
-- Waste page: a per-location target waste %, and a de-dup key so auto-logged
-- expired batches aren't counted twice. (The waste_log table + FIFO
-- deplete_item_stock() already exist and are reused as-is.)
--
-- NOT YET APPLIED. Reversible, non-destructive. Until applied, the target and
-- the "already auto-wasted batch" set persist in localStorage
-- (src/lib/wasteExtras.js).

-- 1. De-dup key: link an auto-logged waste row to the expired batch that caused
--    it, so re-running the expiry sweep can't double-count. Also a free-text note.
alter table public.waste_log add column if not exists batch_id uuid references public.inventory_batches(id);
alter table public.waste_log add column if not exists note text not null default '';
create unique index if not exists waste_log_batch_uidx on public.waste_log (batch_id) where batch_id is not null;

-- 2. Per-location target waste %.
create table if not exists public.waste_targets (
  location_id text primary key references public.locations(id),
  target_pct  numeric not null default 3,
  updated_at  timestamptz not null default now()
);
alter table public.waste_targets enable row level security;
create policy "waste_targets: read" on public.waste_targets for select to authenticated using (true);
create policy "waste_targets: manager write" on public.waste_targets for all to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('manager','director')))
  with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('manager','director')));

-- Reverse:
--   drop table if exists public.waste_targets;
--   drop index if exists public.waste_log_batch_uidx;
--   alter table public.waste_log drop column if exists batch_id, drop column if exists note;
