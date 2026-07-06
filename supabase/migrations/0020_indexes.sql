-- 0020_indexes.sql — PHASE 5: composite indexes on the hottest query paths so
-- date-range/branch queries stay fast as clients and data grow. Every query is
-- already org-scoped by RLS, so these lead with org_id then the columns the app
-- filters on (date, location_id). Non-destructive; idempotent.
create index if not exists orders_org_date_idx          on public.orders          (org_id, date);
create index if not exists orders_org_loc_date_idx       on public.orders          (org_id, location_id, date);
create index if not exists waste_log_org_loc_date_idx    on public.waste_log       (org_id, location_id, date);
create index if not exists expenses_org_loc_date_idx     on public.expenses        (org_id, location_id, date);
create index if not exists daily_snapshots_org_date_idx  on public.daily_snapshots (org_id, date);
