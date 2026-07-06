// ---------------------------------------------------------------------------
// roll_dates_to_today.mjs — shift the seed's dated rows so the newest row in
// each operational table lands on TODAY. Fixes the "dashboard goes blank" issue
// (db.js pins today's snapshot / orders / hourly revenue / best-sellers /
// bookings / call log to `.eq('date', new Date())`).
//
// Idempotent + re-runnable: each run re-anchors each table's MAX date to today,
// so running it again tomorrow rolls everything forward by one more day. Safe to
// schedule daily (cron / launchd / a Supabase routine).
//
// Uses the service-role key from .env.local (bypasses RLS). Run:
//   node supabase/roll_dates_to_today.mjs
// ---------------------------------------------------------------------------
import { createClient } from '@supabase/supabase-js'
import { readFileSync } from 'node:fs'

const env = Object.fromEntries(
  readFileSync(new URL('../.env.local', import.meta.url), 'utf8')
    .split('\n').filter((l) => l && !l.startsWith('#'))
    .map((l) => { const i = l.indexOf('='); return [l.slice(0, i), l.slice(i + 1)] }),
)
const sb = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })

// Match db.js exactly: TODAY = new Date().toISOString().slice(0,10) (UTC date).
const TODAY = new Date().toISOString().slice(0, 10)
const DAY = 86400000
const toStr = (ms) => new Date(ms).toISOString().slice(0, 10)
const daysBetween = (a, b) => Math.round((Date.parse(a) - Date.parse(b)) / DAY)

// Operational tables whose newest day should read as "today".
const TABLES = ['daily_snapshots', 'hourly_revenue', 'best_sellers', 'orders', 'bookings', 'waste_log', 'call_log', 'expenses']

console.log('Rolling seed dates → today =', TODAY, '\n')
for (const table of TABLES) {
  const { data, error } = await sb.from(table).select('date')
  if (error) { console.log(table.padEnd(16), '— skipped:', error.message); continue }
  const dates = [...new Set((data || []).map((r) => r.date))].filter(Boolean)
  if (!dates.length) { console.log(table.padEnd(16), '— no dated rows'); continue }
  const max = dates.sort()[dates.length - 1]
  const delta = daysBetween(TODAY, max)
  if (delta === 0) { console.log(table.padEnd(16), '✓ already anchored to today'); continue }
  // Shift each distinct date by delta. Process in the direction that never
  // collides with a not-yet-shifted date (descending for forward shifts).
  const ordered = delta > 0 ? dates.sort().reverse() : dates.sort()
  let moved = 0
  for (const d of ordered) {
    const nd = toStr(Date.parse(d) + delta * DAY)
    const { error: uErr, count } = await sb.from(table).update({ date: nd }, { count: 'exact' }).eq('date', d)
    if (uErr) { console.log(table.padEnd(16), '✗', d, '→', nd, uErr.message); continue }
    moved += count || 0
  }
  console.log(table.padEnd(16), `✓ shifted ${delta >= 0 ? '+' : ''}${delta}d (${moved} rows, newest ${max} → ${TODAY})`)
}
console.log('\nDone.')
