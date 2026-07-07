// ---------------------------------------------------------------------------
// provision_client.mjs — PHASE 2: spin up a brand-new client (organisation) with
// its own private, EMPTY dashboard + a director admin login. The NeuroChain team
// runs this when a client buys. The client's data is walled off from every other
// client by the Phase-1 org rules — nothing is shared.
//
// Usage:
//   node supabase/provision_client.mjs \
//     --name "Joe's Pizza"            (required — the client/business name)
//     --admin-email joe@example.com   (required — their admin's email)
//     [--admin-name "Joe Bloggs"]     (defaults to the email name)
//     [--plan starter|pro|multisite]  (default: starter)
//     [--branch "High Street"]        (optional — create a first branch for them)
//     [--city "Leeds"]                (branch city; defaults to the branch name)
//     [--password 'TempPass123!']     (optional — set a password directly instead
//                                      of emailing an invite; mainly for testing)
//
// By default the admin gets an EMAIL INVITE to set their own password (lands on
// https://epos-dash.vercel.app/set-password). The client then adds their own
// branches/menu/staff inside the app.
// ---------------------------------------------------------------------------

import { createClient } from '@supabase/supabase-js'
import pg from 'pg'; import fs from 'fs'

const APP_URL = 'https://epos-dash.vercel.app'

// ---- args ----
const args = {}
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i]
  if (a.startsWith('--')) { const k = a.slice(2); const v = process.argv[i + 1]?.startsWith('--') ? true : process.argv[++i]; args[k] = v }
}
const name = args.name
const adminEmail = String(args['admin-email'] || '').trim().toLowerCase()
const adminName = args['admin-name'] || (adminEmail ? adminEmail.split('@')[0] : '')
const plan = args.plan || 'starter'
const branch = args.branch
const city = args.city || branch
const password = args.password

if (!name || !adminEmail) {
  console.error('Missing required args. Need at least --name and --admin-email.\nExample:\n  node supabase/provision_client.mjs --name "Joe\'s Pizza" --admin-email joe@example.com')
  process.exit(1)
}
if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(adminEmail)) { console.error('Invalid --admin-email'); process.exit(1) }
if (!['starter', 'pro', 'multisite'].includes(plan)) { console.error("--plan must be starter | pro | multisite"); process.exit(1) }

// ---- env ----
const env = Object.fromEntries(fs.readFileSync(new URL('../.env', import.meta.url), 'utf8').split('\n').filter((l) => l.includes('=')).map((l) => { const i = l.indexOf('='); return [l.slice(0, i).trim(), l.slice(i + 1).trim().replace(/^["']|["']$/g, '')] }))
const envL = Object.fromEntries(fs.readFileSync(new URL('../.env.local', import.meta.url), 'utf8').split('\n').filter((l) => l.includes('=')).map((l) => { const i = l.indexOf('='); return [l.slice(0, i).trim(), l.slice(i + 1).trim().replace(/^["']|["']$/g, '')] }))
const admin = createClient(env.VITE_SUPABASE_URL, envL.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })
const pc = new pg.Client({ connectionString: envL.SUPABASE_DB_URL, ssl: { rejectUnauthorized: false } })
await pc.connect()
const q = async (s, p) => (await pc.query(s, p)).rows

async function main() {
  // 1. Guard: the admin email must not already belong to an account.
  const existing = (await admin.auth.admin.listUsers({ page: 1, perPage: 200 })).data.users.find((u) => u.email === adminEmail)
  if (existing) { throw new Error(`${adminEmail} already has an account — pick a different admin email.`) }

  // 2. Unique slug from the client name.
  const base = String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'client'
  let slug = base, n = 1
  while ((await q('select 1 from public.organizations where slug=$1', [slug])).length) slug = `${base}-${++n}`

  // 3. Create the organisation (the client).
  const org = (await q(`insert into public.organizations (name, slug, plan, status) values ($1,$2,$3,'active') returning id`, [name, slug, plan]))[0]
  console.log(`✓ organisation created: "${name}"  (id ${org.id}, plan ${plan})`)

  // 4. Create the admin auth user — invite email, or direct password if given.
  let userId
  if (password) {
    const { data, error } = await admin.auth.admin.createUser({ email: adminEmail, password, email_confirm: true, user_metadata: { name: adminName, role: 'director', org_id: org.id } })
    if (error) throw new Error(`create admin failed: ${error.message}`)
    userId = data.user.id
    console.log(`✓ admin account created with a password (${adminEmail})`)
  } else {
    const { data, error } = await admin.auth.admin.inviteUserByEmail(adminEmail, { data: { name: adminName, role: 'director', org_id: org.id }, redirectTo: `${APP_URL}/set-password` })
    if (error) throw new Error(`invite failed: ${error.message}`)
    userId = data.user.id
    console.log(`✓ invite email sent to ${adminEmail} (they set their own password)`)
  }

  // 5. Their profile — director of THIS org, not a platform admin.
  await q(`insert into public.profiles (id, name, role, org_id, status, is_platform_admin) values ($1,$2,'director',$3,'active',false)
    on conflict (id) do update set name=excluded.name, role='director', org_id=excluded.org_id, status='active', is_platform_admin=false`, [userId, adminName, org.id])
  console.log(`✓ admin profile set: ${adminName} — director of "${name}"`)

  // 6. Optional starter branch so the dashboard isn't empty on day one.
  if (branch) {
    let lid = `${slug}-1`, m = 1
    while ((await q('select 1 from public.locations where id=$1', [lid])).length) lid = `${slug}-${++m}`
    await q(`insert into public.locations (id, name, city, status, org_id) values ($1,$2,$3,'active',$4)`, [lid, branch, city || branch, org.id])
    console.log(`✓ starter branch created: "${branch}" (${city || branch})`)
  }

  console.log(`\n🎉 Client "${name}" is live.`)
  console.log(`   Admin: ${adminName} <${adminEmail}>  →  sign in at ${APP_URL}`)
  console.log(`   Their dashboard starts EMPTY and is fully walled off from every other client.`)
  if (!password) console.log(`   (They'll get an email to set their password — check spam if it doesn't arrive.)`)
}

try { await main() } catch (e) { console.error('\n❌ Provisioning failed:', e.message); await pc.end(); process.exit(1) }
await pc.end()
