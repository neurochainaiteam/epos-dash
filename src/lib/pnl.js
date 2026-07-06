// ---------------------------------------------------------------------------
// P&L builder — assembles a range-aware profit & loss statement from REAL
// sources only. Every line is null when its data doesn't exist for the range,
// so the page shows an honest empty state instead of a fabricated number.
//
// Data reality:
//   revenue   — real for any range (orders / fetchSalesInRange)
//   overheads — real for any range (dated expenses / fetchExpensesInRange),
//               falling back to today's snapshot only for the 'today' range
//   waste     — real for any range (dated waste_log)
//   cogs, labour — only today's daily_snapshots row exists (no history), so
//               they're real for 'today' only; gross/net follow.
// ---------------------------------------------------------------------------

export function buildPnL({ sales, expenses, waste, snapshot, isToday }) {
  const revenue = sales?.hasData ? sales.revenue : null
  const cogs = isToday && snapshot ? Number(snapshot.cogs) : null
  const labour = isToday && snapshot ? Number(snapshot.labour) : null
  const overheads = expenses && expenses.entries > 0
    ? expenses.total
    : (isToday && snapshot ? Number(snapshot.overheads) : null)
  const wasteCost = waste && waste.entries > 0 ? waste.total : null

  const grossProfit = (revenue != null && cogs != null) ? revenue - cogs : null
  const netProfit = (grossProfit != null && labour != null && overheads != null)
    ? grossProfit - labour - overheads
    : null

  const line = (label, amount, kind, cost = false) => ({
    label, amount, kind, cost,
    real: amount != null,
    pct: amount != null && revenue ? (amount / revenue) * 100 : null,
  })

  return {
    rows: [
      line('Revenue (net of VAT)', revenue, 'revenue'),
      line('Cost of goods sold', cogs, 'cost', true),
      line('Gross profit', grossProfit, 'subtotal'),
      line('Labour cost', labour, 'cost', true),
      line('Overheads', overheads, 'cost', true),
      line('Net profit', netProfit, 'total'),
    ],
    totals: { revenue, cogs, labour, overheads, waste: wasteCost, grossProfit, netProfit },
    margins: {
      gross: (grossProfit != null && revenue) ? (grossProfit / revenue) * 100 : null,
      net: (netProfit != null && revenue) ? (netProfit / revenue) * 100 : null,
      labourPct: (labour != null && revenue) ? (labour / revenue) * 100 : null,
      foodPct: (cogs != null && revenue) ? (cogs / revenue) * 100 : null,
    },
    anyData: revenue != null || overheads != null || wasteCost != null,
  }
}

// Rank the largest cost drivers for the range (real amounts only), biggest first.
export function costDrivers({ cogs, labour, waste, overheads, revenue, expenses }) {
  const drivers = []
  if (labour != null) drivers.push({ label: 'Labour', amount: labour })
  if (cogs != null) drivers.push({ label: 'Cost of goods sold', amount: cogs })
  if (expenses && expenses.entries > 0) {
    expenses.byCategory.forEach((c) => drivers.push({ label: c.category, amount: c.amount }))
  } else if (overheads != null) {
    drivers.push({ label: 'Overheads', amount: overheads })
  }
  if (waste != null && waste > 0) drivers.push({ label: 'Waste', amount: waste })
  return drivers
    .filter((d) => d.amount > 0)
    .map((d) => ({ ...d, pct: revenue ? (d.amount / revenue) * 100 : null }))
    .sort((a, b) => b.amount - a.amount)
}

// Revenue-vs-costs series bucketed for the range. Costs = the real dated cost
// data available (overheads + waste); COGS/labour aren't in a time series yet.
export function revenueVsCostsSeries({ salesByDay, expensesByDay, wasteByDay, range }) {
  const mode =
    range === 'today' ? 'hour'
    : range === 'week' ? 'dow'
    : range === 'month' || range === 'lastMonth' ? 'dom'
    : range === 'all' || range === '3y' || range === '5y' ? 'year'
    : 'month'
  const bucket = new Map()
  const label = (dateStr) => {
    const d = new Date(`${dateStr}T00:00:00`)
    return mode === 'dow' ? d.toLocaleDateString('en-GB', { weekday: 'short' })
      : mode === 'dom' ? d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
      : mode === 'year' ? String(d.getFullYear())
      : d.toLocaleDateString('en-GB', { month: 'short' })
  }
  const add = (dateStr, key, amount) => {
    if (mode === 'hour') return // no dated hour data for costs; skip today bucket here
    const k = label(dateStr)
    const cur = bucket.get(k) || { label: k, revenue: 0, costs: 0, _sort: dateStr }
    cur[key] += amount
    if (dateStr < cur._sort) cur._sort = dateStr
    bucket.set(k, cur)
  }
  ;(salesByDay || []).forEach((r) => add(r.date, 'revenue', r.revenue))
  ;(expensesByDay || []).forEach((r) => add(r.date, 'costs', r.amount))
  ;(wasteByDay || []).forEach((r) => add(r.date, 'costs', r.amount))
  return [...bucket.values()].sort((a, b) => (a._sort < b._sort ? -1 : 1))
}
