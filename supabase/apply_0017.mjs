// Applies migration 0017 (act-as-client) to the live DB. Run: node supabase/apply_0017.mjs
import pg from 'pg'; import fs from 'fs'
const env = Object.fromEntries(fs.readFileSync(new URL('../.env.local', import.meta.url),'utf8').split('\n').filter(l=>l.includes('=')).map(l=>{const i=l.indexOf('=');return [l.slice(0,i).trim(), l.slice(i+1).trim().replace(/^["']|["']$/g,'')]}))
const c = new pg.Client({connectionString:env.SUPABASE_DB_URL, ssl:{rejectUnauthorized:false}}); await c.connect()
const sql = fs.readFileSync(new URL('./migrations/0017_act_as_client.sql', import.meta.url),'utf8')
try { await c.query(sql); console.log('✅ migration 0017 applied') }
catch(e){ console.log('❌ FAILED:', e.message); try{await c.query('rollback')}catch{}; await c.end(); process.exit(1) }
const q=async(s)=>(await c.query(s)).rows
console.log('acting_org_id column:', (await q(`select 1 from information_schema.columns where table_name='profiles' and column_name='acting_org_id'`)).length?'present':'MISSING')
console.log('fns:', (await q(`select proname from pg_proc where proname in ('acting_org_id','current_org_id','app_org_access','set_acting_org') order by 1`)).map(r=>r.proname).join(', '))
await c.end()
