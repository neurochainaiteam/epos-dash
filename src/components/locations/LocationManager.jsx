import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Plus, Check, MapPin, Power, ChevronDown, AlertTriangle, Building2 } from 'lucide-react'
import { useApp } from '@/context/AppContext'
import {
  LOCATIONS, activeLocations, addCustomLocation, updateLocation, setLocationActive,
  planLocationLimit, currentPlan, ALL_LOCATIONS_ID,
} from '@/data/mockData'
import { cn } from '@/lib/utils'
import { Modal } from '@/components/ui/modal'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import GlowIcon from '@/components/ui/GlowIcon'

const INPUT = 'h-9 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground focus:border-brand-cyan/60 focus:outline-none focus:ring-2 focus:ring-brand-cyan/20'

// Guided add-location flow: core fields required, the rest skippable now/later.
export function AddLocationModal({ editing, onClose, onCreated }) {
  const { bumpLocations, setLocation } = useApp()
  const [f, setF] = useState(editing || { name: '', city: '', address: '', phone: '', email: '', openingHours: '', cuisine: '' })
  const [showOptional, setShowOptional] = useState(!!editing)
  const [err, setErr] = useState(null)
  const set = (k, v) => setF((s) => ({ ...s, [k]: v }))
  const coreDone = f.name.trim() && f.address.trim()

  // Plan limit — read from the same billing data (one source of truth).
  const limit = planLocationLimit()
  const count = activeLocations().filter((l) => l.id !== ALL_LOCATIONS_ID).length
  const wouldExceed = !editing && limit != null && count >= limit

  const save = () => {
    if (!coreDone) { setErr('Name and address are required.'); return }
    if (editing) { updateLocation(editing.id, f); bumpLocations(); onCreated?.(editing.id) }
    else { const loc = addCustomLocation(f); bumpLocations(); setLocation(loc.id); onCreated?.(loc.id) }
    onClose()
  }

  return (
    <Modal title={editing ? `Edit ${editing.name}` : 'Add a location'} onClose={onClose}>
      <div className="space-y-4">
        {err && <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">{err}</div>}
        {wouldExceed && (
          <div className="flex items-start gap-2 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2.5 text-sm text-foreground/90">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
            <span>This exceeds your <span className="font-semibold">{currentPlan()?.name}</span> plan's {limit} included location{limit === 1 ? '' : 's'} — extra charges may apply. <Link to="/billing" className="font-medium text-brand-cyanText hover:underline">Review plan</Link>. You can still add it.</span>
          </div>
        )}

        {/* Core */}
        <div className="space-y-3">
          <div><label className="text-xs text-muted-foreground">Location name *</label><input className={cn(INPUT, 'mt-1')} value={f.name} onChange={(e) => set('name', e.target.value)} placeholder="e.g. Digbeth" autoFocus /></div>
          <div><label className="text-xs text-muted-foreground">Address *</label><input className={cn(INPUT, 'mt-1')} value={f.address} onChange={(e) => set('address', e.target.value)} placeholder="Street, city, postcode" /></div>
        </div>

        {/* Optional / skippable */}
        <button type="button" onClick={() => setShowOptional((v) => !v)} className="flex w-full items-center justify-between rounded-lg border border-border/60 bg-background/40 px-3 py-2 text-sm text-muted-foreground">
          <span>Optional — opening hours, contact, city (add now or later)</span>
          <ChevronDown className={cn('h-4 w-4 transition-transform', showOptional && 'rotate-180')} />
        </button>
        {showOptional && (
          <div className="grid grid-cols-2 gap-3">
            <div><label className="text-xs text-muted-foreground">City</label><input className={cn(INPUT, 'mt-1')} value={f.city} onChange={(e) => set('city', e.target.value)} /></div>
            <div><label className="text-xs text-muted-foreground">Cuisine</label><input className={cn(INPUT, 'mt-1')} value={f.cuisine} onChange={(e) => set('cuisine', e.target.value)} placeholder="e.g. Pizza Takeaway" /></div>
            <div><label className="text-xs text-muted-foreground">Phone</label><input className={cn(INPUT, 'mt-1')} value={f.phone} onChange={(e) => set('phone', e.target.value)} /></div>
            <div><label className="text-xs text-muted-foreground">Email</label><input className={cn(INPUT, 'mt-1')} value={f.email} onChange={(e) => set('email', e.target.value)} /></div>
            <div className="col-span-2"><label className="text-xs text-muted-foreground">Opening hours</label><input className={cn(INPUT, 'mt-1')} value={f.openingHours} onChange={(e) => set('openingHours', e.target.value)} placeholder="e.g. Mon–Sun 12:00–23:00" /></div>
          </div>
        )}

        <div className="flex items-center justify-between border-t pt-4">
          <span className="text-xs text-muted-foreground">Starts empty — no inventory, staff or orders copied.</span>
          <div className="flex gap-2"><Button variant="ghost" size="sm" onClick={onClose}>Cancel</Button><Button size="sm" onClick={save} disabled={!coreDone}><Check className="h-3.5 w-3.5" /> {editing ? 'Save' : 'Create location'}</Button></div>
        </div>
      </div>
    </Modal>
  )
}

// Manage-locations panel (Settings) — list, edit, add, deactivate.
export function ManageLocations() {
  const { role, locationsVersion, bumpLocations } = useApp()
  const isDirector = role === 'director'
  const [modal, setModal] = useState(null)   // {} add | {editing}
  void locationsVersion
  const list = LOCATIONS.filter((l) => l.id !== ALL_LOCATIONS_ID)
  const limit = planLocationLimit()
  const activeCount = list.filter((l) => l.status !== 'inactive').length

  if (!isDirector) return null
  return (
    <div className="rounded-xl border border-border bg-card p-6">
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-2"><GlowIcon icon={Building2} size="sm" /><div><h3 className="text-base font-bold text-foreground">Locations</h3><p className="text-xs text-muted-foreground">{activeCount} active{limit != null ? ` · ${currentPlan()?.name} includes ${limit}` : ' · unlimited on your plan'}</p></div></div>
        <Button size="sm" onClick={() => setModal({})}><Plus className="h-3.5 w-3.5" /> Add location</Button>
      </div>
      <div className="divide-y divide-border/60">
        {list.map((l) => (
          <div key={l.id} className="flex items-center gap-3 py-2.5">
            <MapPin className="h-4 w-4 text-brand-cyanText" />
            <div className="min-w-0 flex-1"><div className="truncate text-sm font-medium text-foreground">{l.name}{l.custom && <span className="ml-1.5 text-[10px] text-muted-foreground">new</span>}</div><div className="truncate text-xs text-muted-foreground">{l.address || l.city}</div></div>
            <Badge variant={l.status === 'inactive' ? 'secondary' : 'success'}>{l.status === 'inactive' ? 'inactive' : 'active'}</Badge>
            <button onClick={() => setModal({ editing: l })} className="text-xs text-muted-foreground hover:text-brand-cyanText">Edit</button>
            <button onClick={() => { setLocationActive(l.id, l.status === 'inactive'); bumpLocations() }} className="text-muted-foreground hover:text-warning" title={l.status === 'inactive' ? 'Reactivate' : 'Deactivate (keeps history)'}><Power className="h-4 w-4" /></button>
          </div>
        ))}
      </div>
      <p className="mt-3 text-[11px] text-muted-foreground">Deactivating hides a branch from the switcher &amp; filters but keeps all its historical data (orders, expenses, etc.).</p>
      {modal && <AddLocationModal editing={modal.editing} onClose={() => setModal(null)} onCreated={bumpLocations} />}
    </div>
  )
}
