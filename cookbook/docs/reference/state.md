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
- `mc-cookbook:mealplan` — the This Week planner `{ meals: [...] }`. Each meal is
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
- `mc-cookbook:mealplan:history` — saved/archived week blocks.
- `mc-cookbook:mealplan:custom` — ad-hoc (non-recipe) planner line items.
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
- `mc-cookbook:tourSeen` — `"1"` once the Quick Tour banner is taken or closed.
- `mc-cookbook:authCodePending` — `{email, t}` while an email sign-in code is on
  its way (#181), so reopening the app after checking email goes straight back
  to the code box. Cleared on sign-in, on "Different email", and after an
  hour. **Device-local:** sign-in bookkeeping, never synced or exported. The
  workout app keeps its own (`mc_auth_code_pending`).
- `mc-cookbook:owner` — `"1"` when owner mode is unlocked (`?owner=1`, or five
  taps on the "Mike's" eyebrow). Gates the Mike's Favorites editing toolbar.
- `mc-cookbook:mikesFavorites:draft` — owner-mode local draft of
  `MIKES_FAVORITES` before it's copied out and committed. Owner-only.
- `mc-cookbook:lastScreen` — `sessionStorage`, not localStorage: the shell
  screen to return to from `recipe.html`/`collection.html`'s Home button.
- `mc-cookbook:cookfont` — Cooking Mode font-size preference (`cookbook.js`).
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

