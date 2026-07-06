// ---------------------------------------------------------------------------
// Floor-plan + reservations store. Tables carry position/size/shape/capacity/
// floor; the editor works on a draft and commits on Save. Reservations drive
// covers, availability and colour status.
//
// HYBRID PERSISTENCE (migration 0012 applied 2026-07-02):
//   • saveFloorPlan upserts the location's floors + floor_tables to Supabase
//     (best-effort/background) and cleans up rows removed from the plan; the
//     draft keeps stable UUID ids so tables/reservations references survive.
//   • saveReservation / deleteReservation mirror to Supabase.
//   • syncBookings(locationId) pulls DB truth into the cache on page mount
//     (DB wins for the plan when present; reservations merge local-only).
//   • ids are bare UUIDs so they serve as DB primary keys / FKs directly.
// ---------------------------------------------------------------------------
import { supabase } from '@/lib/supabase'

const FKEY = 'neurochain.floors'      // { [locationId]: { floors:[{id,name}], tables:[...] } }
const RKEY = 'neurochain.reservations'

export const TABLE_SHAPES = ['square', 'rectangle', 'circle', 'lshape']
export const RES_STATUSES = ['booked', 'seated', 'completed', 'cancelled']

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const isUuid = (v) => typeof v === 'string' && UUID_RE.test(v)

function read(key, f) { try { const r = localStorage.getItem(key); return r ? JSON.parse(r) : f } catch { return f } }
function write(key, v) { try { localStorage.setItem(key, JSON.stringify(v)) } catch { /* quota */ } }
function id() { try { return crypto.randomUUID() } catch { return `f_${Date.now()}_${Math.round(Math.random() * 1e6)}` } }
const warn = (where) => (e) => console.warn(`[floorStore] ${where} → Supabase failed (kept locally):`, e?.message || e)

// --- Field mappers (localStorage ↔ DB) --------------------------------------
const floorToDb = (f, i, loc) => ({ id: f.id, location_id: loc, name: f.name, position: i })
const tableToDb = (t, loc) => ({ id: t.id, location_id: loc, floor_id: t.floorId, number: t.number, x: t.x, y: t.y, w: t.w, h: t.h, shape: t.shape, capacity: t.capacity })
const floorFromDb = (r) => ({ id: r.id, name: r.name })
const tableFromDb = (r) => ({ id: r.id, floorId: r.floor_id, number: r.number, x: Number(r.x), y: Number(r.y), w: Number(r.w), h: Number(r.h), shape: r.shape, capacity: r.capacity, locationId: r.location_id })
const resToDb = (r) => ({ id: r.id, location_id: r.locationId, name: r.name, party_size: Number(r.party) || 1, date: r.date, time: r.time, duration_min: Number(r.durationMin) || 90, contact: r.contact || null, notes: r.notes || null, table_id: isUuid(r.tableId) ? r.tableId : null, walk_in: !!r.walkIn, status: r.status || 'booked' })
const resFromDb = (r) => ({ id: r.id, locationId: r.location_id, name: r.name, party: r.party_size, date: r.date, time: (r.time || '').slice(0, 5), durationMin: r.duration_min, contact: r.contact || '', notes: r.notes || '', tableId: r.table_id || '', walkIn: r.walk_in, status: r.status || 'booked', createdAt: r.created_at })

// ---- Floor plan ------------------------------------------------------------
export function loadFloorPlan(locationId) {
  const all = read(FKEY, {})
  const fp = all[locationId]
  if (fp && fp.floors?.length) return fp
  return { floors: [{ id: id(), name: 'Ground Floor' }], tables: [] }
}
export function saveFloorPlan(locationId, fp) {
  const all = read(FKEY, {}); all[locationId] = fp; write(FKEY, all)
  if (locationId && locationId !== 'all') persistFloorPlan(locationId, fp).catch(warn('saveFloorPlan'))
}
async function persistFloorPlan(locationId, fp) {
  const floors = (fp.floors || []).filter((f) => isUuid(f.id))
  const tables = (fp.tables || []).filter((t) => isUuid(t.id) && isUuid(t.floorId))
  // Upsert current floors then tables (tables FK the floors).
  if (floors.length) {
    const { error } = await supabase.from('floors').upsert(floors.map((f, i) => floorToDb(f, i, locationId)), { onConflict: 'id' })
    if (error) throw error
  }
  if (tables.length) {
    const { error } = await supabase.from('floor_tables').upsert(tables.map((t) => tableToDb(t, locationId)), { onConflict: 'id' })
    if (error) throw error
  }
  // Orphan cleanup: remove DB rows for this location no longer in the draft.
  const tableIds = new Set(tables.map((t) => t.id))
  const floorIds = new Set(floors.map((f) => f.id))
  const { data: dbTables } = await supabase.from('floor_tables').select('id').eq('location_id', locationId)
  const orphanTables = (dbTables || []).map((r) => r.id).filter((x) => !tableIds.has(x))
  if (orphanTables.length) await supabase.from('floor_tables').delete().in('id', orphanTables).then(({ error }) => { if (error) warn('orphan tables')(error) })
  const { data: dbFloors } = await supabase.from('floors').select('id').eq('location_id', locationId)
  const orphanFloors = (dbFloors || []).map((r) => r.id).filter((x) => !floorIds.has(x))
  if (orphanFloors.length) await supabase.from('floors').delete().in('id', orphanFloors).then(({ error }) => { if (error) warn('orphan floors')(error) })
}
export const newFloorId = () => id()
export const newTableId = () => id()

// ---- Reservations ----------------------------------------------------------
export function loadReservations(locationId) {
  const all = read(RKEY, [])
  return locationId && locationId !== 'all' ? all.filter((r) => r.locationId === locationId) : all
}
export function saveReservation(r) {
  const all = read(RKEY, [])
  const rec = { id: r.id || id(), status: r.status || 'booked', createdAt: r.createdAt || new Date().toISOString(), ...r }
  const i = all.findIndex((x) => x.id === rec.id)
  if (i >= 0) all[i] = rec; else all.push(rec)
  write(RKEY, all)
  if (isUuid(rec.id) && rec.locationId && rec.locationId !== 'all') {
    supabase.from('reservations').upsert(resToDb(rec), { onConflict: 'id' }).then(({ error }) => { if (error) warn('saveReservation')(error) })
  }
  return rec
}
export function deleteReservation(rid) {
  write(RKEY, read(RKEY, []).filter((r) => r.id !== rid))
  if (isUuid(rid)) supabase.from('reservations').delete().eq('id', rid).then(({ error }) => { if (error) warn('deleteReservation')(error) })
}

// ---- Sync ------------------------------------------------------------------
export async function syncBookings(locationId) {
  if (!locationId || locationId === 'all') return
  try {
    const [fl, tb, rs] = await Promise.all([
      supabase.from('floors').select('*').eq('location_id', locationId).order('position'),
      supabase.from('floor_tables').select('*').eq('location_id', locationId),
      supabase.from('reservations').select('*').eq('location_id', locationId),
    ])
    // Floor plan: DB wins when it has floors; else keep the local plan.
    if (!fl.error && fl.data && fl.data.length) {
      const all = read(FKEY, {})
      all[locationId] = { floors: fl.data.map(floorFromDb), tables: (tb.data || []).map(tableFromDb) }
      write(FKEY, all)
    }
    // Reservations: merge DB with local-only (nothing captured offline is lost).
    if (!rs.error && rs.data) {
      const dbRecs = rs.data.map(resFromDb)
      const dbIds = new Set(dbRecs.map((r) => r.id))
      const localOnly = read(RKEY, []).filter((r) => r.locationId === locationId && !dbIds.has(r.id))
      const others = read(RKEY, []).filter((r) => r.locationId !== locationId)
      write(RKEY, [...others, ...dbRecs, ...localOnly])
    }
  } catch (e) {
    console.warn('[floorStore] syncBookings failed — using local cache:', e?.message || e)
  }
}

// Reservation overlaps a table for a slot if same date + time window intersects.
export function reservationAt(reservations, tableId, dateStr, timeStr, windowMin = 90) {
  const slot = timeToMin(timeStr)
  return reservations.find((r) => {
    if (r.tableId !== tableId || r.date !== dateStr || r.status === 'cancelled') return false
    const start = timeToMin(r.time); const end = start + (Number(r.durationMin) || windowMin)
    return slot >= start && slot < end
  }) || null
}
export function timeToMin(t) { const [h, m] = String(t || '0:0').split(':').map(Number); return (h || 0) * 60 + (m || 0) }
