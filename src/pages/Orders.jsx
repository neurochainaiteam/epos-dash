import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import {
  Search, Plus, Trash2, X, ShoppingBag, PoundSterling, Receipt, Clock,
  Utensils, Store, Bike, Globe, TrendingUp, BarChart3, ShoppingBasket, Lock, ChevronRight,
} from 'lucide-react'
import { useApp } from '@/context/AppContext'
import { useCanSee } from '@/hooks/useCanSee'
import { LOCATIONS, activeLocations, ALL_LOCATIONS_ID, locationName } from '@/data/mockData'
import { gbp, cn } from '@/lib/utils'
import { periodRange, rangeMeta } from '@/lib/period'
import { useQuery } from '@/hooks/useQuery'
import * as db from '@/lib/db'
import {
  loadOrders, createOrder, updateOrderStatus, deleteOrder, syncOrders,
  ORDER_CHANNELS, ORDER_STATUSES,
} from '@/lib/ordersStore'
import {
  ordersInRange, summarise, bestSellers, channelSplit, basketPairs, peakTimes, trendSeries,
} from '@/lib/orderAnalytics'
import { useRealtime } from '@/hooks/useRealtime'
import PageHeader from '@/components/layout/PageHeader'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/modal'
import GlowIcon from '@/components/ui/GlowIcon'
import GoToPageLink from '@/components/ui/GoToPageLink'
import EmptyState from '@/components/ui/EmptyState'
import RangeTabs from '@/components/dashboard/RangeTabs'
import ChartSkeleton from '@/components/charts/ChartSkeleton'

const RevenueAreaChart = lazy(() => import('@/components/charts/RevenueAreaChart'))

const INPUT = 'h-9 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground focus:border-brand-cyan/60 focus:outline-none focus:ring-2 focus:ring-brand-cyan/20'

const CHANNEL_META = {
  'dine-in':  { label: 'Dine-in',  icon: Utensils, color: 'hsl(var(--brand-cyan))' },
  takeaway:   { label: 'Takeaway', icon: Store,    color: '#8B5CF6' },
  delivery:   { label: 'Delivery', icon: Bike,     color: '#F59E0B' },
  online:     { label: 'Online',   icon: Globe,    color: '#10B981' },
}
const STATUS_VARIANT = { new: 'accent', preparing: 'warning', completed: 'success', cancelled: 'secondary' }
const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s)

function ChannelTag({ channel }) {
  const m = CHANNEL_META[channel] || { label: channel, color: 'hsl(var(--muted-foreground))' }
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-sm">
      <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: m.color }} />
      {m.label}
    </span>
  )
}

// Simple vertical bars for the orders trend (non-sensitive; shown to everyone).
function TrendBars({ data }) {
  const max = Math.max(...data.map((d) => d.orders), 1)
  return (
    <div className="flex items-end gap-1.5" style={{ height: 160 }}>
      {data.map((d) => (
        <div key={d.label} className="group flex min-w-0 flex-1 flex-col items-center justify-end gap-1.5">
          <div className="text-[10px] font-semibold tabular-nums text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100">{d.orders}</div>
          <div className="w-full rounded-md bg-brand-cyan/70 transition-all" style={{ height: `${Math.max(4, (d.orders / max) * 130)}px` }} title={`${d.label}: ${d.orders} orders`} />
          <div className="w-full truncate text-center text-[10px] text-muted-foreground">{d.label}</div>
        </div>
      ))}
    </div>
  )
}

function BarRow({ label, value, valueLabel, max }) {
  return (
    <div className="flex items-center gap-3">
      <span className="w-40 shrink-0 truncate text-sm text-foreground" title={label}>{label}</span>
      <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
        <div className="h-full rounded-full bg-brand-cyan" style={{ width: `${max ? (value / max) * 100 : 0}%` }} />
      </div>
      <span className="w-16 shrink-0 text-right text-sm font-semibold tabular-nums text-foreground">{valueLabel}</span>
    </div>
  )
}

// ---------------------------------------------------------------------------
// New Order modal — pick location + channel, add menu line items + add-ons.
// ---------------------------------------------------------------------------
function NewOrderModal({ locationId, onClose, onSaved }) {
  const isAll = locationId === ALL_LOCATIONS_ID
  const [targetLoc, setTargetLoc] = useState(isAll ? LOCATIONS[0].id : locationId)
  const [channel, setChannel] = useState('dine-in')
  const [customerName, setCustomerName] = useState('')
  const [notes, setNotes] = useState('')
  const [lines, setLines] = useState([{ key: 1, recipeId: '', itemName: '', unitPrice: 0, qty: 1, addons: [] }])
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState(null)

  const { data: menu, loading: menuLoading } = useQuery(() => db.fetchRecipes(targetLoc), [targetLoc])
  const recipes = menu || []

  const setLine = (key, patch) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)))
  const addLine = () => setLines((ls) => [...ls, { key: Date.now(), recipeId: '', itemName: '', unitPrice: 0, qty: 1, addons: [] }])
  const removeLine = (key) => setLines((ls) => (ls.length > 1 ? ls.filter((l) => l.key !== key) : ls))
  const pickItem = (key, dish) => {
    const r = recipes.find((x) => x.dish === dish)
    setLine(key, { itemName: dish, recipeId: r?.id || '', unitPrice: r?.price ?? 0 })
  }
  const addAddon = (key) => setLine(key, { addons: [...(lines.find((l) => l.key === key)?.addons || []), { name: '', price: 0 }] })
  const setAddon = (key, i, patch) => setLine(key, { addons: lines.find((l) => l.key === key).addons.map((a, idx) => (idx === i ? { ...a, ...patch } : a)) })
  const removeAddon = (key, i) => setLine(key, { addons: lines.find((l) => l.key === key).addons.filter((_, idx) => idx !== i) })

  const lineTotal = (l) => (Number(l.unitPrice || 0) + (l.addons || []).reduce((s, a) => s + (Number(a.price) || 0), 0)) * Math.max(1, Number(l.qty) || 1)
  const total = lines.reduce((s, l) => s + (l.itemName ? lineTotal(l) : 0), 0)
  const validLines = lines.filter((l) => l.itemName)

  const save = () => {
    if (!validLines.length) { setErr('Add at least one menu item.'); return }
    setSaving(true)
    try {
      createOrder({
        locationId: targetLoc, locationName: locationName(targetLoc), channel,
        customerName, notes,
        lines: validLines.map((l) => ({ itemName: l.itemName, recipeId: l.recipeId, qty: l.qty, unitPrice: l.unitPrice, addons: l.addons })),
      })
      onSaved()
    } catch (e) {
      setErr(e?.message || 'Could not save order.')
      setSaving(false)
    }
  }

  return (
    <Modal title="New order" onClose={onClose} wide>
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="text-xs font-medium text-muted-foreground">Location</label>
            <select className={cn(INPUT, 'mt-1')} value={targetLoc} onChange={(e) => setTargetLoc(e.target.value)} disabled={!isAll}>
              {activeLocations().filter((l) => l.id !== ALL_LOCATIONS_ID).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
          </div>
          <div>
            <label className="text-xs font-medium text-muted-foreground">Channel</label>
            <select className={cn(INPUT, 'mt-1')} value={channel} onChange={(e) => setChannel(e.target.value)}>
              {ORDER_CHANNELS.map((c) => <option key={c} value={c}>{CHANNEL_META[c].label}</option>)}
            </select>
          </div>
        </div>

        {/* Line items */}
        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Items</label>
            <Button size="sm" variant="outline" onClick={addLine}><Plus className="h-3.5 w-3.5" /> Add item</Button>
          </div>
          <div className="space-y-3">
            {lines.map((l) => (
              <div key={l.key} className="rounded-xl border border-border/70 bg-background/40 p-3">
                <div className="flex flex-wrap items-end gap-2">
                  <div className="min-w-[180px] flex-1">
                    <label className="text-[11px] text-muted-foreground">Menu item</label>
                    <select className={cn(INPUT, 'mt-1')} value={l.itemName} onChange={(e) => pickItem(l.key, e.target.value)}>
                      <option value="">{menuLoading ? 'Loading menu…' : 'Select…'}</option>
                      {recipes.map((r) => <option key={r.id || r.dish} value={r.dish}>{r.dish} · {gbp(r.price, { decimals: 2 })}</option>)}
                    </select>
                  </div>
                  <div className="w-20">
                    <label className="text-[11px] text-muted-foreground">Qty</label>
                    <input type="number" min="1" className={cn(INPUT, 'mt-1')} value={l.qty} onChange={(e) => setLine(l.key, { qty: e.target.value })} />
                  </div>
                  <div className="w-24">
                    <label className="text-[11px] text-muted-foreground">Unit £</label>
                    <input type="number" min="0" step="0.01" className={cn(INPUT, 'mt-1')} value={l.unitPrice} onChange={(e) => setLine(l.key, { unitPrice: e.target.value })} />
                  </div>
                  <div className="w-20 text-right">
                    <div className="text-[11px] text-muted-foreground">Line</div>
                    <div className="mt-2 text-sm font-semibold tabular-nums">{gbp(l.itemName ? lineTotal(l) : 0, { decimals: 2 })}</div>
                  </div>
                  <button type="button" onClick={() => removeLine(l.key)} className="mb-1 rounded-md p-1.5 text-muted-foreground hover:bg-muted/50 hover:text-destructive" title="Remove item"><X className="h-4 w-4" /></button>
                </div>

                {/* Add-ons */}
                <div className="mt-2 pl-1">
                  {(l.addons || []).map((a, i) => (
                    <div key={i} className="mt-1.5 flex items-center gap-2">
                      <span className="text-xs text-muted-foreground">+ add-on</span>
                      <input className={cn(INPUT, 'h-8 flex-1')} placeholder="e.g. extra vegetables" value={a.name} onChange={(e) => setAddon(l.key, i, { name: e.target.value })} />
                      <input type="number" min="0" step="0.01" className={cn(INPUT, 'h-8 w-24')} placeholder="£" value={a.price} onChange={(e) => setAddon(l.key, i, { price: e.target.value })} />
                      <button type="button" onClick={() => removeAddon(l.key, i)} className="rounded-md p-1 text-muted-foreground hover:text-destructive"><X className="h-3.5 w-3.5" /></button>
                    </div>
                  ))}
                  <button type="button" onClick={() => addAddon(l.key)} className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-brand-cyanText hover:underline"><Plus className="h-3 w-3" /> Add-on</button>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="text-xs font-medium text-muted-foreground">Customer name <span className="text-muted-foreground/60">(optional)</span></label>
            <input className={cn(INPUT, 'mt-1')} value={customerName} onChange={(e) => setCustomerName(e.target.value)} placeholder="Walk-in" />
          </div>
          <div>
            <label className="text-xs font-medium text-muted-foreground">Notes <span className="text-muted-foreground/60">(optional)</span></label>
            <input className={cn(INPUT, 'mt-1')} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="No onions, etc." />
          </div>
        </div>

        {err && <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">{err}</div>}

        <div className="flex items-center justify-between border-t pt-4">
          <div className="text-sm text-muted-foreground">Order total</div>
          <div className="text-xl font-bold tabular-nums">{gbp(total, { decimals: 2 })}</div>
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={save} disabled={saving || !validLines.length}>{saving ? 'Saving…' : 'Save order'}</Button>
        </div>
      </div>
    </Modal>
  )
}

// ---------------------------------------------------------------------------
// Order detail modal — itemised breakdown + status change + delete.
// ---------------------------------------------------------------------------
function OrderDetailModal({ order, canSeeRevenue, onClose, onChanged }) {
  return (
    <Modal title={`Order ${order.ref}`} onClose={onClose} wide>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <ChannelTag channel={order.channel} />
          <Badge variant={STATUS_VARIANT[order.status] || 'secondary'}>{cap(order.status)}</Badge>
          <span className="text-sm text-muted-foreground">{order.date} · {order.time} · {order.locationName}</span>
        </div>

        {order.customerName && <div className="text-sm"><span className="text-muted-foreground">Customer: </span>{order.customerName}</div>}
        {order.notes && <div className="text-sm"><span className="text-muted-foreground">Notes: </span>{order.notes}</div>}

        <div className="overflow-hidden rounded-lg border border-border/60">
          <table className="w-full text-left text-sm">
            <thead className="bg-muted/60">
              <tr className="text-[10px] uppercase tracking-wide text-muted-foreground">
                <th className="px-3 py-2 font-semibold">Item</th>
                <th className="px-3 py-2 text-center font-semibold">Qty</th>
                <th className="px-3 py-2 text-right font-semibold">Unit</th>
                <th className="px-3 py-2 text-right font-semibold">Line</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/50">
              {order.lines.map((l) => (
                <tr key={l.id} className="align-top">
                  <td className="px-3 py-2">
                    <div className="font-medium text-foreground">{l.itemName}</div>
                    {l.addons?.length > 0 && (
                      <div className="mt-0.5 text-xs text-muted-foreground">
                        {l.addons.map((a, i) => <div key={i}>+ {a.name}{a.price ? ` (${gbp(a.price, { decimals: 2 })})` : ''}</div>)}
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-2 text-center tabular-nums">{l.qty}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{gbp(l.unitPrice, { decimals: 2 })}</td>
                  <td className="px-3 py-2 text-right font-semibold tabular-nums">{gbp(l.lineTotal, { decimals: 2 })}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="flex items-center justify-between rounded-lg border border-brand-cyan/20 bg-brand-cyan/5 px-4 py-3">
          <span className="text-sm font-medium">Order total</span>
          {canSeeRevenue ? (
            <span className="text-lg font-bold tabular-nums">{gbp(order.total, { decimals: 2 })}</span>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground"><Lock className="h-3.5 w-3.5" /> Restricted</span>
          )}
        </div>

        <div>
          <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Status</div>
          <div className="mt-2 flex flex-wrap gap-2">
            {ORDER_STATUSES.map((st) => (
              <button key={st} type="button" onClick={() => { updateOrderStatus(order.id, st); onChanged() }}
                className={cn('rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors',
                  order.status === st ? 'border-brand-cyan/60 bg-brand-cyan/10 text-brand-cyanText' : 'border-border text-muted-foreground hover:bg-muted/40')}>
                {cap(st)}
              </button>
            ))}
          </div>
        </div>

        <div className="flex justify-between border-t pt-4">
          <Button variant="ghost" onClick={() => { if (confirm(`Delete order ${order.ref}? This can't be undone.`)) { deleteOrder(order.id); onChanged(); onClose() } }} className="text-destructive hover:bg-destructive/10">
            <Trash2 className="h-4 w-4" /> Delete
          </Button>
          <Button variant="outline" onClick={onClose}>Close</Button>
        </div>
      </div>
    </Modal>
  )
}

// ---------------------------------------------------------------------------
export default function Orders() {
  const { locationId } = useApp()
  const canSeeRevenue = useCanSee('pnl.financials')
  const showLocation = locationId === ALL_LOCATIONS_ID

  const [orders, setOrders] = useState(() => loadOrders())
  const refresh = useCallback(() => setOrders(loadOrders()), [])
  // Hydrate the cache from Supabase on mount (best-effort; falls back to cache).
  useEffect(() => { syncOrders().then(setOrders) }, [])
  // Live order board: when an order changes anywhere (e.g. a new till order, or
  // another device), pull it in and update the screen with no refresh.
  useRealtime(['orders', 'order_line_items', 'line_item_addons'], () => syncOrders().then(setOrders))

  const [range, setRange] = useState('today')
  const [channel, setChannel] = useState('all')
  const [status, setStatus] = useState('all')
  const [locFilter, setLocFilter] = useState('all')
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState('time')       // 'time' | 'value'
  const [bestBy, setBestBy] = useState('qty')     // 'qty' | 'revenue'
  const [showNew, setShowNew] = useState(false)
  const [active, setActive] = useState(null)

  const meta = rangeMeta(range)

  const filtered = useMemo(() => {
    const cur = periodRange(range)
    let list = ordersInRange(orders, cur)
    if (!showLocation) list = list.filter((o) => o.locationId === locationId)
    else if (locFilter !== 'all') list = list.filter((o) => o.locationId === locFilter)
    if (channel !== 'all') list = list.filter((o) => o.channel === channel)
    if (status !== 'all') list = list.filter((o) => o.status === status)
    const q = query.trim().toLowerCase()
    if (q) list = list.filter((o) => `${o.ref} ${o.customerName} ${o.lines.map((l) => l.itemName).join(' ')}`.toLowerCase().includes(q))
    list = [...list].sort((a, b) => (sort === 'value' ? b.total - a.total : (a.createdAt < b.createdAt ? 1 : -1)))
    return list
  }, [orders, range, showLocation, locationId, locFilter, channel, status, query, sort])

  const sum = useMemo(() => summarise(filtered), [filtered])
  const trend = useMemo(() => trendSeries(filtered, range), [filtered, range])
  const sellers = useMemo(() => bestSellers(filtered, { by: bestBy }), [filtered, bestBy])
  const channels = useMemo(() => channelSplit(filtered), [filtered])
  const pairs = useMemo(() => basketPairs(filtered), [filtered])
  const peaks = useMemo(() => peakTimes(filtered), [filtered])

  const hasOrders = orders.length > 0
  const hasFiltered = filtered.length > 0
  const maxSellerVal = Math.max(...sellers.map((s) => (bestBy === 'revenue' ? s.revenue : s.qty)), 1)
  const maxPeakHour = Math.max(...peaks.hours.map((h) => h.orders), 1)
  const peakHoursShown = peaks.hours.filter((h) => h.orders > 0)

  return (
    <div>
      <PageHeader title="Orders" description="Customer orders — the source data the rest of the app reads from">
        <Button onClick={() => setShowNew(true)}><Plus className="h-4 w-4" /> New order</Button>
      </PageHeader>

      <div className="space-y-5 p-5 sm:p-8">
        {/* Range + summary strip */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <RangeTabs range={range} setRange={setRange} />
          <span className="text-xs text-muted-foreground">{meta.label}</span>
        </div>

        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <Card className="p-6">
            <div className="flex items-start justify-between"><span className="text-sm font-medium text-muted-foreground">Orders</span><GlowIcon icon={ShoppingBag} size="sm" /></div>
            <div className="mt-2 text-2xl font-bold tabular-nums">{hasFiltered ? sum.count : <span className="text-muted-foreground/60">—</span>}</div>
          </Card>
          <Card className="p-6">
            <div className="flex items-start justify-between"><span className="text-sm font-medium text-muted-foreground">Revenue</span><GlowIcon icon={PoundSterling} size="sm" /></div>
            <div className="mt-2 text-2xl font-bold tabular-nums">
              {!canSeeRevenue ? <span className="inline-flex items-center gap-1.5 text-muted-foreground"><Lock className="h-4 w-4" /> —</span>
                : hasFiltered ? gbp(sum.revenue, { decimals: 2 }) : <span className="text-muted-foreground/60">—</span>}
            </div>
          </Card>
          <Card className="p-6">
            <div className="flex items-start justify-between"><span className="text-sm font-medium text-muted-foreground">Avg order value</span><GlowIcon icon={Receipt} size="sm" /></div>
            <div className="mt-2 text-2xl font-bold tabular-nums">
              {!canSeeRevenue ? <span className="inline-flex items-center gap-1.5 text-muted-foreground"><Lock className="h-4 w-4" /> —</span>
                : hasFiltered ? gbp(sum.aov, { decimals: 2 }) : <span className="text-muted-foreground/60">—</span>}
            </div>
          </Card>
          <Card className="p-6">
            <div className="flex items-start justify-between"><span className="text-sm font-medium text-muted-foreground">Busiest hour</span><GlowIcon icon={Clock} size="sm" /></div>
            <div className="mt-2 text-2xl font-bold tabular-nums">{sum.busiestHour || <span className="text-muted-foreground/60">—</span>}</div>
          </Card>
        </div>

        {/* Filters */}
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <select value={channel} onChange={(e) => setChannel(e.target.value)} className="h-9 rounded-lg border bg-card px-3 text-sm font-medium">
              <option value="all">All channels</option>
              {ORDER_CHANNELS.map((c) => <option key={c} value={c}>{CHANNEL_META[c].label}</option>)}
            </select>
            <select value={status} onChange={(e) => setStatus(e.target.value)} className="h-9 rounded-lg border bg-card px-3 text-sm font-medium">
              <option value="all">All statuses</option>
              {ORDER_STATUSES.map((s) => <option key={s} value={s}>{cap(s)}</option>)}
            </select>
            {showLocation && (
              <select value={locFilter} onChange={(e) => setLocFilter(e.target.value)} className="h-9 rounded-lg border bg-card px-3 text-sm font-medium">
                <option value="all">All locations</option>
                {activeLocations().filter((l) => l.id !== ALL_LOCATIONS_ID).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </select>
            )}
            <select value={sort} onChange={(e) => setSort(e.target.value)} className="h-9 rounded-lg border bg-card px-3 text-sm font-medium">
              <option value="time">Sort: newest</option>
              <option value="value">Sort: highest value</option>
            </select>
          </div>
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-brand-cyanText" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search ref, item or customer…" className="h-9 w-full rounded-lg border bg-card pl-9 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring lg:w-72" />
          </div>
        </div>

        {/* Orders list */}
        <Card className="overflow-hidden p-0">
          {!hasOrders ? (
            <EmptyState className="border-0 py-14" icon={ShoppingBag} title="No orders yet — add one to get started" hint="Use “New order” to capture a customer order. Everything below populates from real orders." />
          ) : !hasFiltered ? (
            <EmptyState className="border-0 py-14" title="No orders match your filters" hint="Try a wider date range or clear the channel/status filters." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b bg-card">
                  <tr className="text-[10px] uppercase tracking-wide text-muted-foreground">
                    <th className="px-4 py-2.5 font-semibold">Order ref</th>
                    <th className="px-4 py-2.5 font-semibold">Time</th>
                    {showLocation && <th className="px-4 py-2.5 font-semibold">Location</th>}
                    <th className="px-4 py-2.5 font-semibold">Channel</th>
                    <th className="px-4 py-2.5 text-center font-semibold">Items</th>
                    <th className="px-4 py-2.5 font-semibold">Status</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Total</th>
                    <th className="px-2 py-2.5" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {filtered.map((o) => (
                    <tr key={o.id} className="row-glow cursor-pointer" onClick={() => setActive(o)}>
                      <td className="px-4 py-2.5 font-semibold text-foreground">{o.ref}</td>
                      <td className="px-4 py-2.5 tabular-nums text-muted-foreground">{range === 'today' ? o.time : `${o.date} · ${o.time}`}</td>
                      {showLocation && <td className="px-4 py-2.5 text-muted-foreground">{o.locationName}</td>}
                      <td className="px-4 py-2.5"><ChannelTag channel={o.channel} /></td>
                      <td className="px-4 py-2.5 text-center tabular-nums">{o.itemCount}</td>
                      <td className="px-4 py-2.5"><Badge variant={STATUS_VARIANT[o.status] || 'secondary'}>{cap(o.status)}</Badge></td>
                      <td className="px-4 py-2.5 text-right font-semibold tabular-nums">{canSeeRevenue ? gbp(o.total, { decimals: 2 }) : '—'}</td>
                      <td className="px-2 py-2.5 text-muted-foreground/50"><ChevronRight className="h-4 w-4" /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        {/* Intelligence */}
        <div className="grid gap-4 lg:grid-cols-2">
          {/* Order trends */}
          <Card className="p-6">
            <CardHeader className="flex-row items-center justify-between space-y-0 p-0 pb-3">
              <CardTitle className="flex items-center gap-2 text-base"><TrendingUp className="h-4 w-4 text-brand-cyanText" /> Order trends · {meta.label}</CardTitle>
            </CardHeader>
            {!hasFiltered ? (
              <EmptyState title="No orders yet" hint="Order & revenue trends appear here once orders are captured." />
            ) : canSeeRevenue ? (
              <Suspense fallback={<ChartSkeleton height={200} />}>
                <RevenueAreaChart data={trend} xKey="label" interval={range === 'today' ? 1 : 0} height={200} />
              </Suspense>
            ) : (
              <TrendBars data={trend} />
            )}
          </Card>

          {/* Best sellers */}
          <Card className="p-6">
            <CardHeader className="flex-row items-center justify-between space-y-0 p-0 pb-3">
              <CardTitle className="flex items-center gap-2 text-base"><BarChart3 className="h-4 w-4 text-brand-cyanText" /> Best sellers</CardTitle>
              <div className="flex items-center gap-2">
                <div className="inline-flex rounded-lg border bg-card p-0.5 text-xs">
                  {['qty', 'revenue'].map((b) => (
                    <button key={b} onClick={() => setBestBy(b)} disabled={b === 'revenue' && !canSeeRevenue}
                      className={cn('rounded-md px-2 py-1 font-medium transition-colors disabled:opacity-40', bestBy === b ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground')}>
                      {b === 'qty' ? 'By qty' : 'By revenue'}
                    </button>
                  ))}
                </div>
                <GoToPageLink label="Menu" className="text-xs" />
              </div>
            </CardHeader>
            {sellers.length === 0 ? (
              <EmptyState title="No sales yet" hint="Top items appear here from real order line items." />
            ) : (
              <div className="space-y-2.5">
                {sellers.map((s) => (
                  <BarRow key={s.name} label={s.name} value={bestBy === 'revenue' ? s.revenue : s.qty} max={maxSellerVal}
                    valueLabel={bestBy === 'revenue' ? (canSeeRevenue ? gbp(s.revenue) : '—') : `${s.qty}`} />
                ))}
              </div>
            )}
          </Card>

          {/* Channel split */}
          <Card className="p-6">
            <CardHeader className="p-0 pb-3"><CardTitle className="flex items-center gap-2 text-base"><Store className="h-4 w-4 text-brand-cyanText" /> Channel split</CardTitle></CardHeader>
            {channels.length === 0 ? (
              <EmptyState title="No orders yet" hint="Dine-in / takeaway / delivery / online share appears here." />
            ) : (
              <div className="space-y-2.5">
                {channels.map((c) => (
                  <BarRow key={c.channel} label={CHANNEL_META[c.channel]?.label || c.channel} value={c.orders}
                    max={Math.max(...channels.map((x) => x.orders), 1)}
                    valueLabel={`${Math.round(c.orderShare)}%${canSeeRevenue ? ` · ${gbp(c.revenue)}` : ''}`} />
                ))}
              </div>
            )}
          </Card>

          {/* Basket analysis */}
          <Card className="p-6">
            <CardHeader className="p-0 pb-3"><CardTitle className="flex items-center gap-2 text-base"><ShoppingBasket className="h-4 w-4 text-brand-cyanText" /> Frequently bought together</CardTitle></CardHeader>
            {pairs.length === 0 ? (
              <EmptyState title="Not enough data yet" hint="Pairs appear once orders contain two or more items together." />
            ) : (
              <div className="space-y-2">
                {pairs.map((p) => (
                  <div key={`${p.a}-${p.b}`} className="flex items-center justify-between gap-3 rounded-lg border border-border/60 bg-background/40 px-3 py-2 text-sm">
                    <span className="min-w-0 truncate"><span className="font-medium text-foreground">{p.a}</span> <span className="text-muted-foreground">+</span> <span className="font-medium text-foreground">{p.b}</span></span>
                    <span className="shrink-0 text-xs font-semibold text-brand-cyanText">{p.count}×</span>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>

        {/* Peak times */}
        <Card className="p-6">
          <CardHeader className="p-0 pb-3"><CardTitle className="flex items-center gap-2 text-base"><Clock className="h-4 w-4 text-brand-cyanText" /> Peak times</CardTitle></CardHeader>
          {peakHoursShown.length === 0 ? (
            <EmptyState title="No orders yet" hint="Busiest hours and days appear here from real order timestamps." />
          ) : (
            <div className="flex items-end gap-1.5" style={{ height: 140 }}>
              {peaks.hours.map((h) => (
                <div key={h.hour} className="group flex min-w-0 flex-1 flex-col items-center justify-end gap-1">
                  <div className="w-full rounded-sm bg-brand-cyan/70" style={{ height: `${Math.max(2, (h.orders / maxPeakHour) * 110)}px` }} title={`${String(h.hour).padStart(2, '0')}:00 · ${h.orders} orders`} />
                  {h.hour % 3 === 0 && <div className="text-[9px] text-muted-foreground">{h.hour}</div>}
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      {showNew && <NewOrderModal locationId={locationId} onClose={() => setShowNew(false)} onSaved={() => { setShowNew(false); refresh() }} />}
      {active && <OrderDetailModal order={orders.find((o) => o.id === active.id) || active} canSeeRevenue={canSeeRevenue} onClose={() => setActive(null)} onChanged={refresh} />}
    </div>
  )
}
