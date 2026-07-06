import { lazy, Suspense, useMemo, useState } from 'react'
import { Plus, Pencil, Trash2, Wallet, Receipt, X, Check, AlertCircle, Lock, TrendingUp, Repeat, Building2, Flame, Paperclip } from 'lucide-react'
import { useApp } from '@/context/AppContext'
import { useCanSee } from '@/hooks/useCanSee'
import { EXPENSE_CATEGORIES, LOCATIONS, activeLocations, ALL_LOCATIONS_ID, locationName } from '@/data/mockData'
import { gbp, pct, cn } from '@/lib/utils'
import { periodRange, previousRange, rangeMeta, pctChange } from '@/lib/period'
import { useQuery } from '@/hooks/useQuery'
import * as db from '@/lib/db'
import { loadShifts, shiftHours } from '@/lib/rotaStore'
import { loadReceipts, saveReceipt } from '@/lib/expensesExtras'
import PageHeader from '@/components/layout/PageHeader'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/modal'
import { Skeleton } from '@/components/ui/skeleton'
import GlowIcon from '@/components/ui/GlowIcon'
import EmptyState from '@/components/ui/EmptyState'
import RangeTabs from '@/components/dashboard/RangeTabs'
import ChartSkeleton from '@/components/charts/ChartSkeleton'

const RevenueAreaChart = lazy(() => import('@/components/charts/RevenueAreaChart'))
const INPUT = 'h-9 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground focus:border-brand-cyan/60 focus:outline-none focus:ring-2 focus:ring-brand-cyan/20'
const NONE = () => Promise.resolve({ data: null, error: null })
const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }

// ---------------------------------------------------------------------------
function ExpenseModal({ locationId, editing, onClose, onSaved }) {
  const isAll = locationId === ALL_LOCATIONS_ID
  const [f, setF] = useState(editing || { date: todayStr(), category: EXPENSE_CATEGORIES[0], vendor: '', amount: '', note: '', location: isAll ? LOCATIONS[0].name : locationName(locationId), recurring: false, period: 'monthly' })
  const [customCat, setCustomCat] = useState('')
  const [receipt, setReceipt] = useState(null)
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState(null)
  const set = (k, v) => setF((s) => ({ ...s, [k]: v }))

  const onFile = (e) => {
    const file = e.target.files?.[0]; if (!file) return
    const r = new FileReader(); r.onload = () => setReceipt(r.result); r.readAsDataURL(file)
  }

  async function save() {
    const category = customCat.trim() || f.category
    const amount = Number(f.amount)
    if (!f.vendor.trim() || !amount) { setErr('Payee and amount are required.'); return }
    setSaving(true); setErr(null)
    const loc = isAll ? (LOCATIONS.find((l) => l.name === f.location)?.id || LOCATIONS[0].id) : locationId
    // Recurring (new only) → materialise real rows across the horizon; otherwise
    // a single real row. Both land in the same expenses table P&L reads.
    if (f.recurring && !editing) {
      const { data, error } = await db.insertRecurringExpense(loc, { category, vendor: f.vendor, amount, period: f.period, startDate: f.date, note: f.note })
      if (error) { setErr(error.message); setSaving(false); return }
      if (receipt && data?.[0]?.id) saveReceipt(data[0].id, receipt) // preview against the first occurrence
      onSaved(); return
    }
    const { data, error } = await db.upsertExpense(loc, { id: editing?.id || null, date: f.date, category, vendor: f.vendor, amount, note: f.note })
    if (error) { setErr(error.message); setSaving(false); return }
    if (receipt && data?.id) saveReceipt(data.id, receipt)
    onSaved()
  }

  return (
    <Modal title={editing ? 'Edit expense' : 'Add expense'} onClose={onClose}>
      <div className="space-y-3">
        {err && <div className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-2.5 text-sm text-destructive"><AlertCircle className="h-4 w-4 shrink-0" /> {err}</div>}
        <div className="grid grid-cols-2 gap-3">
          <div><label className="text-xs text-muted-foreground">Date</label><input type="date" className={cn(INPUT, 'mt-1')} value={f.date} onChange={(e) => set('date', e.target.value)} /></div>
          <div><label className="text-xs text-muted-foreground">Amount (£)</label><input type="number" min="0" step="0.01" className={cn(INPUT, 'mt-1')} value={f.amount} onChange={(e) => set('amount', e.target.value)} placeholder="0.00" /></div>
          <div><label className="text-xs text-muted-foreground">Category</label>
            <select className={cn(INPUT, 'mt-1')} value={f.category} onChange={(e) => set('category', e.target.value)}>{EXPENSE_CATEGORIES.map((c) => <option key={c}>{c}</option>)}<option value="__custom">+ Add category…</option></select>
            {f.category === '__custom' && <input className={cn(INPUT, 'mt-1.5')} value={customCat} onChange={(e) => setCustomCat(e.target.value)} placeholder="New category name" />}
          </div>
          <div><label className="text-xs text-muted-foreground">Payee / supplier</label><input className={cn(INPUT, 'mt-1')} value={f.vendor} onChange={(e) => set('vendor', e.target.value)} placeholder="e.g. British Gas" /></div>
          {isAll && <div><label className="text-xs text-muted-foreground">Location</label><select className={cn(INPUT, 'mt-1')} value={f.location} onChange={(e) => set('location', e.target.value)}>{activeLocations().filter((l) => l.id !== ALL_LOCATIONS_ID).map((l) => <option key={l.id}>{l.name}</option>)}</select></div>}
          <div className="col-span-2"><label className="text-xs text-muted-foreground">Note (optional)</label><input className={cn(INPUT, 'mt-1')} value={f.note} onChange={(e) => set('note', e.target.value)} /></div>
        </div>
        {!editing && (
          <label className="flex items-center gap-2 text-sm text-foreground"><input type="checkbox" checked={f.recurring} onChange={(e) => set('recurring', e.target.checked)} /> <Repeat className="h-3.5 w-3.5 text-brand-cyanText" /> Recurring
            {f.recurring && <select className={cn(INPUT, 'ml-2 w-32')} value={f.period} onChange={(e) => set('period', e.target.value)}><option value="monthly">Monthly</option><option value="annual">Annual</option></select>}
          </label>
        )}
        <label className="flex cursor-pointer items-center gap-2 text-sm text-muted-foreground"><Paperclip className="h-3.5 w-3.5" /> {receipt ? 'Receipt attached' : 'Attach receipt (image/PDF)'}<input type="file" accept="image/*,application/pdf" className="hidden" onChange={onFile} /></label>
        <div className="flex justify-end gap-2 pt-1"><Button variant="ghost" size="sm" onClick={onClose}>Cancel</Button><Button size="sm" onClick={save} disabled={saving}><Check className="h-3.5 w-3.5" /> {saving ? 'Saving…' : 'Save'}</Button></div>
      </div>
    </Modal>
  )
}

// ---------------------------------------------------------------------------
export default function Expenses() {
  const { locationId } = useApp()
  const canSee = useCanSee('pnl.financials')
  const isAll = locationId === ALL_LOCATIONS_ID
  const [range, setRange] = useState('month')
  const [modal, setModal] = useState(null)   // {editing} | {}
  const [tick, setTick] = useState(0)
  const meta = rangeMeta(range)
  const cur = useMemo(() => periodRange(range), [range])
  const prev = useMemo(() => previousRange(range), [range])

  const expQ = useQuery(() => db.fetchExpensesInRange(locationId, cur.startStr, cur.endStr), [locationId, range, tick])
  const prevQ = useQuery(() => (prev ? db.fetchExpensesInRange(locationId, prev.startStr, prev.endStr) : NONE()), [locationId, range])
  const listQ = useQuery(() => db.fetchExpenses(locationId), [locationId, tick])
  const salesQ = useQuery(() => db.fetchSalesInRange(locationId, cur.startStr, cur.endStr), [locationId, range])
  const wasteQ = useQuery(() => db.fetchWasteInRange(locationId, cur.startStr, cur.endStr), [locationId, range])
  const staffQ = useQuery(() => db.fetchStaff(locationId), [locationId])

  const loading = expQ.loading || listQ.loading
  const refetch = () => setTick((t) => t + 1)

  // All expenses in range are REAL rows now (recurring ones are materialised in
  // the same table), so no virtual instances — nothing can double-count.
  const manual = expQ.data?.total || 0
  const byCategory = expQ.data?.byCategory || []
  const seriesQ = useQuery(() => db.fetchRecurringSeries(locationId), [locationId, tick])
  const recurringSeries = seriesQ.data || []

  // Auto-sourced (read-only) — derived live from source pages; NOT re-inserted
  // into the expenses table, so they can't double-count in P&L (which reads the
  // same expenses table for overheads and counts waste separately).
  const wasteAuto = wasteQ.data?.total || 0
  const payrollAuto = useMemo(() => {
    const staffById = new Map((staffQ.data || []).map((s) => [s.id, s]))
    return loadShifts().filter((sh) => sh.date >= cur.startStr && sh.date <= cur.endStr)
      .reduce((sum, sh) => sum + shiftHours(sh.start, sh.end) * (staffById.get(sh.staffId)?.wage || 0), 0)
  }, [staffQ.data, cur, tick])

  const manualPlusRecurring = manual  // recurring is now part of the real rows
  const grandTotal = manualPlusRecurring + wasteAuto + payrollAuto
  const revenue = salesQ.data?.hasData ? salesQ.data.revenue : null

  // Category breakdown (real rows) + auto lines.
  const catRows = useMemo(() => {
    const m = new Map()
    byCategory.forEach((c) => m.set(c.category, (m.get(c.category) || 0) + c.amount))
    if (wasteAuto) m.set('Waste (auto)', wasteAuto)
    if (payrollAuto) m.set('Payroll (auto)', payrollAuto)
    return [...m.entries()].map(([category, amount]) => ({ category, amount })).sort((a, b) => b.amount - a.amount)
  }, [byCategory, wasteAuto, payrollAuto])
  const maxCat = Math.max(1, ...catRows.map((c) => c.amount))

  // Rising vs comparison (per category, manual only for like-for-like).
  const prevByCat = useMemo(() => new Map((prevQ.data?.byCategory || []).map((c) => [c.category, c.amount])), [prevQ.data])

  const trend = useMemo(() => {
    const mode = range === 'week' ? 'dow' : (range === 'month' || range === 'lastMonth') ? 'dom' : 'month'
    const map = new Map()
    ;(expQ.data?.byDay || []).forEach((r) => {
      const d = new Date(`${r.date}T00:00:00`)
      const key = mode === 'dow' ? d.toLocaleDateString('en-GB', { weekday: 'short' }) : mode === 'dom' ? d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : d.toLocaleDateString('en-GB', { month: 'short' })
      const c = map.get(key) || { label: key, revenue: 0, orders: 0, _s: r.date }
      c.revenue += r.amount; if (r.date < c._s) c._s = r.date; map.set(key, c)
    })
    return [...map.values()].sort((a, b) => (a._s < b._s ? -1 : 1))
  }, [expQ.data, range])

  const listRows = (listQ.data || []).filter((e) => e.date >= cur.startStr && e.date <= cur.endStr)
  const receipts = useMemo(() => loadReceipts(), [tick])

  if (!canSee) return <div><PageHeader title="Expenses" description="Business overheads" /><div className="p-8"><EmptyState icon={Lock} title="Restricted" hint="Expense figures are available to managers and directors." /></div></div>

  return (
    <div>
      <PageHeader title="Expenses" description="Overheads · the single source for P&L & Analytics cost lines">
        <RangeTabs range={range} setRange={setRange} />
        <Button size="sm" onClick={() => setModal({})}><Plus className="h-3.5 w-3.5" /> Add expense</Button>
      </PageHeader>

      <div className="space-y-5 p-5 sm:p-8">
        {(expQ.error || listQ.error) && <div className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive"><AlertCircle className="h-4 w-4 shrink-0" /> {expQ.error || listQ.error}</div>}
        {loading ? <Skeleton className="h-24 w-full" /> : (
          <>
            {/* Summary */}
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Card className="p-6"><div className="flex items-start justify-between"><span className="text-sm font-medium text-muted-foreground">Total expenses</span><GlowIcon icon={Wallet} size="sm" /></div><div className="mt-2 text-2xl font-bold tabular-nums">{grandTotal ? gbp(grandTotal) : <span className="text-muted-foreground/60">—</span>}</div><div className="mt-0.5 text-xs text-muted-foreground">incl. auto waste + payroll</div></Card>
              <Card className="p-6"><div className="flex items-start justify-between"><span className="text-sm font-medium text-muted-foreground">Manual + recurring</span><GlowIcon icon={Repeat} size="sm" /></div><div className="mt-2 text-2xl font-bold tabular-nums">{manualPlusRecurring ? gbp(manualPlusRecurring) : <span className="text-muted-foreground/60">—</span>}</div></Card>
              <Card className="p-6"><div className="flex items-start justify-between"><span className="text-sm font-medium text-muted-foreground">% of revenue</span><GlowIcon icon={TrendingUp} size="sm" /></div><div className="mt-2 text-2xl font-bold tabular-nums">{revenue ? pct((grandTotal / revenue) * 100) : <span className="text-base font-medium text-muted-foreground/70">No revenue yet</span>}</div></Card>
              <Card className="p-6"><div className="flex items-start justify-between"><span className="text-sm font-medium text-muted-foreground">Top category</span><GlowIcon icon={Flame} size="sm" tone="warning" /></div><div className="mt-2 text-lg font-bold">{catRows[0]?.category || <span className="text-muted-foreground/60">—</span>}</div></Card>
            </div>

            {/* Auto-sourced note */}
            <div className="flex items-start gap-2.5 rounded-xl border border-brand-cyan/20 bg-brand-cyan/[0.04] px-4 py-3 text-xs text-foreground/80">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-brand-cyanText" />
              <div><span className="font-semibold text-foreground">Auto-sourced lines.</span> <Badge variant="secondary" className="mx-0.5">auto: waste</Badge> ({gbp(wasteAuto)}) comes live from the Waste page and <Badge variant="secondary" className="mx-0.5">auto: payroll</Badge> ({gbp(payrollAuto)}) from the rota × hourly rates. They're read-only and <span className="font-medium">not</span> stored as manual expenses, so P&L (overheads = manual expenses; waste counted separately) never double-counts them.</div>
            </div>

            {/* Trend */}
            <Card className="p-6">
              <CardHeader className="p-0 pb-3"><CardTitle className="flex items-center gap-2 text-base"><TrendingUp className="h-4 w-4 text-brand-cyanText" /> Expenses over time · {meta.label}</CardTitle></CardHeader>
              {trend.length === 0 ? <EmptyState title="No expenses for this period" hint="Logged expenses over time appear here." height={180} /> : <Suspense fallback={<ChartSkeleton height={180} />}><RevenueAreaChart data={trend} xKey="label" interval={range === 'today' ? 1 : 0} height={180} /></Suspense>}
            </Card>

            <div className="grid gap-4 lg:grid-cols-2">
              {/* By category */}
              <Card className="p-6">
                <CardHeader className="p-0 pb-3"><CardTitle className="text-base">By category · biggest first</CardTitle></CardHeader>
                {catRows.length === 0 ? <EmptyState title="No expenses yet" hint="Log an expense to see the breakdown." /> : (
                  <div className="space-y-3">
                    {catRows.map((c) => {
                      const rising = pctChange(c.amount, prevByCat.get(c.category))
                      return (
                        <div key={c.category}>
                          <div className="flex items-center justify-between text-sm">
                            <span className="text-foreground/85">{c.category}{rising != null && rising > 5 && <span className="ml-1.5 text-xs font-semibold text-destructive">▲{Math.round(rising)}%</span>}</span>
                            <span className="font-semibold tabular-nums">{gbp(c.amount)} <span className="text-xs font-normal text-muted-foreground">· {pct((c.amount / grandTotal) * 100, { decimals: 0 })}{revenue ? ` · ${pct((c.amount / revenue) * 100, { decimals: 0 })} rev` : ''}</span></span>
                          </div>
                          <div className="mt-1 h-2 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-brand-cyan/70" style={{ width: `${(c.amount / maxCat) * 100}%` }} /></div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </Card>

              {/* Per-location (all) or recurring templates */}
              {isAll ? (
                <Card className="p-6">
                  <CardHeader className="p-0 pb-3"><CardTitle className="flex items-center gap-2 text-base"><Building2 className="h-4 w-4 text-brand-cyanText" /> By branch</CardTitle></CardHeader>
                  <div className="space-y-2">
                    {activeLocations().filter((l) => l.id !== ALL_LOCATIONS_ID).map((b) => {
                      const amt = expQ.data?.byLocation?.[b.id] || 0
                      return <div key={b.id} className="flex items-center justify-between text-sm"><span className="text-foreground">{b.name}</span><span className="font-semibold tabular-nums">{amt ? gbp(amt) : <span className="text-muted-foreground/50">—</span>}</span></div>
                    })}
                  </div>
                </Card>
              ) : (
                <Card className="p-6">
                  <CardHeader className="p-0 pb-3"><CardTitle className="flex items-center gap-2 text-base"><Repeat className="h-4 w-4 text-brand-cyanText" /> Recurring</CardTitle></CardHeader>
                  {recurringSeries.length === 0 ? <EmptyState title="No recurring expenses" hint="Tick “Recurring” when adding an expense (e.g. rent monthly)." /> : (
                    <div className="space-y-2">
                      {recurringSeries.map((t) => (
                        <div key={t.recurrenceId} className="flex items-center justify-between gap-2 rounded-lg border border-border/60 bg-background/40 px-3 py-2 text-sm">
                          <div><span className="font-medium text-foreground">{t.category}</span> · {t.vendor}<div className="text-xs text-muted-foreground">{gbp(t.amount)} / {t.period} · {t.count} booked{!t.active && ' · stopped'}</div></div>
                          <div className="flex gap-1">{t.active && <Button size="sm" variant="ghost" onClick={() => { db.stopRecurringSeries(t.recurrenceId).then(refetch) }}>Stop</Button>}<button onClick={() => { if (confirm(`Delete all ${t.count} “${t.vendor}” occurrences?`)) db.deleteRecurringSeries(t.recurrenceId).then(refetch) }} className="text-muted-foreground hover:text-destructive"><Trash2 className="h-4 w-4" /></button></div>
                        </div>
                      ))}
                    </div>
                  )}
                </Card>
              )}
            </div>

            {/* Logged list */}
            <Card className="p-6">
              <CardHeader className="p-0 pb-3"><CardTitle className="flex items-center gap-2 text-base"><Receipt className="h-4 w-4 text-brand-cyanText" /> Logged expenses · {meta.label}</CardTitle></CardHeader>
              {listRows.length === 0 ? <EmptyState title="No expenses for this period" hint="Use “Add expense” to log one." /> : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b text-[10px] uppercase tracking-wide text-muted-foreground"><tr><th className="py-2 pr-4 font-semibold">Date</th><th className="py-2 pr-4 font-semibold">Category</th><th className="py-2 pr-4 font-semibold">Payee</th>{isAll && <th className="py-2 pr-4 font-semibold">Branch</th>}<th className="py-2 pr-4 text-right font-semibold">Amount</th><th className="py-2 text-right font-semibold">Actions</th></tr></thead>
                    <tbody className="divide-y divide-border/60">
                      {listRows.map((e) => (
                        <tr key={e.id} className="row-glow">
                          <td className="py-2.5 pr-4 text-muted-foreground">{e.date}</td>
                          <td className="py-2.5 pr-4"><Badge variant={e.recurring ? 'accent' : 'secondary'}>{e.category}</Badge>{e.recurring && <span className="ml-1 text-[10px] text-muted-foreground">recurring</span>}</td>
                          <td className="py-2.5 pr-4 font-medium text-foreground">{e.vendor}{e.note && <div className="text-xs text-muted-foreground">{e.note}</div>}</td>
                          {isAll && <td className="py-2.5 pr-4 text-muted-foreground">{e.location}</td>}
                          <td className="py-2.5 pr-4 text-right font-semibold tabular-nums">{gbp(Number(e.amount))}</td>
                          <td className="py-2.5 text-right"><div className="flex justify-end gap-1">
                            {receipts[e.id] && <a href={receipts[e.id]} target="_blank" rel="noreferrer" className="rounded-md p-1.5 text-muted-foreground hover:text-brand-cyanText" title="Receipt"><Paperclip className="h-3.5 w-3.5" /></a>}
                            <button onClick={() => setModal({ editing: { ...e, amount: String(e.amount) } })} className="rounded-md p-1.5 text-muted-foreground hover:text-brand-cyanText"><Pencil className="h-3.5 w-3.5" /></button>
                            <button onClick={() => { if (confirm('Delete expense?')) { db.deleteExpense(e.id).then(refetch) } }} className="rounded-md p-1.5 text-muted-foreground hover:text-destructive"><Trash2 className="h-3.5 w-3.5" /></button>
                          </div></td>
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

      {modal && <ExpenseModal locationId={locationId} editing={modal.editing} onClose={() => setModal(null)} onSaved={() => { setModal(null); refetch() }} />}
    </div>
  )
}
