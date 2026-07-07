import { createContext, useContext, useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from '@/lib/supabase'
import * as db from '@/lib/db'
import {
  capabilitiesForRole, effectivePermissionList,
  canAccess as canAccessFor, pagesForRole as pagesForRoleFor, landingPageForRole,
  canSeeFeature, canAccessForUser, PAGES,
} from '@/config/roles'
import { LOCATIONS, ALL_LOCATIONS_ID, hydrateLocationsFromDb } from '@/data/mockData'
import { bustQueryCache } from '@/hooks/useQuery'

const AppContext = createContext(null)

const PERMISSIONS_KEY = 'neurochain.permissions'        // role-level page overrides
const USER_PERMS_KEY  = 'neurochain.userPermissions'    // { [userId]: { [permKey]: bool } }
const USER_ROLES_KEY  = 'neurochain.userRoles'          // { [userId]: role } local role overrides
const USER_LOCS_KEY   = 'neurochain.userLocations'      // { [userId]: 'all' | ['bham', …] } branch access
const USER_STATUS_KEY = 'neurochain.userStatus'         // { [userId]: 'inactive' }  (absent = active)
const INVITES_KEY     = 'neurochain.invitedUsers'       // [{ id, name, email, role, locations }] locally-added

function loadJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key)
    return raw ? JSON.parse(raw) : fallback
  } catch {
    return fallback
  }
}

// Every org-scoped hybrid cache (locations, recipes, rota, floor plan,
// checklists, campaigns, permissions, …) is stored under this prefix. On a
// shared device, one account's cached rows must never bleed into the next
// account's session — clear them all at every account-boundary transition
// (sign-in, sign-out, platform-admin "act as client" switch).
function clearLocalOrgCache() {
  Object.keys(localStorage)
    .filter((k) => k.startsWith('neurochain.'))
    .forEach((k) => localStorage.removeItem(k))
}

// Client-side 7-day inactivity sign-out. NOTE: this is a UI-layer nicety, not
// a real security boundary — the underlying Supabase refresh token stays
// valid indefinitely (session inactivity/timebox limits require a Supabase
// Pro plan; the free tier rejects that config with a 402). Upgrade to Pro to
// make this server-enforced instead of just client-enforced.
const LAST_SEEN_KEY = 'neurochain.lastSeen'
const INACTIVITY_MS = 7 * 24 * 60 * 60 * 1000
function touchActivity() {
  localStorage.setItem(LAST_SEEN_KEY, String(Date.now()))
}
function isSessionStale() {
  const raw = localStorage.getItem(LAST_SEEN_KEY)
  if (!raw) return false   // no record yet — e.g. fresh sign-in — not stale
  const last = Number(raw)
  return Number.isFinite(last) && Date.now() - last > INACTIVITY_MS
}

export function AppProvider({ children }) {
  const [session, setSession] = useState(null)
  const [profile, setProfile] = useState(null)   // { role, name, job_title, location_id }
  const [authLoading, setAuthLoading] = useState(true)
  const [permissions, setPermissions] = useState(() => loadJSON(PERMISSIONS_KEY, {}))
  const [userPerms, setUserPerms] = useState(() => loadJSON(USER_PERMS_KEY, {}))
  const [userRoles, setUserRoles] = useState(() => loadJSON(USER_ROLES_KEY, {}))
  const [locationsVersion, setLocationsVersion] = useState(0)
  const bumpLocations = useCallback(() => setLocationsVersion((v) => v + 1), [])
  const [userLocations, setUserLocations] = useState(() => loadJSON(USER_LOCS_KEY, {}))
  const [userStatus, setUserStatus] = useState(() => loadJSON(USER_STATUS_KEY, {}))
  const [invitedUsers, setInvitedUsers] = useState(() => loadJSON(INVITES_KEY, []))

  // Fetch the profile row plus the matching location name for the given user ID.
  async function fetchProfile(userId) {
    const { data, error } = await supabase
      .from('profiles')
      .select('role, name, job_title, location_id, org_id, acting_org_id, is_platform_admin')
      .eq('id', userId)
      .maybeSingle()
    if (error) throw new Error(`Profile fetch failed: ${error.message} (${error.code})`)
    if (!data) return null

    if (data.location_id) {
      const { data: loc } = await supabase
        .from('locations')
        .select('name')
        .eq('id', data.location_id)
        .maybeSingle()
      return { ...data, location_name: loc?.name ?? data.location_id }
    }

    return { ...data, location_name: null }
  }

  // On mount: restore the existing session (Supabase stores it in localStorage).
  useEffect(() => {
    supabase.auth.getSession().then(async ({ data: { session: s } }) => {
      if (s?.user) {
        if (isSessionStale()) {
          // 7+ days since this device last used the app — sign out instead of
          // silently resuming (see the note above isSessionStale).
          await supabase.auth.signOut()
          clearLocalOrgCache()
          setSession(null)
          setProfile(null)
          setAuthLoading(false)
          return
        }
        setSession(s)
        try {
          const p = await fetchProfile(s.user.id)
          setProfile(p)
          touchActivity()
        } catch {
          setProfile(null)
        }
      } else {
        setSession(s)
      }
      setAuthLoading(false)
    })

    // Only handle session restore and token rotation here.
    // SIGNED_IN is handled directly in signIn() to avoid a race.
    const { data: { subscription } } = supabase.auth.onAuthStateChange(async (event, s) => {
      if (event === 'SIGNED_OUT') {
        setSession(null)
        setProfile(null)
      } else if (event === 'TOKEN_REFRESHED' && s?.user) {
        setSession(s)
        try {
          const p = await fetchProfile(s.user.id)
          if (p) setProfile(p)
          touchActivity()
        } catch { /* keep existing profile on refresh error */ }
      }
    })

    return () => subscription.unsubscribe()
  }, [])

  // Keep the activity clock ticking while the tab is open and signed in, so a
  // continuously-open session doesn't get logged out mid-use after 7 days.
  useEffect(() => {
    if (!session) return
    touchActivity()
    const id = setInterval(touchActivity, 30 * 60 * 1000)
    const onVisible = () => { if (document.visibilityState === 'visible') touchActivity() }
    document.addEventListener('visibilitychange', onVisible)
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', onVisible) }
  }, [session])

  // Persist Director-editable permission overrides locally.
  useEffect(() => {
    localStorage.setItem(PERMISSIONS_KEY, JSON.stringify(permissions))
  }, [permissions])
  useEffect(() => {
    localStorage.setItem(USER_PERMS_KEY, JSON.stringify(userPerms))
  }, [userPerms])
  useEffect(() => {
    localStorage.setItem(USER_ROLES_KEY, JSON.stringify(userRoles))
  }, [userRoles])
  useEffect(() => { localStorage.setItem(USER_LOCS_KEY, JSON.stringify(userLocations)) }, [userLocations])
  useEffect(() => { localStorage.setItem(USER_STATUS_KEY, JSON.stringify(userStatus)) }, [userStatus])
  useEffect(() => { localStorage.setItem(INVITES_KEY, JSON.stringify(invitedUsers)) }, [invitedUsers])

  // On mount: reconcile LOCATIONS with the real `locations` table, then re-render.
  useEffect(() => { hydrateLocationsFromDb().then(() => bumpLocations()) }, [])

  // On mount: pull DB-backed role/user permission overrides + invites into state.
  // Best-effort and only fills an EMPTY local store, so local edits are never
  // clobbered (RLS returns nothing unless a real session is signed in).
  useEffect(() => {
    let active = true
    ;(async () => {
      const [ro, uo, inv] = await Promise.all([
        db.fetchPermissionOverrides(), db.fetchUserPermissionOverrides(), db.fetchUserInvites(),
      ])
      if (!active) return
      if (!ro.error && ro.data && Object.keys(ro.data).length) setPermissions((p) => (Object.keys(p).length ? p : ro.data))
      if (!uo.error && uo.data && Object.keys(uo.data).length) setUserPerms((p) => (Object.keys(p).length ? p : uo.data))
      if (!inv.error && inv.data && inv.data.length) setInvitedUsers((p) => (p.length ? p : inv.data))
    })().catch(() => {})
    return () => { active = false }
  }, [])

  async function signIn(email, password) {
    // Wipe any previous account's cached org data on this device BEFORE this
    // session starts hydrating, so it can never bleed into the new account.
    clearLocalOrgCache()
    const { data, error } = await supabase.auth.signInWithPassword({ email, password })
    if (error) throw error
    const p = await fetchProfile(data.user.id)
    if (!p) {
      await supabase.auth.signOut()
      throw new Error('Account found but no profile row exists. Run the director setup SQL in Supabase.')
    }
    setSession(data.session)
    setProfile(p)
    touchActivity()
    // Force every store (locations, recipes, rota, floor plan, …) to hydrate
    // fresh for this account instead of relying on mount-once effects that
    // already ran for whichever account last used this tab.
    window.location.reload()
    return p
  }

  async function signOut() {
    await supabase.auth.signOut()
    bustQueryCache()
    clearLocalOrgCache()
    setSession(null)
    setProfile(null)
    window.location.reload()
  }

  function setLocation(locationId) {
    setProfile((p) => (p ? { ...p, location_id: locationId } : p))
  }

  const setPermission = useCallback((role, pageKey, allowed) => {
    setPermissions((prev) => ({
      ...prev,
      [role]: { ...(prev[role] || {}), [pageKey]: allowed },
    }))
    db.upsertPermissionOverride(role, pageKey, allowed).catch(() => {}) // best-effort; local wins
  }, [])

  const resetPermissions = useCallback(() => {
    setPermissions({})
    db.clearPermissionOverrides().catch(() => {})
  }, [])

  // Per-user override: set/clear a single permission (page key or feature key) for one user.
  const setUserPermission = useCallback((userId, permKey, allowed) => {
    setUserPerms((prev) => ({
      ...prev,
      [userId]: { ...(prev[userId] || {}), [permKey]: allowed },
    }))
    db.upsertUserPermissionOverride(userId, permKey, allowed).catch(() => {})
  }, [])

  const clearUserPermission = useCallback((userId, permKey) => {
    setUserPerms((prev) => {
      const next = { ...(prev[userId] || {}) }
      delete next[permKey]
      return { ...prev, [userId]: next }
    })
    db.deleteUserPermissionOverride(userId, permKey).catch(() => {})
  }, [])

  // Change a user's role. Optimistic local override (always works for the demo);
  // also best-effort persisted to the DB profiles row (requires a director UPDATE
  // policy + an authed director session — see MIGRATIONS-TO-REVIEW.md).
  const setUserRoleOverride = useCallback(async (userId, newRole) => {
    setUserRoles((prev) => ({ ...prev, [userId]: newRole }))
    if (userId === session?.user?.id) setProfile((p) => (p ? { ...p, role: newRole } : p))
    try {
      await supabase.from('profiles').update({ role: newRole }).eq('id', userId)
    } catch { /* local override still applies; DB write may be blocked by RLS */ }
  }, [session])

  // Effective role for any user = DB role unless a local override exists.
  const effectiveRoleFor = useCallback((userId, dbRole) => userRoles[userId] || dbRole, [userRoles])

  // Per-user branch access: 'all' or a list of location ids. Absent → default.
  const setUserLocationAccess = useCallback((userId, locs) => {
    setUserLocations((prev) => ({ ...prev, [userId]: locs }))
    db.updateProfileLocationAccess(userId, locs).catch(() => {})
  }, [])
  // Active/inactive status (soft): inactive users keep their record + history.
  const setUserActive = useCallback((userId, active) => {
    setUserStatus((prev) => { const next = { ...prev }; if (active) delete next[userId]; else next[userId] = 'inactive'; return next })
    db.updateProfileStatus(userId, active ? 'active' : 'inactive').catch(() => {})
  }, [])
  const statusFor = useCallback((userId) => (userStatus[userId] === 'inactive' ? 'inactive' : 'active'), [userStatus])
  const locationsFor = useCallback((userId, dbLocationId, roleForUser) => {
    const stored = userLocations[userId]
    if (stored) return stored
    return capabilitiesForRole(roleForUser).allLocations ? 'all' : (dbLocationId ? [dbLocationId] : [])
  }, [userLocations])

  // Invite a user for real: the `invite-user` Edge Function creates the account
  // (service-role, server-side) and Supabase emails them a link to set their own
  // password. We optimistically add them to the roster + user_invites so the UI
  // updates instantly; if the function isn't deployed yet the record still shows
  // (graceful fallback). Returns { ok, error } so the modal can give feedback.
  const addInvitedUser = useCallback(async (u) => {
    const rec = { id: `invite-${Date.now()}-${Math.round(Math.random() * 1e5)}`, invited: true, ...u }
    setInvitedUsers((prev) => [...prev, rec])
    // Track the pending invite in user_invites (roster/pending list).
    db.insertUserInvite(u).then(({ data }) => {
      if (data?.id) setInvitedUsers((prev) => prev.map((x) => (x.id === rec.id ? { ...x, id: data.id } : x)))
    }).catch(() => {})
    // Fire the real invite email via the Edge Function.
    const res = await db.inviteUser(u)
    return { ...res, rec }
  }, [])
  const removeInvitedUser = useCallback((userId) => {
    setInvitedUsers((prev) => prev.filter((u) => u.id !== userId))
    db.deleteUserInvite(userId).catch(() => {})
  }, [])

  // The signed-in user's own effective role (local override wins).
  const role = (session?.user?.id && userRoles[session.user.id]) || profile?.role || null
  const myOverride = (session?.user?.id && userPerms[session.user.id]) || {}

  // The current user's allowed branches (per-user access overrides the default).
  const myLocations = useMemo(() => {
    const uid = session?.user?.id
    return locationsFor(uid, profile?.location_id, role)
  }, [session, profile, role, locationsFor])

  // Determine the active locationId, clamped to the branches the user may see.
  const locationId = useMemo(() => {
    if (!profile) return LOCATIONS[0].id
    if (myLocations === 'all' || capabilitiesForRole(role).allLocations) return profile.location_id || ALL_LOCATIONS_ID
    const list = Array.isArray(myLocations) && myLocations.length ? myLocations : [profile.location_id || LOCATIONS[0].id]
    return list.includes(profile.location_id) ? profile.location_id : list[0]
  }, [profile, role, myLocations])

  // ---- NeuroChain platform admin: "act as" a client -----------------------
  // is_platform_admin grants cross-client access; acting_org_id scopes the whole
  // app (via the DB org functions) to ONE client while set. Enter/exit call the
  // set_acting_org RPC then re-read the profile so the UI reflects the new scope.
  const isPlatformAdmin = !!profile?.is_platform_admin
  const actingOrgId = profile?.acting_org_id || null
  const enterClient = useCallback(async (orgId) => {
    const { error } = await supabase.rpc('set_acting_org', { target: orgId })
    if (error) throw error
    bustQueryCache()   // never show the previous client's cached rows
    clearLocalOrgCache()
    window.location.reload()   // fresh hydration scoped to the client we're now acting as
  }, [])
  const exitClient = useCallback(async () => {
    const { error } = await supabase.rpc('set_acting_org', { target: null })
    if (error) throw error
    bustQueryCache()
    clearLocalOrgCache()
    window.location.reload()
  }, [])

  const value = useMemo(() => {
    const effective = role ? effectivePermissionList(role, permissions) : []
    return {
      session,
      profile,
      role,
      isAuthed: !!session && !!profile,
      authLoading,
      locationId,
      signIn,
      signOut,
      setLocation,
      permissions,
      setPermission,
      resetPermissions,
      effectivePages: effective,
      // Page access for the CURRENT user — role default + this user's personal override.
      canAccess: (pageKey) => canAccessForUser(role, pageKey, permissions, myOverride),
      // Granular feature gate for the CURRENT user. Use via useCanSee(key).
      canSee: (featureKey) => canSeeFeature(role, featureKey, myOverride),
      // Nav for the current user: role pages plus any per-user page grants, in registry order.
      pagesForRole: (group) => {
        const base = pagesForRoleFor(role, group, permissions)
        const extraKeys = Object.keys(myOverride).filter(
          (k) => myOverride[k] && !base.some((p) => p.key === k),
        )
        if (!extraKeys.length) return base
        const extras = PAGES.filter(
          (p) => extraKeys.includes(p.key) && (group ? p.group === group : true),
        )
        const merged = [...base, ...extras]
        return PAGES.filter((p) => merged.some((m) => m.key === p.key))
      },
      canAccessAs: (r, pageKey) => canAccessFor(r, pageKey, permissions),
      landingPath: () => landingPageForRole(role, permissions),
      // Per-user permission administration (User Permissions page).
      userPerms,
      userRoles,
      effectiveRoleFor,
      setUserPermission,
      clearUserPermission,
      setUserRoleOverride,
      // Location access, active status, invites (User Permissions page).
      myLocations,
      userLocations,
      setUserLocationAccess,
      locationsFor,
      userStatus,
      setUserActive,
      statusFor,
      invitedUsers,
      addInvitedUser,
      removeInvitedUser,
      locationsVersion,
      bumpLocations,
      // NeuroChain super-admin
      isPlatformAdmin,
      actingOrgId,
      enterClient,
      exitClient,
    }
  }, [session, profile, role, myOverride, authLoading, locationId, permissions, setPermission, resetPermissions, userPerms, userRoles, effectiveRoleFor, setUserPermission, clearUserPermission, setUserRoleOverride, myLocations, userLocations, setUserLocationAccess, locationsFor, userStatus, setUserActive, statusFor, invitedUsers, addInvitedUser, removeInvitedUser, locationsVersion, bumpLocations, isPlatformAdmin, actingOrgId, enterClient, exitClient])

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>
}

export function useApp() {
  const ctx = useContext(AppContext)
  if (!ctx) throw new Error('useApp must be used within AppProvider')
  return ctx
}
