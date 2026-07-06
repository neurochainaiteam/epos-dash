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
