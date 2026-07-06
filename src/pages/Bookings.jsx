import { useEffect, useMemo, useRef, useState } from 'react'
import { Users, Clock, LayoutGrid, List, Plus, Trash2, Save, Check, AlertCircle } from 'lucide-react'
import { useApp } from '@/context/AppContext'
import { useCanSee } from '@/hooks/useCanSee'
import { ROLES } from '@/config/roles'
import { locationName } from '@/data/mockData'
import { cn } from '@/lib/utils'
import { toDateStr } from '@/lib/week'
import { useRealtime } from '@/hooks/useRealtime'
import {
  loadFloorPlan, saveFloorPlan, newFloorId, newTableId,
  loadReservations, saveReservation, deleteReservation, reservationAt, syncBookings,
  TABLE_SHAPES, RES_STATUSES,
} from '@/lib/floorStore'
import PageHeader from '@/components/layout/PageHeader'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/modal'
import GlowIcon from '@/components/ui/GlowIcon'
import EmptyState from '@/components/ui/EmptyState'

const INPUT = 'h-9 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground focus:border-brand-cyan/60 focus:outline-none focus:ring-2 focus:ring-brand-cyan/20'
const STATUS_COLOR = { free: 'bg-success/20 border-success text-success', booked: 'bg-brand-cyan/20 border-brand-cyan text-brand-cyanText', seated: 'bg-warning/20 border-warning text-warning', overdue: 'bg-destructive/20 border-destructive text-destructive' }
const shapeStyle = (shape) => shape === 'circle' ? 'rounded-full' : shape === 'lshape' ? 'rounded-lg [clip-path:polygon(0_0,60%_0,60%_40%,100%_40%,100%_100%,0_100%)]' : 'rounded-lg'

function ReservationModal({ locationId, tables, dateStr, editing, onClose, onSaved }) {
  const [f, setF] = useState(editing || { name: '', party: 2, date: dateStr, time: '19:00', durationMin: 90, contact: '', notes: '', tableId: '', walkIn: false, status: 'booked' })
  const [err, setErr] = useState(null)
  const set = (k, v) => setF((s) => ({ ...s, [k]: v }))
  const table = tables.find((t) => t.id === f.tableId)
  const save = () => {
    if (!f.name.trim()) { setErr('Name required.'); return }
    if (table && Number(f.party) > table.capacity) { setErr(`Party of ${f.party} exceeds Table ${table.number} capacity (${table.capacity}).`); return }
    saveReservation({ ...f, locationId: locationId === 'all' ? undefined : locationId, party: Number(f.party) })
    onSaved()
  }
  return (
    <Modal title={editing ? 'Edit reservation' : (f.walkIn ? 'Seat walk-in' : 'New reservation')} onClose={onClose}>
      <div className="space-y-3">
        {err && <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">{err}</div>}
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.walkIn} onChange={(e) => set('walkIn', e.target.checked)} /> Walk-in (no prior reservation)</label>
        <div className="grid grid-cols-2 gap-3">
          <div className="col-span-2"><label className="text-xs text-muted-foreground">Name</label><input className={cn(INPUT, 'mt-1')} value={f.name} onChange={(e) => set('name', e.target.value)} /></div>
          <div><label className="text-xs text-muted-foreground">Party size</label><input type="number" min="1" className={cn(INPUT, 'mt-1')} value={f.party} onChange={(e) => set('party', e.target.value)} /></div>
          <div><label className="text-xs text-muted-foreground">Table</label><select className={cn(INPUT, 'mt-1')} value={f.tableId} onChange={(e) => set('tableId', e.target.value)}><option value="">Unassigned</option>{tables.map((t) => <option key={t.id} value={t.id}>Table {t.number} · {t.capacity} seats</option>)}</select></div>
          {!f.walkIn && <div><label className="text-xs text-muted-foreground">Date</label><input type="date" className={cn(INPUT, 'mt-1')} value={f.date} onChange={(e) => set('date', e.target.value)} /></div>}
          <div><label className="text-xs text-muted-foreground">Time</label><input type="time" className={cn(INPUT, 'mt-1')} value={f.time} onChange={(e) => set('time', e.target.value)} /></div>
          <div><label className="text-xs text-muted-foreground">Duration (min)</label><input type="number" min="30" step="15" className={cn(INPUT, 'mt-1')} value={f.durationMin} onChange={(e) => set('durationMin', e.target.value)} /></div>
          <div><label className="text-xs text-muted-foreground">Contact</label><input className={cn(INPUT, 'mt-1')} value={f.contact} onChange={(e) => set('contact', e.target.value)} /></div>
          <div className="col-span-2"><label className="text-xs text-muted-foreground">Notes</label><input className={cn(INPUT, 'mt-1')} value={f.notes} onChange={(e) => set('notes', e.target.value)} /></div>
          {editing && <div><label className="text-xs text-muted-foreground">Status</label><select className={cn(INPUT, 'mt-1')} value={f.status} onChange={(e) => set('status', e.target.value)}>{RES_STATUSES.map((s) => <option key={s}>{s}</option>)}</select></div>}
        </div>
        <div className="flex justify-end gap-2 pt-1"><Button variant="ghost" size="sm" onClick={onClose}>Cancel</Button><Button size="sm" onClick={save}><Check className="h-3.5 w-3.5" /> Save</Button></div>
      </div>
    </Modal>
  )
}

export default function Bookings() {
  const { locationId, role } = useApp()
  const canEdit = role === ROLES.DIRECTOR || role === ROLES.MANAGER
  const [view, setView] = useState('map')
  const [tick, setTick] = useState(0)
  const [saved, setSaved] = useState(() => loadFloorPlan(locationId))
  const [draft, setDraft] = useState(saved)
  const [activeFloor, setActiveFloor] = useState(saved.floors[0]?.id)
  const [date, setDate] = useState(toDateStr(new Date()))
  const [time, setTime] = useState('19:00')
  const [resModal, setResModal] = useState(null)
  const [selTable, setSelTable] = useState(null)
  const dragRef = useRef(null)
  const boardRef = useRef(null)

  // Pull DB floor plan + reservations into the cache, then reset the editor.
  useEffect(() => {
    let active = true
    syncBookings(locationId).then(() => {
      if (!active) return
      const fp = loadFloorPlan(locationId)
      setSaved(fp); setDraft(fp); setActiveFloor(fp.floors[0]?.id); setTick((t) => t + 1)
    })
    return () => { active = false }
  }, [locationId])

  // Live bookings: when a reservation changes, pull it in (without disturbing the
  // floor-plan editor) so the diary updates on screen.
  useRealtime(['reservations'], () => syncBookings(locationId).then(() => setTick((t) => t + 1)))

  const reservations = useMemo(() => loadReservations(locationId), [locationId, tick])
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved)
  const floorTables = draft.tables.filter((t) => t.floorId === activeFloor)

  const commit = () => { saveFloorPlan(locationId, draft); setSaved(draft) }
  const patchTable = (id, patch) => setDraft((d) => ({ ...d, tables: d.tables.map((t) => (t.id === id ? { ...t, ...patch } : t)) }))

  const addTable = () => {
    const nums = draft.tables.map((t) => t.number)
    const number = (nums.length ? Math.max(...nums) : 0) + 1
    setDraft((d) => ({ ...d, tables: [...d.tables, { id: newTableId(), floorId: activeFloor, number, x: 20, y: 20, w: 80, h: 80, shape: 'square', capacity: 4, locationId }] }))
  }
  const addFloor = () => { const fid = newFloorId(); setDraft((d) => ({ ...d, floors: [...d.floors, { id: fid, name: `Floor ${d.floors.length + 1}` }] })); setActiveFloor(fid) }
  const removeTable = (id) => { setDraft((d) => ({ ...d, tables: d.tables.filter((t) => t.id !== id) })); setSelTable(null) }

  // Drag
  const onPointerDown = (e, t) => {
    if (!canEdit) return
    setSelTable(t.id)
    const rect = boardRef.current.getBoundingClientRect()
    dragRef.current = { id: t.id, offX: e.clientX - rect.left - t.x, offY: e.clientY - rect.top - t.y }
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  const onPointerMove = (e) => {
    if (!dragRef.current) return
    const rect = boardRef.current.getBoundingClientRect()
    const t = draft.tables.find((x) => x.id === dragRef.current.id)
    patchTable(dragRef.current.id, { x: Math.max(0, Math.min(rect.width - t.w, e.clientX - rect.left - dragRef.current.offX)), y: Math.max(0, Math.min(rect.height - t.h, e.clientY - rect.top - dragRef.current.offY)) })
  }
  const onPointerUp = () => { dragRef.current = null }

  // Status/covers for selected slot
  const tableStatus = (t) => {
    const res = reservationAt(reservations, t.id, date, time, t.durationMin)
    if (!res) return { key: 'free', covers: 0, res: null }
    if (res.status === 'seated') return { key: 'seated', covers: res.party, res }
    if (res.status === 'booked') return { key: 'booked', covers: res.party, res }
    return { key: 'free', covers: 0, res: null }
  }
  const floorCovers = floorTables.reduce((s, t) => s + tableStatus(t).covers, 0)
  const bookedCount = floorTables.filter((t) => tableStatus(t).key !== 'free').length
  const freeCount = floorTables.length - bookedCount
  const slotRes = reservations.filter((r) => r.date === date && r.status !== 'cancelled')

  return (
    <div>
      <PageHeader title="Bookings" description="Floor plan, covers & reservations">
        <div className="inline-flex rounded-lg border bg-card p-0.5">
          <button onClick={() => setView('map')} className={cn('rounded-md px-2.5 py-1.5 text-xs font-medium', view === 'map' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground')}><LayoutGrid className="h-3.5 w-3.5" /></button>
          <button onClick={() => setView('list')} className={cn('rounded-md px-2.5 py-1.5 text-xs font-medium', view === 'list' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground')}><List className="h-3.5 w-3.5" /></button>
        </div>
        <Button size="sm" onClick={() => setResModal({})}><Plus className="h-3.5 w-3.5" /> Reservation</Button>
      </PageHeader>

      <div className="space-y-5 p-5 sm:p-8">
        {/* Slot picker + stats */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2 text-sm"><Clock className="h-4 w-4 text-brand-cyanText" /><input type="date" className={cn(INPUT, 'w-40')} value={date} onChange={(e) => setDate(e.target.value)} /><input type="time" className={cn(INPUT, 'w-28')} value={time} onChange={(e) => setTime(e.target.value)} /></div>
          <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-success" /> Free {freeCount}</span>
            <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-brand-cyan" /> Booked</span>
            <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-warning" /> Seated</span>
            <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-destructive" /> Overdue</span>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Card className="p-6"><div className="flex items-start justify-between"><span className="text-sm font-medium text-muted-foreground">Reservations today</span><GlowIcon icon={Users} size="sm" /></div><div className="mt-2 text-2xl font-bold tabular-nums">{slotRes.length || <span className="text-muted-foreground/60">—</span>}</div></Card>
          <Card className="p-6"><div className="flex items-start justify-between"><span className="text-sm font-medium text-muted-foreground">Covers (this slot)</span><GlowIcon icon={Users} size="sm" /></div><div className="mt-2 text-2xl font-bold tabular-nums">{floorCovers || <span className="text-muted-foreground/60">—</span>}</div></Card>
          <Card className="p-6"><div className="flex items-start justify-between"><span className="text-sm font-medium text-muted-foreground">Free tables</span><GlowIcon icon={LayoutGrid} size="sm" /></div><div className="mt-2 text-2xl font-bold tabular-nums">{floorTables.length ? freeCount : <span className="text-muted-foreground/60">—</span>}</div></Card>
          <Card className="p-6"><div className="flex items-start justify-between"><span className="text-sm font-medium text-muted-foreground">Tables</span><GlowIcon icon={LayoutGrid} size="sm" /></div><div className="mt-2 text-2xl font-bold tabular-nums">{floorTables.length || <span className="text-muted-foreground/60">—</span>}</div></Card>
        </div>

        {view === 'map' ? (
          <Card className="p-6">
            <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 space-y-0 p-0 pb-3">
              <div className="inline-flex rounded-lg border bg-card p-0.5">
                {draft.floors.map((fl) => <button key={fl.id} onClick={() => setActiveFloor(fl.id)} className={cn('rounded-md px-2.5 py-1 text-xs font-medium', activeFloor === fl.id ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground')}>{fl.name}</button>)}
                {canEdit && <button onClick={addFloor} className="rounded-md px-2 py-1 text-xs text-muted-foreground hover:text-foreground"><Plus className="h-3.5 w-3.5" /></button>}
              </div>
              {canEdit && (
                <div className="flex items-center gap-2">
                  <Button size="sm" variant="outline" onClick={addTable}><Plus className="h-3.5 w-3.5" /> Table</Button>
                  <Button size="sm" onClick={commit} disabled={!dirty}><Save className="h-3.5 w-3.5" /> {dirty ? 'Save layout' : 'Saved'}</Button>
                  {dirty && <span className="text-xs text-warning">Unsaved changes</span>}
                </div>
              )}
            </CardHeader>

            {floorTables.length === 0 ? (
              <EmptyState icon={LayoutGrid} title="No tables on this floor" hint={canEdit ? 'Add a table, then drag to position and resize it. Save to persist.' : 'The floor plan appears here once tables are added.'} height={360} />
            ) : (
              <div ref={boardRef} onPointerMove={onPointerMove} onPointerUp={onPointerUp} className="relative h-[420px] w-full overflow-hidden rounded-xl border border-dashed border-border bg-[radial-gradient(circle,hsl(var(--border))_1px,transparent_1px)] [background-size:20px_20px]">
                {floorTables.map((t) => {
                  const st = tableStatus(t)
                  return (
                    <div key={t.id} onPointerDown={(e) => onPointerDown(e, t)} onClick={() => canEdit && setSelTable(t.id)}
                      className={cn('absolute flex select-none flex-col items-center justify-center border-2 text-xs font-bold transition-shadow', shapeStyle(t.shape), STATUS_COLOR[st.key], canEdit && 'cursor-move', selTable === t.id && 'ring-2 ring-brand-cyan')}
                      style={{ left: t.x, top: t.y, width: t.w, height: t.h }}>
                      <span>T{t.number}</span>
                      <span className="text-[10px] font-normal">{st.covers}/{t.capacity}</span>
                      {canEdit && selTable === t.id && (
                        <div onPointerDown={(e) => { e.stopPropagation(); const rect = boardRef.current.getBoundingClientRect(); const start = { w: t.w, h: t.h, x: e.clientX, y: e.clientY }; const move = (ev) => patchTable(t.id, { w: Math.max(48, start.w + (ev.clientX - start.x)), h: Math.max(48, start.h + (ev.clientY - start.y)) }); const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up) }; window.addEventListener('pointermove', move); window.addEventListener('pointerup', up) }}
                          className="absolute -bottom-1 -right-1 h-3 w-3 cursor-se-resize rounded-full bg-brand-cyan" />
                      )}
                    </div>
                  )
                })}
              </div>
            )}

            {/* Selected table editor */}
            {canEdit && selTable && (() => { const t = draft.tables.find((x) => x.id === selTable); if (!t) return null; return (
              <div className="mt-3 flex flex-wrap items-center gap-3 rounded-lg border border-border/60 bg-background/40 p-3 text-sm">
                <span className="font-semibold">Table {t.number}</span>
                <label className="flex items-center gap-1 text-xs text-muted-foreground">Shape <select className={cn(INPUT, 'h-8 w-28')} value={t.shape} onChange={(e) => patchTable(t.id, { shape: e.target.value })}>{TABLE_SHAPES.map((s) => <option key={s} value={s}>{s}</option>)}</select></label>
                <label className="flex items-center gap-1 text-xs text-muted-foreground">Seats <input type="number" min="1" className={cn(INPUT, 'h-8 w-16')} value={t.capacity} onChange={(e) => patchTable(t.id, { capacity: Number(e.target.value) || 1 })} /></label>
                <button onClick={() => removeTable(t.id)} className="ml-auto text-destructive hover:underline"><Trash2 className="mr-1 inline h-3.5 w-3.5" />Remove</button>
              </div>
            ) })()}
          </Card>
        ) : (
          <Card className="p-6">
            <CardHeader className="p-0 pb-3"><CardTitle className="text-base">Reservations · {date}</CardTitle></CardHeader>
            {slotRes.length === 0 ? <EmptyState icon={Users} title="No reservations for this date" hint="Create a reservation or seat a walk-in." /> : (
              <div className="space-y-2">
                {slotRes.sort((a, b) => a.time.localeCompare(b.time)).map((r) => (
                  <div key={r.id} className="flex items-center justify-between gap-2 rounded-lg border border-border/60 bg-background/40 px-3 py-2 text-sm">
                    <div><span className="font-medium text-foreground">{r.name}</span> · party {r.party} · {r.time}{r.walkIn && <Badge variant="secondary" className="ml-1.5">walk-in</Badge>}<div className="text-xs text-muted-foreground">{r.tableId ? `Table ${draft.tables.find((t) => t.id === r.tableId)?.number || '?'}` : 'Unassigned'}{r.contact ? ` · ${r.contact}` : ''}</div></div>
                    <div className="flex items-center gap-2"><Badge variant={r.status === 'seated' ? 'warning' : r.status === 'cancelled' ? 'destructive' : 'accent'}>{r.status}</Badge>
                      <button onClick={() => setResModal({ editing: r })} className="text-muted-foreground hover:text-brand-cyanText">Edit</button>
                      <button onClick={() => { deleteReservation(r.id); setTick((t) => t + 1) }} className="text-muted-foreground hover:text-destructive"><Trash2 className="h-4 w-4" /></button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        )}
      </div>

      {resModal && <ReservationModal locationId={locationId} tables={draft.tables} dateStr={date} editing={resModal.editing} onClose={() => setResModal(null)} onSaved={() => { setResModal(null); setTick((t) => t + 1) }} />}
    </div>
  )
}
