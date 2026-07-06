// ---------------------------------------------------------------------------
// Week boundary — the SINGLE source of truth for "the current week".
//
// A week runs Monday 00:00 → Sunday 23:59, in the app's local time (UK). Every
// weekly feature (the Recommendations reset, the week label, DB week keys) must
// use these helpers so the boundary is consistent everywhere. A week is
// identified by the date of its Monday, e.g. "2026-06-29".
//
// Note: uses local time (getDay/getDate/getFullYear), NOT UTC, so the Monday
// boundary lands correctly for a UK user. (db.js's older `TODAY` uses UTC via
// toISOString — fine for day-granularity, but week keys stay local here.)
// ---------------------------------------------------------------------------

// Monday 00:00 of the week containing `date`.
export function weekStart(date = new Date()) {
  const d = new Date(date)
  d.setHours(0, 0, 0, 0)
  const dow = d.getDay()          // 0=Sun … 6=Sat
  const daysSinceMonday = (dow + 6) % 7
  d.setDate(d.getDate() - daysSinceMonday)
  return d
}

// Sunday 23:59:59.999 of the same week.
export function weekEnd(date = new Date()) {
  const s = weekStart(date)
  const e = new Date(s)
  e.setDate(s.getDate() + 6)
  e.setHours(23, 59, 59, 999)
  return e
}

// Local YYYY-MM-DD of the week's Monday — the stable week identifier / key.
export function weekId(date = new Date()) {
  const s = weekStart(date)
  const y = s.getFullYear()
  const m = String(s.getMonth() + 1).padStart(2, '0')
  const d = String(s.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

// Local YYYY-MM-DD for an arbitrary date (for DB date-range queries).
export function toDateStr(date) {
  const d = new Date(date)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

// Human label, e.g. "29 Jun – 5 Jul 2026".
export function weekLabel(date = new Date()) {
  const s = weekStart(date)
  const e = weekEnd(date)
  const sameYear = s.getFullYear() === e.getFullYear()
  const fmtShort = (x) => x.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
  const fmtFull = (x) => x.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
  return `${sameYear ? fmtShort(s) : fmtFull(s)} – ${fmtFull(e)}`
}
