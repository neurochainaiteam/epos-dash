// ---------------------------------------------------------------------------
// Recipe costing — computes cost-to-make LIVE from a recipe's linked ingredients
// × the CURRENT inventory cost-per-unit (never a snapshot), converting recipe
// units to the inventory's pricing unit and flagging any mismatch that can't be
// converted rather than miscalculating.
// ---------------------------------------------------------------------------
import { lineCost as unitLineCost, normaliseUnit } from '@/lib/units'
import { DEFAULT_TARGET_MARGIN } from '@/lib/recipesStore'

// inventory: array of live items { id, name, unit, cost }.
// Returns { cost, lines:[{name, qty, recipeUnit, invUnit, unitCost, cost, convertible, matched}], hasUnconvertible, priced }.
export function costRecipe(recipe, inventory = []) {
  const byId = new Map(inventory.map((i) => [i.id, i]))
  const byName = new Map(inventory.map((i) => [i.name.toLowerCase(), i]))
  const links = recipe.linked || []

  const lines = links.map((l) => {
    const item = byId.get(l.itemId) || byName.get((l.name || '').toLowerCase())
    const invUnit = item ? normaliseUnit(item.unit) : normaliseUnit(l.invUnit)
    const unitCost = item ? Number(item.cost) : Number(l.invCost || 0) // live where matched, else stored
    const recipeUnit = normaliseUnit(l.recipeUnit || l.invUnit || invUnit)
    const { cost, convertible } = unitLineCost({ qty: l.qty, recipeUnit, inventoryUnit: invUnit, unitCost })
    return { name: l.name || (item && item.name) || '', qty: l.qty, recipeUnit, invUnit, unitCost, cost, convertible, matched: !!item }
  })

  const hasUnconvertible = lines.some((l) => !l.convertible)
  const cost = lines.reduce((s, l) => s + (l.cost || 0), 0)
  // A recipe with links but no menu price / no cost isn't fully "priced".
  return { cost: Math.round(cost * 100) / 100, lines, hasUnconvertible, priced: links.length > 0 }
}

// Full economics for a recipe given live inventory: cost, margin, profit, and a
// price suggestion when margin is under target.
export function recipeEconomics(recipe, inventory = []) {
  const { cost, lines, hasUnconvertible, priced } = costRecipe(recipe, inventory)
  // Prefer live-computed cost when the recipe has links; else fall back to any
  // stored portionCost (DB recipes without links).
  const portionCost = priced ? cost : (recipe.portionCost != null ? Number(recipe.portionCost) : null)
  const price = Number(recipe.price) || 0
  const profit = portionCost != null && price ? price - portionCost : null
  const margin = portionCost != null && price ? ((price - portionCost) / price) * 100 : null
  const foodCostPct = portionCost != null && price ? (portionCost / price) * 100 : null

  const targetMargin = recipe.targetMargin != null && recipe.targetMargin !== ''
    ? Number(recipe.targetMargin) : DEFAULT_TARGET_MARGIN
  // Suggested price to restore target margin: price = cost / (1 - targetMargin).
  const suggestedPrice = portionCost != null && targetMargin < 100
    ? Math.round((portionCost / (1 - targetMargin / 100)) * 100) / 100
    : null
  const belowTarget = margin != null && margin < targetMargin

  return {
    portionCost, price, profit, margin, foodCostPct, targetMargin, suggestedPrice, belowTarget,
    lines, hasUnconvertible, priced,
  }
}
