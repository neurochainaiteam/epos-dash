// Applies migration 0016 (multi-tenant foundation) to the live DB in one
// transaction, then verifies. Run:  node supabase/apply_0016.mjs
import pg from 'pg'; import fs from 'fs'
const env = Object.fromEntries(fs.readFileSync(new URL('../.env.local', import.meta.url),'utf8').split('\n').filter(l=>l.includes('=')).map(l=>{const i=l.indexOf('=');return [l.slice(0,i).trim(), l.slice(i+1).trim().replace(/^["']|["']$/g,'')]}))
const c = new pg.Client({connectionString:env.SUPABASE_DB_URL, ssl:{rejectUnauthorized:false}}); await c.connect()
const sql = fs.readFileSync(new URL('./migrations/0016_multitenant.sql', import.meta.url),'utf8')
try { await c.query(sql); console.log('✅ migration 0016 applied (committed)') }
catch(e){ console.log('❌ FAILED (rolled back):', e.message); try{await c.query('rollback')}catch{}; await c.end(); process.exit(1) }
const q=async(s)=>(await c.query(s)).rows
const org=(await q(`select id,name from public.organizations where slug='client-1-demo'`))[0]
console.log('org "Client #1":', org?`${org.name} (${org.id})`:'MISSING')
console.log('orders null-org (want 0):', (await q(`select count(*)::int n from public.orders where org_id is null`))[0].n)
console.log('profiles null-org (want 0):', (await q(`select count(*)::int n from public.profiles where org_id is null`))[0].n)
console.log('org-isolation policies:', (await q(`select count(*)::int n from pg_policies where schemaname='public' and policyname like '%org isolation%'`))[0].n)
console.log('helper fns:', (await q(`select proname from pg_proc where proname in ('current_org_id','is_platform_admin','app_org_access') order by 1`)).map(r=>r.proname).join(', '))
await c.end()
