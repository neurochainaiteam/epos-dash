-- 0015_order_items_staff_write.sql
--
-- Align order line-item write access with the base `orders` table, which already
-- allows ANY authenticated user to insert ("orders: staff+ insert"). Order-taking
-- is a staff activity, so staff must be able to write line items + add-ons +
-- bump the per-location counter — not just managers/directors.
--
-- 0005 set these to manager+ only, which would let staff save an order header but
-- not its lines. This relaxes the three write policies to authenticated (matching
-- orders). Reversible, non-destructive (policy swap only; no data touched).
--
-- Re-runnable: each policy is dropped-if-exists before recreate.

drop policy if exists "order_line_items: mgr write" on public.order_line_items;
drop policy if exists "order_line_items: staff write" on public.order_line_items;
create policy "order_line_items: staff write" on public.order_line_items
  for all to authenticated using (true) with check (true);

drop policy if exists "line_item_addons: mgr write" on public.line_item_addons;
drop policy if exists "line_item_addons: staff write" on public.line_item_addons;
create policy "line_item_addons: staff write" on public.line_item_addons
  for all to authenticated using (true) with check (true);

drop policy if exists "order_counters: mgr write" on public.order_counters;
drop policy if exists "order_counters: staff write" on public.order_counters;
create policy "order_counters: staff write" on public.order_counters
  for all to authenticated using (true) with check (true);
