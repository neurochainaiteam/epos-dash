import { lazy, Suspense, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Download, Wallet, TrendingUp, TrendingDown, ShoppingBag, PoundSterling, Percent,
  Flame, Trophy, Lightbulb, Store, ShoppingBasket, AlertTriangle, Building2, Lock, Megaphone,
} from 'lucide-react'
import { useApp } from '@/context/AppContext'
import { useCanSee } from '@/hooks/useCanSee'
import { LOCATIONS, activeLocations, ALL_LOCATIONS_ID, locationName } from '@/data/mockData'
import { gbp, pct, cn } from '@/lib/utils'
import { periodRange, previousRange, rangeMeta, pctChange } from '@/lib/period'
import { useQuery } from '@/hooks/useQuery'
import * as db from '@/lib/db'
import { buildPnL, costDrivers } from '@/lib/pnl'
import { loadOrders } from '@/lib/ordersStore'
import { summarise, bestSellers, channelSplit, basketPairs, peakTimes, ordersInRange } from '@/lib/orderAnalytics'
import { recipeEconomics } from '@/lib/recipeCosting'
import { loadCampaigns, campaignStats } from '@/lib/campaignsStore'
import PageHeader from '@/components/layout/PageHeader'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import GlowIcon from '@/components/ui/GlowIcon'
import GoToPageLink from '@/components/ui/GoToPageLink'
import EmptyState from '@/components/ui/EmptyState'
import RangeTabs from '@/components/dashboard/RangeTabs'
import ChartSkeleton from '@/components/charts/ChartSkeleton'

const RevenueAreaChart = lazy(() => import('@/components/charts/RevenueAreaChart'))
const NONE = () => Promise.resolve({ data: null, error: null })

// Trend delta coloured by favourability (not just direction).
function Delta({ value, goodWhenUp = true }) {
  if (value == null) return <span className="text-xs text-muted-foreground">no prior data</span>
  const up = value > 0
  const fav = goodWhenUp ? up : !up
  return <span className={cn('inline-flex items-center gap-0.5 text-xs font-semibold tabular-nums whitespace-nowrap', fav ? 'text-success' : 'text-destructive')}>{up ? '▲' : '▼'}{Math.abs(value).toFixed(1)}%</span>
}

function Hero({ label, value, delta, goodWhenUp = true, empty }) {
  return (
    <div className="rounded-xl border border-border/60 bg-background/40 p-4">
      <div className="text-xs font-medium text-muted-foreground">{label}</div>
      <div className={cn('mt-1 text-2xl font-bold tabular-nums', empty && 'text-muted-foreground/60')}>{empty ? '—' : value}</div>
      {!empty && <div className="mt-1"><Delta value={delta} goodWhenUp={goodWhenUp} /> <span className="text-[11px] text-muted-foreground">vs prev</span></div>}
    </div>
  )
}

function Bars({ rows, labelKey, valueKey, fmt, max }) {
  const m = max || Math.max(1, ...rows.map((r) => r[valueKey]))
  return (
    <div className="space-y-2.5">
      {rows.map((r) => (
        <div key={r[labelKey]} className="flex items-center gap-3">
          <span className="w-40 shrink-0 truncate text-sm text-foreground" title={r[labelKey]}>{r[labelKey]}</span>
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-brand-cyan/70" style={{ width: `${(r[valueKey] / m) * 100}%` }} /></div>
          <span className="w-20 shrink-0 text-right text-sm font-semibold tabular-nums">{fmt(r[valueKey], r)}</span>
        </div>
      ))}
    </div>
  )
}

const Section = ({ icon: Icon, title, right, children }) => (
  <Card className="p-6">
    <CardHeader className="flex-row items-center justify-between space-y-0 p-0 pb-3">
      <CardTitle className="flex items-center gap-2 text-base"><Icon className="h-4 w-4 text-brand-cyanText" /> {title}</CardTitle>
      {right}
    </CardHeader>
    {children}
  </Card>
)

export default function Analytics() {
  const { locationId } = useApp()
  const navigate = useNavigate()
  const canView = useCanSee('analytics.view')
  const canSeeFin = useCanSee('pnl.financials')
  const isAll = locationId === ALL_LOCATIONS_ID
  const [range, setRange] = useState('month')
  const [exporting, setExporting] = useState(false)
  const pageRef = useRef(null)
  const meta = rangeMeta(range)
  const isToday = range === 'today'
  const cur = useMemo(() => periodRange(range), [range])
  const prev = useMemo(() => previousRange(range), [range])

  const salesQ = useQuery(() => db.fetchSalesInRange(locationId, cur.startStr, cur.endStr), [locationId, range])
  const prevSalesQ = useQuery(() => (prev ? db.fetchSalesInRange(locationId, prev.startStr, prev.endStr) : NONE()), [locationId, range])
  const expensesQ = useQuery(() => db.fetchExpensesInRange(locationId, cur.startStr, cur.endStr), [locationId, range])
  const wasteQ = useQuery(() => db.fetchWasteInRange(locationId, cur.startStr, cur.endStr), [locationId, range])
  const prevWasteQ = useQuery(() => (prev ? db.fetchWasteInRange(locationId, prev.startStr, prev.endStr) : NONE()), [locationId, range])
  const snapQ = useQuery(() => db.fetchDailySnapshot(locationId), [locationId])
  const recipesQ = useQuery(() => db.fetchRecipes(locationId), [locationId])
  const invQ = useQuery(() => db.fetchInventory(locationId), [locationId])
  const byLocQ = useQuery(() => (isAll ? db.fetchSalesByLocationInRange(cur.startStr, cur.endStr) : NONE()), [locationId, range])

  const loading = salesQ.loading || expensesQ.loading || wasteQ.loading

  const pnl = useMemo(() => buildPnL({ sales: salesQ.data, expenses: expensesQ.data, waste: wasteQ.data, snapshot: snapQ.data, isToday }), [salesQ.data, expensesQ.data, wasteQ.data, snapQ.data, isToday])
  const drivers = useMemo(() => costDrivers({ ...pnl.totals, revenue: pnl.totals.revenue, expenses: expensesQ.data }), [pnl, expensesQ.data])

  // Captured orders (line-item detail) — powers order + menu + promo blocks.
  const orders = useMemo(() => ordersInRange(loadOrders().filter((o) => locationId === 'all' || o.locationId === locationId), cur), [locationId, range])
  const oSum = useMemo(() => summarise(orders), [orders])
  const channels = useMemo(() => channelSplit(orders), [orders])
  const pairs = useMemo(() => basketPairs(orders), [orders])
  const peaks = useMemo(() => peakTimes(orders), [orders])
  const sellers = useMemo(() => bestSellers(orders, { by: 'qty', limit: 100 }), [orders])

  // Menu insight — economics per recipe (live), joined to sales volume.
  const menu = useMemo(() => {
    const inv = invQ.data || []
    const qtyBy = new Map(sellers.map((s) => [s.name.toLowerCase(), s.qty]))
    return (recipesQ.data || []).map((r) => ({ dish: r.dish, ...recipeEconomics(r, inv), qty: qtyBy.get(r.dish.toLowerCase()) || 0 })).filter((m) => m.margin != null)
  }, [recipesQ.data, invQ.data, sellers])
  const hasVol = menu.some((m) => m.qty > 0)
  const mostProfitable = [...menu].sort((a, b) => (b.profit || 0) - (a.profit || 0)).slice(0, 5)
  const underrated = [...menu].filter((m) => m.margin >= 60 && (!hasVol || m.qty <= 1)).sort((a, b) => b.margin - a.margin).slice(0, 5)

  const campaigns = useMemo(() => loadCampaigns(locationId), [locationId])
  const promoRows = campaigns.map((c) => ({ c, s: campaignStats(c, loadOrders()) })).filter((x) => x.s.hasData)

  // Comparison deltas
  const revDelta = pctChange(salesQ.data?.revenue, prevSalesQ.data?.revenue)
  const ordDelta = pctChange(salesQ.data?.orders, prevSalesQ.data?.orders)
  const wasteDelta = pctChange(wasteQ.data?.total, prevWasteQ.data?.total)

  // Plain-language pulse
  const pulse = useMemo(() => {
    const bits = []
    if (revDelta != null) bits.push(`Revenue ${revDelta >= 0 ? 'up' : 'down'} ${Math.abs(revDelta).toFixed(0)}% vs last period`)
    if (drivers[0]) bits.push(`${drivers[0].label.toLowerCase()} is your biggest cost`)
    if (wasteDelta != null && wasteDelta > 10) bits.push(`waste is climbing (${wasteDelta.toFixed(0)}%)`)
    return bits.length ? bits.join(' · ') : 'Not enough data yet — capture orders and expenses to see your business pulse.'
  }, [revDelta, drivers, wasteDelta])

  const alerts = useMemo(() => {
    const a = []
    if (wasteDelta != null && wasteDelta > 10) a.push({ tone: 'warn', text: `Waste up ${wasteDelta.toFixed(0)}% vs last period — review prep & expiry.` })
    if (pnl.margins.net != null && pnl.margins.net < 15) a.push({ tone: 'warn', text: `Net margin is ${pct(pnl.margins.net)} — below a healthy 20%.` })
    if (revDelta != null && revDelta < -5) a.push({ tone: 'warn', text: `Revenue down ${Math.abs(revDelta).toFixed(0)}% — consider a promo.` })
    if (revDelta != null && revDelta > 10) a.push({ tone: 'good', text: `Revenue up ${revDelta.toFixed(0)}% — momentum is strong.` })
    return a
  }, [wasteDelta, pnl.margins.net, revDelta])

  async function exportPage(kind) {
    const node = pageRef.current; if (!node || exporting) return
    setExporting(true)
    try {
      const html2canvas = (await import('html2canvas')).default
      const canvas = await html2canvas(node, { backgroundColor: '#ffffff', scale: 2, useCORS: true, windowWidth: node.scrollWidth })
      const stamp = new Date().toISOString().slice(0, 10)
      if (kind === 'png') {
        const a = document.createElement('a'); a.href = canvas.toDataURL('image/png'); a.download = `NeuroChain-Analytics-${stamp}.png`; a.click()
      } else {
        const { jsPDF } = await import('jspdf')
        const pdf = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' })
        const w = pdf.internal.pageSize.getWidth(); const iw = w - 48; const ih = (canvas.height / canvas.width) * iw
        pdf.setFillColor(29, 1, 77); pdf.rect(0, 0, w, 40, 'F'); pdf.setTextColor(5, 215, 238); pdf.setFontSize(14); pdf.text('NeuroChain Ai · Analytics', 24, 26)
        let sy = 0; const pageH = pdf.internal.pageSize.getHeight() - 60; const sliceH = (pageH / iw) * canvas.width; let first = true
        while (sy < canvas.height) {
          if (!first) pdf.addPage()
          const sl = document.createElement('canvas'); sl.width = canvas.width; sl.height = Math.min(sliceH, canvas.height - sy)
          sl.getContext('2d').drawImage(canvas, 0, sy, canvas.width, sl.height, 0, 0, canvas.width, sl.height)
          pdf.addImage(sl.toDataURL('image/png'), 'PNG', 24, first ? 50 : 20, iw, (sl.height / sl.width) * iw)
          sy += sl.height; first = false
        }
        pdf.save(`NeuroChain-Analytics-${stamp}.pdf`)
      }
    } finally { setExporting(false) }
  }

  if (!canView) return <div><PageHeader title="Analytics" description="Business health" /><div className="p-8"><EmptyState icon={Lock} title="Restricted" hint="Analytics is available to managers and directors." /></div></div>

  return (
    <div ref={pageRef}>
      <PageHeader title="Analytics" description={`Health of the business · ${meta.label}`}>
        <RangeTabs range={range} setRange={setRange} />
        <Button size="sm" variant="outline" onClick={() => exportPage('pdf')} disabled={exporting}><Download className="h-4 w-4" /> PDF</Button>
        <Button size="sm" variant="outline" onClick={() => exportPage('png')} disabled={exporting}><Download className="h-4 w-4" /> PNG</Button>
      </PageHeader>

      <div className="space-y-6 p-5 sm:p-8">
        {loading ? <Skeleton className="h-40 w-full" /> : (
          <>
            {/* 1 + 2. Health summary + comparison */}
            <Card className="p-6">
              <div className="flex items-center gap-3">
                <GlowIcon icon={TrendingUp} size="lg" />
                <div><div className="text-xs text-muted-foreground">For {locationName(locationId)}</div><div className="text-lg font-bold text-foreground">Business health · {meta.label}</div></div>
              </div>
              <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
                <Hero label="Revenue" value={gbp(salesQ.data?.revenue || 0)} delta={revDelta} empty={!salesQ.data?.hasData} />
                <Hero label="Net profit" value={canSeeFin ? gbp(pnl.totals.netProfit || 0) : '—'} delta={null} empty={!canSeeFin || pnl.totals.netProfit == null} />
                <Hero label="Net margin" value={canSeeFin && pnl.margins.net != null ? pct(pnl.margins.net) : '—'} delta={null} empty={!canSeeFin || pnl.margins.net == null} />
                <Hero label="Orders" value={String(salesQ.data?.orders || 0)} delta={ordDelta} empty={!salesQ.data?.hasData} />
              </div>
              <p className="mt-4 rounded-lg border border-brand-cyan/20 bg-brand-cyan/5 px-3 py-2.5 text-sm text-foreground/85">{pulse}</p>
            </Card>

            {/* 3. Financials */}
            {canSeeFin && (
              <Section icon={PoundSterling} title="Financials">
                {!pnl.anyData ? <EmptyState title="No financial data for this period yet" hint="Revenue, profit and margins appear as orders + expenses are recorded." /> : (
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    {[['Revenue', pnl.totals.revenue], ['Gross profit', pnl.totals.grossProfit], ['Net profit', pnl.totals.netProfit], ['Overheads', pnl.totals.overheads]].map(([l, v]) => (
                      <div key={l} className="rounded-xl border border-border/60 bg-background/40 p-4"><div className="text-xs text-muted-foreground">{l}</div><div className={cn('mt-1 text-lg font-bold tabular-nums', v == null && 'text-muted-foreground/60')}>{v == null ? '—' : gbp(v)}</div></div>
                    ))}
                  </div>
                )}
              </Section>
            )}

            {/* 4. Cost breakdown */}
            {canSeeFin && (
              <Section icon={Flame} title="Cost breakdown · what's eating profit" right={<GoToPageLink label="Expenses" className="text-xs" />}>
                {drivers.length === 0 ? <EmptyState title="No costs recorded yet" hint="Labour, COGS, rent, waste etc. rank here from Expenses / Staff / Waste." /> : (
                  <Bars rows={drivers} labelKey="label" valueKey="amount" fmt={(v, r) => `${gbp(v)} · ${r.pct != null ? pct(r.pct, { decimals: 0 }) : '—'}`} />
                )}
              </Section>
            )}

            {/* 5. Orders */}
            <div className="grid gap-4 lg:grid-cols-2">
              <Section icon={ShoppingBag} title="Orders">
                {orders.length === 0 ? <EmptyState title="No orders captured yet" hint="Order volume, AOV and channel split appear once orders are entered." /> : (
                  <div className="space-y-3">
                    <div className="grid grid-cols-3 gap-2 text-center">
                      <div><div className="text-[10px] uppercase text-muted-foreground">Orders</div><div className="text-lg font-bold tabular-nums">{oSum.count}</div></div>
                      <div><div className="text-[10px] uppercase text-muted-foreground">Avg order</div><div className="text-lg font-bold tabular-nums">{gbp(oSum.aov, { decimals: 2 })}</div></div>
                      <div><div className="text-[10px] uppercase text-muted-foreground">Busiest</div><div className="text-sm font-bold">{oSum.busiestHour || '—'}</div></div>
                    </div>
                    <div><div className="mb-1 text-xs font-semibold uppercase text-muted-foreground">Channel split</div><Bars rows={channels.map((c) => ({ channel: c.channel, orders: c.orders }))} labelKey="channel" valueKey="orders" fmt={(v) => `${v}`} /></div>
                  </div>
                )}
              </Section>
              <Section icon={ShoppingBasket} title="Menu insight">
                {menu.length === 0 ? <EmptyState title="No menu data yet" hint="Add recipes (with cost) to see profitability + combos." /> : (
                  <div className="space-y-3 text-sm">
                    <div><div className="mb-1 text-xs font-semibold uppercase text-muted-foreground flex items-center gap-1"><Trophy className="h-3 w-3 text-amber-500" /> Most profitable</div>{mostProfitable.map((m) => <div key={m.dish} className="flex justify-between"><span className="truncate text-foreground/85">{m.dish}</span><span className="tabular-nums text-success">{gbp(m.profit || 0, { decimals: 2 })} · {pct(m.margin)}</span></div>)}</div>
                    {underrated.length > 0 && <div><div className="mb-1 text-xs font-semibold uppercase text-muted-foreground flex items-center gap-1"><Lightbulb className="h-3 w-3 text-brand-cyanText" /> Underrated (high margin, low volume)</div>{underrated.map((m) => <div key={m.dish} className="flex justify-between"><span className="truncate text-foreground/85">{m.dish}</span><span className="tabular-nums">{pct(m.margin)}</span></div>)}</div>}
                    {pairs.length > 0 && <div><div className="mb-1 text-xs font-semibold uppercase text-muted-foreground">Best combos</div>{pairs.slice(0, 4).map((p) => <div key={`${p.a}-${p.b}`} className="flex justify-between text-foreground/85"><span className="truncate">{p.a} + {p.b}</span><span className="text-brand-cyanText">{p.count}×</span></div>)}</div>}
                  </div>
                )}
              </Section>
            </div>

            {/* 7. Promo performance */}
            <Section icon={Megaphone} title="Promo performance" right={<GoToPageLink label="Marketing" className="text-xs" />}>
              {promoRows.length === 0 ? <EmptyState title="No promo results yet" hint="Campaigns from Marketing show uplift + ROI here once orders redeem their promo codes." /> : (
                <div className="space-y-2">
                  {promoRows.map(({ c, s }) => (
                    <div key={c.id} className="flex items-center justify-between gap-3 rounded-lg border border-border/60 bg-background/40 px-3 py-2 text-sm">
                      <div><span className="font-medium text-foreground">{c.name}</span> · {c.promoCode}</div>
                      <div className="flex items-center gap-4 tabular-nums"><span>{s.redeemed} redeemed</span><span>{gbp(s.revenue)}</span><span className={s.net >= 0 ? 'text-success' : 'text-destructive'}>{gbp(s.net)} net</span></div>
                    </div>
                  ))}
                </div>
              )}
            </Section>

            {/* 8. Trends & alerts */}
            <Section icon={AlertTriangle} title="Trends & alerts">
              {alerts.length === 0 ? <EmptyState title="Nothing needs attention" hint="Rising waste, slipping margin or falling sales will surface here." /> : (
                <div className="space-y-2">{alerts.map((a, i) => <div key={i} className={cn('flex items-start gap-2 rounded-lg border px-3 py-2 text-sm', a.tone === 'good' ? 'border-success/30 bg-success/10' : 'border-warning/30 bg-warning/10')}><AlertTriangle className={cn('mt-0.5 h-4 w-4 shrink-0', a.tone === 'good' ? 'text-success' : 'text-warning')} /> {a.text}</div>)}</div>
              )}
            </Section>

            {/* 9. Location comparison */}
            {isAll && (
              <Section icon={Building2} title="Branch comparison">
                <div className="overflow-x-auto"><table className="w-full text-left text-sm">
                  <thead className="border-b text-[10px] uppercase tracking-wide text-muted-foreground"><tr><th className="py-2 pr-4">Branch</th><th className="py-2 pr-4 text-right">Revenue</th><th className="py-2 pr-4 text-right">Orders</th><th className="py-2 text-right">Waste</th></tr></thead>
                  <tbody>{activeLocations().filter((l) => l.id !== ALL_LOCATIONS_ID).map((b) => { const s = byLocQ.data?.[b.id]; const w = wasteQ.data?.byLocation?.[b.id]; const dash = <span className="text-muted-foreground/50">—</span>; return <tr key={b.id} className="row-glow border-b last:border-0"><td className="py-2.5 pr-4 font-medium text-foreground">{b.name}</td><td className="py-2.5 pr-4 text-right tabular-nums">{s?.revenue ? gbp(s.revenue) : dash}</td><td className="py-2.5 pr-4 text-right tabular-nums">{s?.orders || dash}</td><td className="py-2.5 text-right tabular-nums">{w ? gbp(w) : dash}</td></tr> })}</tbody>
                </table></div>
              </Section>
            )}
          </>
        )}
      </div>
    </div>
  )
}
