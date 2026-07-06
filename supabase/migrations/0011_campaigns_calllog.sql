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
create index if not exists call_log_loc_idx on public.call_log (location_id, at);

alter table public.campaigns enable row level security;
alter table public.call_log  enable row level security;
create policy "campaigns: read" on public.campaigns for select to authenticated using (true);
create policy "campaigns: mgr write" on public.campaigns for all to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('manager','director')))
  with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('manager','director')));
create policy "call_log: read" on public.call_log for select to authenticated using (true);
create policy "call_log: write" on public.call_log for all to authenticated using (true) with check (true);

-- Reverse:
--   drop table if exists public.call_log;
--   drop table if exists public.campaigns;
--   alter table public.orders drop column if exists promo_code;
