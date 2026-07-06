// ---------------------------------------------------------------------------
// Waste page extras:
//   - per-location target waste %
//   - the set of inventory batches already auto-logged as expired waste, so the
//     expiry sweep never double-counts a batch.
//
// HYBRID PERSISTENCE (migration 0008 applied 2026-07-02): saveWasteTarget writes
// the per-location row to Supabase `waste_targets` (upsert on location_id) AND
// localStorage; DB is best-effort/background. loadWasteTarget reads the sync
// cache; syncWasteTargets() pulls DB truth into it on mount (won't clobber a
// local-only value when the DB has none). 'all' rollup stays local-only
// (location_id FKs to a real branch). The processed-batch set stays local as a
// client-side sweep guard — the DB's unique index on waste_log.batch_id is the
// server-side backstop against double-counting.
// ---------------------------------------------------------------------------

import { supabase } from '@/lib/supabase'
import { ALL_LOCATIONS_ID } from '@/data/mockData'

const TARGET_KEY = 'neurochain.wasteTargets'
const PROCESSED_KEY = 'neurochain.wasteExpiredBatches'
export const DEFAULT_WASTE_TARGET_PCT = 3
const warn = (e) => console.warn('[wasteExtras] Supabase failed (kept locally):', e?.message || e)

function read(key, fallback) { try { const r = localStorage.getItem(key); return r ? JSON.parse(r) : fallback } catch { return fallback } }
function write(key, v) { try { localStorage.setItem(key, JSON.stringify(v)) } catch { /* quota */ } }

export function loadWasteTarget(locationId) {
  const all = read(TARGET_KEY, {})
  return all[locationId] != null ? all[locationId] : DEFAULT_WASTE_TARGET_PCT
}
export function saveWasteTarget(locationId, pct) {
  const all = read(TARGET_KEY, {})
  all[locationId] = Number(pct)
  write(TARGET_KEY, all)

  // Background DB sync: upsert this location's target row.
  if (locationId && locationId !== ALL_LOCATIONS_ID) {
    ;(async () => {
      const { error } = await supabase
        .from('waste_targets')
        .upsert({ location_id: locationId, target_pct: Number(pct), updated_at: new Date().toISOString() }, { onConflict: 'location_id' })
      if (error) throw error
    })().catch(warn)
  }
}

// Pull the DB target for a location into the local cache. Does NOT clobber a
// local-only value when the DB has none for this location (avoids wiping a
// target entered before this swap existed).
export async function syncWasteTargets(locationId) {
  if (!locationId || locationId === ALL_LOCATIONS_ID) return loadWasteTarget(locationId)
  try {
    const { data, error } = await supabase.from('waste_targets').select('target_pct').eq('location_id', locationId).maybeSingle()
    if (error) throw error
    if (data && data.target_pct != null) {
      const all = read(TARGET_KEY, {})
      all[locationId] = Number(data.target_pct)
      write(TARGET_KEY, all)
    }
  } catch (e) { warn(e) }
  return loadWasteTarget(locationId)
}

// Batches already auto-wasted (dedup for the expiry sweep).
export function processedBatchIds() { return new Set(read(PROCESSED_KEY, [])) }
export function markBatchesProcessed(ids) {
  const set = processedBatchIds()
  ids.forEach((id) => set.add(id))
  write(PROCESSED_KEY, [...set])
}
