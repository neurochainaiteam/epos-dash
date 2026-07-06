// ---------------------------------------------------------------------------
// provision-client — Supabase Edge Function (PHASE 3)
//
// Backs the in-app "New Client" button for NeuroChain platform admins. Creates a
// brand-new organisation + a director admin (email invite) + optional starter
// branch. Same job as supabase/provision_client.mjs, but callable from the app
// and gated to platform admins (service-role never touches the browser).
//
// Deploy: supabase functions deploy provision-client
// ---------------------------------------------------------------------------

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } })

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)

  const URL = Deno.env.get('SUPABASE_URL')!
  const ANON = Deno.env.get('SUPABASE_ANON_KEY')!
  const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  const APP_URL = Deno.env.get('APP_URL') ?? 'https://epos-dash.vercel.app'

  // ---- caller must be a signed-in platform admin ----
  const authHeader = req.headers.get('Authorization') ?? ''
  if (!authHeader.startsWith('Bearer ')) return json({ error: 'Not signed in' }, 401)
  const caller = createClient(URL, ANON, { global: { headers: { Authorization: authHeader } } })
  const { data: ud, error: ue } = await caller.auth.getUser()
  if (ue || !ud?.user) return json({ error: 'Invalid session' }, 401)
  const { data: prof } = await caller.from('profiles').select('is_platform_admin').eq('id', ud.user.id).single()
  if (!prof?.is_platform_admin) return json({ error: 'Only NeuroChain platform admins can create clients' }, 403)

  // Rate limit: max 10 new clients per minute per admin.
  const { data: rlOk } = await caller.rpc('rate_limit_ok', { p_action: 'provision_client', p_max: 10, p_window: 60 })
  if (rlOk === false) return json({ error: 'Too many new clients in a short time — please wait a minute.' }, 429)

  // ---- validate ----
  let body: Record<string, unknown>
  try { body = await req.json() } catch { return json({ error: 'Invalid JSON' }, 400) }
  const name = String(body.name ?? '').trim()
  const adminEmail = String(body.adminEmail ?? '').trim().toLowerCase()
  const adminName = String(body.adminName ?? '').trim() || adminEmail.split('@')[0]
  const plan = ['starter', 'pro', 'multisite'].includes(String(body.plan)) ? String(body.plan) : 'starter'
  const branch = String(body.branch ?? '').trim()
  const city = String(body.city ?? '').trim() || branch
  if (!name) return json({ error: 'Client name is required' }, 400)
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(adminEmail)) return json({ error: 'A valid admin email is required' }, 400)

  const admin = createClient(URL, SERVICE, { auth: { autoRefreshToken: false, persistSession: false } })

  // admin email must be free
  const exists = (await admin.auth.admin.listUsers({ page: 1, perPage: 200 })).data.users.find((u) => u.email === adminEmail)
  if (exists) return json({ error: 'That admin email already has an account' }, 409)

  // unique slug
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'client'
  let slug = base, n = 1
  while ((await admin.from('organizations').select('id').eq('slug', slug).maybeSingle()).data) slug = `${base}-${++n}`

  // 1. org
  const { data: org, error: oe } = await admin.from('organizations').insert({ name, slug, plan, status: 'active' }).select('id').single()
  if (oe) return json({ error: `Could not create organisation: ${oe.message}` }, 500)

  // 2. admin invite
  const { data: inv, error: ie } = await admin.auth.admin.inviteUserByEmail(adminEmail, {
    data: { name: adminName, role: 'director', org_id: org.id }, redirectTo: `${APP_URL}/set-password`,
  })
  if (ie) { await admin.from('organizations').delete().eq('id', org.id); return json({ error: `Invite failed: ${ie.message}` }, 400) }

  // 3. director profile
  const { error: pe } = await admin.from('profiles').upsert(
    { id: inv.user.id, name: adminName, role: 'director', org_id: org.id, status: 'active', is_platform_admin: false }, { onConflict: 'id' })
  if (pe) return json({ error: `Client made but admin profile failed: ${pe.message}`, org_id: org.id }, 500)

  // 4. optional starter branch
  if (branch) {
    let lid = `${slug}-1`, m = 1
    while ((await admin.from('locations').select('id').eq('id', lid).maybeSingle()).data) lid = `${slug}-${++m}`
    await admin.from('locations').insert({ id: lid, name: branch, city: city || branch, status: 'active', org_id: org.id })
  }

  return json({ ok: true, org_id: org.id, slug, name, adminEmail })
})
