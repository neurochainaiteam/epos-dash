import { useMemo, useState } from 'react'
import { ShieldCheck, RotateCcw, Lock, Check, ChevronRight, ChevronDown, UserCog, UserPlus, Power, Trash2, MapPin, AlertTriangle } from 'lucide-react'
import { useApp } from '@/context/AppContext'
import {
  PAGES, FEATURES, ROLES, ROLE_META, EDITABLE_ROLES, isPageAllowedForRole,
  canAccess as canAccessForRole, featureDefaultForRole,
} from '@/config/roles'
import { LOCATIONS, activeLocations, ALL_LOCATIONS_ID } from '@/data/mockData'
import { cn } from '@/lib/utils'
import * as db from '@/lib/db'
import { useQuery } from '@/hooks/useQuery'
import PageHeader from '@/components/layout/PageHeader'
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/modal'
import InviteUserModal from '@/components/users/InviteUserModal'

// Live list of active branches (recomputed each render so newly-added
// locations are immediately assignable and deactivated ones drop out).
const branches = () => activeLocations().filter((l) => l.id !== ALL_LOCATIONS_ID)
const ROLE_ORDER = [ROLES.STAFF, ROLES.MANAGER, ROLES.DIRECTOR]
const ROLE_TIER = { [ROLES.DIRECTOR]: 0, [ROLES.MANAGER]: 1, [ROLES.STAFF]: 2 }
const ROLE_BADGE = { [ROLES.DIRECTOR]: 'accent', [ROLES.MANAGER]: 'secondary', [ROLES.STAFF]: 'outline' }
const INPUT = 'h-9 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground focus:border-brand-cyan/60 focus:outline-none focus:ring-2 focus:ring-brand-cyan/20'
const locLabel = (locs) => locs === 'all' ? 'All locations' : (Array.isArray(locs) && locs.length ? locs.map((id) => LOCATIONS.find((l) => l.id === id)?.name).filter(Boolean).join(', ') : '—')

function Switch({ checked, disabled, locked, onClick }) {
  return (
    <button type="button" disabled={disabled} onClick={onClick} aria-pressed={checked}
      className={cn('relative inline-flex h-5 w-9 items-center rounded-full', checked ? 'bg-brand-gradient' : 'bg-muted', disabled ? 'cursor-not-allowed opacity-50' : 'toggle-glow hover:opacity-90')}
      title={locked ? 'Always on for this role' : disabled ? 'Not available' : 'Toggle access'}>
      <span className={cn('inline-block h-4 w-4 transform rounded-full bg-white shadow transition', checked ? 'translate-x-4' : 'translate-x-0.5')} />
    </button>
  )
}

function PermRow({ label, sub, roleDefault, override, locked, onToggle, onReset }) {
  const overridden = override !== undefined
  const effective = overridden ? override : roleDefault
  return (
    <div className="flex items-center justify-between gap-3 py-2">
      <div className="min-w-0"><div className="truncate text-sm font-medium text-foreground">{label}</div>{sub && <div className="truncate text-[11px] text-muted-foreground">{sub}</div>}</div>
      <div className="flex shrink-0 items-center gap-2">
        {overridden ? <button onClick={onReset} className="text-[10px] font-medium uppercase tracking-wide text-brand-cyanText hover:underline" title="Reset to role default">override · reset</button>
          : <span className="text-[10px] uppercase tracking-wide text-muted-foreground">default</span>}
        <Switch checked={effective} disabled={locked} locked={locked} onClick={onToggle} />
      </div>
    </div>
  )
}

// Which roles the current user may create, and which branches they may assign.
// Director → any role, any branch. A permitted non-director → staff/manager only,
// and only branches they can access (mirrors the invite-user Edge Function).
function inviteScope(role, myLocations) {
  if (role === ROLES.DIRECTOR) return { allowedRoles: [ROLES.STAFF, ROLES.MANAGER, ROLES.DIRECTOR], branchesFor: null }
  const mine = myLocations === 'all' ? null : (Array.isArray(myLocations) ? branches().filter((b) => myLocations.includes(b.id)) : branches())
  return { allowedRoles: [ROLES.STAFF, ROLES.MANAGER], branchesFor: mine }
}

function UserDetailModal({ user, guards, onClose, onChanged }) {
  const {
    permissions, userPerms, effectiveRoleFor, setUserPermission, clearUserPermission, setUserRoleOverride,
    userLocations, setUserLocationAccess, locationsFor, statusFor, setUserActive, removeInvitedUser,
  } = useApp()
  const role = effectiveRoleFor(user.id, user.role)
  const overrides = userPerms[user.id] || {}
  const isDirector = role === ROLES.DIRECTOR
  const status = user.invited ? 'invited' : statusFor(user.id)
  const locs = user.invited ? user.locations : (userLocations[user.id] || locationsFor(user.id, user.locationId, role))
  const [warn, setWarn] = useState(null)
  const [showPages, setShowPages] = useState(false)
  const [showFeatures, setShowFeatures] = useState(false)
  const pageOverrides = PAGES.filter((p) => overrides[p.key] !== undefined).length
  const featureOverrides = FEATURES.filter((ff) => overrides[ff.key] !== undefined).length

  const changeRole = (r) => {
    if (r !== ROLES.DIRECTOR && isDirector && guards.blockDemote(user)) { setWarn(guards.demoteMsg(user)); return }
    setWarn(null); setUserRoleOverride(user.id, r); onChanged()
  }
  const setLocs = (next) => { setUserLocationAccess(user.id, next); onChanged() }
  const toggleBranch = (id) => { const cur = Array.isArray(locs) ? locs : []; setLocs(cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]) }
  const deactivate = () => { if (guards.blockDeactivate(user)) { setWarn(guards.deactivateMsg(user)); return } setUserActive(user.id, status !== 'active'); onChanged() }
  const remove = () => { if (guards.blockRemove(user)) { setWarn(guards.removeMsg(user)); return } if (confirm(`Remove ${user.name}? Their historical data is kept; they lose access.`)) { if (user.invited) removeInvitedUser(user.id); else setUserActive(user.id, false); onChanged(); onClose() } }

  return (
    <Modal title={`Manage ${user.name}`} onClose={onClose} wide>
      <div className="space-y-5">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-full bg-brand-cyan/10 text-base font-bold text-brand-cyanText">{user.name.slice(0, 1).toUpperCase()}</div>
          <div><div className="text-sm font-bold text-foreground">{user.name}</div><div className="text-xs text-muted-foreground">{user.email || user.jobTitle || ROLE_META[role]?.jobTitle}</div></div>
          <Badge variant={status === 'active' ? 'success' : status === 'invited' ? 'warning' : 'secondary'} className="ml-auto capitalize">{status}</Badge>
        </div>

        {warn && <div className="flex items-start gap-2 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-foreground/90"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" /> {warn}</div>}

        <div>
          <div className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Role</div>
          <div className="flex gap-2">{ROLE_ORDER.map((r) => <button key={r} onClick={() => changeRole(r)} className={cn('flex-1 rounded-lg border px-3 py-2 text-sm font-medium transition', role === r ? 'border-brand-cyan/60 bg-brand-cyan/10 text-brand-cyanText' : 'border-border text-muted-foreground hover:bg-muted/40')}>{ROLE_META[r].label}</button>)}</div>
          <p className="mt-1.5 text-[11px] text-muted-foreground">{ROLE_META[role]?.blurb}</p>
        </div>

        {/* Location access */}
        <div>
          <div className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground"><MapPin className="h-3.5 w-3.5" /> Location access</div>
          {isDirector ? <div className="text-sm text-muted-foreground"><Lock className="mr-1 inline h-3.5 w-3.5" /> Directors see all locations.</div> : (
            <div className="flex flex-wrap items-center gap-1.5">
              <button onClick={() => setLocs('all')} className={cn('rounded-full border px-2.5 py-1 text-xs', locs === 'all' ? 'border-brand-cyan/60 bg-brand-cyan/10 text-brand-cyanText' : 'border-border text-muted-foreground')}>All</button>
              {branches().map((b) => <button key={b.id} onClick={() => toggleBranch(b.id)} className={cn('rounded-full border px-2.5 py-1 text-xs', Array.isArray(locs) && locs.includes(b.id) ? 'border-brand-cyan/60 bg-brand-cyan/10 text-brand-cyanText' : 'border-border text-muted-foreground')}>{b.name}</button>)}
            </div>
          )}
        </div>

        {isDirector ? (
          <div className="flex items-start gap-2 rounded-lg border border-brand-cyan/20 bg-brand-cyan/5 p-3 text-sm text-muted-foreground"><Lock className="mt-0.5 h-4 w-4 shrink-0 text-brand-cyanText" /><span>Directors have full access to every page and feature — individual overrides don't apply.</span></div>
        ) : (
          <>
            {/* Page access — collapsed into a dropdown so the switches don't fill the modal */}
            <div className="rounded-lg border border-border/60">
              <button type="button" onClick={() => setShowPages((v) => !v)} className="flex w-full items-center justify-between gap-2 px-3 py-2.5 hover:bg-muted/30">
                <span className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Page access{pageOverrides > 0 && <Badge variant="accent" className="text-[10px]">{pageOverrides} custom</Badge>}</span>
                <ChevronDown className={cn('h-4 w-4 shrink-0 text-muted-foreground transition-transform', showPages && 'rotate-180')} />
              </button>
              {showPages && (
                <div className="border-t border-border/60 px-3 pb-2">
                  <p className="my-1.5 text-[11px] text-muted-foreground">Grant or revoke a page for {user.name.split(' ')[0]} specifically, beyond their role's defaults.</p>
                  <div className="divide-y divide-border/60">{PAGES.map((p) => { const rd = canAccessForRole(role, p.key, permissions); const ov = overrides[p.key]; const eff = ov !== undefined ? ov : rd; return <PermRow key={p.key} label={p.label} sub={p.group === 'admin' ? 'Admin' : 'Main'} roleDefault={rd} override={ov} onToggle={() => { setUserPermission(user.id, p.key, !eff); onChanged() }} onReset={() => { clearUserPermission(user.id, p.key); onChanged() }} /> })}</div>
                </div>
              )}
            </div>
            {/* Sensitive features — same collapsible pattern */}
            <div className="rounded-lg border border-border/60">
              <button type="button" onClick={() => setShowFeatures((v) => !v)} className="flex w-full items-center justify-between gap-2 px-3 py-2.5 hover:bg-muted/30">
                <span className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Sensitive features{featureOverrides > 0 && <Badge variant="accent" className="text-[10px]">{featureOverrides} custom</Badge>}</span>
                <ChevronDown className={cn('h-4 w-4 shrink-0 text-muted-foreground transition-transform', showFeatures && 'rotate-180')} />
              </button>
              {showFeatures && (
                <div className="border-t border-border/60 px-3 pb-2">
                  <p className="my-1.5 text-[11px] text-muted-foreground">In-page element gates (wages, cost/margin, rota edit) — still enforced inside each page.</p>
                  <div className="divide-y divide-border/60">{FEATURES.map((ff) => { const rd = featureDefaultForRole(role, ff.key); const ov = overrides[ff.key]; const eff = ov !== undefined ? ov : rd; return <PermRow key={ff.key} label={ff.label} sub={ff.desc} roleDefault={rd} override={ov} onToggle={() => { setUserPermission(user.id, ff.key, !eff); onChanged() }} onReset={() => { clearUserPermission(user.id, ff.key); onChanged() }} /> })}</div>
                </div>
              )}
            </div>
          </>
        )}

        <div className="flex items-center justify-between border-t pt-4">
          <div className="flex gap-2">
            {!user.invited && <Button size="sm" variant="outline" onClick={deactivate}><Power className="h-3.5 w-3.5" /> {status === 'active' ? 'Deactivate' : 'Reactivate'}</Button>}
            <Button size="sm" variant="ghost" onClick={remove} className="text-destructive hover:bg-destructive/10"><Trash2 className="h-3.5 w-3.5" /> Remove</Button>
          </div>
          <Button size="sm" onClick={onClose}><Check className="h-3.5 w-3.5" /> Done</Button>
        </div>
      </div>
    </Modal>
  )
}

export default function Permissions() {
  const { session, role, myLocations, canSee, canAccessAs, setPermission, resetPermissions, effectiveRoleFor, statusFor, locationsFor, userLocations, invitedUsers, userPerms } = useApp()
  const canInvite = canSee('users.invite')
  const scope = inviteScope(role, myLocations)
  const { data: profiles, loading } = useQuery(() => db.fetchAllProfiles(), [])
  const [selected, setSelected] = useState(null)
  const [inviteOpen, setInviteOpen] = useState(false)
  const [tick, setTick] = useState(0)
  const myId = session?.user?.id

  const members = useMemo(() => {
    const real = (profiles || []).map((p) => { const role = effectiveRoleFor(p.id, p.role); return { ...p, role, status: statusFor(p.id), locations: userLocations[p.id] || locationsFor(p.id, p.locationId, role) } })
    const invited = (invitedUsers || []).map((u) => ({ ...u, status: 'invited', locations: u.locations }))
    return [...real, ...invited].sort((a, b) => (ROLE_TIER[a.role] - ROLE_TIER[b.role]) || a.name.localeCompare(b.name))
  }, [profiles, invitedUsers, effectiveRoleFor, statusFor, userLocations, locationsFor, tick])

  // Lock-out guards: never strip the last active director, and don't let a
  // director demote / deactivate / remove themselves (they'd lose this page).
  const activeDirectors = members.filter((m) => m.role === ROLES.DIRECTOR && m.status === 'active')
  const isLastActiveDirector = (m) => m.role === ROLES.DIRECTOR && m.status === 'active' && activeDirectors.length <= 1
  const isSelf = (m) => m.id === myId
  const guards = {
    blockDemote: (m) => isLastActiveDirector(m) || (isSelf(m) && m.role === ROLES.DIRECTOR),
    blockDeactivate: (m) => isLastActiveDirector(m) || isSelf(m),
    blockRemove: (m) => isLastActiveDirector(m) || isSelf(m),
    demoteMsg: (m) => isSelf(m) ? "You can't remove your own director role — you'd lose access to this control centre." : "That's the last active director. Promote another director first.",
    deactivateMsg: (m) => isSelf(m) ? "You can't deactivate your own account." : "You can't deactivate the last active director.",
    removeMsg: (m) => isSelf(m) ? "You can't remove yourself." : "You can't remove the last active director.",
  }
  const changed = () => setTick((t) => t + 1)

  return (
    <div>
      <PageHeader title="User Permissions" description="Roles, page access, per-person overrides & location access — changes apply live">
        <Badge variant="accent" className="gap-1.5"><ShieldCheck className="h-3.5 w-3.5" /> Director control</Badge>
        <Button size="sm" variant="outline" onClick={resetPermissions}><RotateCcw className="h-3.5 w-3.5" /> Reset role defaults</Button>
        {canInvite && <Button size="sm" onClick={() => setInviteOpen(true)}><UserPlus className="h-3.5 w-3.5" /> Invite user</Button>}
      </PageHeader>

      <div className="space-y-5 p-5 sm:p-8">
        <div className="grid gap-3 sm:grid-cols-3">
          {ROLE_ORDER.map((r) => { const count = PAGES.filter((p) => canAccessAs(r, p.key)).length; return (
            <Card key={r} className="p-6"><div className="flex items-center justify-between"><div className="text-sm font-bold text-foreground">{ROLE_META[r].label}</div>{!EDITABLE_ROLES.includes(r) && <Lock className="h-3.5 w-3.5 text-muted-foreground" />}</div><p className="mt-1 text-xs text-muted-foreground">{ROLE_META[r].blurb}</p><div className="mt-2 text-lg font-bold tabular-nums text-brand-cyanText">{count} <span className="text-xs font-normal text-muted-foreground">pages</span></div></Card>
          ) })}
        </div>

        {/* Role preset matrix */}
        <Card className="overflow-hidden p-0">
          <div className="border-b bg-muted/30 px-4 py-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Role presets — default page access by role (changing a preset updates everyone on that role without an override)</div>
          <div className="overflow-x-auto"><table className="w-full text-sm">
            <thead><tr className="border-b bg-muted/40"><th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground">Page</th>{ROLE_ORDER.map((r) => <th key={r} className="px-4 py-3 text-center text-xs font-semibold uppercase tracking-wide text-muted-foreground">{ROLE_META[r].label}</th>)}</tr></thead>
            <tbody>{PAGES.map((p) => (
              <tr key={p.key} className="row-glow border-b last:border-0">
                <td className="px-4 py-2.5"><div className="font-medium text-foreground">{p.label}</div><div className="text-[11px] uppercase tracking-wide text-muted-foreground">{p.group}</div></td>
                {ROLE_ORDER.map((r) => { const allowed = canAccessAs(r, p.key); const editable = EDITABLE_ROLES.includes(r) && isPageAllowedForRole(r, p.key); const eligible = isPageAllowedForRole(r, p.key); return (
                  <td key={r} className="px-4 py-2.5 text-center"><div className="flex justify-center"><Switch checked={allowed} disabled={!editable} locked={r === ROLES.DIRECTOR} onClick={() => editable && setPermission(r, p.key, !allowed)} /></div>{!eligible && <div className="mt-0.5 text-[10px] text-muted-foreground">n/a</div>}</td>
                ) })}
              </tr>
            ))}</tbody>
          </table></div>
        </Card>

        {/* Team roster */}
        <Card className="overflow-hidden p-0">
          <div className="flex items-center gap-2 border-b bg-muted/30 px-4 py-3"><UserCog className="h-4 w-4 text-brand-cyanText" /><span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Team members — click a person to edit role, permissions, location access or status</span></div>
          {loading ? <div className="p-6 text-sm text-muted-foreground">Loading team…</div> : members.length === 0 ? <div className="p-6 text-sm text-muted-foreground">No team members found. Use “Invite user” to add one.</div> : (
            <div className="divide-y divide-border/60">{members.map((m) => { const overridden = Object.keys((userPerms || {})[m.id] || {}).length > 0; return (
              <button key={m.id} onClick={() => setSelected(m)} className="row-glow flex w-full items-center gap-3 px-4 py-3 text-left">
                <div className={cn('flex h-9 w-9 items-center justify-center rounded-full text-sm font-bold', m.status === 'inactive' ? 'bg-muted text-muted-foreground' : 'bg-brand-cyan/10 text-brand-cyanText')}>{m.name.slice(0, 1).toUpperCase()}</div>
                <div className="min-w-0 flex-1"><div className="truncate text-sm font-medium text-foreground">{m.name}{isSelf(m) && <span className="ml-1.5 text-[10px] text-muted-foreground">(you)</span>}</div><div className="truncate text-xs text-muted-foreground"><MapPin className="mr-0.5 inline h-3 w-3" />{locLabel(m.locations)}{overridden ? ' · custom overrides' : ''}</div></div>
                <Badge variant={m.status === 'active' ? 'success' : m.status === 'invited' ? 'warning' : 'secondary'} className="capitalize">{m.status}</Badge>
                <Badge variant={ROLE_BADGE[m.role] || 'outline'}>{ROLE_META[m.role]?.label || m.role}</Badge>
                <ChevronRight className="h-4 w-4 text-muted-foreground" />
              </button>
            ) })}</div>
          )}
        </Card>

        <div className="flex items-start gap-2 rounded-lg border border-brand-cyan/20 bg-brand-cyan/5 p-3 text-sm text-muted-foreground"><Check className="mt-0.5 h-4 w-4 shrink-0 text-brand-cyanText" /><span>Role presets are the baseline; per-person overrides win and are flagged “custom overrides”. Page-level gating here hides pages from the sidebar and blocks direct navigation, while in-page element gates (wages, cost/margin, rota edit) still apply. A lock-out guard prevents removing the last director or your own director access.</span></div>
      </div>

      {selected && <UserDetailModal user={selected} guards={guards} onClose={() => setSelected(null)} onChanged={changed} />}
      {inviteOpen && canInvite && <InviteUserModal allowedRoles={scope.allowedRoles} branchesFor={scope.branchesFor} onClose={() => setInviteOpen(false)} onSaved={() => { setInviteOpen(false); changed() }} />}
    </div>
  )
}
