import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  Area, AreaChart, ResponsiveContainer, Tooltip, XAxis, YAxis, CartesianGrid, Legend,
} from 'recharts'
import {
  TrendingUp, Users2, Receipt, Wallet, Download, LineChart, Target, Lock, Building2, Flame,
} from 'lucide-react'
import { useApp } from '@/context/AppContext'
import { useCanSee } from '@/hooks/useCanSee'
import { LOCATIONS, activeLocations, ALL_LOCATIONS_ID, locationName } from '@/data/mockData'
import { gbp, pct, cn } from '@/lib/utils'
import { PNL_RANGES, periodRange, previousRange, rangeMeta } from '@/lib/period'
import { useQuery } from '@/hooks/useQuery'
import * as db from '@/lib/db'
import { buildPnL, costDrivers, revenueVsCostsSeries } from '@/lib/pnl'
import { loadTargets, saveTargets, syncTargets, TARGET_FIELDS } from '@/lib/targetsStore'
import { CHART } from '@/config/theme'
import PageHeader from '@/components/layout/PageHeader'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Modal } from '@/components/ui/modal'
import GlowIcon from '@/components/ui/GlowIcon'
import GoToPageLink from '@/components/ui/GoToPageLink'
import EmptyState from '@/components/ui/EmptyState'
import { Skeleton } from '@/components/ui/skeleton'
import RangeTabs from '@/components/dashboard/RangeTabs'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const NONE = () => Promise.resolve({ data: null, error: null })
const favColor = (fav) => (fav == null ? 'text-muted-foreground' : fav ? 'text-success' : 'text-destructive')

function RangeSelect({ range, setRange }) {
  return (
    <div className="inline-flex flex-wrap gap-0.5 rounded-lg border bg-card p-0.5">
      {PNL_RANGES.map((r) => (
        <button key={r.key} onClick={() => setRange(r.key)}
          className={cn('rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
            range === r.key ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground')}>
          {r.label}
        </button>
      ))}
    </div>
  )
}

function HeroMetric({ label, value, target, hint, icon: Icon, goodBelow = true, onClick }) {
  const real = value != null
  const onTarget = real ? (goodBelow ? value <= target : value >= target) : null
  return (
    <Card onClick={onClick} className={cn('group p-6', onClick && 'cursor-pointer')}>
      <div className="flex items-center justify-between">
        <span className="text-sm font-medium text-muted-foreground">{label}</span>
        <GlowIcon icon={Icon} size="sm" tone={real ? (onTarget ? 'success' : 'warning') : 'cyan'} />
      </div>
      <div className={cn('mt-2 text-3xl font-bold tabular-nums', !real && 'text-muted-foreground/60')}>{real ? pct(value) : '—'}</div>
      <div className="mt-1.5 flex items-center justify-between gap-2">
        <span className="text-xs text-muted-foreground">{real ? hint : 'no data for this period'}</span>
        <div className="flex items-center gap-2">
          {real && <Badge variant={onTarget ? 'success' : 'warning'}>target {pct(target, { decimals: 0 })}</Badge>}
          {onClick && <GoToPageLink iconOnly className="opacity-0 transition-opacity duration-200 group-hover:opacity-100" />}
        </div>
      </div>
    </Card>
  )
}

function StatementRow({ row }) {
  const isTotal = row.kind === 'total'
  const isSub = row.kind === 'subtotal'
  return (
    <div className={cn('flex items-center justify-between py-3', (isTotal || isSub) && 'font-semibold', isTotal && 'mt-1 rounded-lg bg-accent/50 px-3 text-base')}>
      <span className={cn(isTotal ? 'text-foreground' : 'text-foreground/90')}>{row.label}</span>
      <div className="flex items-center gap-6">
        <span className={cn('w-28 text-right tabular-nums',
          !row.real ? 'text-muted-foreground/50' : row.cost ? 'text-destructive' : isTotal ? 'text-brand-cyanText' : 'text-foreground')}>
          {!row.real ? '—' : row.cost ? `(${gbp(Math.abs(row.amount))})` : gbp(row.amount)}
        </span>
        <span className="w-16 text-right text-sm tabular-nums text-muted-foreground">{row.pct != null ? pct(Math.abs(row.pct)) : '—'}</span>
      </div>
    </div>
  )
}

// Set-targets modal (director).
function TargetsModal({ locationId, initial, onClose, onSaved }) {
  const [vals, setVals] = useState(() => {
    const v = {}
    TARGET_FIELDS.forEach((f) => { v[f.key] = initial[f.key] ?? '' })
    return v
  })
  return (
    <Modal title={`Set targets · ${locationName(locationId)}`} onClose={onClose}>
      <div className="space-y-3">
        <p className="text-sm text-muted-foreground">Monthly targets for the budget-vs-actual comparison. Leave blank to clear.</p>
        {TARGET_FIELDS.map((f) => (
          <div key={f.key} className="flex items-center justify-between gap-3">
            <label className="text-sm text-foreground">{f.label} <span className="text-muted-foreground">{f.kind === 'percent' ? '(%)' : '(£)'}</span></label>
            <input type="number" min="0" step={f.kind === 'percent' ? '0.1' : '1'} value={vals[f.key]}
              onChange={(e) => setVals((s) => ({ ...s, [f.key]: e.target.value }))}
              className="h-9 w-36 rounded-lg border border-border bg-background px-3 text-right text-sm focus:border-brand-cyan/60 focus:outline-none focus:ring-2 focus:ring-brand-cyan/20" />
          </div>
        ))}
        <div className="flex justify-end gap-2 border-t pt-4">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={() => { saveTargets(locationId, vals); onSaved() }}>Save targets</Button>
        </div>
      </div>
    </Modal>
  )
}

export default function PnL() {
  const { locationId } = useApp()
  const navigate = useNavigate()
  const canViewFinancials = useCanSee('pnl.financials')
  const canSetTargets = useCanSee('staff.wage') // director-level
  const isAll = locationId === ALL_LOCATIONS_ID

  const [range, setRange] = useState('month')
  const [exporting, setExporting] = useState(false)
  const [targetsOpen, setTargetsOpen] = useState(false)
  const [targetsVersion, setTargetsVersion] = useState(0)
  const pageRef = useRef(null)

  const cur = useMemo(() => periodRange(range), [range])
  const meta = rangeMeta(range)
  const isToday = range === 'today'

  const salesQ    = useQuery(() => db.fetchSalesInRange(locationId, cur.startStr, cur.endStr), [locationId, range])
  const expensesQ = useQuery(() => db.fetchExpensesInRange(locationId, cur.startStr, cur.endStr), [locationId, range])
  const wasteQ    = useQuery(() => db.fetchWasteInRange(locationId, cur.startStr, cur.endStr), [locationId, range])
  const snapQ     = useQuery(() => db.fetchDailySnapshot(locationId), [locationId])
  const byLocQ    = useQuery(() => (isAll ? db.fetchSalesByLocationInRange(cur.startStr, cur.endStr) : NONE()), [locationId, range])
  const snapByLocQ = useQuery(() => (isAll ? db.fetchSnapshotsByLocation() : NONE()), [locationId])

  const loading = salesQ.loading || expensesQ.loading || wasteQ.loading || snapQ.loading

  const pnl = useMemo(
    () => buildPnL({ sales: salesQ.data, expenses: expensesQ.data, waste: wasteQ.data, snapshot: snapQ.data, isToday }),
    [salesQ.data, expensesQ.data, wasteQ.data, snapQ.data, isToday],
  )
  const drivers = useMemo(
    () => costDrivers({ ...pnl.totals, revenue: pnl.totals.revenue, expenses: expensesQ.data }),
    [pnl, expensesQ.data],
  )
  const rvc = useMemo(
    () => revenueVsCostsSeries({ salesByDay: salesQ.data?.byDay, expensesByDay: expensesQ.data?.byDay, wasteByDay: wasteQ.data?.byDay, range }),
    [salesQ.data, expensesQ.data, wasteQ.data, range],
  )
  const targets = useMemo(() => loadTargets(locationId), [locationId, targetsVersion])
  // Pull DB targets into the cache on location change, then re-read.
  useEffect(() => { syncTargets(locationId).then(() => setTargetsVersion((v) => v + 1)) }, [locationId])

  const maxDriver = Math.max(1, ...drivers.map((d) => d.amount))
  const rvcHasData = rvc.length >= 2 && rvc.some((r) => r.revenue > 0 || r.costs > 0)

  async function handleDownloadPdf() {
    const node = pageRef.current
    if (!node || exporting) return
    setExporting(true)
    try {
      const d = new Date()
      const date = `${String(d.getDate()).padStart(2, '0')}-${MONTHS[d.getMonth()]}-${d.getFullYear()}`
      const html2canvas = (await import('html2canvas')).default
      const canvas = await html2canvas(node, { backgroundColor: '#ffffff', scale: 2, useCORS: true, logging: false, windowWidth: node.scrollWidth })
      const { jsPDF } = await import('jspdf')
      const pdf = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' })
      const pageW = pdf.internal.pageSize.getWidth()
      const pageH = pdf.internal.pageSize.getHeight()
      pdf.setFillColor(255, 255, 255); pdf.rect(0, 0, pageW, pageH, 'F')
      const headerH = 64
      pdf.setFillColor(29, 1, 77); pdf.rect(0, 0, pageW, headerH, 'F')
      pdf.setFillColor(5, 215, 238); pdf.rect(0, headerH, pageW, 2, 'F')
      pdf.setTextColor(5, 215, 238); pdf.setFont('helvetica', 'bold'); pdf.setFontSize(18)
      pdf.text('NeuroChain Ai', 28, 30)
      pdf.setTextColor(225, 225, 225); pdf.setFont('helvetica', 'normal'); pdf.setFontSize(11)
      pdf.text(`Profit & Loss  ·  ${meta.label}  ·  ${date}`, 28, 48)
      const margin = 24
      const top = headerH + 22
      let drawW = pageW - margin * 2
      let drawH = (canvas.height / canvas.width) * drawW
      // paginate a tall page across multiple PDF pages
      const sliceH = ((pageH - top - margin) / drawW) * canvas.width
      let sy = 0
      let first = true
      while (sy < canvas.height) {
        if (!first) pdf.addPage()
        const slice = document.createElement('canvas')
        slice.width = canvas.width
        slice.height = Math.min(sliceH, canvas.height - sy)
        slice.getContext('2d').drawImage(canvas, 0, sy, canvas.width, slice.height, 0, 0, canvas.width, slice.height)
        const h = (slice.height / slice.width) * drawW
        pdf.addImage(slice.toDataURL('image/png'), 'PNG', margin, first ? top : margin, drawW, h)
        sy += slice.height
        first = false
      }
      pdf.save(`NeuroChain-PnL-${meta.label.replace(/\s+/g, '')}-${date}.pdf`)
    } finally {
      setExporting(false)
    }
  }

  // ---- Staff (no financial access): hard restrict --------------------------
  if (!canViewFinancials) {
    return (
      <div>
        <PageHeader title="Profit &amp; Loss" description="Revenue, costs and margins" />
        <div className="p-5 sm:p-8">
          <EmptyState icon={Lock} title="Restricted" hint="P&L figures are available to managers and directors." />
        </div>
      </div>
    )
  }

  return (
    <div ref={pageRef}>
      <PageHeader title="Profit &amp; Loss" description={`Revenue, costs & margins · ${meta.label}`}>
        {canSetTargets && <Button variant="outline" size="sm" onClick={() => setTargetsOpen(true)}><Target className="h-4 w-4" /> Targets</Button>}
        <Button variant="outline" size="sm" onClick={handleDownloadPdf} disabled={exporting}><Download className="h-4 w-4" /> {exporting ? 'Preparing…' : 'Download PDF'}</Button>
      </PageHeader>

      <div className="space-y-5 p-5 sm:p-8">
        <RangeTabs range={range} setRange={setRange} />

        {/* Margin hero tiles */}
        {loading ? (
          <div className="grid gap-4 sm:grid-cols-3">{Array.from({ length: 3 }).map((_, i) => <Card key={i} className="p-6"><Skeleton className="h-20 w-full" /></Card>)}</div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-3">
            <HeroMetric label="Labour cost %" value={pnl.margins.labourPct} target={25} hint="Wages ÷ revenue · view staff" icon={Users2} onClick={() => navigate('/staff')} />
            <HeroMetric label="Food cost %" value={pnl.margins.foodPct} target={32} hint="COGS ÷ revenue" icon={Receipt} />
            <HeroMetric label="Net profit margin" value={pnl.margins.net} target={20} hint="Net ÷ revenue" icon={TrendingUp} goodBelow={false} />
          </div>
        )}

        {/* Net profit margin trend */}
        <Card>
          <CardHeader className="pb-2"><CardTitle className="flex items-center gap-2 text-base"><LineChart className="h-4 w-4 text-brand-cyanText" /> Net profit margin trend · {meta.label}</CardTitle></CardHeader>
          <CardContent>
            {loading ? <Skeleton className="h-64 w-full" /> : (
              <EmptyState title="No margin trend data yet" hint="A margin-over-time line needs per-period P&L history (daily COGS/labour). It lights up once that's captured; the current margin is in the tiles above." height={240} />
            )}
          </CardContent>
        </Card>

        {/* P&L statement */}
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-base">P&amp;L statement · {meta.label}</CardTitle></CardHeader>
          <CardContent>
            {loading ? <Skeleton className="h-64 w-full" /> : !pnl.anyData ? (
              <EmptyState title="No data for this period yet" hint="Revenue, costs and margins appear here once orders and expenses are recorded for the selected range." />
            ) : (
              <>
                <div className="divide-y">{pnl.rows.map((row) => <StatementRow key={row.label} row={row} />)}</div>
                <p className="mt-4 text-xs text-muted-foreground">
                  Figures are net of VAT. Revenue &amp; overheads are computed from real orders + logged expenses for the range.
                  {!isToday && ' COGS and labour currently come from the daily snapshot (today only), so they show “—” for other ranges until daily P&L history is captured.'}
                </p>
              </>
            )}
          </CardContent>
        </Card>

        {/* Revenue vs costs over time */}
        <Card>
          <CardHeader className="pb-2"><CardTitle className="flex items-center gap-2 text-base"><TrendingUp className="h-4 w-4 text-brand-cyanText" /> Revenue vs costs over time</CardTitle></CardHeader>
          <CardContent>
            {loading ? <Skeleton className="h-64 w-full" /> : !rvcHasData ? (
              <EmptyState title="No data for this period yet" hint="Revenue vs costs plots once there are at least two periods of real order + expense data." height={240} />
            ) : (
              <>
                <ResponsiveContainer width="100%" height={260}>
                  <AreaChart data={rvc} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                    <defs>
                      <linearGradient id="revFill2" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={CHART.cyan} stopOpacity={0.35} /><stop offset="100%" stopColor={CHART.cyan} stopOpacity={0} /></linearGradient>
                      <linearGradient id="costFill2" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#F59E0B" stopOpacity={0.3} /><stop offset="100%" stopColor="#F59E0B" stopOpacity={0} /></linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={CHART.grid} />
                    <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: CHART.axis }} minTickGap={12} />
                    <YAxis tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: CHART.axis }} tickFormatter={(v) => `£${v}`} />
                    <Tooltip formatter={(v, n) => [gbp(v), n === 'revenue' ? 'Revenue' : 'Costs']} />
                    <Legend formatter={(v) => (v === 'revenue' ? 'Revenue' : 'Known costs')} />
                    <Area type="monotone" dataKey="revenue" stroke={CHART.cyan} strokeWidth={2.5} fill="url(#revFill2)" />
                    <Area type="monotone" dataKey="costs" stroke="#F59E0B" strokeWidth={2.5} fill="url(#costFill2)" />
                  </AreaChart>
                </ResponsiveContainer>
                <p className="mt-2 text-xs text-muted-foreground">Costs shown are logged overheads + waste (real, dated). COGS &amp; labour join the cost line once daily P&L history exists.</p>
              </>
            )}
          </CardContent>
        </Card>

        {/* Biggest cost drivers */}
        <Card className="p-6">
          <CardHeader className="p-0 pb-3"><CardTitle className="flex items-center gap-2 text-base"><Flame className="h-4 w-4 text-brand-cyanText" /> Biggest cost drivers · what's eating profit</CardTitle></CardHeader>
          {loading ? <Skeleton className="h-32 w-full" /> : drivers.length === 0 ? (
            <EmptyState title="No costs recorded yet" hint="Labour, COGS, rent, packaging and waste rank here once the data exists for the range." />
          ) : (
            <div className="space-y-2.5">
              {drivers.map((d) => (
                <div key={d.label} className="flex items-center gap-3">
                  <span className="w-40 shrink-0 truncate text-sm text-foreground" title={d.label}>{d.label}</span>
                  <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-brand-cyan" style={{ width: `${(d.amount / maxDriver) * 100}%` }} /></div>
                  <span className="w-24 shrink-0 text-right text-sm font-semibold tabular-nums text-foreground">{gbp(d.amount)}</span>
                  <span className="w-14 shrink-0 text-right text-xs tabular-nums text-muted-foreground">{d.pct != null ? pct(d.pct) : '—'}</span>
                </div>
              ))}
            </div>
          )}
        </Card>

        {/* Budget vs actual */}
        <Card className="p-6">
          <CardHeader className="flex-row items-center justify-between space-y-0 p-0 pb-3">
            <CardTitle className="flex items-center gap-2 text-base"><Target className="h-4 w-4 text-brand-cyanText" /> Budget vs actual · {meta.label}</CardTitle>
            {canSetTargets && <Button size="sm" variant="ghost" onClick={() => setTargetsOpen(true)}>Set targets</Button>}
          </CardHeader>
          {Object.keys(targets).length === 0 ? (
            <EmptyState title="No targets set" hint={canSetTargets ? 'Use “Set targets” to add revenue / margin / cost budgets and track actual vs target.' : 'A director can set P&L targets to compare against.'} />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead><tr className="border-b text-[10px] uppercase tracking-wide text-muted-foreground">
                  <th className="py-2 pr-4 font-semibold">Metric</th><th className="py-2 pr-4 text-right font-semibold">Target</th>
                  <th className="py-2 pr-4 text-right font-semibold">Actual</th><th className="py-2 text-right font-semibold">vs target</th></tr></thead>
                <tbody>
                  {TARGET_FIELDS.filter((f) => targets[f.key] != null).map((f) => {
                    const target = targets[f.key]
                    const actual = f.key === 'netMarginPct' ? pnl.margins.net : pnl.totals[f.key]
                    const hasActual = actual != null
                    const fmt = (v) => (f.kind === 'percent' ? pct(v) : gbp(v))
                    const under = hasActual ? actual < target : null
                    const fav = under == null ? null : (f.favourableWhenUnder ? under : !under)
                    const delta = hasActual ? actual - target : null
                    return (
                      <tr key={f.key} className="row-glow border-b last:border-0">
                        <td className="py-2.5 pr-4 font-medium text-foreground">{f.label}</td>
                        <td className="py-2.5 pr-4 text-right tabular-nums text-muted-foreground">{fmt(target)}</td>
                        <td className="py-2.5 pr-4 text-right tabular-nums text-foreground">{hasActual ? fmt(actual) : '—'}</td>
                        <td className={cn('py-2.5 text-right tabular-nums font-semibold', favColor(fav))}>{delta == null ? '—' : `${delta >= 0 ? '+' : ''}${fmt(delta)}`}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        {/* Location comparison (All locations) */}
        {isAll && (
          <Card className="p-6">
            <CardHeader className="p-0 pb-3"><CardTitle className="flex items-center gap-2 text-base"><Building2 className="h-4 w-4 text-brand-cyanText" /> Branch P&amp;L comparison · {meta.label}</CardTitle></CardHeader>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead><tr className="border-b text-[10px] uppercase tracking-wide text-muted-foreground">
                  <th className="py-2 pr-4 font-semibold">Branch</th><th className="py-2 pr-4 text-right font-semibold">Revenue</th>
                  <th className="py-2 pr-4 text-right font-semibold">Overheads</th><th className="py-2 pr-4 text-right font-semibold">Waste</th>
                  <th className="py-2 text-right font-semibold">Labour*</th></tr></thead>
                <tbody>
                  {activeLocations().filter((l) => l.id !== ALL_LOCATIONS_ID).map((b) => {
                    const revB = byLocQ.data?.[b.id]?.revenue
                    const ohB = expensesQ.data?.byLocation?.[b.id]
                    const wB = wasteQ.data?.byLocation?.[b.id]
                    const labB = snapByLocQ.data?.[b.id]?.labour
                    const has = revB != null || ohB != null || wB != null
                    const dash = <span className="text-muted-foreground/50">—</span>
                    return (
                      <tr key={b.id} className="row-glow border-b last:border-0">
                        <td className="py-2.5 pr-4 font-medium text-foreground">{b.name}{!has && <span className="ml-1.5 text-xs font-normal text-muted-foreground/70">no data yet</span>}</td>
                        <td className="py-2.5 pr-4 text-right tabular-nums text-foreground">{revB ? gbp(revB) : dash}</td>
                        <td className="py-2.5 pr-4 text-right tabular-nums text-foreground">{ohB ? gbp(ohB) : dash}</td>
                        <td className="py-2.5 pr-4 text-right tabular-nums text-foreground">{wB ? gbp(wB) : dash}</td>
                        <td className="py-2.5 text-right tabular-nums text-muted-foreground">{canSetTargets && labB != null && isToday ? gbp(labB) : dash}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <p className="mt-2 text-[11px] text-muted-foreground">*Labour is today's snapshot per branch (director-only); gross/net per branch need daily P&L history.</p>
          </Card>
        )}

        {/* Overheads breakdown → Expenses */}
        <Card onClick={() => navigate('/expenses')} className="group cursor-pointer p-6">
          <CardHeader className="flex-row items-center justify-between space-y-0 p-0 pb-2">
            <CardTitle className="flex items-center gap-2 text-base"><Wallet className="h-4 w-4 text-brand-cyanText" /> Overheads breakdown</CardTitle>
            <Link to="/expenses" onClick={(e) => e.stopPropagation()} className="group inline-flex hover:underline"><GoToPageLink label="Manage expenses" className="text-sm font-medium" /></Link>
          </CardHeader>
          {loading ? <Skeleton className="h-32 w-full" /> : !(expensesQ.data?.byCategory?.length) ? (
            <EmptyState title="No expenses logged for this period" hint="Rent, utilities, packaging and other overheads appear here from logged expenses." />
          ) : (
            <div className="grid gap-x-8 gap-y-2.5 sm:grid-cols-2">
              {expensesQ.data.byCategory.map((c) => {
                const maxCat = Math.max(1, ...expensesQ.data.byCategory.map((x) => x.amount))
                return (
                  <div key={c.category}>
                    <div className="flex items-center justify-between text-sm"><span className="text-foreground/85">{c.category}</span><span className="font-semibold tabular-nums">{gbp(c.amount)}</span></div>
                    <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-brand-cyan/70" style={{ width: `${(c.amount / maxCat) * 100}%` }} /></div>
                  </div>
                )
              })}
            </div>
          )}
        </Card>
      </div>

      {targetsOpen && (
        <TargetsModal locationId={locationId} initial={targets}
          onClose={() => setTargetsOpen(false)}
          onSaved={() => { setTargetsOpen(false); setTargetsVersion((v) => v + 1) }} />
      )}
    </div>
  )
}
