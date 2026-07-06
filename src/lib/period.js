// ---------------------------------------------------------------------------
// Period range — the shared time-window helper for the whole-dashboard range
// selector (and reusable by P&L / Analytics / Recommendations).
//
// Built on src/lib/week.js so the week boundary stays consistent everywhere:
// weeks start Monday, UK local time. Each range resolves to a concrete
// { start, end, startStr, endStr, days } plus a matching PREVIOUS window for
// period-over-period comparison.
// ---------------------------------------------------------------------------
import { weekStart, weekEnd, toDateStr } from '@/lib/week'

// `compare` is the short, single-line trend caption (prefixed with "vs" in the
// tile). Kept compact so captions never wrap.
export const DASHBOARD_RANGES = [
  { key: 'today',   label: 'Today',         compare: 'vs last week' },
  { key: 'week',    label: 'This Week',     compare: 'vs last week' },
  { key: 'month',   label: 'This Month',    compare: 'vs last month' },
  { key: 'quarter', label: 'This Quarter',  compare: 'vs last qtr' },
  { key: 'year',    label: 'This Year',     compare: 'vs last year' },
  { key: '3m',      label: '3M',            compare: 'vs prior 3M' },
  { key: '6m',      label: '6M',            compare: 'vs prior 6M' },
  { key: '1y',      label: '1Y',            compare: 'vs prior year' },
  { key: 'all',     label: 'All',           compare: null },
]

// Stock-style ranges for the P&L page (a superset of the dashboard ranges).
export const PNL_RANGES = [
  { key: 'today',     label: 'Today' },
  { key: 'week',      label: 'This Week' },
  { key: 'month',     label: 'This Month' },
  { key: 'lastMonth', label: 'Last Month' },
  { key: '3m',        label: '3M' },
  { key: '6m',        label: '6M' },
  { key: '1y',        label: '1Y' },
  { key: '3y',        label: '3Y' },
  { key: '5y',        label: '5Y' },
  { key: 'all',       label: 'All' },
  { key: 'projected', label: 'Projected' },
]

const atStart = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x }
const atEnd   = (d) => { const x = new Date(d); x.setHours(23, 59, 59, 999); return x }
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x }
const addMonths = (d, n) => { const x = new Date(d); x.setMonth(x.getMonth() + n); return x }

function frame(start, end) {
  const days = Math.max(1, Math.round((atStart(end) - atStart(start)) / 86400000) + 1)
  return { start, end, startStr: toDateStr(start), endStr: toDateStr(end), days }
}

// The window for the selected range.
export function periodRange(key, now = new Date()) {
  const today = atStart(now)
  switch (key) {
    case 'today':   return frame(today, atEnd(today))
    case 'week':    return frame(weekStart(now), weekEnd(now))
    case 'month':   return frame(new Date(today.getFullYear(), today.getMonth(), 1), atEnd(new Date(today.getFullYear(), today.getMonth() + 1, 0)))
    case 'quarter': { const q = Math.floor(today.getMonth() / 3); return frame(new Date(today.getFullYear(), q * 3, 1), atEnd(new Date(today.getFullYear(), q * 3 + 3, 0))) }
    case 'year':    return frame(new Date(today.getFullYear(), 0, 1), atEnd(new Date(today.getFullYear(), 11, 31)))
    case '3m':      return frame(atStart(addMonths(today, -3)), atEnd(today))
    case '6m':      return frame(atStart(addMonths(today, -6)), atEnd(today))
    case '1y':      return frame(atStart(addMonths(today, -12)), atEnd(today))
    case '3y':      return frame(atStart(addMonths(today, -36)), atEnd(today))
    case '5y':      return frame(atStart(addMonths(today, -60)), atEnd(today))
    case 'lastMonth': return frame(new Date(today.getFullYear(), today.getMonth() - 1, 1), atEnd(new Date(today.getFullYear(), today.getMonth(), 0)))
    case 'projected': return frame(new Date(today.getFullYear(), today.getMonth(), 1), atEnd(addMonths(today, 3)))
    case 'all':     return frame(new Date(2000, 0, 1), atEnd(today))
    default:        return frame(today, atEnd(today))
  }
}

// The comparable previous window (null for 'all' — nothing to compare against).
export function previousRange(key, now = new Date()) {
  const today = atStart(now)
  switch (key) {
    case 'today':   return frame(addDays(today, -7), atEnd(addDays(today, -7)))
    case 'week':    return frame(addDays(weekStart(now), -7), atEnd(addDays(weekEnd(now), -7)))
    case 'month':   return frame(new Date(today.getFullYear(), today.getMonth() - 1, 1), atEnd(new Date(today.getFullYear(), today.getMonth(), 0)))
    case 'quarter': { const q = Math.floor(today.getMonth() / 3); return frame(new Date(today.getFullYear(), q * 3 - 3, 1), atEnd(new Date(today.getFullYear(), q * 3, 0))) }
    case 'year':    return frame(new Date(today.getFullYear() - 1, 0, 1), atEnd(new Date(today.getFullYear() - 1, 11, 31)))
    case '3m':      return frame(atStart(addMonths(today, -6)), atEnd(addMonths(today, -3)))
    case '6m':      return frame(atStart(addMonths(today, -12)), atEnd(addMonths(today, -6)))
    case '1y':      return frame(atStart(addMonths(today, -24)), atEnd(addMonths(today, -12)))
    case '3y':      return frame(atStart(addMonths(today, -72)), atEnd(addMonths(today, -36)))
    case '5y':      return frame(atStart(addMonths(today, -120)), atEnd(addMonths(today, -60)))
    case 'lastMonth': return frame(new Date(today.getFullYear(), today.getMonth() - 2, 1), atEnd(new Date(today.getFullYear(), today.getMonth() - 1, 0)))
    case 'all':
    case 'projected': return null
    default:        return null
  }
}

export function rangeMeta(key) {
  return [...DASHBOARD_RANGES, ...PNL_RANGES].find((r) => r.key === key) || DASHBOARD_RANGES[0]
}

// % change vs previous, or null when the previous value is missing/zero.
export function pctChange(current, previous) {
  if (previous == null || previous === 0) return null
  return ((current - previous) / Math.abs(previous)) * 100
}
