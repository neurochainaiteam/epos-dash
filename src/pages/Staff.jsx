import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Plane, Users, PoundSterling, Clock, Plus, Check, X, Trash2, CalendarDays, Lock, AlertCircle, Handshake, UserPlus,
} from 'lucide-react'
import { useApp } from '@/context/AppContext'
import { useCanSee } from '@/hooks/useCanSee'
import { ROLES } from '@/config/roles'
import { activeLocations, ALL_LOCATIONS_ID } from '@/data/mockData'
import InviteUserModal from '@/components/users/InviteUserModal'
import { gbp, cn } from '@/lib/utils'
import { useQuery } from '@/hooks/useQuery'
import * as db from '@/lib/db'
import { weekStart, weekEnd, toDateStr } from '@/lib/week'
import {
  loadShifts, addShift, deleteShift, loadTimeOff, addTimeOff, setTimeOffStatus, deleteTimeOff, isOffApproved,
  loadOpenShifts, addOpenShift, updateOpenShift, deleteOpenShift, loadSwaps, addSwap, setSwapStatus,
  shiftHours, TIME_OFF_TYPES, syncRota,
} from '@/lib/rotaStore'
import PageHeader from '@/components/layout/PageHeader'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/modal'
import { Skeleton } from '@/components/ui/skeleton'
import GlowIcon from '@/components/ui/GlowIcon'
import GoToPageLink from '@/components/ui/GoToPageLink'
import EmptyState from '@/components/ui/EmptyState'

const INPUT = 'h-9 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground focus:border-brand-cyan/60 focus:outline-none focus:ring-2 focus:ring-brand-cyan/20'
const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x }
const fmtDay = (d) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })

function TimeOffModal({ staffId, locationId, onClose, onSaved }) {
  const [f, setF] = useState({ start: '', end: '', type: TIME_OFF_TYPES[0], note: '' })
  const [err, setErr] = useState(null)
  const save = () => {
    if (!f.start || !f.end) { setErr('Pick a date range.'); return }
    if (f.end < f.start) { setErr('End date is before start.'); return }
    addTimeOff({ staffId, locationId, start: f.start, end: f.end, type: f.type, note: f.note })
    onSaved()
  }
  return (
    <Modal title="Request time off" onClose={onClose}>
      <div className="space-y-3">
        {err && <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">{err}</div>}
        <div className="grid grid-cols-2 gap-3">
          <div><label className="text-xs text-muted-foreground">From</label><input type="date" className={cn(INPUT, 'mt-1')} value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} /></div>
          <div><label className="text-xs text-muted-foreground">To</label><input type="date" className={cn(INPUT, 'mt-1')} value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} /></div>
        </div>
        <div><label className="text-xs text-muted-foreground">Type</label><select className={cn(INPUT, 'mt-1')} value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>{TIME_OFF_TYPES.map((t) => <option key={t}>{t}</option>)}</select></div>
        <div><label className="text-xs text-muted-foreground">Note (optional)</label><input className={cn(INPUT, 'mt-1')} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="Reason…" /></div>
        <div className="flex justify-end gap-2 pt-1"><Button variant="ghost" size="sm" onClick={onClose}>Cancel</Button><Button size="sm" onClick={save}>Submit request</Button></div>
      </div>
    </Modal>
  )
}

function ShiftModal({ staff, dateStr, locationId, onClose, onSaved }) {
  const [f, setF] = useState({ start: '16:00', end: '23:00' })
  return (
    <Modal title={`Assign shift · ${staff.name} · ${dateStr}`} onClose={onClose}>
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <div><label className="text-xs text-muted-foreground">Start</label><input type="time" className={cn(INPUT, 'mt-1')} value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} /></div>
          <div><label className="text-xs text-muted-foreground">End</label><input type="time" className={cn(INPUT, 'mt-1')} value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} /></div>
        </div>
        <div className="text-xs text-muted-foreground">{shiftHours(f.start, f.end)} h</div>
        <div className="flex justify-end gap-2"><Button variant="ghost" size="sm" onClick={onClose}>Cancel</Button>
          <Button size="sm" onClick={() => { addShift({ staffId: staff.id, locationId, date: dateStr, start: f.start, end: f.end }); onSaved() }}>Assign</Button></div>
      </div>
    </Modal>
  )
}

export default function Staff() {
  const { locationId, role, profile, myLocations } = useApp()
  const navigate = useNavigate()
  const canSeeWage = useCanSee('staff.wage')          // director
  const canInvite = useCanSee('users.invite')         // director + (trusted) managers
  const canEditRota = role === ROLES.DIRECTOR || role === ROLES.MANAGER
  const isStaff = role === ROLES.STAFF
  // Invite scope mirrors the Edge Function: director → any role/branch; others →
  // staff/manager only, and only branches they can access.
  const inviteAllowedRoles = role === ROLES.DIRECTOR ? [ROLES.STAFF, ROLES.MANAGER, ROLES.DIRECTOR] : [ROLES.STAFF, ROLES.MANAGER]
  const inviteBranches = role === ROLES.DIRECTOR || myLocations === 'all' ? null
    : activeLocations().filter((l) => l.id !== ALL_LOCATIONS_ID && (Array.isArray(myLocations) ? myLocations.includes(l.id) : true))

  const { data: staff, loading, error } = useQuery(() => db.fetchStaff(locationId), [locationId])
  const team = staff || []
  const me = useMemo(() => team.find((s) => s.name === profile?.name) || null, [team, profile])

  const [weekOffset, setWeekOffset] = useState(0)
  const [tick, setTick] = useState(0)
  const refresh = () => setTick((t) => t + 1)

  // Pull DB rota truth into the local cache on mount, then re-read.
  useEffect(() => { syncRota().then(refresh) }, [])
  const [timeOffOpen, setTimeOffOpen] = useState(false)
  const [shiftCell, setShiftCell] = useState(null)   // { staff, dateStr }
  const [openShiftOpen, setOpenShiftOpen] = useState(false)
  const [inviteOpen, setInviteOpen] = useState(false)

  const days = useMemo(() => {
    const start = addDays(weekStart(), weekOffset * 7)
    return Array.from({ length: 7 }, (_, i) => addDays(start, i))
  }, [weekOffset])
  const dayStrs = days.map(toDateStr)
  const weekLabel = `${fmtDay(days[0])} – ${fmtDay(days[6])}`

  const shifts = useMemo(() => loadShifts(), [tick])
  const timeOff = useMemo(() => loadTimeOff(), [tick])
  const openShifts = useMemo(() => loadOpenShifts().filter((o) => dayStrs.includes(o.date)), [tick, dayStrs.join()])
  const swaps = useMemo(() => loadSwaps(), [tick])

  const shiftsFor = (staffId, dateStr) => shifts.filter((s) => s.staffId === staffId && s.date === dateStr)

  // Weekly hours + labour cost per staff (from real assigned shifts × wage).
  const perStaff = useMemo(() => team.map((s) => {
    const wk = shifts.filter((sh) => sh.staffId === s.id && dayStrs.includes(sh.date))
    const hours = wk.reduce((sum, sh) => sum + shiftHours(sh.start, sh.end), 0)
    return { ...s, hours: Math.round(hours * 100) / 100, cost: hours * (s.wage || 0) }
  }), [team, shifts, dayStrs.join()])
  const weeklyWageBill = perStaff.reduce((s, p) => s + p.cost, 0)
  const weeklyHours = perStaff.reduce((s, p) => s + p.hours, 0)

  const pendingTimeOff = timeOff.filter((t) => t.status === 'pending' && (locationId === 'all' || t.locationId === locationId))
  const myTimeOff = me ? timeOff.filter((t) => t.staffId === me.id) : []

  const addShiftAt = (staff, dateStr) => {
    if (isOffApproved(staff.id, dateStr)) return // blocked by approved time off
    setShiftCell({ staff, dateStr })
  }

  return (
    <div>
      <PageHeader title="Staff &amp; Schedule" description="Rota, hours, labour cost & time off">
        {(isStaff || me) && <Button size="sm" variant="outline" onClick={() => setTimeOffOpen(true)}><Plane className="h-3.5 w-3.5" /> Book time off</Button>}
        {canEditRota && <Button size="sm" variant="outline" onClick={() => setOpenShiftOpen(true)}><Plus className="h-3.5 w-3.5" /> Post open shift</Button>}
        {canInvite && <Button size="sm" onClick={() => setInviteOpen(true)}><UserPlus className="h-3.5 w-3.5" /> Invite team member</Button>}
      </PageHeader>

      <div className="space-y-5 p-5 sm:p-8">
        {error && <div className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive"><AlertCircle className="h-4 w-4 shrink-0" /> {error}</div>}

        {loading ? <Skeleton className="h-[520px] w-full" /> : (
          <>
            {/* Week nav + tiles */}
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="inline-flex items-center gap-2">
                <Button size="sm" variant="ghost" onClick={() => setWeekOffset((w) => w - 1)}>‹</Button>
                <span className="text-sm font-semibold">{weekLabel}</span>
                <Button size="sm" variant="ghost" onClick={() => setWeekOffset((w) => w + 1)}>›</Button>
                {weekOffset !== 0 && <Button size="sm" variant="ghost" onClick={() => setWeekOffset(0)}>This week</Button>}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {canSeeWage && <Card className="p-6"><div className="flex items-start justify-between"><span className="text-sm font-medium text-muted-foreground">Team size</span><GlowIcon icon={Users} size="sm" /></div><div className="mt-2 text-2xl font-bold tabular-nums">{team.length}</div></Card>}
              {canSeeWage ? (
                <Card onClick={() => navigate('/expenses')} className="group cursor-pointer p-6">
                  <div className="flex items-start justify-between"><span className="text-sm font-medium text-muted-foreground">Weekly wage bill</span><GlowIcon icon={PoundSterling} size="sm" /></div>
                  <div className="mt-2 text-2xl font-bold tabular-nums">{gbp(weeklyWageBill)}</div>
                  <div className="mt-1"><GoToPageLink iconOnly className="opacity-0 transition-opacity group-hover:opacity-100" /></div>
                </Card>
              ) : (
                <Card className="p-6"><div className="flex items-start justify-between"><span className="text-sm font-medium text-muted-foreground">Weekly wage bill</span><GlowIcon icon={Lock} size="sm" /></div><div className="mt-2 inline-flex items-center gap-1.5 text-2xl font-bold text-muted-foreground"><Lock className="h-4 w-4" /> —</div></Card>
              )}
              <Card className="p-6"><div className="flex items-start justify-between"><span className="text-sm font-medium text-muted-foreground">Hours this week</span><GlowIcon icon={Clock} size="sm" /></div><div className="mt-2 text-2xl font-bold tabular-nums">{weeklyHours ? `${weeklyHours}h` : <span className="text-muted-foreground/60">—</span>}</div></Card>
              <Card className="p-6"><div className="flex items-start justify-between"><span className="text-sm font-medium text-muted-foreground">Open shifts</span><GlowIcon icon={CalendarDays} size="sm" /></div><div className="mt-2 text-2xl font-bold tabular-nums">{openShifts.length || <span className="text-muted-foreground/60">—</span>}</div></Card>
            </div>

            {/* Rota grid: staff × days (fixed height, consistent) */}
            <Card className="p-0">
              <CardHeader className="flex-row items-center justify-between space-y-0 p-6 pb-3">
                <CardTitle className="text-base">Rota · {weekLabel}</CardTitle>
                {canEditRota ? <span className="text-xs text-muted-foreground">Click a cell to assign a shift</span> : <span className="text-xs text-muted-foreground">Your shifts are highlighted · read-only</span>}
              </CardHeader>
              <div className="min-h-[460px] overflow-x-auto p-6 pt-0">
                {team.length === 0 ? <EmptyState title="No staff yet" hint="Add team members to build the rota." /> : (
                  <table className="w-full border-separate border-spacing-1">
                    <thead><tr>
                      <th className="w-40 text-left text-[10px] uppercase tracking-wide text-muted-foreground">Staff</th>
                      {days.map((d, i) => <th key={i} className="text-center text-[10px] uppercase tracking-wide text-muted-foreground">{DOW[i]}<div className="text-[9px] font-normal">{d.getDate()}</div></th>)}
                    </tr></thead>
                    <tbody>
                      {perStaff.map((s) => {
                        const mine = me && s.id === me.id
                        return (
                          <tr key={s.id}>
                            <td className={cn('align-top text-sm', mine && 'font-semibold text-brand-cyanText')}>
                              <div>{s.name}</div>
                              <div className="text-[10px] font-normal text-muted-foreground">{s.role}{canSeeWage ? ` · ${gbp(s.wage, { decimals: 2 })}/h` : ''}</div>
                              {canSeeWage && s.hours > 0 && <div className="text-[10px] text-muted-foreground">{s.hours}h · {gbp(s.cost)}</div>}
                            </td>
                            {dayStrs.map((ds) => {
                              const cell = shiftsFor(s.id, ds)
                              const off = isOffApproved(s.id, ds)
                              const canClick = canEditRota && !off
                              return (
                                <td key={ds} onClick={() => canClick && addShiftAt(s, ds)}
                                  className={cn('min-w-[84px] rounded-lg border border-border/50 p-1 align-top', canClick && 'cursor-pointer hover:border-brand-cyan/40', mine && 'bg-brand-cyan/[0.03]', off && 'bg-warning/10')}>
                                  {off && <div className="text-center text-[10px] font-medium text-warning">Off</div>}
                                  {cell.map((sh) => (
                                    <div key={sh.id} className="group mb-1 flex items-center justify-between gap-1 rounded-md bg-brand-cyan/15 px-1.5 py-0.5 text-[11px] text-brand-cyanText">
                                      <span>{sh.start}–{sh.end}</span>
                                      {canEditRota && <button onClick={(e) => { e.stopPropagation(); deleteShift(sh.id); refresh() }} className="opacity-0 group-hover:opacity-100"><X className="h-3 w-3" /></button>}
                                    </div>
                                  ))}
                                  {canClick && cell.length === 0 && <div className="text-center text-[10px] text-muted-foreground/40">+</div>}
                                </td>
                              )
                            })}
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                )}
              </div>
            </Card>

            {/* Time off: approvals (director/manager) + my requests */}
            <div className="grid gap-4 lg:grid-cols-2">
              {canEditRota && (
                <Card className="p-6">
                  <CardHeader className="p-0 pb-3"><CardTitle className="flex items-center gap-2 text-base"><Plane className="h-4 w-4 text-brand-cyanText" /> Time-off requests</CardTitle></CardHeader>
                  {pendingTimeOff.length === 0 ? <EmptyState title="No pending requests" hint="Approved time off blocks shift assignment on those days." /> : (
                    <div className="space-y-2">
                      {pendingTimeOff.map((t) => {
                        const who = team.find((s) => s.id === t.staffId)?.name || 'Staff'
                        return (
                          <div key={t.id} className="flex items-center justify-between gap-2 rounded-lg border border-border/60 bg-background/40 px-3 py-2 text-sm">
                            <div><span className="font-medium text-foreground">{who}</span> · {t.type}<div className="text-xs text-muted-foreground">{t.start} → {t.end}{t.note ? ` · ${t.note}` : ''}</div></div>
                            <div className="flex gap-1">
                              <Button size="sm" variant="ghost" className="text-success" onClick={() => { setTimeOffStatus(t.id, 'approved'); refresh() }}><Check className="h-4 w-4" /></Button>
                              <Button size="sm" variant="ghost" className="text-destructive" onClick={() => { setTimeOffStatus(t.id, 'declined'); refresh() }}><X className="h-4 w-4" /></Button>
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </Card>
              )}
              <Card className="p-6">
                <CardHeader className="p-0 pb-3"><CardTitle className="flex items-center gap-2 text-base"><CalendarDays className="h-4 w-4 text-brand-cyanText" /> {me ? 'My time off' : 'Approved time off'}</CardTitle></CardHeader>
                {(me ? myTimeOff : timeOff.filter((t) => t.status === 'approved')).length === 0 ? (
                  <EmptyState title="Nothing booked" hint={me ? 'Use “Book time off” to request days off.' : 'Approved time off appears here.'} />
                ) : (
                  <div className="space-y-2">
                    {(me ? myTimeOff : timeOff.filter((t) => t.status === 'approved')).map((t) => (
                      <div key={t.id} className="flex items-center justify-between gap-2 rounded-lg border border-border/60 bg-background/40 px-3 py-2 text-sm">
                        <div>{t.type} · {t.start} → {t.end}</div>
                        <div className="flex items-center gap-2">
                          <Badge variant={t.status === 'approved' ? 'success' : t.status === 'declined' ? 'destructive' : 'warning'}>{t.status}</Badge>
                          {me && t.status === 'pending' && <button onClick={() => { deleteTimeOff(t.id); refresh() }} className="text-muted-foreground hover:text-destructive"><Trash2 className="h-3.5 w-3.5" /></button>}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            </div>

            {/* Open shifts + swaps */}
            <Card className="p-6">
              <CardHeader className="p-0 pb-3"><CardTitle className="flex items-center gap-2 text-base"><Handshake className="h-4 w-4 text-brand-cyanText" /> Open shifts &amp; swaps</CardTitle></CardHeader>
              {openShifts.length === 0 ? <EmptyState title="No open shifts" hint={canEditRota ? 'Post an open shift for staff to claim.' : 'Open shifts you can claim appear here.'} /> : (
                <div className="space-y-2">
                  {openShifts.map((o) => {
                    const claimer = team.find((s) => s.id === o.claimedBy)?.name
                    return (
                      <div key={o.id} className="flex items-center justify-between gap-2 rounded-lg border border-border/60 bg-background/40 px-3 py-2 text-sm">
                        <div>{o.date} · {o.start}–{o.end} <Badge variant={o.status === 'open' ? 'accent' : o.status === 'requested' ? 'warning' : 'success'} className="ml-1">{o.status}{claimer ? ` · ${claimer}` : ''}</Badge></div>
                        <div className="flex gap-1">
                          {isStaff && me && o.status === 'open' && <Button size="sm" variant="outline" onClick={() => { updateOpenShift(o.id, { status: 'requested', claimedBy: me.id }); refresh() }}>Claim</Button>}
                          {canEditRota && o.status === 'requested' && <Button size="sm" variant="ghost" className="text-success" onClick={() => { updateOpenShift(o.id, { status: 'filled' }); if (o.claimedBy) addShift({ staffId: o.claimedBy, locationId: o.locationId, date: o.date, start: o.start, end: o.end }); refresh() }}><Check className="h-4 w-4" /> Approve</Button>}
                          {canEditRota && <button onClick={() => { deleteOpenShift(o.id); refresh() }} className="text-muted-foreground hover:text-destructive"><Trash2 className="h-4 w-4" /></button>}
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </Card>
          </>
        )}
      </div>

      {timeOffOpen && <TimeOffModal staffId={me?.id || team[0]?.id} locationId={locationId === 'all' ? team[0]?.locationId : locationId} onClose={() => setTimeOffOpen(false)} onSaved={() => { setTimeOffOpen(false); refresh() }} />}
      {shiftCell && <ShiftModal staff={shiftCell.staff} dateStr={shiftCell.dateStr} locationId={locationId === 'all' ? shiftCell.staff.locationId : locationId} onClose={() => setShiftCell(null)} onSaved={() => { setShiftCell(null); refresh() }} />}
      {openShiftOpen && <OpenShiftModal locationId={locationId} onClose={() => setOpenShiftOpen(false)} onSaved={() => { setOpenShiftOpen(false); refresh() }} />}
      {inviteOpen && canInvite && <InviteUserModal allowedRoles={inviteAllowedRoles} branchesFor={inviteBranches} onClose={() => setInviteOpen(false)} onSaved={() => setInviteOpen(false)} />}
    </div>
  )
}

function OpenShiftModal({ locationId, onClose, onSaved }) {
  const [f, setF] = useState({ date: '', start: '16:00', end: '23:00' })
  return (
    <Modal title="Post open shift" onClose={onClose}>
      <div className="space-y-3">
        <div><label className="text-xs text-muted-foreground">Date</label><input type="date" className={cn(INPUT, 'mt-1')} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></div>
        <div className="grid grid-cols-2 gap-3">
          <div><label className="text-xs text-muted-foreground">Start</label><input type="time" className={cn(INPUT, 'mt-1')} value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} /></div>
          <div><label className="text-xs text-muted-foreground">End</label><input type="time" className={cn(INPUT, 'mt-1')} value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} /></div>
        </div>
        <div className="flex justify-end gap-2"><Button variant="ghost" size="sm" onClick={onClose}>Cancel</Button>
          <Button size="sm" disabled={!f.date} onClick={() => { addOpenShift({ locationId: locationId === 'all' ? undefined : locationId, date: f.date, start: f.start, end: f.end }); onSaved() }}>Post</Button></div>
      </div>
    </Modal>
  )
}
