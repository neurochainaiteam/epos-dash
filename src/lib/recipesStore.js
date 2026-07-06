// ---------------------------------------------------------------------------
// Recipes store — recipes created/edited in the app, with inventory-linked
// ingredients (qty + recipe unit), menu section, allergen/dietary tags and an
// optional target margin. portion cost is computed LIVE from linked items ×
// current inventory cost — never snapshotted here.
//
// HYBRID PERSISTENCE (migration 0007 applied 2026-07-02, same pattern as
// ordersStore):
//   • Writes go to Supabase (recipes + recipe_ingredients) AND to localStorage.
//     Supabase is best-effort/background — if a write fails (offline, RLS,
//     transient) the recipe still lives in the local cache so the UI never
//     breaks. The page reads DB recipes via db.fetchRecipes and merges these
//     local ones over the top (local wins on location|dish).
//   • Only recipes whose id is a real UUID persist to the DB (used as the
//     recipes PK). Legacy `local-…` ids stay local-only.
// ---------------------------------------------------------------------------

import { supabase } from '@/lib/supabase'

const KEY = 'neurochain.recipes'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const isUuid = (v) => typeof v === 'string' && UUID_RE.test(v)

export const MENU_SECTIONS = ['Starters', 'Pizzas', 'Mains', 'Sides', 'Sauces', 'Drinks', 'Desserts', 'Other']
export const ALLERGENS = ['Gluten', 'Milk', 'Egg', 'Soya', 'Peanut', 'Tree nuts', 'Fish', 'Shellfish', 'Sesame', 'Mustard', 'Celery', 'Sulphites']
export const DIETARY = ['Vegetarian', 'Vegan', 'Gluten-free', 'Dairy-free', 'Nut-free', 'Halal']
export const DEFAULT_TARGET_MARGIN = 65

export function loadRecipes() {
  try {
    const raw = localStorage.getItem(KEY)
    const arr = raw ? JSON.parse(raw) : []
    return Array.isArray(arr) ? arr : []
  } catch { return [] }
}

function writeAll(arr) {
  try { localStorage.setItem(KEY, JSON.stringify(arr)) } catch { /* quota */ }
}

// Upsert by id (edit) or append (create). Optimistic local write first (the UI
// reads it immediately), then best-effort DB persistence.
export function saveRecipe(rec) {
  const all = loadRecipes()
  const i = all.findIndex((r) => r.id === rec.id)
  if (i >= 0) all[i] = rec
  else all.push(rec)
  writeAll(all)

  persistRecipeToDb(rec).catch((e) => console.warn('[recipesStore] saveRecipe → Supabase failed (kept locally):', e?.message || e))
  return rec
}

export function deleteRecipe(id) {
  writeAll(loadRecipes().filter((r) => r.id !== id))
  // FK cascade removes recipe_ingredients.
  if (isUuid(id)) supabase.from('recipes').delete().eq('id', id).then(({ error }) => {
    if (error) console.warn('[recipesStore] deleteRecipe → Supabase failed:', error.message)
  })
}

export function newRecipeId() {
  // Bare UUID so it can serve as the recipes PK when persisted to the DB.
  try { return crypto.randomUUID() } catch { return `local-${Date.now()}-${Math.round(Math.random() * 1e6)}` }
}

// --- Supabase write path (best-effort; caller does not await) -----------------

async function persistRecipeToDb(rec) {
  if (!isUuid(rec.id)) return // legacy local-only recipe — never had a DB row

  // Upsert the recipe header. portion_cost is intentionally omitted — it's
  // computed live from links × inventory; on insert it takes its DB default (0),
  // on update the existing value is left untouched (not in the SET list).
  const { error: rErr } = await supabase.from('recipes').upsert({
    id:                rec.id,
    location_id:       rec.locationId,
    dish:              rec.dish,
    price:             Number(rec.price) || 0,
    category:          rec.category ? String(rec.category).trim() : null,
    allergens:         rec.allergens || [],
    dietary:           rec.dietary || [],
    target_margin_pct: rec.targetMargin == null || rec.targetMargin === '' ? null : Number(rec.targetMargin),
    ingredients:       rec.ingredients || [],
  }, { onConflict: 'id' })
  if (rErr) throw rErr

  // Replace the ingredient links (delete-then-insert). Only inventory items with
  // a real UUID id can be FK-linked; others (mock ids) stay local-only.
  const { error: dErr } = await supabase.from('recipe_ingredients').delete().eq('recipe_id', rec.id)
  if (dErr) throw dErr

  const rows = (rec.linked || [])
    .filter((l) => isUuid(l.itemId))
    .map((l, i) => ({
      recipe_id:         rec.id,
      inventory_item_id: l.itemId,
      qty:               Number(l.qty) || 0,
      recipe_unit:       l.recipeUnit || '',
      position:          l.position ?? i,
    }))
  if (rows.length) {
    const { error: iErr } = await supabase.from('recipe_ingredients').insert(rows)
    if (iErr) throw iErr
  }
}
