import { useState } from 'react'
import { Lock, UserPlus } from 'lucide-react'
import { useApp } from '@/context/AppContext'
import { ROLES, ROLE_META } from '@/config/roles'
import { activeLocations, ALL_LOCATIONS_ID } from '@/data/mockData'
import { cn } from '@/lib/utils'
import { Modal } from '@/components/ui/modal'
import { Button } from '@/components/ui/button'

// Shared "invite a user" modal — used from User Permissions (director) and from
// Staff & Schedule (managers with the `users.invite` permission). Sends a real
// email invite via the invite-user Edge Function; the invitee sets their own
// password on /set-password. `allowedRoles` limits the role dropdown (managers
// can't create directors); `branchesFor` limits selectable branches.
const INPUT = 'h-9 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground focus:border-brand-cyan/60 focus:outline-none focus:ring-2 focus:ring-brand-cyan/20'

export default function InviteUserModal({ onClose, onSaved, allowedRoles, branchesFor }) {
  const { addInvitedUser } = useApp()
  const roleOptions = allowedRoles && allowedRoles.length ? allowedRoles : [ROLES.STAFF, ROLES.MANAGER, ROLES.DIRECTOR]
  const branches = (branchesFor && branchesFor.length ? branchesFor : activeLocations()).filter((l) => l.id !== ALL_LOCATIONS_ID)
  const [f, setF] = useState({ name: '', email: '', role: roleOptions[0], locations: [branches[0]?.id] })
  const [err, setErr] = useState(null)
  const [sending, setSending] = useState(false)

  const isDirectorRole = f.role === ROLES.DIRECTOR
  const toggleLoc = (id) => setF((s) => ({
    ...s,
    locations: isDirectorRole ? 'all'
      : (Array.isArray(s.locations) && s.locations.includes(id) ? s.locations.filter((x) => x !== id) : [...(Array.isArray(s.locations) ? s.locations : []), id]),
  }))

  const save = async () => {
    if (!f.name.trim() || !f.email.trim()) { setErr('Name and email are required.'); return }
    if (!isDirectorRole && (!Array.isArray(f.locations) || f.locations.length === 0)) { setErr('Pick at least one branch.'); return }
    setErr(null); setSending(true)
    const res = await addInvitedUser({ name: f.name.trim(), email: f.email.trim(), role: f.role, locations: isDirectorRole ? 'all' : f.locations, status: 'invited' })
    setSending(false)
    if (res && res.ok === false) { setErr(`Added to the list, but the invite email didn’t send: ${res.error}`); return }
    onSaved()
  }

  return (
    <Modal title="Invite a user" onClose={onClose}>
      <div className="space-y-3">
        {err && <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">{err}</div>}
        <div><label className="text-xs text-muted-foreground">Name</label><input className={cn(INPUT, 'mt-1')} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
        <div><label className="text-xs text-muted-foreground">Email</label><input type="email" className={cn(INPUT, 'mt-1')} value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} placeholder="name@example.com" /></div>
        <div><label className="text-xs text-muted-foreground">Role</label><select className={cn(INPUT, 'mt-1')} value={f.role} onChange={(e) => setF({ ...f, role: e.target.value, locations: e.target.value === ROLES.DIRECTOR ? 'all' : (Array.isArray(f.locations) ? f.locations : [branches[0]?.id]) })}>{roleOptions.map((r) => <option key={r} value={r}>{ROLE_META[r].label}</option>)}</select></div>
        <div>
          <label className="text-xs text-muted-foreground">Location access</label>
          {isDirectorRole ? <div className="mt-1 text-sm text-muted-foreground"><Lock className="mr-1 inline h-3.5 w-3.5" /> All locations (director)</div> : (
            <div className="mt-1.5 flex flex-wrap gap-1.5">{branches.map((b) => <button key={b.id} type="button" onClick={() => toggleLoc(b.id)} className={cn('rounded-full border px-2.5 py-1 text-xs', Array.isArray(f.locations) && f.locations.includes(b.id) ? 'border-brand-cyan/60 bg-brand-cyan/10 text-brand-cyanText' : 'border-border text-muted-foreground')}>{b.name}</button>)}</div>
          )}
        </div>
        <div className="rounded-lg border border-brand-cyan/20 bg-brand-cyan/5 px-3 py-2 text-xs text-muted-foreground">We’ll email {f.email ? <span className="text-foreground">{f.email}</span> : 'them'} a secure link to set their own password. They’ll sign in with the role and branch you pick here.</div>
        <div className="flex justify-end gap-2 pt-1"><Button variant="ghost" size="sm" onClick={onClose} disabled={sending}>Cancel</Button><Button size="sm" onClick={save} disabled={sending}><UserPlus className="h-3.5 w-3.5" /> {sending ? 'Sending…' : 'Send invite'}</Button></div>
      </div>
    </Modal>
  )
}
