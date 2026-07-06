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
create policy "floors: read" on public.floors for select to authenticated using (true);
create policy "floors: mgr write" on public.floors for all to authenticated using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('manager','director'))) with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('manager','director')));
create policy "floor_tables: read" on public.floor_tables for select to authenticated using (true);
create policy "floor_tables: mgr write" on public.floor_tables for all to authenticated using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('manager','director'))) with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('manager','director')));
create policy "reservations: read" on public.reservations for select to authenticated using (true);
create policy "reservations: write" on public.reservations for all to authenticated using (true) with check (true);

-- Reverse:
--   drop table if exists public.reservations;
--   drop table if exists public.floor_tables;
--   drop table if exists public.floors;
