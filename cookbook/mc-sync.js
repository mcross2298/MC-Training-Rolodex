/* ==========================================================================
   mc-sync.js  —  cross-device sync of the signed-in user's cookbook data
   --------------------------------------------------------------------------
   Trimmed port of 4-Weeks-to-Open-'s mc-sync.js, same mechanism: mirrors a
   whitelist of localStorage stores to the shared Supabase table
     user_sync(user_id, store_key, data jsonb, updated_at, device_id)
   keyed by (user_id, store_key), RLS-isolated per user. A trainee signed in
   here is the same identity as in the workout app, so mc_macros_v1 (the
   tracker) reconciles across both apps instead of living in two places that
   never talk to each other. Phase 1.3 adds the cookbook's own meal-plan,
   macro-history, and user-recipe stores — no workout-app equivalent, so
   these keep their existing mc-cookbook: namespaced keys; only the sync
   mechanism is new. Phase 2.6 adds the cook log (mc-cookbook:cooked) — it
   feeds the weekly planned-vs-cooked adherence stat, so it needs to survive
   a device switch same as everything else adherence is computed from.

   Runs ONLY when a Supabase user is signed in (MC_SB.currentUser()). When
   nobody is signed in, the app stays exactly as it was — local only — and
   this module is a no-op, same as today.

   Cycle: on load → pull (merge server into local) → push (upload changed
   stores). Also pushes on tab-hide / pagehide and on a periodic timer.
   ========================================================================== */
(function () {
  "use strict";
  // Roadmap B5 — Node-side hook so CI can regression-test the real
  // sync-conflict merge functions (same convention as 4-Weeks-to-Open-'s
  // mc-sync.js and mc-suggest.js), instead of a duplicated inline copy that
  // could silently drift from the real logic. Placed before the early-return
  // guards below on purpose: the merge functions are `function` declarations
  // further down this same closure, so they're hoisted and already defined
  // at this point regardless of whether MC_SB ends up configured — see
  // tools/test-mc-sync-merge.js.
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      mergeMacros: function () { return mergeMacros.apply(null, arguments); },
      mergeArrayByField: function () { return mergeArrayByField.apply(null, arguments); },
      mergePlan: function () { return mergePlan.apply(null, arguments); },
      mergeMealsByUid: function () { return mergeMealsByUid.apply(null, arguments); },
      mergeStringSet: function () { return mergeStringSet.apply(null, arguments); },
      mergeHistoryBySavedAt: function () { return mergeHistoryBySavedAt.apply(null, arguments); },
      mergeCookedByRecipe: function () { return mergeCookedByRecipe.apply(null, arguments); },
      mergeReplaceByTs: function () { return mergeReplaceByTs.apply(null, arguments); },
      mergeMapByTs: function () { return mergeMapByTs.apply(null, arguments); },
      reconcileSetStores: function () { return reconcileSetStores.apply(null, arguments); },
      // Fleet audit C-S3-002
      RECORD_KINDS: RECORD_KINDS_FN(),
      recordIds: function () { return recordIds.apply(null, arguments); },
      inferRemovals: function () { return inferRemovals.apply(null, arguments); },
      applyRecordRemovals: function () { return applyRecordRemovals.apply(null, arguments); },
      // Fleet audit FLEET-F2-001
      consumeWriteAllowed: function () { return consumeWriteAllowed.apply(null, arguments); },
      hashStr: function () { return hashStr.apply(null, arguments); },
      sameData: function () { return sameData.apply(null, arguments); },
      // C2 regression coverage (tools/test-mc-sync-merge.js): pull/push and
      // the snapshot/blocked bookkeeping close over `client`/`user`, which
      // only exist once the MC_SB.configured guard below passes — so unlike
      // the merge fns above, these are only usable from a sandbox that
      // supplies a working fake MC_SB + Supabase client, not the
      // `MC_SB: null` short-circuit the pure merge-function tests use.
      pull: function () { return pull(); },
      push: function () { return push(); },
      _snapshot: function () { return snapshot; },
      _blocked: function () { return blocked; }
    };
  }
  if (window.__mcSync) return;
  window.__mcSync = true;
  if (!window.MC_SB || !MC_SB.configured) return;

  var TABLE = 'user_sync';
  // store_key -> merge strategy.
  var STORES = {
    'mc_macros_v1':                     'macros',
    'mc-cookbook:mealplan':             'plan',
    'mc-cookbook:mealplan:grocery':     'stringSet',
    'mc-cookbook:mealplan:history':     'historyBySavedAt',
    'mc-cookbook:mealplan:custom':      'arrayByUid',
    'mc-cookbook:mealplan:macrohistory': 'arrayByUid',
    'mc-cookbook:userrecipes':          'arrayByRecipeId',
    'mc-cookbook:cooked':               'cookedByRecipe',
    // Audit C-02. Both are JSON arrays of ids written via Array.from(Set),
    // so union is the correct resolution and 'stringSet' — already proven on
    // :mealplan:grocery — applies unchanged. Favorites in particular were the
    // sharpest gap: three screens write them, the storage event wires live
    // cross-tab updates for them, and Home advertises "☁️ Backed up" while
    // they never left the device.
    'mc-cookbook:favorites':            'stringSet',
    'mc-cookbook:pantry':               'stringSet',
    // { scopeKey, days, ts } — days maps a weekday to one bucket string
    // ("quick"/"standard"/"none"), so there is no meaningful per-day union:
    // two devices disagreeing on Monday's bucket isn't two facts to combine,
    // it's one cook re-answering the quiz. Whole-object replace-by-ts (the
    // same rule mergeMacros already uses for its scalar profile/goals half)
    // is the only strategy that makes sense for this shape.
    'mc-cookbook:timecheck':            'replaceByTs',
    // { [pantryKey]: {qty, unit, ts} } — a flat map, not a single scalar
    // object like :timecheck, so whole-object replaceByTs is the wrong
    // shape here: two devices updating DIFFERENT staples' quantities at
    // the same time would have one device's edit silently discard the
    // other's. Per-key replace-by-ts (mapByTs, below) resolves each
    // ingredient's amount independently instead.
    'mc-cookbook:pantryqty':            'mapByTs',
    // { "<kind>:<id>": {on,ts} } — per-item add/remove states for the three
    // set stores above (favorites, pantry, grocery check-offs), written by
    // mc-setlog.js. Re-audit critical gap #01: 'stringSet' is a pure union,
    // so it carries additions and silently discards REMOVALS — un-checking a
    // grocery row, un-favouriting a recipe and removing a pantry staple all
    // came back on the next pull from a second device. This log makes each
    // item an ordinary last-write-wins register, which is exactly what
    // 'mapByTs' already resolves (per key, newest ts wins) — no new merge
    // function, and reconcileSetStores() below subtracts the result from the
    // three unions after every pull. The arrays themselves are unchanged on
    // disk, so every existing reader of them is untouched.
    'mc-cookbook:setlog':               'mapByTs'
  };
  // Deliberately NOT synced, so the omissions read as decisions:
  //   :photos          user-attached recipe images as data URLs — image data
  //                    has no business in a jsonb row, and the cook-log photos
  //                    it sits alongside are already device-local by design.
  //   :lastBackupAt · :lastScreen · :tourSeen · :cookfont · :owner ·
  //   :mealplan:autodraft-dismissed · :mealplan:recap-dismissed ·
  //   :mikesFavorites:draft · per-recipe :s<n>:<kind> check-offs
  //                    device- or session-local preferences and ephemera.
  //                    Syncing them would push one phone's UI state onto
  //                    another, which is a regression, not a feature.
  // Roadmap B0 (cookbook↔workout bridge) — stores this app CONSUMES read-only
  // from 4-Weeks-to-Open- via the shared user_sync table. PULLED into local
  // localStorage (so mc-bridge.js can read today's workout + the training
  // recap) but NEVER pushed: this app is not their writer, and
  // one-writer-per-store is what keeps the widened whitelist conflict-free.
  // Merge is 'replace' — the owning app (workout) is authoritative. Macro
  // targets aren't here: they live in mc_macros_v1.goals, already shared above.
  var CONSUME = {
    'mc_activity':        'replace',
    'mc_workout_log_v1':  'replace'
  };
  var PUSH_MS = 30000, PULL_MS = 60000;

  var client = null, user = null;
  var snapshot = {};            // store_key -> JSON string last in sync with server
  // store_key -> true when a pulled merge failed to write locally (a full
  // quota). push() must never upload the un-merged local value over what
  // the server already has for that key — see writeVal()/pullKey() below.
  var blocked = {};
  // store_key -> the row's updated_at when this device last read or wrote it.
  var stamps = {};
  var pulledChange = false;
  var status = { lastPush: 0, lastPull: 0, signedIn: false };

  function pendingCount() {
    var n = 0;
    Object.keys(STORES).forEach(function (key) {
      var cur = readRaw(key);
      if (cur != null && cur !== snapshot[key]) n++;
    });
    return n;
  }

  function readRaw(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  // Fleet audit FLEET-F2-001: MC Training runs on this same origin, so its
  // localStorage IS this app's localStorage. A 'replace' pull used to write
  // the server copy over a workout MC Training had logged but not pushed yet
  // (offline at the gym, or inside its 30 s push window), and MC Training then
  // saw local == server and lost it. A consumer pull now writes only when the
  // key is absent, or when what is there is exactly what this app's own last
  // consumer pull wrote. Its hash is kept under a key outside the
  // 'mc-cookbook:' prefix, so a backup never carries it to another device.
  var CONSUME_MARKS_KEY = 'mc-cookbook-consume-marks';
  function hashStr(str) {
    var h = 5381; str = String(str);
    for (var i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) | 0;
    return 'h' + (h >>> 0).toString(36) + ':' + str.length;
  }
  function consumeWriteAllowed(localRaw, mark, ownerPresent) {
    if (localRaw == null) return true;
    if (mark) return mark === hashStr(localRaw);
    return !ownerPresent;
  }
  // MC Training's own stores: any of them means the owning app runs here.
  function consumeOwnerPresent() {
    return ['mc_setlog_v1', 'mc_prefs_v1', 'mc_active_prog', 'mc_program_progress_v1']
      .some(function (k) { return readRaw(k) != null; });
  }
  // The same content, whatever order its keys are in: Postgres jsonb does not
  // keep key order, so comparing text called every pulled store a change.
  function canon(v) {
    if (Array.isArray(v)) return v.map(canon);
    if (!v || typeof v !== 'object') return v;
    var o = {}; Object.keys(v).sort().forEach(function (k) { o[k] = canon(v[k]); }); return o;
  }
  function sameData(a, b) {
    return a === b || (a != null && b != null && JSON.stringify(canon(parse(a))) === JSON.stringify(canon(parse(b))));
  }
  function parse(s) { try { return JSON.parse(s); } catch (e) { return null; } }
  function writeVal(k, v) {
    try { localStorage.setItem(k, JSON.stringify(v)); return true; }
    catch (e) { return false; }
  }

  function deviceId() {
    try {
      var d = localStorage.getItem('mc_device_id');
      if (!d) { d = Math.random().toString(36).slice(2) + Date.now().toString(36); localStorage.setItem('mc_device_id', d); }
      return d;
    } catch (e) { return 'dev'; }
  }
  var DEVICE = deviceId();

  // macros: { ts, profile, goals, days:{ "date":{entries:[{id,ts,...}]} } }.
  // Scalar parts (profile + goals) resolve by the top-level ts (last edit wins);
  // each day's entries union by id, and within an id the greater entry.ts wins.
  function mergeMacros(local, remote) {
    local = local || {}; remote = remote || {};
    var lts = local.ts || 0, rts = remote.ts || 0;
    var newer = rts > lts ? remote : local;
    var out = { v: 1, ts: Math.max(lts, rts), profile: newer.profile, goals: newer.goals, days: {} };
    var gone = {}, yearAgo = Date.now() - 365 * 864e5;
    [local.gone, remote.gone].forEach(function (g) {
      for (var k in (g && typeof g === 'object' ? g : {})) if (g[k] > yearAgo && g[k] > (gone[k] || 0)) gone[k] = g[k];
    });
    if (Object.keys(gone).length) out.gone = gone;
    var favs = [], favAt = {};
    [local.favorites, remote.favorites].forEach(function (list) {
      (Array.isArray(list) ? list : []).forEach(function (f) {
        if (!f) return;
        var k = 'f:' + (f.code ? 'c:' + f.code : 'n:' + String(f.name).toLowerCase());
        if (gone[k] && gone[k] >= (f.ts || 0)) return;
        if (favAt[k] == null) { favAt[k] = favs.length; favs.push(f); }
        else if ((f.ts || 0) > (favs[favAt[k]].ts || 0)) favs[favAt[k]] = f;
      });
    });
    if (local.favorites || remote.favorites) out.favorites = favs;
    var ld = local.days || {}, rd = remote.days || {}, dates = {}, d;
    for (d in ld) dates[d] = 1;
    for (d in rd) dates[d] = 1;
    for (d in dates) {
      var le = (ld[d] && ld[d].entries) || [], re = (rd[d] && rd[d].entries) || [];
      var seen = {}, list = [];
      le.concat(re).forEach(function (e) {
        var id = e && e.id;
        if (id == null) { list.push(e); return; }
        if (gone[id] && gone[id] >= (e.ts || 0)) return;
        if (seen[id] == null) { seen[id] = list.length; list.push(e); }
        else if ((e.ts || 0) > (list[seen[id]].ts || 0)) list[seen[id]] = e;
      });
      out.days[d] = { entries: list };
    }
    return out;
  }

  // Generic union-by-field array merge: append-only stores with no in-place
  // edit path (or where an edit losing to a stale copy on true cross-device
  // conflict is an acceptable v1 tradeoff — same one mc-sync.js documents
  // for macros' sibling stores upstream). First occurrence of a given id wins.
  function mergeArrayByField(local, remote, field) {
    local = Array.isArray(local) ? local : [];
    remote = Array.isArray(remote) ? remote : [];
    var seen = {}, out = [];
    local.concat(remote).forEach(function (e) {
      // Fleet audit C-DATA-004: a null or scalar entry is dropped, never
      // carried into the merged store where every reader would trip on it.
      if (!e || typeof e !== 'object') return;
      var id = e[field];
      if (id == null) { out.push(e); return; }
      if (!seen[id]) { seen[id] = 1; out.push(e); }
    });
    return out;
  }

  // mealplan: { meals: [ {uid,...} ] } — merge the meals array by uid.
  // mealplan meals are NOT append-only — `completed`/`completedAt`, `serving`
  // and (via swapMeal) `id` are all edited in place after creation. Under
  // mergeArrayByField's "first occurrence of a uid wins" rule that made the
  // store non-convergent: local always beat remote, so marking Tuesday's
  // dinner cooked on the phone never reached the laptop, and each device kept
  // its own version of the same meal indefinitely. cookbook-home.js now
  // stamps `mts` (mutation timestamp) on every meal it creates or edits, and
  // the newer stamp wins here — the same per-entry tiebreak mergeMacros()
  // already uses for logged food entries.
  //
  // Backward compatible on purpose: a meal written before `mts` existed has
  // none, and two entries that both lack one fall back to local-first,
  // byte-for-byte the old behavior. A stamped entry beats an unstamped one,
  // since only one side has any information about when it last changed.
  function mergeMealsByUid(local, remote) {
    local = Array.isArray(local) ? local : [];
    remote = Array.isArray(remote) ? remote : [];
    var at = {}, out = [];
    local.concat(remote).forEach(function (e) {
      var uid = e && e.uid;
      if (uid == null) { out.push(e); return; }
      if (at[uid] == null) { at[uid] = out.length; out.push(e); return; }
      var kept = out[at[uid]];
      var km = kept && kept.mts, em = e && e.mts;
      if (em == null) return;                       // no claim to be newer
      if (km == null || em > km) out[at[uid]] = e;  // newer edit wins
    });
    return out;
  }

  // A plan is for one week (mc-plan.js). Two phones on the same week union
  // their meals. On different weeks the later one stands whole: mixing them
  // would put last Monday's dinner back on next Monday. pull() files the other.
  function weekOfPlan(p) {
    var P = typeof window !== 'undefined' && window.MCPlan;
    if (!p || !Array.isArray(p.meals) || !p.meals.length) return null;
    return P ? P.weekOf(p) : p.weekOf || null;
  }
  function mergePlan(local, remote) {
    local = local || {}; remote = remote || {};
    // A phone still on the older app sends no weekOf; the dated copy knows.
    var lw = weekOfPlan(local), rw = weekOfPlan(remote);
    if (lw && rw && lw !== rw && local.weekOf && remote.weekOf) return lw > rw ? local : remote;
    var out = { meals: mergeMealsByUid(local.meals, remote.meals) };
    var starts = [local.startedAt, remote.startedAt].filter(Boolean).sort();
    if (starts.length) out.startedAt = starts[0];
    var week = (lw && local.weekOf) || (rw && remote.weekOf) || lw || rw;
    if (week) out.weekOf = week;
    return out;
  }

  // grocery / favorites / pantry: [ "id", ... ] — plain string array,
  // union+dedupe. Union is correct for ADDITIONS and cannot express a
  // REMOVAL, which is why all three of these stores are reconciled against
  // mc-setlog.js right after the pull (see reconcileSetStores below). Keep
  // this function a pure union — the removal half deliberately lives outside
  // it, so the array stores keep their on-disk shape and every existing
  // reader of them stays untouched.
  function mergeStringSet(local, remote) {
    local = Array.isArray(local) ? local : [];
    remote = Array.isArray(remote) ? remote : [];
    var seen = {}, out = [];
    local.concat(remote).forEach(function (k) {
      if (k == null || seen[k]) return;
      seen[k] = 1; out.push(k);
    });
    return out;
  }

  // saved week blocks: [ {savedAt,label,meals} ] — archival snapshots, never
  // edited in place once saved, so union by savedAt is exact.
  // The exception is a week two phones each filed on Monday: one entry, with
  // the meals and ticks of both.
  function mergeHistoryBySavedAt(local, remote) {
    var other = {};
    (Array.isArray(remote) ? remote : []).forEach(function (w) { if (w && w.auto) other[w.savedAt] = w; });
    return mergeArrayByField(local, remote, 'savedAt').map(function (w) {
      var o = w.auto && other[w.savedAt];
      if (!o || o === w) return w;
      var out = {}; for (var k in w) out[k] = w[k];
      out.meals = mergeMealsByUid(w.meals, o.meals);
      out.grocery = mergeStringSet(w.grocery, o.grocery);
      return out;
    });
  }

  // cook log: { [recipe_id]: [{at,photo}] } — a dict of per-recipe arrays.
  // Legacy entries may be bare ISO strings rather than {at,photo} objects
  // (cookbook-home.js's own readers already handle this defensively); union
  // each recipe's entries by `at`, their only real identity, after
  // normalizing both shapes to the same object form.
  function normalizeCookedEntry(e) {
    return typeof e === 'string' ? { at: e, photo: null } : e;
  }
  // One planned dinner logged on two phones is one cook: keep the entry with a
  // photo, else the first.
  function onePerMeal(list) {
    var best = {};
    list.forEach(function (e) {
      if (!e.meal) return;
      var b = best[e.meal];
      if (!b || (!!e.photo !== !!b.photo ? e.photo : e.at < b.at)) best[e.meal] = e;
    });
    return list.filter(function (e) { return !e.meal || best[e.meal] === e; });
  }
  function mergeCookedByRecipe(local, remote) {
    local = local || {}; remote = remote || {};
    var out = {}, ids = {}, id;
    for (id in local) ids[id] = 1;
    for (id in remote) ids[id] = 1;
    for (id in ids) {
      var l = (Array.isArray(local[id]) ? local[id] : []).map(normalizeCookedEntry);
      var r = (Array.isArray(remote[id]) ? remote[id] : []).map(normalizeCookedEntry);
      out[id] = onePerMeal(mergeArrayByField(l, r, 'at'));
    }
    return out;
  }

  // Whole-object last-write-wins by top-level ts. For a store that's a flat
  // scalar map (no id-keyed list to union field-by-field), this is the only
  // honest merge — see mc-cookbook:timecheck's STORES comment above. A
  // missing ts (pre-migration data) defaults to 0, so any ts'd write wins
  // over it, same as the rest of this file treats an absent value as oldest.
  function mergeReplaceByTs(local, remote) {
    local = local || {}; remote = remote || {};
    return (remote.ts || 0) >= (local.ts || 0) ? remote : local;
  }

  // Per-key last-write-wins on a flat map of {qty, unit, ts} entries — the
  // same rule mergeReplaceByTs applies to a whole object, applied instead
  // to each key independently so two devices editing different staples at
  // once don't clobber each other. A key present on only one side survives
  // as-is (nothing to compare it against). Known, accepted limitation on
  // :pantryqty specifically: a DELETION (a cook clearing a quantity back to
  // unquantified) doesn't propagate as a removal, only additions/updates
  // merge. (This comment used to point at :pantry's 'stringSet' strategy as
  // sharing the limitation. It no longer does — the three set stores route
  // their removals through :setlog, which is itself a mapByTs map whose
  // entries encode on/off as a VALUE rather than by presence, so nothing
  // there ever needs deleting. Fixing :pantryqty the same way is real work,
  // not a follow-on: it would need an equivalent "cleared" state.)
  function mergeMapByTs(local, remote) {
    local = local || {}; remote = remote || {};
    var out = {}, keys = {}, k;
    for (k in local) keys[k] = 1;
    for (k in remote) keys[k] = 1;
    for (k in keys) {
      var l = local[k], r = remote[k];
      if (l == null) { out[k] = r; continue; }
      if (r == null) { out[k] = l; continue; }
      out[k] = (r.ts || 0) >= (l.ts || 0) ? r : l;
    }
    return out;
  }

  function mergeStore(strategy, local, remote) {
    if (strategy === 'macros') return mergeMacros(local, remote);
    if (strategy === 'replaceByTs') return mergeReplaceByTs(local, remote);
    if (strategy === 'mapByTs') return mergeMapByTs(local, remote);
    if (strategy === 'plan') return mergePlan(local, remote);
    if (strategy === 'stringSet') return mergeStringSet(local, remote);
    if (strategy === 'historyBySavedAt') return mergeHistoryBySavedAt(local, remote);
    if (strategy === 'cookedByRecipe') return mergeCookedByRecipe(local, remote);
    if (strategy === 'arrayByUid') return mergeArrayByField(local, remote, 'uid');
    if (strategy === 'arrayByRecipeId') return mergeArrayByField(local, remote, 'recipe_id');
    if (strategy === 'replace') return remote != null ? remote : local; // consumer store: owner is authoritative
    return remote != null ? remote : local;
  }

  // ---- sync cycle ----------------------------------------------------------
  function pull() {
    try { noteRecordRemovals(); } catch (e) {}   // before the merge can put a removed entry back
    return client.from(TABLE).select('store_key, data, updated_at').eq('user_id', user.id)
      .then(function (r) {
        if (r.error) throw r.error;
        var remoteByKey = {};
        stamps = {};
        (r.data || []).forEach(function (row) { remoteByKey[row.store_key] = row.data; stamps[row.store_key] = row.updated_at || null; });
        // Owned stores (STORES) are pulled+merged and later pushed; consumed
        // stores (CONSUME) are pulled read-only and never pushed (push() below
        // only ever iterates STORES). Both kinds now have real rendered
        // surfaces (roadmap B2's training-aware Smart Week / Home nudge read
        // the pulled CONSUME data), so a change in either arms the one-shot
        // reload — a fresh sign-in shouldn't need a manual navigation to show
        // cross-app data that just arrived.
        function pullConsumeKey(key) {
          var remote = remoteByKey[key];
          if (remote == null) return;
          var before = readRaw(key);
          var marks = parse(readRaw(CONSUME_MARKS_KEY)) || {};
          if (!consumeWriteAllowed(before, marks[key], consumeOwnerPresent())) return;
          if (!writeVal(key, remote)) return;
          marks[key] = hashStr(readRaw(key));
          try { localStorage.setItem(CONSUME_MARKS_KEY, JSON.stringify(marks)); } catch (e) {}
          if (!sameData(readRaw(key), before)) pulledChange = true;
        }
        function pullKey(key, strategy) {
          if (strategy === 'replace') { pullConsumeKey(key); return; }
          var local = parse(readRaw(key));
          var remote = remoteByKey[key];
          var before = readRaw(key);
          if (remote != null) {
            if (strategy === 'plan') fileOlderWeek(local, remote);
            if (writeVal(key, mergeStore(strategy, local, remote))) {
              snapshot[key] = JSON.stringify(remote);
              blocked[key] = false;
            } else {
              // The merge never reached disk (full quota). Leaving snapshot
              // alone — instead of advancing it to the remote value, as if
              // the write had landed — and marking the key blocked stops
              // push() below from later uploading the STALE, un-merged
              // local value over what the server already has: that upload
              // is what used to silently clobber a good remote merge.
              blocked[key] = true;
            }
          } else {
            snapshot[key] = null;
          }
          if (!sameData(readRaw(key), before)) pulledChange = true;
        }
        Object.keys(STORES).forEach(function (key) { pullKey(key, STORES[key]); });
        Object.keys(CONSUME).forEach(function (key) { pullKey(key, CONSUME[key]); });
        // Runs AFTER every store has landed, because it reads two of them at
        // once: the freshly merged :setlog and the freshly merged union it
        // applies to. Doing it inside pullKey would depend on key order.
        // It also has to run before push() — the whole point is that the
        // reconciled array is what this device uploads next, so the removal
        // travels outward instead of only being applied locally.
        if (reconcileSetStores()) pulledChange = true;
        if (reconcileRecordStores()) pulledChange = true;
        saveBase();
        status.lastPull = Date.now();
      });
  }

  // mergePlan() kept the later of two weeks; the other goes to Past weeks, in
  // the store the same pull merges next.
  function fileOlderWeek(local, remote) {
    var P = window.MCPlan, lw = weekOfPlan(local), rw = weekOfPlan(remote);
    if (!P || !lw || !rw || lw === rw || !local.weekOf || !remote.weekOf) return;
    P.fileWeek(lw < rw ? local : remote, lw < rw ? lw : rw, [], P.defaultLabel);
  }

  // ---- removals for the record stores (fleet audit C-S3-002) ----------------
  // The meal plan, custom shopping items, your recipes, saved weeks and the
  // cook log merge as unions, so an entry deleted on one device came back from
  // any other that still held it ("Plan my week" doubled the week on both).
  // Each removal is now a { on:0, ts } entry in mc-cookbook:setlog — the same
  // last-write-wins register mc-setlog.js keeps for the three set stores —
  // keyed "<kind>:<id>". It is written HERE, at push time, by comparing what
  // the server last held (snapshot) with what this device now holds, so every
  // screen that edits these stores is covered without a hook of its own.
  // A hoisted function, so the Node export above can read it.
  function RECORD_KINDS_FN() {
    return {
      meal: { store: 'mc-cookbook:mealplan',         list: function (v) { return v && Array.isArray(v.meals) ? v.meals : null; }, field: 'uid',
              put: function (v, arr) { var o = {}; for (var k in v) o[k] = v[k]; o.meals = arr; return o; } },
      cus:  { store: 'mc-cookbook:mealplan:custom',  field: 'uid' },
      urc:  { store: 'mc-cookbook:userrecipes',      field: 'recipe_id' },
      his:  { store: 'mc-cookbook:mealplan:history', field: 'savedAt' },
      mh:   { store: 'mc-cookbook:mealplan:macrohistory', field: 'uid' },
      ck:   { store: 'mc-cookbook:cooked', cooked: true }
    };
  }
  var RECORD_KINDS = RECORD_KINDS_FN();
  // The ids a store value holds, as strings.
  function recordIds(kind, v) {
    var K = RECORD_KINDS_FN()[kind], out = [];
    if (K.cooked) {
      if (!v || typeof v !== 'object' || Array.isArray(v)) return out;
      Object.keys(v).forEach(function (rid) {
        (Array.isArray(v[rid]) ? v[rid] : []).forEach(function (e) {
          var at = typeof e === 'string' ? e : (e && e.at);
          if (at) out.push(rid + '|' + at);
        });
      });
      return out;
    }
    var arr = K.list ? K.list(v) : (Array.isArray(v) ? v : null);
    (arr || []).forEach(function (e) { if (e && e[K.field] != null) out.push(String(e[K.field])); });
    return out;
  }
  // Log edits for one store: an id the server held that this device no
  // longer has was removed here; an id this device holds that the log says
  // is off was added back here (the removal had been applied at the last
  // pull, so it can only be here again by a new edit).
  // prevIds stands in for prevVal when only the ids were kept (loadBase below).
  function inferRemovals(kind, prevVal, curVal, log, now, prevIds) {
    var edits = {}, cur = {}, i, ids;
    ids = recordIds(kind, curVal);
    for (i = 0; i < ids.length; i++) cur[ids[i]] = 1;
    (prevIds || recordIds(kind, prevVal)).forEach(function (id) {
      var k = kind + ':' + id, e = log && log[k];
      if (!cur[id] && !(e && e.on === 0)) edits[k] = { on: 0, ts: now };
    });
    ids.forEach(function (id) {
      var k = kind + ':' + id, e = log && log[k];
      if (e && e.on === 0) edits[k] = { on: 1, ts: now };
    });
    return edits;
  }
  // The store value with every entry the log says is off taken out. Returns
  // the same object when nothing is removed.
  function applyRecordRemovals(log, kind, v) {
    var K = RECORD_KINDS_FN()[kind];
    function off(id) { var e = log && log[kind + ':' + id]; return !!(e && e.on === 0); }
    if (K.cooked) {
      if (!v || typeof v !== 'object' || Array.isArray(v)) return v;
      var changed = false, out = {};
      Object.keys(v).forEach(function (rid) {
        var list = Array.isArray(v[rid]) ? v[rid] : [];
        var kept = list.filter(function (e) { var at = typeof e === 'string' ? e : (e && e.at); return !(at && off(rid + '|' + at)); });
        if (kept.length !== list.length) changed = true;
        out[rid] = kept;
      });
      return changed ? out : v;
    }
    var arr = K.list ? K.list(v) : (Array.isArray(v) ? v : null);
    if (!arr) return v;
    var kept2 = arr.filter(function (e) { return !(e && e[K.field] != null && off(String(e[K.field]))); });
    if (kept2.length === arr.length) return v;
    return K.put ? K.put(v, kept2) : kept2;
  }
  var SETLOG_KEY = 'mc-cookbook:setlog';
  var RECORD_PRUNE_MS = 90 * 86400000;   // mc-setlog.js's PRUNE_DAYS
  // What the server last held, by id, kept across page loads. `snapshot` dies
  // with the page, so a meal removed with no signal in an app then closed left
  // nothing to compare with, and the next pull put it back (value stream audit,
  // December 2026). Outside the 'mc-cookbook:' prefix, so a backup never
  // carries it; mc-export.js drops it on a restore, because what an old backup
  // lacks was not removed.
  var BASE_KEY = 'mc-cookbook-sync-base';
  function loadBase() {
    var b = parse(readRaw(BASE_KEY));
    return b && user && b.u === user.id && b.ids ? b.ids : {};
  }
  function saveBase() {
    var ids = loadBase();
    Object.keys(RECORD_KINDS).forEach(function (kind) {
      var s = snapshot[RECORD_KINDS[kind].store];
      if (s != null) ids[kind] = recordIds(kind, parse(s));
    });
    var v = JSON.stringify({ u: user.id, ids: ids });
    if (v !== readRaw(BASE_KEY)) {
      try { localStorage.setItem(BASE_KEY, v); } catch (e) { return false; }
    }
    return true;
  }
  function noteRecordRemovals() {
    var log = parse(readRaw(SETLOG_KEY));
    if (!log || typeof log !== 'object' || Array.isArray(log)) log = {};
    var now = Date.now(), all = {}, base = loadBase();
    Object.keys(RECORD_KINDS).forEach(function (kind) {
      var key = RECORD_KINDS[kind].store;
      if (blocked[key] || (snapshot[key] == null && !base[kind])) return;   // nothing confirmed on the server yet
      var cur = readRaw(key);
      if (cur == null || cur === snapshot[key] || parse(cur) == null) return;
      var edits = inferRemovals(kind, parse(snapshot[key]), parse(cur), log, now, snapshot[key] == null ? base[kind] : null);
      for (var k in edits) all[k] = edits[k];
    });
    if (!Object.keys(all).length) return;
    for (var k2 in all) log[k2] = all[k2];
    var SL = typeof window !== 'undefined' && window.MCSetLog;
    if (SL && SL.prune) log = SL.prune(log, now);
    else for (var k3 in log) { if (!log[k3] || now - (log[k3].ts || 0) >= RECORD_PRUNE_MS) delete log[k3]; }
    writeVal(SETLOG_KEY, log);
  }
  function reconcileRecordStores() {
    var log = parse(readRaw(SETLOG_KEY));
    if (!log || typeof log !== 'object') return false;
    var changed = false;
    Object.keys(RECORD_KINDS).forEach(function (kind) {
      var key = RECORD_KINDS[kind].store, raw = readRaw(key);
      if (raw == null) return;
      var v = parse(raw), kept = applyRecordRemovals(log, kind, v);
      if (kept === v) return;
      if (writeVal(key, kept)) changed = true;
      else blocked[key] = true;   // same reasoning as reconcileSetStores below
    });
    return changed;
  }

  // Subtract mc-setlog.js's removals from the three union-merged set stores.
  // Returns true if anything actually changed, so pull() can arm its one-shot
  // reload for a page already rendered from the pre-reconcile value.
  //
  // A store whose array this leaves byte-identical is not rewritten at all —
  // an untouched store must not look dirty to push(), and the overwhelmingly
  // common case is that there is nothing to remove.
  function reconcileSetStores() {
    var SL = typeof window !== 'undefined' && window.MCSetLog;
    if (!SL) return false;                       // mc-setlog.js not on this page
    var log = parse(readRaw(SL.KEY));
    if (!log || typeof log !== 'object') return false;
    var changed = false;
    Object.keys(SL.KINDS).forEach(function (kind) {
      var storeKey = SL.KINDS[kind];
      var arr = parse(readRaw(storeKey));
      if (!Array.isArray(arr)) return;
      var kept = SL.applyRemovals(log, kind, arr);
      if (kept.length === arr.length) return;    // nothing removed for this kind
      if (writeVal(storeKey, kept)) {
        changed = true;
      } else {
        // Same reasoning as pullKey's quota path: the reconciled value never
        // reached disk, so the array still on this device is the un-reconciled
        // union. Pushing it would re-upload the removed ids and undo the very
        // removal this is here to propagate.
        blocked[storeKey] = true;
      }
    });
    return changed;
  }

  // Write one row only if nobody else has since this device last read it. The
  // unconditional upsert this replaces let a phone left open upload its old
  // plan over the one another phone had just changed (4-Weeks-to-Open- had the
  // same, fixed there first). Resolves { lost: true } when another got there.
  function putRow(key, data) {
    var row = { user_id: user.id, store_key: key, data: data, updated_at: new Date().toISOString(), device_id: DEVICE };
    var from = client.from(TABLE), q;
    if (stamps[key]) {
      q = from.update({ data: data, updated_at: row.updated_at, device_id: DEVICE })
        .eq('user_id', user.id).eq('store_key', key).eq('updated_at', stamps[key]).select('store_key');
    } else if (key in stamps) {                       // a row with no stamp to compare
      q = from.upsert(row, { onConflict: 'user_id,store_key' }).select('store_key');
    } else {
      q = from.upsert(row, { onConflict: 'user_id,store_key', ignoreDuplicates: true }).select('store_key');
    }
    return q.then(function (r) {
      if (r.error) return r;
      if (!(r.data || []).length) return { lost: true };
      stamps[key] = row.updated_at;
      return r;
    });
  }

  // One at a time: two overlapping pushes would each look like another device
  // to the other. A push that lost a row reads the newer copy, merges, and
  // tries again; a page on its way out leaves that to the next open.
  var pushing = null;
  function pageHidden() { return document.visibilityState === 'hidden'; }
  function push() {
    if (pushing) return pushing.then(push, push);
    var p = pushOnce().then(function again(n) {
      if (!pushOnce.lost || pageHidden() || (n = (n || 0) + 1) > 2) return;
      return pull().then(pushOnce).then(function () { return again(n); });
    });
    pushing = p;
    var clear = function () { if (pushing === p) pushing = null; };
    p.then(clear, clear);
    return p;
  }

  function pushOnce() {
    var ops = [];
    pushOnce.lost = false;
    try { noteRecordRemovals(); } catch (e) {}   // C-S3-002: before the loop, so the log goes up with them
    Object.keys(STORES).forEach(function (key) {
      // A blocked key's last pulled merge never made it to disk — the local
      // value on this device is stale relative to what the server already
      // has, so pushing it now would silently overwrite the good remote
      // data with an older one. Stays blocked until a future pull() writes
      // successfully and clears it.
      if (blocked[key]) return;
      var cur = readRaw(key);
      if (cur == null) return;
      if (cur === snapshot[key]) return;
      if (sameData(cur, snapshot[key])) { snapshot[key] = cur; return; }
      var data = parse(cur);
      if (data == null) return;
      ops.push(putRow(key, data).then(function (r) {
        if (r.lost) { pushOnce.lost = true; return; }
        if (!r.error) { snapshot[key] = cur; status.lastPush = Date.now(); }
      }));
    });
    return Promise.all(ops).then(function () { if (ops.length) saveBase(); });
  }

  // The page is already drawn from the old data; reload to show the new. Once a
  // minute at most, not once a visit: an app left open all day showed the first
  // pull's news and never the evening's. Held while the cook is mid-something
  // (MC_BUSY, cookbook-sw.js) and tried again on every later cycle.
  function maybeReload() {
    if (!pulledChange || pageHidden() || (window.MC_BUSY && window.MC_BUSY())) return;
    try {
      if (Date.now() - (parseInt(sessionStorage.getItem('mc_sync_reloaded'), 10) || 0) < 60000) return;
      sessionStorage.setItem('mc_sync_reloaded', String(Date.now()));
      location.reload();
    } catch (e) {}
  }

  // Web Locks (runtime-invisibles audit, delight opportunity 3): with two
  // tabs open on the same device, each ran its own pull() on load and its
  // own setInterval(flush) — interleaved merges, and two upserts racing for
  // the same store_key. `ifAvailable: true` means a tab that loses the race
  // just skips that one cycle rather than queuing behind the other tab (the
  // periodic timer covers it 30s later regardless, and the tab that's
  // actually running the cycle already covers the same data). Falls straight
  // through to running unlocked wherever the Locks API doesn't exist.
  function withSyncLock(fn) {
    if (typeof navigator === 'undefined' || !(navigator.locks && navigator.locks.request)) return fn();
    return navigator.locks.request('mc-cookbook-sync', { ifAvailable: true }, function (lock) {
      return lock ? fn() : null;
    });
  }

  function start() {
    // Push before the reload: a reload can cancel an upload still on its way.
    function cycle() {
      return Promise.resolve(withSyncLock(function () { return pull().then(push); })).then(maybeReload).catch(function () {});
    }
    cycle();
    var flush = function () { return Promise.resolve(withSyncLock(push)).then(maybeReload).catch(function () {}); };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden') flush();
      // An installed app is resumed far more often than it is reopened.
      else if (Date.now() - status.lastPull > PULL_MS) cycle();
    });
    setInterval(flush, PUSH_MS);
  }

  // public hook for manual triggering: kick() starts syncing after a
  // mid-session sign-in (from the account sheet) without a page reload.
  window.MC_SYNC = {
    pull: function () { return pull(); },
    push: function () { return push(); },
    status: function () {
      return { lastPush: status.lastPush, lastPull: status.lastPull,
               pending: pendingCount(), signedIn: !!user };
    },
    kick: function () {
      if (user || !client) return;
      MC_SB.currentUser().then(function (u) { if (u) { user = u; start(); } }).catch(function () {});
    }
  };

  MC_SB.ready
    .then(function (c) { if (!c) return null; client = c; return MC_SB.currentUser(); })
    .then(function (u) { if (u && client) { user = u; start(); } })
    .catch(function () {});
})();
