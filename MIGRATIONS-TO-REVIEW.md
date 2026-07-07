# Migrations to review & apply

These were written during the autonomous run but **NOT applied** — the headless
session only has the anon key (no service-role / SQL-editor access), so it can't
run DDL. Each is reversible and non-destructive. Review, then run in
**Supabase → SQL Editor**. The app already works without them (it persists the
relevant state in `localStorage` as a fallback), but applying them makes the data
durable and shared across devices.

No `DROP` / `TRUNCATE` / `DELETE`-without-`WHERE` is performed by any of these.

---

## 0002 — `user_permission_overrides` (per-user permission overrides)

**What it does:** Adds a table storing individual permission overrides per user.
Each row grants or revokes one permission key (`perm_key` = a page key like
`analytics`, or a feature key like `staff.wage`) for one user, layered on top of
their role defaults. RLS: a user reads their own, a director reads/writes all.

**Why:** The User Permissions page lets a director grant/revoke specific
abilities to individual people. Currently those overrides live in `localStorage`
(`neurochain.userPermissions`). This table makes them durable.

**After applying:** switch the `userPerms` store in `src/context/AppContext.jsx`
from localStorage to read/write this table (a follow-up code change — left as a
TODO so nothing breaks before the table exists).

```sql
create table if not exists public.user_permission_overrides (
  user_id    uuid    not null references public.profiles(id) on delete cascade,
  perm_key   text    not null,
  allowed    boolean not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, perm_key)
);
create index if not exists user_permission_overrides_user_idx
  on public.user_permission_overrides (user_id);
alter table public.user_permission_overrides enable row level security;
create policy "user_perm_overrides: own read"
  on public.user_permission_overrides for select to authenticated
  using (user_id = auth.uid());
create policy "user_perm_overrides: director read all"
  on public.user_permission_overrides for select to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'director'));
create policy "user_perm_overrides: director write"
  on public.user_permission_overrides for all to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'director'))
  with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'director'));
```

**Reverse:** `drop table if exists public.user_permission_overrides;`

File: `supabase/migrations/0002_user_permission_overrides.sql`

---

## 0003 — `profiles: director update` policy (persist role changes)

**What it does:** Adds an UPDATE RLS policy to `profiles` so a signed-in director
can change any user's role. `profiles` only had SELECT policies, so role edits
couldn't persist.

**Why:** The User Permissions page lets a director reassign roles
(staff/manager/director). Without this policy the change applies locally only
(via a `neurochain.userRoles` localStorage override) and is lost on a different
device. Applying it makes role changes durable.

```sql
create policy "profiles: director update"
  on public.profiles for update to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'director'))
  with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'director'));
```

**Reverse:** `drop policy "profiles: director update" on public.profiles;`

File: `supabase/migrations/0003_profiles_director_update.sql`

---

## 0004 — `weekly_recommendations` (weekly-regenerated Recommendations set)

**What it does:** Adds a table that stores ONE generated Recommendations
`payload` (the cards array) per **week per location**. `week_start` is the
Monday (UK local) that identifies the week; `location_id` is a branch id
(`bham`/`leic`/`cov`) or the `all` rollup. `unique (week_start, location_id)`
makes it an upsert target — one set per week per branch. RLS: any signed-in
user can read and (re)generate.

**Why:** Recommendations now regenerate every Monday and only the current week
is shown. The page generates a set once per week from that week's data and
serves it back on later loads (instead of recomputing every render), auto-
refreshing when a new week starts. This table makes that durable and shared
across devices. `location_id` is deliberately **not** a FK to `locations(id)`
because it also stores the non-location `all` rollup value.

**After applying:** swap `loadWeeklyRecs` / `saveWeeklyRecs` in
`src/lib/weeklyRecs.js` from localStorage to `db.fetchWeeklyRecs` /
`db.saveWeeklyRecs` (upsert on `week_start, location_id`). The stored shape
(`{ weekId, locationId, generatedAt, cards }`) is identical, so no page change.
Old weeks: pruned client-side today; server-side use the optional
`delete … where week_start < date_trunc('week', now())` (has a WHERE — safe).

```sql
create table if not exists public.weekly_recommendations (
  id           uuid primary key default gen_random_uuid(),
  week_start   date        not null,
  location_id  text        not null,
  generated_at timestamptz not null default now(),
  payload      jsonb       not null,
  unique (week_start, location_id)
);
create index if not exists weekly_recommendations_week_idx
  on public.weekly_recommendations (week_start);
alter table public.weekly_recommendations enable row level security;
create policy "weekly_recs: read"  on public.weekly_recommendations for select to authenticated using (true);
create policy "weekly_recs: write" on public.weekly_recommendations for all    to authenticated using (true) with check (true);
```

**Reverse:** `drop table if exists public.weekly_recommendations;`

File: `supabase/migrations/0004_weekly_recommendations.sql`

> **Data-foundation caveat (important):** the weekly *framework* is real (Monday
> boundary, per-week keying, generate-once, current-week-only, per-location),
> but most *inputs* are not yet week-timestamped, so each week regenerates from
> largely static/aggregate sources. Genuinely week-scoped: this week's **orders**
> (`fetchOrdersForWeek`, real dated rows where the DB has them), plus live
> inventory / recipe-margin / waste / best-seller / P&L figures. NOT week-real:
> the **add-on frequency** ("popular add-on → new item") and **staff
> punctuality** cards — `order_modifiers` and `clock_ins` are hardcoded
> aggregates with no per-order add-on lines or per-shift clock-in log. To make
> those truly weekly, the TODO tables below are needed (esp. `order_items` with
> add-on modifiers + timestamps, and a `clock_events` log). Each affected card
> already flags this in its Supporting-evidence section.

---

## 0005 — orders line items + structured add-ons (customer-order capture)

**What it does:** Turns the flat `orders` table into a proper order model:
- **Extends `orders`** with `status` (new/preparing/completed/cancelled, CHECK-
  constrained), `customer_name`, `notes` — all additive with safe defaults.
- **`order_line_items`** — one row per menu item on an order (`recipe_id` links
  to the real menu item where it exists, plus a name snapshot, qty, unit_price,
  line_total, position).
- **`line_item_addons`** — one row per add-on on a line (`name`, `price`), so
  add-ons are stored GRANULARLY, not as free text.
- **`order_counters`** — per-location sequential reference (BRM-0001, LEI-0001…).

**Why:** This is the data the rest of the app depends on — real basket analysis,
best-sellers by line item, the "popular add-on → new item" recommendation and
its evidence, channel split, and per-item pairing all need per-line + per-add-on
rows. The New Order flow captures exactly this shape.

**After applying:** swap `src/lib/ordersStore.js` (localStorage) for `db.*`
inserts/queries against these tables. The stored object shape mirrors the tables
1:1, so `Orders.jsx` + `orderAnalytics.js` don't change. Point the app-wide
order reads (`fetchOrders` / `fetchOrdersInRange` / `fetchSalesInRange`) at this
richer data so Dashboard + Recommendations pick up UI-entered orders too.

RLS: authenticated read; manager+ write (mirrors the `orders` policy). Reversible
(drops at the bottom of the file). No destructive SQL.

File: `supabase/migrations/0005_orders_line_items.sql`

---

## 0006 — `pnl_targets` (P&L budget / targets)

**What it does:** Adds a small key/value table holding per-location targets for
the key P&L lines — `revenue`, `netMarginPct`, `cogs`, `labour`, `overheads`
(one row per location per metric, so new target lines don't need a schema
change).

**Why:** The P&L page's "budget vs actual" section lets a director set targets
and compares them against the real figures for the selected range, colouring
by favourability (under-budget on a cost = good; under-target on revenue = bad).

**After applying:** swap `src/lib/targetsStore.js` (localStorage
`neurochain.pnlTargets`) for `db.*` reads/writes against this table. Same shape,
so the page doesn't change. RLS: authenticated read; **director** write.
Reversible (`drop table`), no destructive SQL.

File: `supabase/migrations/0006_pnl_targets.sql`

---

## 0007 — recipe ingredients + tags (proper recipe model)

**What it does:** Extends `recipes` with `category` (menu section), `allergens
text[]`, `dietary text[]`, `target_margin_pct`; adds **`recipe_ingredients`**
(recipe_id → inventory_item_id, `qty`, `recipe_unit`, position) so each recipe
links to real inventory items. `recipe_unit` may differ from the item's pricing
unit (e.g. 200 g vs priced per kg) — the app converts where compatible and flags
mismatches. Portion cost is computed **live** from links × current inventory
cost, never snapshotted.

**Why:** Powers auto-costing, margin/profit, profit ranking, allergen/dietary
filtering and menu sections — all from real data.

**After applying:** swap `src/lib/recipesStore.js` (localStorage
`neurochain.recipes`) + `insertRecipe`/links for `db.*`. Same shape, so
`Recipes.jsx` + `recipeCosting.js` don't change. RLS: read authenticated,
manager+ write. Reversible, no destructive SQL. (Supersedes the earlier
`recipe_ingredients` TODO below.)

File: `supabase/migrations/0007_recipe_ingredients_tags.sql`

---

## 0013 — user access + invites (User Permissions page)

**What it does:** Adds the per-user attributes the User Permissions page manages,
on top of the EXISTING role/override model (profiles.role + 0002/0003):
- `profiles.status` (`active`/`inactive`, soft — keeps history) + `profiles.location_access`
  (`text[]`; null = default: director→all, others→their `location_id`).
- `user_invites` table for invited-but-not-yet-live accounts (director-only RLS).

**Why:** Location access (Birmingham vs Leicester), deactivate/remove (soft, so
shifts/expenses/etc. stay intact), and invite/add a user — without forking the
role system.

**After applying:** swap the localStorage stores in `AppContext`
(`neurochain.userLocations` / `userStatus` / `invitedUsers`) for these columns/
table. Creating a real login = auth admin API + service-role key (the invite
`sendSMS`-style integration point). Reuses `myLocations` clamp already wired
into `locationId` + the LocationSwitcher.

**Lock-out safety:** enforced in-app (can't demote/deactivate/remove the last
active director, or strip your own director access); a DB trigger can mirror it.
Reversible, no destructive SQL.

File: `supabase/migrations/0013_user_access_invites.sql`

---

## Documented schema TODOs (NOT written as migrations — need your design call)

These came out of the page work. They involve product/design decisions (and some
are larger than a single ALTER), so per the rules I left them as documented TODOs
rather than authoring speculative migrations. None are destructive. The
corresponding features work today via `localStorage` / derived UI so the app is
fully functional without them.

1. **`recipe_ingredients` join table + `insertRecipe`** — `recipe_id`,
   `inventory_item_id`, `qty`, `unit`; maintain `recipes.portion_cost` as
   `SUM(qty × item.cost)`. Makes Recipes' ingredient links durable (currently
   `localStorage neurochain.recipes`). Also add an `insertRecipe(locationId, recipe)`
   to `db.js` + a manager+ RLS write policy.

2. **`order_items` (order-line history)** — `order_id`/`date`, `item`, `qty`. Drives
   true per-item order-history trends on Recipes + Analytics (both synthesized now).

3. **Basket-pairing source** — product-to-product co-occurrence aggregated from
   `order_items`, or an expanded `order_modifiers` capturing product attach (not
   just modifiers). For real "bought-with" attach rates (synthesized now).

4. **Waste expiry trigger** — a trigger/scheduled function that inserts expired
   `inventory_batches` rows into `waste_log` (reason `Expired`, dedup-safe). The
   Waste page derives this in the UI today; a DB trigger would make it persist.

5. **`floor_plan` table** — persist the Bookings floor-plan editor durably and
   per-location (`location_id`, `floor`, `tables jsonb`). Currently one global
   `localStorage neurochain.floorplan` key.

_Further migrations created later are appended below as they're written._
