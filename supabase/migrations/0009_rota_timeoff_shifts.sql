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

create policy "shifts: read"            on public.shifts            for select to authenticated using (true);
create policy "shifts: mgr write"       on public.shifts            for all to authenticated using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('manager','director'))) with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('manager','director')));
create policy "time_off: read"          on public.time_off_requests for select to authenticated using (true);
create policy "time_off: write"         on public.time_off_requests for all to authenticated using (true) with check (true);
create policy "open_shifts: read"       on public.open_shifts       for select to authenticated using (true);
create policy "open_shifts: write"      on public.open_shifts       for all to authenticated using (true) with check (true);
create policy "swaps: read"             on public.swap_requests     for select to authenticated using (true);
create policy "swaps: write"            on public.swap_requests     for all to authenticated using (true) with check (true);

-- Reverse:
--   drop table if exists public.swap_requests, public.open_shifts,
--     public.time_off_requests, public.shifts;
--   alter table public.staff_members drop column if exists contact, drop column if exists availability;
