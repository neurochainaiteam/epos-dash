-- 0016_multitenant.sql  — PHASE 1: secure multi-tenant foundation
-- Adds an "organizations" (client) layer, stamps every table with org_id, backfills
-- all existing data into one org, and walls each table so a signed-in user can only
-- ever touch their own org's rows (platform admins excepted). Existing role policies
-- are left intact; a RESTRICTIVE policy AND-s the org wall on top. Reversible-ish
-- (drop the org_isolation policies + columns). Run inside one transaction.
begin;

-- ── A. organizations table ────────────────────────────────────────────────
create table if not exists public.organizations (
  id         uuid primary key default gen_random_uuid(),
  name       text not null,
  slug       text unique,
  plan       text not null default 'starter',
  status     text not null default 'active',
  created_at timestamptz not null default now()
);
alter table public.organizations enable row level security;

-- ── B. profiles gain org_id + platform-admin flag ─────────────────────────
alter table public.profiles add column if not exists org_id uuid references public.organizations(id);
alter table public.profiles add column if not exists is_platform_admin boolean not null default false;

-- ── C. helper functions (SECURITY DEFINER → bypass RLS, no recursion) ──────
create or replace function public.current_org_id() returns uuid
  language sql stable security definer set search_path = public as $fn$
  select org_id from public.profiles where id = auth.uid()
$fn$;

create or replace function public.is_platform_admin() returns boolean
  language sql stable security definer set search_path = public as $fn$
  select coalesce((select is_platform_admin from public.profiles where id = auth.uid()), false)
$fn$;

-- A row is reachable if it's in your org, OR you're a NeuroChain platform admin.
create or replace function public.app_org_access(row_org uuid) returns boolean
  language sql stable security definer set search_path = public as $fn$
  select public.is_platform_admin() or (row_org is not null and row_org = public.current_org_id())
$fn$;

-- ── D. org_id column on every data table (auto-stamped from the actor's org) ─
alter table public.best_sellers add column if not exists org_id uuid references public.organizations(id);
alter table public.bookings add column if not exists org_id uuid references public.organizations(id);
alter table public.call_log add column if not exists org_id uuid references public.organizations(id);
alter table public.campaigns add column if not exists org_id uuid references public.organizations(id);
alter table public.checklist_completions add column if not exists org_id uuid references public.organizations(id);
alter table public.checklist_schedules add column if not exists org_id uuid references public.organizations(id);
alter table public.clock_ins add column if not exists org_id uuid references public.organizations(id);
alter table public.daily_revenue_series add column if not exists org_id uuid references public.organizations(id);
alter table public.daily_snapshots add column if not exists org_id uuid references public.organizations(id);
alter table public.expenses add column if not exists org_id uuid references public.organizations(id);
alter table public.floor_tables add column if not exists org_id uuid references public.organizations(id);
alter table public.floors add column if not exists org_id uuid references public.organizations(id);
alter table public.holidays add column if not exists org_id uuid references public.organizations(id);
alter table public.hourly_revenue add column if not exists org_id uuid references public.organizations(id);
alter table public.ingredient_price_history add column if not exists org_id uuid references public.organizations(id);
alter table public.ingredient_trends add column if not exists org_id uuid references public.organizations(id);
alter table public.inventory_batches add column if not exists org_id uuid references public.organizations(id);
alter table public.inventory_items add column if not exists org_id uuid references public.organizations(id);
alter table public.line_item_addons add column if not exists org_id uuid references public.organizations(id);
alter table public.locations add column if not exists org_id uuid references public.organizations(id);
alter table public.open_shifts add column if not exists org_id uuid references public.organizations(id);
alter table public.order_counters add column if not exists org_id uuid references public.organizations(id);
alter table public.order_line_items add column if not exists org_id uuid references public.organizations(id);
alter table public.order_modifiers add column if not exists org_id uuid references public.organizations(id);
alter table public.orders add column if not exists org_id uuid references public.organizations(id);
alter table public.permission_overrides add column if not exists org_id uuid references public.organizations(id);
alter table public.platform_accounts add column if not exists org_id uuid references public.organizations(id);
alter table public.pnl_targets add column if not exists org_id uuid references public.organizations(id);
alter table public.receipts add column if not exists org_id uuid references public.organizations(id);
alter table public.recipe_ingredients add column if not exists org_id uuid references public.organizations(id);
alter table public.recipes add column if not exists org_id uuid references public.organizations(id);
alter table public.reservations add column if not exists org_id uuid references public.organizations(id);
alter table public.shifts add column if not exists org_id uuid references public.organizations(id);
alter table public.sms_campaigns add column if not exists org_id uuid references public.organizations(id);
alter table public.staff_members add column if not exists org_id uuid references public.organizations(id);
alter table public.suppliers add column if not exists org_id uuid references public.organizations(id);
alter table public.swap_requests add column if not exists org_id uuid references public.organizations(id);
alter table public.time_off add column if not exists org_id uuid references public.organizations(id);
alter table public.time_off_requests add column if not exists org_id uuid references public.organizations(id);
alter table public.user_invites add column if not exists org_id uuid references public.organizations(id);
alter table public.user_permission_overrides add column if not exists org_id uuid references public.organizations(id);
alter table public.waste_log add column if not exists org_id uuid references public.organizations(id);
alter table public.waste_targets add column if not exists org_id uuid references public.organizations(id);
alter table public.weekly_recommendations add column if not exists org_id uuid references public.organizations(id);

-- ── E. backfill: put ALL existing data into one org ("Client #1") ─────────
do $mt$
declare cid uuid;
begin
  insert into public.organizations (name, slug, plan, status)
    values ('NeuroChain Ai (Demo)', 'client-1-demo', 'multisite', 'active')
    on conflict (slug) do nothing;
  select id into cid from public.organizations where slug = 'client-1-demo';
  update public.profiles set org_id = cid where org_id is null;
  update public.best_sellers set org_id = cid where org_id is null;
  update public.bookings set org_id = cid where org_id is null;
  update public.call_log set org_id = cid where org_id is null;
  update public.campaigns set org_id = cid where org_id is null;
  update public.checklist_completions set org_id = cid where org_id is null;
  update public.checklist_schedules set org_id = cid where org_id is null;
  update public.clock_ins set org_id = cid where org_id is null;
  update public.daily_revenue_series set org_id = cid where org_id is null;
  update public.daily_snapshots set org_id = cid where org_id is null;
  update public.expenses set org_id = cid where org_id is null;
  update public.floor_tables set org_id = cid where org_id is null;
  update public.floors set org_id = cid where org_id is null;
  update public.holidays set org_id = cid where org_id is null;
  update public.hourly_revenue set org_id = cid where org_id is null;
  update public.ingredient_price_history set org_id = cid where org_id is null;
  update public.ingredient_trends set org_id = cid where org_id is null;
  update public.inventory_batches set org_id = cid where org_id is null;
  update public.inventory_items set org_id = cid where org_id is null;
  update public.line_item_addons set org_id = cid where org_id is null;
  update public.locations set org_id = cid where org_id is null;
  update public.open_shifts set org_id = cid where org_id is null;
  update public.order_counters set org_id = cid where org_id is null;
  update public.order_line_items set org_id = cid where org_id is null;
  update public.order_modifiers set org_id = cid where org_id is null;
  update public.orders set org_id = cid where org_id is null;
  update public.permission_overrides set org_id = cid where org_id is null;
  update public.platform_accounts set org_id = cid where org_id is null;
  update public.pnl_targets set org_id = cid where org_id is null;
  update public.receipts set org_id = cid where org_id is null;
  update public.recipe_ingredients set org_id = cid where org_id is null;
  update public.recipes set org_id = cid where org_id is null;
  update public.reservations set org_id = cid where org_id is null;
  update public.shifts set org_id = cid where org_id is null;
  update public.sms_campaigns set org_id = cid where org_id is null;
  update public.staff_members set org_id = cid where org_id is null;
  update public.suppliers set org_id = cid where org_id is null;
  update public.swap_requests set org_id = cid where org_id is null;
  update public.time_off set org_id = cid where org_id is null;
  update public.time_off_requests set org_id = cid where org_id is null;
  update public.user_invites set org_id = cid where org_id is null;
  update public.user_permission_overrides set org_id = cid where org_id is null;
  update public.waste_log set org_id = cid where org_id is null;
  update public.waste_targets set org_id = cid where org_id is null;
  update public.weekly_recommendations set org_id = cid where org_id is null;
end $mt$;

-- auto-stamp new rows with the inserting user's org; index org_id for fast RLS
alter table public.best_sellers alter column org_id set default public.current_org_id();
create index if not exists best_sellers_org_idx on public.best_sellers (org_id);
alter table public.bookings alter column org_id set default public.current_org_id();
create index if not exists bookings_org_idx on public.bookings (org_id);
alter table public.call_log alter column org_id set default public.current_org_id();
create index if not exists call_log_org_idx on public.call_log (org_id);
alter table public.campaigns alter column org_id set default public.current_org_id();
create index if not exists campaigns_org_idx on public.campaigns (org_id);
alter table public.checklist_completions alter column org_id set default public.current_org_id();
create index if not exists checklist_completions_org_idx on public.checklist_completions (org_id);
alter table public.checklist_schedules alter column org_id set default public.current_org_id();
create index if not exists checklist_schedules_org_idx on public.checklist_schedules (org_id);
alter table public.clock_ins alter column org_id set default public.current_org_id();
create index if not exists clock_ins_org_idx on public.clock_ins (org_id);
alter table public.daily_revenue_series alter column org_id set default public.current_org_id();
create index if not exists daily_revenue_series_org_idx on public.daily_revenue_series (org_id);
alter table public.daily_snapshots alter column org_id set default public.current_org_id();
create index if not exists daily_snapshots_org_idx on public.daily_snapshots (org_id);
alter table public.expenses alter column org_id set default public.current_org_id();
create index if not exists expenses_org_idx on public.expenses (org_id);
alter table public.floor_tables alter column org_id set default public.current_org_id();
create index if not exists floor_tables_org_idx on public.floor_tables (org_id);
alter table public.floors alter column org_id set default public.current_org_id();
create index if not exists floors_org_idx on public.floors (org_id);
alter table public.holidays alter column org_id set default public.current_org_id();
create index if not exists holidays_org_idx on public.holidays (org_id);
alter table public.hourly_revenue alter column org_id set default public.current_org_id();
create index if not exists hourly_revenue_org_idx on public.hourly_revenue (org_id);
alter table public.ingredient_price_history alter column org_id set default public.current_org_id();
create index if not exists ingredient_price_history_org_idx on public.ingredient_price_history (org_id);
alter table public.ingredient_trends alter column org_id set default public.current_org_id();
create index if not exists ingredient_trends_org_idx on public.ingredient_trends (org_id);
alter table public.inventory_batches alter column org_id set default public.current_org_id();
create index if not exists inventory_batches_org_idx on public.inventory_batches (org_id);
alter table public.inventory_items alter column org_id set default public.current_org_id();
create index if not exists inventory_items_org_idx on public.inventory_items (org_id);
alter table public.line_item_addons alter column org_id set default public.current_org_id();
create index if not exists line_item_addons_org_idx on public.line_item_addons (org_id);
alter table public.locations alter column org_id set default public.current_org_id();
create index if not exists locations_org_idx on public.locations (org_id);
alter table public.open_shifts alter column org_id set default public.current_org_id();
create index if not exists open_shifts_org_idx on public.open_shifts (org_id);
alter table public.order_counters alter column org_id set default public.current_org_id();
create index if not exists order_counters_org_idx on public.order_counters (org_id);
alter table public.order_line_items alter column org_id set default public.current_org_id();
create index if not exists order_line_items_org_idx on public.order_line_items (org_id);
alter table public.order_modifiers alter column org_id set default public.current_org_id();
create index if not exists order_modifiers_org_idx on public.order_modifiers (org_id);
alter table public.orders alter column org_id set default public.current_org_id();
create index if not exists orders_org_idx on public.orders (org_id);
alter table public.permission_overrides alter column org_id set default public.current_org_id();
create index if not exists permission_overrides_org_idx on public.permission_overrides (org_id);
alter table public.platform_accounts alter column org_id set default public.current_org_id();
create index if not exists platform_accounts_org_idx on public.platform_accounts (org_id);
alter table public.pnl_targets alter column org_id set default public.current_org_id();
create index if not exists pnl_targets_org_idx on public.pnl_targets (org_id);
alter table public.receipts alter column org_id set default public.current_org_id();
create index if not exists receipts_org_idx on public.receipts (org_id);
alter table public.recipe_ingredients alter column org_id set default public.current_org_id();
create index if not exists recipe_ingredients_org_idx on public.recipe_ingredients (org_id);
alter table public.recipes alter column org_id set default public.current_org_id();
create index if not exists recipes_org_idx on public.recipes (org_id);
alter table public.reservations alter column org_id set default public.current_org_id();
create index if not exists reservations_org_idx on public.reservations (org_id);
alter table public.shifts alter column org_id set default public.current_org_id();
create index if not exists shifts_org_idx on public.shifts (org_id);
alter table public.sms_campaigns alter column org_id set default public.current_org_id();
create index if not exists sms_campaigns_org_idx on public.sms_campaigns (org_id);
alter table public.staff_members alter column org_id set default public.current_org_id();
create index if not exists staff_members_org_idx on public.staff_members (org_id);
alter table public.suppliers alter column org_id set default public.current_org_id();
create index if not exists suppliers_org_idx on public.suppliers (org_id);
alter table public.swap_requests alter column org_id set default public.current_org_id();
create index if not exists swap_requests_org_idx on public.swap_requests (org_id);
alter table public.time_off alter column org_id set default public.current_org_id();
create index if not exists time_off_org_idx on public.time_off (org_id);
alter table public.time_off_requests alter column org_id set default public.current_org_id();
create index if not exists time_off_requests_org_idx on public.time_off_requests (org_id);
alter table public.user_invites alter column org_id set default public.current_org_id();
create index if not exists user_invites_org_idx on public.user_invites (org_id);
alter table public.user_permission_overrides alter column org_id set default public.current_org_id();
create index if not exists user_permission_overrides_org_idx on public.user_permission_overrides (org_id);
alter table public.waste_log alter column org_id set default public.current_org_id();
create index if not exists waste_log_org_idx on public.waste_log (org_id);
alter table public.waste_targets alter column org_id set default public.current_org_id();
create index if not exists waste_targets_org_idx on public.waste_targets (org_id);
alter table public.weekly_recommendations alter column org_id set default public.current_org_id();
create index if not exists weekly_recommendations_org_idx on public.weekly_recommendations (org_id);
create index if not exists profiles_org_idx on public.profiles (org_id);

-- ── F. org wall: RESTRICTIVE policy AND-ed with every existing role policy ─
drop policy if exists "best_sellers: org isolation" on public.best_sellers;
create policy "best_sellers: org isolation" on public.best_sellers as restrictive for all to authenticated
  using (public.app_org_access(org_id)) with check (public.app_org_access(org_id));
drop policy if exists "bookings: org isolation" on public.bookings;
create policy "bookings: org isolation" on public.bookings as restrictive for all to authenticated
  using (public.app_org_access(org_id)) with check (public.app_org_access(org_id));
drop policy if exists "call_log: org isolation" on public.call_log;
create policy "call_log: org isolation" on public.call_log as restrictive for all to authenticated
  using (public.app_org_access(org_id)) with check (public.app_org_access(org_id));
drop policy if exists "campaigns: org isolation" on public.campaigns;
create policy "campaigns: org isolation" on public.campaigns as restrictive for all to authenticated
  using (public.app_org_access(org_id)) with check (public.app_org_access(org_id));
drop policy if exists "checklist_completions: org isolation" on public.checklist_completions;
create policy "checklist_completions: org isolation" on public.checklist_completions as restrictive for all to authenticated
  using (public.app_org_access(org_id)) with check (public.app_org_access(org_id));
drop policy if exists "checklist_schedules: org isolation" on public.checklist_schedules;
create policy "checklist_schedules: org isolation" on public.checklist_schedules as restrictive for all to authenticated
  using (public.app_org_access(org_id)) with check (public.app_org_access(org_id));
drop policy if exists "clock_ins: org isolation" on public.clock_ins;
create policy "clock_ins: org isolation" on public.clock_ins as restrictive for all to authenticated
  using (public.app_org_access(org_id)) with check (public.app_org_access(org_id));
drop policy if exists "daily_revenue_series: org isolation" on public.daily_revenue_series;
create policy "daily_revenue_series: org isolation" on public.daily_revenue_series as restrictive for all to authenticated
  using (public.app_org_access(org_id)) with check (public.app_org_access(org_id));
drop policy if exists "daily_snapshots: org isolation" on public.daily_snapshots;
create policy "daily_snapshots: org isolation" on public.daily_snapshots as restrictive for all to authenticated
  using (public.app_org_access(org_id)) with check (public.app_org_access(org_id));
drop policy if exists "expenses: org isolation" on public.expenses;
create policy "expenses: org isolation" on public.expenses as restrictive for all to authenticated
  using (public.app_org_access(org_id)) with check (public.app_org_access(org_id));
drop policy if exists "floor_tables: org isolation" on public.floor_tables;
create policy "floor_tables: org isolation" on public.floor_tables as restrictive for all to authenticated
  using (public.app_org_access(org_id)) with check (public.app_org_access(org_id));
drop policy if exists "floors: org isolation" on public.floors;
create policy "floors: org isolation" on public.floors as restrictive for all to authenticated
  using (public.app_org_access(org_id)) with check (public.app_org_access(org_id));
drop policy if exists "holidays: org isolation" on public.holidays;
create policy "holidays: org isolation" on public.holidays as restrictive for all to authenticated
  using (public.app_org_access(org_id)) with check (public.app_org_access(org_id));
drop policy if exists "hourly_revenue: org isolation" on public.hourly_revenue;
create policy "hourly_revenue: org isolation" on public.hourly_revenue as restrictive for all to authenticated
  using (public.app_org_access(org_id)) with check (public.app_org_access(org_id));
drop policy if exists "ingredient_price_history: org isolation" on public.ingredient_price_history;
create policy "ingredient_price_history: org isolation" on public.ingredient_price_history as restrictive for all to authenticated
  using (public.app_org_access(org_id)) with check (public.app_org_access(org_id));
drop policy if exists "ingredient_trends: org isolation" on public.ingredient_trends;
create policy "ingredient_trends: org isolation" on public.ingredient_trends as restrictive for all to authenticated
  using (public.app_org_access(org_id)) with check (public.app_org_access(org_id));
drop policy if exists "inventory_batches: org isolation" on public.inventory_batches;
create policy "inventory_batches: org isolation" on public.inventory_batches as restrictive for all to authenticated
  using (public.app_org_access(org_id)) with check (public.app_org_access(org_id));
drop policy if exists "inventory_items: org isolation" on public.inventory_items;
create policy "inventory_items: org isolation" on public.inventory_items as restrictive for all to authenticated
  using (public.app_org_access(org_id)) with check (public.app_org_access(org_id));
drop policy if exists "line_item_addons: org isolation" on public.line_item_addons;
create policy "line_item_addons: org isolation" on public.line_item_addons as restrictive for all to authenticated
  using (public.app_org_access(org_id)) with check (public.app_org_access(org_id));
drop policy if exists "locations: org isolation" on public.locations;
create policy "locations: org isolation" on public.locations as restrictive for all to authenticated
  using (public.app_org_access(org_id)) with check (public.app_org_access(org_id));
drop policy if exists "open_shifts: org isolation" on public.open_shifts;
create policy "open_shifts: org isolation" on public.open_shifts as restrictive for all to authenticated
  using (public.app_org_access(org_id)) with check (public.app_org_access(org_id));
drop policy if exists "order_counters: org isolation" on public.order_counters;
create policy "order_counters: org isolation" on public.order_counters as restrictive for all to authenticated
  using (public.app_org_access(org_id)) with check (public.app_org_access(org_id));
drop policy if exists "order_line_items: org isolation" on public.order_line_items;
create policy "order_line_items: org isolation" on public.order_line_items as restrictive for all to authenticated
  using (public.app_org_access(org_id)) with check (public.app_org_access(org_id));
drop policy if exists "order_modifiers: org isolation" on public.order_modifiers;
create policy "order_modifiers: org isolation" on public.order_modifiers as restrictive for all to authenticated
  using (public.app_org_access(org_id)) with check (public.app_org_access(org_id));
drop policy if exists "orders: org isolation" on public.orders;
create policy "orders: org isolation" on public.orders as restrictive for all to authenticated
  using (public.app_org_access(org_id)) with check (public.app_org_access(org_id));
drop policy if exists "permission_overrides: org isolation" on public.permission_overrides;
create policy "permission_overrides: org isolation" on public.permission_overrides as restrictive for all to authenticated
  using (public.app_org_access(org_id)) with check (public.app_org_access(org_id));
drop policy if exists "platform_accounts: org isolation" on public.platform_accounts;
create policy "platform_accounts: org isolation" on public.platform_accounts as restrictive for all to authenticated
  using (public.app_org_access(org_id)) with check (public.app_org_access(org_id));
drop policy if exists "pnl_targets: org isolation" on public.pnl_targets;
create policy "pnl_targets: org isolation" on public.pnl_targets as restrictive for all to authenticated
  using (public.app_org_access(org_id)) with check (public.app_org_access(org_id));
drop policy if exists "receipts: org isolation" on public.receipts;
create policy "receipts: org isolation" on public.receipts as restrictive for all to authenticated
  using (public.app_org_access(org_id)) with check (public.app_org_access(org_id));
drop policy if exists "recipe_ingredients: org isolation" on public.recipe_ingredients;
create policy "recipe_ingredients: org isolation" on public.recipe_ingredients as restrictive for all to authenticated
  using (public.app_org_access(org_id)) with check (public.app_org_access(org_id));
drop policy if exists "recipes: org isolation" on public.recipes;
create policy "recipes: org isolation" on public.recipes as restrictive for all to authenticated
  using (public.app_org_access(org_id)) with check (public.app_org_access(org_id));
drop policy if exists "reservations: org isolation" on public.reservations;
create policy "reservations: org isolation" on public.reservations as restrictive for all to authenticated
  using (public.app_org_access(org_id)) with check (public.app_org_access(org_id));
drop policy if exists "shifts: org isolation" on public.shifts;
create policy "shifts: org isolation" on public.shifts as restrictive for all to authenticated
  using (public.app_org_access(org_id)) with check (public.app_org_access(org_id));
drop policy if exists "sms_campaigns: org isolation" on public.sms_campaigns;
create policy "sms_campaigns: org isolation" on public.sms_campaigns as restrictive for all to authenticated
  using (public.app_org_access(org_id)) with check (public.app_org_access(org_id));
drop policy if exists "staff_members: org isolation" on public.staff_members;
create policy "staff_members: org isolation" on public.staff_members as restrictive for all to authenticated
  using (public.app_org_access(org_id)) with check (public.app_org_access(org_id));
drop policy if exists "suppliers: org isolation" on public.suppliers;
create policy "suppliers: org isolation" on public.suppliers as restrictive for all to authenticated
  using (public.app_org_access(org_id)) with check (public.app_org_access(org_id));
drop policy if exists "swap_requests: org isolation" on public.swap_requests;
create policy "swap_requests: org isolation" on public.swap_requests as restrictive for all to authenticated
  using (public.app_org_access(org_id)) with check (public.app_org_access(org_id));
drop policy if exists "time_off: org isolation" on public.time_off;
create policy "time_off: org isolation" on public.time_off as restrictive for all to authenticated
  using (public.app_org_access(org_id)) with check (public.app_org_access(org_id));
drop policy if exists "time_off_requests: org isolation" on public.time_off_requests;
create policy "time_off_requests: org isolation" on public.time_off_requests as restrictive for all to authenticated
  using (public.app_org_access(org_id)) with check (public.app_org_access(org_id));
drop policy if exists "user_invites: org isolation" on public.user_invites;
create policy "user_invites: org isolation" on public.user_invites as restrictive for all to authenticated
  using (public.app_org_access(org_id)) with check (public.app_org_access(org_id));
drop policy if exists "user_permission_overrides: org isolation" on public.user_permission_overrides;
create policy "user_permission_overrides: org isolation" on public.user_permission_overrides as restrictive for all to authenticated
  using (public.app_org_access(org_id)) with check (public.app_org_access(org_id));
drop policy if exists "waste_log: org isolation" on public.waste_log;
create policy "waste_log: org isolation" on public.waste_log as restrictive for all to authenticated
  using (public.app_org_access(org_id)) with check (public.app_org_access(org_id));
drop policy if exists "waste_targets: org isolation" on public.waste_targets;
create policy "waste_targets: org isolation" on public.waste_targets as restrictive for all to authenticated
  using (public.app_org_access(org_id)) with check (public.app_org_access(org_id));
drop policy if exists "weekly_recommendations: org isolation" on public.weekly_recommendations;
create policy "weekly_recommendations: org isolation" on public.weekly_recommendations as restrictive for all to authenticated
  using (public.app_org_access(org_id)) with check (public.app_org_access(org_id));

-- ── G. profiles: close the "anyone can read all profiles" leak; org-scope ──
drop policy if exists "profiles: allow read on login" on public.profiles;   -- was role=public using(true) → cross-tenant leak
drop policy if exists "profiles: same-org read" on public.profiles;
create policy "profiles: same-org read" on public.profiles for select to authenticated
  using (auth.uid() = id or public.app_org_access(org_id));
-- org wall on profiles writes too (director update already role-checks; this adds the org)
drop policy if exists "profiles: org isolation" on public.profiles;
create policy "profiles: org isolation" on public.profiles as restrictive for all to authenticated
  using (auth.uid() = id or public.app_org_access(org_id))
  with check (auth.uid() = id or public.app_org_access(org_id));

-- stop a client director from escaping their org or self-promoting to platform admin.
-- Only skipped when there is no auth.uid() (server-side/service-role provisioning).
create or replace function public.protect_profile_privileged_cols() returns trigger
  language plpgsql security definer set search_path = public as $fn$
begin
  if auth.uid() is not null and not public.is_platform_admin() then
    new.org_id := old.org_id;
    new.is_platform_admin := old.is_platform_admin;
  end if;
  return new;
end $fn$;
drop trigger if exists trg_protect_profile_privileged on public.profiles;
create trigger trg_protect_profile_privileged before update on public.profiles
  for each row execute function public.protect_profile_privileged_cols();

-- ── H. organizations RLS: read your own org; only platform admins manage orgs ─
drop policy if exists "organizations: read own" on public.organizations;
create policy "organizations: read own" on public.organizations for select to authenticated
  using (id = public.current_org_id() or public.is_platform_admin());
drop policy if exists "organizations: platform admin manage" on public.organizations;
create policy "organizations: platform admin manage" on public.organizations for all to authenticated
  using (public.is_platform_admin()) with check (public.is_platform_admin());

commit;
