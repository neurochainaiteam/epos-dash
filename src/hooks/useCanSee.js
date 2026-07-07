import { useApp } from '@/context/AppContext'

/**
 * Granular feature gate for the signed-in user.
 *   const canSeeWage = useCanSee('staff.wage')
 * Resolves role defaults (from config/roles FEATURES) plus this user's personal
 * override (set by a Director on the User Permissions page). Director always true.
 */
export function useCanSee(featureKey) {
  const { canSee } = useApp()
  return canSee(featureKey)
}

/** Page-access gate for the signed-in user (role default + personal override). */
export function useCanAccess(pageKey) {
  const { canAccess } = useApp()
  return canAccess(pageKey)
}
