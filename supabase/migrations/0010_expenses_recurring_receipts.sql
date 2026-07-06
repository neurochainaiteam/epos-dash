-- 0010_expenses_recurring_receipts.sql
-- Extends the existing expenses table with recurrence + a receipt reference.
-- (P&L and Analytics already read this same table via fetchExpensesInRange —
-- expenses here are the single source of overheads. No parallel system.)
--
-- NOT YET APPLIED. Reversible, non-destructive. Until applied, recurrence
-- templates + receipt data-URLs persist in localStorage (src/lib/expensesExtras.js).

alter table public.expenses add column if not exists recurring         boolean not null default false;
alter table public.expenses add column if not exists recurrence_period text;      -- 'monthly' | 'annual'
alter table public.expenses add column if not exists recurrence_id     uuid;      -- groups generated instances of one series
alter table public.expenses add column if not exists receipt_url       text;      -- Supabase Storage path or URL

create index if not exists expenses_recurrence_idx on public.expenses (recurrence_id);

-- Receipt files: create a Storage bucket named 'receipts' in Supabase (Storage
-- UI or `insert into storage.buckets`), then store the object path in
-- receipt_url. Until Storage is set up, the app keeps a local data-URL preview.

-- Reverse:
--   alter table public.expenses drop column if exists recurring,
--     drop column if exists recurrence_period, drop column if exists recurrence_id,
--     drop column if exists receipt_url;
