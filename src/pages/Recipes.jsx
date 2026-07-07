import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import {
  AlertCircle, Plus, Trash2, Check, Pencil, ShoppingBasket, LineChart as LineChartIcon,
  Sparkles, Trophy, TrendingUp, Lock, AlertTriangle, ChefHat,
} from 'lucide-react'
import { useApp } from '@/context/AppContext'
import { useCanSee } from '@/hooks/useCanSee'
import { pct, gbp, cn } from '@/lib/utils'
import { useQuery } from '@/hooks/useQuery'
import * as db from '@/lib/db'
import { LOCATIONS, activeLocations, ALL_LOCATIONS_ID } from '@/data/mockData'
import { periodRange, rangeMeta } from '@/lib/period'
import {
  loadRecipes, saveRecipe, deleteRecipe, newRecipeId,
  MENU_SECTIONS, ALLERGENS, DIETARY, DEFAULT_TARGET_MARGIN,
} from '@/lib/recipesStore'
import { recipeEconomics } from '@/lib/recipeCosting'
import { compatibleUnits, normaliseUnit } from '@/lib/units'
import { loadOrders } from '@/lib/ordersStore'
import { pairsForItem, itemTrendSeries } from '@/lib/orderAnalytics'
import PageHeader from '@/components/layout/PageHeader'
import { Modal } from '@/components/ui/modal'
import EmptyState from '@/components/ui/EmptyState'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import RangeTabs from '@/components/dashboard/RangeTabs'
import ChartSkeleton from '@/components/charts/ChartSkeleton'

const RevenueAreaChart = lazy(() => import('@/components/charts/RevenueAreaChart'))

const INPUT = 'h-9 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground focus:border-brand-cyan/60 focus:outline-none focus:ring-2 focus:ring-brand-cyan/20'

// Margin colour by favourability (healthy = good, thin = warning/danger).
const marginTone = (m) => (m == null ? 'text-muted-foreground' : m >= 60 ? 'text-success' : m >= 45 ? 'text-warning' : 'text-destructive')
const marginBar = (m) => (m == null ? 'bg-muted-foreground/30' : m >= 60 ? 'bg-success' : m >= 45 ? 'bg-warning' : 'bg-destructive')

function TagChips({ options, selected, onToggle }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((t) => {
        const on = selected.includes(t)
        return (
          <button key={t} type="button" onClick={() => onToggle(t)}
            className={cn('rounded-full border px-2.5 py-1 text-xs font-medium transition-colors',
              on ? 'border-brand-cyan/60 bg-brand-cyan/10 text-brand-cyanText' : 'border-border text-muted-foreground hover:bg-muted/40')}>
            {t}
          </button>
        )
      })}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Add / Edit recipe modal
// ---------------------------------------------------------------------------
function RecipeFormModal({ locationId, editing, existingDishes, onClose, onSaved }) {
  const isAll = locationId === ALL_LOCATIONS_ID
  const initialLoc = editing?.locationId || (isAll ? LOCATIONS[0].id : locationId)
  const [targetLocationId, setTargetLocationId] = useState(initialLoc)
  const targetLocationName = LOCATIONS.find((l) => l.id === targetLocationId)?.name

  const [form, setForm] = useState({
    name: editing?.dish || '',
    category: editing?.category || '',
    price: editing?.price != null ? String(editing.price) : '',
    targetMargin: editing?.targetMargin != null ? String(editing.targetMargin) : '',
  })
  const [allergens, setAllergens] = useState(editing?.allergens || [])
  const [dietary, setDietary] = useState(editing?.dietary || [])
  const [rows, setRows] = useState(() =>
    (editing?.linked?.length ? editing.linked : [{}]).map((l, i) => ({
      key: i + 1, itemId: l.itemId || '', qty: l.qty != null ? String(l.qty) : '', recipeUnit: l.recipeUnit || '',
    })),
  )
  const [inventory, setInventory] = useState([])
  const [invState, setInvState] = useState({ loading: true, error: null })
  const [error, setError] = useState(null)

  const set = (field, val) => setForm((f) => ({ ...f, [field]: val }))
  const toggle = (list, setList, t) => setList(list.includes(t) ? list.filter((x) => x !== t) : [...list, t])

  useEffect(() => {
    let active = true
    setInvState({ loading: true, error: null })
    db.fetchInventory(locationId).then(({ data, error: e }) => {
      if (!active) return
      if (e) { setInvState({ loading: false, error: e.message || 'Couldn’t load inventory' }); return }
      setInventory(data || [])
      setInvState({ loading: false, error: null })
    })
    return () => { active = false }
  }, [locationId])

  const invForTarget = useMemo(() => (isAll ? inventory.filter((i) => i.location === targetLocationName) : inventory), [inventory, isAll, targetLocationName])
  const itemById = useMemo(() => new Map(invForTarget.map((i) => [i.id, i])), [invForTarget])

  const setRow = (key, patch) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)))
  const addRow = () => setRows((rs) => [...rs, { key: Date.now() + Math.random(), itemId: '', qty: '', recipeUnit: '' }])
  const removeRow = (key) => setRows((rs) => (rs.length === 1 ? rs : rs.filter((r) => r.key !== key)))
  const pickItem = (key, itemId) => {
    const it = itemById.get(itemId)
    setRow(key, { itemId, recipeUnit: it ? normaliseUnit(it.unit) : '' })
  }

  // Build a draft recipe from the form for live costing preview.
  const draft = useMemo(() => ({
    linked: rows.filter((r) => r.itemId).map((r) => {
      const it = itemById.get(r.itemId)
      return { itemId: r.itemId, name: it?.name, invUnit: it?.unit, invCost: it?.cost, qty: parseFloat(r.qty) || 0, recipeUnit: r.recipeUnit }
    }),
    price: parseFloat(form.price) || 0,
    targetMargin: form.targetMargin,
  }), [rows, itemById, form.price, form.targetMargin])
  const econ = useMemo(() => recipeEconomics(draft, invForTarget), [draft, invForTarget])

  const submit = (evt) => {
    evt.preventDefault()
    const name = form.name.trim()
    if (!name) { setError('Recipe name is required'); return }
    const dup = existingDishes.some((d) => d.dish.toLowerCase() === name.toLowerCase() && (!isAll || d.location === targetLocationName) && d.id !== editing?.id)
    if (dup) { setError(`"${name}" already exists${isAll ? ` at ${targetLocationName}` : ''}.`); return }
    const price = parseFloat(form.price)
    if (String(form.price).trim() !== '' && (Number.isNaN(price) || price < 0)) { setError('Price must be 0 or more.'); return }

    const linked = rows.filter((r) => r.itemId).map((r, i) => {
      const it = itemById.get(r.itemId)
      return { itemId: r.itemId, name: it?.name, invUnit: it?.unit, invCost: it?.cost, qty: parseFloat(r.qty) || 0, recipeUnit: r.recipeUnit || normaliseUnit(it?.unit), position: i }
    })
    const rec = {
      id: editing?.id || newRecipeId(),
      _local: true,
      locationId: targetLocationId,
      location: targetLocationName,
      dish: name,
      category: form.category.trim(),
      price: Number.isFinite(price) ? price : 0,
      targetMargin: form.targetMargin === '' ? null : Number(form.targetMargin),
      allergens, dietary, linked,
      ingredients: linked.map((l) => l.name).filter(Boolean),
      createdAt: editing?.createdAt || Date.now(),
    }
    saveRecipe(rec)
    onSaved()
  }

  return (
    <Modal title={editing ? `Edit ${editing.dish}` : 'Add recipe'} onClose={onClose} wide>
      <form onSubmit={submit} className="space-y-5">
        {error && <div className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"><AlertCircle className="h-4 w-4 shrink-0" /> {error}</div>}

        {isAll && !editing && (
          <div>
            <label className="text-xs font-medium text-muted-foreground">Location *</label>
            <select value={targetLocationId} onChange={(e) => setTargetLocationId(e.target.value)} className={cn(INPUT, 'mt-1.5')}>
              {activeLocations().filter((l) => l.id !== ALL_LOCATIONS_ID).map((l) => <option key={l.id} value={l.id}>{l.name} · {l.city}</option>)}
            </select>
          </div>
        )}

        <div className="grid grid-cols-2 gap-4">
          <div className="col-span-2">
            <label className="text-xs font-medium text-muted-foreground">Recipe name *</label>
            <input className={cn(INPUT, 'mt-1.5')} value={form.name} onChange={(e) => set('name', e.target.value)} placeholder="e.g. Chicken Wings (6)" autoFocus />
          </div>
          <div>
            <label className="text-xs font-medium text-muted-foreground">Section</label>
            <select className={cn(INPUT, 'mt-1.5')} value={form.category} onChange={(e) => set('category', e.target.value)}>
              <option value="">Uncategorised</option>
              {MENU_SECTIONS.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>
          <div>
            <label className="text-xs font-medium text-muted-foreground">Menu price (£)</label>
            <input type="number" min="0" step="0.01" className={cn(INPUT, 'mt-1.5')} value={form.price} onChange={(e) => set('price', e.target.value)} placeholder="0.00" />
          </div>
        </div>

        {/* Tags */}
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="text-xs font-medium text-muted-foreground">Dietary</label>
            <div className="mt-1.5"><TagChips options={DIETARY} selected={dietary} onToggle={(t) => toggle(dietary, setDietary, t)} /></div>
          </div>
          <div>
            <label className="text-xs font-medium text-muted-foreground">Allergens</label>
            <div className="mt-1.5"><TagChips options={ALLERGENS} selected={allergens} onToggle={(t) => toggle(allergens, setAllergens, t)} /></div>
          </div>
        </div>

        {/* Linked ingredients */}
        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <div>
              <label className="text-xs font-medium text-muted-foreground">Linked ingredients</label>
              <p className="mt-0.5 text-[11px] text-muted-foreground">Pick a tracked inventory item + how much a portion uses. Cost is pulled live from Inventory.</p>
            </div>
            <Button type="button" size="sm" variant="outline" onClick={addRow}><Plus className="h-3.5 w-3.5" /> Add ingredient</Button>
          </div>
          {invState.error && <div className="mb-2 rounded-lg border border-border/60 bg-background/40 p-2.5 text-xs text-muted-foreground">{invState.error} — you can still save without ingredients.</div>}

          <div className="space-y-2">
            {rows.map((r) => {
              const it = itemById.get(r.itemId)
              const units = it ? compatibleUnits(it.unit) : []
              const line = econ.lines.find((l) => l.name === it?.name)
              return (
                <div key={r.key} className="flex flex-wrap items-center gap-2">
                  <select value={r.itemId} onChange={(e) => pickItem(r.key, e.target.value)} className={cn(INPUT, 'min-w-[180px] flex-1')} disabled={invState.loading}>
                    <option value="">{invState.loading ? 'Loading items…' : 'Select an ingredient…'}</option>
                    {invForTarget.map((i) => <option key={i.id} value={i.id}>{i.name} · {gbp(i.cost, { decimals: 2 })}/{i.unit}</option>)}
                  </select>
                  <input type="number" min="0" step="0.001" className={cn(INPUT, 'w-24')} value={r.qty} onChange={(e) => setRow(r.key, { qty: e.target.value })} placeholder="Qty" />
                  <select value={r.recipeUnit} onChange={(e) => setRow(r.key, { recipeUnit: e.target.value })} className={cn(INPUT, 'w-24')} disabled={!it}>
                    {units.length === 0 && <option value="">unit</option>}
                    {units.map((u) => <option key={u} value={u}>{u}</option>)}
                  </select>
                  <span className="w-16 shrink-0 text-right text-xs tabular-nums">
                    {line ? (line.convertible ? gbp(line.cost || 0, { decimals: 2 }) : <span className="text-destructive">n/a</span>) : '—'}
                  </span>
                  <button type="button" onClick={() => removeRow(r.key)} className="rounded-md p-1.5 text-muted-foreground hover:text-destructive disabled:opacity-30" disabled={rows.length === 1}><Trash2 className="h-4 w-4" /></button>
                </div>
              )
            })}
          </div>

          {econ.hasUnconvertible && (
            <div className="mt-2 flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> A recipe unit can't be converted to how its item is priced — fix the unit so the cost is accurate.
            </div>
          )}

          <div className="mt-3 flex items-center justify-between rounded-lg border border-brand-cyan/20 bg-brand-cyan/5 px-3 py-2 text-sm">
            <span className="text-muted-foreground">Cost / portion (live)</span>
            <span className="font-semibold tabular-nums">
              {gbp(econ.portionCost || 0, { decimals: 2 })}
              {econ.margin != null && <span className={cn('ml-2 text-xs font-normal', marginTone(econ.margin))}>{pct(econ.margin)} margin</span>}
            </span>
          </div>

          <div className="mt-3">
            <label className="text-xs font-medium text-muted-foreground">Target margin % <span className="text-muted-foreground/60">(blank = {DEFAULT_TARGET_MARGIN}%)</span></label>
            <input type="number" min="0" max="99" step="1" className={cn(INPUT, 'mt-1.5 w-32')} value={form.targetMargin} onChange={(e) => set('targetMargin', e.target.value)} placeholder={`${DEFAULT_TARGET_MARGIN}`} />
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-1">
          <Button size="sm" variant="ghost" type="button" onClick={onClose}>Cancel</Button>
          <Button size="sm" type="submit"><Check className="h-3.5 w-3.5" /> {editing ? 'Save changes' : 'Save recipe'}</Button>
        </div>
      </form>
    </Modal>
  )
}

// ---------------------------------------------------------------------------
// Recipe detail
// ---------------------------------------------------------------------------
function RecipeDetailModal({ recipe, econ, canSeeCosts, onEdit, onDelete, onClose }) {
  const [range, setRange] = useState('month')
  const orders = useMemo(() => loadOrders(), [])
  const trend = useMemo(() => itemTrendSeries(orders, recipe.dish, range), [orders, recipe.dish, range])
  const pairings = useMemo(() => pairsForItem(orders, recipe.dish), [orders, recipe.dish])
  const meta = rangeMeta(range)

  return (
    <Modal title={recipe.dish} onClose={onClose} wide>
      <div className="space-y-5">
        <div className="flex flex-wrap items-center gap-2">
          {recipe.category && <Badge variant="accent">{recipe.category}</Badge>}
          {(recipe.dietary || []).map((t) => <Badge key={t} variant="success">{t}</Badge>)}
          {(recipe.allergens || []).map((t) => <Badge key={t} variant="secondary">{t}</Badge>)}
        </div>

        {/* Economics */}
        {canSeeCosts ? (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              { label: 'Menu price', value: gbp(recipe.price, { decimals: 2 }) },
              { label: 'Cost / portion', value: econ.portionCost != null ? gbp(econ.portionCost, { decimals: 2 }) : '—' },
              { label: 'Profit / dish', value: econ.profit != null ? gbp(econ.profit, { decimals: 2 }) : '—', tone: 'text-success' },
              { label: 'Margin', value: econ.margin != null ? pct(econ.margin) : '—', tone: marginTone(econ.margin) },
            ].map((k) => (
              <div key={k.label} className="rounded-xl border border-border/60 bg-background/40 p-3">
                <div className="text-[11px] uppercase tracking-wide text-muted-foreground">{k.label}</div>
                <div className={cn('mt-0.5 text-lg font-bold tabular-nums text-foreground', k.tone)}>{k.value}</div>
              </div>
            ))}
          </div>
        ) : (
          <div className="rounded-lg border border-border/60 bg-background/40 px-4 py-3 text-sm text-muted-foreground"><Lock className="mr-1.5 inline h-3.5 w-3.5" /> Cost &amp; margin figures are restricted.</div>
        )}

        {/* Costing breakdown */}
        {canSeeCosts && econ.lines.length > 0 && (
          <div className="overflow-hidden rounded-lg border border-border/60">
            <table className="w-full text-left text-sm">
              <thead className="bg-muted/60"><tr className="text-[10px] uppercase tracking-wide text-muted-foreground">
                <th className="px-3 py-2 font-semibold">Ingredient</th><th className="px-3 py-2 text-right font-semibold">Qty</th>
                <th className="px-3 py-2 text-right font-semibold">Unit cost</th><th className="px-3 py-2 text-right font-semibold">Line cost</th></tr></thead>
              <tbody className="divide-y divide-border/50">
                {econ.lines.map((l, i) => (
                  <tr key={i}>
                    <td className="px-3 py-2 text-foreground">{l.name}{!l.matched && <span className="ml-1 text-[10px] text-muted-foreground">(unlinked)</span>}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{l.qty} {l.recipeUnit}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-muted-foreground">{gbp(l.unitCost, { decimals: 2 })}/{l.invUnit}</td>
                    <td className="px-3 py-2 text-right font-semibold tabular-nums">{l.convertible ? gbp(l.cost || 0, { decimals: 2 }) : <span className="text-destructive">unit mismatch</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Price suggestion */}
        {canSeeCosts && econ.belowTarget && econ.suggestedPrice != null && (
          <div className="flex items-start gap-2 rounded-lg border border-warning/30 bg-warning/10 px-3 py-2.5 text-sm">
            <TrendingUp className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
            <span className="text-foreground/85">Margin is <span className="font-semibold">{pct(econ.margin)}</span> vs a {pct(econ.targetMargin, { decimals: 0 })} target. Consider raising the price to <span className="font-semibold">{gbp(econ.suggestedPrice, { decimals: 2 })}</span> to restore it. <span className="text-muted-foreground">(advisory)</span></span>
          </div>
        )}

        {/* Order history */}
        <div className="rounded-xl border border-border/60 p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-foreground"><LineChartIcon className="h-4 w-4 text-brand-cyanText" /> Order history · {meta.label}</div>
            <RangeTabs range={range} setRange={setRange} />
          </div>
          {trend.length === 0 ? (
            <EmptyState title="No order history yet" hint="This dish's sales trend appears here once orders are captured." />
          ) : (
            <Suspense fallback={<ChartSkeleton height={200} />}><RevenueAreaChart data={trend.map((t) => ({ label: t.label, revenue: t.orders, orders: t.orders }))} xKey="label" interval={range === 'today' ? 1 : 0} height={200} /></Suspense>
          )}
        </div>

        {/* Basket */}
        <div className="rounded-xl border border-border/60 p-4">
          <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-foreground"><ShoppingBasket className="h-4 w-4 text-brand-cyanText" /> Typically bought with</div>
          {pairings.length === 0 ? (
            <EmptyState title="No pairing data yet" hint="Real 'bought with' rates appear once orders contain this dish alongside others." />
          ) : (
            <div className="space-y-2.5">
              {pairings.map((p) => (
                <div key={p.name} className="flex items-center gap-3">
                  <span className="w-40 shrink-0 truncate text-sm text-foreground" title={p.name}>{p.name}</span>
                  <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-brand-cyan" style={{ width: `${p.attach}%` }} /></div>
                  <span className="w-12 shrink-0 text-right text-sm font-semibold tabular-nums text-foreground">{p.attach}%</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between border-t pt-4">
          {recipe._local ? (
            <Button size="sm" variant="ghost" onClick={onDelete} className="text-destructive hover:bg-destructive/10"><Trash2 className="h-4 w-4" /> Delete</Button>
          ) : <span />}
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={onEdit}><Pencil className="h-3.5 w-3.5" /> Edit</Button>
            <Button size="sm" variant="ghost" onClick={onClose}>Close</Button>
          </div>
        </div>
      </div>
    </Modal>
  )
}

// ---------------------------------------------------------------------------
export default function Recipes() {
  const { locationId } = useApp()
  const canSeeCosts = useCanSee('pnl.financials')

  const { data: recipes, loading, error } = useQuery(() => db.fetchRecipes(locationId), [locationId])
  const { data: inventory } = useQuery(() => db.fetchInventory(locationId), [locationId])
  const { data: bestSellers } = useQuery(() => db.fetchBestSellers(locationId), [locationId])

  const [localRecipes, setLocalRecipes] = useState(() => loadRecipes())
  const reload = () => setLocalRecipes(loadRecipes())
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState(null)
  const [selected, setSelected] = useState(null)
  const [sectionFilter, setSectionFilter] = useState('all')
  const [tagFilter, setTagFilter] = useState('all')
  const [query, setQuery] = useState('')

  const inv = inventory || []
  const bs = bestSellers || []

  // Merge DB + local recipes (local overrides DB on location|dish).
  const merged = useMemo(() => {
    const locals = localRecipes.filter((r) => locationId === ALL_LOCATIONS_ID || r.locationId === locationId)
    const map = new Map()
    ;(recipes || []).forEach((r) => map.set(`${r.location}|${r.dish.toLowerCase()}`, r))
    locals.forEach((r) => map.set(`${r.location}|${r.dish.toLowerCase()}`, r))
    return [...map.values()]
  }, [recipes, localRecipes, locationId])

  // Live economics per recipe.
  const withEcon = useMemo(() => merged.map((r) => ({ r, econ: recipeEconomics(r, inv) })), [merged, inv])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return withEcon.filter(({ r }) => {
      if (sectionFilter !== 'all' && (r.category || 'Uncategorised') !== sectionFilter) return false
      if (tagFilter !== 'all' && !(r.dietary || []).includes(tagFilter)) return false
      if (q && !r.dish.toLowerCase().includes(q)) return false
      return true
    })
  }, [withEcon, sectionFilter, tagFilter, query])

  const sections = useMemo(() => {
    const map = new Map()
    filtered.forEach((x) => { const s = x.r.category || 'Uncategorised'; if (!map.has(s)) map.set(s, []); map.get(s).push(x) })
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]))
  }, [filtered])

  // Profit ranking (volume-weighted where best-seller qty exists).
  const ranking = useMemo(() => {
    const qtyByDish = new Map(bs.map((b) => [b.name.toLowerCase(), b.qty]))
    const scored = withEcon
      .filter(({ econ }) => econ.margin != null)
      .map(({ r, econ }) => ({ dish: r.dish, margin: econ.margin, profit: econ.profit, qty: qtyByDish.get(r.dish.toLowerCase()) || 0 }))
    const hasVolume = scored.some((s) => s.qty > 0)
    const byMargin = [...scored].sort((a, b) => (hasVolume ? (b.margin * b.qty) - (a.margin * a.qty) : b.margin - a.margin))
    return { top: byMargin.slice(0, 5), bottom: [...scored].sort((a, b) => a.margin - b.margin).slice(0, 5), hasVolume }
  }, [withEcon, bs])

  const dietaryInUse = useMemo(() => [...new Set(merged.flatMap((r) => r.dietary || []))], [merged])
  const avgMargin = filtered.length ? filtered.reduce((s, x) => s + (x.econ.margin || 0), 0) / filtered.filter((x) => x.econ.margin != null).length : 0

  const openEdit = (r) => { setEditing(r); setSelected(null); setFormOpen(true) }
  const removeRecipe = (r) => { if (confirm(`Delete ${r.dish}?`)) { deleteRecipe(r.id); setSelected(null); reload() } }

  return (
    <div>
      <PageHeader title="Recipes" description="Menu items · live ingredient cost, margin & profitability">
        {!loading && canSeeCosts && Number.isFinite(avgMargin) && <Badge variant="accent">Avg margin {pct(avgMargin)}</Badge>}
        <Button size="sm" onClick={() => { setEditing(null); setFormOpen(true) }}><Plus className="h-3.5 w-3.5" /> Add recipe</Button>
      </PageHeader>

      <div className="space-y-5 p-5 sm:p-8">
        {error && <div className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive"><AlertCircle className="h-4 w-4 shrink-0" /> {error}</div>}

        {/* Filters */}
        <div className="flex flex-wrap items-center gap-2">
          <select value={sectionFilter} onChange={(e) => setSectionFilter(e.target.value)} className="h-9 rounded-lg border bg-card px-3 text-sm font-medium">
            <option value="all">All sections</option>
            {['Uncategorised', ...MENU_SECTIONS].map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
          <select value={tagFilter} onChange={(e) => setTagFilter(e.target.value)} className="h-9 rounded-lg border bg-card px-3 text-sm font-medium">
            <option value="all">All diets</option>
            {(dietaryInUse.length ? dietaryInUse : DIETARY).map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search dish…" className="h-9 flex-1 rounded-lg border bg-card px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring sm:max-w-xs" />
        </div>

        {/* Profit ranking */}
        {!loading && canSeeCosts && ranking.top.length > 0 && (
          <div className="grid gap-4 lg:grid-cols-2">
            <Card className="p-6">
              <CardHeader className="p-0 pb-3"><CardTitle className="flex items-center gap-2 text-base"><Trophy className="h-4 w-4 text-amber-500" /> Most profitable</CardTitle></CardHeader>
              <div className="space-y-2">
                {ranking.top.map((d) => (
                  <div key={d.dish} className="flex items-center justify-between gap-3 text-sm">
                    <span className="truncate text-foreground">{d.dish}{ranking.hasVolume && d.qty > 0 && <span className="ml-1.5 text-xs text-muted-foreground">· {d.qty}/day</span>}</span>
                    <span className={cn('shrink-0 font-semibold tabular-nums', marginTone(d.margin))}>{pct(d.margin)} · {gbp(d.profit, { decimals: 2 })}</span>
                  </div>
                ))}
              </div>
            </Card>
            <Card className="p-6">
              <CardHeader className="p-0 pb-3"><CardTitle className="flex items-center gap-2 text-base"><TrendingUp className="h-4 w-4 text-destructive" /> Least profitable</CardTitle></CardHeader>
              <div className="space-y-2">
                {ranking.bottom.map((d) => (
                  <div key={d.dish} className="flex items-center justify-between gap-3 text-sm">
                    <span className="truncate text-foreground">{d.dish}</span>
                    <span className={cn('shrink-0 font-semibold tabular-nums', marginTone(d.margin))}>{pct(d.margin)} · {gbp(d.profit, { decimals: 2 })}</span>
                  </div>
                ))}
              </div>
              <p className="mt-3 text-[11px] text-muted-foreground">{ranking.hasVolume ? 'Ranked by margin × sales volume.' : 'Ranked by per-dish margin — volume-weighting activates once order data exists.'}</p>
            </Card>
          </div>
        )}

        {/* Recipe list, grouped by section */}
        {loading ? (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{Array.from({ length: 6 }).map((_, i) => <Card key={i} className="p-6"><Skeleton className="h-40 w-full" /></Card>)}</div>
        ) : filtered.length === 0 ? (
          <EmptyState icon={ChefHat} title="No recipes yet" hint="Use “Add recipe” to build your menu with inventory-linked ingredients." />
        ) : (
          sections.map(([section, items]) => (
            <div key={section}>
              <h2 className="mb-2 text-sm font-semibold uppercase tracking-wider text-muted-foreground">{section} · {items.length}</h2>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {items.map(({ r, econ }) => (
                  <Card key={r.id || `${r.location}-${r.dish}`} onClick={() => setSelected({ r, econ })} role="button" tabIndex={0}
                    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSelected({ r, econ }) } }}
                    className="group flex cursor-pointer flex-col p-6">
                    <div className="flex items-start justify-between gap-2">
                      <CardTitle className="text-base leading-tight">{r.dish}</CardTitle>
                      {canSeeCosts && econ.margin != null && <span className={cn('shrink-0 text-sm font-bold tabular-nums', marginTone(econ.margin))}>{pct(econ.margin)}</span>}
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      {locationId === 'all' && <span className="text-xs text-muted-foreground">{r.location}</span>}
                      {r._local && <span className="rounded-full bg-brand-cyan/10 px-1.5 py-0.5 text-[10px] font-semibold text-brand-cyanText">New</span>}
                      {(r.dietary || []).slice(0, 3).map((t) => <Badge key={t} variant="success" className="px-1.5 py-0 text-[10px]">{t}</Badge>)}
                    </div>
                    {econ.hasUnconvertible && <div className="mt-2 flex items-center gap-1 text-[11px] text-destructive"><AlertTriangle className="h-3 w-3" /> unit mismatch — check ingredients</div>}
                    <div className="mt-auto space-y-2 border-t pt-3 text-sm">
                      <div className="flex justify-between"><span className="text-muted-foreground">Menu price</span><span className="font-semibold tabular-nums">{gbp(r.price, { decimals: 2 })}</span></div>
                      {canSeeCosts ? (<>
                        <div className="flex justify-between"><span className="text-muted-foreground">Cost / portion</span><span className="tabular-nums">{econ.portionCost != null ? gbp(econ.portionCost, { decimals: 2 }) : '—'}</span></div>
                        <div className="flex justify-between"><span className="text-muted-foreground">Profit / dish</span><span className="font-semibold tabular-nums text-success">{econ.profit != null ? gbp(econ.profit, { decimals: 2 }) : '—'}</span></div>
                        <div className="pt-1"><div className="h-2 w-full overflow-hidden rounded-full bg-muted"><div className={cn('h-full rounded-full', marginBar(econ.margin))} style={{ width: `${Math.max(0, Math.min(100, econ.margin || 0))}%` }} /></div></div>
                      </>) : (
                        <div className="flex items-center gap-1.5 text-xs text-muted-foreground"><Lock className="h-3.5 w-3.5" /> Cost &amp; margin restricted</div>
                      )}
                    </div>
                  </Card>
                ))}
              </div>
            </div>
          ))
        )}
      </div>

      {formOpen && (
        <RecipeFormModal locationId={locationId} editing={editing} existingDishes={merged}
          onClose={() => setFormOpen(false)} onSaved={() => { setFormOpen(false); reload() }} />
      )}
      {selected && (
        <RecipeDetailModal recipe={selected.r} econ={selected.econ} canSeeCosts={canSeeCosts}
          onEdit={() => openEdit(selected.r)} onDelete={() => removeRecipe(selected.r)} onClose={() => setSelected(null)} />
      )}
    </div>
  )
}
