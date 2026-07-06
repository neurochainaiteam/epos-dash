import { createPortal } from 'react-dom'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle, PackageCheck, PackageX, Upload, ScanLine, Receipt, History,
  Send, Truck, X, Check, TrendingUp, TrendingDown, Sparkles, Image as ImageIcon,
  AlertCircle, Plus, Pencil, Trash2, ChevronDown, Search, ChevronUp, ChevronsUpDown, PackagePlus,
} from 'lucide-react'
import { useApp } from '@/context/AppContext'
import { simulateOcrScan, LOCATIONS, ALL_LOCATIONS_ID } from '@/data/mockData'
import { gbp, cn } from '@/lib/utils'
import { parsePack } from '@/lib/units'
import { useQuery } from '@/hooks/useQuery'
import * as db from '@/lib/db'
import PageHeader from '@/components/layout/PageHeader'
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import GlowIcon from '@/components/ui/GlowIcon'
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@/components/ui/table'
import { Skeleton } from '@/components/ui/skeleton'

// Standard units for a UK takeaway/restaurant. Shown in the unit selector that's
// attached to the Order Amount input. Default selection is the first entry (kg).
const UNIT_PRESETS = ['kg', 'g', 'L', 'ml', 'each', 'case', 'box', 'pack', 'bottle', 'tin/can', 'bag', 'portion']

// Units that hold a number of individual items — you can set "how many per pack"
// so waste/usage can be logged as whole packs OR as individual "each" units.
const PACKABLE_UNITS = ['case', 'box', 'pack', 'bag']

// How long a deleted item can be undone before the DB delete is committed.
const UNDO_MS = 5000

const INPUT_CLS =
  'h-9 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground focus:border-brand-cyan/60 focus:outline-none focus:ring-2 focus:ring-brand-cyan/20'

function stockState(item) {
  if (item.inStock === 0) return { label: 'Out of stock', variant: 'destructive' }
  if (item.inStock < item.par) return { label: 'Below par', variant: 'warning' }
  return { label: 'In stock', variant: 'success' }
}

// Severity rank for sorting the Status column: most urgent (out of stock) first.
function statusRank(item) {
  if (item.inStock === 0) return 0
  if (item.inStock < item.par) return 1
  return 2
}

// Clickable column header that drives table sorting + shows the active indicator.
function SortHead({ label, sortKey, sort, onSort, align = 'left' }) {
  const active = sort.key === sortKey
  const Icon = active ? (sort.dir === 'asc' ? ChevronUp : ChevronDown) : ChevronsUpDown
  return (
    <TableHead className={align === 'right' ? 'text-right' : undefined}>
      <button
        type="button"
        onClick={() => onSort(sortKey)}
        className={cn(
          'inline-flex items-center gap-1 transition-colors hover:text-foreground',
          align === 'right' && 'flex-row-reverse',
          active ? 'text-foreground' : 'text-muted-foreground',
        )}
      >
        {label}
        <Icon className={cn('h-3.5 w-3.5', active ? 'text-brand-cyanText' : 'opacity-40')} />
      </button>
    </TableHead>
  )
}

// ---------------------------------------------------------------------------
// Shared modal shell
// ---------------------------------------------------------------------------
function Modal({ title, onClose, children, wide }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-4" onClick={onClose}>
      <div
        className={cn('max-h-[92vh] w-full overflow-y-auto rounded-t-2xl border border-border bg-card shadow-xl animate-fade-in sm:rounded-2xl', wide ? 'sm:max-w-3xl' : 'sm:max-w-xl')}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sticky top-0 z-10 flex items-center justify-between border-b bg-card px-5 py-3.5">
          <h3 className="text-base font-bold text-foreground">{title}</h3>
          <button onClick={onClose} className="rounded-md p-1.5 text-muted-foreground hover:bg-muted/50 hover:text-foreground">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Searchable combobox — renders dropdown via portal to escape modal overflow
// ---------------------------------------------------------------------------
function SearchableDropdown({ value, onChange, options, placeholder, createPrefix, onCreateNew, loading = false, error = null, emptyLabel }) {
  const [query, setQuery] = useState(value || '')
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState(null)
  const inputRef = useRef(null)
  const dropdownRef = useRef(null)

  // Sync display text when value is set externally (e.g. after new-supplier save)
  useEffect(() => {
    if (!open) setQuery(value || '')
  }, [value, open])

  // Close on outside click
  useEffect(() => {
    if (!open) return
    function handler(e) {
      if (
        !inputRef.current?.contains(e.target) &&
        !dropdownRef.current?.contains(e.target)
      ) {
        setOpen(false)
        setQuery(value || '')
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [open, value])

  function openDropdown() {
    const rect = inputRef.current?.getBoundingClientRect()
    if (rect) setPos({ top: rect.bottom + 2, left: rect.left, width: rect.width })
    setOpen(true)
  }

  const filtered = useMemo(
    () => options.filter((o) => o.toLowerCase().includes(query.toLowerCase())),
    [options, query],
  )
  const showCreate =
    query.trim() && !options.some((o) => o.toLowerCase() === query.toLowerCase().trim())

  function select(opt) {
    onChange(opt)
    setQuery(opt)
    setOpen(false)
  }

  function handleCreateNew() {
    const val = query.trim()
    if (onCreateNew) {
      onCreateNew(val)
      setOpen(false)
    } else {
      select(val)
    }
  }

  return (
    <div className="relative">
      <div className="relative">
        <input
          ref={inputRef}
          value={query}
          onChange={(e) => { setQuery(e.target.value); if (!open) openDropdown(); }}
          onFocus={openDropdown}
          placeholder={placeholder}
          className={cn(INPUT_CLS, 'pr-8')}
          autoComplete="off"
        />
        <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
      </div>

      {open && pos && (filtered.length > 0 || showCreate || loading || error || options.length === 0) && createPortal(
        <div
          ref={dropdownRef}
          style={{ position: 'fixed', top: pos.top, left: pos.left, width: pos.width, zIndex: 9999 }}
          className="max-h-48 overflow-y-auto rounded-lg border border-border bg-card shadow-xl"
          onMouseDown={(e) => e.preventDefault()}
        >
          {loading ? (
            <div className="flex items-center gap-2 px-3 py-2.5 text-sm text-muted-foreground">
              <span className="h-3 w-3 animate-spin rounded-full border-2 border-muted-foreground/30 border-t-muted-foreground" />
              Loading…
            </div>
          ) : error ? (
            <div className="px-3 py-2.5 text-sm text-muted-foreground">{error} — you can still type a new one.</div>
          ) : (
            <>
              {filtered.length === 0 && !showCreate && (
                <div className="px-3 py-2.5 text-sm text-muted-foreground">
                  {options.length === 0 ? (emptyLabel || 'No options yet — type to add one') : 'No results'}
                </div>
              )}
              {filtered.map((opt) => (
                <button
                  key={opt}
                  type="button"
                  onClick={() => select(opt)}
                  className={cn(
                    'flex w-full px-3 py-2 text-left text-sm text-foreground hover:bg-muted/50',
                    opt === value && 'font-medium text-brand-cyanText',
                  )}
                >
                  {opt}
                </button>
              ))}
              {showCreate && (
                <button
                  type="button"
                  onClick={handleCreateNew}
                  className="flex w-full items-center gap-1.5 border-t border-border/60 px-3 py-2 text-left text-sm text-brand-cyanText hover:bg-muted/50"
                >
                  <Plus className="h-3.5 w-3.5 shrink-0" />
                  {createPrefix || 'Create'}: &ldquo;{query.trim()}&rdquo;
                </button>
              )}
            </>
          )}
        </div>,
        document.body,
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// New supplier sub-modal (renders via portal so it sits above everything)
// ---------------------------------------------------------------------------
function NewSupplierModal({ initialName, onClose, onSaved }) {
  const [form, setForm] = useState({
    name: initialName || '',
    email: '',
    phone: '',
    leadDays: '3',
    accountRef: '',
  })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)

  function set(field, val) { setForm((f) => ({ ...f, [field]: val })) }

  async function submit(evt) {
    evt.preventDefault()
    if (!form.name.trim()) { setError('Supplier name is required'); return }
    setSaving(true)
    setError(null)
    const { error: e } = await db.insertSupplier({
      name:       form.name.trim(),
      email:      form.email.trim(),
      phone:      form.phone.trim(),
      leadDays:   parseInt(form.leadDays, 10) || 3,
      accountRef: form.accountRef.trim(),
    })
    if (e) { setError(e.message); setSaving(false); return }
    onSaved(form.name.trim())
  }

  return createPortal(
    <div className="fixed inset-0 z-[9998] flex items-center justify-center bg-black/50 p-4" onClick={onClose}>
      <div
        className="w-full max-w-md rounded-2xl border border-border bg-card shadow-2xl animate-fade-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b px-5 py-3.5">
          <h3 className="text-base font-bold text-foreground">New supplier</h3>
          <button onClick={onClose} className="rounded-md p-1.5 text-muted-foreground hover:bg-muted/50 hover:text-foreground">
            <X className="h-5 w-5" />
          </button>
        </div>
        <form onSubmit={submit} className="space-y-3 p-5">
          {error && (
            <div className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
              <AlertCircle className="h-4 w-4 shrink-0" /> {error}
            </div>
          )}
          <div>
            <label className="text-xs font-medium text-muted-foreground">Supplier name *</label>
            <input className={cn(INPUT_CLS, 'mt-1')} value={form.name} onChange={(e) => set('name', e.target.value)} autoFocus />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium text-muted-foreground">Email</label>
              <input type="email" className={cn(INPUT_CLS, 'mt-1')} value={form.email} onChange={(e) => set('email', e.target.value)} placeholder="orders@supplier.com" />
            </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground">Phone</label>
              <input className={cn(INPUT_CLS, 'mt-1')} value={form.phone} onChange={(e) => set('phone', e.target.value)} placeholder="+44 …" />
            </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground">Lead days</label>
              <input type="number" min="0" className={cn(INPUT_CLS, 'mt-1')} value={form.leadDays} onChange={(e) => set('leadDays', e.target.value)} />
            </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground">Account ref</label>
              <input className={cn(INPUT_CLS, 'mt-1')} value={form.accountRef} onChange={(e) => set('accountRef', e.target.value)} placeholder="ACC-001" />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <Button size="sm" variant="ghost" type="button" onClick={onClose}>Cancel</Button>
            <Button size="sm" type="submit" disabled={saving}>
              <Check className="h-3.5 w-3.5" /> {saving ? 'Saving…' : 'Save supplier'}
            </Button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  )
}

// ---------------------------------------------------------------------------
// Shared item form fields (used by both Add and Edit modals)
// ---------------------------------------------------------------------------
function ItemFormFields({ form, set, categories, suppliers, onCreateSupplier, nameReadOnly, existingItems = [], onNameSelect, suggestionsLoading = false, suggestionsError = null, reorderPlaceholder = 'Auto (40% of par)', showOpeningExpiry = false, stockReadOnly = false }) {
  const existingNames = useMemo(() => existingItems.map((i) => i.name), [existingItems])

  // Live derived values for the par / reorder row.
  const parNum   = parseFloat(form.par)
  const orderNum = parseFloat(form.inStock)
  // Reorder Point is always auto = 40% of par level (read-only display, updates live with par).
  const reorderAuto = Number.isFinite(parNum) && parNum > 0 ? Math.round(parNum * 0.4) : null
  // Par as a % of order amount — null (hidden) when order amount is empty or 0, so no NaN / divide-by-zero.
  const parPct = Number.isFinite(parNum) && parNum >= 0 && Number.isFinite(orderNum) && orderNum > 0
    ? Math.round((parNum / orderNum) * 1000) / 10   // one decimal; .0 dropped on display
    : null
  // The amount field is "Order Amount" when adding, "Current Stock" when editing.
  const amountNoun = stockReadOnly ? 'current stock' : 'order amount'
  // Unit options for the selector attached to Order Amount. Include the item's
  // current unit if it's a legacy value outside the standard list, so editing
  // never silently changes it.
  // The stored unit may embed a pack size ("case(24)"). Split it so the selector
  // shows the base unit and a separate "per pack" field carries the count.
  const { unit: baseUnit, per: perPack } = parsePack(form.unit)
  const isPackable = PACKABLE_UNITS.includes(baseUnit)
  const unitOptions = (!baseUnit || UNIT_PRESETS.includes(baseUnit)) ? UNIT_PRESETS : [baseUnit, ...UNIT_PRESETS]
  // Rebuild form.unit from a base unit + optional pack count.
  const setUnitParts = (base, per) => {
    const n = Number(per)
    set('unit', PACKABLE_UNITS.includes(base) && n > 0 ? `${base}(${n})` : base)
  }

  return (
    <div className="grid grid-cols-2 items-stretch gap-4">
      {/* Name */}
      <div className="col-span-2 flex flex-col">
        <div className="mb-1.5">
          <label className="text-xs font-medium text-muted-foreground">Item Name {!nameReadOnly && '*'}</label>
          <p className="mt-0.5 text-[11px] leading-tight text-muted-foreground">What is this ingredient or product called?</p>
        </div>
        {nameReadOnly ? (
          <div className="mt-auto flex h-9 items-center rounded-lg border border-border/50 bg-muted/30 px-3 text-sm font-medium text-foreground">
            {form.name}
          </div>
        ) : (
          <div className="mt-auto">
            <SearchableDropdown
              value={form.name}
              onChange={(v) => { set('name', v); if (onNameSelect) onNameSelect(v) }}
              options={existingNames}
              placeholder="e.g. Mozzarella"
            />
          </div>
        )}
      </div>

      {/* Category — spans full width in the add flow (where the Order Amount row
          pairs with Opening Stock Expiry) so the grid stays balanced now that the
          standalone Unit field is gone. In edit it pairs with Order Amount. */}
      <div className={cn('flex flex-col', showOpeningExpiry && 'col-span-2')}>
        <div className="mb-1.5">
          <label className="text-xs font-medium text-muted-foreground">Category</label>
          <p className="mt-0.5 text-[11px] leading-tight text-muted-foreground">Group this item so it&apos;s easier to find. For example: Dairy, Meat, Packaging.</p>
        </div>
        <div className="mt-auto">
          <SearchableDropdown
            value={form.category}
            onChange={(v) => set('category', v)}
            options={categories}
            placeholder="e.g. Dairy"
            createPrefix="Create new category"
            loading={suggestionsLoading}
            error={suggestionsError}
            emptyLabel="No categories yet — type to add one"
          />
        </div>
      </div>

      {/* Order amount / current stock — number input with the unit selector
          attached to its trailing edge (the unit is saved as the item's unit). */}
      <div className="flex flex-col">
        <div className="mb-1.5">
          <label className="text-xs font-medium text-muted-foreground">{stockReadOnly ? 'Current Stock (total)' : 'Order Amount'}</label>
          <p className="mt-0.5 text-[11px] leading-tight text-muted-foreground">
            {stockReadOnly
              ? 'Total across all batches — change it via Receive delivery or Use stock. The unit stays editable here.'
              : 'How much stock came in, and its unit. This becomes the first batch.'}
          </p>
        </div>
        <div className="mt-auto flex overflow-hidden rounded-lg border border-border focus-within:border-brand-cyan/60 focus-within:ring-2 focus-within:ring-brand-cyan/20">
          {stockReadOnly ? (
            <div className="flex h-9 flex-1 items-center bg-muted/30 px-3 text-sm font-medium text-foreground">{form.inStock}</div>
          ) : (
            <input
              type="number"
              min="0"
              step="0.001"
              className="h-9 flex-1 bg-background px-3 text-sm text-foreground outline-none"
              value={form.inStock}
              onChange={(e) => set('inStock', e.target.value)}
              placeholder="0"
            />
          )}
          <select
            value={baseUnit}
            onChange={(e) => setUnitParts(e.target.value, perPack)}
            aria-label="Unit"
            className="h-9 shrink-0 cursor-pointer border-l border-border bg-muted/50 px-2 text-sm text-foreground outline-none"
          >
            {unitOptions.map((u) => <option key={u} value={u}>{u}</option>)}
          </select>
        </div>
        {isPackable && (
          <div className="mt-2 flex items-center gap-2">
            <label className="text-[11px] text-muted-foreground">Units per {baseUnit} (optional):</label>
            <input
              type="number"
              min="1"
              step="1"
              value={perPack ?? ''}
              onChange={(e) => setUnitParts(baseUnit, e.target.value)}
              placeholder="e.g. 24"
              className="h-8 w-20 rounded-lg border border-border bg-background px-2 text-sm text-foreground outline-none focus:border-brand-cyan/60 focus:ring-2 focus:ring-brand-cyan/20"
            />
            <span className="text-[11px] text-muted-foreground">lets you log individual units as waste</span>
          </div>
        )}
      </div>

      {/* Opening-stock expiry (add flow only) */}
      {showOpeningExpiry && (
        <div className="flex flex-col">
          <div className="mb-1.5">
            <label className="text-xs font-medium text-muted-foreground">Opening Stock Expiry</label>
            <p className="mt-0.5 text-[11px] leading-tight text-muted-foreground">Optional. Expiry for the opening batch — leave blank if it doesn&apos;t expire.</p>
          </div>
          <input
            type="date"
            className={cn(INPUT_CLS, 'mt-auto')}
            value={form.openingExpiry || ''}
            onChange={(e) => set('openingExpiry', e.target.value)}
          />
        </div>
      )}

      {/* Par level */}
      <div className="flex flex-col">
        <div className="mb-1.5">
          <label className="text-xs font-medium text-muted-foreground">Par Level</label>
          <p className="mt-0.5 text-[11px] leading-tight text-muted-foreground">The minimum amount you need before reordering. You will be alerted when stock drops below this.</p>
        </div>
        <input
          type="number"
          min="0"
          step="0.001"
          className={cn(INPUT_CLS, 'mt-auto')}
          value={form.par}
          onChange={(e) => set('par', e.target.value)}
          placeholder="0"
        />
        {/* Live: par as a % of order amount (hidden when order amount empty/0) */}
        <p className="mt-1 text-[11px] leading-tight text-brand-cyan">
          {parPct != null ? `= ${parPct}% of ${amountNoun}` : ' '}
        </p>
      </div>

      {/* Reorder point — auto-calculated (40% of par level), read-only */}
      <div className="flex flex-col">
        <div className="mb-1.5">
          <label className="text-xs font-medium text-muted-foreground">Reorder Point</label>
          <p className="mt-0.5 text-[11px] leading-tight text-muted-foreground">Set automatically to 40% of par level. When stock drops to here, it&apos;s flagged to reorder.</p>
        </div>
        <div
          aria-readonly="true"
          title="Auto-calculated from par level (40%)"
          className="mt-auto flex h-9 cursor-not-allowed select-none items-center rounded-lg border border-border/50 bg-muted/30 px-3 text-sm font-medium text-muted-foreground"
        >
          {reorderAuto != null ? (
            <><span className="text-foreground">{reorderAuto}</span><span className="ml-1 text-muted-foreground">{form.unit}</span></>
          ) : (
            <span className="text-muted-foreground/60">—</span>
          )}
        </div>
        {/* spacer to keep this cell's box level with the Par input above its live % line */}
        <p className="mt-1 text-[11px] leading-tight text-muted-foreground">{' '}</p>
      </div>

      {/* Cost per unit */}
      <div className="flex flex-col">
        <div className="mb-1.5">
          <label className="text-xs font-medium text-muted-foreground">Cost Per Unit</label>
          <p className="mt-0.5 text-[11px] leading-tight text-muted-foreground">How much does one unit cost you? Enter numbers only, for example: 8 or 8.50.</p>
        </div>
        <div className="mt-auto flex overflow-hidden rounded-lg border border-border focus-within:border-brand-cyan/60 focus-within:ring-2 focus-within:ring-brand-cyan/20">
          <span className="flex h-9 shrink-0 items-center border-r border-border bg-muted/50 px-2.5 text-sm text-muted-foreground">£</span>
          <input
            type="number"
            min="0"
            step="0.01"
            className="h-9 flex-1 bg-background px-3 text-sm text-foreground outline-none"
            value={form.cost}
            onChange={(e) => set('cost', e.target.value.replace('£', ''))}
            onBlur={(e) => {
              const n = parseFloat(e.target.value)
              if (!isNaN(n)) set('cost', n.toFixed(2))
            }}
            placeholder="0.00"
          />
        </div>
      </div>

      {/* Supplier */}
      <div className="flex flex-col">
        <div className="mb-1.5">
          <label className="text-xs font-medium text-muted-foreground">Supplier</label>
          <p className="mt-0.5 text-[11px] leading-tight text-muted-foreground">Who do you order this from?</p>
        </div>
        <div className="mt-auto">
          <SearchableDropdown
            value={form.supplier}
            onChange={(v) => set('supplier', v)}
            options={suppliers}
            placeholder="e.g. Fresh Foods Ltd"
            createPrefix="Create new supplier"
            onCreateNew={onCreateSupplier}
            loading={suggestionsLoading}
            error={suggestionsError}
            emptyLabel="No saved suppliers yet — type to add one"
          />
        </div>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Edit item modal (full edit — all fields)
// ---------------------------------------------------------------------------
function EditItemModal({ item, locationId, onClose, onSaved, userId, items = [] }) {
  const [form, setForm] = useState({
    name:         item.name,
    category:     item.category || '',
    unit:         item.unit || 'each',
    inStock:      String(item.inStock),
    par:          String(item.par),
    reorderPoint: '',   // blank = keep current; placeholder shows the effective value
    cost:         item.cost.toFixed(2),
    supplier:     item.supplier || '',
  })
  const [categories, setCategories] = useState([])
  const [suppliers, setSuppliers]   = useState([])
  const [suggest, setSuggest]       = useState({ loading: true, error: null })
  const [newSupplierOpen, setNewSupplierOpen]           = useState(false)
  const [newSupplierInitialName, setNewSupplierInitialName] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError]   = useState(null)

  useEffect(() => {
    let active = true
    async function load() {
      setSuggest({ loading: true, error: null })
      const [catRes, supRes] = await Promise.all([
        db.fetchDistinctCategories(locationId),
        db.fetchAllSuppliers(),
      ])
      if (!active) return
      if (!catRes.error) setCategories(catRes.data || [])
      if (!supRes.error) setSuppliers((supRes.data || []).map((s) => s.name))
      setSuggest({ loading: false, error: (catRes.error || supRes.error) ? 'Couldn’t load suggestions' : null })
    }
    load()
    return () => { active = false }
  }, [locationId])

  function set(field, val) { setForm((f) => ({ ...f, [field]: val })) }

  function handleCreateSupplier(typedName) {
    setNewSupplierInitialName(typedName)
    setNewSupplierOpen(true)
  }

  async function save() {
    const trimmedName = form.name.trim()
    if (!trimmedName) { setError('Item name is required'); return }
    // No other item at this location may share the name (the item itself is excluded).
    const isAll = locationId === ALL_LOCATIONS_ID
    const siblings = items.filter((i) => i.id !== item.id && (!isAll || i.location === item.location))
    if (siblings.some((i) => i.name.toLowerCase() === trimmedName.toLowerCase())) {
      setError(`"${trimmedName}" is already tracked${isAll ? ` at ${item.location}` : ''}. Choose a different name.`)
      return
    }

    // Numeric fields are optional (blank → 0) but must be valid, non-negative
    // numbers when provided — same rules as the add modal.
    for (const [field, label] of [
      ['par', 'Par level'],
      ['reorderPoint', 'Reorder point'],
      ['cost', 'Cost per unit'],
    ]) {
      const raw = String(form[field]).trim()
      if (raw === '') continue
      const n = Number(raw)
      if (Number.isNaN(n) || n < 0) { setError(`${label} must be a number of 0 or more.`); return }
    }

    setSaving(true)
    setError(null)
    const cost = parseFloat(form.cost)
    // inStock is omitted — it's the trigger-maintained sum of batches now.
    const { data, error: e } = await db.updateInventoryItem(item.id, {
      name:      trimmedName,
      par:       parseFloat(form.par) || 0,
      cost:      isNaN(cost) ? 0 : Math.round(cost * 10000) / 10000,
      category:  form.category || null,
      unit:      form.unit || 'each',
      supplier:  form.supplier || '',
      updatedBy: userId,
      ...(form.reorderPoint.trim() !== '' ? { reorderPoint: parseFloat(form.reorderPoint) } : {}),
    })
    if (e) {
      // Surface a friendly message instead of the raw Postgres error.
      const msg = e.code === '23505'
        ? 'That change conflicts with an existing item.'
        : (e.message || 'Could not save changes. Please try again.')
      setError(msg)
      setSaving(false)
      return
    }
    onSaved(data)
  }

  return (
    <>
      <Modal title="Edit item" onClose={onClose}>
        <div className="space-y-5">
          {error && (
            <div className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
              <AlertCircle className="h-4 w-4 shrink-0" /> {error}
            </div>
          )}
          <ItemFormFields
            form={form}
            set={set}
            categories={categories}
            suppliers={suppliers}
            onCreateSupplier={handleCreateSupplier}
            existingItems={items.filter((i) => i.id !== item.id)}
            suggestionsLoading={suggest.loading}
            suggestionsError={suggest.error}
            reorderPlaceholder={`Auto: ${item.reorderPoint}`}
            stockReadOnly
          />
          <div className="flex justify-end gap-2 pt-1">
            <Button size="sm" variant="ghost" onClick={onClose}>Cancel</Button>
            <Button size="sm" onClick={save} disabled={saving}>
              <Check className="h-3.5 w-3.5" /> {saving ? 'Saving…' : 'Save changes'}
            </Button>
          </div>
        </div>
      </Modal>

      {newSupplierOpen && (
        <NewSupplierModal
          initialName={newSupplierInitialName}
          onClose={() => setNewSupplierOpen(false)}
          onSaved={(name) => {
            setNewSupplierOpen(false)
            set('supplier', name)
            setSuppliers((prev) => [...new Set([...prev, name])].sort())
          }}
        />
      )}
    </>
  )
}

// ---------------------------------------------------------------------------
// Add item modal
// ---------------------------------------------------------------------------
function AddItemModal({ locationId, onClose, onSaved, userId, items = [] }) {
  const [form, setForm] = useState({
    name: '', category: '', unit: 'kg', inStock: '', openingExpiry: '', par: '', reorderPoint: '', cost: '', supplier: '',
  })
  const [categories, setCategories] = useState([])
  const [suppliers, setSuppliers]   = useState([])
  const [suggest, setSuggest]       = useState({ loading: true, error: null })
  const [newSupplierOpen, setNewSupplierOpen]               = useState(false)
  const [newSupplierInitialName, setNewSupplierInitialName] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError]   = useState(null)

  // In the "All locations" view there's no implicit branch to add to, so the
  // user must pick one explicitly. Otherwise the active location is the target.
  const isAll = locationId === ALL_LOCATIONS_ID
  const [targetLocationId, setTargetLocationId] = useState(
    isAll ? LOCATIONS[0].id : locationId,
  )
  const targetLocationName = LOCATIONS.find((l) => l.id === targetLocationId)?.name

  // Duplicate check must be scoped to the *target* branch — the unique key is
  // (location_id, name), so the same name is fine across different locations.
  const itemsAtTarget = isAll
    ? items.filter((i) => i.location === targetLocationName)
    : items

  useEffect(() => {
    let active = true
    async function load() {
      setSuggest({ loading: true, error: null })
      const [catRes, supRes] = await Promise.all([
        db.fetchDistinctCategories(locationId),
        db.fetchAllSuppliers(),
      ])
      if (!active) return
      if (!catRes.error) setCategories(catRes.data || [])
      if (!supRes.error) setSuppliers((supRes.data || []).map((s) => s.name))
      setSuggest({ loading: false, error: (catRes.error || supRes.error) ? 'Couldn’t load suggestions' : null })
    }
    load()
    return () => { active = false }
  }, [locationId])

  function set(field, val) { setForm((f) => ({ ...f, [field]: val })) }

  // When an existing item name is selected from autocomplete, pre-fill other fields
  function handleNameSelect(name) {
    const existing = items.find((i) => i.name.toLowerCase() === name.toLowerCase())
    if (existing) {
      setForm((f) => ({
        ...f,
        name,
        category: existing.category || '',
        unit:     existing.unit || 'each',
        par:      String(existing.par),
        cost:     existing.cost.toFixed(2),
        supplier: existing.supplier || '',
        // inStock intentionally left as-is — user must enter their actual current count
      }))
    }
  }

  function handleCreateSupplier(typedName) {
    setNewSupplierInitialName(typedName)
    setNewSupplierOpen(true)
  }

  async function submit(evt) {
    evt.preventDefault()
    const trimmedName = form.name.trim()
    if (!trimmedName) { setError('Item name is required'); return }
    if (itemsAtTarget.some((i) => i.name.toLowerCase() === trimmedName.toLowerCase())) {
      setError(`"${trimmedName}" is already tracked${isAll ? ` at ${targetLocationName}` : ''}. Select it from the table to edit instead.`)
      return
    }

    // Numeric fields are optional (blank → 0) but must be valid, non-negative
    // numbers when provided — mirrors the validation in the edit modal.
    for (const [field, label] of [
      ['inStock', 'How much you have now'],
      ['par', 'Par level'],
      ['reorderPoint', 'Reorder point'],
      ['cost', 'Cost per unit'],
    ]) {
      const raw = String(form[field]).trim()
      if (raw === '') continue
      const n = Number(raw)
      if (Number.isNaN(n) || n < 0) { setError(`${label} must be a number of 0 or more.`); return }
    }

    setSaving(true)
    setError(null)
    const cost = parseFloat(form.cost)
    const costVal = isNaN(cost) ? 0 : Math.round(cost * 10000) / 10000
    const openingQty = parseFloat(form.inStock) || 0
    // Stock lives in batches now, so the item itself starts at 0 and the opening
    // stock (if any) is added as the first batch below.
    const { data, error: e } = await db.insertInventoryItem(targetLocationId, {
      name:     trimmedName,
      category: form.category.trim() || null,
      unit:     form.unit.trim() || 'each',
      par:      parseFloat(form.par) || 0,
      inStock:  0,
      cost:     costVal,
      supplier: form.supplier.trim(),
      ...(form.reorderPoint.trim() !== '' ? { reorderPoint: parseFloat(form.reorderPoint) } : {}),
    }, userId)
    if (e) {
      // Surface a friendly message instead of the raw Postgres error.
      const msg = e.code === '23505'
        ? `"${trimmedName}" already exists${isAll ? ` at ${targetLocationName}` : ''}.`
        : (e.message || 'Could not add the item. Please try again.')
      setError(msg)
      setSaving(false)
      return
    }
    if (openingQty > 0 && data?.id) {
      const { error: be } = await db.addBatch(data.id, targetLocationId, {
        qty:        openingQty,
        expiryDate: form.openingExpiry || null,
        cost:       costVal || null,
        supplier:   form.supplier.trim() || null,
        note:       'Opening balance',
      })
      if (be) { setError('Item created, but adding the opening stock failed: ' + be.message); setSaving(false); return }
    }
    onSaved()
  }

  return (
    <>
      <Modal title="Add inventory item" onClose={onClose}>
        <form onSubmit={submit} className="space-y-5">
          {error && (
            <div className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
              <AlertCircle className="h-4 w-4 shrink-0" /> {error}
            </div>
          )}
          {isAll && (
            <div>
              <label className="text-xs font-medium text-muted-foreground">Location *</label>
              <p className="mt-0.5 text-[11px] leading-tight text-muted-foreground">You&apos;re viewing all locations — choose which branch to add this item to.</p>
              <select
                value={targetLocationId}
                onChange={(e) => setTargetLocationId(e.target.value)}
                className={cn(INPUT_CLS, 'mt-1.5')}
              >
                {LOCATIONS.map((l) => (
                  <option key={l.id} value={l.id}>{l.name} · {l.city}</option>
                ))}
              </select>
            </div>
          )}
          <ItemFormFields
            form={form}
            set={set}
            categories={categories}
            suppliers={suppliers}
            onCreateSupplier={handleCreateSupplier}
            nameReadOnly={false}
            existingItems={items}
            onNameSelect={handleNameSelect}
            suggestionsLoading={suggest.loading}
            suggestionsError={suggest.error}
            showOpeningExpiry
          />
          <div className="flex justify-end gap-2 pt-1">
            <Button size="sm" variant="ghost" type="button" onClick={onClose}>Cancel</Button>
            <Button size="sm" type="submit" disabled={saving}>
              <Plus className="h-3.5 w-3.5" /> {saving ? 'Adding…' : 'Add item'}
            </Button>
          </div>
        </form>
      </Modal>

      {newSupplierOpen && (
        <NewSupplierModal
          initialName={newSupplierInitialName}
          onClose={() => setNewSupplierOpen(false)}
          onSaved={(name) => {
            setNewSupplierOpen(false)
            set('supplier', name)
            setSuppliers((prev) => [...new Set([...prev, name])].sort())
          }}
        />
      )}
    </>
  )
}

// ---------------------------------------------------------------------------
// Receive delivery — add a stock batch (lot) to an existing item
// ---------------------------------------------------------------------------
function AddBatchModal({ item, locationId, onClose, onSaved }) {
  const today = new Date().toISOString().slice(0, 10)
  const [form, setForm] = useState({
    qty: '', expiryDate: '', receivedDate: today, cost: '', supplier: item.supplier || '',
  })
  const [suppliers, setSuppliers] = useState([])
  const [suggest, setSuggest] = useState({ loading: true, error: null })
  const [newSupplierOpen, setNewSupplierOpen] = useState(false)
  const [newSupplierInitialName, setNewSupplierInitialName] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)

  useEffect(() => {
    let active = true
    async function load() {
      setSuggest({ loading: true, error: null })
      const res = await db.fetchAllSuppliers()
      if (!active) return
      if (!res.error) setSuppliers((res.data || []).map((s) => s.name))
      setSuggest({ loading: false, error: res.error ? 'Couldn’t load suppliers' : null })
    }
    load()
    return () => { active = false }
  }, [])

  function set(f, v) { setForm((s) => ({ ...s, [f]: v })) }

  async function submit(evt) {
    evt.preventDefault()
    const qty = parseFloat(form.qty)
    if (Number.isNaN(qty) || qty <= 0) { setError('Enter a quantity greater than 0.'); return }
    if (form.cost.trim() !== '') {
      const c = parseFloat(form.cost)
      if (Number.isNaN(c) || c < 0) { setError('Cost must be a number of 0 or more.'); return }
    }
    setSaving(true)
    setError(null)
    const { error: be } = await db.addBatch(item.id, locationId, {
      qty,
      expiryDate:   form.expiryDate || null,
      receivedDate: form.receivedDate || undefined,
      cost:         form.cost.trim() === '' ? null : Math.round(parseFloat(form.cost) * 10000) / 10000,
      supplier:     form.supplier.trim() || null,
    })
    if (be) { setError(be.message || 'Could not add the batch.'); setSaving(false); return }
    onSaved(qty)
  }

  return (
    <>
      <Modal title={`Receive delivery · ${item.name}`} onClose={onClose}>
        <form onSubmit={submit} className="space-y-4">
          {error && (
            <div className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
              <AlertCircle className="h-4 w-4 shrink-0" /> {error}
            </div>
          )}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-medium text-muted-foreground">Quantity received *</label>
              <p className="mt-0.5 text-[11px] leading-tight text-muted-foreground">How much arrived in this delivery ({item.unit}).</p>
              <input type="number" min="0" step="0.001" autoFocus className={cn(INPUT_CLS, 'mt-1.5')} value={form.qty} onChange={(e) => set('qty', e.target.value)} placeholder="0" />
            </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground">Expiry date</label>
              <p className="mt-0.5 text-[11px] leading-tight text-muted-foreground">When this batch expires. Blank = doesn&apos;t expire.</p>
              <input type="date" className={cn(INPUT_CLS, 'mt-1.5')} value={form.expiryDate} onChange={(e) => set('expiryDate', e.target.value)} />
            </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground">Date received</label>
              <input type="date" className={cn(INPUT_CLS, 'mt-1.5')} value={form.receivedDate} onChange={(e) => set('receivedDate', e.target.value)} />
            </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground">Cost per unit</label>
              <p className="mt-0.5 text-[11px] leading-tight text-muted-foreground">Optional, for this delivery.</p>
              <div className="mt-1.5 flex overflow-hidden rounded-lg border border-border focus-within:border-brand-cyan/60 focus-within:ring-2 focus-within:ring-brand-cyan/20">
                <span className="flex h-9 shrink-0 items-center border-r border-border bg-muted/50 px-2.5 text-sm text-muted-foreground">£</span>
                <input type="number" min="0" step="0.01" className="h-9 flex-1 bg-background px-3 text-sm text-foreground outline-none" value={form.cost} onChange={(e) => set('cost', e.target.value)} placeholder={item.cost ? item.cost.toFixed(2) : '0.00'} />
              </div>
            </div>
            <div className="col-span-2">
              <label className="text-xs font-medium text-muted-foreground">Supplier</label>
              <div className="mt-1.5">
                <SearchableDropdown
                  value={form.supplier}
                  onChange={(v) => set('supplier', v)}
                  options={suppliers}
                  placeholder="e.g. Fresh Foods Ltd"
                  createPrefix="Create new supplier"
                  onCreateNew={(typed) => { setNewSupplierInitialName(typed); setNewSupplierOpen(true) }}
                  loading={suggest.loading}
                  error={suggest.error}
                  emptyLabel="No saved suppliers yet — type to add one"
                />
              </div>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <Button size="sm" variant="ghost" type="button" onClick={onClose}>Cancel</Button>
            <Button size="sm" type="submit" disabled={saving}>
              <PackagePlus className="h-3.5 w-3.5" /> {saving ? 'Adding…' : 'Add batch'}
            </Button>
          </div>
        </form>
      </Modal>

      {newSupplierOpen && (
        <NewSupplierModal
          initialName={newSupplierInitialName}
          onClose={() => setNewSupplierOpen(false)}
          onSaved={(name) => {
            setNewSupplierOpen(false)
            set('supplier', name)
            setSuppliers((prev) => [...new Set([...prev, name])].sort())
          }}
        />
      )}
    </>
  )
}

// ---------------------------------------------------------------------------
// Bulk reassign supplier (applies one supplier to all selected items)
// ---------------------------------------------------------------------------
function BulkReassignModal({ items, userId, onClose, onDone }) {
  const [supplier, setSupplier] = useState('')
  const [suppliers, setSuppliers] = useState([])
  const [suggest, setSuggest] = useState({ loading: true, error: null })
  const [newSupplierOpen, setNewSupplierOpen] = useState(false)
  const [newSupplierInitialName, setNewSupplierInitialName] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)

  useEffect(() => {
    let active = true
    async function load() {
      setSuggest({ loading: true, error: null })
      const res = await db.fetchAllSuppliers()
      if (!active) return
      if (!res.error) setSuppliers((res.data || []).map((s) => s.name))
      setSuggest({ loading: false, error: res.error ? 'Couldn’t load suppliers' : null })
    }
    load()
    return () => { active = false }
  }, [])

  async function submit() {
    const name = supplier.trim()
    if (!name) { setError('Choose or enter a supplier'); return }
    setSaving(true)
    setError(null)
    const results = await Promise.all(
      items.map((it) => db.updateInventoryItem(it.id, { supplier: name, updatedBy: userId })),
    )
    const updated = results.filter((r) => !r.error).map((r) => r.data)
    const failed = results.length - updated.length
    setSaving(false)
    if (updated.length === 0) { setError('Could not update the selected items.'); return }
    onDone(updated, failed, name)
  }

  return (
    <>
      <Modal title={`Reassign supplier · ${items.length} item${items.length === 1 ? '' : 's'}`} onClose={onClose}>
        <div className="space-y-4">
          {error && (
            <div className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
              <AlertCircle className="h-4 w-4 shrink-0" /> {error}
            </div>
          )}
          <div>
            <label className="text-xs font-medium text-muted-foreground">New supplier</label>
            <p className="mt-0.5 text-[11px] leading-tight text-muted-foreground">Every selected item will be set to this supplier.</p>
            <div className="mt-1.5">
              <SearchableDropdown
                value={supplier}
                onChange={setSupplier}
                options={suppliers}
                placeholder="e.g. Fresh Foods Ltd"
                createPrefix="Create new supplier"
                onCreateNew={(typed) => { setNewSupplierInitialName(typed); setNewSupplierOpen(true) }}
                loading={suggest.loading}
                error={suggest.error}
                emptyLabel="No saved suppliers yet — type to add one"
              />
            </div>
          </div>
          <div className="rounded-lg border border-border/60 bg-background/40 p-3 text-xs text-muted-foreground">
            {items.slice(0, 6).map((i) => i.name).join(', ')}{items.length > 6 ? ` +${items.length - 6} more` : ''}
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <Button size="sm" variant="ghost" onClick={onClose}>Cancel</Button>
            <Button size="sm" onClick={submit} disabled={saving}>
              <Check className="h-3.5 w-3.5" /> {saving ? 'Saving…' : 'Reassign'}
            </Button>
          </div>
        </div>
      </Modal>

      {newSupplierOpen && (
        <NewSupplierModal
          initialName={newSupplierInitialName}
          onClose={() => setNewSupplierOpen(false)}
          onSaved={(name) => {
            setNewSupplierOpen(false)
            setSupplier(name)
            setSuppliers((prev) => [...new Set([...prev, name])].sort())
          }}
        />
      )}
    </>
  )
}

// ---------------------------------------------------------------------------
// Receipt upload + (simulated) OCR
// ---------------------------------------------------------------------------
function ReceiptUpload({ locationId, onClose, onSaved }) {
  const [image, setImage] = useState(null)
  const [scan, setScan] = useState(null)
  const [scanning, setScanning] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState(null)

  function onFile(e) {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => setImage(reader.result)
    reader.readAsDataURL(file)
  }

  function runOcr() {
    setScanning(true)
    setTimeout(() => { setScan(simulateOcrScan(locationId)); setScanning(false) }, 900)
  }

  function updateLine(idx, field, value) {
    setScan((s) => {
      const lines = s.lines.map((l, i) =>
        i === idx
          ? { ...l, [field]: Number(value) || 0, lineTotal: field === 'qty' ? Math.round((Number(value) || 0) * l.unitCost * 100) / 100 : field === 'unitCost' ? Math.round(l.qty * (Number(value) || 0) * 100) / 100 : l.lineTotal }
          : l,
      )
      return { ...s, lines, total: Math.round(lines.reduce((t, l) => t + l.lineTotal, 0) * 100) / 100 }
    })
  }

  async function confirm() {
    setSaving(true)
    setSaveError(null)
    const { error: rcptErr } = await db.insertReceipt(locationId, { ...scan, image })
    if (rcptErr) { setSaveError(rcptErr.message); setSaving(false); return }
    const { error: phErr } = await db.insertPriceHistoryLines(locationId, scan)
    if (phErr) { setSaveError(phErr.message); setSaving(false); return }
    setSaving(false)
    onSaved(scan)
  }

  return (
    <Modal title="Upload supplier receipt" onClose={onClose} wide={!!scan}>
      {!scan ? (
        <div className="space-y-4">
          <label className="flex cursor-pointer flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed border-border bg-background/40 px-6 py-10 text-center transition-colors hover:border-brand-cyan/50">
            {image ? (
              <img src={image} alt="Receipt preview" className="max-h-48 rounded-lg" />
            ) : (
              <>
                <GlowIcon icon={ImageIcon} size="lg" />
                <div>
                  <div className="text-sm font-semibold text-foreground">Drop a receipt photo or click to upload</div>
                  <div className="text-xs text-muted-foreground">JPG/PNG, a supplier invoice or till receipt</div>
                </div>
              </>
            )}
            <input type="file" accept="image/*" className="hidden" onChange={onFile} />
          </label>
          <div className="flex items-center justify-between gap-3">
            <span className="flex items-center gap-1.5 text-xs text-muted-foreground"><Sparkles className="h-3.5 w-3.5 text-brand-cyanText" /> OCR engine ready, swap in a real model later</span>
            <div className="flex gap-2">
              {!image && <Button size="sm" variant="outline" onClick={() => setImage('sample')}>Use sample receipt</Button>}
              <Button size="sm" onClick={runOcr} disabled={scanning}>
                <ScanLine className={cn('h-3.5 w-3.5', scanning && 'animate-pulse')} /> {scanning ? 'Scanning…' : 'Scan with OCR'}
              </Button>
            </div>
          </div>
          {image === 'sample' && <div className="rounded-lg border border-border/60 bg-background/40 p-3 text-center text-xs text-muted-foreground">Sample receipt selected. Click "Scan with OCR".</div>}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-brand-cyan/20 bg-brand-cyan/5 p-3">
            <div className="text-sm">
              <span className="font-semibold text-foreground">{scan.supplier}</span>
              <span className="text-muted-foreground"> · {scan.reference} · {scan.dateLabel}</span>
            </div>
            <Badge variant="accent" className="gap-1"><ScanLine className="h-3 w-3" /> {scan.engine}</Badge>
          </div>
          {saveError && (
            <div className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
              <AlertCircle className="h-4 w-4 shrink-0" /> {saveError}
            </div>
          )}
          <p className="text-xs text-muted-foreground">Check the scanned lines, adjust if needed, then confirm. Prices update the per-ingredient price history.</p>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <th className="py-2">Item</th><th className="py-2">Qty</th><th className="py-2">Unit £</th><th className="py-2">Change</th><th className="py-2 text-right">Line</th>
                </tr>
              </thead>
              <tbody>
                {scan.lines.map((l, idx) => {
                  const delta = l.oldCost ? Math.round(((l.unitCost - l.oldCost) / l.oldCost) * 100) : 0
                  return (
                    <tr key={idx} className="border-b">
                      <td className="py-2 pr-2 font-medium text-foreground">{l.name}{l.matched && <Check className="ml-1 inline h-3 w-3 text-success" />}</td>
                      <td className="py-2 pr-2"><input value={l.qty} onChange={(e) => updateLine(idx, 'qty', e.target.value)} className="h-7 w-14 rounded border bg-background px-1.5 text-sm tabular-nums" /> <span className="text-xs text-muted-foreground">{l.unit}</span></td>
                      <td className="py-2 pr-2"><input value={l.unitCost} onChange={(e) => updateLine(idx, 'unitCost', e.target.value)} className="h-7 w-16 rounded border bg-background px-1.5 text-sm tabular-nums" /></td>
                      <td className="py-2 pr-2">
                        {delta !== 0 && (
                          <span className={cn('inline-flex items-center gap-0.5 text-xs', delta > 0 ? 'text-destructive' : 'text-success')}>
                            {delta > 0 ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}{delta > 0 ? '+' : ''}{delta}%
                          </span>
                        )}
                      </td>
                      <td className="py-2 text-right font-semibold tabular-nums">{gbp(l.lineTotal, { decimals: 2 })}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <div className="flex items-center justify-between border-t pt-3">
            <span className="text-sm text-muted-foreground">Receipt total</span>
            <span className="text-lg font-bold tabular-nums text-foreground">{gbp(scan.total, { decimals: 2 })}</span>
          </div>
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => setScan(null)}>Re-scan</Button>
            <Button size="sm" onClick={confirm} disabled={saving}>
              <Check className="h-3.5 w-3.5" /> {saving ? 'Saving…' : 'Confirm & save'}
            </Button>
          </div>
        </div>
      )}
    </Modal>
  )
}

// ---------------------------------------------------------------------------
// Price history per ingredient
// ---------------------------------------------------------------------------
function PriceHistory({ locationId, item, onClose }) {
  const { data: history, loading } = useQuery(
    () => db.fetchPriceHistory(locationId, item.name),
    [locationId, item.name],
  )
  const hist = history || []
  const max = Math.max(...hist.map((h) => h.cost), 1)
  const min = Math.min(...hist.map((h) => h.cost), 0)
  const first = hist[0]?.cost
  const last  = hist[hist.length - 1]?.cost
  const delta = first ? Math.round(((last - first) / first) * 100) : 0

  return (
    <Modal title={`Price history · ${item.name}`} onClose={onClose}>
      <div className="space-y-4">
        {loading ? <Skeleton className="h-40 w-full" /> : (<>
          <div className="flex items-center justify-between">
            <div>
              <div className="text-2xl font-bold tabular-nums text-foreground">{gbp(last ?? 0, { decimals: 2 })}<span className="text-sm font-normal text-muted-foreground">/{item.unit}</span></div>
              <div className="text-xs text-muted-foreground">{item.supplier}</div>
            </div>
            <span className={cn('inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-sm font-semibold', delta > 0 ? 'bg-destructive/15 text-destructive' : 'bg-success/15 text-success')}>
              {delta > 0 ? <TrendingUp className="h-4 w-4" /> : <TrendingDown className="h-4 w-4" />}{delta > 0 ? '+' : ''}{delta}% over period
            </span>
          </div>
          {hist.length > 0 && (
            <div className="flex items-end gap-2" style={{ height: 120 }}>
              {hist.map((h, i) => {
                const range = max - min || 1
                const hgt = 24 + ((h.cost - min) / range) * 80
                const isNew = h.source?.includes('OCR')
                return (
                  <div key={i} className="flex flex-1 flex-col items-center justify-end gap-1" title={`${h.period}: ${gbp(h.cost, { decimals: 2 })} (${h.source})`}>
                    <span className="text-[10px] tabular-nums text-muted-foreground">{gbp(h.cost, { decimals: 2 })}</span>
                    <div className={cn('w-full rounded-md', isNew ? 'bg-brand-gradient ring-2 ring-brand-cyan ring-offset-1' : i === hist.length - 1 ? 'bg-brand-gradient' : 'bg-brand-cyan/50')} style={{ height: hgt }} />
                    <span className="text-[10px] text-muted-foreground">{h.period?.split(' ')[0]}</span>
                  </div>
                )
              })}
            </div>
          )}
          <div className="space-y-1.5">
            {hist.map((h, i) => (
              <div key={i} className="flex items-center justify-between rounded-lg border border-border/60 bg-background/40 px-3 py-2 text-sm">
                <span className="text-muted-foreground">{h.period}</span>
                <div className="flex items-center gap-3">
                  <Badge variant={h.source?.includes('OCR') ? 'accent' : 'secondary'}>{h.source}</Badge>
                  <span className="font-semibold tabular-nums text-foreground">{gbp(h.cost, { decimals: 2 })}</span>
                </div>
              </div>
            ))}
            {hist.length === 0 && <p className="text-sm text-muted-foreground">No price history recorded yet.</p>}
          </div>
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><Receipt className="h-3.5 w-3.5" /> New prices captured from scanned receipts appear here automatically, ringed for easy spotting.</p>
        </>)}
      </div>
    </Modal>
  )
}

// ---------------------------------------------------------------------------
// Draft supplier orders (semi-automated reordering)
// ---------------------------------------------------------------------------
function DraftOrders({ items, onClose }) {
  const [supplierInfo, setSupplierInfo] = useState({})
  const [sent, setSent] = useState({})

  const groups = useMemo(() => {
    const lowItems = items.filter((i) => i.inStock <= i.reorderPoint || i.inStock / i.par < 0.45)
    const map = new Map()
    for (const it of lowItems) {
      const qty = Math.max(1, Math.ceil(it.par - it.inStock))
      const line = { name: it.name, qty, unit: it.unit, unitCost: it.cost, lineTotal: Math.round(qty * it.cost * 100) / 100 }
      const g = map.get(it.supplier) || { supplier: it.supplier, lines: [] }
      g.lines.push(line)
      map.set(it.supplier, g)
    }
    return [...map.values()].map((g) => ({ ...g, total: Math.round(g.lines.reduce((s, l) => s + l.lineTotal, 0) * 100) / 100 }))
  }, [items])

  useEffect(() => {
    groups.forEach(async (g) => {
      if (supplierInfo[g.supplier]) return
      const { data } = await db.fetchSupplier(g.supplier)
      if (data) setSupplierInfo((prev) => ({ ...prev, [g.supplier]: data }))
    })
  }, [groups])

  return (
    <Modal title="Draft supplier orders" onClose={onClose} wide>
      <p className="mb-4 text-sm text-muted-foreground">
        Items at or below their reorder point, grouped by supplier. Review, then send.
      </p>
      {groups.length === 0 && <div className="rounded-lg border p-6 text-center text-sm text-muted-foreground">Nothing needs reordering right now.</div>}
      <div className="space-y-4">
        {groups.map((g) => {
          const info = supplierInfo[g.supplier] || {}
          return (
            <Card key={g.supplier} className="overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/30 px-4 py-3">
                <div className="flex items-center gap-2.5">
                  <GlowIcon icon={Truck} size="sm" />
                  <div>
                    <div className="text-sm font-bold text-foreground">{g.supplier}</div>
                    <div className="text-xs text-muted-foreground">
                      {info.email || 'N/A'} · lead time {info.leadDays ?? '?'} day{info.leadDays === 1 ? '' : 's'} · acct {info.account || 'N/A'}
                    </div>
                  </div>
                </div>
                {sent[g.supplier] ? (
                  <Badge variant="success" className="gap-1"><Check className="h-3 w-3" /> Order sent</Badge>
                ) : (
                  <Button size="sm" onClick={() => setSent((s) => ({ ...s, [g.supplier]: true }))}><Send className="h-3.5 w-3.5" /> Send order · {gbp(g.total, { decimals: 2 })}</Button>
                )}
              </div>
              <div className="divide-y divide-border/60">
                {g.lines.map((l) => (
                  <div key={l.name} className="flex items-center justify-between px-4 py-2 text-sm">
                    <span className="text-foreground">{l.name}</span>
                    <div className="flex items-center gap-4 text-muted-foreground">
                      <span className="tabular-nums">{l.qty} {l.unit} × {gbp(l.unitCost, { decimals: 2 })}</span>
                      <span className="w-16 text-right font-semibold tabular-nums text-foreground">{gbp(l.lineTotal, { decimals: 2 })}</span>
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          )
        })}
      </div>
      <p className="mt-4 text-xs text-muted-foreground">Sending is simulated for this preview, wire to supplier email / EDI later.</p>
    </Modal>
  )
}

// ---------------------------------------------------------------------------
// Main page
// ---------------------------------------------------------------------------
export default function Inventory() {
  const { locationId, role, session } = useApp()
  const userId  = session?.user?.id ?? null
  const canWrite = role === 'manager' || role === 'director'

  const [showUpload, setShowUpload]   = useState(false)
  const [showOrders, setShowOrders]   = useState(false)
  const [historyItem, setHistoryItem] = useState(null)
  const [editItem, setEditItem]       = useState(null)
  const [batchItem, setBatchItem]     = useState(null)
  const [addOpen, setAddOpen]         = useState(false)
  const [confirmDeleteId, setConfirmDeleteId] = useState(null)
  const [toast, setToast]             = useState(null)
  const toastTimer = useRef(null)
  const [search, setSearch]           = useState('')
  const [statusFilter, setStatusFilter]     = useState('all')   // all | below | out
  const [categoryFilter, setCategoryFilter] = useState('all')
  const [selectedIds, setSelectedIds] = useState(() => new Set())
  const [reassignOpen, setReassignOpen]     = useState(false)

  const { data: items, loading, error, refetch, mutate } = useQuery(
    () => db.fetchInventory(locationId),
    [locationId],
  )
  const allItems = items || []

  const { belowPar, outOfStock, needsOrder } = useMemo(() => ({
    belowPar:   allItems.filter((i) => i.inStock > 0 && i.inStock < i.par),
    outOfStock: allItems.filter((i) => i.inStock === 0),
    needsOrder: allItems.filter((i) => i.inStock <= i.reorderPoint || i.inStock / i.par < 0.45),
  }), [allItems])

  // Category options for the filter dropdown, derived from the loaded items.
  const categoryOptions = useMemo(
    () => [...new Set(allItems.map((i) => i.category).filter(Boolean))].sort(),
    [allItems],
  )

  // The table view = items passing the search box + status + category filters.
  // Stat cards stay on `allItems` so the overview totals don't shift with a filter.
  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase()
    return allItems.filter((i) => {
      if (statusFilter === 'out' && i.inStock !== 0) return false
      if (statusFilter === 'below' && !(i.inStock > 0 && i.inStock < i.par)) return false
      if (categoryFilter !== 'all' && (i.category || '') !== categoryFilter) return false
      if (q) {
        const haystack = `${i.name} ${i.supplier || ''} ${i.category || ''}`.toLowerCase()
        if (!haystack.includes(q)) return false
      }
      return true
    })
  }, [allItems, search, statusFilter, categoryFilter])

  function clearFilters() { setSearch(''); setStatusFilter('all'); setCategoryFilter('all') }

  // Sorting (applied after filtering so the two compose). Default: name ascending.
  const [sort, setSort] = useState({ key: 'name', dir: 'asc' })
  function toggleSort(key) {
    setSort((s) => (s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'asc' }))
  }

  const sortedItems = useMemo(() => {
    const { key, dir } = sort
    const mul = dir === 'asc' ? 1 : -1
    const valueOf = (i) => {
      switch (key) {
        case 'inStock':  return i.inStock
        case 'par':      return i.par
        case 'status':   return statusRank(i)
        case 'category': return (i.category || '').toLowerCase()
        case 'supplier': return (i.supplier || '').toLowerCase()
        case 'location': return (i.location || '').toLowerCase()
        default:         return (i.name || '').toLowerCase()
      }
    }
    return [...filteredItems].sort((a, b) => {
      const av = valueOf(a), bv = valueOf(b)
      // Blank text values always sink to the bottom, regardless of direction.
      if (typeof av === 'string') {
        if (av === '' && bv !== '') return 1
        if (bv === '' && av !== '') return -1
      }
      if (av < bv) return -1 * mul
      if (av > bv) return 1 * mul
      return (a.name || '').localeCompare(b.name || '')   // stable tiebreak
    })
  }, [filteredItems, sort])

  // Bulk selection operates on the currently visible (filtered + sorted) rows.
  const visibleSelected = useMemo(
    () => sortedItems.filter((i) => selectedIds.has(i.id)),
    [sortedItems, selectedIds],
  )
  const allVisibleSelected = sortedItems.length > 0 && visibleSelected.length === sortedItems.length

  function toggleSelect(id) {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }
  function toggleSelectAll() {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (sortedItems.every((i) => prev.has(i.id))) sortedItems.forEach((i) => next.delete(i.id))
      else sortedItems.forEach((i) => next.add(i.id))
      return next
    })
  }
  function clearSelection() { setSelectedIds(new Set()) }

  function showToast(msg, opts = {}) {
    if (toastTimer.current) clearTimeout(toastTimer.current)
    setToast({ msg, undo: opts.undo || null })
    toastTimer.current = setTimeout(() => setToast(null), opts.duration ?? 3500)
  }

  // Re-insert items into the cache that aren't already there (used by Undo and
  // failed-commit recovery, single and bulk). Each re-sorts into place via memo.
  function restoreMany(list) {
    mutate((cur) => {
      const present = new Set((cur || []).map((i) => i.id))
      const add = list.filter((t) => !present.has(t.id))
      return add.length ? [...(cur || []), ...add] : (cur || [])
    })
  }
  function restoreItem(item) { restoreMany([item]) }

  // Optimistic, undoable delete: remove from the UI now, commit to the DB only
  // after the undo window elapses.
  function requestDelete(item) {
    setConfirmDeleteId(null)
    mutate((list) => (list || []).filter((i) => i.id !== item.id))
    const timer = setTimeout(() => commitDelete(item), UNDO_MS)
    showToast(`Deleted "${item.name}"`, {
      duration: UNDO_MS,
      undo: () => {
        clearTimeout(timer)
        restoreItem(item)
        if (toastTimer.current) clearTimeout(toastTimer.current)
        setToast(null)
      },
    })
  }

  async function commitDelete(item) {
    const { error: e } = await db.deleteInventoryItem(item.id)
    if (e) {
      restoreItem(item)                                       // the delete didn't happen
      showToast(`Couldn't delete "${item.name}": ${e.message}`)
    }
  }

  // Bulk delete — same optimistic + undo flow, across the selected rows.
  function bulkDelete() {
    const targets = visibleSelected
    if (!targets.length) return
    const ids = new Set(targets.map((t) => t.id))
    mutate((list) => (list || []).filter((i) => !ids.has(i.id)))
    clearSelection()
    const timer = setTimeout(() => commitBulkDelete(targets), UNDO_MS)
    showToast(`Deleted ${targets.length} item${targets.length === 1 ? '' : 's'}`, {
      duration: UNDO_MS,
      undo: () => {
        clearTimeout(timer)
        restoreMany(targets)
        if (toastTimer.current) clearTimeout(toastTimer.current)
        setToast(null)
      },
    })
  }

  async function commitBulkDelete(targets) {
    const results = await Promise.all(targets.map((t) => db.deleteInventoryItem(t.id)))
    const failed = targets.filter((_, i) => results[i].error)
    if (failed.length) {
      restoreMany(failed)
      showToast(`Couldn't delete ${failed.length} item${failed.length === 1 ? '' : 's'}`)
    }
  }

  return (
    <div>
      <PageHeader title="Inventory" description="Stock levels, receipt scanning & auto-reordering">
        <Button size="sm" variant="outline" onClick={() => setShowUpload(true)}><Upload className="h-3.5 w-3.5" /> Upload receipt</Button>
        <Button size="sm" variant="outline" onClick={() => setShowOrders(true)}><Truck className="h-3.5 w-3.5" /> Auto-order ({needsOrder.length})</Button>
        {canWrite && (
          <Button size="sm" onClick={() => setAddOpen(true)}><Plus className="h-3.5 w-3.5" /> Add item</Button>
        )}
      </PageHeader>

      <div className="space-y-4 p-5 sm:p-8">
        {error && (
          <div className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">
            <AlertCircle className="h-4 w-4 shrink-0" /> {error}
          </div>
        )}

        {/* Stat cards */}
        {loading ? (
          <div className="grid grid-cols-3 gap-3">
            {Array.from({ length: 3 }).map((_, i) => <Card key={i} className="p-6"><Skeleton className="h-12 w-full" /></Card>)}
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-3">
            <Card className="p-6">
              <div className="flex items-center gap-1.5 text-xs text-brand-cyanText"><PackageCheck className="h-3.5 w-3.5" />Tracked items</div>
              <div className="mt-1 text-xl font-bold tabular-nums text-brand-cyanText">{allItems.length}</div>
            </Card>
            <Card className="p-6">
              <div className="flex items-center gap-1.5 text-xs text-warning"><AlertTriangle className="h-3.5 w-3.5" />Below par</div>
              <div className="mt-1 text-xl font-bold tabular-nums text-warning">{belowPar.length}</div>
            </Card>
            <Card className="p-6">
              <div className="flex items-center gap-1.5 text-xs text-destructive"><PackageX className="h-3.5 w-3.5" />Out of stock</div>
              <div className="mt-1 text-xl font-bold tabular-nums text-destructive">{outOfStock.length}</div>
            </Card>
          </div>
        )}

        {/* Reorder banner */}
        {!loading && needsOrder.length > 0 && (
          <Card className="flex flex-wrap items-center justify-between gap-3 border-destructive/30 p-6">
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-destructive" />
              <div className="text-sm">
                <span className="font-semibold text-destructive">{needsOrder.length} item{needsOrder.length === 1 ? '' : 's'} at or below reorder point.</span>{' '}
                <span className="text-foreground/80">A draft supplier order is ready for review.</span>
              </div>
            </div>
            <Button size="sm" onClick={() => setShowOrders(true)}><Truck className="h-3.5 w-3.5" /> Review draft orders</Button>
          </Card>
        )}

        {/* Search + filter toolbar */}
        {!loading && allItems.length > 0 && (
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative w-full sm:max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search name, supplier or category…"
                className={cn(INPUT_CLS, 'pl-9')}
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs tabular-nums text-muted-foreground">{filteredItems.length} of {allItems.length}</span>
              <div className="flex rounded-lg border border-border p-0.5">
                {[
                  { key: 'all', label: 'All' },
                  { key: 'below', label: 'Below par' },
                  { key: 'out', label: 'Out of stock' },
                ].map((s) => (
                  <button
                    key={s.key}
                    type="button"
                    onClick={() => setStatusFilter(s.key)}
                    className={cn(
                      'rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
                      statusFilter === s.key ? 'bg-brand-cyan/15 text-brand-cyanText' : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
              {categoryOptions.length > 0 && (
                <select
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  className={cn(INPUT_CLS, 'w-auto')}
                >
                  <option value="all">All categories</option>
                  {categoryOptions.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              )}
            </div>
          </div>
        )}

        {/* Bulk-selection action bar */}
        {canWrite && visibleSelected.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-brand-cyan/30 bg-brand-cyan/5 px-4 py-2.5 animate-fade-in">
            <span className="text-sm font-medium text-foreground">{visibleSelected.length} selected</span>
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="outline" onClick={() => setReassignOpen(true)}>
                <Truck className="h-3.5 w-3.5" /> Reassign supplier
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={bulkDelete}
                className="border-destructive/30 text-destructive hover:bg-destructive/10"
              >
                <Trash2 className="h-3.5 w-3.5" /> Delete
              </Button>
              <button onClick={clearSelection} className="rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-muted/50 hover:text-foreground">Clear</button>
            </div>
          </div>
        )}

        {/* Inventory table */}
        <Card>
          {loading ? (
            <div className="space-y-2 p-4">{Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-10 w-full" />)}</div>
          ) : allItems.length === 0 ? (
            <div className="flex flex-col items-center gap-2 py-16 text-center text-sm text-muted-foreground">
              <PackageCheck className="h-8 w-8 opacity-30" />
              <p>No inventory items yet.</p>
              {canWrite && <Button size="sm" onClick={() => setAddOpen(true)}><Plus className="h-3.5 w-3.5" /> Add your first item</Button>}
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="flex flex-col items-center gap-2 py-16 text-center text-sm text-muted-foreground">
              <Search className="h-8 w-8 opacity-30" />
              <p>No items match your search or filters.</p>
              <Button size="sm" variant="outline" onClick={clearFilters}>Clear filters</Button>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  {canWrite && (
                    <TableHead className="w-10">
                      <input
                        type="checkbox"
                        checked={allVisibleSelected}
                        ref={(el) => { if (el) el.indeterminate = visibleSelected.length > 0 && !allVisibleSelected }}
                        onChange={toggleSelectAll}
                        aria-label="Select all"
                        className="h-4 w-4 cursor-pointer align-middle accent-brand-cyan"
                      />
                    </TableHead>
                  )}
                  <SortHead label="Item" sortKey="name" sort={sort} onSort={toggleSort} />
                  <SortHead label="Category" sortKey="category" sort={sort} onSort={toggleSort} />
                  {locationId === 'all' && <SortHead label="Location" sortKey="location" sort={sort} onSort={toggleSort} />}
                  <SortHead label="Supplier" sortKey="supplier" sort={sort} onSort={toggleSort} />
                  <SortHead label="In stock" sortKey="inStock" sort={sort} onSort={toggleSort} align="right" />
                  <SortHead label="Par" sortKey="par" sort={sort} onSort={toggleSort} align="right" />
                  <SortHead label="Status" sortKey="status" sort={sort} onSort={toggleSort} align="right" />
                  <TableHead className="text-right">Price</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sortedItems.map((item, idx) => {
                  const st = stockState(item)
                  const isConfirmingDelete = confirmDeleteId === item.id
                  return (
                    <TableRow key={`${item.location}-${item.name}-${idx}`}>
                      {canWrite && (
                        <TableCell className="w-10">
                          <input
                            type="checkbox"
                            checked={selectedIds.has(item.id)}
                            onChange={() => toggleSelect(item.id)}
                            aria-label={`Select ${item.name}`}
                            className="h-4 w-4 cursor-pointer align-middle accent-brand-cyan"
                          />
                        </TableCell>
                      )}
                      <TableCell className="font-medium">{item.name}</TableCell>
                      <TableCell className="text-muted-foreground">{item.category || <span className="text-muted-foreground/40">—</span>}</TableCell>
                      {locationId === 'all' && <TableCell className="text-muted-foreground">{item.location}</TableCell>}
                      <TableCell className="text-muted-foreground">{item.supplier || <span className="text-muted-foreground/40">—</span>}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {item.inStock} <span className="text-muted-foreground">{item.unit}</span>
                      </TableCell>
                      <TableCell className="text-right tabular-nums text-muted-foreground">
                        {item.par} <span className="text-muted-foreground/60">{item.unit}</span>
                      </TableCell>
                      <TableCell className="text-right"><Badge variant={st.variant}>{st.label}</Badge></TableCell>
                      <TableCell className="text-right">
                        <button
                          onClick={() => setHistoryItem(item)}
                          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-muted-foreground transition-colors hover:bg-muted/50 hover:text-brand-cyanText"
                        >
                          <History className="h-3.5 w-3.5" /> History
                        </button>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex items-center justify-end gap-1">
                          {canWrite && (
                            <button
                              onClick={() => setBatchItem(item)}
                              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-muted-foreground transition-colors hover:bg-muted/50 hover:text-brand-cyanText"
                              title="Receive delivery (add a batch)"
                            >
                              <PackagePlus className="h-3.5 w-3.5" /> Receive
                            </button>
                          )}
                          <button
                            onClick={() => setEditItem(item)}
                            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground"
                          >
                            <Pencil className="h-3.5 w-3.5" /> Edit
                          </button>
                          {canWrite && (
                            isConfirmingDelete ? (
                              <span className="flex items-center gap-1">
                                <button
                                  onClick={() => requestDelete(item)}
                                  className="rounded-md bg-destructive/10 px-2 py-1 text-xs font-medium text-destructive hover:bg-destructive/20"
                                >
                                  Confirm
                                </button>
                                <button
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-muted/50"
                                >
                                  Cancel
                                </button>
                              </span>
                            ) : (
                              <button
                                onClick={() => setConfirmDeleteId(item.id)}
                                className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          )}
        </Card>
      </div>

      {/* Modals */}
      {editItem && (
        <EditItemModal
          item={editItem}
          locationId={locationId}
          userId={userId}
          items={allItems}
          onClose={() => setEditItem(null)}
          onSaved={(row) => {
            setEditItem(null)
            showToast('Stock updated')
            if (row) mutate((list) => (list || []).map((i) => (i.id === row.id ? db.mapInventoryRow(row) : i)))
            else refetch()
          }}
        />
      )}

      {addOpen && (
        <AddItemModal
          locationId={locationId}
          userId={userId}
          items={allItems}
          onClose={() => setAddOpen(false)}
          onSaved={() => {
            setAddOpen(false)
            showToast('Item added')
            refetch()
          }}
        />
      )}

      {showUpload && (
        <ReceiptUpload
          locationId={locationId}
          onClose={() => setShowUpload(false)}
          onSaved={(scan) => {
            setShowUpload(false)
            showToast(`Receipt from ${scan.supplier} saved — ${scan.lines.length} prices updated.`)
            refetch()
          }}
        />
      )}

      {reassignOpen && (
        <BulkReassignModal
          items={visibleSelected}
          userId={userId}
          onClose={() => setReassignOpen(false)}
          onDone={(updatedRows, failedCount, name) => {
            setReassignOpen(false)
            mutate((list) => (list || []).map((i) => {
              const u = updatedRows.find((r) => r.id === i.id)
              return u ? db.mapInventoryRow(u) : i
            }))
            clearSelection()
            showToast(failedCount
              ? `Reassigned ${updatedRows.length}, ${failedCount} failed`
              : `Reassigned ${updatedRows.length} item${updatedRows.length === 1 ? '' : 's'} to ${name}`)
          }}
        />
      )}

      {batchItem && (
        <AddBatchModal
          item={batchItem}
          locationId={locationId}
          onClose={() => setBatchItem(null)}
          onSaved={(qty) => {
            const it = batchItem
            setBatchItem(null)
            showToast(`Added ${qty} ${it.unit} to ${it.name}`)
            refetch()
          }}
        />
      )}

      {showOrders && <DraftOrders items={allItems} onClose={() => setShowOrders(false)} />}
      {historyItem && <PriceHistory locationId={locationId} item={historyItem} onClose={() => setHistoryItem(null)} />}

      {toast && (
        <div className="fixed bottom-5 left-1/2 z-[60] flex -translate-x-1/2 items-center gap-3 rounded-lg border border-brand-cyan/30 bg-card px-4 py-2.5 text-sm font-medium text-foreground shadow-glow-cyan animate-fade-in">
          <span><Check className="mr-1.5 inline h-4 w-4 text-success" />{toast.msg}</span>
          {toast.undo && (
            <button
              onClick={toast.undo}
              className="rounded-md px-2 py-0.5 text-xs font-semibold text-brand-cyanText hover:bg-muted/50"
            >
              Undo
            </button>
          )}
        </div>
      )}
    </div>
  )
}
