import { useApp } from '@/context/AppContext'
import { ROLES } from '@/config/roles'

/**
 * Conditionally render children based on a granular feature permission.
 *   <RequirePermission permission="staff.wage">…</RequirePermission>
 * Renders `fallback` (default: nothing) when the current user can't see it.
 */
export function RequirePermission({ permission, children, fallback = null }) {
  const { canSee } = useApp()
  return canSee(permission) ? children : fallback
}

/**
 * Conditionally render children based on the user's role meeting a minimum tier.
 *   <RequireRole min="director">…</RequireRole>   (also accepts roles=[...])
 */
const TIER = { [ROLES.STAFF]: 0, [ROLES.MANAGER]: 1, [ROLES.DIRECTOR]: 2 }

export function RequireRole({ min, roles, children, fallback = null }) {
  const { role } = useApp()
  if (!role) return fallback
  if (roles && !roles.includes(role)) return fallback
  if (min && (TIER[role] ?? -1) < (TIER[min] ?? 99)) return fallback
  return children
}
