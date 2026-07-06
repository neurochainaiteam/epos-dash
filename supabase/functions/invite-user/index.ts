// ---------------------------------------------------------------------------
// invite-user — Supabase Edge Function
//
// Lets a signed-in manager/owner invite a new user to their EPOS dashboard
// WITHOUT anyone ever handling the service-role key in the browser. Supabase
// emails the invitee a secure link; they click it and CHOOSE THEIR OWN password
// on the app's /set-password page, then land in with the role + branch assigned.
//
// Flow:
//   1. Verify the CALLER's JWT and load their profile (role + branch access).
//   2. Authorise: only director/manager may invite. A manager may invite only
//      staff/manager and only to branch(es) they can access. A director may
//      invite anyone, any branch (incl. 'all').
//   3. service-role → auth.admin.inviteUserByEmail(...) with a redirect to the
//      app's /set-password page.
//   4. Upsert the new user's profiles row (role + location_id + status).
//
// Deploy (needs your Supabase login — see supabase/functions/README.md):
//   supabase functions deploy invite-user
//   supabase secrets set APP_URL=https://your-app-url   # optional; body.redirectTo wins
// (SUPABASE_URL / SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY are injected
//  automatically by the platform.)
// ---------------------------------------------------------------------------

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

const ROLES = ['staff', 'manager', 'director']

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)

  const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
  const ANON = Deno.env.get('SUPABASE_ANON_KEY')!
  const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!

  // ---- who is calling? ----
  const authHeader = req.headers.get('Authorization') ?? ''
  if (!authHeader.startsWith('Bearer ')) return json({ error: 'Not signed in' }, 401)

  const caller = createClient(SUPABASE_URL, ANON, { global: { headers: { Authorization: authHeader } } })
  const { data: userData, error: userErr } = await caller.auth.getUser()
  if (userErr || !userData?.user) return json({ error: 'Invalid session' }, 401)

  const { data: callerProfile, error: profErr } = await caller
    .from('profiles').select('role, location_id, location_access, org_id').eq('id', userData.user.id).single()
  if (profErr || !callerProfile) return json({ error: 'No profile for caller' }, 403)
  if (!callerProfile.org_id) return json({ error: 'Your account is not linked to an organisation' }, 403)

  const callerRole = callerProfile.role
  const admin = createClient(SUPABASE_URL, SERVICE, { auth: { autoRefreshToken: false, persistSession: false } })

  // ---- can this caller invite at all? (the `users.invite` permission) --------
  // Effective = per-user override (user_permission_overrides) ?? role default.
  // Role default mirrors roles.js FEATURES: director + manager = true, staff =
  // false. A director always can. This lets an owner grant invite rights to a
  // trusted person (or revoke them from a manager) independent of role.
  let canInvite = callerRole === 'director'
  if (!canInvite) {
    const roleDefault = callerRole === 'manager'
    const { data: ov } = await admin
      .from('user_permission_overrides').select('allowed')
      .eq('user_id', userData.user.id).eq('perm_key', 'users.invite').maybeSingle()
    canInvite = ov ? !!ov.allowed : roleDefault
  }
  if (!canInvite) return json({ error: 'You do not have permission to invite users' }, 403)

  // Rate limit: max 20 invites per minute per user.
  const { data: rlOk } = await caller.rpc('rate_limit_ok', { p_action: 'invite_user', p_max: 20, p_window: 60 })
  if (rlOk === false) return json({ error: 'Too many invites in a short time — please wait a minute and try again.' }, 429)

  // ---- validate the request ----
  let body: Record<string, unknown>
  try { body = await req.json() } catch { return json({ error: 'Invalid JSON' }, 400) }
  const email = String(body.email ?? '').trim().toLowerCase()
  const name = String(body.name ?? '').trim()
  const role = String(body.role ?? '').trim()
  const locationId = body.location_id == null || body.location_id === 'all' ? null : String(body.location_id)
  const redirectTo = String(body.redirectTo ?? Deno.env.get('APP_URL') ?? '') || undefined

  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ error: 'A valid email is required' }, 400)
  if (!ROLES.includes(role)) return json({ error: 'Invalid role' }, 400)
  if (!name) return json({ error: 'Name is required' }, 400)

  // ---- authorise the SCOPE (only a director can escalate to director / any branch) ----
  if (callerRole !== 'director') {
    if (role === 'director') return json({ error: 'Only an owner can invite a director' }, 403)
    const access = callerProfile.location_access // null = default (their own branch); array = allowed branches
    const allowed = access == null ? [callerProfile.location_id] : access
    if (locationId == null || !allowed.includes(locationId)) {
      return json({ error: 'You can only invite users to a branch you manage' }, 403)
    }
  }

  // ---- create the invite (service-role, server-side only) ----
  const { data: invited, error: inviteErr } = await admin.auth.admin.inviteUserByEmail(email, {
    data: { name, role, location_id: locationId, org_id: callerProfile.org_id, invited_by: userData.user.id },
    redirectTo,
  })
  if (inviteErr) {
    const already = /already been registered|already exists/i.test(inviteErr.message)
    return json({ error: already ? 'That email already has an account' : inviteErr.message }, already ? 409 : 400)
  }

  // ---- create/refresh their profile so role + branch apply on first login ----
  // profiles.status only allows 'active'/'inactive' — the pending-invite state is
  // tracked in user_invites, so the profile is created 'active' (they can work
  // the moment they set their password).
  const newId = invited.user.id
  const { error: upErr } = await admin.from('profiles').upsert(
    { id: newId, name, role, location_id: locationId, status: 'active', org_id: callerProfile.org_id },
    { onConflict: 'id' },
  )
  if (upErr) return json({ error: `User invited but profile failed: ${upErr.message}`, user_id: newId }, 500)

  return json({ ok: true, user_id: newId, email, role, location_id: locationId })
})
