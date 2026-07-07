// ---------------------------------------------------------------------------
// Orders store — the capture layer for real customer orders.
//
// Full granular model: each order holds line items, and each line holds add-ons
// as STRUCTURED objects ({ name, price }) — never free text — because
// Recommendations / basket analysis / evidence depend on per-add-on data.
//
// HYBRID PERSISTENCE (migration 0005 applied 2026-07-02):
//   • Writes go to Supabase (orders + order_line_items + line_item_addons) AND
//     to localStorage. Supabase is best-effort/background — if a write fails
//     (offline, RLS, transient) the order still lives in the local cache, so the
//     UI never breaks. Reads come from the local cache (sync, instant).
//   • syncOrders() pulls the DB truth into the cache (call it on page mount).
//     It MERGES: any local-only order not yet in the DB is preserved, so nothing
//     captured during an outage is lost.
//
// Shape:
//   order = {
//     id, ref, locationId, locationName, channel, status,
//     createdAt (ISO), date ('YYYY-MM-DD'), time ('HH:MM'),
//     customerName, notes, payment, itemCount, total,
//     lines: [{ id, position, itemName, recipeId|null, qty, unitPrice,
//               addons: [{ name, price }], lineTotal }]
//   }
// ---------------------------------------------------------------------------

import { supabase } from '@/lib/supabase'
import { ALL_LOCATIONS_ID } from '@/data/mockData'

const ORDERS_KEY = 'neurochain.orders'
const SEQ_KEY    = 'neurochain.orderSeq'

export const ORDER_CHANNELS = ['dine-in', 'takeaway', 'delivery', 'online']
export const ORDER_STATUSES = ['new', 'preparing', 'completed', 'cancelled']

const REF_PREFIX = { bham: 'BRM', leic: 'LEI', cov: 'COV' }
const prefixFor = (locationId) => REF_PREFIX[locationId] || String(locationId || 'ORD').slice(0, 3).toUpperCase()

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const isUuid = (v) => typeof v === 'string' && UUID_RE.test(v)

function readJSON(key, fallback) {
  try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : fallback } catch { return fallback }
}
function writeJSON(key, val) {
  try { localStorage.setItem(key, JSON.stringify(val)) } catch { /* ignore quota */ }
}
function newId() {
  try { return crypto.randomUUID() } catch { return `o_${Date.now()}_${Math.round(Math.random() * 1e6)}` }
}
const pad2 = (n) => String(n).padStart(2, '0')
const toLocalDate = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
const toLocalTime = (d) => `${pad2(d.getHours())}:${pad2(d.getMinutes())}`

// A short human summary for the base orders.items text column + list display.
function itemsSummary(lines) {
  return lines.map((l) => `${l.itemName} ×${l.qty}`).join(', ').slice(0, 300)
}

// Newest first.
export function loadOrders() {
  const arr = readJSON(ORDERS_KEY, [])
  return Array.isArray(arr) ? arr.slice().sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)) : []
}

function nextSeq(locationId) {
  const seq = readJSON(SEQ_KEY, {})
  const n = (seq[locationId] || 0) + 1
  seq[locationId] = n
  writeJSON(SEQ_KEY, seq)
  return n
}

// --- Supabase write path (best-effort; caller does not await) -----------------

async function persistOrderToDb(order) {
  const { error: oErr } = await supabase.from('orders').insert({
    id:            order.id,
    location_id:   order.locationId,
    reference:     order.ref,
    date:          order.date,
    time:          order.time,
    channel:       order.channel,
    status:        order.status,
    customer_name: order.customerName || null,
    notes:         order.notes || null,
    payment:       order.payment || 'Card',   // base orders NOT NULL check (Card|Cash)
    qty:           order.itemCount,
    items:         itemsSummary(order.lines),
    total:         order.total,
  })
  if (oErr) throw oErr

  if (order.lines.length) {
    const { error: lErr } = await supabase.from('order_line_items').insert(
      order.lines.map((l) => ({
        id:         l.id,
        order_id:   order.id,
        recipe_id:  isUuid(l.recipeId) ? l.recipeId : null, // avoid FK violation on mock ids
        item_name:  l.itemName,
        qty:        l.qty,
        unit_price: l.unitPrice,
        line_total: l.lineTotal,
        position:   l.position,
      })),
    )
    if (lErr) throw lErr

    const addonRows = order.lines.flatMap((l) =>
      (l.addons || []).map((a) => ({ line_item_id: l.id, name: a.name, price: a.price })),
    )
    if (addonRows.length) {
      const { error: aErr } = await supabase.from('line_item_addons').insert(addonRows)
      if (aErr) throw aErr
    }
  }
}

// Build + persist a new order. `lines` = [{ itemName, recipeId, qty, unitPrice, addons:[{name,price}] }].
export function createOrder({ locationId, locationName, channel, status = 'new', customerName = '', notes = '', payment = 'Card', lines = [] }) {
  const now = new Date()
  const ref = `${prefixFor(locationId)}-${String(nextSeq(locationId)).padStart(4, '0')}`

  const cleanLines = lines
    .filter((l) => l.itemName && String(l.itemName).trim())
    .map((l, i) => {
      const addons = (l.addons || [])
        .filter((a) => a.name && String(a.name).trim())
        .map((a) => ({ name: String(a.name).trim(), price: Number(a.price) || 0 }))
      const addonTotal = addons.reduce((s, a) => s + a.price, 0)
      const unitPrice = Number(l.unitPrice) || 0
      const qty = Math.max(1, Math.round(Number(l.qty) || 1))
      return {
        id: newId(), position: i, itemName: String(l.itemName).trim(), recipeId: l.recipeId || null,
        qty, unitPrice, addons, lineTotal: (unitPrice + addonTotal) * qty,
      }
    })

  const order = {
    id: newId(), ref, locationId, locationName, channel, status,
    createdAt: now.toISOString(), date: toLocalDate(now), time: toLocalTime(now),
    customerName: String(customerName).trim(), notes: String(notes).trim(), payment,
    lines: cleanLines,
    itemCount: cleanLines.reduce((s, l) => s + l.qty, 0),
    total: cleanLines.reduce((s, l) => s + l.lineTotal, 0),
  }

  // Optimistic local write first — the UI reads this immediately.
  const orders = readJSON(ORDERS_KEY, [])
  orders.push(order)
  writeJSON(ORDERS_KEY, orders)

  // Background DB persistence; local copy is the fallback if it fails.
  persistOrderToDb(order).catch((e) => console.warn('[ordersStore] createOrder → Supabase failed (kept locally):', e?.message || e))
  return order
}

export function updateOrderStatus(id, status) {
  const orders = readJSON(ORDERS_KEY, [])
  const next = orders.map((o) => (o.id === id ? { ...o, status } : o))
  writeJSON(ORDERS_KEY, next)
  if (isUuid(id)) supabase.from('orders').update({ status }).eq('id', id).then(({ error }) => {
    if (error) console.warn('[ordersStore] updateOrderStatus → Supabase failed:', error.message)
  })
  return next.find((o) => o.id === id) || null
}

export function deleteOrder(id) {
  writeJSON(ORDERS_KEY, readJSON(ORDERS_KEY, []).filter((o) => o.id !== id))
  // FK cascades delete line items + add-ons.
  if (isUuid(id)) supabase.from('orders').delete().eq('id', id).then(({ error }) => {
    if (error) console.warn('[ordersStore] deleteOrder → Supabase failed:', error.message)
  })
}

// --- Supabase read path -------------------------------------------------------

function mapDbOrder(o) {
  const lines = (o.order_line_items || [])
    .slice()
    .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
    .map((l) => ({
      id: l.id, position: l.position ?? 0, itemName: l.item_name, recipeId: l.recipe_id || null,
      qty: l.qty, unitPrice: Number(l.unit_price) || 0,
      addons: (l.line_item_addons || []).map((a) => ({ name: a.name, price: Number(a.price) || 0 })),
      lineTotal: Number(l.line_total) || 0,
    }))
  return {
    id: o.id, ref: o.reference, locationId: o.location_id, locationName: undefined,
    channel: o.channel, status: o.status || 'new',
    createdAt: o.created_at || `${o.date}T${o.time || '00:00'}`,
    date: o.date, time: (o.time || '').slice(0, 5),
    customerName: o.customer_name || '', notes: o.notes || '', payment: o.payment || 'Card',
    promoCode: o.promo_code || null,
    lines,
    itemCount: lines.reduce((s, l) => s + l.qty, 0) || Number(o.qty) || 0,
    total: Number(o.total) || 0,
  }
}

// Pull DB truth into the local cache. Fetches ALL locations (pages filter
// client-side), MERGES local-only orders so nothing captured offline is lost,
// and falls back to the existing cache on any error. Returns the merged list.
export async function syncOrders() {
  try {
    const { data, error } = await supabase
      .from('orders')
      .select('id, location_id, reference, date, time, channel, status, customer_name, notes, total, qty, items, promo_code, created_at, order_line_items(id, position, item_name, recipe_id, qty, unit_price, line_total, line_item_addons(name, price))')
      .order('created_at', { ascending: false })
    if (error) throw error

    const dbOrders = (data || []).map(mapDbOrder)
    const dbIds = new Set(dbOrders.map((o) => o.id))
    const localOnly = readJSON(ORDERS_KEY, []).filter((o) => !dbIds.has(o.id))
    const merged = [...dbOrders, ...localOnly]
    writeJSON(ORDERS_KEY, merged)
    return loadOrders()
  } catch (e) {
    console.warn('[ordersStore] syncOrders failed — using local cache:', e?.message || e)
    return loadOrders()
  }
}
