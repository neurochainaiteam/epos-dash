// Generates 0018_rls_perf.sql — makes the org walls FAST without changing what
// they allow. The 0016 walls call app_org_access(org_id) once PER ROW (each call
// re-runs sub-queries on profiles) → slow / timeouts on big tables. Postgres caches
// a scalar sub-select `(select …)` ONCE per query (an InitPlan), so we rewrite each
// wall to `org_id = (select current_org_id()) or (select is_super_idle())`.
// Identical semantics: your org's rows, plus everything when an idle platform admin.
import fs from 'fs'

const ALL = ['best_sellers','bookings','call_log','campaigns','checklist_completions','checklist_schedules','clock_ins','daily_revenue_series','daily_snapshots','expenses','floor_tables','floors','holidays','hourly_revenue','ingredient_price_history','ingredient_trends','inventory_batches','inventory_items','line_item_addons','locations','open_shifts','order_counters','order_line_items','order_modifiers','orders','permission_overrides','platform_accounts','pnl_targets','profiles','receipts','recipe_ingredients','recipes','reservations','shifts','sms_campaigns','staff_members','suppliers','swap_requests','time_off','time_off_requests','user_invites','user_permission_overrides','waste_log','waste_targets','weekly_recommendations']
const DATA = ALL.filter((t) => t !== 'profiles')

// Cached-once expressions.
const ORG = '(org_id = (select public.current_org_id())) or (select public.is_super_idle())'
const ORG_PROFILE = '(auth.uid() = id) or (org_id = (select public.current_org_id())) or (select public.is_super_idle())'

let s = `-- 0018_rls_perf.sql — make the org walls fast (per-query, not per-row). Same security.
begin;

-- One idle-platform-admin check (no args → cacheable as a scalar sub-select).
create or replace function public.is_super_idle() returns boolean
  language sql stable security definer set search_path = public as $fn$
  select public.is_platform_admin() and public.acting_org_id() is null
$fn$;

`
for (const t of DATA) {
  s += `drop policy if exists "${t}: org isolation" on public.${t};\n`
  s += `create policy "${t}: org isolation" on public.${t} as restrictive for all to authenticated\n  using (${ORG}) with check (${ORG});\n`
}

// profiles: same-org read (permissive) + the restrictive wall, both optimized.
s += `
drop policy if exists "profiles: same-org read" on public.profiles;
create policy "profiles: same-org read" on public.profiles for select to authenticated
  using (${ORG_PROFILE});
drop policy if exists "profiles: org isolation" on public.profiles;
create policy "profiles: org isolation" on public.profiles as restrictive for all to authenticated
  using (${ORG_PROFILE}) with check (${ORG_PROFILE});

commit;
`
fs.writeFileSync(new URL('./migrations/0018_rls_perf.sql', import.meta.url), s)
console.log('wrote 0018_rls_perf.sql — rewrote', DATA.length + 1, 'walls to the fast form')
