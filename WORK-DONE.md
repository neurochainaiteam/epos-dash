# Work done — autonomous run

**Final status: ✅ The app builds (`npm run build` → success) and runs (dev server on :3000 returns HTTP 200). Nothing was left broken; nothing had to be reverted.**

Everything below was done locally. No commits, no pushes. New persistence (permissions, shifts, checklists, recipes, floor-plan) is stored in `localStorage` so it works now without DB changes and **preserves the seeded test data**. Schema migrations are written as files + documented in `MIGRATIONS-TO-REVIEW.md` but **not applied** (this headless session only had the anon key — no SQL access). Auth/login flow and Supabase connection config were not touched.

---

## Step 0 — Role-based permission system (foundation)

The existing system was page-level + role-based (localStorage). It's now extended to **granular UI-element permissions** and **per-user overrides**.

- **`src/config/roles.js`** — added a `FEATURES` catalog of gateable UI elements (`staff.wage`, `staff.team_size`, `analytics.view`, `checklists.director`, `pnl.financials`) with role baselines, plus helpers `featureDefaultForRole`, `canSeeFeature(role, key, userOverride)`, and `canAccessForUser(role, pageKey, roleOverrides, userOverride)` (per-user page access that can grant *beyond* a role's normal tier).
- **`src/context/AppContext.jsx`** — added per-user stores (`neurochain.userPermissions` = `{ [userId]: { [permKey]: bool } }`, `neurochain.userRoles` = local role overrides). New API on the context: `canSee(featureKey)`, per-user `canAccess` (role default + personal override), `setUserPermission`, `clearUserPermission`, `setUserRoleOverride` (optimistic local + best-effort DB write), `effectiveRoleFor`, and `userPerms`/`userRoles`. The sidebar/nav (`pagesForRole`) now also surfaces any per-user page grants.
- **`src/hooks/useCanSee.js`** — `useCanSee(featureKey)` and `useCanAccess(pageKey)` hooks.
- **`src/components/RequirePermission.jsx`** — `<RequirePermission permission="...">` and `<RequireRole min="director">` wrappers (the reusable gate the brief asked for).
- **`src/components/ui/modal.jsx`** — extracted a shared `Modal` matching the Inventory add-item modal pattern, so every new modal across the app is consistent (Inventory's own local Modal was left untouched per the "don't touch Inventory" rule).
- **`src/lib/db.js`** — added `fetchAllProfiles()` (the team list for the permissions page). No existing db functions changed.

**Roles:** staff / manager / director. Director sees everything (structural, can't be revoked). Role defaults are the baseline; per-user toggles override them — including granting a single staff member access to something staff normally can't see.

## Step 11 — User Permissions page (`src/pages/Permissions.jsx`)

Rebuilt. Keeps the role-default matrix at top, and **adds the team-members list at the bottom**: every profile (from `fetchAllProfiles`) with its role badge. Clicking a person opens a detail modal where the director can **change their role** (staff/manager/director) and **toggle individual per-user overrides** for every page and every sensitive feature, each showing whether it's currently the role default or an explicit override (with a reset-to-default control). This is the control centre for the whole system.

---

## Page-by-page

1. **Recommendations** (`Recommendations.jsx`) — recommendation cards are now clickable and open a detail modal showing the base item it concerns, the reasoning (`insight`), the underlying numbers (`data[]` as a label/value table), and the recommended action — evidence-based, not arbitrary. Summary tiles route: Inventory Forecast → `/inventory`, Staffing Suggestion → `/staff`. Predicted Orders / Prep Orders / Demand Forecast left as-is.

2. **Dashboard** (`Dashboard.jsx`) — all metric tiles are clickable with routes: Key Margins → `/expenses`, Revenue Today → `/analytics`, COGS → `/analytics`, Labour → `/staff`, Overheads → `/expenses`, Net Profit → `/analytics`, Best Sellers Today → `/recipes`, Orders Today → `/orders`, Avg Order Value → `/orders`. Values/layout unchanged.

3. **P&L** (`PnL.jsx`) — Labour Cost tile → `/staff`, Overheads Breakdown → `/expenses` (Food Cost left non-clickable). Added a **net-profit-margin trend graph** (recharts area chart, house style) with an 11-option stock-style range selector (Today → Projected; Projected extends a dashed linear forecast). Added a **Download PDF** button (dynamic html2canvas+jspdf, on-brand, → Downloads as `NeuroChain-PnL-[date].pdf`). P&L statement section untouched.

4. **Recipes** (`Recipes.jsx`) — **Add Recipe** button + modal in the Inventory-modal style (name, category, price, repeatable ingredient rows linked to **real inventory items** + quantities/units, live ingredient-cost total). Clicking a menu item opens a detail modal with an **order-history trend chart** (1/2/3-yr toggle + rising/falling indicator) and **basket pairing** ("typically bought with", ranked attach %). New recipes persist to `localStorage` (`neurochain.recipes`) merged over DB recipes.

5. **Waste** (`Waste.jsx`) — **Add Waste** button + modal: pick an inventory item, enter qty, and it **computes £ lost = qty × item cost** live and records it (`db.insertWasteEntry`). **Expiry → Waste** is wired as a derived view: expired batches (`fetchBatchesForLocation`, `expiry < today`) surface automatically as "Auto · Expired" waste rows with their £ cost, included in totals. Loading indicator is now the **NeuroChain logo** (`BrandMark`, pulsing).

6. **Staff & Schedule** (`Staff.jsx`) — **Book Shift** popup (top-right) with a calendar day-picker + shift details, persisted to `neurochain.shifts` and merged into the rota. **Calendar resize bug fixed**: Week and Month views now share a fixed `min-h-[460px]` with equal-height grid rows (Month previously had no container height + fixed-px cells, so it shrank). **Role-gated**: hourly wage (`staff.wage`) and team size (`staff.team_size`) are director-only via `RequirePermission`/`useCanSee`. Wage Bill tile → `/expenses`.

7. **Checklists** (`Checklists.jsx`) — restructured: Today's Checklist moved to the **top**, above Scheduled & Reminders. **Edit** button per checklist (Opening/Closing/Cleaning + custom). **Add Task** (top-right, director) creates a heading with tasks under it (e.g. Finances). Creator chooses visibility — Everyone vs **Director-only** (gated by `checklists.director`). **Completion History** collapsed to 3 recent + Show more/less. The stray unlabeled toggle near Scheduled & Reminders got a clear "Active/Off" label. Persists to `neurochain.checklists`.

8. **Bookings** (`Bookings.jsx`) — **floor-plan editor**: add 2/3/4/6/8/12-seater tables, **drag-and-drop** to position (plain pointer events, bounds-clamped, smooth), **multi-floor toggle** top-right (Ground/First/Second + add floor) each with its own layout, **auto-numbering** (max+1 per floor). Delete via hover ✕. Persists to `neurochain.floorplan`. Top stats + reservations list untouched.

9. **Analytics** (`Analytics.jsx`) — much deeper: **gross & net profit** headline + stock-style trend chart with Day/Week/Month/1Y/3Y/5Y range selector; **expense breakdown** (rent, wages, waste, …); **8 extra stat cards** (orders today/10d/30d, last wholesale delivery, most-wasted, current best-seller, most underrated, most profitable now). Kept best day / busiest times / sales by day / best sellers. "Waste cost by menu item" → `/waste`. **Export** (PDF/PNG/JPEG → Downloads) captures the whole expanded page. Financials gated by `analytics.view` (fixed to use `canSee`, the feature gate).

10. **Billing & Plans** (`Billing.jsx`) — current plan (Multisite) keeps the brand highlight + a "Current Subscription" badge; Pro/Starter greyed, their buttons light up blue on hover reading "Switch to Pro/Starter". "Billed Monthly" moved onto Payment Method. Section order: plans → Payment Method + current subscription → Locations → Invoice History → **What's included (bottom)**.

11. **User Permissions** — see Step 11 above.

**Left untouched (as instructed):** Orders, Inventory, Marketing, Expenses, Integrations, Settings, auth/login, Supabase config.

---

## Migrations (written, NOT applied — see `MIGRATIONS-TO-REVIEW.md`)

All reversible, non-destructive. No `DROP`/`TRUNCATE`/`DELETE`-without-`WHERE` run.

- **`0002_user_permission_overrides.sql`** — per-user permission overrides table (durable replacement for the `neurochain.userPermissions` localStorage store).
- **`0003_profiles_director_update.sql`** — RLS UPDATE policy so a director's role changes persist to `profiles` (today they apply via a local `neurochain.userRoles` override).

The batches feature from the previous session (`0001`) was already folded into `schema.sql` earlier this run.

---

## Reverts

**None.** Every page change compiled and the build stayed green; nothing needed reverting.

---

## TODOs needing your decision / credentials / a destructive-or-schema action

1. **Apply migrations 0002 + 0003** in Supabase SQL Editor (needs your dashboard access), then I can switch the per-user permission + role stores from localStorage to the DB. Until then they persist per-browser only.
2. **Recipes → real persistence** (no destructive action, but design needed): add an `insertRecipe(locationId, recipe)` to `db.js` + a `recipe_ingredients` join table (`recipe_id, inventory_item_id, qty, unit`) so recipes/ingredient links are durable instead of localStorage.
3. **Waste expiry → DB**: a real Postgres trigger (or scheduled job) to write expired batches into `waste_log` (dedup-safe) so expiry-waste persists rather than being recomputed each load. Currently derived in the UI.
4. **Per-item order history & basket pairing**: needs an order-line table (`order_items`: item, date, qty) for true trends, and a product-to-product co-occurrence source for real attach rates. Both are synthesized in the UI today (clearly labelled).
5. **Bookings floor-plan**: persisted in localStorage under one global key (shared across locations). If you want it durable + per-location, add a `floor_plan` table — no destructive action.
6. **P&L / Analytics long-range series** are synthesized around the single live margin/run-rate figure (no historical time-series exists in the data layer). The most-recent point of each range is the real number; earlier points are modelled (disclosed in-UI). Real history needs daily P&L snapshots retained over time.
7. **Role-change DB write** in `setUserRoleOverride` is best-effort and currently no-ops against RLS until migration 0003 is applied.

No genuinely blocking/destructive actions were required, so I made the reasonable calls above and kept going.

---

## Verification

- `npm run build` → **success** (full Vite production build, all chunks emitted).
- Dev server (`:3000`) → **HTTP 200**; Vite HMR applied every page change with no errors.
- Build was run after the foundation, after the Permissions rebuild, and after all 10 page changes (plus the Analytics gate fix) — green each time.
- Not exhaustively click-tested behind the auth wall (headless run, no login), so please smoke-test the interactive bits (modals, drag-drop, PDF export) in the browser when you're back. The shared `src` backup taken at the start is at `…/scratchpad/src-backup-*` if you ever need the pre-run state of a file.
