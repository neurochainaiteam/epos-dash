// INSTANT UNDO for migration 0017 — reverts the org functions to their 0016
// (pre-act-as) definitions, removes the acting-org column + RPC. Run:
//   node supabase/rollback_0017.mjs
import pg from 'pg'; import fs from 'fs'
const env = Object.fromEntries(fs.readFileSync(new URL('../.env.local', import.meta.url),'utf8').split('\n').filter(l=>l.includes('=')).map(l=>{const i=l.indexOf('=');return [l.slice(0,i).trim(), l.slice(i+1).trim().replace(/^["']|["']$/g,'')]}))
const c = new pg.Client({connectionString:env.SUPABASE_DB_URL, ssl:{rejectUnauthorized:false}}); await c.connect()
const sql = `
begin;
create or replace function public.current_org_id() returns uuid
  language sql stable security definer set search_path = public as $fn$
  select org_id from public.profiles where id = auth.uid()
$fn$;
create or replace function public.app_org_access(row_org uuid) returns boolean
  language sql stable security definer set search_path = public as $fn$
  select public.is_platform_admin() or (row_org is not null and row_org = public.current_org_id())
$fn$;
drop function if exists public.set_acting_org(uuid);
drop function if exists public.acting_org_id();
alter table public.profiles drop column if exists acting_org_id;
commit;`
try { await c.query(sql); console.log('✅ rolled back 0017 — org functions restored to 0016 behaviour, acting-org removed') }
catch(e){ console.log('❌ rollback failed:', e.message); try{await c.query('rollback')}catch{} }
await c.end()
