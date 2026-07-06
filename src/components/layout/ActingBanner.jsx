import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Eye, LogOut, Loader2 } from 'lucide-react'
import { useApp } from '@/context/AppContext'
import * as db from '@/lib/db'

// Shown across the top of the whole app while a NeuroChain platform admin is
// "acting as" a client, so it's always obvious whose data they're looking at.
export default function ActingBanner() {
  const { isPlatformAdmin, actingOrgId, exitClient } = useApp()
  const navigate = useNavigate()
  const [name, setName] = useState(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let live = true
    if (actingOrgId) db.fetchOrgName(actingOrgId).then((n) => { if (live) setName(n) })
    return () => { live = false }
  }, [actingOrgId])

  if (!isPlatformAdmin || !actingOrgId) return null

  const exit = async () => {
    setBusy(true)
    try { await exitClient(); navigate('/clients', { replace: true }) }
    catch { setBusy(false) }
  }

  return (
    <div className="flex items-center justify-between gap-3 bg-brand-gradient px-4 py-2 text-sm text-white">
      <span className="flex items-center gap-2"><Eye className="h-4 w-4" /> Viewing <b>{name || 'client'}</b> as NeuroChain</span>
      <button onClick={exit} disabled={busy} className="flex items-center gap-1.5 rounded-md bg-white/15 px-2.5 py-1 text-xs font-semibold transition hover:bg-white/25 disabled:opacity-60">
        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <LogOut className="h-3.5 w-3.5" />} Exit to Clients
      </button>
    </div>
  )
}
