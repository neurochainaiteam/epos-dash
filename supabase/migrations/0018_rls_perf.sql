-- 0018_rls_perf.sql — make the org walls fast (per-query, not per-row). Same security.
begin;

-- One idle-platform-admin check (no args → cacheable as a scalar sub-select).
create or replace function public.is_super_idle() returns boolean
  language sql stable security definer set search_path = public as $fn$
  select public.is_platform_admin() and public.acting_org_id() is null
$fn$;

drop policy if exists "best_sellers: org isolation" on public.best_sellers;
create policy "best_sellers: org isolation" on public.best_sellers as restrictive for all to authenticated
  using ((org_id = (select public.current_org_id())) or (select public.is_super_idle())) with check ((org_id = (select public.current_org_id())) or (select public.is_super_idle()));
drop policy if exists "bookings: org isolation" on public.bookings;
create policy "bookings: org isolation" on public.bookings as restrictive for all to authenticated
  using ((org_id = (select public.current_org_id())) or (select public.is_super_idle())) with check ((org_id = (select public.current_org_id())) or (select public.is_super_idle()));
drop policy if exists "call_log: org isolation" on public.call_log;
create policy "call_log: org isolation" on public.call_log as restrictive for all to authenticated
  using ((org_id = (select public.current_org_id())) or (select public.is_super_idle())) with check ((org_id = (select public.current_org_id())) or (select public.is_super_idle()));
drop policy if exists "campaigns: org isolation" on public.campaigns;
create policy "campaigns: org isolation" on public.campaigns as restrictive for all to authenticated
  using ((org_id = (select public.current_org_id())) or (select public.is_super_idle())) with check ((org_id = (select public.current_org_id())) or (select public.is_super_idle()));
drop policy if exists "checklist_completions: org isolation" on public.checklist_completions;
create policy "checklist_completions: org isolation" on public.checklist_completions as restrictive for all to authenticated
  using ((org_id = (select public.current_org_id())) or (select public.is_super_idle())) with check ((org_id = (select public.current_org_id())) or (select public.is_super_idle()));
drop policy if exists "checklist_schedules: org isolation" on public.checklist_schedules;
create policy "checklist_schedules: org isolation" on public.checklist_schedules as restrictive for all to authenticated
  using ((org_id = (select public.current_org_id())) or (select public.is_super_idle())) with check ((org_id = (select public.current_org_id())) or (select public.is_super_idle()));
drop policy if exists "clock_ins: org isolation" on public.clock_ins;
create policy "clock_ins: org isolation" on public.clock_ins as restrictive for all to authenticated
  using ((org_id = (select public.current_org_id())) or (select public.is_super_idle())) with check ((org_id = (select public.current_org_id())) or (select public.is_super_idle()));
drop policy if exists "daily_revenue_series: org isolation" on public.daily_revenue_series;
create policy "daily_revenue_series: org isolation" on public.daily_revenue_series as restrictive for all to authenticated
  using ((org_id = (select public.current_org_id())) or (select public.is_super_idle())) with check ((org_id = (select public.current_org_id())) or (select public.is_super_idle()));
drop policy if exists "daily_snapshots: org isolation" on public.daily_snapshots;
create policy "daily_snapshots: org isolation" on public.daily_snapshots as restrictive for all to authenticated
  using ((org_id = (select public.current_org_id())) or (select public.is_super_idle())) with check ((org_id = (select public.current_org_id())) or (select public.is_super_idle()));
drop policy if exists "expenses: org isolation" on public.expenses;
create policy "expenses: org isolation" on public.expenses as restrictive for all to authenticated
  using ((org_id = (select public.current_org_id())) or (select public.is_super_idle())) with check ((org_id = (select public.current_org_id())) or (select public.is_super_idle()));
drop policy if exists "floor_tables: org isolation" on public.floor_tables;
create policy "floor_tables: org isolation" on public.floor_tables as restrictive for all to authenticated
  using ((org_id = (select public.current_org_id())) or (select public.is_super_idle())) with check ((org_id = (select public.current_org_id())) or (select public.is_super_idle()));
drop policy if exists "floors: org isolation" on public.floors;
create policy "floors: org isolation" on public.floors as restrictive for all to authenticated
  using ((org_id = (select public.current_org_id())) or (select public.is_super_idle())) with check ((org_id = (select public.current_org_id())) or (select public.is_super_idle()));
drop policy if exists "holidays: org isolation" on public.holidays;
create policy "holidays: org isolation" on public.holidays as restrictive for all to authenticated
  using ((org_id = (select public.current_org_id())) or (select public.is_super_idle())) with check ((org_id = (select public.current_org_id())) or (select public.is_super_idle()));
drop policy if exists "hourly_revenue: org isolation" on public.hourly_revenue;
create policy "hourly_revenue: org isolation" on public.hourly_revenue as restrictive for all to authenticated
  using ((org_id = (select public.current_org_id())) or (select public.is_super_idle())) with check ((org_id = (select public.current_org_id())) or (select public.is_super_idle()));
drop policy if exists "ingredient_price_history: org isolation" on public.ingredient_price_history;
create policy "ingredient_price_history: org isolation" on public.ingredient_price_history as restrictive for all to authenticated
  using ((org_id = (select public.current_org_id())) or (select public.is_super_idle())) with check ((org_id = (select public.current_org_id())) or (select public.is_super_idle()));
drop policy if exists "ingredient_trends: org isolation" on public.ingredient_trends;
create policy "ingredient_trends: org isolation" on public.ingredient_trends as restrictive for all to authenticated
  using ((org_id = (select public.current_org_id())) or (select public.is_super_idle())) with check ((org_id = (select public.current_org_id())) or (select public.is_super_idle()));
drop policy if exists "inventory_batches: org isolation" on public.inventory_batches;
create policy "inventory_batches: org isolation" on public.inventory_batches as restrictive for all to authenticated
  using ((org_id = (select public.current_org_id())) or (select public.is_super_idle())) with check ((org_id = (select public.current_org_id())) or (select public.is_super_idle()));
drop policy if exists "inventory_items: org isolation" on public.inventory_items;
create policy "inventory_items: org isolation" on public.inventory_items as restrictive for all to authenticated
  using ((org_id = (select public.current_org_id())) or (select public.is_super_idle())) with check ((org_id = (select public.current_org_id())) or (select public.is_super_idle()));
drop policy if exists "line_item_addons: org isolation" on public.line_item_addons;
create policy "line_item_addons: org isolation" on public.line_item_addons as restrictive for all to authenticated
  using ((org_id = (select public.current_org_id())) or (select public.is_super_idle())) with check ((org_id = (select public.current_org_id())) or (select public.is_super_idle()));
drop policy if exists "locations: org isolation" on public.locations;
create policy "locations: org isolation" on public.locations as restrictive for all to authenticated
  using ((org_id = (select public.current_org_id())) or (select public.is_super_idle())) with check ((org_id = (select public.current_org_id())) or (select public.is_super_idle()));
drop policy if exists "open_shifts: org isolation" on public.open_shifts;
create policy "open_shifts: org isolation" on public.open_shifts as restrictive for all to authenticated
  using ((org_id = (select public.current_org_id())) or (select public.is_super_idle())) with check ((org_id = (select public.current_org_id())) or (select public.is_super_idle()));
drop policy if exists "order_counters: org isolation" on public.order_counters;
create policy "order_counters: org isolation" on public.order_counters as restrictive for all to authenticated
  using ((org_id = (select public.current_org_id())) or (select public.is_super_idle())) with check ((org_id = (select public.current_org_id())) or (select public.is_super_idle()));
drop policy if exists "order_line_items: org isolation" on public.order_line_items;
create policy "order_line_items: org isolation" on public.order_line_items as restrictive for all to authenticated
  using ((org_id = (select public.current_org_id())) or (select public.is_super_idle())) with check ((org_id = (select public.current_org_id())) or (select public.is_super_idle()));
drop policy if exists "order_modifiers: org isolation" on public.order_modifiers;
create policy "order_modifiers: org isolation" on public.order_modifiers as restrictive for all to authenticated
  using ((org_id = (select public.current_org_id())) or (select public.is_super_idle())) with check ((org_id = (select public.current_org_id())) or (select public.is_super_idle()));
drop policy if exists "orders: org isolation" on public.orders;
create policy "orders: org isolation" on public.orders as restrictive for all to authenticated
  using ((org_id = (select public.current_org_id())) or (select public.is_super_idle())) with check ((org_id = (select public.current_org_id())) or (select public.is_super_idle()));
drop policy if exists "permission_overrides: org isolation" on public.permission_overrides;
create policy "permission_overrides: org isolation" on public.permission_overrides as restrictive for all to authenticated
  using ((org_id = (select public.current_org_id())) or (select public.is_super_idle())) with check ((org_id = (select public.current_org_id())) or (select public.is_super_idle()));
drop policy if exists "platform_accounts: org isolation" on public.platform_accounts;
create policy "platform_accounts: org isolation" on public.platform_accounts as restrictive for all to authenticated
  using ((org_id = (select public.current_org_id())) or (select public.is_super_idle())) with check ((org_id = (select public.current_org_id())) or (select public.is_super_idle()));
drop policy if exists "pnl_targets: org isolation" on public.pnl_targets;
create policy "pnl_targets: org isolation" on public.pnl_targets as restrictive for all to authenticated
  using ((org_id = (select public.current_org_id())) or (select public.is_super_idle())) with check ((org_id = (select public.current_org_id())) or (select public.is_super_idle()));
drop policy if exists "receipts: org isolation" on public.receipts;
create policy "receipts: org isolation" on public.receipts as restrictive for all to authenticated
  using ((org_id = (select public.current_org_id())) or (select public.is_super_idle())) with check ((org_id = (select public.current_org_id())) or (select public.is_super_idle()));
drop policy if exists "recipe_ingredients: org isolation" on public.recipe_ingredients;
create policy "recipe_ingredients: org isolation" on public.recipe_ingredients as restrictive for all to authenticated
  using ((org_id = (select public.current_org_id())) or (select public.is_super_idle())) with check ((org_id = (select public.current_org_id())) or (select public.is_super_idle()));
drop policy if exists "recipes: org isolation" on public.recipes;
create policy "recipes: org isolation" on public.recipes as restrictive for all to authenticated
  using ((org_id = (select public.current_org_id())) or (select public.is_super_idle())) with check ((org_id = (select public.current_org_id())) or (select public.is_super_idle()));
drop policy if exists "reservations: org isolation" on public.reservations;
create policy "reservations: org isolation" on public.reservations as restrictive for all to authenticated
  using ((org_id = (select public.current_org_id())) or (select public.is_super_idle())) with check ((org_id = (select public.current_org_id())) or (select public.is_super_idle()));
drop policy if exists "shifts: org isolation" on public.shifts;
create policy "shifts: org isolation" on public.shifts as restrictive for all to authenticated
  using ((org_id = (select public.current_org_id())) or (select public.is_super_idle())) with check ((org_id = (select public.current_org_id())) or (select public.is_super_idle()));
drop policy if exists "sms_campaigns: org isolation" on public.sms_campaigns;
create policy "sms_campaigns: org isolation" on public.sms_campaigns as restrictive for all to authenticated
  using ((org_id = (select public.current_org_id())) or (select public.is_super_idle())) with check ((org_id = (select public.current_org_id())) or (select public.is_super_idle()));
drop policy if exists "staff_members: org isolation" on public.staff_members;
create policy "staff_members: org isolation" on public.staff_members as restrictive for all to authenticated
  using ((org_id = (select public.current_org_id())) or (select public.is_super_idle())) with check ((org_id = (select public.current_org_id())) or (select public.is_super_idle()));
drop policy if exists "suppliers: org isolation" on public.suppliers;
create policy "suppliers: org isolation" on public.suppliers as restrictive for all to authenticated
  using ((org_id = (select public.current_org_id())) or (select public.is_super_idle())) with check ((org_id = (select public.current_org_id())) or (select public.is_super_idle()));
drop policy if exists "swap_requests: org isolation" on public.swap_requests;
create policy "swap_requests: org isolation" on public.swap_requests as restrictive for all to authenticated
  using ((org_id = (select public.current_org_id())) or (select public.is_super_idle())) with check ((org_id = (select public.current_org_id())) or (select public.is_super_idle()));
drop policy if exists "time_off: org isolation" on public.time_off;
create policy "time_off: org isolation" on public.time_off as restrictive for all to authenticated
  using ((org_id = (select public.current_org_id())) or (select public.is_super_idle())) with check ((org_id = (select public.current_org_id())) or (select public.is_super_idle()));
drop policy if exists "time_off_requests: org isolation" on public.time_off_requests;
create policy "time_off_requests: org isolation" on public.time_off_requests as restrictive for all to authenticated
  using ((org_id = (select public.current_org_id())) or (select public.is_super_idle())) with check ((org_id = (select public.current_org_id())) or (select public.is_super_idle()));
drop policy if exists "user_invites: org isolation" on public.user_invites;
create policy "user_invites: org isolation" on public.user_invites as restrictive for all to authenticated
  using ((org_id = (select public.current_org_id())) or (select public.is_super_idle())) with check ((org_id = (select public.current_org_id())) or (select public.is_super_idle()));
drop policy if exists "user_permission_overrides: org isolation" on public.user_permission_overrides;
create policy "user_permission_overrides: org isolation" on public.user_permission_overrides as restrictive for all to authenticated
  using ((org_id = (select public.current_org_id())) or (select public.is_super_idle())) with check ((org_id = (select public.current_org_id())) or (select public.is_super_idle()));
drop policy if exists "waste_log: org isolation" on public.waste_log;
create policy "waste_log: org isolation" on public.waste_log as restrictive for all to authenticated
  using ((org_id = (select public.current_org_id())) or (select public.is_super_idle())) with check ((org_id = (select public.current_org_id())) or (select public.is_super_idle()));
drop policy if exists "waste_targets: org isolation" on public.waste_targets;
create policy "waste_targets: org isolation" on public.waste_targets as restrictive for all to authenticated
  using ((org_id = (select public.current_org_id())) or (select public.is_super_idle())) with check ((org_id = (select public.current_org_id())) or (select public.is_super_idle()));
drop policy if exists "weekly_recommendations: org isolation" on public.weekly_recommendations;
create policy "weekly_recommendations: org isolation" on public.weekly_recommendations as restrictive for all to authenticated
  using ((org_id = (select public.current_org_id())) or (select public.is_super_idle())) with check ((org_id = (select public.current_org_id())) or (select public.is_super_idle()));

drop policy if exists "profiles: same-org read" on public.profiles;
create policy "profiles: same-org read" on public.profiles for select to authenticated
  using ((auth.uid() = id) or (org_id = (select public.current_org_id())) or (select public.is_super_idle()));
drop policy if exists "profiles: org isolation" on public.profiles;
create policy "profiles: org isolation" on public.profiles as restrictive for all to authenticated
  using ((auth.uid() = id) or (org_id = (select public.current_org_id())) or (select public.is_super_idle())) with check ((auth.uid() = id) or (org_id = (select public.current_org_id())) or (select public.is_super_idle()));

commit;
