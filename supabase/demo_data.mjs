// ---------------------------------------------------------------------------
// demo_data.mjs — populate the live Supabase DB with a rich, realistic ~90-day
// demo dataset so every page/chart looks like the real deal for showing people.
//
// Bottom-up + coherent: individual orders (with itemised line items + add-ons)
// are generated first, then daily_snapshots/hourly_revenue/best_sellers are
// DERIVED from them, so the revenue tiles (read from orders) and the P&L cost
// tiles (read from daily_snapshots) always agree.
//
// The window ENDS TODAY. The existing pg_cron `roll-seed-dates-daily` job keeps
// MAX(date)=today each morning, so the demo slides forward and stays current
// with no maintenance. (reservations/shifts/campaigns aren't date-rolled by that
// job — re-run `seed` if you show the app weeks later and want a fresh rota.)
//
// Usage (from the project root, needs .env.local SUPABASE_DB_URL):
//   node supabase/demo_data.mjs seed          # ADDITIVE: upsert day-keyed tables, insert the
//                                              # rest. Non-destructive; safe to run now.
//   node supabase/demo_data.mjs reset         # DESTRUCTIVE: wipe operational tables first, then
//                                              # regenerate a clean demo (removes any duplicates).
//   node supabase/demo_data.mjs wipe --confirm # empty operational tables (GO-LIVE: run once
//                                              # before connecting the real EPOS feed)
//   node supabase/demo_data.mjs dryrun        # generate + print counts only, no DB writes
//
// NEVER writes to reference tables (locations/staff_members/recipes/
// inventory_items/inventory_batches/profiles) or to call_log / legacy bookings.
// ---------------------------------------------------------------------------

import pg from 'pg'
import fs from 'fs'
import crypto from 'crypto'

const MODE = process.argv[2] || 'seed'
const CONFIRM = process.argv.includes('--confirm')

// ---- env ----
const env = Object.fromEntries(
  fs.readFileSync(new URL('../.env.local', import.meta.url), 'utf8')
    .split('\n').filter((l) => l.includes('='))
    .map((l) => { const i = l.indexOf('='); return [l.slice(0, i).trim(), l.slice(i + 1).trim().replace(/^["']|["']$/g, '')] }),
)
if (!env.SUPABASE_DB_URL) { console.error('Missing SUPABASE_DB_URL in .env.local'); process.exit(1) }

// ---- deterministic PRNG (stable re-runs) ----
let _s = 0x9e3779b9
function rnd() { _s |= 0; _s = (_s + 0x6D2B79F5) | 0; let t = Math.imul(_s ^ (_s >>> 15), 1 | _s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
const ri = (a, b) => a + Math.floor(rnd() * (b - a + 1))          // int in [a,b]
const rf = (a, b) => a + rnd() * (b - a)
const pick = (arr) => arr[Math.floor(rnd() * arr.length)]
const wpick = (items) => { // items: [{v, w}]
  const tot = items.reduce((s, x) => s + x.w, 0); let r = rnd() * tot
  for (const it of items) { r -= it.w; if (r <= 0) return it.v } return items[items.length - 1].v
}
const round2 = (n) => Math.round(n * 100) / 100

// ---- date helpers (UTC, anchored to real today) ----
const DAYS = 90
const today = new Date()
today.setUTCHours(0, 0, 0, 0)
const dayStr = (d) => d.toISOString().slice(0, 10)
const addDays = (d, n) => { const x = new Date(d); x.setUTCDate(x.getUTCDate() + n); return x }
const windowDates = Array.from({ length: DAYS }, (_, i) => addDays(today, -(DAYS - 1 - i))) // oldest→today
const TODAY = dayStr(today)

const uuid = () => crypto.randomUUID()
const nowIso = new Date().toISOString()

// ---- weekday demand + branch profile ----
const WEEKDAY_MULT = { 0: 1.15, 1: 0.72, 2: 0.70, 3: 0.80, 4: 0.95, 5: 1.50, 6: 1.65 } // Sun..Sat
const BRANCH = {
  bham: { baseOrders: 34, overheadDay: 235 },
  leic: { baseOrders: 26, overheadDay: 185 },
  cov:  { baseOrders: 20, overheadDay: 150 },
}

const ADDONS = [
  { name: 'Extra cheese', price: 1.50, w: 40 },
  { name: 'Garlic & herb dip', price: 0.75, w: 22 },
  { name: 'Stuffed crust', price: 2.00, w: 14 },
  { name: 'Extra pepperoni', price: 1.80, w: 10 },
  { name: 'BBQ dip', price: 0.75, w: 9 },
  { name: 'Chilli flakes', price: 0.30, w: 5 },
]
const CHANNELS = [
  { v: 'In-store', w: 30 }, { v: 'Just Eat', w: 22 }, { v: 'Uber Eats', w: 18 },
  { v: 'Deliveroo', w: 16 }, { v: 'Website', w: 14 },
]
const HOUR_W = { 11: 0.4, 12: 1.0, 13: 1.1, 14: 0.7, 15: 0.4, 16: 0.5, 17: 0.8, 18: 1.3, 19: 1.5, 20: 1.4, 21: 1.0, 22: 0.6, 23: 0.3 }
const WASTE_REASONS = ['Over-prepped', 'Burnt', 'Expired', 'Order error', 'Spoiled', 'End of day', 'Over-portioned', 'Dropped']
const WASTE_UNITS = ['kg', 'each', 'units', 'pizza', 'portions']

// ---------------------------------------------------------------------------
async function main() {
  const c = new pg.Client({ connectionString: env.SUPABASE_DB_URL, ssl: { rejectUnauthorized: false } })
  await c.connect()
  const q = async (sql, p) => (await c.query(sql, p)).rows

  if (MODE === 'wipe') {
    if (!CONFIRM) { console.error('Refusing to wipe without --confirm. This empties all operational demo tables.'); process.exit(1) }
    await wipe(c); console.log('✅ Operational tables emptied. Reference data untouched.'); await c.end(); return
  }
  if (!['seed', 'reset', 'dryrun'].includes(MODE)) { console.error(`Unknown mode "${MODE}". Use "seed", "reset", "dryrun", or "wipe --confirm".`); process.exit(1) }

  // ---- load reference data ----
  const locs = (await q(`select id from public.locations where coalesce(status,'active')='active' order by id`)).map((r) => r.id)
  const recipesByLoc = {}, staffByLoc = {}, invByLoc = {}
  for (const loc of locs) {
    recipesByLoc[loc] = await q(`select id, dish, price::float, portion_cost::float from public.recipes where location_id=$1`, [loc])
    staffByLoc[loc]   = await q(`select id, name, shifts from public.staff_members where location_id=$1`, [loc])
    invByLoc[loc]     = await q(`select name, cost::float, unit from public.inventory_items where location_id=$1`, [loc])
  }

  const DRY = MODE === 'dryrun'
  if (MODE === 'reset') { console.log(`Wiping operational tables…`); await wipe(c) }
  else if (DRY) { console.log('DRY RUN — generating only, no wipe, no insert.') }
  else { console.log('ADDITIVE seed — day-keyed tables upsert, no delete.') }

  // ---- accumulators ----
  const orders = [], lineItems = [], addons = [], snapshots = [], hourly = [], best = []
  const waste = [], expenses = [], floors = [], tables = [], reservations = [], shifts = [], campaigns = []
  const wasteTargets = [], pnlTargets = [], counters = []
  const seqByLoc = {}; locs.forEach((l) => (seqByLoc[l] = 0))
  let globalRef = 10000
  const bestMap = {}    // loc -> date -> dish -> {qty, revenue}
  const prevSnap = {}   // loc -> previous day's metrics (for deltas)

  // recipe popularity weight: pizzas heavier
  const recW = (r) => (/12"|\(12/.test(r.dish) ? 3.2 : /fries|garlic|wings|sticks|wedges|bread|supreme/i.test(r.dish) ? 1.4 : 1.0)

  for (const loc of locs) {
    const prof = BRANCH[loc] || { baseOrders: 22, overheadDay: 170 }
    const recipes = recipesByLoc[loc]
    if (!recipes.length) continue
    bestMap[loc] = {}

    for (const d of windowDates) {
      const ds = dayStr(d)
      const isToday = ds === TODAY
      const wd = d.getUTCDay()
      const n = Math.max(3, Math.round(prof.baseOrders * WEEKDAY_MULT[wd] * rf(0.82, 1.18)))
      bestMap[loc][ds] = {}
      let dayRevenue = 0
      const hourAgg = {} // hour -> {revenue, orders}

      for (let o = 0; o < n; o++) {
        const orderId = uuid()
        const nLines = wpick([{ v: 1, w: 35 }, { v: 2, w: 35 }, { v: 3, w: 20 }, { v: 4, w: 10 }])
        let total = 0, qtySum = 0
        const itemNames = []
        for (let li = 0; li < nLines; li++) {
          const r = wpick(recipes.map((x) => ({ v: x, w: recW(x) })))
          const qty = wpick([{ v: 1, w: 80 }, { v: 2, w: 20 }])
          const unit = r.price
          const isPizza = /12"|\(12/.test(r.dish)
          const lineId = uuid()
          let lineAddonTotal = 0
          const addonCount = isPizza ? wpick([{ v: 0, w: 43 }, { v: 1, w: 45 }, { v: 2, w: 12 }]) : wpick([{ v: 0, w: 90 }, { v: 1, w: 10 }])
          for (let a = 0; a < addonCount; a++) {
            const ad = wpick(ADDONS.map((x) => ({ v: x, w: x.w })))
            addons.push({ id: uuid(), line_item_id: lineId, name: ad.name, price: ad.price })
            lineAddonTotal += ad.price
          }
          const lineTotal = round2(unit * qty + lineAddonTotal)
          lineItems.push({ id: lineId, order_id: orderId, recipe_id: r.id, item_name: r.dish, qty, unit_price: unit, line_total: lineTotal, position: li })
          total += lineTotal; qtySum += qty
          itemNames.push(qty > 1 ? `${qty}× ${r.dish}` : r.dish)
          // best sellers accumulation (by dish)
          const bm = (bestMap[loc][ds][r.dish] ||= { qty: 0, revenue: 0 })
          bm.qty += qty; bm.revenue += round2(unit * qty)
        }
        total = round2(total)
        dayRevenue += total

        // time weighted to peaks
        const hour = Number(wpick(Object.entries(HOUR_W).map(([h, w]) => ({ v: h, w }))))
        const minute = ri(0, 59)
        const timeStr = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00`
        const ha = (hourAgg[hour] ||= { revenue: 0, orders: 0 }); ha.revenue += total; ha.orders += 1

        const status = isToday
          ? wpick([{ v: 'completed', w: 50 }, { v: 'new', w: 25 }, { v: 'preparing', w: 20 }, { v: 'cancelled', w: 5 }])
          : wpick([{ v: 'completed', w: 95 }, { v: 'cancelled', w: 5 }])
        seqByLoc[loc]++
        orders.push({
          id: orderId, location_id: loc, reference: `#${globalRef++}`, date: ds, time: timeStr,
          items: itemNames.join(', ').slice(0, 240), qty: qtySum, total, payment: wpick([{ v: 'Card', w: 72 }, { v: 'Cash', w: 28 }]),
          channel: wpick(CHANNELS), status, customer_name: null, notes: null, promo_code: null,
        })
      }

      // ---- daily snapshot derived from the day's orders ----
      const revenue = round2(dayRevenue)
      const cogs = round2(revenue * rf(0.285, 0.315))
      const labour = round2(revenue * rf(0.225, 0.265))
      const overheads = round2(prof.overheadDay * rf(0.9, 1.1))
      const netProfit = round2(revenue - cogs - labour - overheads)
      const prev = prevSnap[loc]
      const delta = (cur, p) => (p == null ? 0 : round2(cur - p))
      snapshots.push({
        id: uuid(), location_id: loc, date: ds, revenue, cogs, labour, overheads, order_count: n,
        revenue_delta: delta(revenue, prev?.revenue), cogs_delta: delta(cogs, prev?.cogs),
        labour_delta: delta(labour, prev?.labour), overheads_delta: delta(overheads, prev?.overheads),
        net_profit_delta: delta(netProfit, prev?.netProfit), order_count_delta: delta(n, prev?.order_count),
      })
      prevSnap[loc] = { revenue, cogs, labour, overheads, netProfit, order_count: n }

      // ---- hourly_revenue + best_sellers: only recent 14 days (that's all the UI reads by date) ----
      const daysAgo = Math.round((today - d) / 86400000)
      if (daysAgo <= 13) {
        for (const [h, agg] of Object.entries(hourAgg)) {
          hourly.push({ id: uuid(), location_id: loc, date: ds, hour: `${String(h).padStart(2, '0')}:00`, revenue: round2(agg.revenue), orders: agg.orders })
        }
        const ranked = Object.entries(bestMap[loc][ds]).map(([name, v]) => ({ name, qty: v.qty, revenue: round2(v.revenue) }))
          .sort((a, b) => b.revenue - a.revenue).slice(0, 5)
        ranked.forEach((r, i) => best.push({ id: uuid(), location_id: loc, date: ds, name: r.name, qty: r.qty, revenue: r.revenue, rank: i + 1 }))
      }
    }

    // ---- waste (across window) ----
    const nWaste = ri(28, 40)
    for (let w = 0; w < nWaste; w++) {
      const d = pick(windowDates); const item = pick(invByLoc[loc].length ? invByLoc[loc] : [{ name: 'Dough balls', cost: 0.35, unit: 'each' }])
      const unit = pick(WASTE_UNITS); const amt = round2(rf(0.5, 8))
      const cost = round2(rf(2, 22))
      waste.push({ id: uuid(), location_id: loc, date: dayStr(d), item: item.name, qty: `${amt} ${unit}`, reason: pick(WASTE_REASONS), cost, note: '' })
    }

    // ---- expenses (recurring monthly + occasional one-offs) ----
    const rent = { bham: 3200, leic: 2600, cov: 2100 }[loc] || 2400
    const propVendor = { bham: 'Ladypool Estates', leic: 'Belgrave Property', cov: 'Far Gosford Lettings' }[loc] || 'Property Co'
    const monthAnchors = [-2, -1, 0].map((m) => { const x = new Date(today); x.setUTCMonth(x.getUTCMonth() + m, 1); return x })
    const recur = (cat, vendor, amount, day = 1) => {
      const rid = uuid()
      monthAnchors.forEach((m) => {
        const dt = new Date(m); dt.setUTCDate(day); if (dt > today) return
        expenses.push({ id: uuid(), location_id: loc, reference: '', date: dayStr(dt), category: cat, vendor, amount, note: '', recurring: true, recurrence_period: 'monthly', recurrence_id: rid, receipt_url: null })
      })
    }
    recur('Rent', propVendor, rent, 1)
    recur('Utilities', pick(['British Gas', 'EDF Energy']), round2(rf(0.11, 0.14) * rent / 3), 5)
    recur('Software & EPOS', 'NeuroChain Ai', 99, 3)
    recur('Insurance', 'NFU Mutual', round2(rf(120, 160)), 8)
    recur('Cleaning', 'SpotlessPro', round2(rf(150, 185)), 12)
    // one-offs
    for (let e = 0; e < ri(10, 16); e++) {
      const d = pick(windowDates)
      const kind = wpick([
        { v: ['Packaging', 'Pack-It', () => round2(rf(110, 190))], w: 40 },
        { v: ['Marketing', 'Meta Ads', () => round2(rf(140, 420))], w: 22 },
        { v: ['Repairs & maintenance', 'OvenFix Ltd', () => round2(rf(90, 300))], w: 18 },
        { v: ['Ingredients top-up', 'Bidfood', () => round2(rf(180, 520))], w: 20 },
      ])
      expenses.push({ id: uuid(), location_id: loc, reference: '', date: dayStr(d), category: kind[0], vendor: kind[1], amount: kind[2](), note: '', recurring: false, recurrence_period: null, recurrence_id: null, receipt_url: null })
    }

    // ---- floor plan: one floor + tables ----
    const floorId = uuid()
    floors.push({ id: floorId, location_id: loc, name: 'Main Floor', position: 0 })
    const nTables = ri(8, 12)
    const localTables = []
    for (let t = 0; t < nTables; t++) {
      const tid = uuid(); const cap = pick([2, 2, 4, 4, 4, 6])
      const col = t % 4, row = Math.floor(t / 4)
      const shape = cap <= 2 ? 'circle' : 'rectangle'
      tables.push({ id: tid, location_id: loc, floor_id: floorId, number: t + 1, x: 60 + col * 150, y: 60 + row * 130, w: shape === 'circle' ? 70 : 110, h: 70, shape, capacity: cap })
      localTables.push({ id: tid, cap })
    }

    // ---- reservations (recent + upcoming week) ----
    const NAMES = ['Sharma party', 'Ahmed', 'Taylor', 'O’Brien', 'Patel', 'Nguyen', 'Walsh', 'Begum', 'Clarke', 'Kaur', 'Reid', 'Hussain']
    const nRes = ri(9, 14)
    for (let r = 0; r < nRes; r++) {
      const offset = ri(-3, 7); const d = addDays(today, offset)
      const tbl = pick(localTables)
      const status = offset < 0 ? pick(['completed', 'completed', 'cancelled']) : offset === 0 ? pick(['booked', 'seated']) : 'booked'
      reservations.push({
        id: uuid(), location_id: loc, name: pick(NAMES), party_size: ri(2, Math.max(2, tbl.cap)), date: dayStr(d),
        time: `${ri(17, 21)}:${pick(['00', '15', '30', '45'])}`, duration_min: pick([60, 90, 90, 120]),
        contact: `07${ri(100, 999)}${ri(100000, 999999)}`, notes: null, table_id: tbl.id, walk_in: false, status,
      })
    }

    // ---- rota shifts: this week (Mon) + next week from staff patterns ----
    const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
    const monday = addDays(today, -((today.getUTCDay() + 6) % 7)) // this week's Monday
    for (let wk = 0; wk < 2; wk++) {
      for (let dd = 0; dd < 7; dd++) {
        const d = addDays(monday, wk * 7 + dd)
        const label = WD[d.getUTCDay()]
        for (const s of staffByLoc[loc]) {
          const pat = s.shifts && s.shifts[label]
          if (!pat) continue
          const [start, end] = String(pat).split(/[–—-]/).map((x) => x.trim())
          if (!start || !end) continue
          shifts.push({ id: uuid(), location_id: loc, staff_id: s.id, date: dayStr(d), start_time: start, end_time: end, note: '', created_at: nowIso })
        }
      }
    }

    // ---- campaigns ----
    campaigns.push({
      id: uuid(), location_id: loc, name: 'Weekend 20% Off', message: 'This weekend only — 20% off all pizzas with code WEEKEND20. Order now!',
      segment: 'All customers', promo_code: 'WEEKEND20', discount: '20%', schedule_at: addDays(today, -ri(3, 20)).toISOString(),
      sms_count: ri(600, 1400), sms_rate: 0.04, status: 'sent', created_at: nowIso,
    })
    campaigns.push({
      id: uuid(), location_id: loc, name: 'Midweek Meal Deal', message: 'Any pizza + side + drink £15.99 Tue–Thu. Reply STOP to opt out.',
      segment: 'Lapsed (30d+)', promo_code: 'MIDWEEK15', discount: '£15.99', schedule_at: addDays(today, ri(2, 6)).toISOString(),
      sms_count: ri(300, 700), sms_rate: 0.04, status: 'scheduled', created_at: nowIso,
    })

    // ---- targets ----
    wasteTargets.push({ location_id: loc, target_pct: { bham: 3, leic: 3.5, cov: 4 }[loc] || 3, updated_at: nowIso })
    const monthlyRev = { bham: 26000, leic: 20000, cov: 15000 }[loc] || 18000
    ;[['revenue', monthlyRev], ['netMarginPct', 20], ['cogs', round2(monthlyRev * 0.30)], ['labour', round2(monthlyRev * 0.24)], ['overheads', round2(prof.overheadDay * 30)]]
      .forEach(([metric, target_value]) => pnlTargets.push({ location_id: loc, metric, target_value, updated_at: nowIso }))

    counters.push({ location_id: loc, last_seq: seqByLoc[loc] })
  }

  // ---- insert everything ----
  console.log(`Generated: ${orders.length} orders, ${lineItems.length} line items, ${addons.length} add-ons, ${snapshots.length} snapshots, ${hourly.length} hourly, ${best.length} best-sellers, ${waste.length} waste, ${expenses.length} expenses, ${reservations.length} reservations, ${shifts.length} shifts, ${tables.length} tables, ${campaigns.length} campaigns.`)
  if (DRY) { console.log('DRY RUN complete — no DB changes made.'); await c.end(); return }
  await bulk(c, 'orders', ['id', 'location_id', 'reference', 'date', 'time', 'items', 'qty', 'total', 'payment', 'channel', 'status', 'customer_name', 'notes', 'promo_code'], orders)
  await bulk(c, 'order_line_items', ['id', 'order_id', 'recipe_id', 'item_name', 'qty', 'unit_price', 'line_total', 'position'], lineItems)
  await bulk(c, 'line_item_addons', ['id', 'line_item_id', 'name', 'price'], addons)
  await bulk(c, 'order_counters', ['location_id', 'last_seq'], counters, { target: 'location_id' })
  await bulk(c, 'daily_snapshots', ['id', 'location_id', 'date', 'revenue', 'cogs', 'labour', 'overheads', 'order_count', 'revenue_delta', 'cogs_delta', 'labour_delta', 'overheads_delta', 'net_profit_delta', 'order_count_delta'], snapshots, { target: 'location_id, date' })
  await bulk(c, 'hourly_revenue', ['id', 'location_id', 'date', 'hour', 'revenue', 'orders'], hourly, { target: 'location_id, date, hour' })
  await bulk(c, 'best_sellers', ['id', 'location_id', 'date', 'name', 'qty', 'revenue', 'rank'], best, { target: 'location_id, date, name' })
  await bulk(c, 'waste_log', ['id', 'location_id', 'date', 'item', 'qty', 'reason', 'cost', 'note'], waste)
  await bulk(c, 'expenses', ['id', 'location_id', 'reference', 'date', 'category', 'vendor', 'amount', 'note', 'recurring', 'recurrence_period', 'recurrence_id', 'receipt_url'], expenses)
  await bulk(c, 'floors', ['id', 'location_id', 'name', 'position'], floors)
  await bulk(c, 'floor_tables', ['id', 'location_id', 'floor_id', 'number', 'x', 'y', 'w', 'h', 'shape', 'capacity'], tables)
  await bulk(c, 'reservations', ['id', 'location_id', 'name', 'party_size', 'date', 'time', 'duration_min', 'contact', 'notes', 'table_id', 'walk_in', 'status'], reservations)
  await bulk(c, 'shifts', ['id', 'location_id', 'staff_id', 'date', 'start_time', 'end_time', 'note', 'created_at'], shifts)
  await bulk(c, 'campaigns', ['id', 'location_id', 'name', 'message', 'segment', 'promo_code', 'discount', 'schedule_at', 'sms_count', 'sms_rate', 'status', 'created_at'], campaigns)
  await bulk(c, 'waste_targets', ['location_id', 'target_pct', 'updated_at'], wasteTargets, { target: 'location_id' })
  await bulk(c, 'pnl_targets', ['location_id', 'metric', 'target_value', 'updated_at'], pnlTargets, { target: 'location_id, metric' })

  // Multi-tenant: service-role inserts bypass the org_id auto-stamp, so any row we
  // just wrote with a null org_id belongs to the demo org ("Client #1"). Stamp them
  // so the demo data is visible under the org walls (migration 0016).
  const demoOrg = (await q(`select id from public.organizations where slug='client-1-demo'`))[0]?.id
  if (demoOrg) {
    const tables = ['orders','order_line_items','line_item_addons','order_counters','daily_snapshots','hourly_revenue','best_sellers','waste_log','expenses','floors','floor_tables','reservations','shifts','campaigns','waste_targets','pnl_targets']
    for (const t of tables) await c.query(`update public.${t} set org_id = $1 where org_id is null`, [demoOrg])
    console.log(`   stamped new demo rows into org ${demoOrg}`)
  }

  // sanity: does today have data?
  const chk = await q(`select count(*)::int n from public.orders where date=$1`, [TODAY])
  const snapChk = await q(`select count(*)::int n from public.daily_snapshots where date=$1`, [TODAY])
  console.log(`\n✅ Demo seeded. Today (${TODAY}): ${chk[0].n} orders, ${snapChk[0].n} snapshots.`)
  console.log(`   Window: ${dayStr(windowDates[0])} → ${TODAY} (${DAYS} days) across ${locs.length} branches.`)
  await c.end()
}

// FK-safe wipe of operational tables (reference tables untouched).
async function wipe(c) {
  const order = [
    'line_item_addons', 'order_line_items', 'orders', 'order_counters',
    'reservations', 'floor_tables', 'floors', 'shifts',
    'hourly_revenue', 'best_sellers', 'daily_snapshots',
    'waste_log', 'expenses', 'campaigns', 'waste_targets', 'pnl_targets',
  ]
  for (const t of order) await c.query(`delete from public.${t}`)
}

// Chunked multi-row insert, with optional ON CONFLICT upsert.
// conflict = { target: 'col_a, col_b' } → updates every non-target column from EXCLUDED.
async function bulk(c, table, cols, rows, conflict = null, chunkSize = 700) {
  if (!rows.length) return
  const targetCols = conflict ? conflict.target.split(',').map((s) => s.trim()) : []
  const updateCols = cols.filter((x) => x !== 'id' && !targetCols.includes(x))
  const onConflict = conflict
    ? ` on conflict (${conflict.target}) do update set ${updateCols.map((x) => `"${x}"=excluded."${x}"`).join(', ')}`
    : ''
  for (let i = 0; i < rows.length; i += chunkSize) {
    const chunk = rows.slice(i, i + chunkSize)
    const params = []
    const tuples = chunk.map((r, ri) => {
      const ph = cols.map((_, ci) => `$${ri * cols.length + ci + 1}`)
      cols.forEach((col) => params.push(r[col] === undefined ? null : r[col]))
      return `(${ph.join(',')})`
    })
    await c.query(`insert into public.${table} (${cols.map((x) => `"${x}"`).join(',')}) values ${tuples.join(',')}${onConflict}`, params)
  }
}

main().catch((e) => { console.error('FAILED:', e.message); process.exit(1) })
