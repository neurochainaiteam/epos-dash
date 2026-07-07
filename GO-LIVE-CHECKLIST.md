# Go-Live Checklist — make it real on Supabase

Single running list of everything needed to take the dashboard from "front-end +
localStorage" to fully live on Supabase. **You'll do these at the end.** This
file is kept up to date as we build — when a feature is shipped against
localStorage or a migration is written-but-not-applied, it lands here.

Legend: ⬜ to do · ✅ done · ⚠️ blocker / needs your credentials or a decision

Full SQL for every migration is in **`MIGRATIONS-TO-REVIEW.md`** (this file just
tracks status + the code change that pairs with each).

---

## 1. Apply the pending migrations (Supabase → SQL Editor)

**✅ APPLIED 2026-07-02** — all of 0002–0014 run successfully against the live DB
(combined + comment-stripped `ALL_MIGRATIONS_0002_0014.sql`). Verified via REST
probe: 17 new tables + all added columns return 200. One reconciliation: `call_log`
already existed in the base schema, so 0011's block was changed from `create table`
to additive `alter … add column if not exists` (`at`, `customer_name`, `order_id`,
`booking_id`) — base `date`/`time`/`caller_name` columns left intact.

**Schema is live, but the app still reads/writes localStorage** — the per-feature
code swaps below (§3, §7) are the remaining work to make data actually persist to
Supabase. Tables are ready to receive it.

All reversible, non-destructive. Run in order. _(status per file: ✅ applied)_

- ✅ **0002 — `user_permission_overrides`** — per-user permission toggles.
  **SWAPPED 2026-07-03 (hybrid):** `setUserPermission`/`clearUserPermission` in
  AppContext now upsert/delete `user_permission_overrides` (best-effort, local
  wins); mount-sync fills empty local state from DB. ✅ Verified live.
- ✅ **0003 — `profiles: director update` policy** — `setUserRoleOverride`
  already writes `profiles.update({role})` (best-effort) + keeps the local
  override as the offline layer. Verified the profiles UPDATE path live.
- ✅ **0004 — `weekly_recommendations`** — durable weekly Recommendations set.
  **SWAPPED 2026-07-03 (hybrid):** `saveWeeklyRecs` upserts payload jsonb to
  Supabase (onConflict `week_start,location_id`) + localStorage; `syncWeeklyRecs`
  pulls the DB set into the cache on Recommendations.jsx mount (via a syncTick so
  the generate-once effect re-checks). ✅ Verified live (upsert+readback,
  re-upsert keeps ONE row, cleaned up).
- ✅ **0014 — locations add/manage** — `locations` gains `status`, `opening_hours`,
  `phone`, `email`. **SWAPPED 2026-07-03 (bootstrap refactor):** the synchronous
  localStorage seed still paints instantly; `hydrateLocationsFromDb()` (called on
  AppContext mount, then `bumpLocations()`) reconciles LOCATIONS in place with the
  real `locations` table and re-renders — no change to the 15+ importers.
  `addCustomLocation`/`updateLocation`/`setLocationActive` now also write to the
  `locations` table (best-effort; camelCase `openingHours`→`opening_hours`). DB is
  source of truth for the branch set; local overrides layer on top offline. ✅
  Verified live (insert + update + status).
- ✅ **0013 — user access + invites** — `profiles.status`/`location_access` +
  `user_invites`. **SWAPPED 2026-07-03 (hybrid, best-effort):** `setUserActive`
  → `profiles.status`; `setUserLocationAccess` → `profiles.location_access`
  ('all'/default → null); `addInvitedUser`/`removeInvitedUser` → `user_invites`
  (insert reconciles local id → DB id). Local state stays authoritative so
  lockout guards are untouched. ✅ All verified live (profile restored after).
- ✅ **0012 — floor plan + reservations** — `floors`, `floor_tables`,
  `reservations`. **SWAPPED 2026-07-03 (hybrid):** `floorStore.js` now uses bare
  UUID ids; `saveFloorPlan` upserts floors+tables and cleans up orphans;
  `saveReservation`/`deleteReservation` mirror to DB; `syncBookings()` on mount.
  ✅ Verified live (floor+table FK, reservation→table FK, orphan cleanup).
- ✅ **0011 — campaigns** — `campaigns` (promo_code, sms_rate…) + `orders.promo_code`.
  **SWAPPED 2026-07-03 (hybrid):** `campaignsStore.js` saveCampaign/deleteCampaign
  → Supabase + localStorage; `syncCampaigns()` on Marketing.jsx mount. ✅ Verified
  live. NOTE: **call_log stays a telephony-integration stub** (not a localStorage
  swap) + `sendSMS`/caller-ID still to connect.
- ✅ **0010 — expenses recurring (MATERIALISED)** — **SWAPPED 2026-07-03 (your
  call: materialise real rows).** Recurring expenses now write one real
  `expenses` row per occurrence across a bounded horizon (monthly → 12mo past
  today, annual → 3yr), all sharing `recurrence_id` + `recurring=true`. New db
  fns: `insertRecurringExpense` / `fetchRecurringSeries` (groups by
  recurrence_id, active = has future rows) / `stopRecurringSeries` (deletes
  future only, keeps history) / `deleteRecurringSeries` (all). Expenses.jsx: the
  virtual `generateInstances` layer is **removed** → P&L/Analytics count these
  real rows with zero double-count (the old virtual path actually double-counted
  the start month). ✅ Verified live (14 rows, group/stop/delete, cleaned up).
  **Follow-ups:** (a) ✅ **receipts DONE end-to-end 2026-07-03:** private
  `receipts` bucket + `expensesExtras.saveReceipt` uploads file + records
  `expenses.receipt_url` (local preview kept as fallback); storage RLS policy
  (`supabase/storage_receipts_policy.sql`, read/insert/update for authenticated)
  applied via DB URL. ✅ Verified: signed-in user uploads + reads back via signed
  URL. (b) horizon is a fixed window; truly "rolling" recurring needs an
  end-of-day/EPOS job to extend it (same class as the daily-snapshot gap §2).
- ✅ **0009 — rota / time-off / shifts** — `shifts`, `time_off_requests`,
  `open_shifts`, `swap_requests` + `staff_members.contact/availability`.
  **SWAPPED 2026-07-03 (hybrid):** `src/lib/rotaStore.js` now writes all four
  tables to Supabase (background best-effort) + localStorage, with camelCase↔
  snake_case mappers + `syncRota()` (merges local-only) called on Staff.jsx
  mount. staff_id/claimed_by FK-guarded to real UUIDs. ✅ **All 4 write paths
  VERIFIED live** (shift+staff FK, time-off approve flow, open-shift claim, swap
  → shift; rows cleaned up).
- ✅ **0008 — waste targets + dedup** — `waste_log.batch_id` (unique, de-dups
  auto-expiry) + `note`; `waste_targets` (per-location target %). Schema applied
  live (part of the 2026-07-02 combined run) — verified: tables/columns/index/
  policies all present. **CODE SWAPPED 2026-07-06 (hybrid):** `wasteExtras.js`
  `saveWasteTarget` now upserts the per-location row to `waste_targets` +
  localStorage (best-effort); `syncWasteTargets()` pulls DB truth into the cache
  on Waste.jsx location change (won't clobber a local-only value when DB empty);
  'all' rollup stays local. Processed-batch dedup stays local (DB unique index on
  `waste_log.batch_id` is the server-side backstop). ✅ Verified live (upsert +
  readback 4.5, cleaned up). Build green.
- ✅ **0007 — recipe ingredients + tags** — `recipes` gains category/allergens/
  dietary/target_margin_pct + `recipe_ingredients` (recipe↔inventory, qty,
  recipe_unit). **SWAPPED 2026-07-03 (hybrid, same pattern as Orders):**
  `src/lib/recipesStore.js` `saveRecipe`/`deleteRecipe` now write to Supabase
  (recipes upsert + recipe_ingredients delete-then-insert) AND localStorage —
  DB write best-effort/background, local cache is the offline fallback.
  `newRecipeId()` now mints a bare UUID (recipes PK); legacy `local-…` ids stay
  local-only. `db.fetchRecipes` enriched to read the 0007 columns + embed
  `recipe_ingredients` → reconstructs `linked`, so app-created recipes survive a
  DB round-trip cross-device. Cost still computed live. Read path verified vs
  live DB (REST probe → `[]`, columns valid). ✅ **Write path VERIFIED
  end-to-end 2026-07-03** via service-role node test: recipe + recipe_ingredients
  inserted, read back through the fetchRecipes embed (tags + linked qty/unit
  intact), test rows cleaned up. (Orders write path re-verified the same way.)
- ✅ **0006 — `pnl_targets`** — per-location P&L budget/targets (revenue,
  net-margin %, COGS, labour, overheads). **SWAPPED 2026-07-03 (hybrid):**
  `saveTargets` delete-then-inserts the location's metric rows to Supabase +
  localStorage; `syncTargets` pulls DB into the cache on PnL.jsx location change
  (won't clobber a local-only set when DB is empty). 'all' rollup stays local
  (location_id FKs a real branch). ✅ Verified live (upsert+readback, cleaned up).
- ✅ **0005 — `orders` line items + add-ons** — `orders` gains status/
  customer_name/notes + `order_line_items` + `line_item_addons` +
  `order_counters`. Schema applied live (part of the 2026-07-02 combined run) —
  verified 2026-07-06: all 3 tables, the 3 added columns, `orders_status_check`,
  both indexes, and all 6 RLS policies present. **CODE already SWAPPED
  2026-07-02:** `ordersStore.js` writes to `orders`+`order_line_items`+
  `line_item_addons` (hybrid) and New Order rows land in the base `orders` table
  → already feed Dashboard + Recommendations. (0015 relaxed the staff-write
  policies.) Nothing left here.

_(0001 inventory_batches is already applied/live.)_

---

## 1b. EPOS receipt bridge — real live orders (⏸ DO LAST, by user decision 2026-07-06)

The `epos-bridge/` folder is the piece that pulls **real orders off the till**
instead of demo data. Status:

- ✅ **Parser built** — `epos-bridge/parseReceipt.mjs` (+ `parse_receipt.py`):
  cleans the raw ESC/POS print job and reads the labelled fields into a
  structured order (channel/items/total/time). Tuned to the observed Smethwick
  receipt format.
- ⬜ **Network capture (the "catcher")** — a listener on the till's print stream
  (raw ESC/POS, TCP :9100) to grab a copy of every "NEW ORDER" ticket as it prints.
- ⬜ **Supabase insert (the "filing")** — feed each parsed order into
  `orders` + `order_line_items` + `line_item_addons` so it flows to the
  Dashboard/Recommendations automatically.
- ⬜ Need sample receipts for other layouts (multi-item, add-ons/modifiers,
  dine-in) to harden the parser beyond the Smethwick format.

**Deferred to last** — everything else can go live first; wire this in at the end.

---

## 1c. Demo dataset (for showing clients — 2026-07-06)

`supabase/demo_data.mjs` populates the live DB with a realistic **90-day** demo so
every page looks like the real deal. Loaded 2026-07-06 (additive mode): 7,810
orders / ~£198k revenue Apr 7→today, 15,824 line items, 8,780 add-ons (Extra
cheese leads → drives the recommendation), 270 daily snapshots (all branches,
every day → P&L/margin trends fill), 14 days of hourly + best-sellers, 121 waste,
105 expenses, 32 tables + 32 reservations, 172 rota shifts, 6 campaigns, waste +
P&L targets. Ends today, so the existing `roll-seed-dates-daily` cron keeps it
current automatically.

Modes: `seed` (additive/upsert, safe) · `reset` (wipe+regenerate, destructive) ·
`dryrun` (counts only) · `wipe --confirm` (empty operational tables).

**⚠️ GO-LIVE:** before connecting the real EPOS feed, run
`node supabase/demo_data.mjs wipe --confirm` once to clear the demo, then let real
data flow in. Reference tables (locations/staff/recipes/inventory) are never
touched by any mode.

---

## 2. ⚠️ Data freshness — the `TODAY` mismatch (dashboard blocker)

- ✅ **ADDRESSED 2026-07-03 (option 2 — re-date the seed).**
  `supabase/roll_dates_to_today.mjs` shifts each operational table's dates so its
  **newest row = today** (daily_snapshots/hourly_revenue/best_sellers/orders/
  bookings/waste_log/call_log +4d; expenses +24d — all newest → 2026-07-03). Ran
  it; verified all `.eq('date', TODAY)` queries now return rows (snapshots cover
  all 3 branches). **Idempotent + re-runnable** — running it again any day
  re-anchors to that day. ✅ **AUTOMATED 2026-07-03 (server-side pg_cron):**
  `supabase/schedule_roll_dates.sql` applied via direct DB connection — creates
  `public.roll_seed_dates_to_today()` (pure-SQL uniform block-shift per table)
  and schedules `cron.job` **`roll-seed-dates-daily` at 00:05 UTC** (verified
  registered + active; deltas 0 today). Runs regardless of Mac/SSD state — no
  more manual re-dating. `db.js` still uses `const TODAY = new Date()` by design
  (correct once data is live/rolled). Replace with a real EPOS daily-snapshot
  feed at go-live and drop the cron job (`select cron.unschedule('roll-seed-dates-daily')`).
  DB access: `SUPABASE_DB_URL` (Session pooler) now in gitignored `.env.local`
  + `pg` installed → I can run DDL directly now.
- ⬜ **Dashboard period cost-metrics need daily P&L history.** The new
  whole-dashboard range selector computes **Revenue / Orders / AOV / Waste** live
  from real dated `orders`/`waste_log` rows (real for any range that overlaps
  captured data), but **COGS / Labour / Overheads / Net profit** come from
  `daily_snapshots`, which is seeded with **one row (today) per location** — no
  history. The table already supports history (`unique(location_id, date)`); it
  just needs **one snapshot row written per location per day** (an end-of-day job
  or live EPOS feed). Until then those tiles show today's figure tagged **demo**
  for non-today ranges. No schema change needed — this is a data-capture gap.

---

## 3. localStorage → DB (features that work now but aren't durable/shared)

Each works today per-browser; needs a table + `db.js` calls to persist across
devices. Tables not yet written as migrations except where noted.

- ⬜ `neurochain.userPermissions` → **0002** (migration written) + AppContext swap
- ⬜ `neurochain.userRoles` → **0003** (migration written) + AppContext swap
- ✅ `neurochain.weeklyRecs` → **0004** DONE (hybrid; syncWeeklyRecs on mount)
- ✅ `neurochain.recipes` (added recipes) → SWAPPED to hybrid Supabase persistence
  via `recipesStore.saveRecipe/deleteRecipe` + enriched `db.fetchRecipes` (0007).
- ⬜ `neurochain.shifts` (booked shifts) → needs a `shifts` table + db calls
- ⬜ `neurochain.checklists` (edits/schedules/history) → needs checklist tables
- ⬜ `neurochain.floorplan` (Bookings layout) → needs `floor_plan` table (see §4)
- ⬜ `neurochain.permissions` (director role→permission matrix overrides) →
  fold into 0002 model or its own table
- ⬜ `neurochain.analytics` (analytics view prefs) → optional; fine to leave local

---

## 4. Schema still to design/write (needed for "real", not synthesized, data)

These unlock genuinely real data for features currently on aggregates/derived UI.
Not yet written as migrations — need your design call (see MIGRATIONS-TO-REVIEW.md
"Documented schema TODOs").

- ⬜ **`order_items` / `order_modifiers`** (order-line detail **with add-on
  modifiers + timestamps**) — the big one. Unlocks: real "popular add-on → new
  item" recommendation + its Supporting-evidence rows, true per-item order-history
  trends (Recipes/Analytics), basket pairing, and **genuine weekly recalculation**
  of the add-on card. Today it's a hardcoded `order_modifiers` aggregate count.
- ⬜ **`clock_events`** (per-shift clock-in log) — unlocks real staff-punctuality
  evidence + weekly recompute. Today `clock_ins` is a hardcoded aggregate.
- ⬜ **`recipe_ingredients`** join table + `insertRecipe()` — durable recipe
  ingredient links + `recipes.portion_cost`.
- ⬜ **`floor_plan`** table (`location_id, floor, tables jsonb`) — durable,
  per-location Bookings layout.
- ⬜ **Waste-expiry trigger** — write expired `inventory_batches` into `waste_log`
  (reason `Expired`, dedup-safe) so it persists instead of UI-derived.
- ⬜ **Basket-pairing source** — product-to-product co-occurrence from `order_items`
  for real "bought-with" attach rates.
- ⬜ **Ingredient price history** — a dated price series (today cost alerts use just
  old vs new cost) for real trend windows.

---

## 5. Auth & access

- ✅ Real auth wired (`signInWithPassword` + `profiles` role lookup); fake
  role-picker removed.
- ✅ Two director auth users exist ("Anwarul Haq", "Demo Director"); seed loaded.
- ✅ Created the **staff/manager auth users** (2026-07-03, via service-role):
  `manager@neurochain.test` → profile "Daniel Osei" (manager, bham) and
  `staff@neurochain.test` → profile "Aisha Khan" (staff, bham), password
  `NeuroChain2026!`. ✅ Both verified: sign-in via anon client + RLS profile read
  returns the right role/branch. (Director `director@neurochain.test` already
  existed.) Names match `staff_members` rows so the rota highlights "me".
- ⬜ Decide RLS reality: reads are `to authenticated using(true)`, so the app
  needs a real signed-in session to see any rows. Confirm every live user has a
  `profiles` row with the right `role` + `location_id`.
- 🟡 **Self-service user invites (manager/owner adds users) — BUILT 2026-07-06,
  needs deploy.** So clients add their own staff without asking us. `invite-user`
  Edge Function (`supabase/functions/invite-user/index.ts`) verifies the caller
  is director/manager (manager can't invite a director or a branch they don't
  manage), then service-role `inviteUserByEmail` + upserts the `profiles` row.
  Invitee gets an email → **sets their own password** on the new public
  `/set-password` page (`src/pages/SetPassword.jsx`, route in App.jsx) → signs in
  scoped to role/branch. UI wired: shared `InviteUserModal` calls it via
  `db.inviteUser` → `AppContext.addInvitedUser` (optimistic roster add + real
  email; graceful "email didn't send" fallback if not deployed). Build green.
  - **Granular `users.invite` permission (2026-07-06):** new FEATURE in roles.js
    (default manager+director; per-person toggle on the User Permissions editor,
    like staff.wage). Gates BOTH invite buttons: "Invite user" on User Permissions
    AND a new **"Invite team member"** button on **Staff & Schedule** (managers
    don't see the Permissions page, so this gives them a scoped entry). Scope:
    non-director → staff/manager only + branches they can access; director → any.
    The Edge Function reads `user_permission_overrides` to enforce the SAME
    permission server-side (granted person allowed, revoked manager blocked — not
    just UI). A director can grant it to a trusted person / revoke it per-manager.
  **⬜ TO ACTIVATE (needs your Supabase login — can't be done with anon/service
  keys alone):** `supabase functions deploy invite-user` + add the app origin &
  `/set-password` to Auth → URL Configuration (Redirect URLs) + enable email
  sending. Full steps in `supabase/functions/README.md`. Then run the one-time
  end-to-end + manager-guard verification there. **Not yet live-tested** (RLS +
  deploy needed).
  - ⬜ **Auth → URL Configuration (as of 2026-07-06):** Redirect URLs added;
    **Site URL is still `http://localhost:3000` (left for testing).** The invite
    function passes `redirectTo` explicitly, so Vercel-sent invites still point at
    `epos-dash.vercel.app` — but **before sending invites to real clients, switch
    Site URL to `https://epos-dash.vercel.app`** so any email flow that falls back
    to Site URL doesn't hand a client a localhost link. Also ensure
    `http://localhost:3000/**` is in Redirect URLs while testing locally.

---

## 6. Environment & deploy

- ✅ `.env` has `VITE_SUPABASE_URL` + `VITE_SUPABASE_ANON_KEY`.
- ✅ **Vercel env vars set** (`VITE_SUPABASE_URL` + `VITE_SUPABASE_ANON_KEY`,
  Production + Preview) — confirmed present.
- ✅ **DEPLOYED TO PRODUCTION 2026-07-06** — `vercel --prod` from the linked
  `neurochainaiteams-projects/epos-dash` project → https://epos-dash.vercel.app
  now runs the latest code (set-password page, invites, users.invite permission,
  status-capitalize + waste-target fixes). Verified: `/` and `/set-password`
  return 200; live bundle contains the new-feature strings. (Was 14 days stale
  before.) Deploy again anytime with `vercel --prod` from the project folder.
- ✅ **Invite Edge Function deployed** (`supabase functions deploy invite-user`
  via `SUPABASE_ACCESS_TOKEN` in `.env.local`; no Docker/browser-login needed —
  deploys over the API). Smoke-tested: manager JWT → 400 validation (auth +
  permission + validation all fire, no email sent).
- ✅ **Supabase Auth config set** (Management API): `site_url` =
  `https://epos-dash.vercel.app`; redirect allow-list already had
  `…/set-password`, `…/**`, `http://localhost:3000/**`.
- ✅ Service-role key stays server-side (Edge Function + local scripts only); the
  front-end uses only the anon/publishable key.
- ✅ **Custom SMTP (Option B) — LIVE 2026-07-06.** Resend + verified domain
  **`neurochainai.co.uk`** (sender `info@neurochainai.co.uk`; DNS on Cloudflare,
  registered at GoDaddy). Applied via `supabase/apply_smtp.mjs`: Custom SMTP on,
  rate limit 2/hr → 100/hr, branded invite template installed. **Verified
  end-to-end** — direct Resend send returned 200 and a real Supabase
  `inviteUserByEmail` dispatched a branded invite from the domain
  (`supabase/test_invite.mjs`). Root-cause note: the domain is neurochain**ai**
  .co.uk (with "ai"), not neurochain.co.uk — the earlier bounce was a wrong-domain
  sender. Remaining polish only: confirm the branded template renders nicely in
  the inbox; raise Resend sending volume if needed before high-volume onboarding.
  **Tooling (for reference — one command, gated only on provider creds):** `supabase/apply_smtp.mjs` enables Custom SMTP + raises the rate limit
  (2/hr → 100/hr) + installs the branded invite template
  (`supabase/email_templates/invite.html`) via the Management API in a single run
  (uses the `sbp_` token in `.env.local`; no dashboard clicking). **NOTE:**
  Supabase blocks email-template edits on the free tier while using the built-in
  sender, so the branded template only lands once SMTP is on — both apply
  together. **⬜ Needs from you (can't be scripted):** sign up for Resend/Postmark,
  verify a sending domain (SPF/DKIM DNS records), then run the command in
  `supabase/functions/README.md` (Option B) with the provider's SMTP
  host/port/user/pass + a sender email on the verified domain. Built-in email
  (Option A) works now for testing (2/hr, may hit spam).

---

## 7. Post-migration code swaps (quick reference)

| After applying | Change |
|---|---|
| 0002 | `AppContext` `userPerms`: localStorage → `user_permission_overrides` |
| 0003 | `AppContext` `setUserRoleOverride`: real `profiles` UPDATE (drop local override) |
| 0004 | `src/lib/weeklyRecs.js`: localStorage → `db.fetchWeeklyRecs/saveWeeklyRecs` |

---

_Last updated: 2026-07-01. Add new items here as features are built against
localStorage or migrations are written._
