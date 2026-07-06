import { lazy, Suspense, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  PoundSterling, ShoppingBag, Users2, Receipt, TrendingUp, Wallet, Trophy, AlertCircle,
  Building2,
} from 'lucide-react'
import { useApp } from '@/context/AppContext'
import { useCanSee } from '@/hooks/useCanSee'
import { locationName, TODAY_LABEL, LOCATIONS, activeLocations, ALL_LOCATIONS_ID } from '@/data/mockData'
import { gbp, pct, cn } from '@/lib/utils'
import { periodRange, previousRange, rangeMeta, pctChange } from '@/lib/period'
import * as db from '@/lib/db'
import { useQuery } from '@/hooks/useQuery'
import { useRealtime } from '@/hooks/useRealtime'
import PageHeader from '@/components/layout/PageHeader'
import KpiCard from '@/components/dashboard/KpiCard'
import RangeTabs from '@/components/dashboard/RangeTabs'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import GlowIcon from '@/components/ui/GlowIcon'
import GoToPageLink from '@/components/ui/GoToPageLink'
import EmptyState from '@/components/ui/EmptyState'
import ChartSkeleton from '@/components/charts/ChartSkeleton'

const RevenueAreaChart = lazy(() => import('@/components/charts/RevenueAreaChart'))

function MetricGauge({ label, value, target, hint, goodBelow = true }) {
  const onTarget = goodBelow ? value <= target : value >= target
  const width = Math.min(100, (value / (target * 1.8)) * 100)
  return (
    <div>
      <div className="flex items-baseline justify-between">
        <span className="text-sm font-medium text-muted-foreground">{label}</span>
        <span className="text-lg font-bold tabular-nums text-foreground">{pct(value)}</span>
      </div>
      <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-muted">
        <div
          className={cn('h-full rounded-full transition-all', onTarget ? 'bg-success' : 'bg-warning')}
          style={{ width: `${width}%` }}
        />
      </div>
      <div className="mt-1.5 flex items-center justify-between">
        <span className="text-xs text-muted-foreground">{hint}</span>
        <Badge variant={onTarget ? 'success' : 'warning'}>
          {onTarget ? 'On target' : 'Watch'} · target {pct(target, { decimals: 0 })}
        </Badge>
      </div>
    </div>
  )
}

function ErrorState({ message }) {
  return (
    <div className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">
      <AlertCircle className="h-4 w-4 shrink-0" />
      {message}
    </div>
  )
}

// Re-bucket the range's REAL order data for the revenue chart. Today → hourly
// (intraday table); Week → by weekday; Month → by day; Quarter/Year/3M/6M/1Y →
// by month; All → by year. Uses the shared period buckets so it lines up with
// P&L / Analytics. Returns { series, title, subtitle, orders, hasData }.
function buildRevenueChart(range, sales, hourly, meta) {
  const title =
    range === 'today' ? 'Revenue through the day'
    : range === 'week' ? 'Revenue this week'
    : range === 'month' ? 'Revenue this month'
    : range === 'quarter' ? 'Revenue this quarter'
    : range === 'year' ? 'Revenue this year'
    : `Revenue · ${meta.label}`

  let series = []
  if (range === 'today') {
    series = (hourly || []).map((h) => ({ label: h.hour, revenue: h.revenue, orders: h.orders }))
  } else {
    const mode = range === 'week' ? 'dow' : range === 'month' ? 'dom' : range === 'all' ? 'year' : 'month'
    const map = new Map()
    ;(sales?.byDay || []).forEach((r) => {
      const d = new Date(`${r.date}T00:00:00`)
      const key =
        mode === 'dow' ? d.toLocaleDateString('en-GB', { weekday: 'short' })
        : mode === 'dom' ? d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
        : mode === 'year' ? String(d.getFullYear())
        : d.toLocaleDateString('en-GB', { month: 'short' })
      const cur = map.get(key) || { label: key, revenue: 0, orders: 0, _sort: r.date }
      cur.revenue += r.revenue
      cur.orders += r.orders
      if (r.date < cur._sort) cur._sort = r.date
      map.set(key, cur)
    })
    series = [...map.values()].sort((a, b) => (a._sort < b._sort ? -1 : 1))
  }

  const hasData = series.some((p) => p.revenue > 0)
  const peak = hasData ? series.reduce((a, b) => (b.revenue > a.revenue ? b : a)) : null
  return {
    series,
    title,
    subtitle: peak ? `peak ${peak.label} (${gbp(peak.revenue)})` : null,
    orders: series.reduce((sum, p) => sum + (p.orders || 0), 0),
    hasData,
  }
}

// Side-by-side per-branch metrics for the "All locations" view. Revenue /
// Orders / Avg order / Waste are real from the orders + waste_log tables;
// Labour is today's snapshot per branch (director-gated).
function BranchComparison({ sales, waste, snaps, canSeeWage, rangeLabel, loading }) {
  const branches = activeLocations().filter((l) => l.id !== ALL_LOCATIONS_ID)
  return (
    <Card className="p-6">
      <div className="flex items-center gap-2">
        <GlowIcon icon={Building2} size="sm" />
        <div>
          <h2 className="text-base font-bold text-foreground">Branch comparison</h2>
          <p className="text-xs text-muted-foreground">Per-site key metrics · {rangeLabel}</p>
        </div>
      </div>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b text-[10px] uppercase tracking-wide text-muted-foreground">
              <th className="py-2 pr-4 font-semibold">Branch</th>
              <th className="py-2 pr-4 text-right font-semibold">Revenue</th>
              <th className="py-2 pr-4 text-right font-semibold">Orders</th>
              <th className="py-2 pr-4 text-right font-semibold">Avg order</th>
              <th className="py-2 pr-4 text-right font-semibold">Waste</th>
              {canSeeWage && <th className="py-2 text-right font-semibold">Labour*</th>}
            </tr>
          </thead>
          <tbody>
            {loading ? Array.from({ length: 3 }).map((_, i) => (
              <tr key={i} className="border-b last:border-0"><td colSpan={canSeeWage ? 6 : 5} className="py-2.5"><Skeleton className="h-5 w-full" /></td></tr>
            )) : branches.map((b) => {
              const sd = sales?.[b.id]
              const revB = sd?.revenue ?? 0
              const ordB = sd?.orders ?? 0
              const wasteB = waste?.[b.id] ?? 0
              const labourB = snaps?.[b.id]?.labour
              const hasData = ordB > 0
              const dash = <span className="text-muted-foreground/50">—</span>
              return (
                <tr key={b.id} className="row-glow border-b last:border-0">
                  <td className="py-2.5 pr-4 font-medium text-foreground">
                    {b.name}
                    {!hasData && <span className="ml-1.5 text-xs font-normal text-muted-foreground/70">no sales yet</span>}
                  </td>
                  <td className="py-2.5 pr-4 text-right tabular-nums text-foreground">{hasData ? gbp(revB) : dash}</td>
                  <td className="py-2.5 pr-4 text-right tabular-nums text-foreground">{hasData ? ordB : dash}</td>
                  <td className="py-2.5 pr-4 text-right tabular-nums text-foreground">{hasData ? gbp(revB / ordB, { decimals: 2 }) : dash}</td>
                  <td className="py-2.5 pr-4 text-right tabular-nums text-foreground">{wasteB > 0 ? gbp(wasteB) : dash}</td>
                  {canSeeWage && <td className="py-2.5 text-right tabular-nums text-muted-foreground">{labourB != null ? gbp(labourB) : dash}</td>}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {canSeeWage && <p className="mt-2 text-[11px] text-muted-foreground">*Labour is today's snapshot per branch — no historical series stored yet.</p>}
    </Card>
  )
}

const NONE = () => Promise.resolve({ data: null, error: null })

export default function Dashboard() {
  const { locationId } = useApp()
  const navigate = useNavigate()
  const canSeeFinancials = useCanSee('pnl.financials')  // Labour cost tile (manager+)
  const canSeeWage = useCanSee('staff.wage')            // per-branch labour column (director)
  const isAll = locationId === ALL_LOCATIONS_ID

  const [range, setRange] = useState('today')
  const cur  = useMemo(() => periodRange(range), [range])
  const prev = useMemo(() => previousRange(range), [range])
  const meta = rangeMeta(range)
  const isToday = range === 'today'

  // Shared affordance for clickable tiles: pointer cursor + subtle hover lift.
  const clickable = (path) => ({
    role: 'button',
    tabIndex: 0,
    onClick: () => navigate(path),
    className: cn('cursor-pointer rounded-lg'),
  })

  // Real, range-windowed data from the orders / waste tables.
  const salesQ = useQuery(() => db.fetchSalesInRange(locationId, cur.startStr, cur.endStr), [locationId, range], `dash:sales:${locationId}:${range}`)
  const prevQ  = useQuery(() => prev ? db.fetchSalesInRange(locationId, prev.startStr, prev.endStr) : NONE(), [locationId, range])
  const wasteQ = useQuery(() => db.fetchWasteInRange(locationId, cur.startStr, cur.endStr), [locationId, range])
  const byLocQ = useQuery(() => isAll ? db.fetchSalesByLocationInRange(cur.startStr, cur.endStr) : NONE(), [locationId, range])
  const snapByLocQ = useQuery(() => isAll ? db.fetchSnapshotsByLocation() : NONE(), [locationId])

  // Today's P&L snapshot — the ONLY source for cost metrics (no historical
  // cost series exists), and the intraday chart / margins.
  const snap   = useQuery(() => db.fetchDailySnapshot(locationId), [locationId], `dash:snap:${locationId}`)
  const hourly = useQuery(() => db.fetchHourlyRevenue(locationId), [locationId], `dash:hourly:${locationId}`)
  const sellers= useQuery(() => db.fetchBestSellers(locationId),   [locationId], `dash:sellers:${locationId}`)

  // Live KPIs: refresh the tiles/charts when orders or daily figures change.
  useRealtime(['orders', 'daily_snapshots'], () => {
    [salesQ, prevQ, wasteQ, byLocQ, snapByLocQ, snap, hourly, sellers].forEach((Q) => Q.refetch && Q.refetch())
  })

  const kpis    = snap.data
  const revenue = hourly.data || []
  const sellers_ = sellers.data || []

  const metrics = useMemo(() => {
    if (!kpis) return null
    return {
      labourPct:    kpis.revenue ? (kpis.labour  / kpis.revenue) * 100 : 0,
      foodCostPct:  kpis.revenue ? (kpis.cogs    / kpis.revenue) * 100 : 0,
      netMarginPct: kpis.revenue ? (kpis.netProfit/ kpis.revenue) * 100 : 0,
    }
  }, [kpis])

  const maxSellerRev = Math.max(...sellers_.map((s) => s.revenue), 1)

  // ---- Range-aware tile figures (REAL only; empty state when absent) ----------
  const sales = salesQ.data
  const prevSales = prevQ.data
  const salesReal = !!sales?.hasData
  const rev = sales?.revenue ?? 0
  const ord = sales?.orders ?? 0
  const aov = sales?.aov ?? 0
  const revTrend = pctChange(rev, prevSales?.revenue)
  const ordTrend = pctChange(ord, prevSales?.orders)
  const aovTrend = pctChange(aov, prevSales?.aov)
  const revSpark = (sales?.byDay || []).map((d) => d.revenue)
  const ordSpark = (sales?.byDay || []).map((d) => d.orders)
  const compareLabel = meta.compare || ''

  // Cost metrics only exist in today's snapshot — real for Today only; no
  // fabricated estimate for other ranges, they show an empty state instead.
  const s = snap.data
  const costReal = isToday && !!s

  // Revenue chart, re-bucketed to the selected range (real order data only).
  const chart = useMemo(() => buildRevenueChart(range, sales, revenue, meta), [range, sales, revenue, meta])

  const loading = salesQ.loading || snap.loading || hourly.loading || sellers.loading
  const error   = salesQ.error   || snap.error   || hourly.error   || sellers.error

  return (
    <div>
      <PageHeader title="Dashboard" description={`Trading overview · ${meta.label}`}>
        <RangeTabs range={range} setRange={setRange} />
      </PageHeader>

      <div className="space-y-5 p-5 sm:p-8">
        {error && <ErrorState message={error} />}

        {/* Range-aware KPI strip */}
        <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-7">
          {loading ? Array.from({ length: 7 }).map((_, i) => (
            <Card key={i} className="p-6"><Skeleton className="h-20 w-full" /></Card>
          )) : (<>
            <div {...clickable('/analytics')}>
              <KpiCard label="Revenue" value={gbp(rev)} icon={PoundSterling} highlight navigates empty={!salesReal}
                trend={revTrend} favourable={revTrend != null && revTrend > 0} comparison={compareLabel} sparkline={revSpark} />
            </div>
            <div {...clickable('/orders')}>
              <KpiCard label="Orders" value={String(ord)} icon={ShoppingBag} navigates empty={!salesReal}
                trend={ordTrend} favourable={ordTrend != null && ordTrend > 0} comparison={compareLabel} sparkline={ordSpark} />
            </div>
            <div {...clickable('/orders')}>
              <KpiCard label="Avg order value" value={gbp(aov, { decimals: 2 })} icon={Receipt} navigates empty={!salesReal}
                trend={aovTrend} favourable={aovTrend != null && aovTrend > 0} comparison={compareLabel} />
            </div>
            <div {...clickable('/analytics')}>
              <KpiCard label="COGS" value={gbp(s?.cogs ?? 0)} icon={Receipt} navigates empty={!costReal}
                trend={costReal ? (s?.cogs_delta ?? null) : null} favourable={(s?.cogs_delta ?? 0) < 0} comparison="vs prior day" />
            </div>
            <div {...clickable('/staff')}>
              <KpiCard label="Labour" value={gbp(s?.labour ?? 0)} icon={Users2} navigates gated={!canSeeFinancials} empty={!costReal}
                trend={costReal ? (s?.labour_delta ?? null) : null} favourable={(s?.labour_delta ?? 0) < 0} comparison="vs prior day" />
            </div>
            <div {...clickable('/analytics')}>
              <KpiCard label="Net profit" value={gbp(s?.netProfit ?? 0)} icon={TrendingUp} highlight navigates empty={!costReal}
                trend={costReal ? (s?.net_profit_delta ?? null) : null} favourable={(s?.net_profit_delta ?? 0) > 0} comparison="vs prior day" />
            </div>
            <div {...clickable('/expenses')}>
              <KpiCard label="Overheads" value={gbp(s?.overheads ?? 0)} icon={Wallet} navigates empty={!costReal}
                trend={costReal ? (s?.overheads_delta ?? null) : null} favourable={(s?.overheads_delta ?? 0) < 0} comparison="vs prior day" />
            </div>
          </>)}
        </div>

        {/* Featured margins + revenue chart */}
        <div className="grid gap-4 lg:grid-cols-3">
          <Card {...clickable('/expenses')} className={cn('group lg:col-span-1', clickable('/expenses').className)}>
            <CardHeader className="flex-row items-center justify-between space-y-0 pb-3">
              <CardTitle className="text-base">Key margins</CardTitle>
              <GoToPageLink />
            </CardHeader>
            <CardContent className="space-y-5">
              {loading ? <Skeleton className="h-40 w-full" /> : metrics ? (<>
                <MetricGauge label="Labour cost % of revenue" value={metrics.labourPct} target={25} hint="Wages ÷ sales" />
                <MetricGauge label="Food cost % of revenue" value={metrics.foodCostPct} target={32} hint="COGS ÷ sales" />
                <MetricGauge label="Net profit margin" value={metrics.netMarginPct} target={20} hint="Net ÷ sales" goodBelow={false} />
              </>) : (
                <EmptyState title="No margin data yet" hint="Margins appear once today's P&L snapshot is recorded." />
              )}
            </CardContent>
          </Card>

          <Card className="lg:col-span-2">
            <CardHeader className="flex-row items-center justify-between space-y-0 pb-2">
              <div>
                <CardTitle className="text-base">{chart.title}</CardTitle>
                <p className="mt-0.5 text-sm text-muted-foreground">
                  {locationName(locationId)}{chart.subtitle ? ` · ${chart.subtitle}` : ''}
                </p>
              </div>
              {chart.hasData && (
                <Badge variant="accent" className="gap-1">
                  <ShoppingBag className="h-3 w-3" /> {chart.orders} orders
                </Badge>
              )}
            </CardHeader>
            <CardContent className="pt-2">
              {loading ? <ChartSkeleton height={240} /> : chart.hasData ? (
                <Suspense fallback={<ChartSkeleton height={240} />}>
                  <RevenueAreaChart data={chart.series} xKey="label" interval={range === 'today' ? 1 : 0} />
                </Suspense>
              ) : (
                <EmptyState title="No sales data for this period yet" hint="This chart populates from real orders once they're recorded for the selected range." height={240} />
              )}
            </CardContent>
          </Card>
        </div>

        {/* Branch comparison (All locations only) */}
        {isAll && (
          <BranchComparison
            sales={byLocQ.data}
            waste={wasteQ.data?.byLocation}
            snaps={snapByLocQ.data}
            canSeeWage={canSeeWage}
            rangeLabel={meta.label}
            loading={byLocQ.loading || wasteQ.loading}
          />
        )}

        {/* Best sellers */}
        <div className="grid gap-4">
          <Card {...clickable('/recipes')} className={cn('group', clickable('/recipes').className)}>
            <CardHeader className="flex-row items-center justify-between space-y-0 pb-3">
              <CardTitle className="text-base">Best sellers today</CardTitle>
              <div className="flex items-center gap-2">
                <Trophy className="h-4 w-4 text-amber-500" />
                <GoToPageLink />
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              {loading
                ? Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-10 w-full" />)
                : sellers_.length === 0
                ? <EmptyState title="No sales recorded yet" hint="Top-selling items appear here once orders come in." />
                : sellers_.map((s, i) => (
                <div key={s.name} className="flex items-center gap-3">
                  <span className={cn(
                    'flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-xs font-bold',
                    i === 0 ? 'bg-amber-100 text-amber-700' : 'bg-muted text-muted-foreground',
                  )}>
                    {i + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-medium text-foreground">{s.name}</span>
                      <span className="shrink-0 text-sm font-semibold tabular-nums text-foreground">{gbp(s.revenue)}</span>
                    </div>
                    <div className="mt-1 flex items-center gap-2">
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                        <div className="h-full rounded-full bg-primary/70" style={{ width: `${(s.revenue / maxSellerRev) * 100}%` }} />
                      </div>
                      <span className="w-14 shrink-0 text-right text-xs text-muted-foreground">{s.qty} sold</span>
                    </div>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  )
}
