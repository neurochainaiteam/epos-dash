// Applies ONLY the receipts storage RLS policy (idempotent). Run it yourself:
//   node supabase/apply_storage_policy.mjs
// Uses SUPABASE_DB_URL from .env.local.
import pg from 'pg'
import { readFileSync } from 'node:fs'
const env = Object.fromEntries(readFileSync(new URL('../.env.local', import.meta.url), 'utf8')
  .split('\n').filter((l) => l && !l.startsWith('#')).map((l) => { const i = l.indexOf('='); return [l.slice(0, i), l.slice(i + 1)] }))
const u = new URL(env.SUPABASE_DB_URL)
const c = new pg.Client({ host: u.hostname, port: +u.port, database: u.pathname.slice(1), user: decodeURIComponent(u.username), password: decodeURIComponent(u.password), ssl: { rejectUnauthorized: false } })
await c.connect()
for (const n of ['receipts: authenticated read', 'receipts: authenticated write', 'receipts: authenticated update'])
  await c.query(`drop policy if exists "${n}" on storage.objects`)
await c.query(readFileSync(new URL('./storage_receipts_policy.sql', import.meta.url), 'utf8'))
const { rows } = await c.query("select policyname, cmd from pg_policies where schemaname='storage' and tablename='objects' and policyname like 'receipts:%' order by policyname")
console.log('receipts storage policies now present:')
rows.forEach((r) => console.log('  ✓', r.policyname, '['+r.cmd+']'))
await c.end()
