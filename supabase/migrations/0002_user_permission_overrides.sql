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
create policy "user_perm_overrides: own read"
  on public.user_permission_overrides for select to authenticated
  using (user_id = auth.uid());

create policy "user_perm_overrides: director read all"
  on public.user_permission_overrides for select to authenticated
  using (exists (select 1 from public.profiles p
                 where p.id = auth.uid() and p.role = 'director'));

-- Only a director may grant/revoke overrides.
create policy "user_perm_overrides: director write"
  on public.user_permission_overrides for all to authenticated
  using (exists (select 1 from public.profiles p
                 where p.id = auth.uid() and p.role = 'director'))
  with check (exists (select 1 from public.profiles p
                      where p.id = auth.uid() and p.role = 'director'));

-- ---- DOWN (reversible) ------------------------------------------------------
-- drop table if exists public.user_permission_overrides;
