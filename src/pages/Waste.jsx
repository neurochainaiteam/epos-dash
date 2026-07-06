import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Trash2, Utensils, AlertCircle, Plus, TrendingUp, Flame, Target, Lock, Percent } from 'lucide-react'
import { useApp } from '@/context/AppContext'
import { useCanSee } from '@/hooks/useCanSee'
import { gbp, pct, cn } from '@/lib/utils'
import { useQuery } from '@/hooks/useQuery'
import * as db from '@/lib/db'
import { ALL_LOCATIONS_ID, LOCATIONS } from '@/data/mockData'
import { periodRange, rangeMeta } from '@/lib/period'
import { packUnitOptions, toStockQty, stockUnitName, parsePack } from '@/lib/units'
import { loadWasteTarget, saveWasteTarget, syncWasteTargets, DEFAULT_WASTE_TARGET_PCT, processedBatchIds, markBatchesProcessed } from '@/lib/wasteExtras'
import BrandMark from '@/components/BrandMark'
import PageHeader from '@/components/layout/PageHeader'
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/modal'
import GlowIcon from '@/components/ui/GlowIcon'
import EmptyState from '@/components/ui/EmptyState'
import RangeTabs from '@/components/dashboard/RangeTabs'
import ChartSkeleton from '@/components/charts/ChartSkeleton'

const RevenueAreaChart = lazy(() => import('@/components/charts/RevenueAreaChart'))
const INPUT = 'h-9 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground focus:border-brand-cyan/60 focus:outline-none focus:ring-2 focus:ring-brand-cyan/20'

export const WASTE_REASONS = ['Expired', 'Spoiled', 'Over-prep', 'Dropped/Damaged', 'Other']
const reasonVariant = { Expired: 'destructive', Spoiled: 'destructive', 'Over-prep': 'warning', 'Dropped/Damaged': 'warning', Other: 'secondary' }
const parseQty = (s) => { const n = parseFloat(String(s || '').match(/[\d.]+/)?.[0]); return Number.isFinite(n) ? n : 0 }

function LogoLoader() {
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-24 text-muted-foreground">
      <BrandMark className="h-12 w-12 animate-pulse" />
      <span className="text-sm">Loading waste log…</span>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Add waste — pick item, qty + unit (converts to the stock unit), reason, note.
// Saves the £ lost AND depletes stock FIFO via the shared deplete_item_stock().
// ---------------------------------------------------------------------------
function AddWasteModal({ locationId, items, onClose, onSaved }) {
  const [itemId, setItemId] = useState('')
  const [qty, setQty] = useState('')
  const [unit, setUnit] = useState('')
  const [reason, setReason] = useState(WASTE_REASONS[1])
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  const [done, setDone] = useState(null)

  const item = items.find((i) => i.id === itemId)
  const units = item ? packUnitOptions(item.unit) : []
  const stockUnit = item ? stockUnitName(item.unit) : ''
  const pack = item ? parsePack(item.unit) : { per: null }
  useEffect(() => { if (item) setUnit(stockUnitName(item.unit)) }, [itemId]) // eslint-disable-line

  const qtyNum = parseFloat(qty) || 0
  const stockQty = item ? toStockQty(qtyNum, unit || stockUnit, item.unit) : null // amount in the item's stock unit
  const convertible = stockQty != null
  const costLost = item && convertible ? stockQty * item.cost : null
  const canSave = !!item && qtyNum > 0 && convertible && !saving

  async function save() {
    if (!canSave) return
    setSaving(true); setError(null)
    // Resolve the branch to write against (an item carries its location name).
    const insertLoc = LOCATIONS.find((l) => l.name === item.location)?.id || locationId
    const entry = {
      date: undefined, item: item.name, qty: `${qtyNum} ${unit || stockUnit}`,
      reason: reason === 'Other' && note ? `Other: ${note}` : reason, cost: costLost,
    }
    const { error: e } = await db.insertWasteEntry(insertLoc, entry)
    if (e) { setSaving(false); setError(e.message || 'Could not save waste entry'); return }
    // Deduct from inventory FIFO (oldest-expiry batch first) — reuses the same
    // deplete_item_stock RPC as the Inventory "Use stock" flow.
    const { data: drawn, error: de } = await db.depleteStock(item.id, stockQty)
    setSaving(false)
    setDone({ cost: costLost, batches: Array.isArray(drawn) ? drawn : [], depleteError: de?.message || null })
  }

  if (done) {
    return (
      <Modal title="Waste recorded" onClose={onSaved}>
        <div className="space-y-4">
          <div className="flex items-center justify-between rounded-lg border border-destructive/20 bg-destructive/5 px-4 py-3">
            <span className="text-sm text-muted-foreground">Cost lost</span>
            <span className="text-lg font-bold tabular-nums text-destructive">{gbp(done.cost, { decimals: 2 })}</span>
          </div>
          <div className="rounded-lg border border-border/60 bg-background/40 px-4 py-3 text-sm">
            <div className="mb-1 font-medium text-foreground">Stock deducted (oldest-expiry first)</div>
            {done.depleteError ? (
              <p className="text-xs text-muted-foreground">Waste was logged. Stock deduction needs a signed-in session: {done.depleteError}</p>
            ) : done.batches.length ? (
              <ul className="space-y-0.5 text-xs text-muted-foreground">
                {done.batches.map((b, i) => <li key={i}>Batch {b.batch_id?.slice(0, 8) || i + 1}: −{b.taken ?? b.qty ?? '—'} {stockUnit}{b.expiry_date ? ` (exp ${b.expiry_date})` : ''}</li>)}
              </ul>
            ) : <p className="text-xs text-muted-foreground">Depleted from available stock.</p>}
          </div>
          <div className="flex justify-end"><Button size="sm" onClick={onSaved}>Done</Button></div>
        </div>
      </Modal>
    )
  }

  return (
    <Modal title="Add waste" onClose={onClose}>
      <div className="space-y-4">
        {error && <div className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"><AlertCircle className="h-4 w-4 shrink-0" /> {error}</div>}
        <div>
          <label className="text-xs font-medium text-muted-foreground">Inventory item</label>
          <select className={cn(INPUT, 'mt-1.5')} value={itemId} onChange={(e) => setItemId(e.target.value)} autoFocus>
            <option value="">Select an item…</option>
            {items.map((i) => <option key={i.id} value={i.id}>{i.name} · {gbp(i.cost, { decimals: 2 })}/{i.unit}</option>)}
          </select>
        </div>
        <div className="grid grid-cols-3 gap-3">
          <div>
            <label className="text-xs font-medium text-muted-foreground">Qty wasted</label>
            <input type="number" min="0" step="any" className={cn(INPUT, 'mt-1.5')} value={qty} onChange={(e) => setQty(e.target.value)} placeholder="0" />
          </div>
          <div>
            <label className="text-xs font-medium text-muted-foreground">Unit</label>
            <select className={cn(INPUT, 'mt-1.5')} value={unit} onChange={(e) => setUnit(e.target.value)} disabled={!item}>
              {units.length === 0 && <option value="">unit</option>}
              {units.map((u) => <option key={u} value={u}>{u}</option>)}
            </select>
          </div>
          <div>
            <label className="text-xs font-medium text-muted-foreground">Reason</label>
            <select className={cn(INPUT, 'mt-1.5')} value={reason} onChange={(e) => setReason(e.target.value)}>
              {WASTE_REASONS.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
          </div>
        </div>
        {pack.per && (
          <p className="text-xs text-muted-foreground">
            {pack.per} each = 1 {stockUnit} · {gbp(item.cost / pack.per, { decimals: 2 })}/each. Log whole {stockUnit}s or individual units.
          </p>
        )}
        {reason === 'Other' && <input className={INPUT} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Reason note…" />}
        <div className="flex items-center justify-between rounded-lg border border-border/60 bg-background/40 px-4 py-3">
          <span className="text-sm text-muted-foreground">Cost lost</span>
          {!item ? <span className="text-sm text-muted-foreground">—</span>
            : !convertible ? <span className="text-sm font-medium text-destructive">Unit can't convert to {stockUnit}</span>
            : <span className="text-lg font-bold tabular-nums text-destructive">{gbp(costLost || 0, { decimals: 2 })} lost</span>}
        </div>
        <div className="flex justify-end gap-2 pt-1">
          <Button variant="outline" size="sm" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button size="sm" onClick={save} disabled={!canSave}>{saving ? 'Saving…' : 'Record waste'}</Button>
        </div>
      </div>
    </Modal>
  )
}

// ---------------------------------------------------------------------------
export default function Waste() {
  const { locationId } = useApp()
  const canSeeCost = useCanSee('pnl.financials')
  const canSetTarget = useCanSee('pnl.financials')
  const [range, setRange] = useState('month')
  const [showAdd, setShowAdd] = useState(false)
  const [rankBy, setRankBy] = useState('cost')
  const [targetVersion, setTargetVersion] = useState(0)
  const [expirySweep, setExpirySweep] = useState(null)
  const meta = rangeMeta(range)
  const cur = useMemo(() => periodRange(range), [range])

  // Pull the DB waste target into the local cache on location change, then
  // re-read (won't clobber a local-only value when the DB has none).
  useEffect(() => {
    let live = true
    syncWasteTargets(locationId).then(() => { if (live) setTargetVersion((v) => v + 1) })
    return () => { live = false }
  }, [locationId])

  const wasteQ = useQuery(() => db.fetchWaste(locationId), [locationId])
  const invQ = useQuery(() => db.fetchInventory(locationId), [locationId])
  const batchQ = useQuery(() => db.fetchBatchesForLocation(locationId), [locationId])
  const salesQ = useQuery(() => db.fetchSalesInRange(locationId, cur.startStr, cur.endStr), [locationId, range])

  const loading = wasteQ.loading || invQ.loading || batchQ.loading
  const error = wasteQ.error || invQ.error || batchQ.error
  const items = invQ.data || []
  const refetch = useCallback(() => { wasteQ.refetch(); invQ.refetch(); batchQ.refetch() }, [wasteQ, invQ, batchQ])

  // ---- Auto-expiry sweep: log expired batches as waste + deplete, once each ---
  const sweepRan = useRef(false)
  useEffect(() => {
    if (loading || sweepRan.current) return
    const batches = batchQ.data || []
    const today = cur.endStr && new Date().toISOString().slice(0, 10)
    const processed = processedBatchIds()
    const expired = batches.filter((b) => b.expiryDate && b.expiryDate < today && b.qty > 0 && !processed.has(b.id))
    if (!expired.length) return
    sweepRan.current = true
    ;(async () => {
      const done = []
      for (const b of expired) {
        const item = items.find((i) => i.id === b.itemId)
        if (!item) continue
        const cost = b.qty * item.cost
        const insertLoc = LOCATIONS.find((l) => l.name === item.location)?.id || locationId
        const { error: e } = await db.insertWasteEntry(insertLoc, { item: item.name, qty: `${b.qty} ${item.unit}`, reason: 'Expired', cost })
        if (!e) { await db.depleteStock(item.id, b.qty); done.push(b.id) }
      }
      if (done.length) { markBatchesProcessed(done); setExpirySweep({ count: done.length }); refetch() }
    })()
  }, [loading, batchQ.data, items, cur.endStr, locationId, refetch])

  // ---- Range-scoped waste rows (real, dated) ---------------------------------
  const rows = useMemo(() => (wasteQ.data || []).filter((w) => w.date >= cur.startStr && w.date <= cur.endStr), [wasteQ.data, cur])
  const total = rows.reduce((s, w) => s + (w.cost || 0), 0)

  const byReason = useMemo(() => {
    const m = new Map()
    rows.forEach((w) => { const key = (w.reason || 'Other').split(':')[0]; m.set(key, (m.get(key) || 0) + w.cost) })
    return [...m.entries()].map(([reason, cost]) => ({ reason, cost })).sort((a, b) => b.cost - a.cost)
  }, [rows])

  const ranking = useMemo(() => {
    const m = new Map()
    rows.forEach((w) => { const cur2 = m.get(w.item) || { item: w.item, cost: 0, qty: 0 }; cur2.cost += w.cost; cur2.qty += parseQty(w.qty); m.set(w.item, cur2) })
    return [...m.values()].sort((a, b) => (rankBy === 'qty' ? b.qty - a.qty : b.cost - a.cost)).slice(0, 8)
  }, [rows, rankBy])
  const maxRank = Math.max(1, ...ranking.map((r) => (rankBy === 'qty' ? r.qty : r.cost)))

  const trend = useMemo(() => {
    const mode = range === 'today' ? 'day' : range === 'week' ? 'dow' : (range === 'month' || range === 'lastMonth') ? 'dom' : 'month'
    const map = new Map()
    rows.forEach((w) => {
      const d = new Date(`${w.date}T00:00:00`)
      const key = mode === 'dow' ? d.toLocaleDateString('en-GB', { weekday: 'short' }) : mode === 'dom' ? d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : mode === 'day' ? w.date : d.toLocaleDateString('en-GB', { month: 'short' })
      const c = map.get(key) || { label: key, revenue: 0, orders: 0, _s: w.date }
      c.revenue += w.cost; c.orders += 1; if (w.date < c._s) c._s = w.date
      map.set(key, c)
    })
    return [...map.values()].sort((a, b) => (a._s < b._s ? -1 : 1))
  }, [rows, range])

  const revenue = salesQ.data?.hasData ? salesQ.data.revenue : null
  const wastePct = revenue ? (total / revenue) * 100 : null
  const target = useMemo(() => loadWasteTarget(locationId), [locationId, targetVersion])
  const overTarget = wastePct != null ? wastePct > target : null

  return (
    <div>
      <PageHeader title="Waste log" description="Logged waste, cost impact & stock deducted">
        <Button size="sm" onClick={() => setShowAdd(true)} disabled={loading}><Plus className="h-4 w-4" /> Add waste</Button>
      </PageHeader>

      <div className="space-y-5 p-5 sm:p-8">
        {error && <div className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive"><AlertCircle className="h-4 w-4 shrink-0" /> {error}</div>}
        {loading ? <LogoLoader /> : (
          <>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <RangeTabs range={range} setRange={setRange} />
              {expirySweep && <span className="text-xs text-muted-foreground">Auto-logged {expirySweep.count} expired batch{expirySweep.count === 1 ? '' : 'es'} to waste.</span>}
            </div>

            {/* Summary */}
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Card className="p-6">
                <div className="flex items-start justify-between"><span className="text-sm font-medium text-muted-foreground">Total £ lost</span><GlowIcon icon={Trash2} size="sm" tone="destructive" /></div>
                <div className="mt-2 text-2xl font-bold tabular-nums text-destructive">{!canSeeCost ? <span className="inline-flex items-center gap-1.5 text-muted-foreground"><Lock className="h-4 w-4" /> —</span> : rows.length ? gbp(total, { decimals: 2 }) : <span className="text-muted-foreground/60">—</span>}</div>
              </Card>
              <Card className="p-6"><div className="flex items-start justify-between"><span className="text-sm font-medium text-muted-foreground">Entries</span><GlowIcon icon={Utensils} size="sm" /></div><div className="mt-2 text-2xl font-bold tabular-nums">{rows.length || <span className="text-muted-foreground/60">—</span>}</div></Card>
              <Card className="p-6"><div className="flex items-start justify-between"><span className="text-sm font-medium text-muted-foreground">Top reason</span><GlowIcon icon={Flame} size="sm" tone="warning" /></div><div className="mt-2 text-lg font-bold">{byReason[0]?.reason || <span className="text-muted-foreground/60">—</span>}</div></Card>
              <Card className="p-6">
                <div className="flex items-start justify-between"><span className="text-sm font-medium text-muted-foreground">% of revenue</span><GlowIcon icon={Percent} size="sm" tone={overTarget ? 'warning' : 'success'} /></div>
                <div className="mt-2 text-2xl font-bold tabular-nums">
                  {!canSeeCost ? <span className="inline-flex items-center gap-1.5 text-muted-foreground"><Lock className="h-4 w-4" /> —</span>
                    : wastePct == null ? <span className="text-base font-medium text-muted-foreground/70">No revenue yet</span>
                    : <span className={overTarget ? 'text-destructive' : 'text-success'}>{pct(wastePct)}</span>}
                </div>
                {canSeeCost && wastePct != null && <div className="mt-0.5 text-xs text-muted-foreground">target ≤ {pct(target, { decimals: 0 })} {overTarget ? '· over' : '· on track'}</div>}
              </Card>
            </div>

            {/* Waste-as-%-of-revenue + target control */}
            {canSetTarget && (
              <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div className="flex items-center gap-2 text-sm"><Target className="h-4 w-4 text-brand-cyanText" /> <span className="text-muted-foreground">Target waste %</span></div>
                <div className="flex items-center gap-2">
                  <input type="number" min="0" step="0.1" defaultValue={target} className={cn(INPUT, 'w-24 text-right')} onBlur={(e) => { saveWasteTarget(locationId, e.target.value || DEFAULT_WASTE_TARGET_PCT); setTargetVersion((v) => v + 1) }} />
                  <span className="text-sm text-muted-foreground">%</span>
                </div>
              </Card>
            )}

            {/* Trends */}
            <Card className="p-6">
              <CardHeader className="p-0 pb-3"><CardTitle className="flex items-center gap-2 text-base"><TrendingUp className="h-4 w-4 text-brand-cyanText" /> Waste over time · {meta.label}</CardTitle></CardHeader>
              {!rows.length ? <EmptyState title="No waste logged for this period" hint="Waste £ over time appears here once entries are recorded." height={200} />
                : <Suspense fallback={<ChartSkeleton height={200} />}><RevenueAreaChart data={trend} xKey="label" interval={range === 'today' ? 1 : 0} height={200} /></Suspense>}
            </Card>

            <div className="grid gap-4 lg:grid-cols-2">
              {/* Most-wasted ranking */}
              <Card className="p-6">
                <CardHeader className="flex-row items-center justify-between space-y-0 p-0 pb-3">
                  <CardTitle className="flex items-center gap-2 text-base"><Flame className="h-4 w-4 text-brand-cyanText" /> Most-wasted items</CardTitle>
                  <div className="inline-flex rounded-lg border bg-card p-0.5 text-xs">
                    {['cost', 'qty'].map((b) => <button key={b} onClick={() => setRankBy(b)} disabled={b === 'cost' && !canSeeCost} className={cn('rounded-md px-2 py-1 font-medium disabled:opacity-40', rankBy === b ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground')}>{b === 'cost' ? 'By £' : 'By qty'}</button>)}
                  </div>
                </CardHeader>
                {ranking.length === 0 ? <EmptyState title="No waste yet" hint="Items rank here from real waste entries." /> : (
                  <div className="space-y-2.5">
                    {ranking.map((r) => (
                      <div key={r.item} className="flex items-center gap-3">
                        <span className="w-40 shrink-0 truncate text-sm text-foreground" title={r.item}>{r.item}</span>
                        <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-brand-gradient" style={{ width: `${((rankBy === 'qty' ? r.qty : r.cost) / maxRank) * 100}%` }} /></div>
                        <span className="w-20 shrink-0 text-right text-sm font-semibold tabular-nums">{rankBy === 'qty' ? `${r.qty}` : (canSeeCost ? gbp(r.cost, { decimals: 2 }) : '—')}</span>
                      </div>
                    ))}
                  </div>
                )}
              </Card>

              {/* By reason */}
              <Card className="p-6">
                <CardHeader className="p-0 pb-3"><CardTitle className="flex items-center gap-2 text-base"><Trash2 className="h-4 w-4 text-brand-cyanText" /> By reason</CardTitle></CardHeader>
                {byReason.length === 0 ? <EmptyState title="No waste yet" hint="Reason breakdown appears from real entries." /> : (
                  <div className="space-y-2.5">
                    {byReason.map((r) => (
                      <div key={r.reason} className="flex items-center gap-3">
                        <span className="w-32 shrink-0"><Badge variant={reasonVariant[r.reason] || 'secondary'}>{r.reason}</Badge></span>
                        <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-brand-cyan/70" style={{ width: `${(r.cost / (byReason[0]?.cost || 1)) * 100}%` }} /></div>
                        <span className="w-20 shrink-0 text-right text-sm font-semibold tabular-nums">{canSeeCost ? gbp(r.cost, { decimals: 2 }) : '—'}</span>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            </div>

            {/* Entries table */}
            <Card className="p-6">
              <CardHeader className="p-0 pb-3"><CardTitle className="text-base">Waste entries · {meta.label}</CardTitle></CardHeader>
              {rows.length === 0 ? <EmptyState title="No waste entries for this period" hint="Use “Add waste” to log an item — its cost is deducted from stock (oldest batch first)." /> : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b text-[10px] uppercase tracking-wide text-muted-foreground"><tr>
                      <th className="py-2 pr-4 font-semibold">Date</th>{locationId === ALL_LOCATIONS_ID && <th className="py-2 pr-4 font-semibold">Location</th>}
                      <th className="py-2 pr-4 font-semibold">Item</th><th className="py-2 pr-4 font-semibold">Reason</th><th className="py-2 text-right font-semibold">£ lost</th></tr></thead>
                    <tbody className="divide-y divide-border/60">
                      {rows.map((w, i) => (
                        <tr key={w.id || i} className="row-glow">
                          <td className="py-2.5 pr-4 text-muted-foreground">{w.date}</td>
                          {locationId === ALL_LOCATIONS_ID && <td className="py-2.5 pr-4 text-muted-foreground">{w.location}</td>}
                          <td className="py-2.5 pr-4 font-medium text-foreground">{w.item}<div className="text-xs text-muted-foreground">{w.qty}</div></td>
                          <td className="py-2.5 pr-4"><Badge variant={reasonVariant[(w.reason || '').split(':')[0]] || 'secondary'}>{(w.reason || '').split(':')[0]}</Badge></td>
                          <td className="py-2.5 text-right font-semibold tabular-nums text-destructive">{canSeeCost ? gbp(w.cost, { decimals: 2 }) : '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          </>
        )}
      </div>

      {showAdd && <AddWasteModal locationId={locationId} items={items} onClose={() => setShowAdd(false)} onSaved={() => { setShowAdd(false); refetch() }} />}
    </div>
  )
}
