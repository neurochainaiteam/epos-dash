-- ---------------------------------------------------------------------------
-- Storage RLS policy for the private `receipts` bucket.
-- The bucket itself is already created. This lets a SIGNED-IN user upload a
-- receipt from the browser and read it back (signed URL). Paste into Supabase
-- → SQL Editor and run (byte-exact; use pbcopy if chat mangles it).
-- Until this runs, receipt uploads no-op and the app uses the local preview.
-- ---------------------------------------------------------------------------

create policy "receipts: authenticated read"
  on storage.objects for select to authenticated
  using (bucket_id = 'receipts');

create policy "receipts: authenticated write"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'receipts');

create policy "receipts: authenticated update"
  on storage.objects for update to authenticated
  using (bucket_id = 'receipts') with check (bucket_id = 'receipts');

-- Reverse:
--   drop policy if exists "receipts: authenticated read"   on storage.objects;
--   drop policy if exists "receipts: authenticated write"  on storage.objects;
--   drop policy if exists "receipts: authenticated update" on storage.objects;
