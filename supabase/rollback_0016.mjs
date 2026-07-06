// INSTANT UNDO for migration 0016 — removes the org walls + trigger and restores
// the pre-migration read behaviour, returning the app to normal single-tenant.
// The org_id columns are left in place (harmless). Run: node supabase/rollback_0016.mjs
import pg from 'pg'; import fs from 'fs'
const env = Object.fromEntries(fs.readFileSync(new URL('../.env.local', import.meta.url),'utf8').split('\n').filter(l=>l.includes('=')).map(l=>{const i=l.indexOf('=');return [l.slice(0,i).trim(), l.slice(i+1).trim().replace(/^["']|["']$/g,'')]}))
const c = new pg.Client({connectionString:env.SUPABASE_DB_URL, ssl:{rejectUnauthorized:false}}); await c.connect()
const q=async(s)=>(await c.query(s)).rows
// drop every org-isolation restrictive policy
const pols = await q(`select tablename, policyname from pg_policies where schemaname='public' and policyname like '%org isolation%'`)
await c.query('begin')
try {
  for (const p of pols) await c.query(`drop policy if exists "${p.policyname}" on public.${p.tablename}`)
  await c.query(`drop trigger if exists trg_protect_profile_privileged on public.profiles`)
  // restore profile read so team lists / login still work single-tenant
  await c.query(`drop policy if exists "profiles: same-org read" on public.profiles`)
  await c.query(`drop policy if exists "profiles: allow read on login" on public.profiles`)
  await c.query(`create policy "profiles: allow read on login" on public.profiles for select to authenticated using (true)`)
  await c.query('commit')
  console.log(`✅ rolled back: dropped ${pols.length} org-isolation policies + trigger; restored profile read. App is back to single-tenant.`)
} catch(e){ await c.query('rollback'); console.log('❌ rollback failed:', e.message) }
await c.end()
