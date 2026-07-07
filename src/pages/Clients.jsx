import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Building2, Plus, LogIn, Loader2, Store } from 'lucide-react'
import { useApp } from '@/context/AppContext'
import * as db from '@/lib/db'
import { useQuery } from '@/hooks/useQuery'
import { cn } from '@/lib/utils'
import PageHeader from '@/components/layout/PageHeader'
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/modal'

const INPUT = 'h-9 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground focus:border-brand-cyan/60 focus:outline-none focus:ring-2 focus:ring-brand-cyan/20'
const PLAN_BADGE = { starter: 'outline', pro: 'secondary', multisite: 'accent' }

function NewClientModal({ onClose, onCreated }) {
  const [f, setF] = useState({ name: '', adminEmail: '', adminName: '', plan: 'starter', branch: '', city: '' })
  const [err, setErr] = useState(null)
  const [busy, setBusy] = useState(false)
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const create = async () => {
    if (!f.name.trim() || !f.adminEmail.trim()) { setErr('Client name and admin email are required.'); return }
    setErr(null); setBusy(true)
    const res = await db.provisionClient({
      name: f.name.trim(), adminEmail: f.adminEmail.trim(), adminName: f.adminName.trim(),
      plan: f.plan, branch: f.branch.trim(), city: f.city.trim(),
    })
    setBusy(false)
    if (!res.ok) { setErr(res.error); return }
    onCreated(f.name.trim())
  }
  return (
    <Modal title="New client" onClose={onClose}>
      <div className="space-y-3">
        {err && <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">{err}</div>}
        <div><label className="text-xs text-muted-foreground">Business name</label><input className={cn(INPUT, 'mt-1')} value={f.name} onChange={set('name')} placeholder="Joe's Pizza" /></div>
        <div className="grid grid-cols-2 gap-3">
          <div><label className="text-xs text-muted-foreground">Admin email</label><input type="email" className={cn(INPUT, 'mt-1')} value={f.adminEmail} onChange={set('adminEmail')} placeholder="joe@joespizza.com" /></div>
          <div><label className="text-xs text-muted-foreground">Admin name</label><input className={cn(INPUT, 'mt-1')} value={f.adminName} onChange={set('adminName')} placeholder="Joe Bloggs" /></div>
        </div>
        <div><label className="text-xs text-muted-foreground">Plan</label><select className={cn(INPUT, 'mt-1')} value={f.plan} onChange={set('plan')}><option value="starter">Starter</option><option value="pro">Pro</option><option value="multisite">Multi-site</option></select></div>
        <div className="grid grid-cols-2 gap-3">
          <div><label className="text-xs text-muted-foreground">First branch <span className="opacity-60">(optional)</span></label><input className={cn(INPUT, 'mt-1')} value={f.branch} onChange={set('branch')} placeholder="High Street" /></div>
          <div><label className="text-xs text-muted-foreground">Branch city</label><input className={cn(INPUT, 'mt-1')} value={f.city} onChange={set('city')} placeholder="Leeds" /></div>
        </div>
        <div className="rounded-lg border border-brand-cyan/20 bg-brand-cyan/5 px-3 py-2 text-xs text-muted-foreground">Creates a fresh, private dashboard and emails {f.adminEmail ? <span className="text-foreground">{f.adminEmail}</span> : 'the admin'} a link to set their password. Their data is walled off from every other client.</div>
        <div className="flex justify-end gap-2 pt-1"><Button variant="ghost" size="sm" onClick={onClose} disabled={busy}>Cancel</Button><Button size="sm" onClick={create} disabled={busy}><Plus className="h-3.5 w-3.5" /> {busy ? 'Creating…' : 'Create client'}</Button></div>
      </div>
    </Modal>
  )
}

export default function Clients() {
  const { isPlatformAdmin, enterClient } = useApp()
  const navigate = useNavigate()
  const { data: orgs, loading, error, refetch } = useQuery(() => db.fetchOrganizations(), [])
  const [showNew, setShowNew] = useState(false)
  const [entering, setEntering] = useState(null)
  const [toast, setToast] = useState(null)

  if (!isPlatformAdmin) return <div className="p-8 text-sm text-muted-foreground">This area is for the NeuroChain team only.</div>

  const enter = async (org) => {
    setEntering(org.id)
    try { await enterClient(org.id); navigate('/dashboard', { replace: true }) }
    catch (e) { setToast(`Couldn't enter ${org.name}: ${e.message}`); setEntering(null) }
  }

  const list = orgs || []
  return (
    <div>
      <PageHeader title="Clients" description="Every business on NeuroChain Ai — open one to manage it, or add a new one">
        <Badge variant="accent" className="gap-1.5"><Building2 className="h-3.5 w-3.5" /> NeuroChain platform</Badge>
        <Button size="sm" onClick={() => setShowNew(true)}><Plus className="h-3.5 w-3.5" /> New client</Button>
      </PageHeader>

      <div className="space-y-4 p-5 sm:p-8">
        {toast && <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">{toast}</div>}
        {loading ? <div className="text-sm text-muted-foreground">Loading clients…</div>
          : error ? <div className="text-sm text-destructive">Couldn’t load clients.</div>
          : (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {list.map((o) => (
                <Card key={o.id} className="flex flex-col gap-3 p-5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-cyan/10 text-brand-cyanText"><Store className="h-4.5 w-4.5" /></span>
                      <div className="min-w-0"><div className="truncate text-sm font-bold text-foreground">{o.name}</div><div className="text-[11px] text-muted-foreground">since {new Date(o.created_at).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })}</div></div>
                    </div>
                    <Badge variant={o.status === 'active' ? 'success' : 'secondary'} className="capitalize">{o.status}</Badge>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant={PLAN_BADGE[o.plan] || 'outline'} className="capitalize">{o.plan}</Badge>
                  </div>
                  <Button size="sm" variant="outline" className="mt-1 w-full" onClick={() => enter(o)} disabled={entering === o.id}>
                    {entering === o.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <LogIn className="h-3.5 w-3.5" />} Open dashboard
                  </Button>
                </Card>
              ))}
            </div>
          )}
      </div>

      {showNew && <NewClientModal onClose={() => setShowNew(false)} onCreated={(nm) => { setShowNew(false); setToast(null); refetch() }} />}
    </div>
  )
}
