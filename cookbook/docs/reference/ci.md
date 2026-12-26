# CI / deploy — every gate, in full

Moved out of `CLAUDE.md` unchanged on 2026-12-08 (owner decision: short index plus reference docs, the same split Cross-Household- and 4-Weeks-to-Open- made on Dec 1–2). `CLAUDE.md` keeps the rules and a one-line summary; this is the full detail. `tools/check-docs.js` reads this file for the claims it pins.

## CI / deploy

`.github/workflows/pages.yml` has **two jobs** (split by audit C-16 — before
that the whole thing ran on `push: main` only, so a pull request got no checks
at all and the gates first fired on the merge commit, one step too late to stop
anything reaching production):

- **`verify`** — runs on **pull requests and on `main`**. Twenty-five gates, all
  blocking:
  1. `node --check` over every tracked `*.js` (syntax gate — **all JS must pass**).
  2. `tools/validate-recipes.js` — recipe-data shape (Pillar A).
  3. `tools/check-docs.js` — docs match the code: recipe/collection/category
     counts, file-size claims, and structural claims (e.g. tab bar, screen
     count, SW strategy) across `CLAUDE.md`, `README.txt`, `ROADMAP.md`, and
     the Quick Tour pages (audit C-11).
  4. `tools/check-tour-coverage.js --check` — the cookbook's first mechanized
     Documentation currency check (VOC/VOA Kaizen audit, initiative C-I4).
     `features.js`'s `MC_FEATURES` array names every real screen/capability;
     the gate fails if any entry has zero mention in the tour's real text —
     **`quick-tour.html` + `quick-tour-data.js`**, since the slides moved into
     the latter when `quick-tour-full.html` started rendering them too. The
     rule is about the tour's prose, not the file holding it; reading only the
     page would have failed on every feature the moment the text moved. Deliberately checks the *tour* only, not
     `quick-tour-overview.html` (the Executive Summary) — both pages stay
     hand-authored on purpose (see `features.js`'s own header for why
     forcing either into a generic array-driven renderer risks repeating
     roadmap `F6`'s reversal in the sibling workout app). Proven to fail on
     a planted missing-feature entry before landing. That page's own factual
     accuracy — not coverage, truth — is gate 16b (`test-executive-summary.js`)
     below, added as a re-audit follow-up once the deliberate coverage gap
     here turned out to mean *no* gate read the page at all.
  5. `tools/test-mc-bridge.js` + `tools/test-mc-sync-merge.js` — cross-app read
     layer and sync-merge logic (roadmap B5, audit C-02).
  5b. `tools/test-mc-setlog.js` — **removals actually propagate** (re-audit
     critical gap #01). `stringSet` is a pure union, so the three set-shaped
     stores carried additions across devices and silently discarded
     REMOVALS: un-checking a grocery row, un-favouriting a recipe and
     removing a pantry staple all came back on the next pull, permanently,
     because each device preferred its own copy every time. This gate pins
     `mc-setlog.js`'s per-item `{on,ts}` register **end to end through
     `mc-sync.js`'s real `reconcileSetStores()`** against a fake
     `localStorage`, not just its pure helpers — including that a second
     reconcile is a no-op (a store needlessly rewritten would be re-uploaded
     every cycle) and that a missing or corrupt log is inert rather than
     destructive. Proven to fail on four planted regressions before landing:
     a bare-tombstone log with no `on:1` record (breaks remove-then-re-add —
     3 assertions), `applyRemovals()` made inert (5), reconciliation moved
     after `push()` (1), and a reconcile that rewrites an unchanged store (2).
  6. `tools/test-mc-timers.js` — the kitchen timer store (CI initiative 1). Runs
     the real module against a **controllable clock**, so the property the whole
     design rests on — a timer is an absolute instant and therefore survives
     suspension — is asserted directly rather than waited out.
  7. `tools/test-mc-data.js` — the split data layer (CI initiative 5). Its
     round-trip check is the important one: index + shards must reconstruct
     every authored field of every recipe. It caught real data loss while being
     written — `subsection` (236 recipes) had been dropped from the index, and
     nothing else would have noticed until a collection's sub-tabs came up
     empty. The generator's field list is a **deny-list** now for that reason.
  8. `tools/build-data.js --check` — the generated index and shards are current
     (and no orphaned shard is left behind).
  9. `tools/test-mc-units.js` — the ingredient unit/density/aisle model (CI
     initiative 2). Its corpus-wide fragmentation count is a **ratchet, not a
     fixed assertion**: measured at 179 of 854 ingredient identities (was 208
     before this file existed; the current ceiling is `RATCHET_CEILING` in
     the test, 171 since #182 read package sizes like
     "(16-oz) bag" as weights) and allowed to fall freely as `DENSITY` grows,
     but never to rise — a new recipe introducing a unit this file can't
     reconcile should fail review, not disappear into a grocery row silently.
  10. `tools/test-mc-search.js` — search ranking + a performance budget (CI
     initiative 4). Pins the two documented failure cases directly ("chicken
     broccoli" and "chiken" each returned zero results from the old scan) and
     a real regression this file's own suite caught while being written: a
     4-character fuzz floor let "pork" match "York" at one edit — the floor
     is 5 now. The perf assertions exist because the first working version of
     mc-search.js measured ~35–50ms/query (Levenshtein per recipe × field ×
     word) before being restructured to resolve fuzzy matches once per query
     token against a corpus-wide vocabulary instead.
  11. `tools/test-mc-import.js` — the recipe capture parser (roadmap Phase C).
      Shipped with PR #146 but never actually wired into this workflow until
      now — a real gap this same change closed alongside adding gate 12
      below, caught while adding a third new test file to the same area.
      **Re-audit critical gap #05** added two cases pinning `fiberContent`
      extraction: present (extracted into `macros.fiber_g` alongside the
      other four fields) and absent (honestly `null`, not `0` or dropped
      from the object) — proven to fail on a planted regression (the
      extraction line stubbed to always return `null`) before landing.
  12. `tools/test-mc-pantry.js` + `tools/test-mc-grocery.js` — the pantry-
      quantity comparison engine and the per-row `need` field that feeds it
      (roadmap: "Real Pantry Inventory," first UI slice). `test-mc-pantry.js`
      shipped with PR #149, also never wired in until now.
  13. `tools/test-mc-scale.js` + `tools/test-mc-timeline.js` — the flagship
      roadmap's remaining two engines: bi-directional macro/ingredient
      scaling (`mc-scale.js`'s `solveScaleForTarget()`, §2.4) and the
      multi-dish cook timeline's critical-path math (`mc-timeline.js`'s
      `computeTimeline()`, §2.3). Both pure functions, both pinned against
      hand-computed expected results the same way `test-mc-pantry.js` pins
      `mc-pantry.js` above.
  14. `tools/test-scaling-format.js` — the serving-scaling quantity formatter,
      swept over the real corpus (318 recipes × servings 1–12, ~15k scaled
      ingredient lines). Pins the end-to-end audit finding that
      `prettyNumber()`'s `if (frac < 0.06) return String(whole)` rendered a
      **nonzero** scaled amount as `"0"` whenever there was no whole part —
      25 ingredient lines across 12 recipes, all of them batch-yield desserts
      or single-tier recipes being scaled *down* ("1/2 tsp Vanilla bean paste"
      at 1 serving of a 24-serving cheesecake became "0 tsp"), rendered in the
      mise-en-place list and **read aloud verbatim** by Cooking Mode's
      `speakIngredients()`. Also asserts the second property the fix depends
      on — a scaled amount stays parseable by `mc-grocery.js`'s own
      `parseQty()`, which is why the replacement is a small decimal and not
      "a pinch" — and that `cookbook.js`'s and `user-recipes.js`'s
      **duplicated** copies of `prettyNumber`/`smallAmount` still agree, so a
      one-sided fix fails review. Proven to fail against the pre-fix tree
      before landing (5 assertions, all 25 lines named).
      **Extended by re-audit gap #02** to cover ranged amounts, which the
      original corpus sweep structurally could not see (it gates on
      `parseQtyNumber` returning a number — a range returns null, which is
      exactly why `"2-3 cloves garlic"` stayed `"2-3"` at every serving count
      for a year while every other line on the page scaled). Adds a second
      sweep over the corpus's 18 authored range lines (193 renders), the
      `"8-inch"`/`"4-inch"` guard that keeps mis-keyed pan dimensions out of
      the range path, and a real **source-text** drift assertion on
      `scaleQuantity` — the pre-existing drift check only compared
      `prettyNumber`, so a one-sided range fix passed it. Proven against four
      planted regressions: the pre-fix pass-through (8 fail), a one-sided fix
      with `user-recipes.js` left alone (2), the separator regressed to a bare
      hyphen (6), and the both-sides-numeric guard weakened so `"8-inch"`
      scales (2).
  15. `tools/test-mc-photos.js` — the photo library's pure id/legacy-value
      helpers (re-audit critical gap #04: base64 recipe-cover and cook-log
      photos in localStorage, capped at 24/12 items purely because that
      store is the wrong primitive for binary blobs, moved into a new
      IndexedDB-backed `mc-photos.js` — see that file's row above). Pins
      `coverId()`/`cookId()`'s id scheme and `isLegacyPhotoValue()`'s
      length-floor detection (proven against a planted floor-value
      regression before landing). The IndexedDB-dependent half — migration,
      the warm-cache read path, the write API — can't run under Node and is
      proven by `tools/smoke-test.js` instead.
  16. `tools/test-quick-tour.js` — **does the Quick Tour tell the truth?**
      Gate 4 above asks the opposite question (is every feature *mentioned*),
      and a mention is not a fact: a content review of the tour found **five
      shipped copy errors at once**, every one invisible to every gate then in
      place. Two of them told a cook to tap a Home card that doesn't exist
      ("📖 Recipes … or 🍽️ Categories" — the module is **Browse**, and
      Categories was merged into it; "📊 Macro Tracker" — the Tracker is the
      second button in the *bottom bar*). One stated that every recipe is
      authored at 2 and 4 servings, true of 162 of 318. One used two retired
      feature names ("Smart Week", "Time Check") that now survive only in code
      comments. One named a button "Search food database" whose real label is
      "Search foods & recipes" — undersellng it, since that control searches
      the cook's own cookbook first.
      The enforceable property is that **every UI label the tour says to tap
      must exist where the tour says to look.** A plain source-wide substring
      check is *not* enough and this file proves it rather than assuming it:
      restoring the two worst errors sailed straight through one, because
      "Recipes", "Categories" and "Macro Tracker" all occur somewhere in the
      source. So a step saying "from Home" is checked against the Home tap
      targets **derived from the code that builds them** — `homeModule()`
      titles, `index.html`'s tab bar, the top bar's `aria-label`s, and the
      planner hero — which is what catches those two. Also asserts the
      serving-ladder claim, the retired names, and that every "Try it now"
      link resolves to a real, *live* recipe/collection/screen. All five
      original errors were re-introduced one at a time and confirmed to fail
      this gate before it landed.
  16b. `tools/test-executive-summary.js` — **does the Executive Summary tell
      the truth?** Gate 16 covers the tour; this covers `quick-tour-overview.html`,
      which had **zero** CI coverage until now — the re-audit's own last open
      item. Deliberately does not reverse the decision to keep that page
      hand-authored (see `features.js`'s header again): it checks real,
      specific claims — the recipe-count and serving-scaling chips, the Home
      module list (and that Tracker is correctly excluded from it — the same
      error shape gate 16 found twice), the bottom tab bar, the dish-type
      list against `CATEGORY_ORDER`, every shown collection card's status
      against the real `COLLECTIONS` entry (not requiring the page to list
      every live collection — it never claims to), the serving-ladder claim,
      retired feature names, the tracker search button's label, and the
      footer CTA links — against the app's own source and data. Proven to
      fail on eight planted regressions before landing.
  17. `tools/test-fetch-recipe-source.js` — **the first CI coverage of any
      server-side code in this repo** (end-to-end audit, anomaly A-04). The
      edge function is the app's only server code and its largest abuse
      surface, and nothing checked it for a year — `CLAUDE.md` said so and the
      function's own header said so, neither of which is a test. 73 assertions
      over the real private-range tables (both IPv4 and IPv6, including
      `::ffff:127.0.0.1` — loopback wearing a v6 costume), `validateUrl`'s
      scheme/port/credential rejections, `hostIsSafe`'s fail-closed paths
      (unresolvable host, and a host answering with one public *and* one
      private record — the DNS-rebinding shape), the CORS allow-list's
      lookalike-domain rejections, and `safeFetchHtml`'s manual redirect loop.
      That last one is the point: **a public URL that 302s onto
      `169.254.169.254` must be blocked, and the metadata address must never
      be fetched at all.** Runs under Node, not Deno — so it lifts the guards
      out of the file's own text and strips the TypeScript annotations by a
      list of exact, *counted* replacements, meaning a source edit that moves
      an annotation fails this gate loudly instead of silently testing a stale
      copy. It deliberately does not ask the function to `export` anything:
      that would make the committed file differ from the deployed one. Proven
      to fail on two planted regressions before landing — dropping the
      `169.254.0.0/16` check (9 assertions fail), and hoisting the host check
      out of the redirect loop so hops stop being re-validated (4 fail,
      including the two asserting the metadata address was never fetched).
  18. `tools/test-sw-strategy.js` — service-worker stale-while-revalidate (LS-4).
  19. `tools/test-mc-export.js` — backup format round trip + legacy files (C-01).
  19b. `tools/test-main-guard.js` — runs `tools/main-guard.sh` (the logic
      `main-guard.yml` calls) against a stub `gh`. Added after false alarm #184:
      merging PR #180 put seven commits on main and GitHub's commit-to-PR index
      answered `[]` for one of them at push time, so the one-look guard opened an
      issue. The guard now counts every commit of the pushed head's PR as covered
      and retries a PR-less lookup before opening anything. The old inline logic
      fails 3 of its 10 assertions, including the #184 case.
  19c. `tools/test-gated-sw.js` — `live-qa.yml`'s "live site is the gated
      build" check (C-S3-007) pipes the live `sw.js` through
      `tools/gated-sw.js`. Added after false alarm #202: the check grepped for
      `CACHE_NAME = '...'`, but the deploy minifies `sw.js` to
      `CACHE_NAME="mc-cookbook-ci-N"`, so every gated deploy read as the legacy
      branch build. The test reads both spellings, refuses the committed and
      market names, and fails if the workflow step goes back to its own grep.
  20. `tools/check-write-paths.js` — no `localStorage.setItem()` call is left
      inside an empty `catch (e) {}` anywhere in the app's real source (the
      "runtime invisibles" audit, 2026-08-31). Audit C-12 built the right
      mechanism (`writeStore()` / `onWriteFail` hooks) and wired it into two
      stores; this gate exists because four more genuinely silent write paths
      — a hand-typed recipe, a logged tracker entry, a plan-add, a check-off —
      had shipped since, each with the exact same empty-catch shape, and
      nothing noticed for a year. It's a **ratchet**, same shape as
      `test-mc-units.js`'s fragmentation count: `ALLOWED_SILENT` is the
      complete, reasoned list of today's deliberate exceptions (device-local
      preferences like `:cookfont`/`:owner`, the `mc_device_id` random id, the
      food-search cache, the one-time legacy tracker-key migration) and may
      only shrink — a new empty-catch `setItem()` that isn't on it fails
      review instead of silently shipping.
  21. `tools/test-manifest.js` — PWA manifest + icon correctness, pure file and
      byte reads, no browser (same audit). Catches what a real device install
      is otherwise the only way to notice: `apple-touch-icon` pointing at an
      SVG (iOS ignores it and falls back to a screenshot of the page as the
      icon), a missing `maskable` icon or ≥512px raster (Android adaptive-icon
      letterboxing), a missing manifest `id` (a future `start_url` change would
      orphan every existing install), and a page missing its light/dark
      `theme-color` meta pair. Verifies a PNG is a **real** PNG via its 8-byte
      signature and actual `IHDR` dimensions, not just a plausible filename.
  21a. `tools/test-mc-plan.js` — the week and calendar rules, run in four time
      zones (New York, Los Angeles, UTC, Auckland), because a UTC day is only
      wrong in some of them.
  21b. `tools/test-mc-rehearsal.js <baseUrl>` — a made-up cook's weeks on real
      pages with a stand-in cloud (`tools/fake-cloud.js`): evening logging,
      Monday, midnight, midweek and weekend drafts, swaps, protein left, the
      grocery list, two phones, no signal, a half-typed recipe, and a plan from
      the version before. Run in the smoke-test step.
  22. `tools/smoke-test.js` — the one gate that opens a real page in a real
      browser and clicks something, rather than reasoning about source text or
      running a module in a vm sandbox (shipped 2026-08-02, closing the CI gap
      this file used to describe as standing). Playwright is installed ad hoc
      for this single step — `npm init -y && npm install --no-save
      playwright@^1 && npx playwright install --with-deps chromium` — so the
      repo's real, committed footprint stays npm-free; the checkout (and
      whatever `npm init` writes to it) is discarded when the job ends. Same
      pattern Cross-Household- already uses for its own Playwright-driven
      tests. Extended by the "runtime invisibles" audit with three more
      scenarios: an SW update's reload is deferred while Cooking Mode is
      active and applies the moment it ends (dispatching a synthetic
      `controllerchange` on the real, already-active `navigator.serviceWorker`
      rather than installing a second SW version — this is what caught a real
      ordering bug in `exitCook()`: the `?cook=1` URL param was being stripped
      *after* the event that can trigger a synchronous reload, so the deferred
      reload would have landed right back in Cooking Mode); `overscroll-behavior`
      actually lands on `body` and `.cook-body` (pull-to-refresh containment);
      and a shard that fails to load (a fresh, isolated browser context with
      the shard's own network request blocked, so a warm SW cache from earlier
      scenarios can't quietly make it a no-op) shows the honest error and
      recovers on a manual reload — automatic recovery the instant connectivity
      returns is a documented, separate follow-up, not yet built.
      **Re-audit critical gap #03** added a self-verifying pantry-disclosure
      scenario — see this file's own row above for what it covers and the
      accessibility mistake it caught while being written. **Re-audit
      critical gap #04** extended the existing photo-resolution-chain
      scenario to prove the base64→IndexedDB migration end to end: a fresh,
      isolated browser context (needed because the shared `page`'s
      migration flag would already be set from earlier scenarios' own
      visits — seeding the legacy photo via `addInitScript` guarded on that
      same flag, so it stops reseeding after the first real migration)
      confirms the legacy string is actually stripped from localStorage and
      the record actually lands in IndexedDB, that a brand-new cover write
      never touches localStorage at all, that a cook-log photo attach/
      remove round-trips and cleans up its objectURL, and that a backup
      export no longer contains base64 image data. Caught a real regression
      while being written: `renderPhotoWidget()`'s "add a photo" eyebrow
      button could be decided before `mc-photos.js`'s IndexedDB cache
      warmed, and nothing repainted just that widget once it did —
      `refreshPhotoWidget()` (`cookbook.js`) is the fix, same narrow-scope
      reasoning as `renderHero()` itself. **Re-audit critical gap #05**
      added a fiber/net-carbs scenario: since nothing in the real 318-recipe
      corpus authors `fiber_g`, the only way to exercise the whole chain for
      real is to hand-type a recipe through `mc-recipe-form.js`'s new Fiber
      field and follow that number through the recipe page's macro card,
      the "Log to tracker" sheet, and the tracker's own Nutrition Facts
      sheet for the entry logging creates — 18 assertions, proven to fail
      (isolated to exactly the macro-card checks) against a planted
      regression before landing.
  23. `tools/check-a11y.mjs` — the cookbook's first accessibility gate (VOC/VOA
      Kaizen audit wave 8, initiative C-I1), ported from Cross-Household-'s own
      `check-a11y.mjs` but touch-targets-only — the source audit's own "Method &
      limits" section explicitly warns that a sandbox with webfonts blocked at
      the browser level shouldn't be used to baseline contrast, so that half of
      the pattern is deferred to a follow-up that can baseline it from a real
      CI run. Touch targets are unaffected (explicit CSS px, not font metrics).
      A raw `getBoundingClientRect()` would be the wrong measurement here:
      cookbook.css's Phase 3 pass already gives several controls a real 44px+
      hit area via an invisible, centered `::before` with the *visible* box left
      smaller on purpose, so this script measures `max(own box, ::before's
      rendered box)` instead of hand-maintaining a per-selector exemption list.
      It's a **ratchet, not zero-tolerance** (same shape as `test-mc-units.js`'s
      fragmentation count): the fleet-wide audit found real under-floor controls
      on nearly every shell screen, and fixing all of them is out of wave 8's
      scope — `KNOWN_FAILURES` records that count and the gate only fails on a
      *new* regression. Proven against the pre-wave-6 tree before landing (88
      failures, over the ceiling) and the post-wave-6 tree (84, at the ceiling)
      per the wave's own instruction to prove the gate has teeth first.
      **Overlay pass (issue #175).** The routes are measured at rest and none
      opens a sheet, so Live QA kept finding overlay defects this gate could
      not see (#168, #173). A second pass opens Add Recipe, Paste a link, Plan
      my week, the pantry amount editor and the cook timeline at 390 and 320,
      and counts under-floor controls and controls past the screen's right
      edge, per control class (Plan my week's grid is random, so per-label
      counts would move). Its own ratchet, `OVERLAY_KNOWN`: 46 on the tree
      before #173's fix (it names that Unit field, 118/188px off screen), 44 on
      main, 32 once `.picker-close` got its 44px floor, and **24** once the
      recipe-form fields got a 44px `min-height` (under CI's fonts four of
      them measured 43px, so the first CI run counted 40). It has fallen
      since; the current value is `OVERLAY_KNOWN` in the file itself.
      An overlay that won't open counts as a failure.
      **Ratcheted 84 → 62** by the end-to-end audit's A-05 pass (lower
      since; read `KNOWN_FAILURES` in the file for today's ceiling), and its new
      `qt-dot` exemption was itself proven to have teeth: stripping the dots'
      floor takes the count to 76, over the ceiling, rather than being hidden
      by the exemption.
      **The owner's standard, 48 / 8 / 13 (Cookbook design pass, CK1–CK5,
      `docs/design-roadmap.md`).** The floor rose from 44px to **48px**
      (`FLOOR`), and two passes were added with their own ratchets: controls
      **under 8px apart** (`GAP`, `SPACING_KNOWN`; the segments of one bar are
      exempt through `SPACING_EXEMPT`, and a fixed or sticky bar is measured
      against itself) and text **under 13px** (`TEXT_FLOOR`, `TEXT_KNOWN`,
      one finding per route, class and size). Text inputs are measured by
      height only. Seeded at CK1 at 95 targets, 65 overlay, 19 spacing and
      94 text findings; every ceiling is 0 after CK5.
  24. `tools/build-sw.py --check` — precache list is current.
  25. Shared-module drift vs the 4-Weeks-to-Open- canonical copies (LS-1).
  26. `tools/check-auth-parity.js` (#181, owner decision 2026-12-09) — runs in
      the same step, against the workout app's `mc-supabase.js` and
      `mc-account.js` from main. The whole files can't match (each holds its
      own app's data calls, stores and sheet sections), so it compares the
      sign-in functions' source with whole-line comments set aside:
      `loadSDK`, `currentUser`, `signInPassword`, `sendCode`, `verifyCode`,
      `signOut`, and the account sheet's password and email-code flow, plus
      the Supabase URL/key and the code timings. Measured on the Cookbook's
      main before the port: 16 of 21 differ. Two pieces stay local on
      purpose: `onSignedIn()` (this app repaints its Home account buttons,
      the workout app its avatar) and the pending-code key
      (`mc-cookbook:authCodePending`). Fix a difference in 4-Weeks-to-Open-
      first, then copy it here. Since fleet audit FLEET-F2-006 it also
      compares `mergeMacros()` in `mc-sync.js` (downloaded the same way) and
      requires both apps to sync `mc_macros_v1` with the `macros` strategy:
      it is the one store both apps write, and each repo's
      `test-mc-sync-merge.js` tests only its own copy.
- **`deploy`** — `needs: verify`, and gated to `main` by
  `github.event_name != 'pull_request' && github.ref == 'refs/heads/main'`, so
  nothing ever deploys from a PR branch. Regenerates the SW with
  `--version ci-<run>`, minifies the published JavaScript with
  `tools/minify-deploy.js` (#171, owner approval 2026-12-09; terser 5.36.0 in a
  scratch prefix, `toplevel: false` and kept function names because classic
  scripts share one scope; `supabase-vendor.js` is copied as is) and publishes
  the repo root to GitHub Pages. The repository itself is never minified. The
  smoke-test step in `verify` runs `tools/smoke-test.js` a second time against
  a minified copy of the tree, so what deploys is code a gate drove. Measured
  when it landed: Home's scripts 374 → 247 KB gzipped.

Before pushing, run the same gates locally:

```bash
for f in $(git ls-files '*.js'); do node --check "$f" || echo "FAIL $f"; done
node tools/validate-recipes.js
node tools/check-docs.js
node tools/check-tour-coverage.js --check
node tools/test-mc-bridge.js && node tools/test-mc-sync-merge.js
node tools/test-mc-setlog.js
node tools/test-mc-plan.js
node tools/test-kitchen-timer-push.js
node tools/test-mc-timers.js && node tools/test-mc-data.js
node tools/test-mc-units.js
node tools/test-mc-search.js
node tools/test-mc-import.js
node tools/test-mc-pantry.js && node tools/test-mc-grocery.js
node tools/test-mc-scale.js && node tools/test-mc-timeline.js
node tools/test-scaling-format.js
node tools/test-mc-photos.js
node tools/test-quick-tour.js
node tools/test-executive-summary.js
node tools/test-fetch-recipe-source.js
node tools/test-sw-strategy.js && node tools/test-mc-export.js
node tools/test-main-guard.js && node tools/test-gated-sw.js
node tools/check-write-paths.js && node tools/test-manifest.js
python3 tools/build-sw.py --check && node tools/build-data.js --check
```

Also run `tools/smoke-test.js` (Playwright, needs a local server — `python3 -m
http.server 8765 &` then `node tools/smoke-test.js`) before pushing anything
that touches load order, Cooking Mode, or the timers, and `tools/check-a11y.mjs`
(Playwright, starts its own server — no `http.server` needed) before pushing
anything that touches a touch target's size or position; both are blocking CI
gates now too, but they're faster to catch locally.

