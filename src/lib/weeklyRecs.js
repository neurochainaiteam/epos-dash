// ---------------------------------------------------------------------------
// Weekly recommendations store — keeps ONE generated set per (week, location).
//
// The Recommendations page generates a set once per week from that week's data
// and stores it here keyed by the week's Monday id + location. On a new week
// the old set is pruned (no history kept) and a fresh one is generated.
//
// HYBRID PERSISTENCE (migration 0004 applied 2026-07-02): saveWeeklyRecs upserts
// the set to Supabase `weekly_recommendations` (payload jsonb, unique
// week_start+location_id) AND localStorage; DB is best-effort/background.
// loadWeeklyRecs reads the sync cache; syncWeeklyRecs() pulls a DB set into the
// cache on mount so the page's generate-once flow serves the shared set.
// ---------------------------------------------------------------------------

import { supabase } from '@/lib/supabase'

const PREFIX = 'neurochain.weeklyRecs'
const keyFor = (weekId, locationId) => `${PREFIX}.${weekId}.${locationId}`

export function loadWeeklyRecs(weekId, locationId) {
  try {
    const raw = localStorage.getItem(keyFor(weekId, locationId))
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

export function saveWeeklyRecs(weekId, locationId, cards, generatedAt) {
  try {
    const record = { weekId, locationId, generatedAt: generatedAt || new Date().toISOString(), cards }
    localStorage.setItem(keyFor(weekId, locationId), JSON.stringify(record))
    pruneOtherWeeks(weekId)
    // Background DB upsert (one set per week per location).
    supabase.from('weekly_recommendations')
      .upsert({ week_start: weekId, location_id: locationId, generated_at: record.generatedAt, payload: cards }, { onConflict: 'week_start,location_id' })
      .then(({ error }) => { if (error) console.warn('[weeklyRecs] saveWeeklyRecs → Supabase failed (kept locally):', error.message) })
    return record
  } catch {
    return null
  }
}

// Pull a DB set for (week, location) into the local cache so loadWeeklyRecs
// finds it. Returns the record or null; never throws.
export async function syncWeeklyRecs(weekId, locationId) {
  try {
    const { data, error } = await supabase.from('weekly_recommendations')
      .select('generated_at, payload')
      .eq('week_start', weekId).eq('location_id', locationId)
      .maybeSingle()
    if (error) throw error
    if (data && Array.isArray(data.payload) && data.payload.length) {
      const record = { weekId, locationId, generatedAt: data.generated_at, cards: data.payload }
      localStorage.setItem(keyFor(weekId, locationId), JSON.stringify(record))
      return record
    }
  } catch (e) {
    console.warn('[weeklyRecs] syncWeeklyRecs failed — using local cache:', e?.message || e)
  }
  return null
}

// Discard every stored week that isn't the current one — we only ever show the
// current week, so last week's sets are cleared the moment Monday flips.
function pruneOtherWeeks(currentWeekId) {
  try {
    const keep = `${PREFIX}.${currentWeekId}.`
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i)
      if (k && k.startsWith(`${PREFIX}.`) && !k.startsWith(keep)) {
        localStorage.removeItem(k)
      }
    }
  } catch {
    /* ignore */
  }
}
