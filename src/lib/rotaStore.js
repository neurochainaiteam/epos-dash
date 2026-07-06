// ---------------------------------------------------------------------------
// Rota store — director-assigned shifts, time-off requests, open shifts and
// swap requests. Hours + labour cost are computed from shifts × the staff
// member's hourly rate.
//
// HYBRID PERSISTENCE (migration 0009 applied 2026-07-02, same pattern as
// ordersStore / recipesStore):
//   • Writes go to Supabase (shifts / time_off_requests / open_shifts /
//     swap_requests) AND to localStorage. Supabase is best-effort/background —
//     if a write fails (offline, RLS, no auth session) the record still lives in
//     the local cache so the UI never breaks. Reads are sync from the cache.
//   • syncRota() pulls the DB truth into the cache (call it on page mount). It
//     MERGES local-only records so nothing captured offline is lost.
//   • The cache stores the SAME camelCase shape the UI reads (staffId, start,
//     end, claimedBy…); mappers translate to/from the snake_case DB columns.
// ---------------------------------------------------------------------------

import { supabase } from '@/lib/supabase'

const K = {
  shifts: 'neurochain.shifts.v2',
  timeoff: 'neurochain.timeoff',
  open: 'neurochain.openShifts',
  swaps: 'neurochain.swaps',
}

export const TIME_OFF_TYPES = ['Holiday', 'Sick', 'Unavailable']

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const isUuid = (v) => typeof v === 'string' && UUID_RE.test(v)

function read(key) { try { const r = localStorage.getItem(key); const a = r ? JSON.parse(r) : []; return Array.isArray(a) ? a : [] } catch { return [] } }
function write(key, v) { try { localStorage.setItem(key, JSON.stringify(v)) } catch { /* quota */ } }
function id() { try { return crypto.randomUUID() } catch { return `r_${Date.now()}_${Math.round(Math.random() * 1e6)}` } }
const warn = (where) => (e) => console.warn(`[rotaStore] ${where} → Supabase failed (kept locally):`, e?.message || e)

// --- Field mappers (localStorage camelCase ↔ DB snake_case) ------------------
const shiftToDb   = (r) => ({ id: r.id, location_id: r.locationId, staff_id: r.staffId, date: r.date, start_time: r.start, end_time: r.end, note: r.note || '' })
const shiftFromDb = (r) => ({ id: r.id, locationId: r.location_id, staffId: r.staff_id, date: r.date, start: r.start_time, end: r.end_time, note: r.note || '' })

const offToDb   = (r) => ({ id: r.id, location_id: r.locationId, staff_id: r.staffId, start_date: r.start, end_date: r.end, type: r.type || 'Holiday', note: r.note || '', status: r.status || 'pending' })
const offFromDb = (r) => ({ id: r.id, locationId: r.location_id, staffId: r.staff_id, start: r.start_date, end: r.end_date, type: r.type || 'Holiday', note: r.note || '', status: r.status || 'pending' })

const openToDb   = (r) => ({ id: r.id, location_id: r.locationId, date: r.date, start_time: r.start, end_time: r.end, claimed_by: isUuid(r.claimedBy) ? r.claimedBy : null, status: r.status || 'open' })
const openFromDb = (r) => ({ id: r.id, locationId: r.location_id, date: r.date, start: r.start_time, end: r.end_time, claimedBy: r.claimed_by || null, status: r.status || 'open' })

const swapToDb   = (r) => ({ id: r.id, shift_id: r.shiftId, from_staff: r.fromStaff, to_staff: r.toStaff || null, status: r.status || 'pending' })
const swapFromDb = (r) => ({ id: r.id, shiftId: r.shift_id, fromStaff: r.from_staff, toStaff: r.to_staff || null, status: r.status || 'pending' })

// ---- Shifts ----------------------------------------------------------------
export const loadShifts = () => read(K.shifts)
export function addShift(s) {
  const all = read(K.shifts); const rec = { id: id(), ...s }; all.push(rec); write(K.shifts, all)
  if (isUuid(rec.staffId) && rec.locationId) supabase.from('shifts').insert(shiftToDb(rec)).then(({ error }) => { if (error) warn('addShift')(error) })
  return rec
}
export function deleteShift(sid) {
  write(K.shifts, read(K.shifts).filter((s) => s.id !== sid))
  if (isUuid(sid)) supabase.from('shifts').delete().eq('id', sid).then(({ error }) => { if (error) warn('deleteShift')(error) })
}
export function shiftsForDay(staffId, dateStr) { return read(K.shifts).filter((s) => s.staffId === staffId && s.date === dateStr) }

// ---- Time off --------------------------------------------------------------
export const loadTimeOff = () => read(K.timeoff)
export function addTimeOff(t) {
  const all = read(K.timeoff); const rec = { id: id(), status: 'pending', ...t }; all.push(rec); write(K.timeoff, all)
  if (isUuid(rec.staffId) && rec.locationId) supabase.from('time_off_requests').insert(offToDb(rec)).then(({ error }) => { if (error) warn('addTimeOff')(error) })
  return rec
}
export function setTimeOffStatus(tid, status) {
  write(K.timeoff, read(K.timeoff).map((t) => (t.id === tid ? { ...t, status } : t)))
  if (isUuid(tid)) supabase.from('time_off_requests').update({ status }).eq('id', tid).then(({ error }) => { if (error) warn('setTimeOffStatus')(error) })
}
export function deleteTimeOff(tid) {
  write(K.timeoff, read(K.timeoff).filter((t) => t.id !== tid))
  if (isUuid(tid)) supabase.from('time_off_requests').delete().eq('id', tid).then(({ error }) => { if (error) warn('deleteTimeOff')(error) })
}
// Is a staff member on APPROVED time off on this date?
export function isOffApproved(staffId, dateStr) {
  return read(K.timeoff).some((t) => t.staffId === staffId && t.status === 'approved' && dateStr >= t.start && dateStr <= t.end)
}

// ---- Open shifts + swaps ---------------------------------------------------
export const loadOpenShifts = () => read(K.open)
export function addOpenShift(o) {
  const all = read(K.open); const rec = { id: id(), status: 'open', ...o }; all.push(rec); write(K.open, all)
  if (rec.locationId) supabase.from('open_shifts').insert(openToDb(rec)).then(({ error }) => { if (error) warn('addOpenShift')(error) })
  return rec
}
export function updateOpenShift(oid, patch) {
  write(K.open, read(K.open).map((o) => (o.id === oid ? { ...o, ...patch } : o)))
  if (isUuid(oid)) {
    const dbPatch = {}
    if ('status' in patch) dbPatch.status = patch.status
    if ('claimedBy' in patch) dbPatch.claimed_by = isUuid(patch.claimedBy) ? patch.claimedBy : null
    if (Object.keys(dbPatch).length) supabase.from('open_shifts').update(dbPatch).eq('id', oid).then(({ error }) => { if (error) warn('updateOpenShift')(error) })
  }
}
export function deleteOpenShift(oid) {
  write(K.open, read(K.open).filter((o) => o.id !== oid))
  if (isUuid(oid)) supabase.from('open_shifts').delete().eq('id', oid).then(({ error }) => { if (error) warn('deleteOpenShift')(error) })
}

export const loadSwaps = () => read(K.swaps)
export function addSwap(s) {
  const all = read(K.swaps); const rec = { id: id(), status: 'pending', ...s }; all.push(rec); write(K.swaps, all)
  if (isUuid(rec.shiftId) && isUuid(rec.fromStaff)) supabase.from('swap_requests').insert(swapToDb(rec)).then(({ error }) => { if (error) warn('addSwap')(error) })
  return rec
}
export function setSwapStatus(sid, status) {
  write(K.swaps, read(K.swaps).map((s) => (s.id === sid ? { ...s, status } : s)))
  if (isUuid(sid)) supabase.from('swap_requests').update({ status }).eq('id', sid).then(({ error }) => { if (error) warn('setSwapStatus')(error) })
}

// ---- Sync (pull DB truth into the cache, merge local-only) ------------------
function mergeCache(key, dbRecs) {
  const dbIds = new Set(dbRecs.map((r) => r.id))
  const localOnly = read(key).filter((r) => !dbIds.has(r.id))
  write(key, [...dbRecs, ...localOnly])
}

export async function syncRota() {
  try {
    const [sh, to, op, sw] = await Promise.all([
      supabase.from('shifts').select('*'),
      supabase.from('time_off_requests').select('*'),
      supabase.from('open_shifts').select('*'),
      supabase.from('swap_requests').select('*'),
    ])
    if (!sh.error && sh.data) mergeCache(K.shifts, sh.data.map(shiftFromDb))
    if (!to.error && to.data) mergeCache(K.timeoff, to.data.map(offFromDb))
    if (!op.error && op.data) mergeCache(K.open, op.data.map(openFromDb))
    if (!sw.error && sw.data) mergeCache(K.swaps, sw.data.map(swapFromDb))
  } catch (e) {
    console.warn('[rotaStore] syncRota failed — using local cache:', e?.message || e)
  }
}

// ---- Calcs -----------------------------------------------------------------
export function shiftHours(start, end) {
  const [sh, sm] = String(start).split(':').map(Number)
  const [eh, em] = String(end).split(':').map(Number)
  let mins = (eh * 60 + em) - (sh * 60 + sm)
  if (mins < 0) mins += 24 * 60 // overnight
  return Math.round((mins / 60) * 100) / 100
}
