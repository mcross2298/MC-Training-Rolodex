/* ==========================================================================
   mc-sync.js  —  cross-device sync of the signed-in user's training data
   --------------------------------------------------------------------------
   Mirrors a whitelist of localStorage stores to one Supabase table:
     user_sync(user_id, store_key, data jsonb, updated_at, device_id)
   keyed by (user_id, store_key). Each store is merged with type-aware logic so
   two devices converge instead of clobbering each other.

   Runs ONLY when a Supabase user is signed in (MC_SB.currentUser()); RLS
   (auth.uid() = user_id) isolates rows per user — so this works for the owner
   today and for any future per-user account with zero changes ("design for
   later"). When nobody is signed in, the app stays exactly as it was (local
   only) and this module is a no-op.

   Cycle: on load → pull (merge server into local) → push (upload changed
   stores). Also pushes on tab-hide / pagehide and on a periodic timer. If a
   pull brings in data the rendered page doesn't show yet (e.g. set logs on a
   fresh device), it does a single guarded reload so the UI reflects it.
   ========================================================================== */
(function () {
  // Roadmap B5 — Node-side hook so CI can regression-test the real
  // sync-conflict merge functions (same convention as mc-suggest.js), instead
  // of a duplicated inline copy that could silently drift from the real
  // logic. Placed before the early-return guards below on purpose: the merge
  // functions are `function` declarations further down this same closure, so
  // they're hoisted and already defined at this point regardless of whether
  // MC_SB ends up configured — see tools/test-mc-sync-merge.js.
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      mergeArrayById: function () { return mergeArrayById.apply(null, arguments); },
      mergeArrayByIdTs: function () { return mergeArrayByIdTs.apply(null, arguments); },
      mergeWorkoutLog: function () { return mergeWorkoutLog.apply(null, arguments); },
      mergeWorkoutArchive: function () { return mergeWorkoutArchive.apply(null, arguments); },
      mergeSetlog: function () { return mergeSetlog.apply(null, arguments); },
      mergeActivity: function () { return mergeActivity.apply(null, arguments); },
      mergeDictByTs: function () { return mergeDictByTs.apply(null, arguments); },
      mergeMacros: function () { return mergeMacros.apply(null, arguments); },
      mergeExerciseByName: function () { return mergeExerciseByName.apply(null, arguments); },
      mergeScalarBase: function () { return mergeScalarBase.apply(null, arguments); },
      mergeDictBase: function () { return mergeDictBase.apply(null, arguments); },
      mergeProgramProgress: function () { return mergeProgramProgress.apply(null, arguments); },
      // Phase 3.1
      mergeStringSetBase: function () { return mergeStringSetBase.apply(null, arguments); },
      prefixStrategy: function () { return prefixStrategy.apply(null, arguments); },
      syncableKeys: function () { return syncableKeys.apply(null, arguments); },
      mergeStore: function () { return mergeStore.apply(null, arguments); },
      // Fleet audit FLEET-F2-002
      consumeWriteAllowed: function () { return consumeWriteAllowed.apply(null, arguments); },
      hashStr: function () { return hashStr.apply(null, arguments); },
      // K-3.2/A-16
      setlogPageOf: function () { return setlogPageOf.apply(null, arguments); },
      splitSetlogByPage: function () { return splitSetlogByPage.apply(null, arguments); },
      joinSetlogGroups: function () { return joinSetlogGroups.apply(null, arguments); },
      computeSetlogPushOps: function () { return computeSetlogPushOps.apply(null, arguments); },
      computeSetlogPullResult: function () { return computeSetlogPullResult.apply(null, arguments); },
      // S1/S2 (tools/test-mc-sync-merge.js) — same hoisting trick, one level
      // further: these read `client`/`user`/`snapshot`/`quotaBlocked`, which
      // are only assigned once the module runs past the early-return guards
      // below, so each entry is a THUNK (called later, once a configured
      // MC_SB has let the module run to completion) rather than a value.
      writeVal: function () { return writeVal.apply(null, arguments); },
      pull: function () { return pull.apply(null, arguments); },
      push: function () { return push.apply(null, arguments); },
      start: function () { return start.apply(null, arguments); },
      maybeReload: function () { return maybeReload.apply(null, arguments); },
      workoutInProgress: function () { return workoutInProgress.apply(null, arguments); },
      getSnapshot: function () { return snapshot; },
      getQuotaBlocked: function () { return quotaBlocked; },
      pendingRows: function () { return pendingRows.apply(null, arguments); },
      keepaliveFlush: function () { return keepaliveFlush.apply(null, arguments); },
      getLastError: function () { return lastError; },
      getAccessToken: function () { return accessToken; },
      setAccessToken: function (t) { accessToken = t; }   // test-only setter, bypasses onAuthStateChange timing
    };
  }
  // Flagship readiness R1 / D-14: a backup import used to REPLACE the set log
  // with the file's copy, erasing every session since the backup. The import
  // merges it with the same function a pull uses, so the two cannot disagree
  // about what "merged" means. Published before the guards for the same
  // hoisting reason as the Node hook above: an import must work signed out,
  // when this file returns before any of its sync machinery is set up.
  if (typeof window !== 'undefined' && !window.MC_MERGE) {
    window.MC_MERGE = {
      mergeSetlog: function () { return mergeSetlog.apply(null, arguments); },
      // Fleet audit B-DB-004: every other store an import touches merges by
      // the same rule a pull uses, instead of being replaced by the file.
      strategyFor: function (k) { return STORE_MAP()[k] || prefixStrategy(k); },
      mergeStore: function () { return mergeStore.apply(null, arguments); }
    };
  }
  if (window.__mcSync) return;
  window.__mcSync = true;
  if (!window.MC_SB || !MC_SB.configured) return;

  var TABLE = 'user_sync';
  var DELETED_KEY = 'mc_workout_log_deleted_v1';   // R1 / D-24, see mergeWorkoutLog()
  var UNTICK_KEY = 'mc_setlog_deleted_v1';          // see mergeSetlog()
  // store_key -> merge strategy
  var STORES = STORE_MAP();
  // A hoisted function, so MC_MERGE (above the guards) can read the same
  // map signed out: a backup import merges each store by its sync rule.
  function STORE_MAP() { return {
    'mc_setlog_v1':          'setlog',
    'mc_custom_workouts_v1': 'arrayByIdTs',
    'mc_custom_programs_v1': 'arrayByIdTs',
    'mc_collections_v1':     'arrayByIdTs',
    'mc_workout_log_v1':     'workoutLog',
    // Flagship readiness R1 / D-24: { workoutKey: {ts} } — one record per
    // workout the athlete deleted. Union by key (a deletion is permanent), and
    // mergeWorkoutLog() drops every keyed entry, so a delete on one device
    // holds on all of them. Owned by mc-log-read.js's deleteWorkouts().
    'mc_workout_log_deleted_v1': 'dictByTs',
    // { 'key|day|set': {ts} } — one record per unticked set, written by
    // mc-setlog.js's unsave(). Same union rule as the workout deletions;
    // mergeSetlog() drops the set on every device.
    'mc_setlog_deleted_v1':   'dictByTs',
    // Flagship readiness R7 / D-39: workouts past the log's newest 200,
    // compacted by mc-log-read.js. Synced untrimmed, so the cloud keeps them.
    'mc_workout_archive_v1':  'workoutArchive',
    'mc_cond_log_v1':        'arrayByIdTs',
    'mc_body_v1':            'arrayByIdTs',
    'mc_vitals_v1':          'arrayByIdTs',
    'mc_max_v1':             'arrayByIdTs',
    'mc_activity':           'activity',
    'mc_daily_v1':           'dictByTs',
    'mc_plan_targets_v1':    'dictByTs',
    'mc_session_summary_v1': 'dictByTs',
    'mc_auto_v1':            'dictByTs',
    'mc_usage_v1':           'dictByTs',
    'mc_habits_v1':          'dictByTs',   // one record per day; latest edit of a day wins
    'mc_macros_v1':          'macros',
    // Wave 1 (audit G-01/K-1.2): mc-exercise-catalog.js's own header has always
    // documented this store as "synced across the user's own devices via
    // mc-sync.js" — it was in neither this map nor mc-export.js, so a custom
    // exercise library silently never left the phone that made it.
    'mc_custom_exercises_v1': 'exerciseByName',
    // Wave 1 (audit K-1.3, owner-classified as training data, not a device
    // setting): which program you are running, and any schedule shifts, should
    // follow you to a second device mid-block.
    'mc_active_prog':         'scalarBase',
    'mc_weekly_overrides_v1': 'dictBase',
    // program-day-view-roadmap.md D0 — where you are in a program (cursor,
    // completed days, rest pattern, per-week day order). Same reasoning and
    // the same per-key strategy as mc_weekly_overrides_v1 above: a block
    // half-finished on the phone has to be half-finished on the tablet, and
    // two devices advancing two DIFFERENT programs must both survive.
    'mc_program_progress_v1': 'programProgress',
    // Phase 3.1 (audit P2-03) — the ATHLETE-AUTHORED training stores. All of
    // them were export-only: in a manual backup, but never synced, so none of
    // them followed the athlete to a second device. The registry's own note
    // says it plainly ("a key may be export-only: backing one up costs
    // nothing, while syncing it needs a merge rule"), and this is that rule.
    //
    // Replacements matter most and are the reason this is not cosmetic: a
    // device without them shows the WRONG EXERCISE on the card — not a missing
    // preference, a different lift.
    //
    // Every one of these is a dict keyed by something the two devices are
    // unlikely to touch at once (an exercise name, a page id), so `dictBase`
    // is right for the flat ones, and `pageDictBase`, the same rule one level
    // down, for those keyed by page and then lift: it resolves PER KEY against the last-synced
    // base, so reordering day 1 on the phone and adding a note on day 3 from
    // the tablet both survive. A whole-value strategy would let either
    // clobber the other.
    'mc_replacements_global':   'dictBase',   // { origLower: newName }
    'mc_ex_order':              'pageDictBase',   // { pageId: { containerKey: [names] } }
    'mc_ex_notes':              'pageDictBase',   // { pageId: { name: "text" } }
    'mc_ex_edits_v1':           'dictBase',   // { 'page|field|authored text': new text }
    'mc_ex_tempo':              'pageDictBase',   // { pageId: { name: "3:0:1:0" } }
    'mc_personal_intensifiers': 'pageDictBase',   // { pageId: { baseKey: patch } }
    // Favourites are an ARRAY of names, not a dict, so none of the strategies
    // above fit — see mergeStringSetBase().
    'mc_ex_favs':               'stringSetBase',
    // SP2: which push types are switched off ({ pr: false }; unset is on).
    // Per key, so muting PRs on the phone and the check-in on the tablet both
    // hold. push-notify and weekly-checkin read the synced copy.
    'mc_notify_v1':             'dictBase',
    'mc_program_level_v1':      'dictBase',   // { progId: 'novice' | 'advanced' | 'expert' }
    'mc_program_style_v1':      'dictBase',   // { progId or 'progId/split': style }
    'mc_program_version_v1':    'dictBase'    // { progId: 'original' | 'revised' }
  }; }

  // Dynamic key FAMILIES, where the key itself carries data (the page id) and
  // so cannot be listed. mc-export.js already solved this with its own
  // KEY_PREFIXES; the sync layer had no equivalent, which is exactly why a
  // page-scoped swap never left the device that made it.
  // A function, not a `var` holding an object: this file's Node export hook is
  // placed to run BEFORE the guards, exploiting function-declaration hoisting,
  // so no `var` initialiser in the IIFE has run when a test calls in. The same
  // trap cost a debugging round in Phase 2.3. check-store-coverage.js parses
  // the literal below, so keep it a plain single-quoted map.
  function PREFIX_STORES() {
    return {
      'mc_replacements|': 'dictBase'          // { origLower: newName }, per page
    };
  }
  function prefixStrategy(key) {
    var map = PREFIX_STORES();
    for (var p in map) {
      if (key && key.indexOf(p) === 0) return map[p];
    }
    return null;
  }
  // Every key this device should sync right now: the fixed table above, plus
  // every dynamic-family key present locally. `extraKeys` lets the caller that
  // can see the SERVER's key list (pull) union it in — without that, a fresh
  // device would never receive page-scoped swaps it has never held, which is
  // the case the whole change exists for.
  function syncableKeys(extraKeys) {
    var out = {}, k;
    // STORES is a `var`, and the Node export hook can be reached before its
    // initialiser has run (see PREFIX_STORES above). In a browser it is always
    // set by the time anything calls this; the guard keeps the dynamic half
    // usable from a test either way.
    var fixed = (typeof STORES !== 'undefined' && STORES) || {};
    for (k in fixed) out[k] = fixed[k];
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var lk = localStorage.key(i), st = lk && prefixStrategy(lk);
        if (st && !(lk in out)) out[lk] = st;
      }
    } catch (e) {}
    if (extraKeys) {
      for (var j = 0; j < extraKeys.length; j++) {
        var ek = extraKeys[j], es = prefixStrategy(ek);
        if (es && !(ek in out)) out[ek] = es;
      }
    }
    return out;
  }
  // Roadmap B0 (cookbook↔workout bridge) — stores this app CONSUMES read-only
  // from Mike's Cookbook via the shared user_sync table. PULLED into local
  // localStorage (so mc-bridge.js can read today's planned meals) but NEVER
  // pushed: this app is not their writer, and one-writer-per-store is exactly
  // what keeps the widened whitelist from creating cross-app conflicts. Merge
  // is 'replace' — the owning app (cookbook) is authoritative. Macro targets
  // are NOT here: they live in mc_macros_v1.goals, which both apps already share.
  var CONSUME = {
    'mc-cookbook:mealplan': 'replace'
  };
  // Fleet audit FLEET-F2-002: the Cookbook runs on this same origin, so its
  // localStorage IS this app's localStorage. A 'replace' pull used to put the
  // server copy over a meal-plan edit the Cookbook had not pushed yet, and the
  // Cookbook then saw local == server and never pushed it. A consumer pull now
  // writes only when the key is absent, or when what is there is exactly what
  // this app's own last consumer pull wrote (its hash is kept below). Anything
  // else was written by the owning app and is left alone: the owner syncs it.
  var CONSUME_MARKS_KEY = 'mc_consume_marks_v1';
  function consumeOwnerPresent() {
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (k && k.indexOf('mc-cookbook:') === 0 && !CONSUME[k]) return true;
      }
    } catch (e) {}
    return false;
  }
  var PUSH_MS = 30000;

  var client = null, user = null;
  var snapshot = {};            // store_key -> JSON string last in sync with server
  // store_key -> the updated_at of the row that snapshot came from. An upload
  // names it, and the server writes only if the row still carries it.
  var stamps = {};
  // What this phone and the server last agreed on, for the three-way stores. Kept
  // on the phone: with it in memory only, a freshly opened page could not tell its
  // own edit from the other phone's, kept its old value and uploaded it, so a level
  // or a style changed on one phone never reached the other.
  var BASE_KEY = 'mc_sync_base_v1';
  function readBase() { return parse(readRaw(BASE_KEY)) || {}; }
  function setBase(key, json) {
    var s = STORES[key] || syncableKeys([key])[key];
    if (!/Base$/.test(s || '')) return;
    var all = readBase();
    if (all[key] === json) return;
    all[key] = json;
    try { localStorage.setItem(BASE_KEY, JSON.stringify(all)); }
    catch (e) { try { localStorage.removeItem(BASE_KEY); } catch (_) {} }
  }
  // A store this phone no longer has was cleared, not edited.
  function baseOf(key) { var b = readRaw(key) == null ? null : readBase()[key]; return b == null ? snapshot[key] : b; }
  var pulledChange = false;
  var status = { lastPush: 0, lastPull: 0, signedIn: false };
  // S1: store keys whose last local write failed (almost always
  // QuotaExceededError — a heavy user near the localStorage cap, where a
  // multi-device merge is strictly larger than either side alone). Set by
  // writeVal() below, cleared the moment a write for that key succeeds again.
  var quotaBlocked = {};
  // S4: the last pull/push error, surfaced on status() — previously nothing
  // outside this closure could ever learn that sync had started failing.
  var lastError = null;
  // Phase S5: a failed pull/push also goes into the Diagnostics drawer's
  // buffer — once per distinct failure per 30 minutes, and never while the
  // browser knows it is offline. The buffer holds 20 entries; a sync loop
  // retrying every minute would otherwise push the real crashes out of it,
  // the exact D-20 trap mc-sw-update.js's update check fell into. A function
  // declaration holding its state on itself, not a module-level var: this
  // file's Node export hook runs before any var initialiser (Phase 5.1).
  //
  // #416: the signature carries no store key, because one lost connection
  // fails every store in the same push. On 2026-10-28 one such push recorded
  // 20 entries within 2 ms, filled the whole buffer and filed 20 issues, since
  // the fingerprint hashes the message. A push now reports once per distinct
  // message (pushFailed() below), and the store keys go in `detail`, which is
  // the entry's stack field. The fingerprint never reads that field, so the
  // same fault gives the same fingerprint however many stores it hit.
  function netErr(err, detail) {
    try {
      if (typeof window === 'undefined' || !window.MC_ERRLOG) return err;
      if ('onLine' in navigator && !navigator.onLine) return err;
      var sig = err.op + '|' + err.message, seen = netErr.seen || (netErr.seen = {});
      if (seen[sig] && err.at - seen[sig] < 30 * 60 * 1000) return err;
      seen[sig] = err.at;
      window.MC_ERRLOG.rec('network', 'Sync ' + err.op + ' failed: ' + err.message, detail);
    } catch (e) {}
    return err;
  }
  // One push cycle's failures, grouped by message. lastError keeps the per-key
  // record it always had (status() reads it); only the diagnostics entry is
  // collapsed.
  //
  // A push that began, or ended, with the page hidden never reaches
  // diagnostics (it still sets lastError and is still retried). flush() runs
  // on visibilitychange -> hidden, and iOS suspends a backgrounded PWA with
  // that request in flight; on resume the fetch rejects with the browser's
  // generic `TypeError: Load failed`. That is an app switch, not a fault, and
  // it is what every field-error issue #388-#407 and #418 was: all ios-pwa,
  // all `Load failed`. A real, lasting fault also fails the next push made
  // in the foreground (the periodic timer, focus, online), so it is still
  // reported there.
  function pageHidden() {
    try { return typeof document !== 'undefined' && document.visibilityState === 'hidden'; } catch (e) { return false; }
  }
  // #458: a foreground push can also lose its request on resume, before the
  // network stack is back (the overdue 30 s flush, or the cold-launch
  // pull -> push). So a NETWORK failure is reported only when the previous
  // foreground push failed on the network too; a real outage still shows
  // about 30 s later. A server refusal (RLS, 4xx/5xx text) is reported on its
  // first failure, as before. The streak lives on the function, like
  // netErr.seen, for the same Node-export reason.
  function isNetworkFailure(m) {
    return /Load failed|Failed to fetch|NetworkError/i.test(m || '');
  }
  function pushFailed(failed, startedHidden) {
    if (startedHidden || pageHidden()) return;
    var prevNet = pushFailed.netStreak || 0;
    pushFailed.netStreak = failed.some(function (f) { return isNetworkFailure(f.message); }) ? prevNet + 1 : 0;
    var byMessage = {};
    failed.forEach(function (f) { (byMessage[f.message] = byMessage[f.message] || []).push(f); });
    Object.keys(byMessage).forEach(function (m) {
      if (isNetworkFailure(m) && prevNet === 0) return;
      var group = byMessage[m];
      netErr({ op: 'push', message: m, at: group[0].at },
        group.length + (group.length === 1 ? ' store: ' : ' stores: ') +
        group.map(function (f) { return f.key; }).join(', '));
    });
  }
  // S3: the current session's access token, kept in sync via
  // onAuthStateChange below. Needed synchronously (no await) by the
  // pagehide-triggered keepalive flush, which can't rely on an async
  // getSession() call completing before the browser tears the page down.
  var accessToken = null;

  function pendingCount() {
    var n = 0;
    var ALL = syncableKeys();
    Object.keys(ALL).forEach(function (key) {
      var cur = readRaw(key);
      if (cur == null) return;
      // K-3.2/A-16: setlog has no whole-store snapshot entry (see
      // computeSetlogPushOps()'s comment on push() below) — "pending" means
      // at least one page-group differs from what the server confirmed.
      if (ALL[key] === 'setlog') {
        var data = parse(cur);
        if (data != null && computeSetlogPushOps(key, data, snapshot).ops.length) n++;
        return;
      }
      if (!sameData(cur, snapshot[key])) n++;
    });
    return n;
  }

  function readRaw(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  // FLEET-F2-001/002: small, stable string hash (djb2) for consumer marks.
  function hashStr(str) {
    var h = 5381; str = String(str);
    for (var i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) | 0;
    return 'h' + (h >>> 0).toString(36) + ':' + str.length;
  }
  // Pure decision for a consumer ('replace') pull on a shared origin.
  function consumeWriteAllowed(localRaw, mark, ownerPresent) {
    if (localRaw == null) return true;                 // nothing local to lose
    if (mark) return mark === hashStr(localRaw);       // untouched since our own pull
    return !ownerPresent;                              // no record: only if the owner app never ran here
  }
  function parse(s) { try { return JSON.parse(s); } catch (e) { return null; } }
  // S1: previously `try{...}catch(e){}` — a failed write (quota) was
  // indistinguishable from a successful one to every caller. pullKey() would
  // still advance snapshot[key] to "what the server holds" even though the
  // merged value never actually landed in localStorage, so the NEXT push()
  // would see the stale, still-unmerged local value as "different from what
  // the server holds" and upload it — silently overwriting the server's
  // newer merged data with older local-only data. Returning success lets
  // callers leave snapshot untouched and skip that key's push instead.
  function writeVal(k, v) {
    try { localStorage.setItem(k, JSON.stringify(v)); delete quotaBlocked[k]; return true; }
    catch (e) { quotaBlocked[k] = true; return false; }
  }

  function deviceId() {
    try {
      var d = localStorage.getItem('mc_device_id');
      if (!d) { d = Math.random().toString(36).slice(2) + Date.now().toString(36); localStorage.setItem('mc_device_id', d); }
      return d;
    } catch (e) { return 'dev'; }
  }
  var DEVICE = deviceId();

  // ---- merge strategies ----------------------------------------------------
  // Append-only arrays of {id,...}: union, first occurrence of each id wins.
  function mergeArrayById(local, remote) {
    local = Array.isArray(local) ? local : [];
    remote = Array.isArray(remote) ? remote : [];
    var seen = {}, out = [];
    local.concat(remote).forEach(function (e) {
      var id = e && e.id;
      if (id == null) { out.push(e); return; }
      if (!seen[id]) { seen[id] = 1; out.push(e); }
    });
    return out;
  }

  // Arrays of {id,...} whose entries carry an edit timestamp (updatedAt ISO,
  // numeric ts, or created ISO). Union by id; on an id conflict the NEWER
  // entry wins — including {deleted:true} tombstones, so edits and deletes
  // both propagate across devices (plain arrayById kept whichever copy
  // happened to be local, so edits never converged). Entries without any
  // timestamp fall back to the old first-occurrence-wins behavior.
  function entryTs(e) {
    if (!e) return 0;
    if (e.updatedAt) { var t = Date.parse(e.updatedAt); if (!isNaN(t)) return t; }
    if (typeof e.ts === 'number') return e.ts;
    if (e.created) { var c = Date.parse(e.created); if (!isNaN(c)) return c; }
    // EN-9: two more field names the arrayById stores actually use. Every one
    // of them carries an ISO `date` (mc_body_v1, mc_vitals_v1, mc_max_v1,
    // mc_cond_log_v1) and mc_collections_v1 stamps `createdAt` — none of which
    // this function read, so switching those stores to timestamp resolution
    // without this would have scored every entry 0 and silently kept the old
    // first-writer-wins behaviour.
    if (e.createdAt) { var u = Date.parse(e.createdAt); if (!isNaN(u)) return u; }
    if (e.date) { var d = Date.parse(e.date); if (!isNaN(d)) return d; }
    return 0;
  }
  function mergeArrayByIdTs(local, remote) {
    local = Array.isArray(local) ? local : [];
    remote = Array.isArray(remote) ? remote : [];
    var idx = {}, out = [];
    local.concat(remote).forEach(function (e) {
      var id = e && e.id;
      if (id == null) { out.push(e); return; }
      if (idx[id] == null) { idx[id] = out.length; out.push(e); }
      else if (entryTs(e) > entryTs(out[idx[id]])) out[idx[id]] = e;
    });
    return out;
  }

  // workout log: append-only [{pageId, date, sets, ...}], newest-first (the
  // newest 200 stay in the log; mc-log-read.js archives the rest, R7).
  // Older entries predate the id field, so dedupe on id || pageId|date — two
  // devices that both hold the same finished session converge on one copy.
  // (mc-log-read.js's workoutKey() is the same rule; this file cannot rely on
  // that one being loaded, and the vm-sandboxed suites load this one alone.)
  //
  // Flagship readiness R1 / D-24: this was a pure union, so a workout deleted
  // on one device came back on the next pull — the other device, or the
  // server copy, still held it. Two things now stop that, and they cover
  // different windows:
  //   * `deleted` — mc_workout_log_deleted_v1, unioned from both sides. The
  //     durable rule: a deletion record holds across page loads and devices.
  //   * `base` — the last copy this page load saw on the server. An entry the
  //     server held then and this device no longer holds was removed HERE,
  //     even if no record was written (a store edited by an older build), so
  //     the remote copy of it is not taken back. Same three-way reasoning as
  //     mergeStringSetBase() below. With no base (a first pull) this is inert.
  function workoutKey(e) { return e && (e.id || ((e.pageId || '') + '|' + (e.date || ''))); }
  function keySet(arr) {
    var o = {};
    (Array.isArray(arr) ? arr : []).forEach(function (e) { var k = workoutKey(e); if (k) o[k] = 1; });
    return o;
  }
  function mergeWorkoutLog(local, remote, base, deleted) {
    local = Array.isArray(local) ? local : [];
    remote = Array.isArray(remote) ? remote : [];
    var baseArr = base;
    if (typeof base === 'string') { try { baseArr = JSON.parse(base); } catch (e) { baseArr = null; } }
    var inBase = keySet(baseArr), inLocal = keySet(local);
    var del = (deleted && typeof deleted === 'object') ? deleted : {};
    var seen = {}, out = [];
    local.forEach(function (e) {
      var k = workoutKey(e);
      if (!k) { out.push(e); return; }
      if (del[k] || seen[k]) return;
      seen[k] = 1; out.push(e);
    });
    remote.forEach(function (e) {
      var k = workoutKey(e);
      if (!k) { out.push(e); return; }
      if (del[k] || seen[k]) return;
      if (inBase[k] && !inLocal[k]) return;          // removed on this device since the last sync
      seen[k] = 1; out.push(e);
    });
    out.sort(function (a, b) { return new Date(b.date || 0) - new Date(a.date || 0); });
    // Flagship readiness R7 / D-39: no cut at 200 here any more. It dropped the
    // oldest workouts from the cloud copy and from every device that pulled
    // it. The pull hands the merged log to mc-log-read.js's rollover(), which
    // keeps the newest 200 in the log and moves the rest to the archive.
    return out;
  }

  // mc_workout_archive_v1 (R7): workouts past the log's newest 200, in
  // mc-log-read.js's compact form. A union by the log's own identity, with
  // the same deletion records, newest first, and never trimmed: this store is
  // what makes the cloud copy whole.
  function mergeWorkoutArchive(local, remote, deleted) {
    local = Array.isArray(local) ? local : [];
    remote = Array.isArray(remote) ? remote : [];
    var del = (deleted && typeof deleted === 'object') ? deleted : {};
    var seen = {}, out = [];
    local.concat(remote).forEach(function (e) {
      var k = workoutKey(e);
      if (!k || del[k] || seen[k]) return;
      seen[k] = 1; out.push(e);
    });
    out.sort(function (a, b) { return new Date(b.date || 0) - new Date(a.date || 0); });
    return out;
  }

  // setlog: { "page|exId": [ {d, sets:{sn:{w,r}}}, ... ] }  (newest-first, 5 max)
  // Merge sessions by day d, union set numbers, cap 5 by real recency.
  //
  // FIX-06 (roadmap Phase 5.1): `d` is an ISO YYYY-MM-DD key now. This
  // function is the one place two DEVICES meet, so it is also the one place
  // where a device still running the old build sends a year-less "Sep 11"
  // for a day this one already holds as "2026-09-11". Dating both sides
  // BEFORE bucketing is what stops that becoming two sessions for one
  // training day, each holding half the sets. The upgrade itself comes from
  // mc-log-read.js so it is the same implementation mc-setlog.js reads
  // through, not a second copy living in the sync layer.
  function _mcLog() {
    if (typeof window !== 'undefined' && window.MC_LOG) return window.MC_LOG;
    try { return require('./mc-log-read.js'); } catch (e) { return null; }
  }
  function datedSessions(arr) {
    var L = _mcLog();
    return (L && L.normalizeSessions) ? L.normalizeSessions(arr)
                                      : (Array.isArray(arr) ? arr : []);
  }
  // `unticked` (optional) is mc_setlog_deleted_v1, unioned from both sides:
  // { 'key|day|set': { ts } }. A set entry whose tick time `t` is not newer
  // than its untick record is dropped, so an untick on one device holds on
  // the others; a set re-ticked after its untick carries a later `t` and
  // stays. An entry with no `t` predates tick stamps, and any untick record
  // for it is newer by construction.
  function mergeSetlog(local, remote, unticked) {
    local = local || {}; remote = remote || {};
    var out = {}, keys = {}, k;
    for (k in local) keys[k] = 1;
    for (k in remote) keys[k] = 1;
    for (k in keys) {
      var la = datedSessions(local[k]);
      var ra = datedSessions(remote[k]);
      var order = [], byDay = {};
      la.concat(ra).forEach(function (s) {
        if (!s || !s.d) return;
        if (!byDay[s.d]) { byDay[s.d] = { d: s.d, sets: {}, ts: 0 }; order.push(s.d); }
        var sets = s.sets || {}, into = byDay[s.d].sets;
        for (var sn in sets) {
          var v = sets[sn], have = into[sn];
          if (have == null) { into[sn] = v; continue; }
          // One lift, two program weeks, one day (mc-setlog.js slotFor()):
          // each device may hold a DIFFERENT week in the same plain slot. The
          // first stays; the other moves to its week slot rather than being
          // dropped. Same-week collisions keep the old first-wins rule.
          if (v && have && v.wk && have.wk && !(_mcLog() && _mcLog().sameWorkout ? _mcLog().sameWorkout(v.wk, have.wk) : v.wk === have.wk) && String(sn).indexOf('@') < 0) {
            var wi = String(v.wk).lastIndexOf('|');
            var alt = _mcLog() && _mcLog().slotIn ? _mcLog().slotIn(into, sn, v.wk) : sn + '@' + (wi < 0 ? v.wk : String(v.wk).slice(wi + 1));
            if (into[alt] == null) into[alt] = v;
          }
        }
        // carry the newest timestamp either side has for this day
        if (typeof s.ts === 'number' && s.ts > byDay[s.d].ts) byDay[s.d].ts = s.ts;
      });
      // EN-10: the cap used to fall on ENCOUNTER order — local's days first,
      // then whatever remote added. So a device holding five OLD sessions
      // merging one NEW session from the other device kept the five old ones
      // and dropped the new one. Sort by real recency first.
      //
      // EN-10 could only order a list in which EVERY entry carried the numeric
      // `ts` mc-setlog.js had just started stamping, which a store holding any
      // older session did not — so the common case stayed on encounter order
      // and the cap kept dropping the wrong session. FIX-06 dates `d` itself,
      // and datedSessions() above resolves a legacy label FROM that same `ts`
      // when one exists, so the ordering key is now present on effectively
      // every entry rather than only on the newest few. `ts` remains the
      // tiebreaker: it is finer than a day, and two devices can both hold the
      // same day. An entry whose label was unreadable keeps its encounter
      // position rather than being sorted to an arbitrary end.
      var days = order.map(function (d) { return byDay[d]; });
      // Declared HERE, not at module scope. This file's module.exports hook
      // sits above its own `if (window.__mcSync) return;` guards and relies on
      // function-declaration hoisting to capture the merge functions — so on
      // the Node/vm path the guard returns before any module-level `var`
      // INITIALISER runs, and a regex held in one is `undefined` by the time a
      // test calls in. Phase 2.5 hit the identical trap in mc-pmc-confusion.js;
      // the sandboxed suite caught this one on its first run too.
      var isoDay = /^\d{4}-\d{2}-\d{2}$/;
      var dated = days.every(function (x) { return isoDay.test(x.d); });
      if (days.length > 1 && (dated || days.every(function (x) { return x.ts > 0; }))) {
        days.sort(function (a, b) {
          if (dated && a.d !== b.d) return a.d < b.d ? 1 : -1;   // newest first
          return b.ts - a.ts;
        });
      }
      days.forEach(function (x) { if (!x.ts) delete x.ts; }); // don't invent a field
      if (unticked && typeof unticked === 'object') {
        days = days.filter(function (x) {
          Object.keys(x.sets).forEach(function (sn) {
            var u = unticked[k + '|' + x.d + '|' + sn], e = x.sets[sn];
            if (u && (u.ts || 0) >= ((e && e.t) || 0)) delete x.sets[sn];
          });
          return Object.keys(x.sets).length > 0;   // no empty day, as dropSet() does
        });
        if (!days.length) continue;
      }
      out[k] = (window.MC_LOG && window.MC_LOG.keepSessions) ? window.MC_LOG.keepSessions(days) : days.slice(0, 5);
    }
    return out;
  }

  // activity: { last:{...,ts}, days:{date:true} } — union days, newest last.
  function mergeActivity(local, remote) {
    local = local || {}; remote = remote || {};
    var days = {}, src = [local.days || {}, remote.days || {}], i, d;
    for (i = 0; i < src.length; i++) for (d in src[i]) if (src[i][d]) days[d] = true;
    var ll = local.last, rl = remote.last, last = ll;
    if (rl && (!ll || (rl.ts || 0) > (ll.ts || 0))) last = rl;
    var off = {}, any = false, so = [local.off || {}, remote.off || {}];
    for (i = 0; i < so.length; i++) for (d in so[i]) {
      if (!off[d] || Math.abs(so[i][d]) > Math.abs(off[d])) { off[d] = so[i][d]; any = true; }
    }
    for (d in off) if (off[d] > 0) delete days[d];      // MC_LOG.markDay()
    var out = { days: days };
    if (any) out.off = off;
    if (last) out.last = last;
    return out;
  }

  // daily: { "date|pid": {..., ts} } — union keys, greater ts wins on conflict.
  function mergeDictByTs(local, remote) {
    local = local || {}; remote = remote || {};
    var out = {}, k;
    for (k in local) out[k] = local[k];
    for (k in remote) {
      if (!out[k] || (remote[k] && (remote[k].ts || 0) > (out[k].ts || 0))) out[k] = remote[k];
    }
    return out;
  }

  // macros: { ts, profile, goals, days:{ "date":{entries:[{id,ts,...}]} } }.
  // Scalar parts (profile + goals) resolve by the top-level ts (last edit wins);
  // each day's entries union by id, and within an id the greater entry.ts wins
  // so a same-entry edit on either device converges. `gone` ({ entry id, or
  // 'f:' + favorite key: when it was removed }) is unioned, and what it names
  // stays removed unless added or edited later (F-045). `favorites` union by the
  // same key mc-macros.js uses; they used to be dropped here (F-001).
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

  // ---- K-3.2/A-16: delta sync for mc_setlog_v1 -----------------------------
  // mc_setlog_v1 grows without bound in KEY COUNT across a user's whole
  // lifetime of programs (one dict entry per page|exercise ever logged);
  // mergeSetlog's 5-session cap only bounds one key's depth, not the store's
  // breadth. Under the whole-store push in push() below, logging ONE set
  // anywhere re-uploads the ENTIRE lifetime history on the next push cycle —
  // and unlike the store-level "unchanged, skip" short-circuit that already
  // protects every OTHER store, an active workout changes SOME key in this
  // one on almost every push cycle (PUSH_MS, or sooner on pagehide), so the
  // whole-blob upload fires nearly every time regardless of how small the
  // real change was.
  //
  // Fix: split ONLY this store's SYNC unit by page, derived from its own
  // existing "pageId|exId" key format — no new field, no schema change, no
  // change to mergeSetlog itself. The local store shape is untouched
  // (mc-setlog.js/mc-suggest.js never see this split); it's purely how
  // mc-sync.js chunks what it uploads, keyed 'mc_setlog_v1|<pageId>'.
  // Backward compatible: a legacy whole-blob row (store_key exactly
  // 'mc_setlog_v1', from before this shipped) is still pulled and merged in
  // — pushSetlog()/pullSetlog() below are exercised by
  // tools/test-mc-sync-merge.js against fixtures covering exactly that case.
  function setlogPageOf(compoundKey) {
    var i = String(compoundKey).indexOf('|');
    return i < 0 ? compoundKey : compoundKey.slice(0, i);
  }
  function splitSetlogByPage(whole) {
    var byPage = {};
    Object.keys(whole || {}).forEach(function (k) {
      var p = setlogPageOf(k);
      (byPage[p] || (byPage[p] = {}))[k] = whole[k];
    });
    return byPage;
  }
  // Re-assemble page groups back into one whole-store object (inverse of
  // splitSetlogByPage), used by pullSetlog() to write the merged result back
  // to the single local mc_setlog_v1 key mc-setlog.js actually reads.
  function joinSetlogGroups(groups) {
    var whole = {};
    Object.keys(groups || {}).forEach(function (page) {
      var g = groups[page] || {};
      Object.keys(g).forEach(function (k) { whole[k] = g[k]; });
    });
    return whole;
  }

  // Pure planning step for pushing mc_setlog_v1: given the current local
  // whole store and the snapshot values already held per page-group (plus
  // the whole-store snapshot at snapshotByKey[wholeKey], for pendingCount()
  // parity with every other store), returns exactly which page-group rows
  // need a network upsert and what the snapshot should become once they
  // succeed. No I/O — push() below does the actual client.from(...).upsert
  // calls and only commits newSnapshot on a successful response, same
  // all-or-nothing-per-row discipline every other store already has.
  function computeSetlogPushOps(wholeKey, localWhole, snapshotByKey) {
    var groups = splitSetlogByPage(localWhole);
    var ops = [], newSnapshot = {};
    Object.keys(groups).forEach(function (page) {
      var groupKey = wholeKey + '|' + page;
      var groupJson = JSON.stringify(groups[page]);
      if (!sameData(groupJson, snapshotByKey[groupKey])) {
        ops.push({ storeKey: groupKey, data: groups[page], json: groupJson });
      } else {
        newSnapshot[groupKey] = groupJson;   // unchanged — carry forward as-is
      }
    });
    return { ops: ops, wholeJson: JSON.stringify(localWhole), carrySnapshot: newSnapshot };
  }

  // Pure planning step for pulling mc_setlog_v1: given the local whole store,
  // every remote row keyed 'mc_setlog_v1|<page>' (plus a legacy whole-blob
  // row at remoteByKey[wholeKey], if one predates this feature), and the
  // snapshot already held per page-group, returns the merged whole store and
  // the snapshot values to record. mergeSetlog itself is untouched — this
  // only decides WHICH slice of the store each remote row merges into.
  function computeSetlogPullResult(wholeKey, localWhole, remoteByKey, snapshotByKey, unticked) {
    var localGroups = splitSetlogByPage(localWhole);
    var mergedGroups = {};
    Object.keys(localGroups).forEach(function (p) { mergedGroups[p] = localGroups[p]; });
    var newSnapshot = {};
    var prefix = wholeKey + '|';
    Object.keys(remoteByKey).forEach(function (rk) {
      if (rk.indexOf(prefix) !== 0) return;
      var page = rk.slice(prefix.length);
      var remoteGroup = remoteByKey[rk];
      mergedGroups[page] = mergeSetlog(localGroups[page] || {}, remoteGroup, unticked);
      newSnapshot[rk] = JSON.stringify(remoteGroup);
    });
    var whole = joinSetlogGroups(mergedGroups);
    // Legacy whole-blob row, from before this shipped: merge it in once. It
    // is never written back to under the new per-page keys, so once every
    // device has migrated it simply stops changing and stops mattering —
    // deliberately left in the table rather than deleted from client code.
    if (remoteByKey[wholeKey] != null) {
      whole = mergeSetlog(whole, remoteByKey[wholeKey], unticked);
    }
    return { whole: whole, newSnapshot: newSnapshot };
  }

  // Custom exercises: [{name, muscle, programs, master, custom, createdAt}] —
  // note there is NO id field, so mergeArrayById would push every entry
  // unconditionally and duplicate the whole list on each sync. Identity here is
  // the normalized NAME, which is exactly what mc-exercise-catalog.js already
  // dedups on (its normalize()); this mirrors that rule so the sync layer and
  // the catalog cannot disagree about what counts as the same exercise. Union
  // by that key, first writer kept (entries are append-only in practice).
  function normalizeExName(s) {
    return String(s || '')
      .toLowerCase()
      .replace(/\*+/g, '')
      .replace(/\([^)]*\)/g, ' ')
      .replace(/[^a-z0-9 ]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }
  function mergeExerciseByName(local, remote) {
    local = Array.isArray(local) ? local : [];
    remote = Array.isArray(remote) ? remote : [];
    var seen = {}, out = [];
    local.concat(remote).forEach(function (e) {
      var k = normalizeExName(e && e.name);
      if (!k) { out.push(e); return; }
      if (!seen[k]) { seen[k] = 1; out.push(e); }
    });
    return out;
  }

  // Three-way strategies. `base` is snapshot[key] — the value the SERVER held
  // at the last sync, i.e. the common ancestor — so "did this side change?" is
  // answerable without any timestamp embedded in the stored value. That matters
  // for stores whose writers never stamped one (mc_active_prog is written from
  // seven call sites; none of them would be a safe place to start).
  //
  // Tie-break on a true conflict (both sides changed) is LOCAL, deliberately:
  // the device in your hand keeps the choice you just made, and pushes it.
  // The server stores jsonb, which gives keys back in its own order, so the
  // same data rarely comes back as the same string.
  function ordered(v) {
    if (Array.isArray(v)) return v.map(ordered);
    if (!v || typeof v !== 'object') return v;
    var out = {};
    Object.keys(v).sort().forEach(function (k) { out[k] = ordered(v[k]); });
    return out;
  }
  function sameData(a, b) {
    if (a === b) return true;
    if (a == null || b == null) return false;
    try { return JSON.stringify(ordered(JSON.parse(a))) === JSON.stringify(ordered(JSON.parse(b))); } catch (e) { return false; }
  }
  function sameJson(v, baseRaw) {
    if (baseRaw == null) return false;
    try { return JSON.stringify(v) === JSON.stringify(JSON.parse(baseRaw)); } catch (e) { return false; }
  }
  // Whole-value last-writer-wins, for a single scalar/object pointer.
  function mergeScalarBase(local, remote, base) {
    if (remote === undefined || remote === null) return local;
    if (local === undefined || local === null) return remote;
    return sameJson(local, base) ? remote : local;    // only-remote-changed -> remote
  }
  // Same rule applied PER KEY of a dict, so two devices adjusting different
  // programs both survive instead of one whole object clobbering the other.
  // mc_program_progress_v1: per program like dictBase, but when both devices
  // touched the SAME program its finished days are merged one by one. Keeping
  // one whole record dropped the day the other phone had finished. The newer
  // record still supplies the cursor, rest days and order; a restart (a new
  // startedAt) replaces the old run outright, so its days cannot come back.
  function mergeProgramProgress(local, remote, base) {
    var out = mergeDictBase(local, remote, base), baseObj = {}, k;
    try { baseObj = base != null ? (JSON.parse(base) || {}) : {}; } catch (e) { baseObj = {}; }
    function same(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
    for (k in (remote || {})) {
      var l = (local || {})[k], r = remote[k], b = baseObj[k];
      if (!l || !r || typeof l !== 'object' || typeof r !== 'object' || same(l, r) || same(l, b) || same(r, b)) continue;
      var newer = (r.ts || 0) > (l.ts || 0) ? r : l, older = newer === r ? l : r;
      if (l.startedAt && r.startedAt && l.startedAt !== r.startedAt) { out[k] = newer; continue; }
      var was = (b && b.completed) || {}, mine = newer.completed || {}, theirs = older.completed || {}, done = {}, d;
      for (d in mine) if (theirs[d] || !same(mine[d], was[d])) done[d] = mine[d];
      for (d in theirs) if (!done[d] && !mine[d] && !same(theirs[d], was[d])) done[d] = theirs[d];
      var rec = {};
      for (d in newer) rec[d] = newer[d];
      rec.completed = done;
      var cur = parseInt(rec.cursor, 10);
      while (cur && done[String(cur)] && cur < (rec.weeks || 0) * (rec.perWeek || 0)) cur++;
      if (cur && cur !== rec.cursor) { rec.cursor = cur; delete rec.cursorAt; }
      out[k] = rec;
    }
    return out;
  }
  function mergeDictBase(local, remote, base) {
    local = local || {}; remote = remote || {};
    var baseObj = {};
    try { baseObj = base != null ? (JSON.parse(base) || {}) : {}; } catch (e) { baseObj = {}; }
    var out = {}, k;
    for (k in local) out[k] = local[k];
    for (k in remote) {
      if (!(k in out)) { out[k] = remote[k]; continue; }
      var localUnchanged = JSON.stringify(out[k]) === JSON.stringify(baseObj[k]);
      if (localUnchanged) out[k] = remote[k];          // only remote touched it
    }
    return out;
  }

  // mc_ex_notes, mc_ex_order, mc_ex_tempo, mc_personal_intensifiers: a page of
  // lifts, { pageId: { lift: value } }. mergeDictBase() took the page as one
  // value, so two phones that each changed a different lift on one page kept
  // only one phone's work (total audit F-027). Merged lift by lift against the
  // last synced copy: the side that changed a lift wins, taking one away counts
  // as a change, and only the same lift changed on both keeps this device's.
  function mergePageDict(local, remote, base) {
    local = local || {}; remote = remote || {};
    var baseObj = {}, out = {}, page;
    try { baseObj = base != null ? (JSON.parse(base) || {}) : {}; } catch (e) { baseObj = {}; }
    function isObj(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
    function same(a, b) { return JSON.stringify(ordered(a)) === JSON.stringify(ordered(b)); }
    for (page in local) out[page] = local[page];
    for (page in remote) {
      var l = out[page], r = remote[page], b = baseObj[page];
      if (!isObj(l) || !isObj(r)) { if (l == null) out[page] = r; continue; }
      if (!isObj(b)) b = {};
      var names = {}, merged = {}, n;
      for (n in l) names[n] = 1;
      for (n in r) names[n] = 1;
      for (n in names) {
        var v = same(l[n], b[n]) ? r[n] : l[n];
        // Changed on one phone, removed on the other: the change is kept.
        if (v === undefined && r[n] !== undefined && !same(r[n], b[n])) v = r[n];
        if (v !== undefined) merged[n] = v;
      }
      out[page] = merged;
    }
    return out;
  }

  // A SET of names (favourites), where both add and remove are real edits.
  // A plain union would silently undo an un-favourite: the other device still
  // holds the name, so it comes straight back. Resolved against the last
  // synced base instead — keep what both still have, plus anything either
  // device ADDED since the base, which leaves a removal on either side
  // removed.
  function mergeStringSetBase(local, remote, base) {
    if (!Array.isArray(local) && !Array.isArray(remote)) return local || remote || [];
    var L = Array.isArray(local) ? local : [];
    var R = Array.isArray(remote) ? remote : [];
    var baseArr = [];
    try { baseArr = base != null ? (JSON.parse(base) || []) : []; } catch (e) { baseArr = []; }
    if (!Array.isArray(baseArr)) baseArr = [];
    var inBase = {}, inL = {}, inR = {}, out = [], seen = {};
    baseArr.forEach(function (x) { inBase[x] = 1; });
    L.forEach(function (x) { inL[x] = 1; });
    R.forEach(function (x) { inR[x] = 1; });
    function take(x) { if (!seen[x]) { seen[x] = 1; out.push(x); } }
    // order follows local first, so the athlete's own device keeps its order
    L.forEach(function (x) { if (inR[x] || !inBase[x]) take(x); });
    R.forEach(function (x) { if (!inBase[x]) take(x); });
    return out;
  }

  function mergeStore(strategy, local, remote, base, extra) {
    if (strategy === 'stringSetBase') return mergeStringSetBase(local, remote, base);
    if (strategy === 'exerciseByName') return mergeExerciseByName(local, remote);
    if (strategy === 'scalarBase') return mergeScalarBase(local, remote, base);
    if (strategy === 'dictBase')   return mergeDictBase(local, remote, base);
    if (strategy === 'pageDictBase')   return mergePageDict(local, remote, base);
    if (strategy === 'programProgress') return mergeProgramProgress(local, remote, base);
    if (strategy === 'arrayById') return mergeArrayById(local, remote);
    if (strategy === 'arrayByIdTs') return mergeArrayByIdTs(local, remote);
    if (strategy === 'workoutLog') return mergeWorkoutLog(local, remote, base, extra);
    if (strategy === 'workoutArchive') return mergeWorkoutArchive(local, remote, extra);
    if (strategy === 'setlog')    return mergeSetlog(local, remote);
    if (strategy === 'activity')  return mergeActivity(local, remote);
    if (strategy === 'dictByTs')  return mergeDictByTs(local, remote);
    if (strategy === 'macros')    return mergeMacros(local, remote);
    if (strategy === 'replace')   return remote != null ? remote : local; // consumer store: owner is authoritative
    return remote != null ? remote : local;
  }

  // ---- sync cycle ----------------------------------------------------------
  function pull() {
    // S4: user can now go null mid-session (SIGNED_OUT, below) — without this
    // guard, `user.id` throws synchronously, which (called from the
    // unconditional periodic `flush` / visibilitychange listeners start()
    // wires up for the rest of the page's life) escapes past even a
    // `.catch()` on the caller, since the throw happens before this function
    // returns a promise at all.
    if (!client || !user) return Promise.resolve();
    return client.from(TABLE).select('store_key, data, updated_at').eq('user_id', user.id)
      .then(function (r) {
        if (r.error) { lastError = netErr({ op: 'pull', message: r.error.message || String(r.error), at: Date.now() }); throw r.error; }
        var remoteByKey = {};
        stamps = {};
        (r.data || []).forEach(function (row) { remoteByKey[row.store_key] = row.data; stamps[row.store_key] = row.updated_at || null; });
        // Owned stores (STORES) are pulled+merged and later pushed; consumed
        // stores (CONSUME) are pulled read-only and never pushed (push() below
        // only ever iterates STORES). Both kinds now have real rendered
        // surfaces (roadmap B1/B2's bridge-driven cards/nudges read the pulled
        // CONSUME data), so a change in either arms the one-shot reload — a
        // fresh sign-in shouldn't need a manual navigation to show cross-app
        // data that just arrived.
        // snapshot = what the SERVER currently holds. If a merge added any
        // local-only data, the local value now differs, so push() uploads the
        // merged result instead of treating it as in-sync (owned stores only —
        // push() never touches CONSUME keys regardless of this snapshot).
        function pullKey(key, strategy) {
          if (strategy === 'setlog') { pullSetlogKey(key); return; }
          if (strategy === 'replace') { pullConsumeKey(key); return; }
          var local = parse(readRaw(key));
          var remote = remoteByKey[key];
          var before = readRaw(key);
          // S1: only advance snapshot to "what the server holds" once the
          // merged write actually landed locally. On failure, leave
          // snapshot[key] as it was — quotaBlocked[key] (set inside
          // writeVal()) is what keeps push() from uploading the stale,
          // still-unmerged local value over this remote data next cycle.
          // R1 / D-24: the workout log merge also needs the deletion records,
          // from BOTH sides — a delete made on the other device arrives in the
          // same pull as the entry it deletes.
          var extra = (strategy === 'workoutLog' || strategy === 'workoutArchive')
            ? mergeDictByTs(parse(readRaw(DELETED_KEY)), remoteByKey[DELETED_KEY]) : undefined;
          var wrote = remote == null || writeVal(key, mergeStore(strategy, local, remote, baseOf(key), extra));
          // R7: the merged log may now be past 200; mc-log-read.js moves the
          // overflow to the archive. Without it (a page that never loads that
          // file) the log just stays longer until the next page that does.
          if (wrote && strategy === 'workoutLog' && window.MC_LOG && window.MC_LOG.rollover) {
            try { window.MC_LOG.rollover(); }
            catch (e) { try { if (window.MC_ERRLOG) window.MC_ERRLOG.rec('storage', 'workout archive rollover failed: ' + ((e && e.message) || e)); } catch (_) {} }
          }
          if (!sameData(readRaw(key), before)) pulledChange = true;
          if (wrote) { snapshot[key] = remote != null ? JSON.stringify(remote) : null; if (remote != null) setBase(key, snapshot[key]); }
        }
        // FLEET-F2-002: a store this app only consumes. See CONSUME_MARKS_KEY.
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
          snapshot[key] = JSON.stringify(remote);
        }
        // K-3.2/A-16: mc_setlog_v1 syncs as per-page rows ('mc_setlog_v1|<page>')
        // instead of one whole-store row — see computeSetlogPullResult()'s own
        // comment above for why. Pure planning happens there; this just applies
        // the result and updates snapshot/pulledChange the same way pullKey()
        // does for every other store.
        function pullSetlogKey(key) {
          var localWhole = parse(readRaw(key)) || {};
          var before = readRaw(key);
          // The untick records from BOTH sides, as the workout log's deletion
          // records are: an untick made on the other device arrives in the
          // same pull as the set it takes back.
          var unticked = mergeDictByTs(parse(readRaw(UNTICK_KEY)), remoteByKey[UNTICK_KEY]);
          var result = computeSetlogPullResult(key, localWhole, remoteByKey, snapshot, unticked);
          // S1: same reasoning as pullKey() above — only record the
          // per-group snapshots (what pushSetlogKey() treats as "server
          // holds this") if the merged whole actually made it into
          // localStorage. On failure quotaBlocked[key] (set inside
          // writeVal()) keeps pushSetlogKey() from uploading a stale group.
          var wrote = writeVal(key, result.whole);
          // A phone with no sets gains an empty store here, which is not news.
          if (!sameData(readRaw(key), before || '{}')) pulledChange = true;
          // Only PER-GROUP snapshots are meaningful for this store — see
          // computeSetlogPushOps()'s comment on push() below for why there is
          // deliberately no snapshot[key] (whole-store) entry at all: it
          // would mean "what the server holds," and nothing here confirms
          // the server holds the merged whole, only whichever individual
          // page-group rows actually came back in this pull.
          if (wrote) {
            Object.keys(result.newSnapshot).forEach(function (gk) { snapshot[gk] = result.newSnapshot[gk]; });
          }
        }
        // Union the SERVER's key list in, so a dynamic-family key this device
        // has never held still arrives (see syncableKeys()).
        var ALL = syncableKeys(Object.keys(remoteByKey));
        Object.keys(ALL).forEach(function (key) { pullKey(key, ALL[key]); });
        Object.keys(CONSUME).forEach(function (key) { pullKey(key, CONSUME[key]); });
        status.lastPull = Date.now();
      });
  }

  // Write one row only if nobody else has since this device last read it. An
  // unconditional upsert let a phone left open upload its old copy over sets
  // the other phone had just synced: they stayed in workout_logs and were
  // missing from the synced copy until that phone next opened the app.
  // Resolves { error } or { lost: true } when another device got there first.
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
  // tries again.
  var pushing = null;
  function push() {
    if (pushing) return pushing.then(push, push);
    var p = pushOnce().then(function (r) {
      if (!pushOnce.lost || pageHidden()) return r;
      return pull().then(pushOnce).then(function (r2) {
        return pushOnce.lost ? pull().then(pushOnce) : r2;
      });
    });
    pushing = p;
    var clear = function () { if (pushing === p) pushing = null; };
    p.then(clear, clear);
    return p;
  }
  function pushOnce() {
    pushOnce.lost = false;
    if (!client || !user) return Promise.resolve();   // S4: user can go null (SIGNED_OUT) mid-session
    var ops = [], failed = [], startedHidden = pageHidden();
    // K-3.2/A-16: mc_setlog_v1 uploads only the page-group(s) that actually
    // changed, not the whole store. There is deliberately no snapshot[key]
    // (whole-store) entry for this store at all — only snapshot['mc_setlog_v1
    // |<page>'] per group — because "snapshot" means "what the server
    // confirmed holding," and no single network call ever confirms the
    // WHOLE store at once here, only one page-group at a time. Same
    // all-or-nothing-per-row commit discipline as the generic path below:
    // each group's own snapshot entry is only updated inside a successful
    // upsert's .then(), never optimistically before the call resolves —
    // so a group whose upload fails is retried on the next push() call
    // instead of being silently marked done (see tools/test-mc-sync-merge.js).
    function pushSetlogKey(key, cur) {
      var localWhole = parse(cur);
      if (localWhole == null) return;
      var plan = computeSetlogPushOps(key, localWhole, snapshot);
      Object.keys(plan.carrySnapshot).forEach(function (gk) { snapshot[gk] = plan.carrySnapshot[gk]; });
      plan.ops.forEach(function (op) {
        ops.push(putRow(op.storeKey, op.data).then(function (r) {
          if (r.lost) { pushOnce.lost = true; return; }
          // S4: previously no else — a 401 (expired token) or any other
          // upload error was discarded with no retry and no trace. The
          // group is naturally retried next push() (see the comment above
          // pushSetlogKey — snapshot only advances on success), so nothing
          // extra is needed for retry; this just makes the failure visible.
          if (!r.error) { snapshot[op.storeKey] = op.json; status.lastPush = Date.now(); }
          else { lastError = { op: 'push', key: op.storeKey, message: r.error.message || String(r.error), at: Date.now() }; failed.push(lastError); }
        }));
      });
    }
    var ALL = syncableKeys();
    Object.keys(ALL).forEach(function (key) {
      var cur = readRaw(key);
      if (cur == null) return;                 // nothing stored locally yet
      // S1: never upload a key whose last local write failed (quota) — see
      // writeVal()'s own comment. `cur` here is necessarily the stale,
      // still-unmerged local value in that case, and uploading it would
      // overwrite the server's newer data that this device simply couldn't
      // fit locally. Cleared automatically the moment a write succeeds again.
      if (quotaBlocked[key]) return;
      // setlog has no whole-store snapshot to short-circuit against — its
      // own per-group diff inside pushSetlogKey() IS the cheap no-op check.
      if (ALL[key] === 'setlog') { pushSetlogKey(key, cur); return; }
      if (cur === snapshot[key]) return;        // unchanged since last sync
      if (sameData(cur, snapshot[key])) { snapshot[key] = cur; return; }
      var data = parse(cur);
      if (data == null) return;
      ops.push(putRow(key, data).then(function (r) {
        if (r.lost) { pushOnce.lost = true; return; }
        // S4: same reasoning as pushSetlogKey() above — record the failure
        // (retried automatically next push() since snapshot[key] is
        // untouched) instead of discarding it silently.
        if (!r.error) { snapshot[key] = cur; setBase(key, cur); status.lastPush = Date.now(); }
        else { lastError = { op: 'push', key: key, message: r.error.message || String(r.error), at: Date.now() }; failed.push(lastError); }
      }));
    });
    if (!ops.length) return Promise.resolve();
    return Promise.all(ops).then(function (r) {
      // Any clean push ends the streak, hidden or not: the backgrounding
      // flush getting through proves the network works (#458 recurred when
      // only a foreground success reset it).
      if (failed.length) pushFailed(failed, startedHidden);
      else pushFailed.netStreak = 0;
      return r;
    }, function (e) {
      if (failed.length) pushFailed(failed, startedHidden);
      throw e;
    });
  }

  // S2: same mid-workout signals mc-sw-update.js's workoutInProgress() checks
  // before reloading for a service-worker update — duplicated locally rather
  // than imported, because mc-sync.js runs and can already be mid-pull before
  // mc-sw-update.js's script tag (deliberately tail-positioned, right before
  // </body>) has even executed, so its private predicate isn't reliably
  // available yet on every page that loads both.
  function workoutInProgress() {
    try {
      var tf = document.getElementById('timerFloat');
      if (tf && tf.classList.contains('visible')) return true;
      if (window.MC_SESSION_LIVE && window.MC_SESSION_LIVE()) return true;   // #554
      return !!document.querySelector(
        '.ex-card.checked, .ss-ex.checked, .lift-card.checked, .mcl-ck.done, .set-check.done');
    } catch (e) { return false; }
  }

  // a fresh device pulls data the already-rendered page can't show; reload
  // once — but never mid-workout (S2). A pulled change can arrive from ANY
  // signed-in device (a second tab, another phone), and mc-sync.js had no
  // equivalent to mc-sw-update.js's hold: an unconditional reload here could
  // force-close a card and lose scroll position out from under an in-progress
  // set. Deferring costs nothing — this function is idempotent (pulledChange
  // stays true, the sessionStorage flag isn't set yet), so the
  // visibilitychange/focus listeners wired in start() below simply keep
  // re-checking it until the workout ends.
  function maybeReload() {
    if (!pulledChange) return;
    if (workoutInProgress()) return;
    try {
      // Once a minute, not once a visit: a phone left open all day would show
      // the first pull's news and never the evening's.
      if (Date.now() - (parseInt(sessionStorage.getItem('mc_sync_reloaded'), 10) || 0) < 60000) return;
      sessionStorage.setItem('mc_sync_reloaded', String(Date.now()));
      location.reload();
    } catch (e) {}
  }

  // S3: exactly what push() would upload right now, as plain row objects —
  // split out so keepaliveFlush() below can build the same payload without
  // going through the supabase-js client (which offers no way to attach
  // `keepalive` to its own fetch calls). Deliberately does not touch
  // `snapshot` — a fire-and-forget beacon has no confirmed response to
  // advance it from, and upsert makes re-sending the same rows via a later,
  // confirmed push() a harmless no-op.
  function pendingRows() {
    var rows = [];
    var ALL = syncableKeys();
    Object.keys(ALL).forEach(function (key) {
      var cur = readRaw(key);
      if (cur == null || quotaBlocked[key]) return;
      if (ALL[key] === 'setlog') {
        var localWhole = parse(cur);
        if (localWhole == null) return;
        var plan = computeSetlogPushOps(key, localWhole, snapshot);
        plan.ops.forEach(function (op) {
          rows.push({ user_id: user.id, store_key: op.storeKey, data: op.data,
                      updated_at: new Date().toISOString(), device_id: DEVICE });
        });
        return;
      }
      if (cur === snapshot[key]) return;
      var data = parse(cur);
      if (data == null) return;
      rows.push({ user_id: user.id, store_key: key, data: data,
                  updated_at: new Date().toISOString(), device_id: DEVICE });
    });
    return rows;
  }

  // S3: best-effort last-chance upload for a REAL unload (pagehide when the
  // page is actually being discarded, not just backgrounded/bfcached). The
  // normal push() path goes through the supabase-js client's own fetch
  // calls, which carry no `keepalive` flag — the browser is free to cancel a
  // not-yet-sent request the instant the page starts tearing down, silently
  // dropping whatever change triggered this flush (e.g. the last set of the
  // workout, logged right as the athlete taps away). `fetch(...,
  // {keepalive:true})` is specifically kept alive past unload for this case.
  // Talks to the PostgREST endpoint directly (supabase-js's own upsert()
  // has no keepalive option to pass through) using `client.supabaseUrl` /
  // `client.supabaseKey` — documented, commonly-relied-on public properties
  // of the supabase-js v2 client, but NOT exercised against a live Supabase
  // instance here (this sandbox has no network egress to one) — wrapped in
  // try/catch and never touching snapshot, so if that assumption is ever
  // wrong for a given client version, this best-effort addition degrades to
  // a silent no-op rather than a regression: the existing, unaffected
  // push()-on-pagehide call right after it is unchanged either way.
  function keepaliveFlush() {
    try {
      if (!client || !user || !accessToken) return;
      var rows = pendingRows();
      if (!rows.length) return;
      var url = client.supabaseUrl + '/rest/v1/' + TABLE;
      // The same condition putRow() sets: a goodbye upload cannot merge, so it
      // must not replace a row another device has written since.
      var send = function (method, query, prefer, body) {
        fetch(url + query, {
          method: method,
          keepalive: true,
          headers: {
            'Content-Type': 'application/json',
            apikey: client.supabaseKey,
            Authorization: 'Bearer ' + accessToken,
            Prefer: prefer
          },
          body: JSON.stringify(body)
        }).catch(function () {});
      };
      var fresh = rows.filter(function (row) { return !stamps[row.store_key]; });
      if (fresh.length) send('POST', '?on_conflict=user_id,store_key', 'resolution=ignore-duplicates,return=minimal', fresh);
      rows.forEach(function (row) {
        var at = stamps[row.store_key];
        if (!at) return;
        send('PATCH', '?user_id=eq.' + encodeURIComponent(row.user_id) + '&store_key=eq.' + encodeURIComponent(row.store_key) +
          '&updated_at=eq.' + encodeURIComponent(at), 'return=minimal',
          { data: row.data, updated_at: row.updated_at, device_id: row.device_id });
      });
    } catch (e) {}
  }

  function start() {
    // S2: pull, then push, THEN maybeReload — previously reload was
    // attempted before push() had a chance to run, and an unconditional
    // location.reload() can abort an in-flight/not-yet-sent upload, silently
    // dropping whatever local changes triggered the pull's merge in the
    // first place. Now the upload has already completed (or been given the
    // chance to) by the time a reload could possibly happen.
    pull()
      .then(function () { return push(); })
      .then(function () { maybeReload(); })
      .catch(function () {});
    // upload pending changes when the user leaves / hides the page. S3: the
    // keepalive beacon runs FIRST and synchronously on pagehide specifically
    // — it's the one that has to survive an actual unload; the normal
    // push() alongside it still helps in the bfcache/backgrounded case where
    // the page isn't really being destroyed and the async call can complete.
    var flush = function () { push().catch(function () {}); };
    window.addEventListener('pagehide', function () { keepaliveFlush(); flush(); });
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden') flush();
      else maybeReload();   // S2: drain a reload deferred by workoutInProgress()
    });
    window.addEventListener('focus', maybeReload);   // S2: same drain, tab regains focus
    setInterval(flush, PUSH_MS);
  }

  // ---- whose data is on this phone (fleet audit B-SEC-005) ------------------
  // Local stores carry no user id, so a phone handed to a second account used
  // to merge the first account's workouts into the second's rows. The account
  // that last synced here is recorded; a different account is asked first.
  var OWNER_KEY = 'mc_sync_owner_v1';
  // Device settings that say nothing about whose training this is survive a
  // clear; everything else under mc_ (logs, sets, body, drafts, the outbox,
  // the biometric credential, the error log) goes.
  var DEVICE_KEEP = ['mc_device_id', 'mc_theme_mode', 'mc_look_v1', 'mc_personal_theme_v1',
    'mc_tour_done_v1', 'mc_onboarded', 'mc_hints_seen_v1', 'mc_cal_collapsed',
    'mc_storage_persist_asked', 'mc_foodapi_cache_v1', 'mc_offline_prefetch_v1'];
  function hasAccountData() {
    var keys = syncableKeys();
    for (var k in keys) { if (readRaw(k) != null) return true; }
    return false;
  }
  function clearAccountData() {
    [localStorage, sessionStorage].forEach(function (st) {
      try {
        // Listed before any is removed.
        var keys = [], i;
        for (i = 0; i < st.length; i++) keys.push(st.key(i));
        keys.forEach(function (k) {
          if (k && k.indexOf('mc_') === 0 && DEVICE_KEEP.indexOf(k) < 0) st.removeItem(k);
        });
      } catch (e) {}
    });
    // The set-log crash journal replays today's ticks into an empty store.
    try { if (typeof indexedDB !== 'undefined') indexedDB.deleteDatabase('mc-setlog-journal'); } catch (e) {}
    snapshot = {};
  }
  function setsWaiting() {
    var v = parse(readRaw('mc_workout_logs_outbox_v1'));
    return Array.isArray(v) && v.length > 0;
  }
  function timed(p, ms) {
    return Promise.race([p, new Promise(function (r, no) { setTimeout(function () { no(new Error('timeout')); }, ms); })]);
  }
  function ask(msg, okLabel, danger) {
    if (window.MC_SHEET && window.MC_SHEET.confirm) return window.MC_SHEET.confirm(msg, { ok: okLabel, cancel: 'Not now', danger: !!danger });
    return Promise.resolve(window.confirm(msg));
  }
  // Resolves true when syncing u may go ahead.
  function ownerGate(u) {
    var owner = null;
    try { owner = localStorage.getItem(OWNER_KEY); } catch (e) {}
    var mark = function () { try { localStorage.setItem(OWNER_KEY, u.id); } catch (e) {} return true; };
    if (owner === u.id) return Promise.resolve(true);
    try { localStorage.removeItem(BASE_KEY); } catch (e) {}   // another account's
    // First sync recorded on this phone (or nothing to protect): it is yours.
    if (!owner || !hasAccountData()) return Promise.resolve(mark());
    var who = u.email || 'this account';
    return ask('This phone holds workouts from a different account. Remove them from this phone before ' + who + ' syncs? They stay in the account they came from.', 'Remove them', true)
      .then(function (clear) {
        if (clear) { clearAccountData(); return mark(); }
        return ask('Add this phone\'s workouts to ' + who + ' instead?', 'Add them').then(function (keep) {
          return keep ? mark() : false;   // neither: no sync this visit, asked again next time
        });
      })
      .catch(function () { return false; });
  }
  var declinedFor = null;   // "Not now" holds for the rest of this page
  function startFor(u) {
    if (declinedFor === u.id) return Promise.resolve();
    return ownerGate(u).then(function (go) {
      if (!go) { user = null; declinedFor = u.id; return; }
      user = u; start();
    });
  }

  // public hook for manual triggering / tests. kick() starts syncing after a
  // mid-session sign-in (e.g. from the account sheet) without a page reload.
  window.MC_SYNC = {
    pull: function () { return pull(); },
    push: function () { return push(); },
    status: function () {
      // S1: surfaces which stores are stuck (storage full, write failing) so
      // a future UI (e.g. mc-backup-status.js) can tell the user their data
      // isn't reaching other devices, instead of it failing invisibly.
      // S4: lastError likewise surfaces the last pull/push failure (e.g. an
      // auth error) instead of it being discarded with no trace.
      return { lastPush: status.lastPush, lastPull: status.lastPull,
               pending: pendingCount(), signedIn: !!user,
               blocked: Object.keys(quotaBlocked), lastError: lastError };
    },
    kick: function () {
      if (user || !client) return;
      MC_SB.currentUser().then(function (u) { if (u) return startFor(u); }).catch(function () {});
    },
    // B-SEC-005: "Sign out and remove data from this phone" — upload what is
    // pending first, so nothing the account has not seen is lost. Resolves
    // false, with nothing removed, when something could not be uploaded.
    clearAccountData: function () {
      if (!user) return Promise.resolve(!hasAccountData() && wipe());
      return timed(push().then(function () { return MC_SB.flushOutbox ? MC_SB.flushOutbox() : 0; }), 15000)
        .catch(function () {}).then(function () {
          return user && !pendingCount() && !setsWaiting() ? wipe() : false;
        });
      function wipe() {
        clearAccountData();
        try { localStorage.removeItem(OWNER_KEY); } catch (e) {}
        return true;
      }
    }
  };

  // S5 (partial): the only other 'online' listener in the whole app is
  // dashboard.html's cosmetic offline bar — nothing anywhere retries sync
  // when connectivity returns, so a session that hit a network error on
  // pull()/push() just sits there until the next periodic timer (up to
  // PUSH_MS away) or a manual reload. Reconnecting now retries immediately:
  // if sync had already started, re-run the cycle; if it never got a
  // chance to (client loaded, but currentUser()/start() didn't run yet —
  // e.g. that earlier attempt itself raced a flaky connection), kick() is
  // the same manual-sign-in-after-the-fact hook already used elsewhere.
  // NOT fixed here: if the Supabase SDK itself failed to load while
  // offline (loadSD() in mc-supabase.js), `client` stays null for the rest
  // of this page's life and no retry here can help — the SDK isn't in
  // sw.js's CACHE_URLS (it's fetched from cdn.jsdelivr.net at runtime), so
  // a first-ever offline load can never sync in that session at all. The
  // real fix is vendoring/self-hosting the SDK so it can be precached;
  // this sandbox has no network egress to cdn.jsdelivr.net to do that
  // (confirmed: CONNECT rejected by the egress proxy), so it's left as a
  // follow-up rather than attempted blind.
  window.addEventListener('online', function () {
    if (client && user) { pull().then(function () { return push(); }).catch(function () {}); }
    else if (client) { window.MC_SYNC.kick(); }
  });

  MC_SB.ready
    .then(function (c) {
      if (!c) return null;
      client = c;
      // S3/S4: keep accessToken current and react to real auth transitions.
      // TOKEN_REFRESHED: retry push() — anything that 401'd on a stale token
      // (previously silently discarded, see S4's lastError above) goes out
      // now instead of waiting for the next periodic flush. SIGNED_OUT:
      // clear `user` so a page left open past sign-out doesn't keep
      // uploading to (or reading) the previous account's rows — pull()/
      // push() both now guard on `!user` for exactly this case.
      try {
        c.auth.onAuthStateChange(function (event, session) {
          accessToken = (session && session.access_token) || null;
          if (event === 'TOKEN_REFRESHED') { push().catch(function () {}); }
          else if (event === 'SIGNED_OUT') { user = null; }
        });
      } catch (e) {}
      return MC_SB.currentUser();
    })
    .then(function (u) { if (u && client) return startFor(u); })
    .catch(function () {});
})();
