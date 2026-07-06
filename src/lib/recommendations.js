// ---------------------------------------------------------------------------
// Rule-based recommendation engine — the "smart business advisor".
//
// Pure functions over the central mock data: no AI call, no backend. Each rule
// inspects the live per-location figures and, when a pattern trips, emits an
// insight card. Swap the selector inputs for a real model later and the page
// doesn't change. The Recommendations page memoises buildRecommendations() per
// location so the rules only re-run when the active branch changes.
//
// Card shape:
//   { id, type: 'opportunity' | 'watch', category, icon,
//     title, insight, data: [{label, value}], action, evidence }
//   type is used only for the summary counts; every card renders the same
//   visual scheme (cyan icon, violet title, soft-silver body).
//
// evidence — the audit trail beneath a card (see the modal's "Supporting
// evidence" section). Built from the SAME real inputs the rule fired on, so it
// can be trusted, not restated:
//   { source, window, windowReal, sampleLabel, derivation: string[],
//     confidence: {level, note},
//     records: { kind: 'real'|'partial'|'sample', note, columns, rows,
//                total, link: {to,label}|null } }
//   records.kind is the honesty flag:
//     'real'    → the rows ARE the actual records behind the claim
//     'partial' → rows are real, related records that corroborate but don't
//                 fully prove it (e.g. real orders of the base item, but the
//                 add-on itself isn't captured per line)
//     'sample'  → the granular records aren't stored at all; only the aggregate
//                 is real. No rows are invented — the gap is stated instead.
// ---------------------------------------------------------------------------

const round = (n) => Math.round(n)
const money = (n) => `£${(Math.round(n * 100) / 100).toLocaleString('en-GB', { minimumFractionDigits: 0 })}`
const money2 = (n) => `£${(Math.round(n * 100) / 100).toFixed(2)}`

// Targets the rules judge against (typical UK takeaway benchmarks).
const TARGET = { foodCostPct: 32, labourPct: 25, netMarginPct: 20 }

// Confidence derived from sample size — the more supporting observations, the
// more we trust the pattern. Thresholds are per-signal (a rule passes its own).
function confidenceFrom(n, { high = 30, mod = 12 } = {}) {
  if (n >= high) return { level: 'High', note: `${n} supporting observations over the period` }
  if (n >= mod)  return { level: 'Moderate', note: `${n} supporting observations` }
  return { level: 'Low', note: `only ${n} observations — treat as directional` }
}

// Loosely link an inventory line to a best-selling dish by shared keyword.
function linkedDish(itemName, bestSellers) {
  const words = itemName.toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 3)
  return bestSellers.find((s) => words.some((w) => s.name.toLowerCase().includes(w)))
}

// Strip a size qualifier: 'Margherita (12")' → 'Margherita'.
const dishKey = (name) => name.replace(/\s*\(.*?\)\s*/g, '').trim()

// Accept pre-fetched data instead of calling mockData directly.
// data: { snap, bestSellers, recipes, inventory, byDay, labourTrend, waste,
//         ingredientTrends, orderModifiers, clockIns, holidays, orders,
//         locationLabel }
export function buildRecommendations(data) {
  const snap            = data.snap            || {}
  const bestSellers     = data.bestSellers     || []
  const recipes         = data.recipes         || []
  const inventory       = data.inventory       || []
  const byDay           = data.byDay           || []
  const labourTrend     = data.labourTrend     || []
  const waste           = data.waste           || []
  const ingredientTrends= data.ingredientTrends|| []
  const orderModifiers  = data.orderModifiers  || []
  const clockIns        = data.clockIns        || []
  const holidays        = data.holidays        || []
  const orders          = data.orders          || []
  const locationLabel   = data.locationLabel   || 'This location'

  const rev = snap.revenue || 1
  const kpis = {
    avgOrderValue: snap.avgOrderValue || 0,
    orderCount:    snap.order_count   || 0,
    netProfit:     snap.netProfit     || 0,
    revenue:       snap.revenue       || 0,
  }
  const metrics = {
    labourPct:    snap.revenue ? (snap.labour   / rev) * 100 : 0,
    foodCostPct:  snap.revenue ? (snap.cogs     / rev) * 100 : 0,
    netMarginPct: snap.revenue ? (snap.netProfit/ rev) * 100 : 0,
  }

  const recipeByDish = new Map(recipes.map((r) => [r.dish, r]))
  const findRecipe = (name) =>
    recipeByDish.get(name) ||
    recipes.find((r) => dishKey(r.dish).toLowerCase() === dishKey(name).toLowerCase())
  const sellerNames = new Set(bestSellers.map((s) => s.name))
  const cards = []

  // -- 1. Cost / pricing alerts — wholesale price rising -----------------------
  ingredientTrends
    .filter((t) => t.newCost > t.oldCost)
    .forEach((t) => {
      const trendPct = round(((t.newCost - t.oldCost) / t.oldCost) * 100)
      const dish = recipeByDish.get(t.usedIn)
      cards.push({
        id: `cost-${t.name}-${t.location || ''}`,
        type: 'watch',
        category: 'Cost alert',
        icon: 'TrendingUp',
        title: `${t.name} wholesale price is rising`,
        insight: `${t.name} is up ${trendPct}% (${money2(t.oldCost)} → ${money2(t.newCost)}/${t.unit}). It's a core ingredient in ${t.usedIn}, so restructure the recipe or nudge its price to protect your margin${dish ? ` (currently ${round(dish.margin)}%)` : ''}.`,
        data: [
          { label: 'Old cost', value: `${money2(t.oldCost)}/${t.unit}` },
          { label: 'New cost', value: `${money2(t.newCost)}/${t.unit}` },
          { label: 'Change', value: `+${trendPct}%` },
        ],
        action: dish
          ? `Raise ${t.usedIn} by ~£0.50 or trim portion size to hold the ${round(dish.margin)}% margin.`
          : `Review pricing on dishes that use ${t.name}.`,
        evidence: {
          source: `${locationLabel} · supplier price feed`,
          window: null, windowReal: false,
          sampleLabel: `2 wholesale price observations for ${t.name}`,
          derivation: [
            `${t.name}: ${money2(t.oldCost)} → ${money2(t.newCost)} per ${t.unit}.`,
            `Change = (${money2(t.newCost)} − ${money2(t.oldCost)}) ÷ ${money2(t.oldCost)} × 100 = +${trendPct}%.`,
            dish
              ? `Applied to ${t.usedIn} (currently ${round(dish.margin)}% margin), the rise erodes contribution unless price or portion is adjusted.`
              : `${t.name} feeds ${t.usedIn}.`,
          ],
          confidence: { level: 'Moderate', note: '2 price points (previous vs latest) — no full history series' },
          records: {
            kind: 'real',
            note: `Previous vs latest wholesale cost for ${t.name}. A full dated price-history series isn't stored yet — only these two observations.`,
            columns: ['Observation', `Cost / ${t.unit}`],
            rows: [['Previous', money2(t.oldCost)], ['Latest', money2(t.newCost)]],
            total: null,
            link: { to: '/inventory', label: 'Open Inventory' },
          },
        },
      })
    })

  // -- 2. Menu engineering / upsell gaps — frequent manual add-ons -------------
  orderModifiers.forEach((m) => {
    const baseKey = dishKey(m.base)
    const baseRecipe = findRecipe(m.base)
    const basePrice = baseRecipe ? baseRecipe.price : null
    // Real orders that contain the base dish — corroborating evidence (the
    // add-on itself is NOT captured per order, only the aggregate count).
    const relatedOrders = orders
      .filter((o) => (o.items || '').toLowerCase().includes(baseKey.toLowerCase()))
      .slice(0, 25)
    cards.push({
      id: `modifier-${m.base}-${m.addon}-${m.location || ''}`,
      type: 'opportunity',
      category: 'Menu idea',
      icon: 'Utensils',
      title: `Turn a popular add-on into its own item`,
      insight: `Customers ordered ${m.base} and added "${m.addon}" ${m.count} times this period. Adding a "${m.suggestion}" as its own menu item captures that demand and speeds up the kitchen.`,
      data: [
        { label: 'Base item', value: m.base.replace(' (12")', '') },
        { label: 'Manual add-ons', value: `${m.count}×` },
        { label: 'Suggested price', value: money2(m.suggestedPrice) },
      ],
      action: `Add "${m.suggestion}" to the menu at ${money2(m.suggestedPrice)}.`,
      evidence: {
        source: `${locationLabel} · order add-on aggregation`,
        window: null, windowReal: false,
        sampleLabel: `${m.count} "${m.addon}" add-on occurrences on ${baseKey}`,
        derivation: [
          `${m.count} orders of ${baseKey} added "${m.addon}" this period.`,
          basePrice != null
            ? `Base ${baseKey} sells at ${money2(basePrice)}; the standalone "${m.suggestion}" is suggested at ${money2(m.suggestedPrice)} — a ${money2(m.suggestedPrice - basePrice)} premium for building the add-on in.`
            : `Suggested standalone price ${money2(m.suggestedPrice)} is an engine estimate — the base price + add-on components aren't stored per line to derive it exactly.`,
          `Demand signal = ${m.count} recurring manual requests, so the item should sell without cannibalising the base.`,
        ],
        confidence: confidenceFrom(m.count),
        records: {
          kind: 'partial',
          note: `Rows below are REAL orders containing ${baseKey}. The specific "${m.addon}" add-on is NOT captured per order — the engine only receives the aggregate count (${m.count}). To list the exact ${m.count} add-on lines, order-level modifiers need to be stored (see the data-gap note below).`,
          columns: ['Order', 'Items', 'Qty', 'Total'],
          rows: relatedOrders.map((o) => [o.id, o.items, `${o.qty}`, money2(o.total)]),
          total: m.count,
          link: { to: '/orders', label: 'Open Orders' },
        },
      },
    })
  })

  // -- 3. Reorder alerts for fast-selling items --------------------------------
  inventory
    .map((i) => ({ ...i, ratio: i.par ? i.inStock / i.par : 1 }))
    .filter((i) => i.ratio < 0.45)
    .sort((a, b) => a.ratio - b.ratio)
    .slice(0, 2)
    .forEach((item) => {
      const dish = linkedDish(item.name, bestSellers)
      const orderQty = Math.max(1, Math.ceil(item.par - item.inStock))
      cards.push({
        id: `reorder-${item.name}-${item.location || ''}`,
        type: 'watch',
        category: 'Reorder',
        icon: 'PackageX',
        title: `Reorder ${item.name.toLowerCase()} soon`,
        insight: dish
          ? `${item.name} is down to ${round(item.ratio * 100)}% of par and feeds ${dish.name}, which sold ${dish.qty} yesterday. At this rate you'll run short mid-service.`
          : `${item.name} is down to ${round(item.ratio * 100)}% of par (${item.inStock} ${item.unit} left), little buffer before service.`,
        data: [
          { label: 'In stock', value: `${item.inStock} ${item.unit}` },
          { label: 'Par level', value: `${item.par} ${item.unit}` },
          { label: 'Supplier', value: item.supplier },
        ],
        action: `Raise a PO to ${item.supplier} for ~${orderQty} ${item.unit}.`,
        evidence: {
          source: `${locationLabel} · live inventory`,
          window: 'Current stock reading', windowReal: true,
          sampleLabel: `Live stock level for ${item.name}`,
          derivation: [
            `In stock ${item.inStock} ${item.unit} ÷ par ${item.par} ${item.unit} = ${round(item.ratio * 100)}% of par.`,
            `Reorder qty ≈ par − in stock = ${item.par} − ${item.inStock} = ${orderQty} ${item.unit}.`,
            dish ? `${item.name} feeds ${dish.name} (sold ${dish.qty} recently), so a stock-out hits a top seller.` : `Little buffer before service.`,
          ],
          confidence: { level: 'High', note: 'live stock reading vs configured par' },
          records: {
            kind: 'real',
            note: `Current inventory reading for ${item.name}.`,
            columns: ['Metric', 'Value'],
            rows: [
              ['In stock', `${item.inStock} ${item.unit}`],
              ['Par level', `${item.par} ${item.unit}`],
              ['% of par', `${round(item.ratio * 100)}%`],
              ['Supplier', item.supplier || '—'],
            ],
            total: null,
            link: { to: '/inventory', label: 'Open Inventory' },
          },
        },
      })
    })

  // -- 4. Underperformer / remove suggestion -----------------------------------
  const underperformer = recipes.find((r) => !sellerNames.has(r.dish))
  if (underperformer) {
    cards.push({
      id: `underperformer-${underperformer.dish}-${underperformer.location || ''}`,
      type: 'watch',
      category: 'Menu',
      icon: 'TrendingDown',
      title: `${underperformer.dish} isn't pulling its weight`,
      insight: `${underperformer.dish} didn't make this week's top sellers despite a ${round(underperformer.margin)}% margin. Slow movers still tie up prep, fridge space and drive waste.`,
      data: [
        { label: 'Menu price', value: money2(underperformer.price) },
        { label: 'Margin', value: `${round(underperformer.margin)}%` },
        { label: 'Status', value: 'Outside top 5' },
      ],
      action: `Run a 2-week feature promo, and if it still lags, drop it to cut inventory and waste.`,
      evidence: {
        source: `${locationLabel} · menu economics + best-seller ranking`,
        window: null, windowReal: false,
        sampleLabel: `Ranked against ${bestSellers.length} tracked best sellers`,
        derivation: [
          `${underperformer.dish}: price ${money2(underperformer.price)}, ${round(underperformer.margin)}% margin.`,
          `Absent from this period's top sellers${bestSellers.length ? ` (${bestSellers.slice(0, 5).map((s) => s.name).join(', ')})` : ''}.`,
        ],
        confidence: { level: 'Moderate', note: 'ranked against tracked best sellers' },
        records: {
          kind: 'real',
          note: `From this period's recipe economics and best-seller ranking.`,
          columns: ['Signal', 'Value'],
          rows: [
            ['Menu price', money2(underperformer.price)],
            ['Margin', `${round(underperformer.margin)}%`],
            ['Best-seller rank', 'Outside top 5'],
          ],
          total: null,
          link: { to: '/recipes', label: 'Open Recipes' },
        },
      },
    })
  }

  // -- 5. Staff punctuality ----------------------------------------------------
  clockIns
    .filter((c) => c.lateCount >= 3)
    .sort((a, b) => b.lateCount - a.lateCount)
    .slice(0, 2)
    .forEach((c) => {
      cards.push({
        id: `punctuality-${c.name}-${c.location || ''}`,
        type: 'watch',
        category: 'Team',
        icon: 'Clock',
        title: `${c.name} has been clocking in late`,
        insight: `${c.name} (${c.role}) has clocked in late ${c.lateCount} times this period, averaging ${c.avgLateMins} minutes. Worth a quick, friendly follow-up before it affects service.`,
        data: [
          { label: 'Late shifts', value: `${c.lateCount}` },
          { label: 'Avg late by', value: `${c.avgLateMins} min` },
          { label: 'Role', value: c.role },
        ],
        action: `Have a quick word with ${c.name.split(' ')[0]} and confirm shift start times.`,
        evidence: {
          source: `${locationLabel} · rota / clock-in aggregate`,
          window: null, windowReal: false,
          sampleLabel: `${c.lateCount} late clock-ins (aggregate)`,
          derivation: [
            `${c.name} clocked in late ${c.lateCount} times, averaging ${c.avgLateMins} min.`,
            `Cumulative delay ≈ ${c.lateCount} × ${c.avgLateMins} min = ${c.lateCount * c.avgLateMins} min this period.`,
          ],
          confidence: confidenceFrom(c.lateCount, { high: 5, mod: 3 }),
          records: {
            kind: 'sample',
            note: `Only the aggregate is stored (late count + average). Per-shift clock-in timestamps aren't logged yet, so the ${c.lateCount} individual late events can't be listed. To show each occurrence, a clock-events log is needed (see the data-gap note below).`,
            columns: ['Date', 'Scheduled', 'Clocked in', 'Late by'],
            rows: [],
            total: c.lateCount,
            link: { to: '/staff', label: 'Open Staff & Schedule' },
          },
        },
      })
    })

  // -- 6. Staff availability — upcoming holiday --------------------------------
  holidays.forEach((h) => {
    cards.push({
      id: `holiday-${h.name}-${h.location || ''}`,
      type: 'watch',
      category: 'Cover',
      icon: 'CalendarOff',
      title: `${h.name} is on holiday soon`,
      insight: `${h.name} (${h.role}) is away for ${h.weeks} week${h.weeks === 1 ? '' : 's'} from ${h.start} to ${h.end}. Plan cover for their shifts now to avoid being short on the line.`,
      data: [
        { label: 'Who', value: h.role },
        { label: 'Dates', value: `${h.start} to ${h.end}` },
        { label: 'Length', value: `${h.weeks} wk` },
      ],
      action: `Arrange cover for ${h.start} to ${h.end}, prioritising peak Fri/Sat shifts.`,
      evidence: {
        source: `${locationLabel} · approved time-off`,
        window: `${h.start} – ${h.end}`, windowReal: true,
        sampleLabel: `1 approved time-off booking`,
        derivation: [
          `${h.name} (${h.role}) away ${h.start} – ${h.end} (${h.weeks} week${h.weeks === 1 ? '' : 's'}).`,
          `Overlaps the upcoming rota, so their shifts need cover.`,
        ],
        confidence: { level: 'High', note: 'confirmed booking' },
        records: {
          kind: 'real',
          note: `Approved time-off record.`,
          columns: ['Employee', 'Role', 'From', 'To'],
          rows: [[h.name, h.role, h.start, h.end]],
          total: null,
          link: { to: '/staff', label: 'Open Staff & Schedule' },
        },
      },
    })
  })

  // -- 7. High-labour-day flag -------------------------------------------------
  const peakDay = [...byDay].sort((a, b) => b.revenue - a.revenue)[0]
  const heavyDay = [...labourTrend].sort((a, b) => b.labourPct - a.labourPct)[0]
  if (heavyDay && heavyDay.labourPct > TARGET.labourPct + 3) {
    cards.push({
      id: `labour-${heavyDay.day}`,
      type: 'watch',
      category: 'Labour',
      icon: 'Users2',
      title: `${heavyDay.day} labour is running hot`,
      insight: `Labour hit ${round(heavyDay.labourPct)}% of revenue on ${heavyDay.day}, well over the ${TARGET.labourPct}% target. Over-staffing a quieter day quietly eats your margin.`,
      data: [
        { label: 'Labour %', value: `${round(heavyDay.labourPct)}%` },
        { label: 'Target', value: `≤ ${TARGET.labourPct}%` },
        { label: 'Busiest day', value: peakDay ? peakDay.day : 'N/A' },
      ],
      action: peakDay && peakDay.day !== heavyDay.day
        ? `Trim a shift on ${heavyDay.day} and protect cover for ${peakDay.day}.`
        : `Trim one shift on ${heavyDay.day}.`,
      evidence: {
        source: `${locationLabel} · daily labour vs revenue`,
        window: null, windowReal: false,
        sampleLabel: `${labourTrend.length} days of labour ratios`,
        derivation: [
          `Labour hit ${round(heavyDay.labourPct)}% of revenue on ${heavyDay.day} vs the ${TARGET.labourPct}% target (+${round(heavyDay.labourPct - TARGET.labourPct)} pts).`,
          peakDay ? `Busiest day by revenue is ${peakDay.day} — protect cover there, trim the hot day.` : `Trim the hot day.`,
        ],
        confidence: confidenceFrom(labourTrend.length, { high: 7, mod: 4 }),
        records: {
          kind: 'real',
          note: `Per-day labour ratio for this period.`,
          columns: ['Day', 'Labour %'],
          rows: [...labourTrend]
            .sort((a, b) => b.labourPct - a.labourPct)
            .map((d) => [d.day, `${round(d.labourPct)}%`]),
          total: null,
          link: { to: '/staff', label: 'Open Staff & Schedule' },
        },
      },
    })
  }

  // -- 8. Margin insight — high-margin dish selling poorly (promote) -----------
  const hiddenGem = recipes
    .filter((r) => !sellerNames.has(r.dish) && r.margin >= 65)
    .sort((a, b) => b.margin - a.margin)[0]
  if (hiddenGem) {
    cards.push({
      id: `promote-${hiddenGem.dish}-${hiddenGem.location || ''}`,
      type: 'opportunity',
      category: 'Margin',
      icon: 'TrendingUp',
      title: `Promote ${hiddenGem.dish}, high margin and low sales`,
      insight: `${hiddenGem.dish} earns a ${round(hiddenGem.margin)}% margin but isn't in your top sellers. A feature slot or a bundle would turn that margin into real profit.`,
      data: [
        { label: 'Margin', value: `${round(hiddenGem.margin)}%` },
        { label: 'Price', value: money2(hiddenGem.price) },
        { label: 'Sales', value: 'Below top 5' },
      ],
      action: `Feature ${hiddenGem.dish} on the homepage or pair it in a meal deal.`,
      evidence: {
        source: `${locationLabel} · menu economics + best-seller ranking`,
        window: null, windowReal: false,
        sampleLabel: `Ranked against ${bestSellers.length} tracked best sellers`,
        derivation: [
          `${hiddenGem.dish}: ${round(hiddenGem.margin)}% margin at ${money2(hiddenGem.price)}.`,
          `High margin but below the top-5 sellers — a feature slot converts that margin into profit.`,
        ],
        confidence: { level: 'Moderate', note: 'high margin, low observed sales' },
        records: {
          kind: 'real',
          note: `From this period's recipe economics and best-seller ranking.`,
          columns: ['Signal', 'Value'],
          rows: [
            ['Margin', `${round(hiddenGem.margin)}%`],
            ['Price', money2(hiddenGem.price)],
            ['Sales rank', 'Below top 5'],
          ],
          total: null,
          link: { to: '/recipes', label: 'Open Recipes' },
        },
      },
    })
  }

  // -- 9. Margin insight — low-margin best-seller (review pricing) -------------
  const cheapHero = bestSellers
    .map((s) => ({ ...s, recipe: recipeByDish.get(s.name) }))
    .filter((s) => s.recipe && s.recipe.margin < 62)
    .sort((a, b) => a.recipe.margin - b.recipe.margin)[0]
  if (cheapHero) {
    cards.push({
      id: `reprice-${cheapHero.name}-${cheapHero.location || ''}`,
      type: 'opportunity',
      category: 'Pricing',
      icon: 'Percent',
      title: `${cheapHero.name} sells well but earns little`,
      insight: `${cheapHero.name} shifts ${cheapHero.qty}/day yet only returns a ${round(cheapHero.recipe.margin)}% margin. A modest price rise barely dents demand on a favourite and lifts profit across every order.`,
      data: [
        { label: 'Sold', value: `${cheapHero.qty}/day` },
        { label: 'Margin', value: `${round(cheapHero.recipe.margin)}%` },
        { label: 'Price', value: money2(cheapHero.recipe.price) },
      ],
      action: `Test a £0.50 rise on ${cheapHero.name} and watch volume hold.`,
      evidence: {
        source: `${locationLabel} · best sellers + recipe margins`,
        window: null, windowReal: false,
        sampleLabel: `${cheapHero.qty}/day sales at ${round(cheapHero.recipe.margin)}% margin`,
        derivation: [
          `${cheapHero.name}: ${cheapHero.qty}/day at ${round(cheapHero.recipe.margin)}% margin (${money2(cheapHero.recipe.price)}).`,
          `A £0.50 rise ≈ +${money2(0.5 * cheapHero.qty)}/day if volume holds (${cheapHero.qty} × £0.50).`,
        ],
        confidence: confidenceFrom(cheapHero.qty, { high: 20, mod: 8 }),
        records: {
          kind: 'real',
          note: `From this period's best-seller volume and recipe margin.`,
          columns: ['Signal', 'Value'],
          rows: [
            ['Sold / day', `${cheapHero.qty}`],
            ['Margin', `${round(cheapHero.recipe.margin)}%`],
            ['Price', money2(cheapHero.recipe.price)],
          ],
          total: null,
          link: { to: '/recipes', label: 'Open Recipes' },
        },
      },
    })
  }

  // -- 10. Margin hero to push (opportunity) -----------------------------------
  const hero = bestSellers
    .map((s) => ({ ...s, recipe: recipeByDish.get(s.name) }))
    .filter((s) => s.recipe)
    .sort((a, b) => b.recipe.margin - a.recipe.margin)[0]
  if (hero && (!cheapHero || hero.name !== cheapHero.name)) {
    cards.push({
      id: `push-${hero.name}-${hero.location || ''}`,
      type: 'opportunity',
      category: 'Margin',
      icon: 'Sparkles',
      title: `Push ${hero.name}, your margin hero`,
      insight: `${hero.name} already sells ${hero.qty}/day and carries a ${round(hero.recipe.margin)}% margin. Featuring it lifts profit faster than discounting ever will.`,
      data: [
        { label: 'Sold', value: `${hero.qty}/day` },
        { label: 'Margin', value: `${round(hero.recipe.margin)}%` },
        { label: 'Revenue', value: money(hero.revenue) },
      ],
      action: `Pin it to the top of the online menu and bundle it with a drink.`,
      evidence: {
        source: `${locationLabel} · best sellers + recipe margins`,
        window: null, windowReal: false,
        sampleLabel: `${hero.qty}/day sales at ${round(hero.recipe.margin)}% margin`,
        derivation: [
          `${hero.name}: ${hero.qty}/day at ${round(hero.recipe.margin)}% margin, ${money(hero.revenue)} revenue.`,
          `Featuring a proven high-margin seller lifts profit faster than discounting.`,
        ],
        confidence: confidenceFrom(hero.qty, { high: 20, mod: 8 }),
        records: {
          kind: 'real',
          note: `From this period's best-seller ranking and recipe margin.`,
          columns: ['Signal', 'Value'],
          rows: [
            ['Sold / day', `${hero.qty}`],
            ['Margin', `${round(hero.recipe.margin)}%`],
            ['Revenue', money(hero.revenue)],
          ],
          total: null,
          link: { to: '/recipes', label: 'Open Recipes' },
        },
      },
    })
  }

  // -- 11. Waste warning -------------------------------------------------------
  const wasteTotal = waste.reduce((s, w) => s + (w.cost || 0), 0)
  if (wasteTotal > 12) {
    const reasonTotals = waste.reduce((m, w) => {
      m[w.reason] = (m[w.reason] || 0) + w.cost
      return m
    }, {})
    const topReason = Object.entries(reasonTotals).sort((a, b) => b[1] - a[1])[0]
    cards.push({
      id: 'waste-total',
      type: 'watch',
      category: 'Waste',
      icon: 'Trash2',
      title: 'Waste is adding up',
      insight: `${money(wasteTotal)} of stock was logged as waste in the last few days, mostly "${topReason[0].toLowerCase()}". That's pure margin straight in the bin.`,
      data: [
        { label: 'Logged waste', value: money(wasteTotal) },
        { label: 'Top cause', value: topReason[0] },
        { label: 'Lines', value: `${waste.length}` },
      ],
      action: `Tighten prep forecasting and review portioning to cut "${topReason[0].toLowerCase()}".`,
      evidence: {
        source: `${locationLabel} · waste log`,
        window: waste.length ? `${waste[waste.length - 1].date} – ${waste[0].date}` : null,
        windowReal: waste.length > 0,
        sampleLabel: `${waste.length} logged waste entries`,
        derivation: [
          `${waste.length} waste lines logged, summing to ${money(wasteTotal)}.`,
          `Top cause "${topReason[0]}" = ${money(topReason[1])} (${round((topReason[1] / wasteTotal) * 100)}% of logged waste).`,
        ],
        confidence: confidenceFrom(waste.length, { high: 6, mod: 3 }),
        records: {
          kind: 'real',
          note: `Real logged waste entries for this period.`,
          columns: ['Date', 'Item', 'Qty', 'Reason', '£ lost'],
          rows: waste.map((w) => [w.date, w.item, w.qty, w.reason, money2(w.cost)]),
          total: null,
          link: { to: '/waste', label: 'Open Waste' },
        },
      },
    })
  }

  // -- 11b. Waste concentrated on one menu item --------------------------------
  const wasteByRecipeMap = new Map()
  waste.forEach((w) => { const cur = wasteByRecipeMap.get(w.recipe) || { recipe: w.recipe, cost: 0, entries: 0 }; cur.cost += w.cost; cur.entries += 1; wasteByRecipeMap.set(w.recipe, cur) })
  const wasteByRecipe = [...wasteByRecipeMap.values()].sort((a, b) => b.cost - a.cost)
  const topWasteItem = wasteByRecipe.find((w) => !w.recipe.includes('shared') && !w.recipe.includes('Other'))
    || wasteByRecipe[0]
  if (topWasteItem && topWasteItem.cost >= 3 && wasteTotal > 0) {
    const share = round((topWasteItem.cost / wasteTotal) * 100)
    const topWasteRows = waste.filter((w) => (w.recipe || w.item) === topWasteItem.recipe)
    cards.push({
      id: `waste-recipe-${topWasteItem.recipe}`,
      type: 'watch',
      category: 'Waste',
      icon: 'Trash2',
      title: `${topWasteItem.recipe} drives the most waste`,
      insight: `${topWasteItem.recipe} accounts for ${money2(topWasteItem.cost)} (${share}%) of logged waste across ${topWasteItem.entries} entr${topWasteItem.entries === 1 ? 'y' : 'ies'}. Attributing waste per item makes the costly lines obvious.`,
      data: [
        { label: 'Waste cost', value: money2(topWasteItem.cost) },
        { label: 'Share', value: `${share}%` },
        { label: 'Entries', value: `${topWasteItem.entries}` },
      ],
      action: `Review prep volumes and portioning for ${topWasteItem.recipe} to cut this back.`,
      evidence: {
        source: `${locationLabel} · waste log (per item)`,
        window: topWasteRows.length ? `${topWasteRows[topWasteRows.length - 1].date} – ${topWasteRows[0].date}` : null,
        windowReal: topWasteRows.length > 0,
        sampleLabel: `${topWasteItem.entries} waste entr${topWasteItem.entries === 1 ? 'y' : 'ies'} for ${topWasteItem.recipe}`,
        derivation: [
          `${topWasteItem.recipe}: ${money2(topWasteItem.cost)} across ${topWasteItem.entries} entr${topWasteItem.entries === 1 ? 'y' : 'ies'}.`,
          `Share = ${money2(topWasteItem.cost)} ÷ ${money(wasteTotal)} × 100 = ${share}% of logged waste.`,
        ],
        confidence: confidenceFrom(topWasteItem.entries, { high: 5, mod: 2 }),
        records: {
          kind: 'real',
          note: `Real logged waste entries attributed to ${topWasteItem.recipe}.`,
          columns: ['Date', 'Item', 'Qty', 'Reason', '£ lost'],
          rows: topWasteRows.map((w) => [w.date, w.item, w.qty, w.reason, money2(w.cost)]),
          total: null,
          link: { to: '/waste', label: 'Open Waste' },
        },
      },
    })
  }

  // -- 12. Lift average order value (opportunity) ------------------------------
  if (kpis.avgOrderValue && bestSellers[0]) {
    cards.push({
      id: 'aov-bundle',
      type: 'opportunity',
      category: 'Sales',
      icon: 'ShoppingBag',
      title: 'Lift average order value',
      insight: `Average order is ${money2(kpis.avgOrderValue)} across ${kpis.orderCount} orders. ${bestSellers[0].name} pairs naturally with a side and drink, so a checkout nudge can add £1 to £2 per order.`,
      data: [
        { label: 'Avg order', value: money2(kpis.avgOrderValue) },
        { label: 'Orders', value: `${kpis.orderCount}` },
        { label: 'Anchor', value: bestSellers[0].name },
      ],
      action: `Add a "${bestSellers[0].name} + side + drink" meal deal at checkout.`,
      evidence: {
        source: `${locationLabel} · daily KPI snapshot`,
        window: null, windowReal: false,
        sampleLabel: `${kpis.orderCount} orders in the snapshot`,
        derivation: [
          `Avg order = revenue ${money(kpis.revenue)} ÷ ${kpis.orderCount} orders = ${money2(kpis.avgOrderValue)}.`,
          `A £1–£2 checkout nudge across ${kpis.orderCount} orders ≈ ${money(kpis.orderCount * 1)}–${money(kpis.orderCount * 2)} extra revenue.`,
        ],
        confidence: confidenceFrom(kpis.orderCount, { high: 50, mod: 15 }),
        records: {
          kind: 'real',
          note: `Live daily KPI snapshot for ${locationLabel}.`,
          columns: ['Metric', 'Value'],
          rows: [
            ['Revenue', money(kpis.revenue)],
            ['Orders', `${kpis.orderCount}`],
            ['Avg order value', money2(kpis.avgOrderValue)],
          ],
          total: null,
          link: { to: '/orders', label: 'Open Orders' },
        },
      },
    })
  }

  // -- 13. Net margin health ---------------------------------------------------
  if (metrics.netMarginPct < TARGET.netMarginPct) {
    cards.push({
      id: 'net-margin',
      type: 'watch',
      category: 'P&L',
      icon: 'TrendingDown',
      title: 'Net margin below target',
      insight: `Net profit margin is ${round(metrics.netMarginPct)}% against a ${TARGET.netMarginPct}% target. Labour (${round(metrics.labourPct)}%) and food cost (${round(metrics.foodCostPct)}%) are the levers most worth pulling.`,
      data: [
        { label: 'Net margin', value: `${round(metrics.netMarginPct)}%` },
        { label: 'Labour %', value: `${round(metrics.labourPct)}%` },
        { label: 'Food %', value: `${round(metrics.foodCostPct)}%` },
      ],
      action: `Action the reorder, labour and margin cards to close the gap.`,
      evidence: {
        source: `${locationLabel} · daily P&L snapshot`,
        window: null, windowReal: false,
        sampleLabel: `Live P&L figures`,
        derivation: [
          `Net margin = net profit ${money(kpis.netProfit)} ÷ revenue ${money(kpis.revenue)} × 100 = ${round(metrics.netMarginPct)}%.`,
          `Against the ${TARGET.netMarginPct}% target — gap of ${round(TARGET.netMarginPct - metrics.netMarginPct)} pts.`,
          `Labour ${round(metrics.labourPct)}% and food ${round(metrics.foodCostPct)}% are the biggest cost levers.`,
        ],
        confidence: { level: 'High', note: 'computed from live P&L totals' },
        records: {
          kind: 'real',
          note: `Derived from this period's live P&L figures.`,
          columns: ['Metric', 'Value'],
          rows: [
            ['Net margin', `${round(metrics.netMarginPct)}%`],
            ['Labour %', `${round(metrics.labourPct)}%`],
            ['Food %', `${round(metrics.foodCostPct)}%`],
            ['Net profit', money(kpis.netProfit)],
          ],
          total: null,
          link: { to: '/pnl', label: 'Open P&L' },
        },
      },
    })
  } else {
    cards.push({
      id: 'net-margin-healthy',
      type: 'opportunity',
      category: 'P&L',
      icon: 'TrendingUp',
      title: 'Healthy margin, room to reinvest',
      insight: `Net margin is ${round(metrics.netMarginPct)}%, ahead of the ${TARGET.netMarginPct}% target. A good moment to reinvest in marketing or a new menu line while the base is strong.`,
      data: [
        { label: 'Net margin', value: `${round(metrics.netMarginPct)}%` },
        { label: 'Net profit', value: money(kpis.netProfit) },
        { label: 'Target', value: `${TARGET.netMarginPct}%` },
      ],
      action: `Funnel a slice of profit into a local campaign to grow order volume.`,
      evidence: {
        source: `${locationLabel} · daily P&L snapshot`,
        window: null, windowReal: false,
        sampleLabel: `Live P&L figures`,
        derivation: [
          `Net margin = net profit ${money(kpis.netProfit)} ÷ revenue ${money(kpis.revenue)} × 100 = ${round(metrics.netMarginPct)}%.`,
          `${round(metrics.netMarginPct - TARGET.netMarginPct)} pts ahead of the ${TARGET.netMarginPct}% target — headroom to reinvest.`,
        ],
        confidence: { level: 'High', note: 'computed from live P&L totals' },
        records: {
          kind: 'real',
          note: `Derived from this period's live P&L figures.`,
          columns: ['Metric', 'Value'],
          rows: [
            ['Net margin', `${round(metrics.netMarginPct)}%`],
            ['Net profit', money(kpis.netProfit)],
            ['Target', `${TARGET.netMarginPct}%`],
          ],
          total: null,
          link: { to: '/pnl', label: 'Open P&L' },
        },
      },
    })
  }

  // Opportunities first (the upside), watch items after.
  const order = { opportunity: 0, watch: 1 }
  return cards.sort((a, b) => order[a.type] - order[b.type])
}
