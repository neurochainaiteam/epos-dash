// ---------------------------------------------------------------------------
// P&L targets/budget store — per-location targets for the key P&L lines.
// Shape: { revenue, netMarginPct, labour, cogs, overheads } (numbers or undef).
// Targets are period-agnostic monthly figures; the page scales/labels as needed.
//
// HYBRID PERSISTENCE (migration 0006 applied 2026-07-02): saveTargets writes the
// per-metric rows to Supabase `pnl_targets` (delete-then-insert for the location)
// AND localStorage; DB is best-effort/background. loadTargets reads the sync
// cache; syncTargets() pulls DB truth into it on mount. 'all' rollup stays
// local-only (location_id FKs to a real branch). Director-only write in-app.
// ---------------------------------------------------------------------------

import { supabase } from '@/lib/supabase'

const KEY = 'neurochain.pnlTargets'
const warn = (e) => console.warn('[targetsStore] Supabase failed (kept locally):', e?.message || e)

export const TARGET_FIELDS = [
  { key: 'revenue',      label: 'Revenue',            kind: 'money',   favourableWhenUnder: false },
  { key: 'netMarginPct', label: 'Net profit margin',  kind: 'percent', favourableWhenUnder: false },
  { key: 'cogs',         label: 'Cost of goods sold', kind: 'money',   favourableWhenUnder: true },
  { key: 'labour',       label: 'Labour cost',        kind: 'money',   favourableWhenUnder: true },
  { key: 'overheads',    label: 'Overheads',          kind: 'money',   favourableWhenUnder: true },
]

function readAll() {
  try { const raw = localStorage.getItem(KEY); return raw ? JSON.parse(raw) : {} } catch { return {} }
}

export function loadTargets(locationId) {
  return readAll()[locationId] || {}
}

export function saveTargets(locationId, targets) {
  const all = readAll()
  const clean = {}
  TARGET_FIELDS.forEach((f) => {
    const v = targets[f.key]
    if (v !== '' && v != null && !Number.isNaN(Number(v))) clean[f.key] = Number(v)
  })
  all[locationId] = clean
  try { localStorage.setItem(KEY, JSON.stringify(all)) } catch { /* ignore */ }

  // Background DB sync: replace this location's rows with the current metrics.
  if (locationId && locationId !== 'all') {
    ;(async () => {
      const { error: dErr } = await supabase.from('pnl_targets').delete().eq('location_id', locationId)
      if (dErr) throw dErr
      const rows = Object.entries(clean).map(([metric, target_value]) => ({ location_id: locationId, metric, target_value }))
      if (rows.length) {
        const { error } = await supabase.from('pnl_targets').insert(rows)
        if (error) throw error
      }
    })().catch(warn)
  }
  return clean
}

// Pull DB targets for a location into the local cache. Does NOT clobber a
// local-only set when the DB has none for this location (avoids wiping targets
// entered before this swap existed).
export async function syncTargets(locationId) {
  if (!locationId || locationId === 'all') return loadTargets(locationId)
  try {
    const { data, error } = await supabase.from('pnl_targets').select('metric, target_value').eq('location_id', locationId)
    if (error) throw error
    if (data && data.length) {
      const obj = {}
      data.forEach((r) => { obj[r.metric] = Number(r.target_value) })
      const all = readAll(); all[locationId] = obj
      try { localStorage.setItem(KEY, JSON.stringify(all)) } catch { /* ignore */ }
      return obj
    }
  } catch (e) { warn(e) }
  return loadTargets(locationId)
}
