import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Sparkles, Lightbulb, AlertTriangle, ArrowRight,
  PackageX, TrendingDown, TrendingUp, Percent, Users2, Trash2, ShoppingBag,
  Utensils, Clock, CalendarOff, AlertCircle,
  CloudRain, CalendarHeart, Sun, Cloud, Brain, Gauge,
  FileSearch, ChevronDown, MapPin, CalendarRange,
} from 'lucide-react'
import { useApp } from '@/context/AppContext'
import { buildRecommendations } from '@/lib/recommendations'
import { buildForecast } from '@/lib/forecasting'
import { weekStart, weekEnd, weekId, weekLabel, toDateStr } from '@/lib/week'
import { loadWeeklyRecs, saveWeeklyRecs, syncWeeklyRecs } from '@/lib/weeklyRecs'
import { locationName } from '@/data/mockData'
import { gbp, cn } from '@/lib/utils'
import { useQuery } from '@/hooks/useQuery'
import * as db from '@/lib/db'
import PageHeader from '@/components/layout/PageHeader'
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/modal'
import { Skeleton } from '@/components/ui/skeleton'
import GlowIcon from '@/components/ui/GlowIcon'
import GoToPageLink from '@/components/ui/GoToPageLink'
import EmptyState from '@/components/ui/EmptyState'

const ICONS = {
  PackageX, TrendingDown, TrendingUp, Percent, Users2, Trash2, ShoppingBag,
  Sparkles, Utensils, Clock, CalendarOff,
}

const CALLOUT_ICONS = { TrendingUp, TrendingDown, CloudRain, CalendarHeart }
const WEATHER_ICONS = { sun: Sun, cloud: Cloud, rain: CloudRain }

const LEVEL_STYLE = {
  busy:   { bar: 'bg-brand-gradient', glow: 'shadow-glow-cyan', label: 'Busy',    dot: 'bg-brand-cyan' },
  quiet:  { bar: 'bg-muted-foreground/40', glow: '', label: 'Quiet',   dot: 'bg-muted-foreground/50' },
  normal: { bar: 'bg-brand-cyan/70', glow: '', label: 'Typical', dot: 'bg-brand-cyan/70' },
}

function InsightCard({ card, onClick }) {
  const Icon = ICONS[card.icon] || Sparkles
  return (
    <Card
      onClick={onClick}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick?.() } }}
      className="flex cursor-pointer flex-col border-border/70 p-7 transition-all hover:border-brand-cyan/40 hover:shadow-glow-cyan"
    >
      <div className="flex items-center gap-3">
        <GlowIcon icon={Icon} size="md" />
        <span className="rounded-full border border-border/70 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
          {card.category}
        </span>
      </div>

      <h3 className={cn('mt-6 text-[15px] font-bold leading-snug tracking-tight', card.type === 'watch' ? 'rec-title' : 'text-foreground')}>{card.title}</h3>
      <p className="mt-1.5 flex-1 text-sm leading-relaxed text-foreground/80">{card.insight}</p>

      <div className="mt-6 grid grid-cols-3 gap-4">
        {card.data.map((d) => (
          <div key={d.label} className="rounded-lg border border-border/60 bg-background/50 p-4">
            <div className="truncate text-[10px] font-medium uppercase tracking-wide text-muted-foreground">{d.label}</div>
            <div className="mt-0.5 truncate text-sm font-semibold tabular-nums text-foreground">{d.value}</div>
          </div>
        ))}
      </div>

      <div className="mt-6 border-t border-[#E1E1E1] pt-4">
        <div className="flex items-start gap-2 rounded-lg border border-brand-cyan/20 bg-brand-cyan/5 px-3 py-2.5">
          <ArrowRight className="mt-0.5 h-4 w-4 shrink-0 text-brand-cyanText" />
          <span className="text-sm font-medium text-foreground">{card.action}</span>
        </div>
      </div>
    </Card>
  )
}

// Nominal reporting window for cards whose underlying data carries no per-record
// timestamp. Clearly tagged "assumed" in the UI — never presented as stored fact.
function assumedWindow() {
  const end = new Date()
  const start = new Date(end.getTime() - 90 * 24 * 3600 * 1000)
  const fmt = (d) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
  return `${fmt(start)} – ${fmt(end)}`
}

const KIND_TAG = {
  real:    { label: 'Real records', variant: 'success' },
  partial: { label: 'Partial — real related records', variant: 'accent' },
  sample:  { label: 'Sample / placeholder — not real records', variant: 'warning' },
}

const CONF_VARIANT = { High: 'success', Moderate: 'accent', Low: 'warning' }

// The audit trail beneath a recommendation — data source, the actual records,
// the maths, and a confidence read. Collapsible, default expanded.
function EvidenceSection({ evidence, onNavigate }) {
  const [open, setOpen] = useState(true)
  if (!evidence) return null
  const { source, window: win, windowReal, sampleLabel, derivation, confidence, records } = evidence
  const shownWindow = windowReal && win ? win : assumedWindow()
  const tag = KIND_TAG[records.kind] || KIND_TAG.real

  return (
    <div className="overflow-hidden rounded-xl border border-brand-cyan/25 bg-brand-cyan/[0.03]">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left"
      >
        <span className="flex items-center gap-2">
          <FileSearch className="h-4 w-4 text-brand-cyanText" />
          <span className="text-xs font-semibold uppercase tracking-wider text-brand-cyanText">
            Supporting evidence · where this came from
          </span>
        </span>
        <ChevronDown className={cn('h-4 w-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')} />
      </button>

      {open && (
        <div className="space-y-4 border-t border-brand-cyan/15 px-4 py-4">
          {/* Data source & time window */}
          <div>
            <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Data source &amp; time window</div>
            <div className="mt-1.5 space-y-1.5 text-sm text-foreground/85">
              <div className="flex items-start gap-2">
                <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand-cyanText" />
                <span>{source}</span>
              </div>
              <div className="flex items-start gap-2">
                <CalendarRange className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand-cyanText" />
                <span>
                  {shownWindow}
                  {!windowReal && (
                    <span className="ml-1.5 text-xs text-amber-500">· assumed window — per-record timestamps aren't stored</span>
                  )}
                </span>
              </div>
              <div className="pl-[22px] text-xs text-muted-foreground">Based on {sampleLabel}.</div>
            </div>
          </div>

          {/* How the number was derived */}
          <div>
            <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">How the number was derived</div>
            <ol className="mt-1.5 space-y-1.5">
              {derivation.map((step, i) => (
                <li key={i} className="flex gap-2 rounded-lg border border-border/60 bg-background/40 px-3 py-2 text-sm text-foreground/85">
                  <span className="font-semibold tabular-nums text-brand-cyanText">{i + 1}.</span>
                  <span>{step}</span>
                </li>
              ))}
            </ol>
          </div>

          {/* Confidence */}
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={CONF_VARIANT[confidence.level] || 'accent'}>{confidence.level} confidence</Badge>
            <span className="text-xs text-muted-foreground">{confidence.note}</span>
          </div>

          {/* The supporting records */}
          <div>
            <div className="flex items-center justify-between gap-2">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                The supporting records
                {records.total != null && (
                  <span className="ml-1 normal-case tracking-normal text-muted-foreground/80">
                    · {records.rows.length ? `${records.rows.length} of ${records.total} shown` : `${records.total} total`}
                  </span>
                )}
              </div>
              <Badge variant={tag.variant}>{tag.label}</Badge>
            </div>

            {records.kind === 'real' ? (
              <div className="mt-1.5 text-xs text-muted-foreground">{records.note}</div>
            ) : (
              <div className="mt-2 flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2.5 text-xs leading-relaxed text-foreground/85">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" />
                <span>{records.note}</span>
              </div>
            )}

            {records.rows.length > 0 ? (
              <div className="mt-2 max-h-56 overflow-auto rounded-lg border border-border/60">
                <table className="w-full border-collapse text-left text-sm">
                  <thead className="sticky top-0 bg-muted/70 backdrop-blur">
                    <tr>
                      {records.columns.map((c) => (
                        <th key={c} className="whitespace-nowrap px-3 py-2 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{c}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/50">
                    {records.rows.map((r, ri) => (
                      <tr key={ri} className="bg-background/40">
                        {r.map((cell, ci) => (
                          <td key={ci} className={cn('px-3 py-2 align-top text-foreground/85', ci > 0 && 'tabular-nums')}>{cell}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : records.kind !== 'real' ? (
              <div className="mt-2 rounded-lg border border-dashed border-border/70 bg-background/30 px-3 py-3 text-xs text-muted-foreground">
                No individual records to show — see the note above.
                {records.total != null && ` Aggregate on record: ${records.total}.`}
              </div>
            ) : null}

            {records.link && (
              <button
                type="button"
                onClick={() => onNavigate?.(records.link.to)}
                className="group mt-2.5 hover:underline"
              >
                <GoToPageLink label={records.link.label} className="font-medium" />
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function RecDetailModal({ card, onClose, onNavigate }) {
  const Icon = ICONS[card.icon] || Sparkles
  const isWatch = card.type === 'watch'
  // Surface the base item / subject from the rec's own data fields (no extra
  // data source) — these labels are how the rules name what the card concerns.
  const subject = card.data.find((d) => /base|item|anchor|who|dish|cause/i.test(d.label))

  return (
    <Modal title={card.title} onClose={onClose} wide>
      <div className="space-y-5">
        <div className="flex flex-wrap items-center gap-2">
          <GlowIcon icon={Icon} size="md" />
          <Badge variant="accent">{card.category}</Badge>
          <Badge variant={isWatch ? 'warning' : 'success'}>{isWatch ? 'Watch' : 'Opportunity'}</Badge>
        </div>

        <div className="rounded-lg border border-border/60 bg-background/50 p-4">
          <div className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">Concerns</div>
          <div className="mt-0.5 text-sm font-semibold text-foreground">{subject ? subject.value : card.category}</div>
        </div>

        <div>
          <h4 className="text-xs font-semibold uppercase tracking-wider text-brand-cyanText">Why this fired</h4>
          <p className="mt-1.5 text-sm leading-relaxed text-foreground/80">{card.insight}</p>
        </div>

        <div>
          <h4 className="text-xs font-semibold uppercase tracking-wider text-brand-cyanText">The numbers behind it</h4>
          <div className="mt-2 divide-y divide-border/60 overflow-hidden rounded-lg border border-border/60">
            {card.data.map((d) => (
              <div key={d.label} className="flex items-center justify-between gap-4 bg-background/40 px-4 py-2.5">
                <span className="text-sm text-muted-foreground">{d.label}</span>
                <span className="text-sm font-semibold tabular-nums text-foreground">{d.value}</span>
              </div>
            ))}
          </div>
        </div>

        <EvidenceSection evidence={card.evidence} onNavigate={onNavigate} />

        <div className="flex items-start gap-2 rounded-lg border border-brand-cyan/20 bg-brand-cyan/5 px-3 py-3">
          <ArrowRight className="mt-0.5 h-4 w-4 shrink-0 text-brand-cyanText" />
          <div>
            <div className="text-[10px] font-semibold uppercase tracking-wider text-brand-cyanText">Recommended action</div>
            <div className="mt-0.5 text-sm font-medium text-foreground">{card.action}</div>
          </div>
        </div>

        <div className="flex justify-end pt-1">
          <Button variant="outline" onClick={onClose}>Close</Button>
        </div>
      </div>
    </Modal>
  )
}

function StatCard({ icon: Icon, label, value, sub }) {
  return (
    <Card className="p-6">
      <div className="flex items-center gap-1.5 text-xs text-muted-foreground"><Icon className="h-3.5 w-3.5 text-brand-cyanText" />{label}</div>
      <div className="mt-1 text-xl font-bold tabular-nums text-brand-cyanText">{value}</div>
      {sub && <div className="mt-0.5 text-xs text-muted-foreground">{sub}</div>}
    </Card>
  )
}

export default function Recommendations() {
  const { locationId } = useApp()
  const navigate = useNavigate()
  const [activeRec, setActiveRec] = useState(null)

  const { data: snap,            loading: l1, error: e1 } = useQuery(() => db.fetchDailySnapshot(locationId),     [locationId])
  const { data: bestSellers,     loading: l2, error: e2 } = useQuery(() => db.fetchBestSellers(locationId),       [locationId])
  const { data: recipes,         loading: l3, error: e3 } = useQuery(() => db.fetchRecipes(locationId),           [locationId])
  const { data: inventory,       loading: l4, error: e4 } = useQuery(() => db.fetchInventory(locationId),         [locationId])
  const { data: byDay,           loading: l5, error: e5 } = useQuery(() => db.fetchRevenueByDay(locationId),      [locationId])
  const { data: labourTrend,     loading: l6, error: e6 } = useQuery(() => db.fetchLabourTrend(locationId),       [locationId])
  const { data: waste,           loading: l7, error: e7 } = useQuery(() => db.fetchWaste(locationId),             [locationId])
  const { data: ingredientTrends,loading: l8, error: e8 } = useQuery(() => db.fetchIngredientTrends(locationId),  [locationId])
  const { data: orderModifiers,  loading: l9, error: e9 } = useQuery(() => db.fetchOrderModifiers(locationId),    [locationId])
  const { data: clockIns,        loading: l10,error: e10} = useQuery(() => db.fetchClockIns(locationId),          [locationId])
  const { data: holidays,        loading: l11,error: e11} = useQuery(() => db.fetchHolidays(locationId),          [locationId])
  const { data: staff,           loading: l12,error: e12} = useQuery(() => db.fetchStaff(locationId),             [locationId])

  // The current week (Mon→Sun). Recomputed each render off the clock, so when
  // Monday flips, `wid` changes and a fresh set is generated automatically.
  const wid = weekId()
  const wLabel = weekLabel()
  // Orders are pulled for THIS WEEK's window (real, timestamped where the DB
  // has them) rather than TODAY-only, so the build reflects the week.
  const { data: orders,          loading: l13,error: e13} = useQuery(
    () => db.fetchOrdersForWeek(locationId, toDateStr(weekStart()), toDateStr(weekEnd())),
    [locationId, wid],
  )

  const loading = l1||l2||l3||l4||l5||l6||l7||l8||l9||l10||l11||l12||l13
  const error   = e1||e2||e3||e4||e5||e6||e7||e8||e9||e10||e11||e12||e13

  // Freshly computed set from the week's data (recomputed as inputs load).
  const freshCards = useMemo(() => {
    if (loading || error) return []
    return buildRecommendations({
      snap, bestSellers, recipes, inventory, byDay, labourTrend, waste,
      ingredientTrends, orderModifiers, clockIns, holidays, orders,
      locationLabel: locationName(locationId),
    })
  }, [loading, error, snap, bestSellers, recipes, inventory, byDay, labourTrend, waste, ingredientTrends, orderModifiers, clockIns, holidays, orders, locationId])

  // Generate-ONCE-per-week: serve the stored set for (week, location) if one
  // exists; otherwise generate from the week's data, store it, and serve that.
  // Changing week or location re-checks the store — old weeks are pruned on
  // save, so only the current week is ever kept.
  const [served, setServed] = useState(null)
  // Pull any DB set for (week, location) into the cache first, so the
  // generate-once flow below serves a shared set instead of regenerating.
  const [syncTick, setSyncTick] = useState(0)
  useEffect(() => { syncWeeklyRecs(wid, locationId).then(() => setSyncTick((t) => t + 1)) }, [wid, locationId])
  useEffect(() => {
    if (loading || error) return
    const stored = loadWeeklyRecs(wid, locationId)
    if (stored?.cards?.length) { setServed(stored); return }
    if (freshCards.length) {
      const rec = saveWeeklyRecs(wid, locationId, freshCards)
      setServed(rec || { weekId: wid, locationId, generatedAt: new Date().toISOString(), cards: freshCards })
    } else {
      setServed({ weekId: wid, locationId, generatedAt: null, cards: [] })
    }
  }, [loading, error, wid, locationId, freshCards, syncTick])

  const cards = served?.cards ?? []
  const generatedAt = served?.generatedAt

  const counts = useMemo(() => ({
    opportunities: cards.filter((c) => c.type === 'opportunity').length,
    warnings: cards.filter((c) => c.type === 'watch').length,
  }), [cards])

  const shownCards = cards.slice(0, 6)

  // ---- Demand forecast (merged from the former Forecasting page) ----------
  const [supplierMap, setSupplierMap] = useState({})
  useEffect(() => {
    if (!inventory?.length) return
    const names = [...new Set(inventory.map((i) => i.supplier).filter(Boolean))]
    names.forEach(async (name) => {
      if (supplierMap[name]) return
      const { data } = await db.fetchSupplier(name)
      if (data) setSupplierMap((prev) => ({ ...prev, [name]: data }))
    })
  }, [inventory])

  const fc = useMemo(() => {
    if (loading || error) return null
    // No real base data → no forecast (honest empty state, not a fabricated one).
    if (!snap?.revenue || !(byDay || []).length) return null
    return buildForecast({ snap, byDay: byDay || [], inventory: inventory || [], staff: staff || [], supplierMap })
  }, [loading, error, snap, byDay, inventory, staff, supplierMap])

  const maxRev = fc ? Math.max(...fc.daily.map((d) => d.high)) : 0
  const runOutSoon = fc ? fc.inventoryForecast.filter((i) => i.runOutDate).slice(0, 6) : []

  return (
    <div>
      <PageHeader
        title="Recommendations"
        description={`Your smart business advisor · regenerated weekly · week of ${wLabel}`}
      >
        {loading ? <Skeleton className="h-6 w-24" /> : (
          <Badge variant="accent" className="gap-1.5">
            <Sparkles className="h-3.5 w-3.5" /> {cards.length} insights
          </Badge>
        )}
      </PageHeader>

      <div className="space-y-6 p-5 sm:p-8">
        {error && (
          <div className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">
            <AlertCircle className="h-4 w-4 shrink-0" /> {error}
          </div>
        )}

        <Card className="relative overflow-hidden border-brand-cyan/20 p-6">
          <div className="relative flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-4">
              <GlowIcon icon={Sparkles} size="lg" />
              <div>
                <div className="text-xs text-muted-foreground">
                  For {locationName(locationId)} · week of {wLabel}
                  {generatedAt && (
                    <span className="text-muted-foreground/70"> · generated {new Date(generatedAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
                  )}
                </div>
                {loading ? <Skeleton className="mt-1 h-6 w-48" /> : (
                  <div className="text-xl font-bold text-foreground">
                    <span className="text-brand-cyanText">{counts.opportunities} opportunities</span>
                    <span className="text-muted-foreground"> · </span>
                    <span className="rec-title">{counts.warnings} things to watch</span>
                  </div>
                )}
              </div>
            </div>
            {!loading && (
              <div className="flex items-center gap-2">
                <div className="flex items-center gap-2 rounded-xl border border-brand-cyan/25 bg-brand-cyan/5 px-3 py-2">
                  <Lightbulb className="h-4 w-4 text-brand-cyanText" />
                  <span className="text-sm font-semibold tabular-nums text-foreground">{counts.opportunities}</span>
                  <span className="text-xs text-muted-foreground">to act on</span>
                </div>
                <div className="flex items-center gap-2 rounded-xl border border-border/70 bg-background/40 px-3 py-2">
                  <AlertTriangle className="h-4 w-4 text-warning" />
                  <span className="text-sm font-semibold tabular-nums text-foreground">{counts.warnings}</span>
                  <span className="text-xs text-muted-foreground">to watch</span>
                </div>
              </div>
            )}
          </div>
        </Card>

        {!loading && !error && (
          <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/25 bg-amber-500/[0.06] px-4 py-3 text-xs leading-relaxed text-foreground/80">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
            <div>
              <span className="font-semibold text-foreground">How this week's set is generated.</span> Recommendations regenerate every Monday and only the current week is shown. The engine reads the branch's live figures where they exist — inventory levels, recipe margins, waste log, best-sellers, P&amp;L and this week's orders drive real cards. Some inputs aren't yet stored granularly enough to be truly week-real: the <span className="font-medium">"popular add-on → new item"</span> count and <span className="font-medium">staff punctuality</span> come from aggregate figures (no per-order add-on lines or per-shift clock-in log), so those cards fall back to those aggregates and are flagged inside each card's <span className="font-medium">Supporting evidence</span>. Closing that gap needs the order-line / clock-event tables (see MIGRATIONS-TO-REVIEW.md).
            </div>
          </div>
        )}

        {loading ? (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <Card key={i} className="p-6"><Skeleton className="h-48 w-full" /></Card>
            ))}
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {shownCards.map((card) => <InsightCard key={card.id} card={card} onClick={() => setActiveRec(card)} />)}
          </div>
        )}

        {!loading && cards.length === 0 && (
          <Card className="p-4">
            <EmptyState title="No recommendations yet" hint={`Insights for ${locationName(locationId)} appear here as sales, inventory, waste and staff data come in.`} />
          </Card>
        )}

        {/* ---- Demand Forecast (merged from the former Forecasting page) ---- */}
        <div className="flex items-center gap-3 pt-2">
          <h2 className="shrink-0 text-lg font-bold text-brand-cyanText">Demand Forecast</h2>
          <div className="h-px flex-1 bg-border" />
        </div>

        {loading ? (
          <div className="space-y-4">
            <Skeleton className="h-32 w-full" />
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-20 w-full" />)}</div>
            <Skeleton className="h-64 w-full" />
          </div>
        ) : !fc ? (
          <EmptyState title="No forecast yet" hint="Demand and staffing forecasts appear once there's recent sales history to project from." />
        ) : (
          <>
            <Card className="relative overflow-hidden border-brand-cyan/20 p-6">
              <div className="relative flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-4">
                  <GlowIcon icon={Brain} size="lg" />
                  <div>
                    <div className="text-xs text-muted-foreground">Forecast for {locationName(locationId)} · next 7 days</div>
                    <div className="text-xl font-bold text-foreground">
                      <span className="text-brand-cyanText">{fc.summary.next7Orders.toLocaleString()} orders</span>
                      <span className="text-muted-foreground"> · </span>
                      <span className="text-foreground">{gbp(fc.summary.next7Revenue)}</span>
                      <span className="text-muted-foreground"> projected</span>
                    </div>
                  </div>
                </div>
                <Badge variant="secondary" className="gap-1.5"><Gauge className="h-3.5 w-3.5" /> {fc.summary.confidence}% confidence</Badge>
              </div>
            </Card>

            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <StatCard icon={ShoppingBag} label="Predicted orders (7d)" value={fc.summary.next7Orders.toLocaleString()} sub="vs typical week" />
              <StatCard icon={TrendingUp}  label="Predicted revenue (7d)" value={gbp(fc.summary.next7Revenue)} sub="net of VAT" />
              <StatCard icon={TrendingUp}  label="Busiest day" value={`${fc.summary.busiest?.dow} · +${fc.summary.busiest?.deltaPct}%`} sub={fc.summary.busiest?.date} />
              <StatCard icon={Users2}      label="Avg labour %" value={`${fc.summary.avgLabourPct}%`} sub={`target ≤ ${fc.summary.labourTarget}%`} />
            </div>

            <div>
              <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-brand-cyanText">Actionable prep callouts</h2>
              <div className="grid gap-3 md:grid-cols-2">
                {fc.callouts.map((c) => {
                  const Icon = CALLOUT_ICONS[c.icon] || Sparkles
                  return (
                    <Card key={c.id} className="flex items-start gap-3 p-6">
                      <GlowIcon icon={Icon} size="md" />
                      <div>
                        <div className="text-sm font-bold text-warning">{c.title}</div>
                        <div className="mt-1 text-sm leading-relaxed text-foreground/80">{c.detail}</div>
                      </div>
                    </Card>
                  )
                })}
              </div>
            </div>

            <Card className="p-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-brand-cyanText">Demand forecast · next 14 days</h2>
                  <p className="text-xs text-muted-foreground">Predicted revenue per day. Busy days highlighted, weekends marked</p>
                </div>
                <div className="flex items-center gap-3 text-xs text-muted-foreground">
                  <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-brand-gradient" /> Busy</span>
                  <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-brand-cyan/70" /> Typical</span>
                  <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-muted-foreground/40" /> Quiet</span>
                </div>
              </div>

              <div className="mt-6 flex items-end gap-1.5 sm:gap-2.5" style={{ height: 220 }}>
                {fc.daily.map((d) => {
                  const s = LEVEL_STYLE[d.level]
                  const h = Math.max(6, (d.predictedRevenue / maxRev) * 180)
                  const W = WEATHER_ICONS[d.weather.icon] || Cloud
                  return (
                    <div key={d.i} className="group flex min-w-0 flex-1 flex-col items-center justify-end gap-1.5">
                      <div className="text-[10px] font-semibold tabular-nums text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100">
                        {gbp(d.predictedRevenue)}
                      </div>
                      <div
                        className={cn('w-full rounded-md transition-all', s.bar, s.glow, d.weekend && 'ring-1 ring-foreground/20')}
                        style={{ height: h }}
                        title={`${d.date}: ~${d.predictedOrders} orders · ${gbp(d.predictedRevenue)} (${d.deltaPct >= 0 ? '+' : ''}${d.deltaPct}%)`}
                      />
                      <W className={cn('h-3.5 w-3.5', d.weather.icon === 'rain' ? 'text-brand-cyanText' : 'text-muted-foreground')} />
                      <div className="text-center leading-tight">
                        <div className="text-[10px] font-semibold text-foreground">{d.dow}</div>
                        <div className="text-[9px] text-muted-foreground">{d.date.split(' ')[1]}</div>
                      </div>
                    </div>
                  )
                })}
              </div>
            </Card>

            <div className="grid gap-4 lg:grid-cols-2">
              <Card
                onClick={() => navigate('/inventory')}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); navigate('/inventory') } }}
                className="group cursor-pointer p-6"
              >
                <div className="flex items-center gap-2">
                  <PackageX className="h-4 w-4 text-brand-cyanText" />
                  <h2 className="text-base font-bold text-brand-cyanText">Inventory forecast</h2>
                  <GoToPageLink className="ml-auto" />
                </div>
                <p className="mt-1 text-xs text-muted-foreground">Predicted usage & run-out dates for the items running down fastest</p>
                <div className="mt-4 space-y-2">
                  {runOutSoon.map((it) => (
                    <div key={it.name} className="flex items-center justify-between gap-3 rounded-lg border border-border/60 bg-background/40 p-3">
                      <div className="min-w-0">
                        <div className="truncate text-sm font-semibold text-foreground">{it.name}</div>
                        <div className="text-xs text-muted-foreground">
                          {it.inStock} {it.unit} left · ~{it.dailyUsage}/day · {it.supplier}
                        </div>
                      </div>
                      <div className="shrink-0 text-right">
                        <div className="text-sm font-semibold text-destructive">
                          {it.runOutDate ? `Out by ${it.runOutDate.split(' ').slice(1).join(' ')}` : '> 2 weeks'}
                        </div>
                        <div className="text-xs text-brand-cyanText">Order ~{it.suggestedQty} {it.unit}</div>
                      </div>
                    </div>
                  ))}
                  {runOutSoon.length === 0 && <p className="text-sm text-muted-foreground">No items forecast to run out in the next 14 days.</p>}
                </div>
              </Card>

              <Card
                onClick={() => navigate('/staff')}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); navigate('/staff') } }}
                className="group cursor-pointer p-6"
              >
                <div className="flex items-center gap-2">
                  <Users2 className="h-4 w-4 text-brand-cyanText" />
                  <h2 className="text-base font-bold text-brand-cyanText">Staffing suggestions</h2>
                  <GoToPageLink className="ml-auto" />
                </div>
                <p className="mt-1 text-xs text-muted-foreground">Recommended team per day to meet demand and hold labour ≤ {fc.summary.labourTarget}%</p>
                <div className="mt-4 space-y-1.5">
                  {fc.staffing.map((s) => (
                    <div key={s.date} className="flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-muted/40">
                      <div className="w-24 shrink-0">
                        <div className="text-sm font-semibold text-foreground">{s.dow}</div>
                        <div className="text-[10px] text-muted-foreground">{s.date.split(' ').slice(1).join(' ')}</div>
                      </div>
                      <div className="flex flex-1 items-center gap-1">
                        {Array.from({ length: s.recommendedStaff }).map((_, idx) => (
                          <span key={idx} className="h-5 w-2 rounded-sm bg-brand-gradient" />
                        ))}
                        <span className="ml-2 text-sm font-semibold tabular-nums text-foreground">{s.recommendedStaff}</span>
                        <span className="text-xs text-muted-foreground">staff · ~{s.predictedOrders} orders</span>
                      </div>
                      <Badge variant={s.status === 'high' ? 'warning' : 'success'}>{s.labourPct}% labour</Badge>
                    </div>
                  ))}
                </div>
              </Card>
            </div>

            {(() => {
              const rain = fc.weather.find((w) => w.icon === 'rain' && w.demandFactor >= 1.1)
              if (!rain) return null
              return (
                <Card className="flex items-start gap-3 p-6">
                  <CloudRain className="mt-0.5 h-5 w-5 shrink-0 text-brand-cyanText" />
                  <div className="text-sm">
                    <span className="font-semibold text-foreground">Seasonal factor, {rain.dow} {rain.date.split(' ').slice(1).join(' ')}:</span>{' '}
                    <span className="text-foreground/80">{rain.note}. We've already factored this into the demand and staffing figures above.</span>
                  </div>
                </Card>
              )
            })()}

            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <ArrowRight className="h-3.5 w-3.5" />
              Rule-based projection over live history, ready to swap in a trained forecasting model. Data-retention target: up to 3 years.
            </p>
          </>
        )}
      </div>

      {activeRec && (
        <RecDetailModal
          card={activeRec}
          onClose={() => setActiveRec(null)}
          onNavigate={(to) => { setActiveRec(null); navigate(to) }}
        />
      )}
    </div>
  )
}
