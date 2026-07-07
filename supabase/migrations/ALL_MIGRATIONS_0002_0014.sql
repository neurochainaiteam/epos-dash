-- =============================================================================
-- COMBINED migrations 0002 -> 0014  (run once, top to bottom, in Supabase SQL Editor)
-- Idempotent + RE-RUNNABLE: every create policy is preceded by drop policy if exists,
-- and all tables/columns use if not exists. Safe to run more than once.
-- =============================================================================


-- ----------------------------------------------------------------------------
-- 0002_user_permission_overrides.sql
-- ----------------------------------------------------------------------------
-- =============================================================================
-- Migration 0002 — per-user permission overrides
--
-- Adds a table for individual permission overrides keyed by user. Each row grants
-- (allowed = true) or revokes (allowed = false) a single permission key for one
-- user, layered on top of their role defaults. perm_key holds either a page key
-- (e.g. 'analytics') or a granular feature key (e.g. 'staff.wage').
--
-- The app currently persists these overrides in localStorage so it works without
-- the table; apply this migration to make them durable + shared across devices,
-- then switch AppContext's user-perms store to read/write here.
--
-- Reversible: see the down-migration at the bottom (commented).
-- Non-destructive: creates a new table only.
-- =============================================================================

create table if not exists public.user_permission_overrides (
  user_id    uuid    not null references public.profiles(id) on delete cascade,
  perm_key   text    not null,                 -- page key OR feature key
  allowed    boolean not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, perm_key)
);

create index if not exists user_permission_overrides_user_idx
  on public.user_permission_overrides (user_id);

alter table public.user_permission_overrides enable row level security;

-- A user can read their own overrides; a director can read everyone's.
drop policy if exists "user_perm_overrides: own read" on public.user_permission_overrides;
create policy "user_perm_overrides: own read" on public.user_permission_overrides for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "user_perm_overrides: director read all" on public.user_permission_overrides;
create policy "user_perm_overrides: director read all" on public.user_permission_overrides for select to authenticated
  using (exists (select 1 from public.profiles p
                 where p.id = auth.uid() and p.role = 'director'));

-- Only a director may grant/revoke overrides.
drop policy if exists "user_perm_overrides: director write" on public.user_permission_overrides;
create policy "user_perm_overrides: director write" on public.user_permission_overrides for all to authenticated
  using (exists (select 1 from public.profiles p
                 where p.id = auth.uid() and p.role = 'director'))
  with check (exists (select 1 from public.profiles p
                      where p.id = auth.uid() and p.role = 'director'));

-- ---- DOWN (reversible) ------------------------------------------------------
-- drop table if exists public.user_permission_overrides;

-- ----------------------------------------------------------------------------
-- 0003_profiles_director_update.sql
-- ----------------------------------------------------------------------------
-- =============================================================================
-- Migration 0003 — allow a director to change other users' roles
--
-- profiles has SELECT policies but no UPDATE policy, so role changes from the
-- User Permissions page can't persist to the DB (the app falls back to a local
-- role override until this is applied). This adds an UPDATE policy letting a
-- director update any profile row.
--
-- Reversible: drop the policy (see bottom). Non-destructive: policy only.
-- =============================================================================

drop policy if exists "profiles: director update" on public.profiles;
create policy "profiles: director update" on public.profiles for update to authenticated
  using (exists (select 1 from public.profiles p
                 where p.id = auth.uid() and p.role = 'director'))
  with check (exists (select 1 from public.profiles p
                      where p.id = auth.uid() and p.role = 'director'));

-- ---- DOWN (reversible) ------------------------------------------------------
-- drop policy "profiles: director update" on public.profiles;

-- ----------------------------------------------------------------------------
-- 0004_weekly_recommendations.sql
-- ----------------------------------------------------------------------------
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
drop policy if exists "weekly_recs: read" on public.weekly_recommendations;
create policy "weekly_recs: read" on public.weekly_recommendations for select to authenticated
  using (true);
drop policy if exists "weekly_recs: write" on public.weekly_recommendations;
create policy "weekly_recs: write" on public.weekly_recommendations for all to authenticated
  using (true) with check (true);

-- Optional housekeeping (safe, has a WHERE — run manually or on a schedule):
--   delete from public.weekly_recommendations where week_start < date_trunc('week', now())::date;

-- Reverse:
--   drop table if exists public.weekly_recommendations;

-- ----------------------------------------------------------------------------
-- 0005_orders_line_items.sql
-- ----------------------------------------------------------------------------
-- 0005_orders_line_items.sql
-- Granular customer-order capture: line items + STRUCTURED add-ons (not free
-- text), order status/customer fields, and a per-location sequential reference
-- counter. This is what Recommendations / basket analysis / evidence depend on.
--
-- NOT YET APPLIED. Reversible, non-destructive (additive columns + new tables;
-- no DROP/TRUNCATE/DELETE). Review, then run in Supabase → SQL Editor. Until
-- applied, the New Order flow persists the same shape in localStorage
-- (src/lib/ordersStore.js), so capture + all analytics work now.

-- 1. Extend the existing orders table (additive, safe defaults).
alter table public.orders add column if not exists status        text not null default 'new';
alter table public.orders add column if not exists customer_name text;
alter table public.orders add column if not exists notes         text;
alter table public.orders drop constraint if exists orders_status_check;
alter table public.orders add constraint orders_status_check
  check (status in ('new','preparing','completed','cancelled'));

-- 2. Line items — one row per menu item on an order.
create table if not exists public.order_line_items (
  id         uuid primary key default gen_random_uuid(),
  order_id   uuid not null references public.orders(id) on delete cascade,
  recipe_id  uuid references public.recipes(id),   -- link to the menu item where it exists
  item_name  text not null,                        -- name snapshot at order time
  qty        int  not null default 1 check (qty > 0),
  unit_price numeric(8,2)  not null default 0,
  line_total numeric(10,2) not null default 0,
  position   int  not null default 0,
  created_at timestamptz   not null default now()
);
create index if not exists order_line_items_order_idx  on public.order_line_items (order_id);
create index if not exists order_line_items_recipe_idx on public.order_line_items (recipe_id);

-- 3. Structured add-ons — one row per add-on on a line (granular, NOT free text).
create table if not exists public.line_item_addons (
  id           uuid primary key default gen_random_uuid(),
  line_item_id uuid not null references public.order_line_items(id) on delete cascade,
  name         text not null,
  price        numeric(8,2) not null default 0
);
create index if not exists line_item_addons_line_idx on public.line_item_addons (line_item_id);

-- 4. Per-location sequential reference counter (BRM-0001, LEI-0001, …).
create table if not exists public.order_counters (
  location_id text primary key references public.locations(id),
  last_seq    int not null default 0
);

-- RLS: authenticated read; manager+ write (mirrors the orders table's policy).
alter table public.order_line_items enable row level security;
alter table public.line_item_addons enable row level security;
alter table public.order_counters   enable row level security;

drop policy if exists "order_line_items: read" on public.order_line_items;
create policy "order_line_items: read" on public.order_line_items for select to authenticated using (true);
drop policy if exists "line_item_addons: read" on public.line_item_addons;
create policy "line_item_addons: read" on public.line_item_addons for select to authenticated using (true);
drop policy if exists "order_counters: read" on public.order_counters;
create policy "order_counters: read" on public.order_counters   for select to authenticated using (true);

drop policy if exists "order_line_items: mgr write" on public.order_line_items;
create policy "order_line_items: mgr write" on public.order_line_items for all to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('manager','director')))
  with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('manager','director')));
drop policy if exists "line_item_addons: mgr write" on public.line_item_addons;
create policy "line_item_addons: mgr write" on public.line_item_addons for all to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('manager','director')))
  with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('manager','director')));
drop policy if exists "order_counters: mgr write" on public.order_counters;
create policy "order_counters: mgr write" on public.order_counters for all to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('manager','director')))
  with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('manager','director')));

-- Reverse:
--   drop table if exists public.line_item_addons;
--   drop table if exists public.order_line_items;
--   drop table if exists public.order_counters;
--   alter table public.orders drop constraint if exists orders_status_check;
--   alter table public.orders drop column if exists status,
--     drop column if exists customer_name, drop column if exists notes;

-- ----------------------------------------------------------------------------
-- 0006_pnl_targets.sql
-- ----------------------------------------------------------------------------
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
drop policy if exists "pnl_targets: read" on public.pnl_targets;
create policy "pnl_targets: read" on public.pnl_targets for select to authenticated using (true);
drop policy if exists "pnl_targets: director write" on public.pnl_targets;
create policy "pnl_targets: director write" on public.pnl_targets for all to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'director'))
  with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'director'));

-- Reverse:
--   drop table if exists public.pnl_targets;

-- ----------------------------------------------------------------------------
-- 0007_recipe_ingredients_tags.sql
-- ----------------------------------------------------------------------------
-- 0007_recipe_ingredients_tags.sql
-- Proper recipe model: inventory-linked ingredients (qty + unit), menu section,
-- allergen/dietary tags and an optional target margin.
--
-- NOT YET APPLIED. Reversible, non-destructive (additive columns + new table).
-- Review, then run in Supabase → SQL Editor. Until applied, recipes created in
-- the app persist the same shape in localStorage (src/lib/recipesStore.js) and
-- cost is computed live from linked items × current inventory cost.

-- 1. Extend recipes (additive, safe defaults).
alter table public.recipes add column if not exists category          text;
alter table public.recipes add column if not exists allergens         text[] not null default '{}';
alter table public.recipes add column if not exists dietary           text[] not null default '{}';
alter table public.recipes add column if not exists target_margin_pct numeric;

-- 2. Recipe ↔ inventory-item links (one row per ingredient line). `recipe_unit`
--    may differ from the item's pricing unit (e.g. 200 g vs priced per kg);
--    costing converts where compatible. Portion cost is computed live, not
--    stored, so it always reflects current inventory prices.
create table if not exists public.recipe_ingredients (
  id                uuid primary key default gen_random_uuid(),
  recipe_id         uuid not null references public.recipes(id) on delete cascade,
  inventory_item_id uuid not null references public.inventory_items(id),
  qty               numeric(10,3) not null default 0,
  recipe_unit       text not null default '',
  position          int  not null default 0,
  created_at        timestamptz not null default now()
);
create index if not exists recipe_ingredients_recipe_idx on public.recipe_ingredients (recipe_id);
create index if not exists recipe_ingredients_item_idx   on public.recipe_ingredients (inventory_item_id);

alter table public.recipe_ingredients enable row level security;
drop policy if exists "recipe_ingredients: read" on public.recipe_ingredients;
create policy "recipe_ingredients: read" on public.recipe_ingredients for select to authenticated using (true);
drop policy if exists "recipe_ingredients: mgr write" on public.recipe_ingredients;
create policy "recipe_ingredients: mgr write" on public.recipe_ingredients for all to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('manager','director')))
  with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('manager','director')));

-- Reverse:
--   drop table if exists public.recipe_ingredients;
--   alter table public.recipes
--     drop column if exists category, drop column if exists allergens,
--     drop column if exists dietary,  drop column if exists target_margin_pct;

-- ----------------------------------------------------------------------------
-- 0008_waste_targets_dedup.sql
-- ----------------------------------------------------------------------------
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
drop policy if exists "waste_targets: read" on public.waste_targets;
create policy "waste_targets: read" on public.waste_targets for select to authenticated using (true);
drop policy if exists "waste_targets: manager write" on public.waste_targets;
create policy "waste_targets: manager write" on public.waste_targets for all to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('manager','director')))
  with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('manager','director')));

-- Reverse:
--   drop table if exists public.waste_targets;
--   drop index if exists public.waste_log_batch_uidx;
--   alter table public.waste_log drop column if exists batch_id, drop column if exists note;

-- ----------------------------------------------------------------------------
-- 0009_rota_timeoff_shifts.sql
-- ----------------------------------------------------------------------------
-- 0009_rota_timeoff_shifts.sql
-- Rota (director-assigned dated shifts), time-off request/approve flow, and
-- open-shift / swap requests. Reuses staff_members (role + wage = hourly rate).
--
-- NOT YET APPLIED. Reversible, non-destructive. Until applied these persist in
-- localStorage (src/lib/rotaStore.js).

-- Optional staff extras (additive).
alter table public.staff_members add column if not exists contact      text;
alter table public.staff_members add column if not exists availability jsonb not null default '{}';

-- Dated shift assignments (the rota). One row per staff member per shift.
create table if not exists public.shifts (
  id          uuid primary key default gen_random_uuid(),
  location_id text not null references public.locations(id),
  staff_id    uuid not null references public.staff_members(id) on delete cascade,
  date        date not null,
  start_time  text not null,           -- 'HH:MM'
  end_time    text not null,           -- 'HH:MM'
  note        text not null default '',
  created_at  timestamptz not null default now()
);
create index if not exists shifts_loc_date_idx on public.shifts (location_id, date);
create index if not exists shifts_staff_idx     on public.shifts (staff_id);

-- Time-off requests (staff request → director approves/declines).
create table if not exists public.time_off_requests (
  id          uuid primary key default gen_random_uuid(),
  location_id text not null references public.locations(id),
  staff_id    uuid not null references public.staff_members(id) on delete cascade,
  start_date  date not null,
  end_date    date not null,
  type        text not null default 'Holiday',   -- Holiday | Sick | Unavailable
  note        text not null default '',
  status      text not null default 'pending' check (status in ('pending','approved','declined')),
  created_at  timestamptz not null default now()
);
create index if not exists time_off_loc_idx on public.time_off_requests (location_id, status);

-- Open (unassigned) shifts staff can claim.
create table if not exists public.open_shifts (
  id          uuid primary key default gen_random_uuid(),
  location_id text not null references public.locations(id),
  date        date not null,
  start_time  text not null,
  end_time    text not null,
  claimed_by  uuid references public.staff_members(id),
  status      text not null default 'open' check (status in ('open','requested','filled')),
  created_at  timestamptz not null default now()
);

-- Swap requests between two staff for a shift (both + director approve).
create table if not exists public.swap_requests (
  id          uuid primary key default gen_random_uuid(),
  shift_id    uuid not null references public.shifts(id) on delete cascade,
  from_staff  uuid not null references public.staff_members(id),
  to_staff    uuid references public.staff_members(id),
  status      text not null default 'pending' check (status in ('pending','accepted','approved','declined')),
  created_at  timestamptz not null default now()
);

-- RLS: authenticated read; manager+ write (director-level checks done in-app).
do $$ begin
  perform 1;
end $$;
alter table public.shifts             enable row level security;
alter table public.time_off_requests  enable row level security;
alter table public.open_shifts        enable row level security;
alter table public.swap_requests      enable row level security;

drop policy if exists "shifts: read" on public.shifts;
create policy "shifts: read" on public.shifts            for select to authenticated using (true);
drop policy if exists "shifts: mgr write" on public.shifts;
create policy "shifts: mgr write" on public.shifts            for all to authenticated using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('manager','director'))) with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('manager','director')));
drop policy if exists "time_off: read" on public.time_off_requests;
create policy "time_off: read" on public.time_off_requests for select to authenticated using (true);
drop policy if exists "time_off: write" on public.time_off_requests;
create policy "time_off: write" on public.time_off_requests for all to authenticated using (true) with check (true);
drop policy if exists "open_shifts: read" on public.open_shifts;
create policy "open_shifts: read" on public.open_shifts       for select to authenticated using (true);
drop policy if exists "open_shifts: write" on public.open_shifts;
create policy "open_shifts: write" on public.open_shifts       for all to authenticated using (true) with check (true);
drop policy if exists "swaps: read" on public.swap_requests;
create policy "swaps: read" on public.swap_requests     for select to authenticated using (true);
drop policy if exists "swaps: write" on public.swap_requests;
create policy "swaps: write" on public.swap_requests     for all to authenticated using (true) with check (true);

-- Reverse:
--   drop table if exists public.swap_requests, public.open_shifts,
--     public.time_off_requests, public.shifts;
--   alter table public.staff_members drop column if exists contact, drop column if exists availability;

-- ----------------------------------------------------------------------------
-- 0010_expenses_recurring_receipts.sql
-- ----------------------------------------------------------------------------
-- 0010_expenses_recurring_receipts.sql
-- Extends the existing expenses table with recurrence + a receipt reference.
-- (P&L and Analytics already read this same table via fetchExpensesInRange —
-- expenses here are the single source of overheads. No parallel system.)
--
-- NOT YET APPLIED. Reversible, non-destructive. Until applied, recurrence
-- templates + receipt data-URLs persist in localStorage (src/lib/expensesExtras.js).

alter table public.expenses add column if not exists recurring         boolean not null default false;
alter table public.expenses add column if not exists recurrence_period text;      -- 'monthly' | 'annual'
alter table public.expenses add column if not exists recurrence_id     uuid;      -- groups generated instances of one series
alter table public.expenses add column if not exists receipt_url       text;      -- Supabase Storage path or URL

create index if not exists expenses_recurrence_idx on public.expenses (recurrence_id);

-- Receipt files: create a Storage bucket named 'receipts' in Supabase (Storage
-- UI or `insert into storage.buckets`), then store the object path in
-- receipt_url. Until Storage is set up, the app keeps a local data-URL preview.

-- Reverse:
--   alter table public.expenses drop column if exists recurring,
--     drop column if exists recurrence_period, drop column if exists recurrence_id,
--     drop column if exists receipt_url;

-- ----------------------------------------------------------------------------
-- 0011_campaigns_calllog.sql
-- ----------------------------------------------------------------------------
-- 0011_campaigns_calllog.sql
-- Real marketing campaigns / promo codes (the single source shared by the
-- Marketing page AND the Analytics promo block), redemption linkage on orders,
-- and a caller-ID call log. NOT YET APPLIED. Reversible, non-destructive.
-- Until applied, campaigns persist in localStorage (src/lib/campaignsStore.js).

-- Campaigns / promos.
create table if not exists public.campaigns (
  id           uuid primary key default gen_random_uuid(),
  location_id  text not null references public.locations(id),
  name         text not null,
  message      text not null default '',
  segment      text not null default 'All opted-in',   -- audience segment
  promo_code   text,                                    -- links to redeemed orders
  discount     text,                                    -- e.g. '15%' or '£5'
  schedule_at  timestamptz,
  sms_count    int not null default 0,
  sms_rate     numeric(6,3) not null default 0.04,      -- £ per SMS (configurable)
  status       text not null default 'scheduled' check (status in ('draft','scheduled','sending','sent','cancelled')),
  created_at   timestamptz not null default now()
);
create index if not exists campaigns_loc_idx on public.campaigns (location_id);
create index if not exists campaigns_code_idx on public.campaigns (promo_code);

-- Redemption linkage: an order records which promo code it used.
alter table public.orders add column if not exists promo_code text;
create index if not exists orders_promo_idx on public.orders (promo_code);

-- Caller-ID / call log (populated by a telephony integration later).
create table if not exists public.call_log (
  id            uuid primary key default gen_random_uuid(),
  location_id   text not null references public.locations(id),
  number        text not null,
  customer_name text,
  at            timestamptz not null default now(),
  duration_sec  int not null default 0,
  outcome       text,                    -- Answered | Missed | Voicemail
  order_id      uuid references public.orders(id),
  booking_id    uuid,
  created_at    timestamptz not null default now()
);
-- If call_log already exists (base schema) with date/time/caller_name columns,
-- the create above is skipped; add the columns this migration relies on so both
-- shapes converge. Additive, non-destructive.
alter table public.call_log add column if not exists customer_name text;
alter table public.call_log add column if not exists at            timestamptz not null default now();
alter table public.call_log add column if not exists order_id      uuid references public.orders(id);
alter table public.call_log add column if not exists booking_id    uuid;
create index if not exists call_log_loc_idx on public.call_log (location_id, at);

alter table public.campaigns enable row level security;
alter table public.call_log  enable row level security;
drop policy if exists "campaigns: read" on public.campaigns;
create policy "campaigns: read" on public.campaigns for select to authenticated using (true);
drop policy if exists "campaigns: mgr write" on public.campaigns;
create policy "campaigns: mgr write" on public.campaigns for all to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('manager','director')))
  with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('manager','director')));
drop policy if exists "call_log: read" on public.call_log;
create policy "call_log: read" on public.call_log for select to authenticated using (true);
drop policy if exists "call_log: write" on public.call_log;
create policy "call_log: write" on public.call_log for all to authenticated using (true) with check (true);

-- Reverse:
--   drop table if exists public.call_log;
--   drop table if exists public.campaigns;
--   alter table public.orders drop column if exists promo_code;

-- ----------------------------------------------------------------------------
-- 0012_floorplan_reservations.sql
-- ----------------------------------------------------------------------------
-- 0012_floorplan_reservations.sql
-- Floor plan (floors + tables with position/size/shape/capacity) and real
-- reservations (with table assignment + walk-in flag). NOT YET APPLIED.
-- Reversible, non-destructive. Until applied these persist in localStorage
-- (src/lib/floorStore.js).

create table if not exists public.floors (
  id          uuid primary key default gen_random_uuid(),
  location_id text not null references public.locations(id),
  name        text not null,
  position    int  not null default 0
);

create table if not exists public.floor_tables (
  id          uuid primary key default gen_random_uuid(),
  location_id text not null references public.locations(id),
  floor_id    uuid not null references public.floors(id) on delete cascade,
  number      int  not null,
  x           numeric not null default 0,
  y           numeric not null default 0,
  w           numeric not null default 80,
  h           numeric not null default 80,
  shape       text not null default 'square' check (shape in ('square','rectangle','circle','lshape')),
  capacity    int  not null default 4,
  unique (floor_id, number)
);

create table if not exists public.reservations (
  id           uuid primary key default gen_random_uuid(),
  location_id  text not null references public.locations(id),
  name         text not null,
  party_size   int  not null default 1,
  date         date not null,
  time         text not null,          -- 'HH:MM'
  duration_min int  not null default 90,
  contact      text,
  notes        text,
  table_id     uuid references public.floor_tables(id),
  walk_in      boolean not null default false,
  status       text not null default 'booked' check (status in ('booked','seated','completed','cancelled')),
  created_at   timestamptz not null default now()
);
create index if not exists reservations_loc_date_idx on public.reservations (location_id, date);

alter table public.floors enable row level security;
alter table public.floor_tables enable row level security;
alter table public.reservations enable row level security;
drop policy if exists "floors: read" on public.floors;
create policy "floors: read" on public.floors for select to authenticated using (true);
drop policy if exists "floors: mgr write" on public.floors;
create policy "floors: mgr write" on public.floors for all to authenticated using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('manager','director'))) with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('manager','director')));
drop policy if exists "floor_tables: read" on public.floor_tables;
create policy "floor_tables: read" on public.floor_tables for select to authenticated using (true);
drop policy if exists "floor_tables: mgr write" on public.floor_tables;
create policy "floor_tables: mgr write" on public.floor_tables for all to authenticated using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('manager','director'))) with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('manager','director')));
drop policy if exists "reservations: read" on public.reservations;
create policy "reservations: read" on public.reservations for select to authenticated using (true);
drop policy if exists "reservations: write" on public.reservations;
create policy "reservations: write" on public.reservations for all to authenticated using (true) with check (true);

-- Reverse:
--   drop table if exists public.reservations;
--   drop table if exists public.floor_tables;
--   drop table if exists public.floors;

-- ----------------------------------------------------------------------------
-- 0013_user_access_invites.sql
-- ----------------------------------------------------------------------------
-- 0013_user_access_invites.sql
-- Per-user access controls managed from the User Permissions page: active/
-- inactive status, per-branch location access, and a pending-invites table.
-- Reuses the EXISTING role/permission model (profiles.role + the override tables
-- from 0002/0003) — this only adds the missing per-user attributes.
--
-- NOT YET APPLIED. Reversible, non-destructive (soft status, no hard deletes).
-- Until applied these persist in localStorage
-- (neurochain.userLocations / userStatus / invitedUsers via AppContext).

-- 1. Active/inactive (soft) + which branches a user may see.
alter table public.profiles add column if not exists status          text not null default 'active' check (status in ('active','inactive'));
alter table public.profiles add column if not exists location_access  text[];   -- null = default (director: all; others: their location_id)

-- 2. Pending invites (real auth accounts are created via the auth admin API /
--    service-role key — the invite record + email send are the integration point).
create table if not exists public.user_invites (
  id           uuid primary key default gen_random_uuid(),
  email        text not null,
  name         text not null,
  role         text not null default 'staff',
  location_access text[],
  status       text not null default 'invited' check (status in ('invited','accepted','revoked')),
  invited_by   uuid references public.profiles(id),
  created_at   timestamptz not null default now()
);

alter table public.user_invites enable row level security;
-- Directors manage invites.
drop policy if exists "user_invites: director read" on public.user_invites;
create policy "user_invites: director read" on public.user_invites for select to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'director'));
drop policy if exists "user_invites: director write" on public.user_invites;
create policy "user_invites: director write" on public.user_invites for all to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'director'))
  with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'director'));

-- NOTE (lock-out safety): enforce in the app AND optionally with a trigger that
-- refuses to demote/deactivate the last active director. The app already guards
-- this (can't demote/deactivate/remove the last director, or revoke your own
-- User-Permissions access).

-- Reverse:
--   drop table if exists public.user_invites;
--   alter table public.profiles drop column if exists status, drop column if exists location_access;

-- ----------------------------------------------------------------------------
-- 0014_locations_add_manage.sql
-- ----------------------------------------------------------------------------
-- 0014_locations_add_manage.sql
-- Lets a Multisite customer add + manage branches: extra location fields and a
-- soft active/inactive status (deactivate hides a branch but KEEPS its history —
-- never hard-delete a location that has data). NOT YET APPLIED. Reversible,
-- non-destructive. Until applied, new/edited branches persist in localStorage
-- (neurochain.locations via src/data/mockData.js).

alter table public.locations add column if not exists status         text not null default 'active' check (status in ('active','inactive'));
alter table public.locations add column if not exists opening_hours  text;
alter table public.locations add column if not exists phone          text;
alter table public.locations add column if not exists email          text;
-- (address + cuisine already exist on locations.)

-- Adding a branch inserts a locations row (id is a text slug, e.g. 'digbeth');
-- everything else scopes off location_id automatically, starting empty. Plan
-- limits are read from billing data in-app (PLANS.locationLimit) — warn, not
-- block. Directors only (enforced in-app; add an RLS policy here when live).

-- Reverse:
--   alter table public.locations drop column if exists status,
--     drop column if exists opening_hours, drop column if exists phone,
--     drop column if exists email;
