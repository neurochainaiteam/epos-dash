import { lazy, Suspense } from 'react'
import { Routes, Route, Navigate } from 'react-router-dom'
import { useApp } from '@/context/AppContext'
import AppLayout from '@/components/layout/AppLayout'
import RouteGuard from '@/components/RouteGuard'
import PageLoader from '@/components/PageLoader'

// Lazy-loaded routes (code-split per page for fast initial load)
const SignIn = lazy(() => import('@/pages/SignIn'))
const SetPassword = lazy(() => import('@/pages/SetPassword'))
const Clients = lazy(() => import('@/pages/Clients'))
const Dashboard = lazy(() => import('@/pages/Dashboard'))
const Orders = lazy(() => import('@/pages/Orders'))
const PnL = lazy(() => import('@/pages/PnL'))
const Inventory = lazy(() => import('@/pages/Inventory'))
const Recipes = lazy(() => import('@/pages/Recipes'))
const Waste = lazy(() => import('@/pages/Waste'))
const Staff = lazy(() => import('@/pages/Staff'))
const Checklists = lazy(() => import('@/pages/Checklists'))
const Bookings = lazy(() => import('@/pages/Bookings'))
const Analytics = lazy(() => import('@/pages/Analytics'))
const Recommendations = lazy(() => import('@/pages/Recommendations'))
const Marketing = lazy(() => import('@/pages/Marketing'))
const Billing = lazy(() => import('@/pages/Billing'))
const Expenses = lazy(() => import('@/pages/Expenses'))
const Integrations = lazy(() => import('@/pages/Integrations'))
const Permissions = lazy(() => import('@/pages/Permissions'))
const Settings = lazy(() => import('@/pages/Settings'))

// page key -> element, kept alongside roles.js page keys
const PROTECTED = [
  ['dashboard', Dashboard],
  ['orders', Orders],
  ['pnl', PnL],
  ['inventory', Inventory],
  ['recipes', Recipes],
  ['waste', Waste],
  ['staff', Staff],
  ['checklists', Checklists],
  ['bookings', Bookings],
  ['analytics', Analytics],
  ['recommendations', Recommendations],
  ['marketing', Marketing],
  ['billing', Billing],
  ['expenses', Expenses],
  ['integrations', Integrations],
  ['permissions', Permissions],
  ['settings', Settings],
]

function pathFor(key) {
  return key === 'dashboard' ? 'dashboard' : key
}

export default function App() {
  const { isAuthed, authLoading, landingPath, isPlatformAdmin, actingOrgId } = useApp()
  // A platform admin not inside a client lands on the Clients list; otherwise the
  // normal role landing (scoped to whichever client they're acting as).
  const landing = !isAuthed ? '/login' : (isPlatformAdmin && !actingOrgId ? '/clients' : landingPath())

  // While the Supabase session is being restored, show a loader instead of a
  // blank screen (still avoids a flash-redirect to /login for authenticated
  // users, since we only decide `landing` once authLoading is false).
  if (authLoading) return <PageLoader />

  return (
    <Suspense fallback={<PageLoader />}>
      <Routes>
        <Route
          path="/login"
          element={isAuthed ? <Navigate to={landing} replace /> : <SignIn />}
        />

        {/* Public — invitees land here from the emailed link to choose their own password. */}
        <Route path="/set-password" element={<SetPassword />} />

        <Route element={<AppLayout />}>
          {/* NeuroChain platform admin — the Clients list (act-as a client from here) */}
          <Route path="/clients" element={isPlatformAdmin ? <Clients /> : <Navigate to={landing} replace />} />
          {PROTECTED.map(([key, Component]) => (
            <Route
              key={key}
              path={`/${pathFor(key)}`}
              element={
                <RouteGuard pageKey={key}>
                  <Component />
                </RouteGuard>
              }
            />
          ))}
        </Route>

        <Route
          path="/"
          element={<Navigate to={landing} replace />}
        />
        <Route
          path="*"
          element={<Navigate to={landing} replace />}
        />
      </Routes>
    </Suspense>
  )
}
