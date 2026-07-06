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
create policy "user_invites: director read" on public.user_invites for select to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'director'));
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
