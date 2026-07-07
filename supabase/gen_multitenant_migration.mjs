// Generates supabase/migrations/0016_multitenant.sql from the live table list.
// Multi-tenant foundation: organizations, org_id everywhere, helper fns, backfill
// all existing data into one org ("Client #1"), and a per-table RESTRICTIVE org
// wall that AND-s with the existing role policies (existing policies untouched).
import fs from 'fs'

// All base tables (from the live inventory). profiles + organizations are handled specially.
const ALL = ['best_sellers','bookings','call_log','campaigns','checklist_completions','checklist_schedules','clock_ins','daily_revenue_series','daily_snapshots','expenses','floor_tables','floors','holidays','hourly_revenue','ingredient_price_history','ingredient_trends','inventory_batches','inventory_items','line_item_addons','locations','open_shifts','order_counters','order_line_items','order_modifiers','orders','permission_overrides','platform_accounts','pnl_targets','profiles','receipts','recipe_ingredients','recipes','reservations','shifts','sms_campaigns','staff_members','suppliers','swap_requests','time_off','time_off_requests','user_invites','user_permission_overrides','waste_log','waste_targets','weekly_recommendations']
const DATA = ALL.filter((t) => t !== 'profiles')   // profiles gets org_id but special policies

let s = `-- 0016_multitenant.sql  — PHASE 1: secure multi-tenant foundation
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

`

// ── D. add org_id to every data table (+ auto-stamp default + index) ────────
s += `-- ── D. org_id column on every data table (auto-stamped from the actor's org) ─\n`
for (const t of DATA) {
  s += `alter table public.${t} add column if not exists org_id uuid references public.organizations(id);\n`
}
s += `\n`

// ── E. backfill: create "Client #1" and stamp all existing rows into it ─────
s += `-- ── E. backfill: put ALL existing data into one org ("Client #1") ─────────\n`
s += `do $mt$
declare cid uuid;
begin
  insert into public.organizations (name, slug, plan, status)
    values ('NeuroChain Ai (Demo)', 'client-1-demo', 'multisite', 'active')
    on conflict (slug) do nothing;
  select id into cid from public.organizations where slug = 'client-1-demo';
  update public.profiles set org_id = cid where org_id is null;
`
for (const t of DATA) s += `  update public.${t} set org_id = cid where org_id is null;\n`
s += `end $mt$;\n\n`

// auto-stamp default + index (after backfill so default applies only to new rows)
s += `-- auto-stamp new rows with the inserting user's org; index org_id for fast RLS\n`
for (const t of DATA) {
  s += `alter table public.${t} alter column org_id set default public.current_org_id();\n`
  s += `create index if not exists ${t}_org_idx on public.${t} (org_id);\n`
}
s += `create index if not exists profiles_org_idx on public.profiles (org_id);\n\n`

// ── F. the org WALL: one restrictive policy per data table ──────────────────
s += `-- ── F. org wall: RESTRICTIVE policy AND-ed with every existing role policy ─\n`
for (const t of DATA) {
  s += `drop policy if exists "${t}: org isolation" on public.${t};\n`
  s += `create policy "${t}: org isolation" on public.${t} as restrictive for all to authenticated\n  using (public.app_org_access(org_id)) with check (public.app_org_access(org_id));\n`
}
s += `\n`

// ── G. profiles: remove the public leak, scope reads/writes to the org ───────
s += `-- ── G. profiles: close the "anyone can read all profiles" leak; org-scope ──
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
`

const path = new URL('./migrations/0016_multitenant.sql', import.meta.url)
fs.writeFileSync(path, s)
console.log('wrote', path.pathname)
console.log('data tables walled:', DATA.length, '| total lines:', s.split('\n').length)
