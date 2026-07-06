-- =============================================================================
-- Migration 0001 — per-item stock batches (lots) with expiry + FIFO rotation
--
-- Adds inventory_batches (many per item), makes inventory_items.in_stock a
-- trigger-maintained SUM of its batches, backfills existing stock as one
-- "opening" batch, and adds a FIFO depletion function.
--
-- Review, then run the whole file in Supabase → SQL Editor.
-- Safe to run once. (Also fold the table/trigger/function into schema.sql for
-- fresh deploys; the backfill in step 4 is migration-only.)
-- =============================================================================

-- 1. Batches table — many batches (lots) per inventory item ------------------
create table if not exists public.inventory_batches (
  id            uuid primary key default gen_random_uuid(),
  item_id       uuid not null references public.inventory_items(id) on delete cascade,
  location_id   text not null references public.locations(id),   -- mirrors the item's location
  qty           numeric(10,3) not null default 0 check (qty >= 0),
  expiry_date   date,                          -- null = non-perishable / unknown
  received_date date not null default current_date,
  cost          numeric(8,4),                  -- optional per-delivery unit cost
  supplier_name text,                          -- optional per-delivery supplier
  note          text not null default '',
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create index if not exists inventory_batches_item_idx        on public.inventory_batches (item_id);
create index if not exists inventory_batches_item_expiry_idx on public.inventory_batches (item_id, expiry_date);

-- 2. RLS — mirror inventory_items (authenticated read; manager+ write) --------
alter table public.inventory_batches enable row level security;

create policy "inventory_batches: authenticated read"
  on public.inventory_batches for select to authenticated using (true);

create policy "inventory_batches: manager+ write"
  on public.inventory_batches for all to authenticated
  using (
    exists (select 1 from public.profiles p
            where p.id = auth.uid() and p.role in ('manager', 'director'))
  );

-- 3. Keep inventory_items.in_stock = SUM(batches.qty), maintained by trigger --
create or replace function public.recompute_item_stock() returns trigger language plpgsql security definer as $func$
declare target uuid := coalesce(new.item_id, old.item_id);
begin
  update public.inventory_items i
     set in_stock   = coalesce((select sum(b.qty) from public.inventory_batches b
                                where b.item_id = target), 0),
         updated_at = now()
   where i.id = target;
  return null;
end;
$func$;

drop trigger if exists trg_inventory_batch_stock on public.inventory_batches;
create trigger trg_inventory_batch_stock
  after insert or update or delete on public.inventory_batches
  for each row execute function public.recompute_item_stock();

-- 4. Backfill — turn each item's current stock into one "opening" batch -------
--    (expiry unknown → null). The trigger recomputes in_stock to the same
--    value, so totals are unchanged. Skips items that already have batches.
insert into public.inventory_batches (item_id, location_id, qty, received_date, cost, supplier_name, note)
select i.id, i.location_id, i.in_stock, current_date, i.cost, i.supplier_name, 'Opening balance'
from public.inventory_items i
where i.in_stock > 0
  and not exists (select 1 from public.inventory_batches b where b.item_id = i.id);

-- 5. FIFO depletion — draw down oldest-expiry batch first --------------------
create or replace function public.deplete_item_stock(p_item uuid, p_amount numeric) returns numeric language plpgsql security definer as $deplete$
declare remaining numeric := p_amount; b record;
begin
  for b in select id, qty from public.inventory_batches
           where item_id = p_item and qty > 0
           order by expiry_date asc nulls last, received_date asc, created_at asc
  loop
    exit when remaining <= 0;
    if b.qty <= remaining then
      delete from public.inventory_batches where id = b.id;       -- batch fully consumed
      remaining := remaining - b.qty;
    else
      update public.inventory_batches set qty = qty - remaining, updated_at = now() where id = b.id;
      remaining := 0;
    end if;
  end loop;
  return p_amount - remaining;   -- amount actually removed
end;
$deplete$;
