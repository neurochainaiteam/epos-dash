import pg from 'pg'; import fs from 'fs'
const env = Object.fromEntries(fs.readFileSync(new URL('../.env.local', import.meta.url),'utf8').split('\n').filter(l=>l.includes('=')).map(l=>{const i=l.indexOf('=');return [l.slice(0,i).trim(), l.slice(i+1).trim().replace(/^["']|["']$/g,'')]}))
const c = new pg.Client({connectionString:env.SUPABASE_DB_URL, ssl:{rejectUnauthorized:false}}); await c.connect()
try { await c.query(fs.readFileSync(new URL('./migrations/0018_rls_perf.sql', import.meta.url),'utf8')); console.log('✅ migration 0018 applied (walls optimized)') }
catch(e){ console.log('❌ FAILED:', e.message); try{await c.query('rollback')}catch{}; process.exit(1) }
await c.end()
