import { useState } from 'react'
import { Outlet, useLocation, Navigate } from 'react-router-dom'
import { cn } from '@/lib/utils'
import { useApp } from '@/context/AppContext'
import Sidebar from './Sidebar'
import ActingBanner from './ActingBanner'

export default function AppLayout() {
  const [mobileOpen, setMobileOpen] = useState(false)
  const location = useLocation()
  const { isPlatformAdmin, actingOrgId } = useApp()

  // A NeuroChain platform admin who isn't inside a client yet must pick one first
  // (otherwise data pages would show every client's rows blended together).
  if (isPlatformAdmin && !actingOrgId && location.pathname !== '/clients') {
    return <Navigate to="/clients" replace />
  }

  return (
    <div className="flex h-screen overflow-hidden bg-background">
      {/* Desktop sidebar */}
      <aside className="hidden w-[264px] shrink-0 lg:block">
        <Sidebar />
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <>
          <div
            className="fixed inset-0 z-40 bg-black/50 lg:hidden"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="fixed inset-y-0 left-0 z-50 w-[264px] lg:hidden">
            <Sidebar onNavigate={() => setMobileOpen(false)} onClose={() => setMobileOpen(false)} />
          </aside>
        </>
      )}

      {/* Main column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Mobile top bar */}
        <header className="flex h-14 items-center gap-3 border-b bg-card px-4 lg:hidden">
          <button
            onClick={() => setMobileOpen(true)}
            className="font-bold tracking-tight"
            aria-label="Open menu"
          >
            NeuroChain <span className="text-brand-cyanText">Ai</span>
          </button>
        </header>

        <ActingBanner />
        <main key={location.pathname} className="flex-1 overflow-y-auto animate-fade-in">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
