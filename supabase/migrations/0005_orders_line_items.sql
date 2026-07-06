-- 0005_orders_line_items.sql
-- Granular customer-order capture: line items + STRUCTURED add-ons (not free
-- text), order status/customer fields, and a per-location sequential reference
-- counter. This is what Recommendations / basket analysis / evidence depend on.
--
-- NOT YET APPLIED. Reversible, non-destructive (additive columns + new tables;
-- no DROP/TRUNCATE/DELETE). Review, then run in Supabase → SQL Editor. Until
-- applied, the New Order flow persists the same shape in localStorage
-- (src/lib/ordersStore.js), so capture + all analytics work now.

-- 1. Extend the existing orders table (additive, safe defaults).
alter table public.orders add column if not exists status        text not null default 'new';
alter table public.orders add column if not exists customer_name text;
alter table public.orders add column if not exists notes         text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'orders_status_check') then
    alter table public.orders add constraint orders_status_check
      check (status in ('new','preparing','completed','cancelled'));
  end if;
end $$;

-- 2. Line items — one row per menu item on an order.
create table if not exists public.order_line_items (
  id         uuid primary key default gen_random_uuid(),
  order_id   uuid not null references public.orders(id) on delete cascade,
  recipe_id  uuid references public.recipes(id),   -- link to the menu item where it exists
  item_name  text not null,                        -- name snapshot at order time
  qty        int  not null default 1 check (qty > 0),
  unit_price numeric(8,2)  not null default 0,
  line_total numeric(10,2) not null default 0,
  position   int  not null default 0,
  created_at timestamptz   not null default now()
);
create index if not exists order_line_items_order_idx  on public.order_line_items (order_id);
create index if not exists order_line_items_recipe_idx on public.order_line_items (recipe_id);

-- 3. Structured add-ons — one row per add-on on a line (granular, NOT free text).
create table if not exists public.line_item_addons (
  id           uuid primary key default gen_random_uuid(),
  line_item_id uuid not null references public.order_line_items(id) on delete cascade,
  name         text not null,
  price        numeric(8,2) not null default 0
);
create index if not exists line_item_addons_line_idx on public.line_item_addons (line_item_id);

-- 4. Per-location sequential reference counter (BRM-0001, LEI-0001, …).
create table if not exists public.order_counters (
  location_id text primary key references public.locations(id),
  last_seq    int not null default 0
);

-- RLS: authenticated read; manager+ write (mirrors the orders table's policy).
alter table public.order_line_items enable row level security;
alter table public.line_item_addons enable row level security;
alter table public.order_counters   enable row level security;

create policy "order_line_items: read" on public.order_line_items for select to authenticated using (true);
create policy "line_item_addons: read" on public.line_item_addons for select to authenticated using (true);
create policy "order_counters: read"   on public.order_counters   for select to authenticated using (true);

create policy "order_line_items: mgr write" on public.order_line_items for all to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('manager','director')))
  with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('manager','director')));
create policy "line_item_addons: mgr write" on public.line_item_addons for all to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('manager','director')))
  with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('manager','director')));
create policy "order_counters: mgr write" on public.order_counters for all to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('manager','director')))
  with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('manager','director')));

-- Reverse:
--   drop table if exists public.line_item_addons;
--   drop table if exists public.order_line_items;
--   drop table if exists public.order_counters;
--   alter table public.orders drop constraint if exists orders_status_check;
--   alter table public.orders drop column if exists status,
--     drop column if exists customer_name, drop column if exists notes;
