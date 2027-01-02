# Client-side state (localStorage) — every store, in full

Moved out of `CLAUDE.md` unchanged on 2026-12-08 (owner decision: short index plus reference docs, the same split Cross-Household- and 4-Weeks-to-Open- made on Dec 1–2). `CLAUDE.md` keeps the rules and a one-line summary; this is the full detail. `tools/check-docs.js` reads this file for the claims it pins.

## Client-side state (localStorage)

All persistence is `localStorage`, namespaced `mc-cookbook:`. **Sets are
serialized with `Array.from()`** before `JSON.stringify` (a Set does not
JSON-serialize directly — this was a real bug; keep the pattern).

- `mc-cookbook:favorites` — JSON array of favorited `recipe_id`s. Hearts on
  home/collection/recipe all read/write this one key; exposed as `window.MCFav`.
  Synced via `mc-sync.js` (`stringSet` union) when signed in — added by audit
  C-02, which found it had never been in the whitelist. **Removals propagate
  via `mc-cookbook:setlog`** (below) as of the re-audit — union alone could not
  carry an un-favourite, so it came back on the next pull.
- `mc-cookbook:pantry` — JSON array of lowercased staple names; suppresses
  grocery rows and feeds the Recipes screen's "cook what you have" filter.
  Also synced as of C-02; removals via `:setlog` as of the re-audit.
- `mc-cookbook:setlog` — `{ "<kind>:<id>": { on: 0|1, ts } }`, the per-item
  add/remove state for the three **set-shaped** stores (`fav` → `:favorites`,
  `pan` → `:pantry`, `gro` → `:mealplan:grocery`). A sparse companion to all
  three, not a change to any of their shapes — see `mc-setlog.js`'s row above
  for why `on:1` is load-bearing and why it is written by diffing at `save()`.
  Synced via `mapByTs` (per-key last-write-wins, reused unchanged);
  `mc-sync.js`'s `reconcileSetStores()` subtracts it from the three unions
  after every pull, before `push()`, so the removal travels outward instead of
  only being applied locally. Entries past 90 days are pruned.
  **Fleet audit C-S3-002 (2026-12-12)** adds five record kinds (a sixth, `mh` for `:mealplan:macrohistory`, came 2026-12-25) to the same log:
  `meal` (`:mealplan` meals by `uid`), `cus` (`:mealplan:custom` by `uid`),
  `urc` (`:userrecipes` by `recipe_id`), `his` (`:mealplan:history` by
  `savedAt`) and `ck` (`:cooked`, `<recipe_id>|<at>`). These are written by
  `mc-sync.js` itself at push time (`noteRecordRemovals()`), comparing the
  server's last copy with this device's, so every screen that edits those
  stores is covered; `reconcileRecordStores()` applies them after each pull.
  An edit to a recipe that keeps its `recipe_id` still does not converge
  (`arrayByRecipeId` keeps the first copy); that is not a removal.
- `mc-cookbook-consume-marks` — `{ "<consumed key>": "<hash>" }`, device-local,
  never synced and outside the `mc-cookbook:` prefix so no backup carries it
  (fleet audit FLEET-F2-001). `mc-sync.js` pulls `mc_workout_log_v1` and
  `mc_activity` read-only from MC Training, which runs on the same origin and
  so writes the very same keys. A pull writes one only when it is absent, or
  when it still holds exactly what this app's last pull wrote (this hash).
  Otherwise MC Training wrote it after us, and it is left alone: overwriting it
  lost workouts that MC Training had not pushed yet.
- `mc-cookbook:pantryqty` — `{ [pantryKey]: {qty, unit, ts} }`, an optional
  quantity per staple (roadmap: "Real Pantry Inventory"). A separate, sparse
  companion to `:pantry` above, not a change to that store's shape — a
  staple with no entry here is unaffected in every existing code path.
  Synced via `mapByTs` (per-key last-write-wins). Wired into the This Week
  planner's grocery list — see `mc-pantry.js`'s row for the comparison
  engine it feeds and `cookbook-home.js`'s row for the UI.
- `mc-cookbook:mealplan` — the This Week planner
  `{ meals: [...], startedAt, weekOf }`. `weekOf` is the Monday the plan is for
  (`mc-plan.js`, 2026-12-25); a plan saved before it existed is dated from its
  own timestamps by `MCPlan.weekOf()`. On the Monday after, `rollover()` files
  it in `:history` and starts an empty one. Each meal is
  `{uid, id, serving, day, slot, completed, completedAt}` plus, since roadmap B1,
  a denormalized `{title, icon, macros}` snapshot from `mealSnapshot(id, serving)`
  — added by every meal-creation path (`addMeal`, `commitSmartWeek`, the
  plan-history "Reuse" flow) so `mc-bridge.js` can render a meal on the workout
  side, which never loads `recipes-data.js`. `macro_profiles` are per single
  serving and constant across tiers, so the snapshot never goes stale. Also
  `mts` — a mutation timestamp written by `stampMeal()` on creation and on
  every in-place edit (completion toggle, `updateMeal`, `swapMeal`), so
  `mc-sync.js`'s `mergeMealsByUid()` can tell which device's copy of a meal is
  the newer one. Absent on meals written before it existed, which merge exactly
  as they always did — see the `mc-sync.js` row above.
- `mc-cookbook:mealplan:grocery` — checked grocery merge-keys for the plan.
  Un-checking propagates across devices via `:setlog` as of the re-audit.
- `mc-cookbook:mealplan:history` — saved/archived week blocks, 12 at most. A
  week the rollover filed carries `weekOf` and `auto: true`, and a `savedAt`
  worked out from the week, so two phones file one entry; those go first when
  the list is full.
- `mc-cookbook:mealplan:custom` — ad-hoc (non-recipe) planner line items.
- `mc-cookbook-sync-base` — `{ u, ids: { <kind>: [id] } }`, device-local, never
  synced, outside the prefix so no backup carries it, and dropped on a restore.
  The record ids the account last held, so `mc-sync.js` can tell a removal made
  before the app was closed from a record another phone added.
- `mc-cookbook:mealplan:macrohistory` — macro history feeding Smart Week's
  Macro Smart Generator and cook-log awareness.
- `mc_macros_v1` — the macro tracker's whole state (goals, logged food/hour,
  week data); owned by `tracker-store.js`, exposed indirectly via
  `window.MCTracker`. **Not namespaced `mc-cookbook:`** — this is deliberately
  the same key the workout app (`4-Weeks-to-Open-`) uses for its Nutrition
  tab, so `mc-sync.js` can reconcile one trainee's tracker data across both
  apps when they're signed in. Signed out, it's still local-only, same as
  before. A one-time migration in `tracker-store.js` moves any data left
  under the old `mc-cookbook:tracker:v1` key the first time it loads
  post-upgrade.
  `gone` holds `{ entry id, or 'f:' + favorite key: when it was removed }`, so
  a removal reaches the other phone; `mergeMacros()` keeps it a year. Both apps
  write it.
- `mc-cookbook:userrecipes` — JSON array of full user-authored recipe objects
  (`user-recipes.js`), merged into `window.RECIPES`/`COLLECTIONS` at load.
- `mc-cookbook:cooked` — `{ [recipe_id]: [{ at, photo }] }` cook log, written by
  `logCookEntry()` (recipe detail page + the planner's "Mark Completed"); feeds
  the streak, Smart Week's repeat-avoidance, and the weekly recap's
  planned-vs-cooked stat. Synced via `mc-sync.js` when signed in. **`photo` is
  a boolean now, not the photo (re-audit gap #04):** it used to be a full
  base64 JPEG string, which meant every cook-log photo's bytes were pushed to
  Supabase on every sync despite `mc-sync.js`'s own comment claiming they
  were device-local — untrue of the code as shipped. `photo: true` is now
  just an "a photo exists in `mc-photos.js`'s IndexedDB library for this
  entry" marker; every existing truthy check on `e.photo` (`photoFor()`'s
  cook-log fallback, the cook-log gallery) keeps working unchanged on `true`
  exactly as it did on a real string. A legacy entry with the raw base64
  still in it migrates to this shape the first time `mc-photos.js` boots.
- `mc-cookbook:<recipe_id>:s<serving>:<kind>` — recipe-detail check-off state
  (groceries/steps), keyed by recipe **and** serving count so each count keeps
  an independent checklist.

**The rest of the namespace (audit C-12).** Eleven stores were live in the code
and absent from this list. They're small, but "undocumented" is how a store
ends up outside the sync whitelist and the backup by accident — which is
exactly what happened to favorites (C-02). Full inventory, so the next audit
starts from a true list:

- `mc-cookbook:photos` — **re-audit gap #04 emptied this out.** Was
  `{ [recipe_id]: dataURL }`, one cover photo per recipe, capped at
  `MAX_RECIPE_PHOTOS` (24, oldest evicted, added by C-12) purely because
  localStorage's shared origin quota couldn't hold more. The photo bytes
  themselves now live in IndexedDB (`mc-photos.js`, database
  `mc-cookbook-photos`) with no item cap; this key stays only as the landing
  spot a legacy backup's raw base64 briefly reappears in before
  `runMigration()` moves it and strips the string back out — on a normally-
  migrated device it's `{}`. **Not synced** (image data doesn't belong in a
  jsonb row — unchanged); no longer in the backup file at all going forward,
  since there's nothing left in it to export (a restored OLD backup still
  gets every photo it was made with — see `mc-export.js`'s row).
- `mc-cookbook:photosMigratedV1` — `"1"` once `mc-photos.js`'s one-time
  legacy-photo migration has run on this device (re-audit gap #04). Gates
  the ordinary boot-time migration only; `mc-export.js`'s restore path calls
  `MCPhotos.runMigration()` unconditionally regardless of this flag, since a
  restored old backup can reintroduce legacy data after this flag is already
  set.
- `mc-cookbook:timers` — `{ v: 1, timers: [{ id, recipeId, recipeTitle,
  stepNumber, label, seconds, endsAt, pausedLeft, alerted }] }`, the kitchen
  timers (`mc-timers.js`). **`endsAt` is an absolute epoch instant, not a
  remaining count** — that's the whole design: remaining time is derived from
  `Date.now()` on every read, so nothing decrements and nothing can drift under
  background throttling or a locked screen. `pausedLeft` holds the frozen
  remainder while paused (and `endsAt` is null); `alerted` stops a single expiry
  from pinging on every tick. Capped at `MAX_TIMERS` (8), evicting a finished
  timer before a running one so a cook mid-recipe never loses a live countdown.
  **Not synced** — see the `mc-sync.js` row above.
- `mc-cookbook:timerpush` — `{ on, key, armed: { timerId: endsAt } }`, this
  phone's timer alerts (`mc-timer-push.js`): the cook's answer, the push key the
  subscription was made with, and which timers the server holds. Device-local
  and never in a backup: a push address belongs to one phone.
- `mc-cookbook:timecheck` — `{ scopeKey, days, ts }`, the Time Check quiz's
  per-day time buckets. Synced via `mc-sync.js` (`replaceByTs` — whole-object
  last-write-wins, since the per-day buckets aren't a list to union) as of
  2026-08-02; this was the one store C-02 flagged as blocked on a real gap
  (no timestamp to order two conflicting writes), not a deliberate exclusion.
- `mc-cookbook:pantry` — see above; synced as of C-02.
- `mc-cookbook:lastBackupAt` — ISO timestamp of the last manual export. Feeds
  the Home card's "Last backup: …" line and the stale-backup nudge. **A bare
  string, not JSON** — this is one of the stores that made the old backup
  format's parse/stringify round trip corrupt data (C-01).
- `mc-cookbook:mealplan:autodraft-dismissed` — ms timestamp; ~7-day cooldown on
  the Home auto-draft offer. Cleared when a real plan is built.
- `mc-cookbook:mealplan:recap-dismissed` — the week key of the dismissed weekly
  recap card. Also a bare string, not JSON.
- `mc-cookbook:tourSeen` — `"1"` once the Quick Tour banner is taken or closed, or the tour itself is finished or skipped (`quick-tour.html` writes the same key; its old `mc-cookbook:tour-done` had no reader, fleet audit C-TOUR-001/006).
- `mc-cookbook:authCodePending` — `{email, t}` while an email sign-in code is on
  its way (#181), so reopening the app after checking email goes straight back
  to the code box. Cleared on sign-in, on "Different email", and after an
  hour. **Device-local:** sign-in bookkeeping, never synced or exported. The
  workout app keeps its own (`mc_auth_code_pending`).
- `mc-cookbook:owner` — `"1"` when owner mode is unlocked (`?owner=1`, or five
  taps on the "Mike's" eyebrow). Gates the Mike's Favorites editing toolbar.
  **Device-local:** not exported, and a restore neither sets nor clears it
  (`mc-export.js` `isDeviceOnly()`, fleet audit C-DATA-003); a backup used to
  switch owner mode on wherever it was restored.
- `mc-cookbook:mikesFavorites:draft` — owner-mode local draft of
  `MIKES_FAVORITES` before it's copied out and committed. Owner-only.
- `mc-cookbook:lastScreen` — `sessionStorage`, not localStorage: the shell
  screen to return to from `recipe.html`/`collection.html`'s Home button.
- `mc-cookbook:tourStep` — `sessionStorage`: the Quick Tour step this tab
  is on, so a reload resumes there; finishing or skipping clears it
  (`quick-tour.html`, fleet audit C-TOUR-002).
- `mc-cookbook:cookfont` — Cooking Mode font-size preference (`cookbook.js`).
- `mc-cookbook:countermode` — `"1"`/`"0"`, Cooking Mode's high-contrast
  counter toggle (`cookbook.js`). A per-device preference: not synced. It is
  in the backup, which restores it with the rest of this app's settings.
- `mc-cookbook:timeline` — the Multi-Dish Cook Timeline's dishes and target
  time (`mc-timeline.js`), so closing the app mid-cook restores it. Not
  synced: a cook in progress belongs to the phone in the kitchen. In the backup.
- `mc-cookbook:__diag` — Device Check's write-and-read storage probe
  (`diagnostics.html`), removed straight after. Device-local and never in a
  backup (`isDeviceOnly()`).
- `mc-cookbook:tour-done` — retired (fleet audit C-TOUR-001/006); nothing
  writes or reads it. A device that still holds it keeps it out of backups.

Keys this app uses outside its own prefix, so never in its backup (fleet audit
C-DATA-005 / C-S3-005 found them undocumented):

- `mc_macros_v1` — the tracker, shared with MC Training on purpose (see the
  `mc-sync.js` row). The one non-prefixed key this app does back up.
- `mc_workout_log_v1`, `mc_activity` — MC Training's, read here and pulled
  read-only by `mc-sync.js` (see `mc-cookbook-consume-marks` above).
- `mc_device_id` — a random id `mc-sync.js` tags this device's pushes with.
  Shared with MC Training on the same origin; device-local.
- `mc_foodapi_cache_v1` — `tracker-foodapi.js`'s cache of food lookups.
  Regenerable from the network; device-local.
- `mc_sync_reloaded` — `sessionStorage`: set by `mc-sync.js` so a pull that
  changed data reloads the page once, not in a loop; cleared on sign-out.
- `sb-<project-ref>-auth-token` — the Supabase SDK's own session. Never synced
  or exported; signing out clears it.
- `mc-cookbook:tracker:v1` — **legacy.** One-time migration source for
  `mc_macros_v1`; `tracker-store.js` reads it once and moves the data. Slated
  for removal (audit C-14) — shipped 2026-07-08, safe to delete
  `migrateOldKey()`/`OLD_KEY` on or after 2027-01-08 (see `tracker-store.js`'s
  header comment for the reasoning).

**Writes go through `writeStore()` in `cookbook-home.js`.** Each store used to
carry its own `try { setItem } catch (e) {}`; fourteen of them swallowed
`QuotaExceededError` in silence, so a full quota looked like favorites and meal
plans just not saving. Swallowing is still correct — a full disk shouldn't
throw a cook out of a recipe — but `writeStore()` now surfaces one toast per
session so the failure is at least visible. Keep new writes on that helper.

Favorites re-render across tabs by listening to the `storage` event.

