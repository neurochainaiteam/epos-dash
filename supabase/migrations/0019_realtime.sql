-- 0019_realtime.sql — PHASE 4: turn on live updates for the pages that benefit.
-- Adds key tables to the supabase_realtime publication so the app can subscribe to
-- inserts/updates. The org walls (RLS) still apply to realtime, so each client only
-- ever receives live events for THEIR OWN rows. Non-destructive; idempotent.
do $rt$
declare t text;
begin
  foreach t in array array['orders','order_line_items','line_item_addons','daily_snapshots','reservations'] loop
    if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename=t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $rt$;
