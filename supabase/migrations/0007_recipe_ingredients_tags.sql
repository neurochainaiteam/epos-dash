-- 0007_recipe_ingredients_tags.sql
-- Proper recipe model: inventory-linked ingredients (qty + unit), menu section,
-- allergen/dietary tags and an optional target margin.
--
-- NOT YET APPLIED. Reversible, non-destructive (additive columns + new table).
-- Review, then run in Supabase → SQL Editor. Until applied, recipes created in
-- the app persist the same shape in localStorage (src/lib/recipesStore.js) and
-- cost is computed live from linked items × current inventory cost.

-- 1. Extend recipes (additive, safe defaults).
alter table public.recipes add column if not exists category          text;
alter table public.recipes add column if not exists allergens         text[] not null default '{}';
alter table public.recipes add column if not exists dietary           text[] not null default '{}';
alter table public.recipes add column if not exists target_margin_pct numeric;

-- 2. Recipe ↔ inventory-item links (one row per ingredient line). `recipe_unit`
--    may differ from the item's pricing unit (e.g. 200 g vs priced per kg);
--    costing converts where compatible. Portion cost is computed live, not
--    stored, so it always reflects current inventory prices.
create table if not exists public.recipe_ingredients (
  id                uuid primary key default gen_random_uuid(),
  recipe_id         uuid not null references public.recipes(id) on delete cascade,
  inventory_item_id uuid not null references public.inventory_items(id),
  qty               numeric(10,3) not null default 0,
  recipe_unit       text not null default '',
  position          int  not null default 0,
  created_at        timestamptz not null default now()
);
create index if not exists recipe_ingredients_recipe_idx on public.recipe_ingredients (recipe_id);
create index if not exists recipe_ingredients_item_idx   on public.recipe_ingredients (inventory_item_id);

alter table public.recipe_ingredients enable row level security;
create policy "recipe_ingredients: read" on public.recipe_ingredients for select to authenticated using (true);
create policy "recipe_ingredients: mgr write" on public.recipe_ingredients for all to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('manager','director')))
  with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('manager','director')));

-- Reverse:
--   drop table if exists public.recipe_ingredients;
--   alter table public.recipes
--     drop column if exists category, drop column if exists allergens,
--     drop column if exists dietary,  drop column if exists target_margin_pct;
