// ---------------------------------------------------------------------------
// Unit conversion for recipe costing. A recipe line may use a different unit
// (e.g. 200 g) from how its inventory item is priced (e.g. £6.85 / kg), so we
// convert where units are compatible and flag clearly where they're not —
// rather than silently multiplying mismatched units.
// ---------------------------------------------------------------------------

// Each unit maps to a base unit + factor-to-base. Units sharing a base are
// interconvertible; different bases (or unknown units) are NOT.
const UNITS = {
  g:  { base: 'mass',   f: 1 },
  kg: { base: 'mass',   f: 1000 },
  ml: { base: 'volume', f: 1 },
  l:  { base: 'volume', f: 1000 },
  litre: { base: 'volume', f: 1000 },
  // count-style units — only convert to themselves (base per name)
  each:    { base: 'each',    f: 1 },
  unit:    { base: 'each',    f: 1 },
  portion: { base: 'portion', f: 1 },
  slice:   { base: 'slice',   f: 1 },
  can:     { base: 'can',     f: 1 },
  tin:     { base: 'tin',     f: 1 },
  bottle:  { base: 'bottle',  f: 1 },
  pack:    { base: 'pack',    f: 1 },
  box:     { base: 'box',     f: 1 },
}

export function normaliseUnit(u) {
  if (!u) return ''
  const s = String(u).trim().toLowerCase()
  const alias = { grams: 'g', gram: 'g', kgs: 'kg', kilo: 'kg', kilos: 'kg', kilogram: 'kg', litres: 'l', liter: 'l', liters: 'l', millilitre: 'ml', millilitres: 'ml', ea: 'each', units: 'unit', pcs: 'each', piece: 'each', pieces: 'each' }
  return alias[s] || s
}

// List of units offered in the recipe form for a given inventory unit — the
// inventory unit itself plus any compatible ones (so g/kg interconvert).
export function compatibleUnits(inventoryUnit) {
  const u = normaliseUnit(inventoryUnit)
  const info = UNITS[u]
  if (!info) return u ? [u] : []
  return Object.keys(UNITS).filter((k) => UNITS[k].base === info.base)
}

// Parse a packaged unit string like "case(24)" or "box(100)" into its base
// unit + how many individual items the pack holds. Plain units → per: null.
// This lets an item stocked in cases be wasted/used as individual "each" units.
export function parsePack(unitStr) {
  const s = String(unitStr || '').trim()
  const m = s.match(/^(.+?)\s*\(\s*(\d+(?:\.\d+)?)\s*\)\s*$/)
  if (m) return { unit: normaliseUnit(m[1]), per: Number(m[2]) }
  return { unit: normaliseUnit(s), per: null }
}

// Units to offer when logging waste/usage for an inventory item. A packaged
// item (e.g. "case(24)") offers the pack unit AND "each" (individual units);
// a mass/volume item offers its compatible family (g/kg, ml/l); anything else
// just itself.
export function packUnitOptions(itemUnit) {
  const { unit, per } = parsePack(itemUnit)
  if (per) return [unit, 'each']
  const compat = compatibleUnits(unit)
  return compat.length ? compat : [unit]
}

// Convert `qty` given in `fromUnit` into the item's *stock* unit, honouring
// pack size — so "each" becomes a fraction of a pack (1 of 24 → 1/24 case).
// Returns null if the units can't be reconciled.
export function toStockQty(qty, fromUnit, itemUnit) {
  const q = Number(qty)
  if (!Number.isFinite(q)) return null
  const pack = parsePack(itemUnit)
  const from = normaliseUnit(fromUnit)
  if (pack.per) {
    if (from === pack.unit) return q                              // whole packs
    if (from === 'each' || UNITS[from]?.base === 'each') return q / pack.per // individual units → packs
    return null
  }
  return convert(q, from || pack.unit, pack.unit)
}

// The clean display name for an item's stock unit ("case(24)" → "case").
export function stockUnitName(itemUnit) {
  return parsePack(itemUnit).unit || String(itemUnit || '')
}

// Convert `qty` from `fromUnit` to `toUnit`. Returns null if incompatible.
export function convert(qty, fromUnit, toUnit) {
  const from = normaliseUnit(fromUnit)
  const to = normaliseUnit(toUnit)
  if (from === to) return qty
  const a = UNITS[from]
  const b = UNITS[to]
  if (!a || !b || a.base !== b.base) return null
  return (qty * a.f) / b.f
}

// Cost of using `qty` of a recipe unit, given the item is priced `unitCost`
// per `inventoryUnit`. Returns { cost, convertible }.
export function lineCost({ qty, recipeUnit, inventoryUnit, unitCost }) {
  const q = Number(qty)
  if (!Number.isFinite(q)) return { cost: null, convertible: true }
  const inInventoryUnits = convert(q, recipeUnit || inventoryUnit, inventoryUnit)
  if (inInventoryUnits == null) return { cost: null, convertible: false }
  return { cost: inInventoryUnits * Number(unitCost || 0), convertible: true }
}
