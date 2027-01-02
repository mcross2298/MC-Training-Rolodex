/* ==========================================================================
   mc-setlog.js  —  shared set/rep logger (single source of truth)
   --------------------------------------------------------------------------
   Renders the per-set WEIGHT/REPS logger under every exercise card, on every
   workout page, deterministically — replacing the per-page inline scripts that
   were rendering inconsistently. Hardened: does NOT depend on a page's #app
   watch-loop or render timing; runs on its own observer + retry passes.

   Compatibility (so nothing else breaks):
   - Persists to the SAME store ('mc_setlog_v1', keyed PID|exId, sets{sn:{w,r}})
     that the Finish-Workout module reads for history/PRs.
   - Each set's checkbox carries class .set-check and toggles .done, so the
     existing progress observer ("X / Y sets") and Finish-Workout counter pick
     it up with no change.
   - Removes any native .setlog-toggle/.setlog-wrap so there is exactly one
     logger, then renders its own (.mcl-*). Re-runs briefly to win any race
     with the late native render, which then no-ops.
   ========================================================================== */
(function () {
  // W0 — Node-side hook so CI can regression-test the REAL prescription
  // parser (same convention as mc-sync.js / mc-suggest.js) instead of a
  // transcribed copy that could drift from what ships. Placed above the
  // `window` guard on purpose: there is no window in Node, and the parser
  // functions are `function` declarations further down this same closure, so
  // hoisting has already defined them by the time this runs. See
  // tools/test-mc-setlog-plan.js and tools/check-set-schemes.js.
  if (typeof module !== 'undefined' && module.exports) {
    // Deliberately only the four functions that already existed before W1:
    // the tests assert the PUBLIC contract ("how many rows, targeting what"),
    // not this file's internal decomposition, so they run unchanged against
    // the old parser and the new one — which is what lets them be proven to
    // fail on the tree before the fix lands.
    module.exports = {
      setCount:   function () { return setCount.apply(null, arguments); },
      repFor:     function () { return repFor.apply(null, arguments); },
      parseDrop:  function () { return parseDrop.apply(null, arguments); },
      stripDrop:  function () { return stripDrop.apply(null, arguments); },
      // Added by Phase 2.3 so the "did this prescription state a set count"
      // question is testable against the real implementation.
      statesSetCount: function () { return statesSetCount.apply(null, arguments); },
      // Flagship readiness C / D-25: how a reduced day changes one exercise's
      // row counts, so the schedule generator's deload check measures what
      // the logger actually builds instead of a copy of the rule.
      reduceFor: function () { return reduceFor.apply(null, arguments); },
      unitOf: function () { return unitOf.apply(null, arguments); }
    };
    return;
  }
  if (window.__mcSetlog) return;
  window.__mcSetlog = true;

  var SK  = 'mc_setlog_v1';
  // PID namespaces persistence per program. Custom "Build Your Own" workouts run
  // through run-workout.html and set window.MC_PID_OVERRIDE so each saved workout
  // keeps its own logging history instead of colliding on the shared filename.
  var PID = (window.MC_PID_OVERRIDE || location.pathname.split('/').pop().replace('.html', ''));
  // Which workout a cloud row belongs to: this page, this day. That is the set
  // log's own identity, so a reload or a second phone writes to the SAME row.
  // It used to be random per page load, and then unticking or discarding after
  // a reload deleted nothing, and the row put the set back.
  // Then the workout, where one page holds several: two of them on one day can
  // share a lift, and the second used to overwrite the first's rows.
  function sessionId(day, wk) {
    var part = weekPart(wk === undefined ? weekTag() : wk);
    return PID + '|' + (day || dayStamp()) + (part ? '|' + part : '');
  }
  // A lift the workout holds twice ("x-push-up-1") is one exercise to the cloud,
  // so its second card's sets are numbered from 101 there.
  function cloudSn(exId, name, slot) {
    var base = 'x-' + (String(name).trim().replace(/\s+/g, '-').toLowerCase() || 'ex');
    var occ = exId.indexOf(base + '-') === 0 ? parseInt(exId.slice(base.length + 1), 10) || 0 : 0;
    return occ * 100 + parseInt(slot, 10);
  }

  // ---- friction in the gym (autonomy-exec-roadmap.md Part 2) ---------------
  // The 12-month measure the owner chose: seconds from opening a workout to
  // its first ticked set, and taps per logged set (apart for a set ticked with
  // the suggestion unchanged, the one-tap case). Taps are counted in memory
  // and written once per tick, so a rest's runtime counters don't move. Only
  // whole seconds and counts are kept, per phone and week, never which
  // screen or which lift. mc-usage.js reads it on Stats.
  var USAGE_KEY = 'mc_usage_v1', USAGE_T0 = Date.now(), usageTaps = 0, USAGE_KEEP_MS = 400 * 864e5;
  try { document.addEventListener('pointerdown', function () { usageTaps++; }, true); } catch (e) {}
  function usageMonday(t) {
    var d = new Date(t); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    var L = _mcLog(); return (L && L.dayKey) ? L.dayKey(d) : d.toISOString().slice(0, 10);
  }
  function sessionStarted() {
    var store = st(), today = dayStamp(), hit = false;
    Object.keys(store).forEach(function (k) {
      if (hit || k.indexOf(PID + '|') !== 0) return;
      var sess = (store[k] || [])[0];
      if (sess && sess.d === today && sess.sets && Object.keys(sess.sets).length) hit = true;
    });
    return hit;
  }
  function usageRecord(first, ghost) {
    try {
      var dev = localStorage.getItem('mc_device_id') || 'this-device', now = Date.now();
      var all = JSON.parse(localStorage.getItem(USAGE_KEY) || '{}');
      if (!all || typeof all !== 'object' || Array.isArray(all)) all = {};
      var me = all[dev] && typeof all[dev] === 'object' ? all[dev] : {};
      var weeks = me.weeks && typeof me.weeks === 'object' ? me.weeks : {};
      var mk = usageMonday(now);
      var w = weeks[mk] || { sessions: 0, firstSetSecs: [], taps: 0, sets: 0, ghostSets: 0, ghostTaps: 0 };
      if (first) {
        w.sessions++;
        w.firstSetSecs = (w.firstSetSecs || []).concat(Math.round((now - USAGE_T0) / 1000)).slice(-60);
      }
      w.sets++; w.taps += usageTaps;
      if (ghost) { w.ghostSets++; w.ghostTaps += usageTaps; }
      usageTaps = 0;
      weeks[mk] = w;
      var cut = usageMonday(now - USAGE_KEEP_MS);
      Object.keys(weeks).forEach(function (k) { if (k < cut) delete weeks[k]; });
      all[dev] = { ts: now, weeks: weeks };
      ((window.MC_LOG&&MC_LOG.writeStore)?MC_LOG.writeStore(USAGE_KEY,JSON.stringify(all)):localStorage.setItem(USAGE_KEY,JSON.stringify(all)));
    } catch (e) {}
  }

  // A-9: PR-check local high-water mark. getMaxWeight() was called before
  // EVERY checked set to learn the historical max for that exercise — a real
  // network round trip on the hottest path in the app, to answer a question
  // that only changes when THIS session sets a new PR. In-memory only (not
  // persisted): a fresh page load re-seeds from the server once per exercise
  // the first time it matters, which is correct — this cache exists to avoid
  // repeat queries within one session, not to second-guess the server's
  // cross-device truth. undefined = not yet seeded; null = seeded, no prior
  // max; a number = seeded, known max.
  var _prCache = {};
  function prCacheKey(exName) { return String(exName || '').toLowerCase(); }
  function localMaxP(exName) {
    var k = prCacheKey(exName);
    if (k in _prCache) return Promise.resolve(_prCache[k]);
    if (!window.MC_SB || !MC_SB.getMaxWeight) return Promise.resolve(null);
    return MC_SB.getMaxWeight(exName).then(function (v) { _prCache[k] = v; return v; });
  }
  function noteMax(exName, w) {
    var k = prCacheKey(exName);
    if (w && (!(k in _prCache) || _prCache[k] === null || w > _prCache[k])) _prCache[k] = w;
  }

  // ---- storage (shape-compatible with the Finish-Workout module) ---------
  // FIX-06 (roadmap Phase 5.1): the day key carries a year now. The whole
  // migration happens HERE, in the one read path, rather than at 8 comparison
  // sites: st() hands every caller a store whose session keys are already
  // ISO, so `sess.d === dayStamp()` keeps working unchanged and a legacy
  // "Sep 11" cannot be compared against a dated key and read as a different
  // day. withStore() writes that same normalised object back, so the store on
  // disk converges on the first save without a separate one-shot migration
  // to sequence, and a legacy entry arriving later from sync is upgraded on
  // the next read rather than slipping past a migration that already ran.
  //
  // JSON.parse already walks the whole structure, so the extra pass is a
  // constant factor on something that was O(n) to begin with — and it is
  // in-memory only, so the storageReads figure the K-3.1 perf budget watches
  // is untouched.
  function _mcLog() {
    // Resolved lazily, never captured at parse time — the same reason
    // mc-exercise-trends.js does this. mc-log-read.js is on all 79 pages that
    // load this file (checked), but <script> order across them is not a
    // contract this file can rely on at parse time.
    if (typeof window !== 'undefined' && window.MC_LOG) return window.MC_LOG;
    try { return require('./mc-log-read.js'); } catch (e) { return null; }
  }
  function st() {
    var v;
    try { v = JSON.parse(localStorage.getItem(SK) || '{}'); } catch (e) { return {}; }
    if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
    var L = _mcLog();
    if (L && L.normalizeSessions) {
      for (var k in v) if (Array.isArray(v[k])) v[k] = L.normalizeSessions(v[k]);
    }
    return v;
  }
  function ek(id) { return PID + '|' + id; }
  function dayStamp() {
    var L = _mcLog();
    // No silent fallback to the old label: a page that somehow lacks
    // mc-log-read.js must not start writing a SECOND key format into a store
    // every other page reads as dated. The local ISO format is one line and
    // deliberately not routed through check-single-impl.js — it is a format
    // of last resort, not a second implementation anyone calls.
    if (L && L.sessionDay) return L.sessionDay(PID);   // past midnight, still last night's workout (#571)
    var d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') +
           '-' + String(d.getDate()).padStart(2, '0');
  }
  function dayLabel(d) {
    var L = _mcLog();
    return (L && L.dayLabel) ? L.dayLabel(d) : String(d == null ? '' : d);
  }

  // ---- FIX-01 (audit L-01): serialise every write to the shared store -----
  // save() used to read the WHOLE store, mutate it and write it back with no
  // lock and no re-read. Two tabs of the same program page interleaving that
  // sequence means the second write is computed from a snapshot taken before
  // the first, so it silently overwrites it. Measured on the pre-fix build:
  // ten sets accepted across two tabs, five persisted; the single-tab control
  // lost nothing. No error, no warning, and each tab shows a correct count.
  //
  // Two mechanisms are needed here, and the second one is not obvious.
  //
  // 1. A Web Lock around the whole read-modify-write. localStorage is
  //    synchronous within a page but nothing coordinates two pages, and only
  //    two of the 43 modules that write browser storage listen for cross-tab
  //    changes (neither is this one).
  //
  // 2. A broadcast of each committed set, replayed into every later write.
  //    THE LOCK ALONE IS NOT ENOUGH, which was measured rather than assumed:
  //    two tabs doing 100 locked read-modify-writes on one key still lost
  //    one, while the same test without the lock lost fifty. Web Locks order
  //    the CODE; they do not flush another renderer process's localStorage
  //    cache, so a read taken inside the lock can still miss a write the
  //    other tab has already made. Re-applying the recently committed sets on
  //    every write repairs exactly that hole: a snapshot that came back stale
  //    gets the missing entries put back before it is written out again.
  //
  // Taking the lock also makes the write asynchronous, which matters because
  // lsess()/lset() read the store back. The same _recent list doubles as the
  // in-memory view for those reads — layered ON TOP of a fresh read, never
  // instead of it, so it can only add a pending value, never hide one.
  var RECENT_MS = 60000;
  var _recent = [];         // {k, d, sn, entry, ts} — this tab's and its peers'

  function noteRecent(rec) {
    var cut = Date.now() - RECENT_MS;
    _recent = _recent.filter(function (r) {
      return r.ts >= cut && !(r.k === rec.k && r.sn === rec.sn && r.d === rec.d);
    });
    _recent.push(rec);
  }

  // Peers announce their commits here. The storage event alone cannot carry
  // this: it fires with the whole serialised blob, which is the very value
  // that may be stale.
  var _bc = null;
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      _bc = new BroadcastChannel(SK);
      _bc.onmessage = function (ev) {
        var rec = ev && ev.data;
        if (!rec) return;
        if (rec.forget) {
          _recent = _recent.filter(function (r) { return r.k.indexOf(rec.forget) !== 0; });
          return;
        }
        if (!rec.k || rec.sn == null) return;
        noteRecent({ k: rec.k, d: rec.d, sn: rec.sn, entry: rec.entry, ts: rec.ts || Date.now() });
        _stCache = null;
        if (window.MC_SCAN && MC_SCAN.schedule) MC_SCAN.schedule();
      };
    }
  } catch (e) { _bc = null; }

  // Put every recently committed set back into a snapshot that may have been
  // read stale. Oldest first, so the newest value for a slot wins.
  function replayRecent(s) {
    _recent.slice().sort(function (a, b) { return a.ts - b.ts; }).forEach(function (r) {
      // R1 / D-03: an untick is a record too (entry null), so a write that
      // read a stale snapshot cannot put an unticked set back.
      if (r.entry == null) { dropSet(s, r); return; }
      if (!s[r.k]) s[r.k] = [];
      var sess = s[r.k][0];
      // B-ENG-008: a journal record from last night belongs to its own day's
      // session, which may sit beneath one already logged today.
      if (sess && sess.d !== r.d) {
        var older = sessFor(s[r.k], r.d);
        if (older) { older.sets[r.sn] = r.entry; return; }
        if (isoDay(r.d) && isoDay(sess.d) && r.d < sess.d) {
          var pos = 0;
          while (pos < s[r.k].length && isoDay(s[r.k][pos].d) && s[r.k][pos].d > r.d) pos++;
          if (pos >= 5) return;                             // older than the five kept
          var mid = { d: r.d, sets: {}, ts: r.ts || Date.now() };
          mid.sets[r.sn] = r.entry;
          s[r.k].splice(pos, 0, mid);
          s[r.k] = keepSessions(s[r.k]);
          return;
        }
      }
      if (!sess || sess.d !== r.d) {
        // EN-10 / FIX-06: `d` WAS a day label with no year, so a merge across
        // two devices had nothing to order by and its five-session cap fell
        // on encounter order — dropping a NEW session in favour of five old
        // ones. EN-10 added the numeric `ts` below as the first half of the
        // repair; Phase 5.1 finished it by dating `d` itself, so the ordering
        // no longer depends on every entry in the list happening to carry a
        // stamp. `ts` stays: it is what dates a LEGACY entry during the
        // upgrade, and it is finer than a day. See mc-sync.js's mergeSetlog().
        sess = { d: r.d, sets: {}, ts: Date.now() };
        s[r.k].unshift(sess);
        s[r.k] = keepSessions(s[r.k]);
      }
      sess.sets[r.sn] = r.entry;
    });
  }

  // Removes one set from today's session for an exercise. A session left
  // with no sets is removed too, so history never shows an empty day and the
  // five-session cap does not spend a slot on one.
  function dropSet(s, r) {
    var list = s[r.k];
    var top = Array.isArray(list) ? sessFor(list, r.d) : null;
    if (!top || !top.sets || !(r.sn in top.sets)) return;
    delete top.sets[r.sn];
    if (!Object.keys(top.sets).length) {
      list.splice(list.indexOf(top), 1);
      if (!list.length) delete s[r.k];
    }
  }
  function isoDay(d) { return typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d); }
  function sessFor(list, d) {
    for (var i = 0; i < (list || []).length; i++) if (list[i] && list[i].d === d) return list[i];
    return null;
  }
  // The day before a YYYY-MM-DD stamp, in local time.
  function dayBefore(d) {
    if (!isoDay(d)) return null;
    var x = new Date(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10) - 1);
    return x.getFullYear() + '-' + ('0' + (x.getMonth() + 1)).slice(-2) + '-' + ('0' + x.getDate()).slice(-2);
  }

  // forget() drops recent records for a page. Discard needs it: without it
  // replayRecent() would faithfully put back the very sets the athlete just
  // threw away, which is the opposite of what discard means.
  function forgetRecent(pagePrefix) {
    var pre = pagePrefix + '|';
    _recent = _recent.filter(function (r) { return r.k.indexOf(pre) !== 0; });
    // T2.2: the crash journal holds the same sets, and would replay a
    // discarded workout on the next load.
    try { journalForget(pre); } catch (e) {}
    try { if (_bc) _bc.postMessage({ forget: pre, ts: Date.now() }); } catch (e) {}
  }

  // ---- roadmap Phase 5.3 (manual scenario M7): a full store, visibly ------
  // The guarded writer and its banner live in mc-log-read.js now (flagship
  // readiness R1 / D-38): three conditioning pages bank workouts without
  // loading this file, so they wrote with no warning at all. Every page that
  // writes a session store loads mc-log-read.js, and this resolves it at call
  // time, as the day key already does. Published as MCSetlogUtil.writeStore()
  // too, for the callers that already reach for it there.
  function writeStore(key, value) {
    var L = _mcLog();
    if (L && L.writeStore) return L.writeStore(key, value);
    // mc-log-read.js missing: still write, and still report the failure.
    try { localStorage.setItem(key, value); return true; } catch (e) { return false; }
  }

  function withStore(mutate, opts) {
    var replay = !(opts && opts.replay === false);
    function run() {
      var s = st();
      try { if (mutate) mutate(s); } catch (e) { return; }
      if (replay) replayRecent(s);
      writeStore(SK, JSON.stringify(s));   // Phase 5.3: warns for real now
    }
    if (typeof navigator !== 'undefined' && navigator.locks && navigator.locks.request) {
      return navigator.locks.request(SK, run).catch(function () { run(); });
    }
    run();
    return Promise.resolve();
  }

  function save(exId, sn, w, r, rpe, name, from, pr, scheme, unit) {
    var k = ek(exId), d = dayStamp();
    var entry = { w: w, r: r };
    if (rpe) entry.rpe = rpe;          // optional — older readers ignore it
    // The best this set beat, when it was a new one, so a reload can repaint
    // the PR line: prCheck() cannot be re-run then, because by then this set
    // and any heavier one ticked after it are part of "today".
    if (pr) entry.pr = pr.prev;
    // R4 / D-11: the lift's readable name, so a finished workout can bank
    // "Incline DB Press" instead of this key's segment. Kept on the SET, not
    // the session: mc-sync.js's mergeSetlog() rebuilds each session as
    // {d, sets, ts} but copies a set entry whole, so this survives a merge,
    // the cross-tab replay and the locked write with no change to any of them.
    if (name) entry.n = name;
    if (unit) entry.u = unit;          // r is seconds or minutes, not reps
    if (scheme) entry.sc = scheme;     // sets x reps it was done under: lastLike()
    if (from) entry.sw = from;         // R5: swapped from — shown in History
    // The training style, unless the program is trained as written (mc-style.js).
    if (window.MC_STYLE && MC_STYLE.on !== 'written') {
      entry.st = MC_STYLE.on;
      if (!MC_STYLE.forLift(exId)) entry.ks = 1;   // the style leaves this lift as written
    }
    // Phase T1.5: which week of a multi-week program this was ticked on.
    // The history key names the exercise, not the week (Phase 2.1), so a
    // week-1 tick also painted on week 2's same lift. Repainting reads this.
    var wkt = weekTag();
    if (wkt) entry.wk = wkt;
    // Which workout, in words and as a program day, so finishing from another
    // tab, day or the list still files it where it was trained.
    try {
      var here = _mcLog().splitOf();
      if (here && here.split) entry.sl = here.split;
      if (here && here.day) entry.dy = here.day;
    } catch (e) {}
    // Phase T1.8: logged in the program's scheduled deload week, so the
    // progression engine can read past it (mc-suggest.js completedSessions).
    try { if (deloadNow()) entry.dl = 1; } catch (e) {}
    // When the tick happened. mc-sync.js's mergeSetlog() compares it with an
    // untick record (mc_setlog_deleted_v1): a set ticked AFTER its untick
    // was re-ticked and stays; one ticked before it was taken back.
    //
    // Never stamped at or before an untick of this set that this device has
    // already seen (see causalStamp()): a re-tick on a phone whose clock runs
    // behind the device that unticked would otherwise carry an EARLIER time
    // than the untick, and the merge would take the set back.
    var slot = slotFor(todaySets(exId), sn, wkt);
    entry.t = causalStamp(untickTs(k, d, slot));
    var rec = { k: k, d: d, sn: slot, entry: entry, ts: entry.t };
    noteRecent(rec);
    journal(rec);
    try { if (_bc) _bc.postMessage(rec); } catch (e) {}
    withStore(null);                   // replayRecent() carries the new entry
  }

  // The answer to "How did that feel?", on a set already logged. It is one
  // field of that set, never a new save of it: re-saving from the row dropped
  // whatever the caller forgot to pass, which turned a hold's seconds into
  // reps and wiped a new best (total audit F-034). `t` stays the tick's own.
  function saveEffort(exId, sn, rpe) {
    var cur = lset(exId, sn), sess = lsess(exId);
    if (!cur || !sess || sess.d !== dayStamp()) return;
    var entry = {}, f;
    for (f in cur) if (f !== 'rpe') entry[f] = cur[f];
    if (rpe) entry.rpe = rpe;
    var rec = { k: ek(exId), d: sess.d, sn: slotFor(sess.sets, sn, weekTag()), entry: entry, ts: Date.now() };
    if (cur.t >= rec.ts) rec.ts = cur.t + 1;     // ticked on a phone whose clock runs ahead
    noteRecent(rec);
    journal(rec);
    try { if (_bc) _bc.postMessage(rec); } catch (e) {}
    withStore(null);
  }

  // R1 / D-03: unticking a set used to remove its cloud row and re-arm the
  // pending draft, and leave the set itself in mc_setlog_v1 — so Finish
  // banked it anyway, and it fed progression and history as if it had been
  // lifted. Same path as save(): a recent record (with no entry) broadcast to
  // peers and replayed into the locked write.
  function unsave(exId, sn) {
    // Stamped after the tick it removes, whatever this device's clock says:
    // that tick may have been made on another device whose clock runs ahead.
    var slot = slotFor(todaySets(exId), sn, weekTag());
    var cur = lsess(exId), curSet = cur && cur.sets ? cur.sets[slot] : null;
    var rec = { k: ek(exId), d: dayStamp(), sn: slot, entry: null, ts: causalStamp(curSet && curSet.t) };
    noteRecent(rec);
    journal(rec);
    try { if (_bc) _bc.postMessage(rec); } catch (e) {}
    withStore(null);
    recordUntick(rec);
  }

  // ---- the crash journal (flagship readiness R1 step 9, Phase T2.2) -------
  // localStorage reaches the disk on the browser's schedule, not the page's:
  // measured with GO_LIVE/flagship-audit/scenarios/fa-kill-window.js, a set
  // ticked 0.3 s or 1.5 s before the process was killed was gone after the
  // relaunch. A signed-in athlete gets it back from the cloud (FIX-02); a
  // signed-out one had no other copy. So every tick and untick is also
  // written to IndexedDB with durability 'strict', which completes only once
  // the write is on disk, and the next load replays any record the set log
  // is missing through the same locked, replayed write a tick uses.
  //
  // It is a journal, not a second store: only today's records are kept, a
  // record the set log already reflects is a no-op, and everything still
  // reads mc_setlog_v1. Where IndexedDB is unavailable (some private modes)
  // every call here is a silent no-op, which is the behaviour before it.
  var JDB = 'mc-setlog-journal', JOS = 'recs';
  var _jdb = null;
  function jopen() {
    if (_jdb) return _jdb;
    _jdb = new Promise(function (resolve) {
      try {
        if (typeof indexedDB === 'undefined' || !indexedDB) return resolve(null);
        var rq = indexedDB.open(JDB, 1);
        rq.onupgradeneeded = function () {
          try { rq.result.createObjectStore(JOS, { keyPath: 'id' }); } catch (e) {}
        };
        rq.onsuccess = function () { resolve(rq.result); };
        rq.onerror = rq.onblocked = function () { resolve(null); };
      } catch (e) { resolve(null); }
    });
    return _jdb;
  }
  function jtx(db, mode) {
    try { return db.transaction(JOS, mode, { durability: 'strict' }); }
    catch (e) { return db.transaction(JOS, mode); }   // a browser without the option
  }
  function journal(rec) {
    jopen().then(function (db) {
      if (!db) return;
      try {
        jtx(db, 'readwrite').objectStore(JOS).put({
          id: rec.k + '|' + rec.d + '|' + rec.sn, k: rec.k, d: rec.d, sn: rec.sn, entry: rec.entry, ts: rec.ts
        });
      } catch (e) {}
    });
  }
  // Discard (via forgetRecent): drop every record for the page, so what the
  // athlete threw away is not put back.
  function journalForget(pre) {
    jopen().then(function (db) {
      if (!db) return;
      try {
        var os = jtx(db, 'readwrite').objectStore(JOS), rq = os.getAllKeys();
        rq.onsuccess = function () {
          (rq.result || []).forEach(function (id) { if (String(id).indexOf(pre) === 0) os.delete(id); });
        };
      } catch (e) {}
    });
  }
  // On load: put back what the set log lost, and drop records from other
  // days. Returns how many records it replayed (for the tests).
  function replayJournal() {
    return jopen().then(function (db) {
      if (!db) return 0;
      return new Promise(function (resolve) {
        var recs = [];
        try {
          var t = jtx(db, 'readonly'), rq = t.objectStore(JOS).getAll();
          rq.onsuccess = function () { recs = rq.result || []; };
          t.oncomplete = function () { resolve(recs); };
          t.onerror = t.onabort = function () { resolve([]); };
        } catch (e) { resolve([]); }
      }).then(function (recs) {
        // Today's records, and last night's (B-ENG-008): a set ticked at
        // 23:58 whose write was lost must survive the app reopening at 00:01.
        var today = dayStamp(), yday = dayBefore(today), store = st(), stale = [], todo = [];
        recs.forEach(function (r) {
          if (!r || !r.k || r.sn == null) return;
          if (r.d !== today && r.d !== yday) { stale.push(r.id); return; }
          if (r.k.indexOf(PID + '|') !== 0) return;          // another page's: it replays there
          var top = Array.isArray(store[r.k]) ? sessFor(store[r.k], r.d) : null;
          var cur = (top && top.sets) ? top.sets[r.sn] : null;
          if (r.entry == null) { if (cur && !(cur.t > r.ts)) todo.push(r); }
          else if (!cur || (cur.t || 0) < r.ts) todo.push(r);
        });
        if (stale.length) {
          try { var w = jtx(db, 'readwrite').objectStore(JOS); stale.forEach(function (id) { w.delete(id); }); } catch (e) {}
        }
        if (!todo.length) return 0;
        todo.forEach(function (r) { noteRecent({ k: r.k, d: r.d, sn: r.sn, entry: r.entry, ts: r.ts }); });
        return Promise.resolve(withStore(null)).then(function () {
          // Repaint what is already on screen; anything built later reads the
          // repaired store through the usual restore.
          todo.forEach(function (r) {
            if (r.d !== dayStamp()) return;                  // another day's: in the store, not on this screen
            var exId = r.k.slice(PID.length + 1);
            // A week slot ("2@3") is set 2's row, and only on week 3's screen.
            if (String(r.sn).indexOf('@') >= 0 && slotFor(lsess(exId) && lsess(exId).sets, baseSn(r.sn), weekTag()) !== String(r.sn)) return;
            var row = document.getElementById('mclr-' + cssId(exId) + '-' + baseSn(r.sn));
            if (!row) return;
            if (r.entry) paintLoggedRow(row);
            else {
              var ck = row.querySelector('.mcl-ck');
              if (ck && ck.classList.contains('done')) {
                ck.classList.remove('done'); ck.textContent = '\u2610'; ck.setAttribute('aria-checked', 'false');
                row.classList.remove('done-row');
              }
            }
            var card = row.closest('.ex-card, .ss-ex, .ex-item, .lift-card');
            if (card) updateCountByCard(card);
          });
          if (window.MC_SCAN && MC_SCAN.schedule) MC_SCAN.schedule();
          return todo.length;
        });
      });
    }).catch(function () { return 0; });
  }

  // An untick used to reach only THIS device's store. mergeSetlog() unions
  // set numbers, so the other device's copy (or the server's, if this device
  // reloaded before pushing) put the set straight back on the next pull. The
  // record travels on its own synced store, the shape mc_workout_log_deleted_v1
  // uses for deleted workouts: { 'key|day|set': { ts } }. Records older than
  // the set log can hold are pruned here, so the store stays small.
  var UNTICK_KEY = 'mc_setlog_deleted_v1';
  var UNTICK_KEEP_MS = 120 * 86400000;

  // Clock skew (the residual N3 left recorded). A tick's `t` and an untick's
  // `ts` come from two devices' clocks, and mergeSetlog() orders them by
  // comparing the two numbers. If the device that unticks runs behind the one
  // that ticked, the untick carries the smaller number and loses: the set
  // comes back on the next pull. The order that matters is CAUSAL -- an untick
  // is always of a tick its device has in hand, and a re-tick follows an
  // untick only if its device has the record -- so each stamp is taken as
  // max(now, the stamp it follows + 1), the rule of a Lamport clock. Two edits
  // neither device had seen yet still fall back to wall-clock order; there is
  // no "after" between them to preserve.
  function causalStamp(after) {
    var now = Date.now();
    return (typeof after === 'number' && after >= now) ? after + 1 : now;
  }
  function untickTs(k, d, sn) {
    try {
      var m = JSON.parse(localStorage.getItem(UNTICK_KEY) || '{}');
      var r = m && typeof m === 'object' ? m[k + '|' + d + '|' + sn] : null;
      return r && typeof r.ts === 'number' ? r.ts : 0;
    } catch (e) { return 0; }
  }
  function recordUntick(rec) { recordUnticks([rec]); }
  function recordUnticks(recs) {
    try {
      var m = JSON.parse(localStorage.getItem(UNTICK_KEY) || '{}');
      if (!m || typeof m !== 'object' || Array.isArray(m)) m = {};
      var cut = Date.now() - UNTICK_KEEP_MS;
      Object.keys(m).forEach(function (k) { if (!m[k] || !(m[k].ts > cut)) delete m[k]; });
      recs.forEach(function (rec) { m[rec.k + '|' + rec.d + '|' + rec.sn] = { ts: rec.ts }; });
      writeStore(UNTICK_KEY, JSON.stringify(m));
    } catch (e) {}
  }

  // This lift's sessions on this page, whichever way its name is spelled.
  function histOf(exId) {
    var L = _mcLog(), all = st();
    return (L && L.liftHistory) ? L.liftHistory(all, ek(exId)) : (all[ek(exId)] || []);
  }
  function liftKey(n) {
    var L = _mcLog();
    return (L && L.liftKey) ? L.liftKey(n) : String(n || '').trim().toLowerCase();
  }
  function lsess(exId) {
    var k = ek(exId);
    var sess = histOf(exId)[0] || null;
    var mine = _recent.filter(function (r) { return r.k === k; });
    if (!mine.length) return sess;
    var d = mine[mine.length - 1].d;
    var out = { d: (sess && sess.d === d) ? sess.d : d, sets: {} };
    if (sess && sess.d === d) {
      Object.keys(sess.sets || {}).forEach(function (sn) { out.sets[sn] = sess.sets[sn]; });
    }
    mine.sort(function (a, b) { return a.ts - b.ts; }).forEach(function (r) {
      if (r.d !== out.d) return;
      if (r.entry == null) delete out.sets[r.sn];
      else out.sets[r.sn] = r.entry;
    });
    return out;
  }
  function keepSessions(list) {
    var L = _mcLog();
    return (L && L.keepSessions) ? L.keepSessions(list) : list.slice(0, 5);
  }
  // The prescription a set is logged under, from the chip mc-suggest.js judges.
  function schemeOf(card) {
    var se = card.querySelector('.ex-sets, [data-field="sets"], .lift-meta');
    return se ? se.textContent.trim().slice(0, 40) : '';
  }
  // Set `sn` from the last time this lift was done at today's sets and reps:
  // what the boxes pre-fill. A session with no scheme on record counts, as it
  // always has. No match means empty boxes, not a heavy week's load.
  function lastLike(exId, sn, scheme) {
    var L = _mcLog(), sess = lsess(exId);
    if (!sess || sess.d === dayStamp() || !scheme || !L || !L.schemeKey) return lset(exId, sn);
    var want = L.schemeKey(scheme), hist = histOf(exId);
    for (var i = 0; i < hist.length; i++) {
      if (L.sameStyle && !L.sameStyle(hist[i], exId)) continue;
      var got = L.sessionScheme(hist[i]);
      if (!got || got === want) return (hist[i].sets && hist[i].sets[String(sn)]) || null;
    }
    return null;
  }
  function lset(exId, sn) {
    var sess = lsess(exId);
    if (!sess) return null;
    var slot = (sess.d === dayStamp()) ? slotFor(sess.sets, sn, weekTag()) : String(sn);
    return sess.sets[slot] || null;
  }

  // ---- the in-session PR moment (flagship readiness R6) --------------------
  // A new best used to be noticed only by a push notification -- signed in,
  // after a cloud round trip, on the lock screen rather than the set that
  // earned it. This is the local moment: the row, a haptic and an
  // announcement, from this device's own history, so it needs no account.
  //
  // The same rule as the cloud PR (audit G-03): a first-ever log of a lift is
  // a baseline, not a record, so there must be an EARLIER session to beat.
  // And the bar is the best of the earlier sessions AND today's other sets,
  // so a second set at the same new weight is not a second PR.
  function bestBefore(exId) {
    // The lift, not the page: the same exercise logged on another program
    // counts, so a real jump on a lift trained elsewhere is not an outlier.
    var d = dayStamp(), all = st(), want = liftKey(exId), best = 0;
    Object.keys(all).forEach(function (key) {
      if (liftKey(key.slice(key.indexOf('|') + 1)) !== want) return;
      var hist = all[key];
      (Array.isArray(hist) ? hist : []).forEach(function (sess) {
        if (!sess || sess.d === d || !sess.sets || typeof sess.sets !== 'object') return;
        Object.keys(sess.sets).forEach(function (k) {
          var v = parseFloat(sess.sets[k] && sess.sets[k].w);
          if (v > best && v <= MAX_SET_LB) best = v;
        });
      });
    });
    return best;
  }
  function prCheck(exId, sn, wVal) {
    var w = parseFloat(wVal);
    if (!(w > 0)) return null;
    // The lift on any page, as the finished workout counts it (F-037).
    var prev = bestBefore(exId), today = 0;
    if (!(prev > 0)) return null;
    var cur = lsess(exId);
    if (cur && cur.d === dayStamp()) Object.keys(cur.sets || {}).forEach(function (k) {
      if (+k === sn) return;
      var v = parseFloat(cur.sets[k] && cur.sets[k].w);
      if (v > today) today = v;
    });
    return w > Math.max(prev, today) ? { w: w, prev: prev } : null;
  }
  function announce(msg) {
    var live = document.getElementById('mclLive');
    if (!live) {
      live = document.createElement('div');
      live.id = 'mclLive';
      live.setAttribute('aria-live', 'polite');
      live.style.cssText = 'position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;';
      document.body.appendChild(live);
    }
    live.textContent = '';
    setTimeout(function () { live.textContent = msg; }, 50);
  }
  function markPR(row, pr, name, quiet) {
    clearPR(row);
    row.classList.add('mcl-pr');
    var line = document.createElement('div');
    line.className = 'mcl-pr-line';
    line.textContent = '\uD83C\uDFC6 New best \u2014 ' + pr.w + ' lb, up from ' + pr.prev;
    row.appendChild(line);
    if (quiet) return;               // a repaint, not the moment itself
    announce('New personal record' + (name ? ' on ' + name : '') + ': ' + pr.w +
             ' pounds, up from ' + pr.prev + '.');
  }
  function clearPR(row) {
    if (!row || !row.classList.contains('mcl-pr')) return;
    row.classList.remove('mcl-pr');
    var line = row.querySelector('.mcl-pr-line');
    if (line) line.parentNode.removeChild(line);
  }

  // ---- A-10: typed-but-unchecked values survive a reload -------------------
  // Nothing persisted a weight/reps field until the checkbox was tapped —
  // onCheck() was the only path into storage. An interrupted set (a mid-
  // session sign-in reload via mc-sync.js, the SW's forced deploy reload, a
  // dropped phone) erased whatever the athlete had just typed, and worse:
  // the next reload's carry-down would then repopulate the empty field with
  // the PREVIOUS set's number, nudging the athlete toward the wrong load.
  // Separate small store, not folded into mc_setlog_v1 — these are drafts,
  // not committed sets, and must never appear in history/PR/Supabase logic.
  // Pruned by age the same way mc_session_v1 is, since an abandoned exercise
  // should not hold a stale pending value forever.
  var PK = 'mc_setlog_pending_v1';
  var PENDING_MAX_AGE = 12 * 3600 * 1000;
  function readPending() {
    var p; try { p = JSON.parse(localStorage.getItem(PK) || '{}') || {}; } catch (e) { p = {}; }
    var now = Date.now(), changed = false;
    Object.keys(p).forEach(function (k) {
      if (!p[k] || (now - (p[k].ts || 0)) > PENDING_MAX_AGE) { delete p[k]; changed = true; }
    });
    // Deliberately NOT writeStore(): this write only ever SHRINKS the store,
    // so a quota failure here loses nothing and warning about it would point
    // the athlete at the one write that was trying to free space.
    if (changed) try { localStorage.setItem(PK, JSON.stringify(p)); } catch (e) {}
    return p;
  }
  function pendingKey(exId, sn) { return PID + '|' + exId + '|' + sn; }
  function getPending(exId, sn) { return readPending()[pendingKey(exId, sn)] || null; }
  function setPending(exId, sn, w, r) {
    var p = readPending(), k = pendingKey(exId, sn);
    if (!w && !r) { delete p[k]; }
    else { p[k] = { w: w || '', r: r || '', ts: Date.now() }; }
    writeStore(PK, JSON.stringify(p));
  }
  // Drafts typed in the last 300ms that have not been written yet. Flushed
  // synchronously when the page is hidden or torn down: those are exactly
  // the moments a pending debounce would otherwise never fire.
  var _draftQueue = (typeof Set !== 'undefined') ? new Set() : null;
  function _flushDrafts() {
    if (!_draftQueue || !_draftQueue.size) return;
    Array.from(_draftQueue).forEach(function (fn) { try { fn(); } catch (e) {} });
  }
  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden') _flushDrafts();
    });
  }
  if (typeof window !== 'undefined' && window.addEventListener) {
    window.addEventListener('pagehide', _flushDrafts);
  }
  function clearPending(exId, sn) {
    var p = readPending(), k = pendingKey(exId, sn);
    if (p[k]) { delete p[k]; writeStore(PK, JSON.stringify(p)); }
  }
  function histText(exId, card) {
    var sess = lsess(exId), L = _mcLog(); if (!sess) return '';
    if (L && L.sameStyle && sess.d !== dayStamp()) sess = histOf(exId).filter(function (s) { return L.sameStyle(s, exId); })[0];
    if (!sess) return '';
    var top = null;
    Object.keys(sess.sets).forEach(function (k) {
      var w = parseFloat(sess.sets[k].w) || 0;
      if (w && (!top || w > top.w)) top = { w: w, rpe: sess.sets[k].rpe };
    });
    // FIX-06: `d` is a dated key now, so the athlete-facing text formats it
    // back to the "Sep 11" this cue has always read. The displayed string is
    // byte-identical to the pre-fix one; only the stored value changed.
    if (!top) return dayLabel(sess.d);
    var mx = prefOn('showMax', false) ? allTimeMax(exId, card ? displayNameOf(card) : '') : 0;
    return 'Last: ' + top.w + ' lb' + (top.rpe ? ' @' + top.rpe : '') + ' · ' + dayLabel(sess.d) +
      (mx ? ' · Max ' + mx + ' lb' : '');
  }

  // "Show max weight logged" (Workout Settings, default off): the heaviest
  // weight ever logged for this exercise, from every finished workout
  // (MC_LOG.readAllWorkouts, the log plus the R7 archive, matched by name)
  // and this exercise's own recent sessions in mc_setlog_v1 (which include
  // today). Built once per page load into a name -> max map; the setlog half
  // is read per call, so a set ticked today counts at once.
  var _maxByName = null;
  function maxByName() {
    if (_maxByName) return _maxByName;
    _maxByName = {};
    try {
      var L = _mcLog();
      var all = (L && L.readAllWorkouts) ? L.readAllWorkouts() : [];
      all.forEach(function (e) {
        var sets = (L && L.readSets) ? L.readSets(e) : [];
        sets.forEach(function (x) {
          var w = parseFloat(x.weight), n = liftKey(x.name);
          if (!n || !isFinite(w) || w <= 0 || w > 5000) return;
          if (!_maxByName[n] || w > _maxByName[n]) _maxByName[n] = w;
        });
      });
    } catch (e) {}
    return _maxByName;
  }
  function allTimeMax(exId, name) {
    var best = maxByName()[liftKey(name)] || 0;
    var hist = histOf(exId);
    (Array.isArray(hist) ? hist : []).forEach(function (sess) {
      if (!sess || !sess.sets) return;
      Object.keys(sess.sets).forEach(function (k) {
        var w = parseFloat(sess.sets[k] && sess.sets[k].w);
        if (isFinite(w) && w > 0 && w <= 5000 && w > best) best = w;
      });
    });
    return best;
  }

  // ---- active-exercise highlight ------------------------------------------
  // Marks whichever card the athlete is actually logging sets on right now
  // (opened its Log Sets panel, checked a set, or focused a weight/reps
  // field) with .active, so the accent-ring in base.css follows attention
  // around the workout. Only one card at a time; every other exercise stays
  // fully visible (no accordion/collapse) — purely a focus cue.
  // ---- notes: collapse to one line, tap to expand -------------------------
  // .a-notes is rendered per-page (every program's inline script builds its
  // own noteHtml), so this runs generically over whatever the DOM already
  // has rather than requiring per-page changes. Idempotent via data-mc-notes
  // so repeat run() passes (MutationObserver-driven) don't double-bind.
  function collapseNotes() {
    document.querySelectorAll('.a-notes').forEach(function (n) {
      if (n.dataset.mcNotes) return;
      n.dataset.mcNotes = '1';
      n.classList.add('a-notes-collapsible');
      n.addEventListener('click', function (e) {
        e.stopPropagation();
        n.classList.toggle('a-notes-open');
      });
    });
  }

  // A-11 / M-1 / §3.4: the app already knows which card has the athlete's
  // attention — becoming active now also opens that card's own logger, so
  // the "Log Sets" tap (an information-free gesture repeated once per
  // exercise, every session) is only ever needed to open a card out of
  // order. Every existing caller of setActiveCard() already implied an open
  // wrap (you can't focus a hidden input or tap a hidden checkbox); the one
  // caller that does NOT — the card-handoff promotion below — is exactly
  // the case this was missing for.
  // R4: the program's coaching cue (.a-notes) moved behind the header's ⓘ
  // button on cards using the consolidated header. ONE delegated listener for
  // every such button on the page, however it was rendered — the same pattern
  // mc-timer.js uses for .rest-timer, and the reason a per-engine copy of this
  // handler would be the exact duplication check-single-impl.js exists to
  // prevent. A real <button> is keyboard-focusable and fires click on both
  // Space and Enter for free, so the cue stays reachable without a pointer.
  document.addEventListener('click', function (e) {
    var btn = e.target && e.target.closest && e.target.closest('.a-info');
    if (!btn) return;
    e.stopPropagation(); e.preventDefault();
    var card = btn.closest('.ex-card, .ss-ex, .ex-item');
    if (!card) return;
    var open = card.classList.toggle('a-note-open');
    btn.setAttribute('aria-expanded', String(open));
  });

  // ---- the expansion unit is the GROUP, not the card ---------------------
  // A superset or tri-set is one block the athlete performs as a unit —
  // A set 1, B set 1, A set 2 — so expanding one leg while its partners stay
  // collapsed hides exactly the rows the next thirty seconds need. And a
  // collapsed partner is not merely smaller: mc-setlog.css collapses a leg to
  // its 48px strip with `display:none!important` on every other child, so its
  // logger leaves the layout entirely. mc-superset-hop.js's openLog() adding
  // .open to a wrap inside a collapsed leg therefore changed nothing on
  // screen — the hop landed the athlete on an invisible logger.
  //
  // FOCUS stays per-exercise while EXPANSION is group-wide: exactly one unit
  // carries .active (the one being performed, which the hop advances leg by
  // leg and mc-voice reads), and every member of its group is open. A
  // standalone exercise is a group of one, so this is the same code path for
  // every card in the tree rather than a superset special case — which is
  // what makes it hold on the ~9 rendering engines without per-engine work.
  function groupOf(unit) {
    return (unit && unit.closest && unit.closest('.ss-card')) || unit;
  }
  function membersOf(unit) {
    var group = groupOf(unit);
    if (group && group.classList && group.classList.contains('ss-card')) {
      var legs = group.querySelectorAll('.ss-ex');
      if (legs.length) return Array.prototype.slice.call(legs);
    }
    return unit ? [unit] : [];
  }

  function setActiveCard(card) {
    document.querySelectorAll('.ex-card.active, .ss-ex.active').forEach(function (c) {
      if (c !== card) c.classList.remove('active');
    });
    // R3: one exercise expanded at a time — the one being performed. Every
    // other card rests as its 48px .mcl-strip. This reverses base.css's
    // recorded "no accordion" decision, which was made when a card was ~150px
    // and is being revisited now that S1-S4 measured it at 272px collapsed.
    // Signed off by the owner (roadmap decision 2). "One exercise" reads as
    // one GROUP now — the smallest block that is coherent to train.
    if (card) {
      var members = membersOf(card);
      // A-14: build every member's rows now if they were only ever
      // strip-built — openLogger() below assumes .mcl-wrap exists. Superset
      // legs are already eager (see run()) so this is a no-op there, but a
      // standalone card still needs it and a future eager/lazy change to
      // legs must not silently reveal an empty partner.
      members.forEach(ensureRowsBuilt);
      document.querySelectorAll(UNIT_SEL_R3).forEach(function (c) {
        if (members.indexOf(c) < 0 && c.querySelector('.mcl-strip')) setCollapsed(c, true);
      });
      card.classList.add('active');
      members.forEach(function (m) { setCollapsed(m, false); openLogger(m); });
    }
  }

  // ---- closing the open card (owner decision, 2026-10-31) -----------------
  // Before this, an open card could only be closed by opening ANOTHER one, by
  // finishing its last set, or — once every set was logged — by Collapse.
  // "Hide" cleared .active and folded the set rows away but left the card
  // expanded (header, prescription, notes), a half-open state nothing else
  // produces. Two ways out now, both closing the whole GROUP back to its
  // strip, the same unit setActiveCard() opens:
  //   • Hide, in the Log Sets row (the toggle handler in buildRows()).
  //   • A tap on the card's header — the exercise name block. Not a tap in
  //     open page space: the gaps between cards are a few px and a tap there
  //     reads as the start of a scroll, so it would close a card mid-set.
  // The header is .a-hdr on every consolidated card (S4b: one header in the
  // tree), the letter + name on a superset leg, the group label on the
  // superset itself, and the name on a frequency-family row. A control inside
  // the header keeps its own job: ⓘ, ⋯ and every badge editor are buttons or
  // stop propagation, and MC_CARD_TAP_IGNORE's control list is checked first.
  // A card with no strip (a page this logger has not adopted) is never
  // collapsed, since mc-setlog.css would hide everything it has.
  var CLOSE_HDR_SEL = '.a-hdr, .ss-ex > .ss-num, .ss-ex .ss-name, ' +
                      '.ss-card > .ss-header, .ex-item > .ex-name';
  var CLOSE_SKIP_SEL = 'button,a,input,select,textarea,label,[role="button"],' +
                       '[role="checkbox"],[contenteditable="true"],[data-mcpo-click-wired],.editable';
  function closeUnit(unit) {
    var members = membersOf(unit).filter(function (m) { return m.querySelector('.mcl-strip'); });
    if (!members.length) return false;
    members.forEach(function (m) {
      clearTimeout(m.__mclCollapseTimer);
      m.classList.remove('active');
      setCollapsed(m, true);
    });
    return true;
  }
  document.addEventListener('click', function (e) {
    var t = e.target;
    if (!t || !t.closest || t.closest(CLOSE_SKIP_SEL)) return;
    var hdr = t.closest(CLOSE_HDR_SEL);
    if (!hdr) return;
    var unit = hdr.closest(UNIT_SEL_R3) ||
               (hdr.parentNode && hdr.parentNode.querySelector && hdr.parentNode.querySelector('.ss-ex'));
    if (!unit || unit.classList.contains('mcl-collapsed')) return;
    closeUnit(unit);
  });

  // A-14: build a specific card's rows on demand, from whatever setActiveCard()
  // or a session restore hands it — resolves host/exId/setsStr/rs the same
  // way run() does per unit type, so this reaches the identical DOM build()
  // itself would have. Superset legs (.ss-ex) are already fully eager (run()
  // calls build() for them directly), so this is a safe no-op there.
  function ensureRowsBuilt(card) {
    if (!card || card.classList.contains('ss-ex')) return;
    var host = card.classList.contains('ex-card')
      ? (card.querySelector('.ex-content') || card.querySelector('.ex-body') || card)
      : card;
    buildRows(host, card, exIdOf(card), setsOf(card), restSecs(card));
  }
  var UNIT_SEL_R3 = '.ex-card, .ss-ex, .ex-item';
  function openLogger(card) {
    var wrap = card.querySelector('.mcl-wrap');
    var toggle = card.querySelector('.mcl-toggle');
    if (!wrap || wrap.classList.contains('open')) return;
    wrap.classList.add('open');
    if (toggle) {
      toggle.classList.add('open');
      var lbl = toggle.querySelector('.mcl-lbl');
      if (lbl) lbl.textContent = 'Hide';
    }
  }

  // Workout prefs (mc_prefs_v1), read at call time: mc-timer.js's MC_PREFS
  // when the page has it, the store itself otherwise, with the same defaults.
  function prefOn(k, dflt) {
    try {
      if (typeof MC_PREFS !== 'undefined' && MC_PREFS.get) { var g = MC_PREFS.get(); if (k in g) return !!g[k]; }
      var p = JSON.parse(localStorage.getItem('mc_prefs_v1') || '{}') || {};
      return p[k] === undefined ? dflt : !!p[k];
    } catch (e) { return dflt; }
  }

  // ---- Phase S3: "Auto move after rest" (opt-in) -------------------------
  // When a rest runs to zero, bring the next set the athlete owes to the
  // middle of the screen and put focus on its ✓ — not on a number field,
  // which would raise the keyboard over the very set it is pointing at.
  // In a superset the next set is the leg with the fewest sets done, earliest
  // leg first, so the rest after B1 lands on A2 rather than B2.
  function firstOpenRow(unit) {
    if (unit && !unit.querySelector('.mcl-row')) ensureRowsBuilt(unit);
    var rows = unit ? unit.querySelectorAll('.mcl-row') : [];
    for (var i = 0; i < rows.length; i++) {
      var ck = rows[i].querySelector('.mcl-ck');
      if (ck && !ck.classList.contains('done')) return { row: rows[i], idx: i };
    }
    return null;
  }
  function nextOpenSet(fromEl) {
    var unit = fromEl && fromEl.closest && fromEl.closest('.ex-card, .ss-ex, .ex-item');
    if (!unit) unit = document.querySelector('.ex-card.active, .ss-ex.active') || null;
    if (!unit) return null;
    var top = topUnitOf(unit);
    var legs = (top.classList && top.classList.contains('ss-card')) ? top.querySelectorAll('.ss-ex') : [unit];
    var best = null;
    Array.prototype.forEach.call(legs, function (leg) {
      if (leg.dataset && leg.dataset.mcSkipped === '1') return;
      var o = firstOpenRow(leg);
      if (o && (!best || o.idx < best.idx)) best = { unit: leg, row: o.row, idx: o.idx };
    });
    if (best) return best;
    var nu = nextIncompleteUnit(unit);
    if (!nu) return null;
    var o2 = firstOpenRow(nu);
    return o2 ? { unit: nu, row: o2.row, idx: o2.idx } : { unit: nu, row: null, idx: 0 };
  }
  function moveAfterRest(ev) {
    if (!prefOn('autoMoveRest', false)) return;
    _flushDrafts();
    var t = nextOpenSet(ev && ev.detail && ev.detail.el);
    if (!t) return;
    if (!t.unit.classList.contains('active')) setActiveCard(t.unit);
    var target = t.row || t.unit;
    try {
      var reduced = document.documentElement.getAttribute('data-motion') === 'off' || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
      target.scrollIntoView(reduced ? { block: 'center' } : { behavior: 'smooth', block: 'center' });
    } catch (e) {}
    var ck = t.row && t.row.querySelector('.mcl-ck');
    if (ck) {
      try { ck.focus({ preventScroll: true }); } catch (e) {}
      t.row.classList.add('mcl-row-next');
      setTimeout(function () { t.row.classList.remove('mcl-row-next'); }, 2400);
    }
  }
  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('mc:rest-over', moveAfterRest);
  }

  // ---- §3.4 card handoff: find the next not-yet-finished exercise --------
  // Mirrors mc-timer.js's getUpNext() sibling-walk, at the same top-level
  // granularity (.ex-card / .ss-card) — a superset's two .ss-ex legs are
  // nested inside one .ss-card, so promoting "the next exercise" out of a
  // finished .ex-card has to climb out of and back into that structure
  // rather than just walking .nextElementSibling on the logging unit itself.
  function topUnitOf(unit) { return (unit.closest && unit.closest('.ex-card, .ss-card')) || unit; }
  function firstIncompleteLeg(topEl) {
    if (topEl.classList && topEl.classList.contains('ss-card')) {
      var legs = topEl.querySelectorAll('.ss-ex'), i;
      for (i = 0; i < legs.length; i++) { if (!legs[i].__mclDone) return legs[i]; }
      return legs[0] || null;
    }
    return topEl;
  }
  function nextTopUnit(topEl) {
    var n = topEl.nextElementSibling;
    while (n && !(n.classList && (n.classList.contains('ex-card') || n.classList.contains('ss-card')))) {
      n = n.nextElementSibling;
    }
    return n;
  }
  function nextIncompleteUnit(fromCard) {
    var top = topUnitOf(fromCard);
    // A superset's other leg lives inside the SAME top-level unit fromCard
    // just finished — check there before walking to the next position, or
    // finishing leg A always skips straight past leg B.
    var here = firstIncompleteLeg(top);
    if (here && here !== fromCard && !here.__mclDone) return here;
    var next = nextTopUnit(top);
    while (next) {
      var candidate = firstIncompleteLeg(next);
      if (candidate && !candidate.__mclDone) return candidate;
      next = nextTopUnit(next);
    }
    return null;
  }
  // VOC-A2: the cold-start counterpart of nextIncompleteUnit() — instead of
  // walking forward from a just-finished card, find the very first
  // incomplete top-level unit on the page at all, so a fresh visit (no
  // mc_session_v1 record yet — see mc-session.js) can land the athlete on it
  // directly. Reuses firstIncompleteLeg() so a superset's first leg is
  // returned rather than its .ss-card wrapper, exactly as nextIncompleteUnit()
  // already does. On a genuinely fresh page every unit's __mclDone is
  // undefined (rows haven't been checked, so nothing has run updateCount()
  // yet), so in practice this returns the first unit in DOM order — but it
  // stays correct rather than assuming that, in case a future caller invokes
  // it after some cards are already marked done.
  function firstIncompleteUnit() {
    var units = document.querySelectorAll('.ex-card, .ss-card, .ex-item');
    for (var i = 0; i < units.length; i++) {
      var candidate = firstIncompleteLeg(units[i]);
      if (candidate && !candidate.__mclDone) return candidate;
    }
    return null;
  }

  // EN-7 (roadmap Phase 4 step 4). The old control cycled seven values on
  // every row: '', 8, 8.5, 9, 9.5, 10, F. Six choices — and every consumer in
  // the app tests one predicate over them, `rpe === 'F' || parseFloat(rpe) >=
  // 9.5` (mc-suggest.js's progression hold, mc-strain.js's session load,
  // mc-readiness.js's recovery curve), so six choices only ever produced TWO
  // outcomes. Reaching "to failure" cost six taps and effort was recorded on
  // 1.6% of sets.
  //
  // Three choices, asked once, on the exercise the athlete has just finished.
  // Each stores the RPE its own words mean on the reps-in-reserve scale
  // (flagship readiness C): RPE 10 - RIR, so "three or more left" is 7 and
  // "one or two left" is 8.5. They used to store 8 and 9, which are 2 and 1
  // reps in reserve, so "Easy" recorded a harder set than the athlete said.
  // All three consumers test `rpe === 'F' || parseFloat(rpe) >= 9.5`, so
  // nothing they decide changes; only the recorded number becomes true.
  var EFFORT_CHOICES = [
    { rpe: '7',   label: 'Easy',       hint: 'Three or more reps left in the tank (RPE 7 or less)' },
    { rpe: '8.5', label: 'Solid',      hint: 'One or two reps left (RPE 8–9)' },
    { rpe: 'F',   label: 'To failure', hint: 'Nothing left — this holds the weight where it is' }
  ];
  // An answer given before that remap still lights the button it was given
  // on. Display only: the stored value is never rewritten (storedEffort).
  var EFFORT_LEGACY = { '8': '7', '9': '8.5' };

  // What the last set of this exercise currently records, if anything.
  function storedEffort(exId, sn) {
    var l = lset(exId, sn);
    return (l && l.rpe) || '';
  }
  // Which of the three buttons that answer is.
  function effortChoice(exId, sn) {
    var v = storedEffort(exId, sn);
    return EFFORT_LEGACY[v] || v;
  }

  // Reflect the stored answer onto the buttons, and only ask once the whole
  // exercise is logged — an effort question in front of an unstarted card is
  // noise, and asking mid-exercise asks about the wrong set.
  function paintEffort(card, exId) {
    var row = card.querySelector('.mcl-effort');
    if (!row) return;
    var cid = cssId(exId);
    var rows = card.querySelectorAll('.mcl-row[id^="mclr-' + cid + '-"]');
    var done = 0;
    Array.prototype.forEach.call(rows, function (r) {
      if (r.querySelector('.mcl-ck.done')) done++;
    });
    var ready = rows.length > 0 && done === rows.length;
    if (row.classList.contains('on') !== ready) row.classList.toggle('on', ready);
    var cur = effortChoice(exId, rows.length);
    Array.prototype.forEach.call(row.querySelectorAll('.mcl-effort-btn'), function (b) {
      var on = !!cur && b.dataset.rpe === cur;
      if (b.classList.contains('set') !== on) {
        b.classList.toggle('set', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
      }
    });
  }

  // ---- parse the prescribed "sets" string --------------------------------
  // ONE resolution, read by both setCount() and repFor(): a prescription
  // becomes an ordered list of per-row rep targets, so the number of logging
  // rows IS that list's length and row i's target IS list[i]. They used to be
  // two independent parsers over the same string, and they disagreed —
  // "25/20/20/15/12" built EIGHT rows, every one asking for 25 reps, for a
  // five-step descending pyramid. Everything downstream inherits this: the
  // "0/N Sets" strip badge, and (through planFor -> plannedSetCount)
  // mc-finish.js's whole-workout total.
  //
  // '/' is overloaded FOUR ways in the authored data, and the order of the
  // branches below is what keeps the two that were always correct correct —
  // the multiplier settles the count before any slash is looked at:
  //
  //   1. "4×10 / 12 per side"       N× multiplier   -> 4 rows  (always right)
  //   2. "4×6, + Cluster 6/6/6"     cluster clause  -> 4 working rows (its 3
  //                                 micro-sets are appended by parseDrop)
  //   3. "12, 12, 10 / 10, 10, 8"   leg separator   -> 3 rows  (was 5)
  //   4. "25/20/20/15/12"           set separator   -> 5 rows  (was 8)
  //
  // See tools/test-mc-setlog-plan.js (every shape pinned) and
  // tools/check-set-schemes.js (the fleet-wide invariants).

  // Everything this parser needs is a FUNCTION DECLARATION, never a `var`
  // initialiser: the Node export hook at the top of this file returns before
  // any statement in the closure body runs, so a `var X = …` would still be
  // undefined when CI calls in. Declarations hoist; assignments do not.

  // A superset is 2 legs and a tri-set is 3 — ks-engine.js's GROUP_SIZE and
  // mc-group-split.js's `tri = names.length >= 3` both say so. The bound
  // matters: it is what separates a leg list from the per-ROUND form
  // "12/12, 10/10, 8/8", where the COMMA is the outer separator and each
  // slash pairs the two legs' reps inside one round. That form has 4 slash
  // segments for 3 rounds, so a leg rule that just counted slashes would get
  // it wrong; raising this bound needs a different discriminator, not a
  // bigger number.
  function maxLegs() { return 3; }
  // A leading number is a SET count only when the prose says so ("4 sets",
  // "3 sets to failure", "4–5 sets"). The same shape carrying a rep or
  // duration unit — "100–200 reps", "30 sec each side", "21s" — prescribes
  // REPS and names no set count at all; reading it as one clamped a
  // hundred-rep finisher into eight logging rows.
  function declaredSets(s) {
    var m = String(s).match(/^\s*(\d+)\s*(?:[–\-—]\s*\d+\s*)?\+?\s*(?:sets?|rounds?)\b/i);
    return m ? Math.min(parseInt(m[1], 10), 12) : null;
  }

  // The rep target one row asks for, read off its own slice of the
  // prescription. It takes the FIRST number, never every digit in the slice
  // run together: a slice routinely carries a second number that is not a rep
  // target at all — a drop or cluster round ("10 + 1× Drop"), a back-off set
  // ("4 + 1× back-off 12 reps"), or the other leg's reps ("12/12") — and
  // concatenating them invented targets like 101, 411 and 121 that appear
  // nowhere in the program. A LEADING multiplier is stripped first, because
  // in "3× Cluster 8 reps" the 3 counts rounds and the 8 is the actual rep
  // target. Guarded fleet-wide by tools/check-set-schemes.js's provenance
  // check: no row may target a number its prescription does not contain.
  function repDigits(r) {
    var s = String(r == null ? '' : r).replace(/^[^\dA-Za-z]*\d+\s*[x×]\s*/i, '');
    var n = s.match(/\d+/);
    return n ? n[0].slice(0, 3) : '';
  }
  function slashSegs(s) {
    return String(s).split('/').map(function (p) { return p.trim(); })
      .filter(function (p) { return p.length; });
  }
  // "G1: … / G2: … / G3: …" (push-pull-legs' giant sets) puts a whole ROUND
  // in each slash segment, so the segment count is the round count however
  // many lifts each round happens to name.
  function roundLabelled(segs) {
    return segs.length > 1 && segs.every(function (p) {
      return /^(?:G|R|Round)\s*\d+\s*[:.]/i.test(p);
    });
  }
  // An OPEN-ENDED rep token states no number at all: AMRAP, to failure, max.
  // "4×AMRAP" prescribes four sets and no rep target — reading a number out of
  // it is the whole of audit P2-09.
  // A function declaration, not a `var` holding a regex: this file's Node
  // export hook calls setCount() at require() time, before any `var`
  // initialiser in the IIFE has run — the same hoisting reason repList()'s
  // cache hangs off the function itself. Caught by running the exports.
  function isOpenRep(v) { return /^(?:amrap|∞|failure|fail|max)\b/i.test(String(v == null ? '' : v).trim()); }

  // The fallback rep target for a prescription that carries no per-row list:
  // the reps beside a multiplier ("4×12" -> 12), else the first number.
  //
  // It used to search the WHOLE string for the first `[x×]\s*(\d+)` and, failing
  // that, for the first bare number. Both fall through to the SET COUNT when
  // the reps are open-ended, because the only digit in "4×AMRAP" is the 4:
  // twelve authored prescriptions in this tree — "3×failure", "5×AMRAP",
  // "4× AMRAP", "3xfailure each" — asked every row for as many reps as there
  // were sets, and six more ("AMRAP in 2 min" -> 2, "AMRAP (50-100 reps)" ->
  // 50, "AMRAP × 3" -> 3) picked up whatever number happened to be nearby.
  // A rep target the program never prescribed then drives the progression
  // engine's "did every set hit the target" comparison.
  //
  // So: read the reps from where the reps actually are — immediately after the
  // multiplier when there is one — and answer '' rather than invent a number.
  // '' means "no fixed target", which every consumer already handles, because
  // an unparseable prescription has always been able to produce it.
  function loneRep(s) {
    var str = String(s).trim();
    var m = str.match(/^\s*\d+\s*[x×]\s*([\s\S]*)$/i);
    if (m) {
      var after = m[1].trim();
      if (isOpenRep(after)) return '';
      var d = after.match(/(\d+)/);
      return d ? d[1] : '';
    }
    if (isOpenRep(str)) return '';
    // A trailing "sets" makes the number a SET COUNT, not a rep target
    // ("10-12 each motion × 3 sets" used to prescribe 3 reps).
    var x = str.match(/[x×]\s*(\d+)(\s*sets?\b)?/i);
    if (x) return x[2] ? '' : x[1];
    var n = str.match(/(\d+)/); return n ? n[1] : '';
  }

  // Does the prescription state how many sets to do? An N× multiplier, the
  // word "sets", a slash pyramid or a comma list all do. "100-200 reps",
  // "AMRAP in 2 min" and "Pyramid" do not — 39 distinct prescriptions in this
  // tree — and those fall through to a THREE-ROW DEFAULT that the athlete has
  // never been shown as a guess (audit P2-12). Surfaced on the logger's set
  // counter and in its screen-reader label; consumed by mc-suggest.js, which
  // refuses to judge progression against a set count nobody prescribed.
  // Timed work: 'sec' or 'min', else ''. A break in brackets is not the work,
  // and "AMRAP in 2 min" counts reps against a clock.
  function unitOf(s) {
    var str = String(s == null ? '' : s).replace(/\([^)]*\)/g, '');
    if (isOpenRep(str)) return '';
    var m = str.match(/\d\s*(sec|min)(?:s|onds?|utes?)?\b/i);
    return m ? m[1].toLowerCase() : '';
  }
  // One effort, however it is broken up (owner, value stream row 37): a rep
  // total ("100 reps", "AMRAP (target 100–200 reps)"), or one stretch of time.
  function isOneEffort(s) {
    var str = String(s == null ? '' : s).trim();
    if (/[,/]|\d\s*[x×]|[x×]\s*\d/i.test(str) || declaredSets(str) != null) return false;
    if (unitOf(str)) return true;
    if (isOpenRep(str)) return /\d\s*min|\d{2,}\s*reps/i.test(str);
    var m = str.match(/^(\d+)\s*(?:[–\-—]\s*\d+\s*)?(?:reps?|total)\b/i);
    return !!m && parseInt(m[1], 10) >= 50;
  }
  function statesSetCount(s) {
    if (s == null || s === '') return false;
    if (isOneEffort(s)) return true;
    var str = String(s);
    if (/^\s*\d+\s*[x×]/i.test(str)) return true;
    if (declaredSets(str) != null) return true;
    if (slashSegs(str).length > 1) return true;
    var toks = str.split(',').filter(function (p) {
      return /\d/.test(p) || isOpenRep(p);
    });
    return toks.length > 1;
  }
  function fill(n, rep) {
    var out = [], i;
    for (i = 0; i < n; i++) out.push(rep);
    return out;
  }

  function computeRepList(s) {
    if (!s) return ['', '', ''];                    // no information -> 3 rows
    if (isOneEffort(s)) return [loneRep(s)];

    // (1)(2) an N× multiplier states the set count outright, so it wins over
    // every slash rule below — this is why "4×10 / 12 per side" stays 4 rows
    // and a cluster's inner "6/6/6" never becomes rows of its own.
    var mult = String(s).match(/^\s*(\d+)\s*[x×]/i);
    if (mult) return fill(Math.min(parseInt(mult[1], 10), 12), loneRep(s));

    var segs = slashSegs(s);
    if (segs.length > 1) {
      if (roundLabelled(segs)) return fill(segs.length, '');
      var parts = segs.map(function (p) {
        return p.split(',').map(function (x) { return x.trim(); })
          .filter(function (x) { return x.length; });
      });
      var anyList = parts.some(function (p) { return p.length > 1; });

      // (4) no commas anywhere -> the slashes ARE the set separator: an
      // ascending or descending pyramid, one prescribed set per step.
      if (!anyList) return segs.map(repDigits);

      // (3) a comma list on at least one side of the slash -> leg separator.
      // The legs are the SAME rounds performed at two or three stations, so
      // the row count is one leg's, never the sum. It takes the LONGEST leg,
      // which covers three real shapes at once: matched legs ("12, 12, 10 /
      // 10, 10, 8" -> 3), a leg written as a single token beside a full list
      // ("AMRAP / 3, 3, 3", "8, 8 / 2× AMRAP" -> the list's length), and
      // irregular authoring where one leg carries more sets than the other
      // ("10, 8, 20, 15 / 20, 20, 15" -> 4). Showing one spare row is
      // recoverable; silently dropping a prescribed set is not.
      if (segs.length <= maxLegs()) {
        var longest = parts[0], k;
        for (k = 1; k < parts.length; k++) {
          if (parts[k].length > longest.length) longest = parts[k];
        }
        return longest.map(repDigits);
      }
      // Anything else (a lone token beside a real leg, "AMRAP / 3, 3, 3";
      // the per-round form) falls through to the comma split below, which is
      // the outer separator in exactly those cases.
    }

    var c = String(s).split(',');
    if (c.length > 1) return c.map(repDigits);

    var decl = declaredSets(s);
    if (decl != null) return fill(decl, '');
    return fill(3, loneRep(s));
  }

  // Pure over its input, and the same ~530 authored strings recur on every
  // card of every page, so memoise rather than re-parse per row. Callers read
  // the array (length / index) and never mutate it. The cache hangs off the
  // function itself rather than a closure `var` for the hoisting reason above
  // — a `var` initialiser has not run when the Node export hook calls in.
  function repList(s) {
    if (!repList.cache) repList.cache = {};
    // Prefix every key so a prescription can never collide with an inherited
    // Object.prototype member ("constructor" is not a real sets string, but a
    // cache that answers one is a bug waiting for the day something is).
    var key = '§' + (s == null ? '' : String(s));
    var hit = repList.cache[key];
    if (hit) return hit;
    return (repList.cache[key] = computeRepList(s));
  }
  function setCount(s) { return repList(s).length; }
  function repFor(s, i) {
    var L = repList(s);
    if (!L.length) return '';
    return (L[i] != null ? L[i] : L[L.length - 1]) || '';
  }

  // ---- cluster-set detection ----------------------------------------------
  // A cluster set (e.g. "5+5+5") breaks EVERY working set of the exercise into
  // mini-sets with a short intra-set rest. Producers (run-workout.html,
  // program-overrides.js) stamp the scheme onto the card as data-mc-cluster /
  // data-mc-cluster-rest; when absent, rows render exactly as before.
  function parseClusterAttr(s) {
    var m = /^\s*(\d+)\s*[x×]\s*(\d+)\s*$/i.exec(s || '');          // "3 × 3" is 3+3+3
    if (m) { for (var i = 0, a = []; i < Math.min(+m[1], 10); i++) a.push(m[2]); return a; }
    return s ? s.split('+').map(function (p) { return p.trim(); }).filter(Boolean) : [];
  }

  // ---- drop-set detection -------------------------------------------------
  // A drop set is an EXTRA set tacked onto the working sets — it must not be
  // folded into the working-set count. Several notations appear across programs:
  //       → an AMRAP drop (strip weight, reps to failure)
  //   • numeric  "… drop N"    (PMC/MC/Pump "12,10,8,8 drop 15")
  //       → a drop with a prescribed rep target (N)
  //   • word, optionally multiplier-prefixed  "…, Drop AMRAP" / "…, 2× Drop AMRAP"
  //       (Iron Engine/Kitchen Sink word family) → the multiplier repeats the
  //       AMRAP token that many times (one row per drop)
  //   • arrow, trailing           "12, 10, 8, 8 → AMRAP, AMRAP"
  //       (Iron Engine/Kitchen Sink family)
  //   • arrow + repeat×target, trailing   "15, 12, 12 → 3×10"
  //       (Kitchen Sink cluster-round notation: N additional numeric-target
  //       rows tacked on after the base pyramid, e.g. "3 base sets, then 3
  //       cluster micro-sets of 10" — reuses the drop-row machinery below
  //       since a numeric-target extra row is exactly what a drop already is)
  //   • plus-multiplier, no "drop" word   "8, 6, 4, 4, + 2×AMRAP"
  //       (Modality Matrix superset/tri-set burnout rounds)
  //   • "then"                    "12,10,8,8 then AMRAP"
  // Returns {is, drops} where each entry in drops is a numeric target or 'AMRAP'.
  // A bare "drop" with no number and no "set" (rare) is NOT treated as a drop.
  // "∞" is accepted everywhere "amrap" is, as a display-swapped synonym —
  // pages (e.g. run-workout.html's custom-workout builder) may render the
  // drop target as the ∞ glyph instead of the word "AMRAP"; either spelling
  // normalizes to the same internal 'AMRAP' keyword below, so the Log Sets
  // placeholder always shows literal "AMRAP" (the functional log-it cue)
  // regardless of which glyph the page displays.
  function parseDrop(name, sets) {
    var hay = (name || '') + ' ' + (sets || '');
    function tokensFrom(str) {
      var drops = [], tok = /(\d+)|set|amrap|∞/gi, t;
      while ((t = tok.exec(str))) drops.push(t[1] ? t[1] : 'AMRAP');
      return drops;
    }
    function finish(tokenStr, mult, kind) {
      var drops = tokensFrom(tokenStr);
      // A clause that names its extra sets but no rep target at all
      // ("…, 2× Cluster") still prescribes them: one untargeted row each.
      if (!drops.length && mult) drops = [''];
      if (!drops.length) return { is: false, drops: [] };
      // A leading "N× " multiplier on a SINGLE-token drop clause repeats that
      // token N times ("2× Drop AMRAP" == two successive AMRAP drops).
      if (mult && drops.length === 1) {
        var one = drops[0]; drops = [];
        for (var i = 0; i < mult; i++) drops.push(one);
      }
      return { is: true, drops: drops, kind: kind || 'drop' };
    }
    var m;
    // arrow: "12, 10, 8, 8 → AMRAP, AMRAP" (trailing, end of string)
    m = hay.match(/→\s*((?:amrap|∞|\d+)(?:\s*,\s*(?:amrap|∞|\d+))*)\s*$/i);
    if (m) return finish(m[1], 0);
    // arrow + repeat×target: "15, 12, 12 → 3×10" (Kitchen Sink cluster round) —
    // N additional rows, each targeting the same numeric rep count.
    m = hay.match(/→\s*(\d+)\s*[x×]\s*(\d+)\s*$/i);
    if (m) return finish(m[2], parseInt(m[1], 10));
    // plus-multiplier, no "drop" word: "…, + 2×AMRAP"
    m = hay.match(/\+\s*(\d+)\s*[x×]\s*(?:amrap\b|∞)\s*$/i);
    if (m) return finish('AMRAP', parseInt(m[1], 10));
    // "…, then 5×10" — a second block of N sets, each targeting the same reps.
    // Before the list form below, which would read only the block's set count.
    m = hay.match(/\bthen\b\s*(\d+)\s*[x×]\s*(\d+)\s*$/i);
    if (m) return finish(m[2], parseInt(m[1], 10), 'then');
    // "…, then AMRAP"
    m = hay.match(/\bthen\b\s*((?:amrap|∞|\d+)(?:\s*,\s*(?:amrap|∞|\d+))*)\s*$/i);
    if (m) return finish(m[1], 0, 'then');
    // Trailing cluster micro-sets. A cluster here is performed AFTER the
    // working sets ("heavy 4×6 then 3 clusters of 6 · 15 sec between"), and
    // every micro-set is logged as its own row — the convention the Kitchen
    // Sink "→ 3×10" form already followed ("Total: 6 sets"), and the one the
    // per-set rest columns on these programs enumerate. Two notations:
    //   "4×6, + Cluster 6/6/6"            one row per listed micro-set
    //   "12, 10, 8, 3× Cluster at 6 reps" N rows of R ("8-6-6 reps" lists them)
    // Distinct from data-mc-cluster, which splits EVERY working set into
    // bubbles inside one row and never changes the row count.
    m = hay.match(/\+\s*cluster\b\s*(\d+(?:\s*\/\s*\d+)*)\s*$/i);
    if (m) return finish(m[1], 0, 'cluster');
    m = hay.match(/(\d+)\s*[x×]\s*clusters?\b(?:\s*(?:at\s*)?(\d+(?:\s*-\s*\d+)*)\s*reps?)?\s*$/i);
    if (m) {
      var cl = m[2] ? m[2].split('-') : [];
      return cl.length > 1 ? finish(m[2], 0, 'cluster')
                           : finish(m[2] || '', parseInt(m[1], 10), 'cluster');
    }
    // "…, + 1× back-off 12 reps"
    m = hay.match(/\+\s*(\d+)\s*[x×]\s*back-?off\b\D*(\d+)?/i);
    if (m) return finish(m[2] || '', parseInt(m[1], 10), 'backoff');
    // word "drop", optionally "N× drop …" — tokens must immediately follow
    // "drop": one or more of set/AMRAP/∞/number. Successive drops may be
    // separated by a comma, a slash, or the word "drop" again — "drop 8, 10,
    // 12", "drop 8 drop 10 drop 12" and "drop 6/8" are the same prescription
    // written three ways, and only the first used to count past one row.
    m = hay.match(/(?:(\d+)\s*[x×]\s*)?\bdrops?\b\s*((?:set|amrap|∞|\d+)(?:\s*(?:,|\/|\bdrop\b)\s*(?:set|amrap|∞|\d+))*)/i);
    if (m) return finish(m[2], m[1] ? parseInt(m[1], 10) : 0);
    // "…, 2× Drop" / "2× Drops" / "2× Drop (15 sec break)" — the multiplier
    // states how many drops and no rep target follows, so each is taken to
    // failure. Unmatched, the clause fell into the WORKING-set list as one
    // row, and a "(15 sec break)" became a 15-rep target.
    m = hay.match(/(\d+)\s*[x×]\s*drops?\b/i);
    if (m) return finish('AMRAP', parseInt(m[1], 10));
    // "3 sets to failure drop regular push-up failure": the drop is another
    // exercise, to failure. One row.
    if (/\bdrop\s+[a-z][a-z -]*\bfailure\s*$/i.test(sets || '')) return finish('AMRAP', 0);
    return { is: false, drops: [] };
  }
  // Strip the trailing drop clause (whichever of the four notations matched)
  // so the WORKING sets parse cleanly ("12,10,8,8 drop 15" → "12,10,8,8";
  // "12, 10, 8, 8 → AMRAP, AMRAP" → "12, 10, 8, 8"; no more garbled targets).
  function stripDrop(s) {
    var out = (s || '')
      .replace(/\s*→\s*(?:amrap|∞|\d+)(?:\s*,\s*(?:amrap|∞|\d+))*\s*$/i, '')
      .replace(/\s*→\s*\d+\s*[x×]\s*\d+\s*$/i, '')
      .replace(/[,+ ]*\+\s*\d+\s*[x×]\s*(?:amrap\b|∞)\s*$/i, '')
      .replace(/[, ]*\bthen\b\s*\d+\s*[x×]\s*\d+\s*$/i, '')
      .replace(/[, ]*\bthen\b\s*(?:amrap|∞|\d+)(?:\s*,\s*(?:amrap|∞|\d+))*\s*$/i, '')
      .replace(/[,+ ]*\+\s*cluster\b.*$/i, '')
      .replace(/[,+ ]*\d+\s*[x×]\s*clusters?\b.*$/i, '')
      .replace(/[,+ ]*\+\s*\d+\s*[x×]\s*back-?off\b.*$/i, '')
      .replace(/[,+ ]*(?:\d+\s*[x×]\s*)?\bdrops?\b.*$/i, '')
      .trim();
    // "12 + 6× Cluster at 12 reps" leaves a bare "12": ONE working set, not a
    // prescription that never stated a count (which setCount() defaults to 3).
    if (/^\d+$/.test(out) && out !== String(s || '').trim()) out = '1×' + out;
    return out;
  }

  // ---- planned row count (S5c-0) -----------------------------------------
  // The number of set rows build() WILL render for a card, derived from the
  // prescription alone — no DOM required. build() calls it too, so the
  // "planned" count and the "built" count are the same expression rather than
  // two copies that can drift.
  //
  // mc-finish.js reads it to size a workout from the program data instead of
  // counting rendered checkboxes. That was never a safe proxy: every day of a
  // multi-day block lives in the DOM at once, so the document-wide count made
  // a finished day on mm-p1.html read "43 / 172 sets" and put the auto-open
  // Finish modal out of reach until all four days were done. It also stops
  // being true at all once loggers are built lazily (A-14).
  //
  // A cluster scheme puts N reps bubbles INSIDE one row, so it never changes
  // the row count — only working sets plus appended drop rows do.
  // ---- reduced volume (roadmap Phase 4 step 3, audit PG-2) ----------------
  // Two things can make today lighter, and they meet here so the row count,
  // mc-finish.js's completion denominator (plannedSetCount below) and the
  // card's own note can never disagree with each other:
  //
  //   'readiness'  the athlete accepted a lighter session in the pre-session
  //                brief. A tab-scoped intent, so it lives in sessionStorage
  //                and expires — it is a decision about TODAY, not a setting.
  //   'deload'     the program's own block schedules a deload this week. No
  //                flagship program had one before this step, including the
  //                fifteen-week one. Derived on the page, from the program's
  //                declared deloadWeeks — never from "it's the last week".
  //
  // The Lighter intent is read once per page load; the deload answer is
  // cached per open week (deloadNow below), since planFor() is called on
  // every card on every render pass.
  var REDUCED_KEY = 'mc_deload_v1';
  var REDUCED_WINDOW_MS = 4 * 60 * 60 * 1000;
  var OFF = { on: false, reason: '' };
  var _flag = null;      // sessionStorage intent — answerable immediately
  var _deload = false, _deloadKey = null;  // program schedule, per open week
  function reducedVolume() {
    if (_flag === null) {
      _flag = false;
      try {
        var f = JSON.parse(sessionStorage.getItem(REDUCED_KEY) || 'null');
        if (f && isFinite(f.ts) && (Date.now() - f.ts) < REDUCED_WINDOW_MS) _flag = true;
      } catch (e) {}
    }
    // A scheduled deload outranks Lighter: it is the deeper reduction, and
    // choosing Lighter on a deload day must never make the day heavier.
    var deload = deloadNow();
    if (deload) return { on: true, reason: 'deload' };
    if (_flag) return { on: true, reason: 'readiness' };
    return OFF;
  }
  // Keyed on the open program and week rather than resolved once per page
  // load: cat-strength.html, hv-block.html and the Modality Matrix pages all
  // change week in place, so a page opened on week 5 and switched to its
  // deload week used to build that week at full volume (and the reverse kept
  // a deload after leaving it) until a reload.
  // Phase T1.5: the program week the open page shows, as "prog|week", from
  // the day-identity contract (F4). Only mm, hv and ss register a resolver.
  // Phase T3: every other page that switches week in place keeps the week in
  // a top-level `let activeWeek` (or `let week`), and classic scripts share
  // one global scope, so it is readable here by name; its tag is
  // "page:<PID>|<week>". A page with neither tags nothing, as before.
  // The page's own view state: week, phase, day, tab, landing workout. Classic
  // scripts share one global scope, so it is read, and put back, by name.
  var VIEW = {
    s: [function () { return activeSplitId; }, function (v) { activeSplitId = v; }],
    p: [function () { return activePhase; }, function (v) { activePhase = v; }],
    w: [function () { return activeWeek; }, function (v) { activeWeek = v; }],
    k: [function () { return currentWeek; }, function (v) { currentWeek = v; }],
    a: [function () { return activeDay; }, function (v) { activeDay = v; }],
    i: [function () { return activeIdx; }, function (v) { activeIdx = v; }],
    d: [function () { return openDayIdx; }, function (v) { openDayIdx = v; }],
    o: [function () { return openDay; }, function (v) { openDay = v; }],
    x: [function () { return landingShut() ? null : currentWorkoutId; }, function (v) { currentWorkoutId = v; }]
  };
  // A landing page keeps its last workout's id after going back to the list.
  function landingShut() {
    var v = document.getElementById('view-workout');
    return !!v && !v.classList.contains('active');
  }
  function peek(k) {
    var v; try { v = VIEW[k][0](); } catch (e) { return undefined; }
    return (v === null || typeof v === 'number' || typeof v === 'string') ? v : undefined;
  }
  function viewNow() {
    if (window.MM && MM.view) return MM.view();
    var out = {};
    Object.keys(VIEW).forEach(function (k) { var v = peek(k); if (v !== undefined) out[k] = v; });
    return out;
  }
  // Which of the page's workouts is open, week aside: '' where there is one.
  function viewPart() {
    if (window.MM && MM.view) { var m = MM.view(); return m.d == null ? '' : 'd' + m.d; }
    return ['p', 'a', 'i', 'd', 'o', 'x'].map(function (k) {
      var v = peek(k); return v == null ? '' : k + v;
    }).join('');
  }
  function setView(v) {
    if (!v || typeof v !== 'object') return false;
    if (window.MM && MM.setView) return MM.setView(v);
    var hit = false;
    Object.keys(VIEW).forEach(function (k) {
      if (!(k in v) || peek(k) === undefined || peek(k) === v[k]) return;
      try { VIEW[k][1](v[k]); hit = true; } catch (e) {}
    });
    if (!hit) return false;
    try {
      if (v.x != null && typeof showWorkout === 'function') {
        showWorkout(v.x, v.w);
        if (v.w != null && peek('w') !== v.w) { activeWeek = v.w; renderWorkout(); }
      } else if (typeof render === 'function' && render.length === 0) render();
    } catch (e) { return false; }
    return true;
  }
  function pageWeek() {
    var w = null;
    try { if (typeof activeWeek !== 'undefined') w = activeWeek; } catch (e) {}
    if (w == null) { try { if (typeof week !== 'undefined') w = week; } catch (e2) {} }
    return (w == null || w === '' || typeof w === 'object') ? '' : String(w);
  }
  // ---- one lift, two program weeks, one calendar day ----------------------
  // A set-log bucket is keyed by the LIFT (Phase 2.1) and a session by the
  // DAY, so ticking week 1 and week 2 of the same lift on the same calendar
  // day wrote both into one session under the same set number, and the
  // second overwrote the first. T1.5's week tag kept the paint honest; it did
  // not keep the set. So a set has a SLOT: its plain number ("2"), unless
  // that number is already held today by a set tagged with another week, in
  // which case it goes to "2@<week>". Nothing is migrated -- every slot
  // written before this, and every slot on a page without weeks, is still
  // plain -- and readers that only want numbers get them from baseSn().
  // mc-sync.js's mergeSetlog() applies the same rule when two devices each
  // hold a different week in the same plain slot.
  function weekPart(wk) { return String(wk || '').slice(String(wk || '').lastIndexOf('|') + 1); }
  function sameWk(a, b) {
    var L = _mcLog();
    return !L || !L.sameWorkout || L.sameWorkout(a, b);
  }
  function baseSn(slot) { return String(slot).split('@')[0]; }
  // The slot this week's set `sn` lives in, given today's sets (or null).
  function slotFor(sets, sn, wk) {
    var L = _mcLog();
    return L && L.slotIn ? L.slotIn(sets, sn, wk) : String(sn);
  }
  function todaySets(exId) {
    var sess = lsess(exId);
    return (sess && sess.d === dayStamp() && sess.sets) ? sess.sets : null;
  }
  function weekTag() {
    var D = window.MC_PROGRAM_DAY, cur = null;
    try { cur = D && (D.currentWeek || D.current)(); } catch (e) {}
    var v = viewPart(); if (v) v = '~' + v;
    v = runTag(v, cur && cur.week ? String(cur.week) : pageWeek());
    if (cur && cur.prog && cur.week) return cur.prog + '|' + cur.week + v;
    var w = pageWeek();
    return (w || v) ? 'page:' + PID + '|' + w + v : '';
  }
  // An easy week the athlete took between two splits (mc-easy-week.js): seven
  // days on one split. Read once per page load; which workout is open is not.
  var _easy;
  function easyNow() {
    if (_easy === undefined) {
      _easy = null;
      try {
        var v = JSON.parse(localStorage.getItem('mc_easy_week_v1') || 'null');
        var n = v && v.on ? Math.round((new Date(dayStamp() + 'T12:00:00') - new Date(v.d + 'T12:00:00')) / 864e5) : -1;
        if (n >= 0 && n < 7) _easy = String(v.k);
      } catch (e) {}
    }
    if (!_easy) return false;
    if (_easy.indexOf('mc-') === 0) return PID.indexOf(_easy + '-') === 0;
    var open = (PID === 'pmc-workout' || PID === 'cat-pmc') ? peek('x') : null;
    return !!open && String(open).indexOf(_easy.replace('pmc-', '') + '_') === 0;
  }
  function deloadNow() {
    if (easyNow()) return true;
    var D = window.MC_PROGRAM_DAY, P = window.MC_PROGRAM_PROGRESS;
    var cur = null;
    try { cur = D && (D.currentWeek || D.current)(); } catch (e2) {}
    // NOT cached while the answer is unknowable. mc-pm-data.js used to reach
    // three of these five pages only through an async injection, so the first
    // build ran before the record existed — and caching that "no" made a
    // deload week silently prescribe full volume for the whole page load.
    // The pages now load the data synchronously before this file; this guard
    // is the second line, so a mis-ordered page degrades to full volume for
    // one pass instead of permanently.
    if (!cur || !cur.prog || !P || !P.isDeloadWeek || !window.MC_PM_DATA) return false;
    var key = cur.prog + '|' + cur.week;
    if (key === _deloadKey) return _deload;
    _deloadKey = key;
    _deload = false;
    try {
      var src = window.MC_PM_DATA.program(cur.prog);
      var def = src && P.defFromSchedule(src.schedule);
      if (def && P.isDeloadWeek(P.get(cur.prog, def), cur.week)) _deload = true;
    } catch (e3) {}
    return _deload;
  }

  // ---- today's adjustments: + Add set, Skip exercise (R5 step 3) ---------
  // A gym is not a spreadsheet: an athlete adds a set when the last one went
  // well and skips an exercise when the machine is taken or a joint says no.
  // Both are TODAY's decision and never touch the program, so they live in a
  // day-stamped store and read as empty tomorrow.
  // { d: dayKey, pages: { PID: { exId: { add: N, skip: true } } } }
  var ADJ_KEY = 'mc_session_adjust_v1';
  // planFor() runs per card on every render pass, so this is read from
  // memory: the store is written only by setAdj() in this tab, and another
  // tab's write arrives as a storage event (K-3.1 perf budget, storageReads).
  var _adjCache = null;
  try { window.addEventListener('storage', function (e) { if (!e || e.key === ADJ_KEY || e.key === null) _adjCache = null; }); } catch (e) {}
  function adjAll() {
    var d = dayStamp();
    if (_adjCache && _adjCache.d === d) return _adjCache;
    var v = null;
    try { v = JSON.parse(localStorage.getItem(ADJ_KEY) || 'null'); } catch (e) { v = null; }
    _adjCache = (v && typeof v === 'object' && v.d === d && v.pages && typeof v.pages === 'object') ? v : { d: d, pages: {} };
    return _adjCache;
  }
  function adjFor(exId) {
    var p = adjAll().pages[PID];
    var a = p && p[exId];
    return (a && typeof a === 'object') ? a : {};
  }
  function setAdj(exId, patch) {
    var all = adjAll(), p = all.pages[PID] || (all.pages[PID] = {});
    var cur = p[exId] || {}, k;
    for (k in patch) { if (patch[k]) cur[k] = patch[k]; else delete cur[k]; }
    if (Object.keys(cur).length) p[exId] = cur; else delete p[exId];
    if (!Object.keys(p).length) delete all.pages[PID];
    if (Object.keys(all.pages).length) writeStore(ADJ_KEY, JSON.stringify(all));
    else { try { localStorage.removeItem(ADJ_KEY); } catch (e) {} }
    _adjCache = all;
  }
  // How many of today's sets on this exercise are already logged (the working
  // rows a skip keeps).
  function loggedToday(exId) {
    var hist = st()[ek(exId)], d = dayStamp();
    if (!Array.isArray(hist)) return 0;
    for (var i = 0; i < hist.length; i++) {
      if (hist[i] && hist[i].d === d && hist[i].sets) return Object.keys(hist[i].sets).length;
    }
    return 0;
  }

  // An added set belongs to the exercise's place in the workout, so it is kept
  // under the original lift: a swap, and its undo, both still show it.
  function addIdOf(card, exId) { return preSwapIdOf(card) || exId; }

  function planFor(card, setsStr) {
    if (setsStr == null) setsStr = setsOf(card);
    var nmEl = card.querySelector('.ex-name, .ss-name, .lift-name, .var-name');
    // noDrop: "(drop set)" is in the name, and the day this came from took it off.
    var drop = card.dataset && card.dataset.mcNoDrop ? { is: false, drops: [] } : parseDrop(nmEl ? nmEl.textContent : '', setsStr);
    // A drop set added in Program Manager or by the athlete (program-overrides.js):
    // rows after the working sets, unless the scheme already has its own (F-036).
    var more = !drop.is && card.dataset && card.dataset.mcDrop;
    if (more) drop = { is: true, drops: more.split(','), kind: 'drop' };
    var work = drop.is && !more ? stripDrop(setsStr) : setsStr;
    var n = setCount(work);
    var nd = drop.is ? drop.drops.length : 0;   // number of appended drop rows
    var stated = statesSetCount(work);
    // A reduced day, through reduceFor() below: the one place either reason
    // changes a row count, so the logger, Finish's denominator and the
    // schedule generator's deload check cannot disagree.
    var cut = 0, capped = false, rv = reducedVolume();
    if (rv.on) {
      var red = reduceFor(rv.reason, n, nd, stated);
      cut = red.cut; capped = red.capped; n = red.n; nd = red.nd;
      if (capped) drop = { is: false, drops: [] };
    }
    // R5 step 3: today's adjustments. Added sets are working sets, so they
    // sit before any drop rows; a skip keeps only the sets already logged.
    // Both flow through `total`, so the row list, the counter and Finish's
    // denominator (plannedSetCount) all agree from this one place.
    var adj = {}, exId = '';
    try { exId = exIdOf(card); adj = { skip: adjFor(exId).skip, add: adjFor(addIdOf(card, exId)).add }; } catch (e) { adj = {}; }
    var added = 0, skipped = false;
    if (adj.skip) {
      skipped = true;
      n = Math.min(n + (adj.add || 0), loggedToday(exId));
      nd = 0;
    } else if (adj.add > 0) {
      added = Math.min(adj.add, 20);
      n += added;
    }
    return { nmEl: nmEl, drop: skipped ? { is: false, drops: [] } : drop, work: work, n: n, nd: nd, total: n + nd,
             stated: stated, cut: cut, capped: capped, reason: rv.on ? rv.reason : '',
             added: added, skipped: skipped };
  }
  // How a reduced day changes ONE exercise (flagship readiness C, D-25).
  //
  //   'deload'     the program's own scheduled deload. A real one, as decided
  //                with the owner: a third to half of the working sets go
  //                (keep floor(2n/3): 5 -> 3, 4 -> 2, 3 -> 2, 6 -> 4, 8 -> 5),
  //                and the intensity cues are capped. Drop rows are removed,
  //                because a drop set is taken to failure and a deload is
  //                not. Phase 4 cut one set and left the drops. Strength &
  //                Supersets authors week 6 as its heaviest week (157 rows
  //                against 142-154), and one set fewer built it at 123, only
  //                13% under the block's lightest week; this builds 89.
  //                tools/gen-schedules.js checks every deload on that basis.
  //   'readiness'  the athlete chose Lighter in the pre-session brief. One
  //                working set fewer, drops kept: a lighter session, not a
  //                deload.
  //
  // A prescription that never stated a set count is left alone either way
  // (P2-12): trimming a default the program did not ask for would be
  // inventing a number twice over. Nor is a single set cut.
  function reduceFor(reason, n, nd, stated) {
    var out = { n: n, nd: nd, cut: 0, capped: false };
    if (reason === 'deload') {
      if (nd > 0) { out.nd = 0; out.capped = true; }
      if (stated && n > 1) { out.n = Math.max(1, Math.floor(n * 2 / 3)); out.cut = n - out.n; }
    } else if (reason === 'readiness') {
      if (stated && n > 1) { out.n = n - 1; out.cut = 1; }
    }
    return out;
  }
  // What this card asks for today, as data: its working sets with each one's
  // reps, then the drops, cluster, tempo and rest that go with them.
  function prescription(card) {
    var p = planFor(card), reps = [], d = card.dataset, u = unitOf(p.work);
    for (var i = 0; i < p.n; i++) reps.push(String(repFor(p.work, i) || 'AMRAP') + (u ? ' ' + u : ''));
    var tEl = card.querySelector('.a-pill.tempo, .a-ss-tempo, .tb-tempo');
    var tempo = tEl ? (tEl.getAttribute('data-tempo-label') || tEl.textContent).replace(/tempo|⏱\uFE0F?/gi, '').trim() : '';
    var rest = card.querySelector('.rest-timer[data-secs]');
    // What the extra rows are: a drop set, or a cluster / second block / back-off.
    var kind = !p.nd ? '' : p.drop.kind === 'drop' && card.classList.contains('is-cluster') ? 'cluster' : p.drop.kind;
    var between = kind === 'cluster' ? /(\d+)\s*s(?:ec\w*)?\.?\s*(?:b\/t|between)/i.exec(card.textContent) : null;
    return { noDrop: !p.nd && /\bdrop\b/i.test(displayNameOf(card)), dropKind: kind === 'drop' ? '' : kind, name: displayNameOf(card), sets: p.n, reps: reps, drops: p.nd ? p.drop.drops.slice() : [],
      cluster: d.mcCluster || '', clusterRest: d.mcClusterRest || (between ? between[1] + 's' : ''), tempo: tempo,
      rest: rest ? parseInt(rest.dataset.secs, 10) || 0 : 0 };
  }
  function plannedSetCount(card) {
    try { return planFor(card).total; } catch (e) { return 0; }
  }

  // ---- rest seconds from the card's rest timer ---------------------------
  function restSecs(card) {
    var t = card.querySelector('.rest-timer');
    if (t && t.dataset && t.dataset.rest && typeof TMR !== 'undefined' && TMR.parseSeconds)
      return TMR.parseSeconds(t.dataset.rest) || 60;
    return 60;
  }

  // ---- check handler -----------------------------------------------------
  // A cluster working set (see build()'s clusterParts handling) carries
  // SEVERAL .mcl-r reps inputs in one row — one bubble per mini-set — instead
  // of the usual single reps box, so the athlete can log what they actually
  // hit on each mini-set (e.g. "5+5+6" when the last one came up short). Read
  // them all and join with '+' into the same rVal string a plain row would
  // produce; every downstream consumer (save/history/Supabase) just sees text.
  function clusterRVal(row) {
    var mini = row.querySelectorAll('.mcl-r');
    if (mini.length <= 1) return mini.length ? mini[0].value.trim() : '';
    return Array.prototype.map.call(mini, function (m) { return m.value.trim() || m.placeholder || ''; }).join('+');
  }
  // A weight a set may be saved with (fleet audit B-TAP-500). Empty is a
  // bodyweight set. A negative, unreadable or fat-finger number is refused
  // with the reason, because a saved one becomes the lift's best, its volume
  // and the next session's suggestion. `value` is the number as stored, so
  // "1e3" or "12.50" are written the way they read.
  var MAX_SET_LB = 2000;
  function checkWeight(raw) {
    var v = String(raw == null ? '' : raw).trim();
    if (v === '') return { ok: true, value: '' };
    var n = Number(v);
    if (!isFinite(n)) return { ok: false, why: 'That weight isn\'t a number.' };
    if (n < 0) return { ok: false, why: 'Weight can\'t be negative.' };
    if (n > MAX_SET_LB) return { ok: false, why: n + ' lb is more than a set can log (' + MAX_SET_LB + ' lb). Check the weight.' };
    return { ok: true, value: String(Math.round(n * 100) / 100) };
  }
  // Reps (Beyond the fixes D4): a whole number up to MAX_SET_REPS, or empty.
  // A cluster row's "5+5+6" is checked part by part.
  var MAX_SET_REPS = 200;
  // `most`: a 300-rep finisher is one set, so its own target raises the limit.
  function checkReps(raw, most) {
    most = Math.max(MAX_SET_REPS, 2 * (parseInt(most, 10) || 0));
    var v = String(raw == null ? '' : raw).trim();
    if (v === '') return { ok: true, value: '' };
    var parts = v.split('+');
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i].trim();
      if (!/^\d+$/.test(p)) return { ok: false, why: /^-/.test(p) ? 'Reps can\'t be negative.' : 'Reps are a whole number, like 8.' };
      if (+p > most) return { ok: false, why: p + ' reps is more than a set can log (' + most + '). Check the reps.' };
    }
    return { ok: true, value: parts.map(function (p) { return String(+p.trim()); }).join('+') };
  }
  // A weight far from this lift's best (D4): a slipped digit is the usual
  // cause, so the question offers the likely number. Returns null when the
  // weight is plausible, else { suggest } (suggest may be null).
  function weightOutlier(w, best) {
    if (!(w > 0)) return null;
    if (!(best > 0)) return w > 1000 ? { suggest: null } : null;
    var near = function (x) { return x >= best * 0.5 && x <= best * 1.5; };
    var tidy = function (x) { return Math.round(x * 100) / 100; };
    if (w > best * 2.5) return { suggest: near(w / 10) ? tidy(w / 10) : (near(w / 100) ? tidy(w / 100) : best) };
    if (best >= 20 && w < best * 0.25) return { suggest: near(w * 10) ? tidy(w * 10) : null };
    return null;
  }
  function refuseWeight(w, why) {
    try { w.setAttribute('aria-invalid', 'true'); } catch (e) {}
    var clear = function () { w.removeAttribute('aria-invalid'); w.removeEventListener('input', clear); };
    w.addEventListener('input', clear);
    if (window.MC_SHEET && MC_SHEET.alert) {
      try { MC_SHEET.alert(why); } catch (e) {}
    }
    try { w.focus(); w.select(); } catch (e) {}
  }
  // The row whose tick started the running auto-rest, and that rest's start.
  var lastAutoRest = null;
  function onCheck(card, exId, sn, rs) {
    var carriedRow = card.querySelector('#mclr-' + cssId(exId) + '-' + sn);
    if (carriedRow && carriedRow.classList.contains('mcl-carried')) return;
    var row = card.querySelector('#mclr-' + cssId(exId) + '-' + sn);
    if (!row) return;
    var ck = row.querySelector('.mcl-ck');
    var w = row.querySelector('.mcl-w');
    var rEl = row.querySelector('.mcl-r:not(.mcl-rmini)');
    if (ck.classList.contains('done')) {
      ck.classList.remove('done'); ck.textContent = '☐'; ck.setAttribute('aria-checked', 'false');
      row.classList.remove('done-row');
      // The rest this row's own tick started is for a set that is no longer
      // done (QA cycle 2: a double-tap ticked, unticked, and left a rest
      // running). A rest started any other way is left alone.
      if (lastAutoRest && lastAutoRest.row === row.id) {
        if (typeof TMR !== 'undefined' && TMR.startTime != null &&
            TMR.startTime === lastAutoRest.start && TMR.stop) {
          try { TMR.stop(); } catch (e) {}
        }
        lastAutoRest = null;
      }
      unsave(exId, sn);
      updateCount(card, exId);
      updateHist(card, exId);
      // mc-session.js drops this row from the live session record; it no
      // longer infers an untick from a row missing from the DOM (D-01).
      // `keep`: the same row is still ticked on ANOTHER program week today
      // (slotFor()), so the session record must keep pointing at it --
      // restore repaints a row only from its own week's set.
      try {
        var left = todaySets(exId), keep = false;
        if (left) Object.keys(left).forEach(function (k) { if (baseSn(k) === String(sn) && left[k]) keep = true; });
        document.dispatchEvent(new CustomEvent('mc:set-unchecked', { detail: { rowId: row.id, keep: keep } }));
      } catch (ee) {}
      // A-10: unchecking re-opens the row for edits, so it is typed-but-
      // unconfirmed again — re-arm the pending snapshot from whatever is in
      // the fields right now, same as if it had never been checked.
      setPending(exId, sn, w ? w.value.trim() : '', rEl ? rEl.value.trim() : '');
      clearPR(row);
      // FIX-05 (audit EN-6): remove the cloud row too. Unchecking used to be
      // local-only, so the row stayed in workout_logs forever and kept
      // winning the all-time maximum — a mistyped weight was uncorrectable.
      try {
        if (window.MC_SB && MC_SB.configured && MC_SB.unlogSet) {
          MC_SB.unlogSet({
            session_id: sessionId(),
            exercise: displayNameOf(card),
            set_number: cloudSn(exId, displayNameOf(card), sn)
          }).catch(function () {});
        }
      } catch (ue) {}
      return;
    }
    var wVal = w ? w.value.trim() : '';
    // A number box holding text reports '' -- that is not a bodyweight set.
    var wChk = (w && w.validity && w.validity.badInput) ? { ok: false, why: 'That weight isn\'t a number.' } : checkWeight(wVal);
    if (!wChk.ok) { refuseWeight(w, wChk.why); return; }
    if (wChk.value !== wVal) { wVal = wChk.value; w.value = wVal; }
    var rBad = Array.prototype.some.call(row.querySelectorAll('.mcl-r'), function (x) { return x.validity && x.validity.badInput; });
    var rChk = rBad ? { ok: false, why: 'Reps are a whole number, like 8.' } : checkReps(clusterRVal(row), repFor(planFor(card).work, sn - 1));
    if (!rChk.ok) { refuseWeight(rEl || row.querySelector('.mcl-r') || w, rChk.why); return; }
    if (w && wVal && row.dataset.mclOutlierOk !== wVal && window.MC_SHEET && MC_SHEET.confirm &&
        !row.classList.contains('mcl-row-amrap')) {
      var best = bestBefore(exId), odd = weightOutlier(parseFloat(wVal), best);
      if (odd) {
        var ask = wVal + ' lb is ' + (parseFloat(wVal) > best ? 'far above' : 'far below') +
          (best > 0 ? ' your best on this lift (' + best + ' lb).' : ' what a set usually logs.') +
          (odd.suggest ? ' Did you mean ' + odd.suggest + '?' : ' Log it anyway?');
        var typed = wVal;
        MC_SHEET.confirm(ask, { ok: 'Log ' + typed + ' lb', cancel: odd.suggest ? 'Use ' + odd.suggest + ' lb' : 'Fix it' }).then(function (yes) {
          if (yes) { row.dataset.mclOutlierOk = typed; onCheck(card, exId, sn, rs); return; }
          if (odd.suggest) { w.value = String(odd.suggest); try { w.dispatchEvent(new Event('input', { bubbles: true })); } catch (e) {} }
          try { w.focus(); w.select(); } catch (e) {}
        });
        return;
      }
    }
    var rVal = clusterRVal(row);
    // EN-7: effort is no longer a per-row control, so it is CARRIED FORWARD
    // from what this set already recorded rather than read off the row. Reading
    // the removed element here would have written '' on every re-check and
    // silently erased an answer the athlete had already given.
    var rpeVal = storedEffort(exId, sn);
    var pr = row.classList.contains('mcl-row-amrap') ? null : prCheck(exId, sn, wVal);
    var usageFirst = !sessionStarted();
    var usageIn = [w, rEl].filter(Boolean);
    var usageGhost = usageIn.length > 0 && usageIn.every(function (inp) { return !!inp.dataset.ghost; });
    save(exId, sn, wVal, rVal, rpeVal, shownNameOf(card), swapFromOf(card), pr, schemeOf(card), unitOf(planFor(card).work));
    usageRecord(usageFirst, usageGhost);
    // Now committed for real — checking always solidifies a ghosted
    // suggestion (typing is not required), and the pending draft is
    // superseded by the real entry mc_setlog_v1 now holds.
    Array.prototype.forEach.call([w, rEl], function (inp) {
      if (inp && inp.dataset.ghost) { inp.classList.remove('mcl-ghost'); delete inp.dataset.ghost; }
    });
    clearPending(exId, sn);
    // Best-effort Supabase write — builds durable per-set history for the
    // auto-weight pre-fill, fatigue flag, and PR milestone detection.
    // Never blocks the UI; all Supabase calls are fire-and-forget.
    try {
      if (window.MC_SB && MC_SB.configured && MC_SB.logSet) {
        var exName = displayNameOf(card);
        var muscle = classifyForCloud(exName);
        var wNum = wVal ? (parseFloat(wVal) || null) : null;
        // A cluster row's rVal is "5+5+6" — sum the mini-sets for a meaningful
        // total rep count rather than parseInt-ing just the first number.
        var repsNum = rVal && !unitOf(planFor(card).work)
          ? rVal.split('+').reduce(function (sum, p) { return sum + (parseInt(p, 10) || 0); }, 0) || null
          : null;
        var logEntry = {
          session_id:   sessionId(),
          logged_at:    new Date().toISOString(),   // the tick, not when the write got through
          exercise:     exName,
          muscle:       muscle,
          set_number:   cloudSn(exId, exName, sn),
          weight_lbs:   wNum,
          reps:         repsNum,
          rpe:          rpeVal || null,
          workout_name: document.title || '',
          program_id:   activeProgramId()
        };
        // Local high-water mark first (A-9) — a real network call only on
        // this exercise's first checked set THIS page load; every later one
        // this session is a synchronous cache read.
        var prevMaxP = wNum ? localMaxP(exName) : Promise.resolve(null);
        // R3 residual: if this write has to wait for a signal, the replay
        // sends the push the in-session check (prCheck(), local history) found.
        var offlinePush = pr ? {
          type: 'pr',
          title: '\uD83C\uDFC6 New PR \u2014 ' + exName,
          body: pr.w + ' lb, up from ' + pr.prev + ' lb. That is +' +
                Math.round(pr.w - pr.prev) + ' on your best.'
        } : null;
        // Queued before that lookup, which on a bad signal retries for seconds:
        // an app closed meanwhile lost the write, and an untick made meanwhile
        // was overtaken by it.
        if (MC_SB.queueSet) MC_SB.queueSet(logEntry, offlinePush);
        prevMaxP.then(function (prevMax) {
          MC_SB.logSet(logEntry, offlinePush).then(function (res) {
            if (res === false) return;             // unticked, re-ticked or already sent
            // PR detected: new weight beats a REAL historical max (audit G-03).
            // prevMax === null does not mean "no record to beat" — getMaxWeight()
            // returns null for three different situations: no Supabase client,
            // nobody signed in, and genuinely no history for this exercise. The
            // old `prevMax === null ||` read all three as a PR, so every first
            // logged set of every exercise fired "your best lift ever" — about
            // ten of them in a new user's first session, which is how a
            // celebration turns into noise people mute. A first log is a
            // baseline, not a record: require a known previous max to beat.
            if (wNum && prevMax !== null && wNum > prevMax && MC_SB.sendPush) {
              // Roadmap Phase 4 step 5: say what actually happened. "Your best
              // lift ever" is true of every PR and so tells the athlete
              // nothing; the number it BEAT is the part worth reading on a
              // lock screen, and it is already in hand here.
              MC_SB.sendPush({
                type: 'pr',
                title: '🏆 New PR — ' + exName,
                body: wNum + ' lb, up from ' + prevMax + ' lb. That is +' +
                      Math.round(wNum - prevMax) + ' on your best.'
              }).catch(function () {});
            }
            noteMax(exName, wNum);
          }).catch(function () {});
        }).catch(function () {
          MC_SB.logSet(logEntry, offlinePush).catch(function () {});
        });
      }
    } catch (e) {}
    ck.classList.add('done'); ck.textContent = '✓'; ck.setAttribute('aria-checked', 'true');
    // D5: the moment of the tick pops once; a repaint on load does not.
    ck.classList.remove('mcl-pop'); void ck.offsetWidth; ck.classList.add('mcl-pop');
    row.classList.add('done-row');
    // Light confirming tap on check -- or the PR pattern, on a new best.
    if (pr) { markPR(row, pr, displayNameOf(card)); MC_HAPTICS.pr(); }
    else MC_HAPTICS.tap();
    updateHist(card, exId);
    updateCount(card, exId);
    // "Start rest after logging" (Workout Settings, default on). Off, a tick
    // only logs; the rest chip still starts a countdown when tapped.
    if (rs > 0 && typeof TMR !== 'undefined' && TMR.start && prefOn('autoRest', true)) {
      var t = card.querySelector('.rest-timer');
      if (t) {
        // Use the rest value carried on the timer (from the program's data),
        // so the auto-countdown matches the prescribed rest exactly.
        var secs = (TMR.parseSeconds && TMR.parseSeconds(t.dataset.rest)) || rs;
        try { (typeof buildTimerFloat === 'function') && buildTimerFloat(); } catch (e) {}
        TMR.start(t, secs, 'Rest');
        lastAutoRest = { row: row.id, start: TMR.startTime };
      }
    }
  }
  function updateHist(card, exId) {
    var h = card.querySelector('.mcl-hist-' + cssId(exId));
    if (h) h.textContent = histText(exId, card);
  }
  // UX hybrid A, PR 2: the strip's segmented set bar. Rebuilt only when the
  // row count changes (+ Set / Skip) and repainted only when a segment's state
  // moves, so a re-render pass with nothing new writes nothing (the A-2 rule
  // the perf gate holds: no unconditional DOM writes on a scan).
  function paintStripBar(stripEl, done, total) {
    var bar = stripEl.querySelector('.mcl-strip-bar');
    if (!bar) return;
    var n = Math.max(0, Math.min(total, 12));
    if (bar.childElementCount !== n) {
      var html = '';
      for (var i = 0; i < n; i++) html += '<i></i>';
      bar.innerHTML = html;
    }
    var filled = total > 12 ? Math.round(done * 12 / total) : done;
    for (var j = 0; j < bar.children.length; j++) {
      var seg = bar.children[j], on = j < filled;
      if (seg.classList.contains('on') !== on) seg.classList.toggle('on', on);
    }
  }

  // Collapsed-header "done / total" so set progress reads without expanding.
  function updateCount(card, exId) {
    var cid = cssId(exId);
    var el = card.querySelector('.mcl-count-' + cid);
    if (!el) return;
    var rows = card.querySelectorAll('.mcl-row[id^="mclr-' + cid + '-"]');
    var done = 0;
    Array.prototype.forEach.call(rows, function (r) {
      if (r.querySelector('.mcl-ck.done')) done++;
    });
    el.textContent = done + '/' + rows.length;
    var allDone = done > 0 && done === rows.length;
    el.classList.toggle('done', allDone);
    // Logging every set is itself completion — mirror it onto the card's
    // .checked class so every consumer that already reads .checked (session
    // progress bar, live-summary %, activity log) picks it up without the
    // athlete also needing to tap the whole card as a separate gesture.
    card.classList.toggle('checked', allDone);

    // EN-7: the effort question appears when the exercise is finished, so it
    // is repainted wherever completion is recomputed — including restoreSets(),
    // which routes through here (audit S2).
    paintEffort(card, exId);

    var stripCount = card.querySelector('.mcl-strip-count-' + cid);
    if (stripCount) stripCount.textContent = done + '/' + rows.length + ' Sets';
    // R3: the strip is every card's resting state now, so it has to show
    // whether this one is actually finished rather than always looking done.
    var stripEl = card.querySelector('.mcl-strip');
    if (stripEl) {
      stripEl.classList.toggle('is-done', allDone);
      paintStripBar(stripEl, done, rows.length);
      scheduleRefold();
      var dotEl = stripEl.querySelector('.mcl-strip-dot');
      if (dotEl) {
        var idxEl2 = card.querySelector('.a-idx');
        var want = allDone ? '✓' : ((idxEl2 && idxEl2.textContent.trim()) || '•');
        if (dotEl.textContent !== want) dotEl.textContent = want;
      }
      // The strip carries an aria-label, and a label OVERRIDES the element's
      // own text for assistive tech — so the '3/5 Sets' span inside it is not
      // announced. Harmless while the strip only ever meant "finished"; under
      // R3 it is the resting state of every card and progress is the whole
      // point of it, so the label has to carry the count itself.
      var wantLbl = 'Expand ' + (stripEl.querySelector('.mcl-strip-name') || {}).textContent
                  + ', ' + done + ' of ' + rows.length + ' sets logged'
                  // P2-12: a row count nobody prescribed is announced as the
                  // default it is, not as the program's own number.
                  + (card.dataset.mcSetsUnstated ? ' (set count not prescribed)' : '');
      if (stripEl.getAttribute('aria-label') !== wantLbl) stripEl.setAttribute('aria-label', wantLbl);
    }
    var toggleEl = card.querySelector('.mcl-toggle');
    if (toggleEl) toggleEl.classList.toggle('mcl-alldone', allDone);

    // R5: a skipped exercise is finished for the handoff and the count, but
    // is not marked .checked: nothing should report it as trained.
    var skippedNow = card.dataset.mcSkipped === '1';
    if (skippedNow) {
      var skTxt = done ? (done + ' set' + (done === 1 ? '' : 's') + ' · skipped') : 'Skipped';
      if (el.textContent !== skTxt) el.textContent = skTxt;
      if (stripCount && stripCount.textContent !== skTxt) stripCount.textContent = skTxt;
    }
    var wasDone = !!card.__mclDone;
    card.__mclDone = allDone || skippedNow;
    if (skippedNow) allDone = allDone || !wasDone;
    if (allDone && !wasDone) {
      clearTimeout(card.__mclCollapseTimer);
      // §3.4 card handoff: collapse the just-finished card, then promote
      // whichever exercise is next in the day so the athlete's next tap is
      // already where they need it — the "auto-open" half of A-11 doing its
      // real work for the first time, since every OTHER setActiveCard()
      // caller only fires on a wrap the athlete already opened by hand.
      card.__mclCollapseTimer = setTimeout(function () {
        // Phase S3: whatever the athlete typed and has not saved yet is
        // written before anything moves (the 300ms draft debounce would
        // otherwise still be pending when the next card takes the screen).
        _flushDrafts();
        // Phase S1: "Auto move after logging" (default on). Off is what the
        // app did before S3: the finished card closes and nothing opens.
        if (!prefOn('autoMoveLog', true)) { setCollapsed(card, true); return; }
        var next = nextIncompleteUnit(card);
        // Collapsing is setActiveCard's job now, and it collapses everything
        // outside the NEXT exercise's group. That distinction is the whole
        // point: finishing leg A of a superset does not end the block, so A
        // must stay open while the athlete works leg B — the old
        // unconditional collapse here closed A and setActiveCard(B) reopened
        // it a frame later. With nothing left to promote there is no group to
        // belong to, so the finished card collapses on its own.
        if (!next) { setCollapsed(card, true); return; }
        setActiveCard(next);
        try {
          var reduced = document.documentElement.getAttribute('data-motion') === 'off' || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
          next.scrollIntoView(reduced ? { block: 'nearest' } : { behavior: 'smooth', block: 'nearest' });
        } catch (e) {}
      }, 600);
    } else if (wasDone && !allDone) {
      // Unchecking a set on a FINISHED card re-expands it — the checkboxes
      // have to be visible to uncheck another one. Guarded on the
      // done->not-done transition (wasDone), not on !allDone alone: under R3
      // every card is collapsed at rest, so the old unguarded form re-expanded
      // all ten of them on every updateCount() pass.
      clearTimeout(card.__mclCollapseTimer);
      membersOf(card).forEach(function (m) { setCollapsed(m, false); });
    } else if (!allDone) {
      clearTimeout(card.__mclCollapseTimer);
    }
  }
  function cssId(id) { return String(id).replace(/[^a-zA-Z0-9_-]/g, '_'); }
  function escHtml(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

  // ---- auto-collapse to a compact strip once every set is done -----------
  // Fires only on the false->true transition of "all sets done" (tracked via
  // card.__mclDone), never on every updateCount() pass — so an athlete who
  // reopens an already-finished card to tweak an RPE isn't fought by the
  // timer re-collapsing it out from under them. Unchecking a set (allDone
  // flips back to false) force-expands immediately and cancels any pending
  // auto-collapse, since the checkboxes have to be visible to uncheck one.
  function setCollapsed(card, val) {
    card.classList.toggle('mcl-collapsed', val);
    var strip = card.querySelector('.mcl-strip');
    if (strip) strip.setAttribute('aria-expanded', String(!val));
    scheduleRefold();
  }

  // ---- UX hybrid A, PR 4: fold finished exercises into one row -------------
  // A finished exercise already rests as a green ✓ strip (R3). Six of them is
  // ~360px of done work between the header and the lift you are on. Once two or
  // more finished units share a list, they hide behind ONE "N done" row placed
  // before the list's first unit; tapping it shows them, each as the strip it
  // always was. Owner decision 2026-12-02 (fold, not dim), from the live demo.
  //   • A unit is a card, or a whole superset (.ss-card) once every leg is done.
  //   • Only units that are finished, collapsed and not active fold, so opening
  //     one (to untick a set) takes it out of the fold with no extra code.
  //   • A list in reorder mode (.mc-reordering) never folds: every card shows.
  //   • Writes only when something changes (A-2's rule, held by the perf gate).
  var FOLD_MIN = 2;
  var refoldTimer = null;
  function scheduleRefold() {
    if (refoldTimer) return;
    refoldTimer = setTimeout(function () { refoldTimer = null; try { refold(); } catch (e) {} }, 0);
  }
  function legsOfUnit(u) {
    if (u.classList.contains('ss-card')) return Array.prototype.slice.call(u.querySelectorAll('.ss-ex'));
    return [u];
  }
  function isFinishedUnit(u) {
    var legs = legsOfUnit(u);
    if (!legs.length) return false;
    for (var i = 0; i < legs.length; i++) {
      var m = legs[i], s = m.querySelector('.mcl-strip');
      if (!s || !s.classList.contains('is-done') || !m.classList.contains('mcl-collapsed') || m.classList.contains('active')) return false;
    }
    return true;
  }
  var FOLD_CHECK = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" ' +
    'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
  function paintFoldRow(row, n, open) {
    var label = n + ' exercises done';
    var aria = n + ' finished exercises, ' + (open ? 'tap to hide them' : 'tap to show them');
    if (row.getAttribute('data-n') !== String(n)) {
      row.setAttribute('data-n', String(n));
      var dots = '';
      for (var i = 0; i < Math.min(n, 12); i++) dots += '<i></i>';
      row.innerHTML = '<span class="mcl-fold-ico">' + FOLD_CHECK + '</span><span class="mcl-fold-lbl">' + label +
        '</span><span class="mcl-fold-dots" aria-hidden="true">' + dots + '</span><span class="mcl-fold-chev" aria-hidden="true">›</span>';
    }
    if (row.getAttribute('aria-expanded') !== String(open)) row.setAttribute('aria-expanded', String(open));
    if (row.getAttribute('aria-label') !== aria) row.setAttribute('aria-label', aria);
  }
  function refold() {
    var units = [];
    Array.prototype.forEach.call(document.querySelectorAll(UNIT_SEL_R3), function (c) {
      if (!c.querySelector('.mcl-strip')) return;
      var u = groupOf(c);
      if (units.indexOf(u) < 0) units.push(u);
    });
    var parents = [], lists = [];
    units.forEach(function (u) {
      var p = u.parentElement;
      if (!p) return;
      var k = parents.indexOf(p);
      if (k < 0) { parents.push(p); lists.push([u]); } else lists[k].push(u);
    });
    // a fold row whose list no longer has units (a re-render) goes too
    Array.prototype.forEach.call(document.querySelectorAll('.mcl-fold'), function (r) {
      if (parents.indexOf(r.parentElement) < 0) r.remove();
    });
    parents.forEach(function (p, k) {
      var list = lists[k];
      var done = list.filter(isFinishedUnit);
      var fold = !p.classList.contains('mc-reordering') && done.length >= FOLD_MIN;
      var row = null;
      for (var c = p.firstElementChild; c; c = c.nextElementSibling) if (c.classList.contains('mcl-fold')) { row = c; break; }
      if (!fold) {
        if (row) row.remove();
        list.forEach(function (u) { if (u.classList.contains('mcl-folded')) u.classList.remove('mcl-folded'); });
        return;
      }
      if (!row) {
        row = document.createElement('button');
        row.type = 'button';
        row.className = 'mcl-fold';
        row.addEventListener('click', function (e) {
          e.stopPropagation();
          p.__mclFoldOpen = !p.__mclFoldOpen;
          refold();
        });
      }
      if (list[0].previousElementSibling !== row) p.insertBefore(row, list[0]);
      var open = !!p.__mclFoldOpen;
      // the row counts exercises, so a finished tri-set is three, not one
      var nEx = done.reduce(function (s, u) { return s + legsOfUnit(u).length; }, 0);
      paintFoldRow(row, nEx, open);
      list.forEach(function (u) {
        var want = !open && done.indexOf(u) >= 0;
        if (u.classList.contains('mcl-folded') !== want) u.classList.toggle('mcl-folded', want);
      });
    });
  }

  // ---- A-14: split the collapsed strip from the expensive logger body ----
  // build() used to do both in one pass, for every card on the page, even
  // though R3 already collapses every card but one to a 71px strip — a
  // multi-day page built the full per-set <input> markup (ghost-fill, two
  // localStorage history reads per row, blur/input listeners) for cards
  // nobody had opened yet. buildStrip() is the cheap part every card still
  // gets eagerly (the 0/N badge has to read correctly at rest); buildRows()
  // is the expensive part, now built only when a card is actually activated
  // (see setActiveCard() and MCSetlogUtil.ensureRowsBuilt below). build()
  // itself stays as a "do both" entry point, unchanged for callers that
  // still want the old eager behavior — run() keeps using it for superset
  // legs (see run(), and the note there on why supersets stay eager).
  function buildStrip(host, card, exId, setsStr, rs) {
    if (!host) return;
    // A card that carries this logger is completed by its sets and nothing
    // else (owner decision, QA collision audit): MC_CARD_TAP_IGNORE names this
    // class, so the old "tap the card body to check it off" handlers ignore
    // every tap on it, the exercise name included. Set on every strip pass,
    // so a lazily-built card (A-14) is covered before its rows exist.
    // Write only on change: classList.add() rewrites the class attribute even
    // when the class is already there, and this runs on every strip pass, so
    // an unconditional add queued a mutation per card per pass and MC_SCAN
    // answered each with another pass. Measured on mm-p1 with a rest running:
    // 398.8 mutation records/s against a budget of 15 (A-2's rule, again).
    if (card && card.classList && !card.classList.contains('mcl-host')) card.classList.add('mcl-host');
    // Strip any OTHER wave3 logger / notes UI EVERY pass (before the early
    // return), so page-native scripts that re-add their UI after us (e.g.
    // pmc-workout's .ex-notes) don't win the race. Runs here (not in
    // buildRows) so it still happens for every card every pass, not just
    // whichever one is currently active.
    Array.prototype.forEach.call(
      host.querySelectorAll('.setlog-toggle, .setlog-wrap, .note-btn, .note-area, .ex-notes-toggle, .ex-notes-wrap, .log-row'),
      function (n) { n.remove(); }
    );
    if (card.querySelector('.mcl-strip')) return;   // ours already present

    var cid = cssId(exId);
    var plan = planFor(card, setsStr);
    var nmEl = plan.nmEl;
    var exNameText = nmEl ? nmEl.textContent.trim() : 'Exercise';
    var total = plan.total;

    // ---- collapsed-strip view ---------------------------------------------
    // Appended as a sibling of `host` (i.e. a direct child of `card` itself,
    // whether or not host === card) rather than inside it, so a single CSS
    // rule keyed off `card` — "hide every direct child except .mcl-strip" —
    // hides the ENTIRE original card content (name/badges/reps/timer/notes/
    // logger) in one shot, on every template shape this file renders onto
    // (single .ex-body wrapper, bare .ss-ex/.ex-item children, etc.) with no
    // per-page markup change required. See mc-setlog.css .mcl-collapsed.
    var strip = document.createElement('button');
    strip.type = 'button';
    strip.className = 'mcl-strip';
    strip.setAttribute('aria-expanded', 'false');
    strip.setAttribute('aria-label', 'Expand ' + exNameText + ', 0 of ' + total + ' sets logged');
    // R3: the dot carries the exercise's position while the card is
    // unstarted, and updateCount() swaps it for a ✓ once every set is
    // logged. It used to be a hard-coded ✓ because the strip only ever
    // appeared on finished cards.
    var idxEl = card.querySelector('.a-idx');
    var idxTxt = idxEl ? idxEl.textContent.trim() : '';
    strip.innerHTML =
      '<span class="mcl-strip-dot" aria-hidden="true">' + escHtml(idxTxt || '•') + '</span>' +
      '<span class="mcl-strip-name">' + escHtml(exNameText) + '</span>' +
      '<span class="mcl-strip-count mcl-strip-count-' + cid + '">0/' + total + ' Sets</span>' +
      '<span class="mcl-strip-chev" aria-hidden="true">›</span>' +
      // UX hybrid A, PR 2: one segment per planned set, filled as sets are
      // ticked, so progress reads from the resting strip at a glance.
      '<span class="mcl-strip-bar" aria-hidden="true"></span>';
    strip.addEventListener('click', function (e) {
      e.stopPropagation(); e.preventDefault();
      clearTimeout(card.__mclCollapseTimer);
      // Tapping a strip promotes that exercise — which collapses whichever
      // card was expanded (setActiveCard also builds its rows under A-14).
      setActiveCard(card);
    });
    card.appendChild(strip);
    // The count above starts at 0/total and updateCount() corrects it; the
    // set bar starts the same way, so an unvisited card shows its segments.
    paintStripBar(strip, 0, total);
    var today = todaySets(exId);
    if (plan.skipped || (today && Object.keys(today).length)) card.__mclToday = true;
    // R3: a freshly built card rests collapsed unless it is the one the
    // athlete is already on. Guarded on first build only (__mclR3Init) so a
    // later re-render pass never re-collapses a card mid-set.
    if (!card.__mclR3Init) {
      card.__mclR3Init = true;
      if (!card.classList.contains('active')) setCollapsed(card, true);
    }
  }

  // ---- render the full per-set logger onto a host element ----------------
  // The expensive half: history reads, ghost-fill, one <input> row per
  // prescribed set. Idempotent (checks .mcl-wrap) and safe to call whether
  // or not buildStrip() already ran for this card.
  function buildRows(host, card, exId, setsStr, rs) {
    if (!host) return;
    buildStrip(host, card, exId, setsStr, rs);
    if (host.querySelector('.mcl-wrap')) return;   // ours already present

    var cid = cssId(exId);

    // Separate the WORKING sets from any appended drop set so the drop is never
    // folded into (and garbling) the working-set rows. See parseDrop/stripDrop.
    var plan = planFor(card, setsStr);
    var nmEl = plan.nmEl;
    var exNameText = nmEl ? nmEl.textContent.trim() : 'Exercise';
    var drop = plan.drop;
    var work = plan.work;
    var n = plan.n;
    var nd = plan.nd;                           // number of appended drop rows
    var total = plan.total;
    // P2-12: mark the card when its row count is this file's 3-row DEFAULT
    // rather than anything the prescription stated, so the guess is visible
    // (counter tooltip, strip screen-reader label) instead of silent.
    // Written only on change — an unconditional attribute write is the
    // observe/write feedback loop the card-integration roadmap exists to keep
    // out (audit A-2).
    var wantUnstated = plan.stated ? '' : '1';
    if ((card.dataset.mcSetsUnstated || '') !== wantUnstated) {
      if (wantUnstated) card.dataset.mcSetsUnstated = wantUnstated;
      else delete card.dataset.mcSetsUnstated;
    }
    var dropAmrap = nd === 1 && drop.drops[0] === 'AMRAP';
    var clusterParts = parseClusterAttr(card.dataset.mcCluster);
    var clusterRestLabel = card.dataset.mcClusterRest || '';

    var dropTag = '', dropTitle = '';
    // Kitchen Sink writes its clusters "15, 12, 12 → 3×10", the shape of a drop.
    // The card says which it is.
    if (drop.is && drop.kind === 'drop' && card.classList.contains('is-cluster')) drop.kind = 'cluster';
    var extra = !drop.is || dropAmrap && !card.classList.contains('is-drop') ? '' : drop.kind === 'cluster' || drop.kind === 'drop' ? drop.kind : '';
    if (extra) card.dataset.mcExtra = extra; else delete card.dataset.mcExtra;   // its colour (base.css)
    if (drop.is && drop.kind === 'cluster') {
      dropTag = '+ ' + nd + ' CLUSTER';
      dropTitle = 'Cluster — ' + nd + ' mini-set' + (nd > 1 ? 's' : '') +
                  ' after your working sets, short rest between';
    } else if (drop.is && drop.kind === 'backoff') {
      dropTag = nd > 1 ? ('+ ' + nd + ' BACK-OFF') : '+ BACK-OFF';
      dropTitle = 'Back-off — lighter set' + (nd > 1 ? 's' : '') + ' after your working sets';
    } else if (drop.is && drop.kind === 'then' && !dropAmrap) {
      dropTag = '+ ' + nd + ' SETS';
      dropTitle = nd + ' more set' + (nd > 1 ? 's' : '') + ' after your first block';
    } else if (drop.is) {
      dropTag = nd > 1 ? ('+ ' + nd + ' DROPS') : (dropAmrap ? '+ AMRAP' : '+ DROP');
      dropTitle = nd > 1
        ? ('Drop sets — ' + nd + ' successive drops after your working sets')
        : (dropAmrap ? 'Drop set — extra set to failure after your working sets'
                     : 'Drop set — strip weight after the last set, rep out (~' + drop.drops[0] + ')');
    }
    var toggle = document.createElement('div');
    toggle.className = 'mcl-toggle';
    toggle.innerHTML = '<span class="mcl-chev">▾</span><span class="mcl-lbl">Log Sets</span>' +
                       '<span class="mcl-count mcl-count-' + cid + '"' +
                         (plan.stated ? '' : ' title="This exercise\u2019s prescription does not say how many sets ' +
                           '\u2014 showing ' + total + ' by default"') + '>0/' + total + '</span>' +
                       (drop.is ? '<span class="mcl-amrap" title="' + dropTitle + '">' + dropTag + '</span>' : '') +
                       '<span class="mcl-hist mcl-hist-' + cid + '">' + histText(exId, card) + '</span>';

    // Manual collapse control — only visible once mcl-alldone is set on this
    // toggle (updateCount()), i.e. after every set is logged. Lets an athlete
    // who reopened a finished card (e.g. to tweak an RPE) shrink it back down
    // themselves instead of waiting for the auto-collapse, which only fires
    // once, on the moment the LAST set gets checked.
    var collapseBtn = document.createElement('button');
    collapseBtn.type = 'button';
    collapseBtn.className = 'mcl-collapse-btn';
    collapseBtn.setAttribute('aria-label', 'Collapse ' + exNameText);
    collapseBtn.textContent = 'Collapse';
    collapseBtn.addEventListener('click', function (e) {
      e.stopPropagation(); e.preventDefault();
      clearTimeout(card.__mclCollapseTimer);
      setCollapsed(card, true);
    });
    toggle.appendChild(collapseBtn);

    var wrap = document.createElement('div');
    wrap.className = 'mcl-wrap';
    // R2: the column-header row (SET/WEIGHT/REPS/RPE) was deleted — 23px on
    // every card, times every exercise on the page. The row-number divs
    // (1, 2, 3…) already read as "set" positionally, and the weight/reps inputs' own
    // placeholder text ("lb" / "reps" when nothing else fills it) already
    // does the labeling job the header row was duplicating — "the inputs'
    // own placeholders, which is where a mobile form puts them anyway."
    var html = '', scheme = schemeOf(card), unit = unitOf(work);
    for (var i = 0; i < total; i++) {
      var sn = i + 1, last = lastLike(exId, sn, scheme);
      var dropIdx = i - n;                          // ≥0 ⇒ this is a drop row
      var isDropRow = drop.is && dropIdx >= 0;
      var dropTarget = isDropRow ? drop.drops[dropIdx] : '';
      var pr = isDropRow ? '' : repFor(work, i);
      // Quick Pump's history-aware weight seed (Phase 2.4): a fresh Quick
      // Pump session has no mc_setlog_v1 history of its own (new id every
      // generation), so `last` is always empty there — this is local-only
      // (mc_workout_log_v1), set-1-only, and never overrides real history.
      var seedWeight = (i === 0 && !last) ? parseFloat(card.dataset && card.dataset.mcSeedWeight) : 0;
      var wPh = (last && last.w) ? (last.w + ' lb') : (seedWeight ? (seedWeight + ' lb') : 'lb');
      // An open-ended WORKING row must say so, the same way a drop row already
      // does. Only the drop branch used to produce the literal 'AMRAP', so a
      // prescription that is open-ended all the way through ("3×AMRAP",
      // "AMRAP × 3", "×failure") fell through to the generic 'reps' — on the
      // Pos-10 bodyweight finisher, which the Weekly Layout Standard makes
      // mandatory on every training day, so it is the app's MOST COMMON AMRAP
      // and the one place the cue went missing. Measured on 10 pages: 11 cards.
      //
      // The tempting fix is to make repFor() return a number for an open rep
      // token; that is the exact bug the isOpenRep work removed ("4×AMRAP"
      // asking for 4 reps). So the target stays empty and only the PLACEHOLDER
      // changes. That is safe because nothing reads a single row's placeholder:
      // onCheck() takes clusterRVal(row), whose one-box branch returns
      // mini[0].value, and tap-to-fill reads data-fill (rFill), a separate
      // variable. Display only, by construction.
      var openWork = !pr && /(^|[^a-z])(amrap|∞|failure|fail|max)\b/i.test(String(work == null ? '' : work));
      var rPh = isDropRow ? (dropTarget === 'AMRAP' ? 'AMRAP' : (dropTarget || 'reps'))
                          : (pr || (openWork ? 'AMRAP' : (last && last.r ? last.r : (unit || 'reps'))));
      // One-tap fill values: focusing an empty field drops in last session's
      // weight (and the prescribed / last reps) so the athlete confirms instead
      // of retyping. Carry-down (below) keeps later sets' fill in sync with set 1.
      var wFill = (last && last.w) ? last.w : (seedWeight || '');
      var rFill = isDropRow ? (dropTarget === 'AMRAP' ? '' : dropTarget)
                            : (pr || (last && last.r) || '');

      // A-10 + ghost prefill (§3.3): a typed-but-unchecked value left over
      // from before an interrupted reload is REAL and wins outright. Failing
      // that, the suggested fill above (last session's weight / the
      // prescribed-or-last reps) is shown AS the field's value rather than
      // only as a placeholder, marked .mcl-ghost so it reads as "suggested,
      // not yet confirmed" (see mc-setlog.css) — tapping ✓ commits it exactly
      // as typed, same as any other value. Drop-row reps are a task label
      // (AMRAP / a numeric target), not history, so they are never ghosted —
      // ghosting a target as if it were "what you did last time" would lie.
      var pend = getPending(exId, sn);
      var wValue = (pend && pend.w) ? pend.w : wFill;
      var wGhost = !(pend && pend.w) && wValue !== '';
      var rValue = (pend && pend.r) ? pend.r : (isDropRow ? '' : rFill);
      var rGhost = !(pend && pend.r) && !isDropRow && rValue !== '';

      // A cluster working set (not a drop row) gets N reps bubbles — one per
      // mini-set — pre-populated with what was actually logged last time, or
      // the prescribed target when there's no history, instead of one plain
      // reps box. Everything else about the row (weight, RPE, checkbox, the
      // rest-timer it triggers) is identical to a normal working set.
      var isClusterRow = !isDropRow && clusterParts.length > 0;
      var repsCellHtml, clusterRowHtml = '';
      // R6: the inputs had no label at all; a screen reader announced "edit
      // text". Named by set, and enterkeyhint gives the keyboard a Next /
      // Done key that the keydown handler below acts on.
      var rowLbl = isDropRow ? 'Drop set' + (nd > 1 ? ' ' + (dropIdx + 1) : '') : 'Set ' + sn;
      if (isClusterRow) {
        var lastParts = (last && last.r && last.r.indexOf('+') !== -1) ? last.r.split('+') : null;
        repsCellHtml = '<div class="mcl-rcell"></div>';
        var bubbles = clusterParts.map(function (target, k) {
          var v = (lastParts && lastParts[k] !== undefined) ? lastParts[k].trim() : target;
          return '<input class="mcl-inp mcl-r mcl-rmini" type="number" inputmode="numeric" value="' + v + '" title="Mini-set ' + (k + 1) + ' reps"' +
            ' enterkeyhint="' + (k === clusterParts.length - 1 ? 'done' : 'next') + '" aria-label="' + rowLbl + ', mini-set ' + (k + 1) + ' reps">';
        }).join('<span class="mcl-cluster-plus">+</span>');
        clusterRowHtml = '<div class="mcl-cluster-row">' +
          '<span class="mcl-cluster-lbl">🧩 Cluster' + (clusterRestLabel ? ' · ' + clusterRestLabel : '') + '</span>' +
          '<div class="mcl-cluster-bubbles">' + bubbles + '</div>' +
        '</div>';
      } else {
        repsCellHtml = (unit && !isDropRow ? '<div class="mcl-unit" data-unit="' + unit + '">' : '') + '<input class="mcl-inp mcl-r' + (rGhost ? ' mcl-ghost' : '') + '" type="number" inputmode="numeric" placeholder="' + rPh + '"' +
          ' enterkeyhint="done" aria-label="' + rowLbl + (unit && !isDropRow ? (unit === 'min' ? ' minutes' : ' seconds') : ' reps') + '"' +
          (rValue !== '' ? ' value="' + rValue + '"' : '') +
          (rFill !== '' ? ' data-fill="' + rFill + '"' : '') +
          (rGhost ? ' data-ghost="1"' : '') + '>' + (unit && !isDropRow ? '</div>' : '');
      }

      html += '<div class="mcl-row' + (isDropRow ? ' mcl-row-amrap' : '') + '" id="mclr-' + cid + '-' + sn + '">' +
                '<div class="mcl-num">' + (isDropRow ? '↓' : sn) + '</div>' +
                '<input class="mcl-inp mcl-w' + (wGhost ? ' mcl-ghost' : '') + '" type="number" inputmode="decimal" min="0" max="' + MAX_SET_LB + '" step="any" placeholder="' + wPh + '"' +
                  ' enterkeyhint="next" aria-label="' + rowLbl + ' weight, pounds"' +
                  (wValue !== '' ? ' value="' + wValue + '"' : '') +
                  (wFill !== '' ? ' data-fill="' + wFill + '"' : '') +
                  (wGhost ? ' data-ghost="1"' : '') + '>' +
                repsCellHtml +
                // EN-7 (roadmap Phase 4 step 4): the per-row RPE chip is gone.
                // It cycled seven values on EVERY row — six taps to reach "to
                // failure" — and effort was recorded on 1.6% of sets. Every
                // consumer (mc-suggest.js, mc-strain.js, mc-readiness.js) tests
                // the SAME predicate, `rpe === 'F' || parseFloat(rpe) >= 9.5`,
                // so six choices only ever produced two outcomes. One
                // three-choice question on the finished exercise now, below.
                '<button type="button" class="mcl-ck set-check" role="checkbox" aria-checked="false" ' +
                  'aria-label="Set ' + sn + '" data-sn="' + sn + '">☐</button>' +
                clusterRowHtml +
              '</div>';
    }
    wrap.innerHTML = html;

    // wiring
    toggle.addEventListener('click', function (e) {
      e.stopPropagation(); e.preventDefault();
      var open = wrap.classList.toggle('open');
      toggle.classList.toggle('open', open);
      toggle.querySelector('.mcl-lbl').textContent = open ? 'Hide' : 'Log Sets';
      // Hide closes the whole card to its strip, not just the set rows — the
      // rows-only state left the header and notes up with nothing to log.
      if (open) setActiveCard(card);
      else if (!closeUnit(card)) setActiveCard(null);
    });
    wrap.addEventListener('click', function (e) { e.stopPropagation(); });
    Array.prototype.forEach.call(wrap.querySelectorAll('.mcl-ck'), function (ck) {
      ck.addEventListener('click', function (e) {
        e.stopPropagation(); e.preventDefault();
        setActiveCard(card);
        onCheck(card, exId, parseInt(ck.dataset.sn, 10), rs);
      });
    });
    // EN-7: ONE effort question, on the finished exercise. Three choices, each
    // a real <button> at the 44px floor — the old chip was a non-semantic
    // <div> and so unreachable by keyboard, which Volume II Phase 6 fixed for
    // the rest-timer and set-check controls and missed here.
    //
    // The answer is stored on the LAST set, in the same vocabulary the log
    // already carries, so nothing downstream changes shape: 8 and 9 sit below
    // the 9.5 near-failure threshold every consumer tests, F is at it. Only
    // "To failure" holds progression back, which is what near-failure means.
    // Say WHY the row count is short, on the card the athlete is looking at.
    // A silently shorter prescription reads as a bug, and the two reasons want
    // different words: one is the program's plan, the other is today's choice.
    // A deload also says how hard: no set goes to failure, finishers
    // included. That caps every intensity cue on the card (an escalated
    // AMRAP target, a "to failure" note) without rewriting the program.
    if (plan.reason === 'deload') {
      var dlNote = document.createElement('div');
      dlNote.className = 'mcl-cut mcl-cut-deload';
      var dlParts = [];
      if (plan.cut) dlParts.push(plan.n + ' of ' + (plan.n + plan.cut) + ' working sets');
      if (plan.capped) dlParts.push('no drop sets');
      dlParts.push('stop 2–3 reps short of failure on every set, finishers included');
      dlNote.textContent = (easyNow() ? 'Easy week — ' : 'Deload week — ') + dlParts.join(' · ');
      wrap.appendChild(dlNote);
    } else if (plan.cut) {
      var cutNote = document.createElement('div');
      cutNote.className = 'mcl-cut';
      cutNote.textContent = 'Lighter session — one working set fewer';
      wrap.appendChild(cutNote);
    }

    var effortRow = document.createElement('div');
    effortRow.className = 'mcl-effort';
    effortRow.innerHTML =
      '<span class="mcl-effort-q">How did that feel?</span>' +
      '<div class="mcl-effort-opts">' +
        EFFORT_CHOICES.map(function (c) {
          return '<button type="button" class="mcl-effort-btn" data-rpe="' + c.rpe + '" ' +
                 'aria-pressed="false" title="' + c.hint + '">' + c.label + '</button>';
        }).join('') +
      '</div>';
    wrap.appendChild(effortRow);
    paintEffort(card, exId);
    Array.prototype.forEach.call(effortRow.querySelectorAll('.mcl-effort-btn'), function (btn) {
      btn.addEventListener('click', function (e) {
        e.stopPropagation(); e.preventDefault();
        setActiveCard(card);
        // Tapping the selected answer again clears it — the athlete can undo a
        // mis-tap without a fourth "none of these" button taking up a row.
        var cur = effortChoice(exId, total);
        var next = (cur === btn.dataset.rpe) ? '' : btn.dataset.rpe;
        saveEffort(exId, total, next);
        paintEffort(card, exId);
        updateHist(card, exId);
      });
    });

    // Tap-to-fill: focusing an empty input drops in its suggested value (last
    // weight / prescribed reps) and selects it, so typing still overrides
    // instantly but a single tap-then-check accepts last time's number.
    // A ghosted input already carries that value (as its real, visible
    // value — see the row-build loop above), so this only fires for the
    // legacy placeholder-only cases (cluster mini-set bubbles, or a row with
    // no suggestion at all) — it never fights the ghost's own focus-select.
    Array.prototype.forEach.call(wrap.querySelectorAll('.mcl-inp'), function (inp) {
      inp.addEventListener('focus', function () {
        setActiveCard(card);
        if (!inp.value.trim() && inp.dataset.fill) {
          inp.value = inp.dataset.fill;
          try { inp.select(); } catch (e) {}
        }
      });
    });
    // A-10 + ghost prefill wiring (§3.3). A ghost value is a SUGGESTION, not
    // something the athlete typed: focusing it selects the text (one tap,
    // then either type to override or just check to accept), and the first
    // keystroke solidifies it — loses .mcl-ghost the instant it stops being
    // exactly the suggested number. Persistence only ever touches real,
    // athlete-confirmed text: a still-ghosted field is never written to the
    // pending store, which is the whole point of doing this before A-10
    // rather than after — a prefill the athlete never touched must not
    // survive a reload disguised as something they typed.
    Array.prototype.forEach.call(wrap.querySelectorAll('.mcl-w, .mcl-r:not(.mcl-rmini)'), function (inp) {
      // Asked on every focus: a weight carried down from set 1 becomes a ghost
      // later, and typing over it unselected made 70 into "7750".
      inp.addEventListener('focus', function () { if (inp.dataset.ghost) { try { inp.select(); } catch (e) {} } });
      function persistDraft() {
        _draftQueue.delete(persistDraft);
        var row = inp.closest('.mcl-row');
        if (!row) return;
        var ckEl = row.querySelector('.mcl-ck');
        if (ckEl && ckEl.classList.contains('done')) return;   // already committed via onCheck
        var ckSn = parseInt(ckEl && ckEl.dataset.sn, 10);
        if (!ckSn) return;
        var wEl = row.querySelector('.mcl-w'), rEl2 = row.querySelector('.mcl-r:not(.mcl-rmini)');
        var wv = (wEl && !wEl.dataset.ghost) ? wEl.value.trim() : '';
        var rv = (rEl2 && !rEl2.dataset.ghost) ? rEl2.value.trim() : '';
        setPending(exId, ckSn, wv, rv);
      }
      // R1 / D-05: the draft was saved on blur only, and a phone that locks,
      // takes a call or is killed while the field still has focus never
      // fires blur — so the number the athlete had just typed was gone.
      // Saved on input now, debounced, and flushed on hide (_flushDrafts).
      var draftT = null;
      inp.addEventListener('input', function () {
        if (inp.dataset.ghost) { inp.classList.remove('mcl-ghost'); delete inp.dataset.ghost; }
        clearTimeout(draftT);
        _draftQueue.add(persistDraft);
        draftT = setTimeout(persistDraft, 300);
      });
      inp.addEventListener('blur', function () { clearTimeout(draftT); persistDraft(); });
    });
    // R6: Enter (the keyboard's Next / Done) moves weight -> reps and, on the
    // last field of a row, logs the set -- a set could not be ticked from the
    // keyboard at all before. A row already logged is left alone, so Done on
    // an edited finished set never unticks it.
    wrap.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter' || !e.target.classList || !e.target.classList.contains('mcl-inp')) return;
      var row = e.target.closest('.mcl-row');
      if (!row) return;
      e.preventDefault();
      var fields = Array.prototype.slice.call(row.querySelectorAll('.mcl-inp'));
      var at = fields.indexOf(e.target);
      if (at > -1 && at < fields.length - 1) { fields[at + 1].focus(); return; }
      var ck = row.querySelector('.mcl-ck');
      if (ck && !ck.classList.contains('done')) ck.click();
      e.target.blur();
    });
    // Carry-down: typing set 1's weight updates the fill/placeholder of every
    // later still-empty working set (drop rows excluded — weight is stripped).
    // A ghosted later set is still just a suggestion the athlete has not
    // touched, so it counts as "empty" here too — carry-down overwrites the
    // stale ghost with today's number and keeps it ghosted, since it is
    // still unconfirmed either way. A real (pending or already-typed) value
    // is never touched.
    var wInputs = Array.prototype.slice.call(
      wrap.querySelectorAll('.mcl-row:not(.mcl-row-amrap) .mcl-w'));
    wInputs.forEach(function (inp, idx) {
      inp.addEventListener('input', function () {
        var v = inp.value.trim();
        if (!v) return;
        for (var j = idx + 1; j < wInputs.length; j++) {
          var nxt = wInputs[j];
          if (!nxt.value.trim() || nxt.dataset.ghost) {
            nxt.placeholder = v + ' lb'; nxt.dataset.fill = v;
            nxt.value = v; nxt.classList.add('mcl-ghost'); nxt.dataset.ghost = '1';
          }
        }
      });
    });

    // R5 step 3: today's own changes to this exercise. Skip keeps the sets
    // already logged and drops the rest; it is undone the same way.
    if ((card.dataset.mcSkipped || '') !== (plan.skipped ? '1' : '')) {
      if (plan.skipped) card.dataset.mcSkipped = '1'; else delete card.dataset.mcSkipped;
    }
    var actions = document.createElement('div');
    actions.className = 'mcl-actions';
    if (plan.skipped) {
      actions.innerHTML = '<span class="mcl-skip-note">Skipped today</span>' +
        '<button type="button" class="mcl-act" data-mcl-act="unskip">Undo skip</button>';
    } else {
      // R6: Replace / Reorder share this row (owner's call: they stay on the
      // card, one tap away when equipment is taken). mc-card-actions.js owns
      // both; without it the row is just + Set / Skip.
      var CA = window.MC_CARD_ACTIONS;
      actions.innerHTML =
        (CA ? '<button type="button" class="mcl-act" data-mcl-act="replace" aria-label="Replace this exercise">Replace</button>' +
              '<button type="button" class="mcl-act" data-mcl-act="reorder" aria-label="Reorder exercises">Reorder</button>' : '') +
        '<button type="button" class="mcl-act" data-mcl-act="add" aria-label="Add a set">+ Set</button>' +
        (plan.added ? '<button type="button" class="mcl-act" data-mcl-act="remove" aria-label="Remove the added set">− Set</button>' : '') +
        '<button type="button" class="mcl-act mcl-act-skip" data-mcl-act="skip" aria-label="Skip this exercise">Skip</button>';
    }
    wrap.appendChild(actions);
    // ⌃ Collapse: the way back to the row from the bottom of an exercise
    // opened in the list (its ⌄ opens it; fullscreen-session-roadmap decision
    // 9). Hidden in the full-screen view, where ✕ does this. Same fold as a
    // header tap, then the row is brought back on screen.
    var fold = document.createElement('button');
    fold.type = 'button';
    fold.className = 'mcl-collapse';
    fold.setAttribute('aria-label', 'Collapse this exercise');
    fold.innerHTML = '<span class="mcl-collapse-chev" aria-hidden="true">›</span>Collapse';
    fold.addEventListener('click', function (e) {
      e.stopPropagation(); e.preventDefault();
      var top = card.closest('.ss-card') || card;
      closeUnit(card);
      try { top.scrollIntoView({ block: 'nearest' }); } catch (err) {}
    });
    wrap.appendChild(fold);
    actions.addEventListener('click', function (e) {
      var b = e.target.closest('[data-mcl-act]');
      if (!b) return;
      e.stopPropagation(); e.preventDefault();
      var addId = addIdOf(card, exId), a = adjFor(addId), act = b.dataset.mclAct;
      if (act === 'replace' || act === 'reorder') {
        var ca = window.MC_CARD_ACTIONS;
        if (ca && ca[act]) ca[act](card);
        return;
      }
      if (act === 'add') setAdj(addId, { add: (a.add || 0) + 1 });
      else if (act === 'remove') {
        // never remove a row that has a set logged on it
        var lastRow = card.querySelector('#mclr-' + cid + '-' + n);
        if (lastRow && lastRow.querySelector('.mcl-ck.done')) return;
        setAdj(addId, { add: Math.max(0, (a.add || 0) - 1) });
      }
      else if (act === 'skip') setAdj(exId, { skip: true });
      else if (act === 'unskip') setAdj(exId, { skip: false });
      refreshCard(card);
      // A skip moves on, as finishing an exercise does — after the rebuild,
      // which would otherwise reopen this card over the hand-off.
      if (act === 'skip') { card.__mclReopen = false; card.__mclHandoff = true; }
    });

    host.appendChild(toggle);
    host.appendChild(wrap);
    paintCarried(card, exId);
    // Strip creation lives in buildStrip() now, called at the top of this
    // function — nothing left to do here once the rows are appended.
  }

  // Combined "do both phases now" entry point — unchanged contract for any
  // caller that wants the old fully-eager behavior (run() uses it for
  // superset legs; see run() below for why they stay eager rather than lazy).
  function build(host, card, exId, setsStr, rs) {
    buildStrip(host, card, exId, setsStr, rs);
    buildRows(host, card, exId, setsStr, rs);
  }

  // ---- attach to every exercise card -------------------------------------
  // Read the prescribed scheme from whichever element a template uses:
  function setsOf(card) {
    var se = card.querySelector('.ex-sets, [data-field="sets"], .notes-row, .lift-meta');
    // A card that shows its sets as badges ("2 Rounds", "15 Reps") says them here.
    return se ? se.textContent.trim() : (card.getAttribute('data-sets') || '');
  }
  // The ORIGINAL (HTML-authored) name of an exercise, never the painted one.
  // program-overrides.js stamps the immutable original on the card as
  // data-mc-orig-name the instant it paints a rename, so we key persistence
  // off that — keying off the visible text would fork a renamed exercise onto
  // a brand-new history bucket and orphan everything logged before the rename.
  // Both load orders converge: if this runs before the painter the visible
  // text IS the original; if the painter ran first the attribute holds it.
  //
  // R5 / D-09: a SWAP is not a rename. A rename is the same lift under a new
  // label and must keep its history; a swap is a different lift, and its sets
  // used to land in the original's bucket because the rows had already been
  // built under the original's key. mc-replace.js marks a swapped card with
  // data-mc-swap-name, which wins here, and rekeyCard() rebuilds its logger.
  function origNameOf(el, preSwap) {
    if (!el) return '';
    var card = el.closest('.ex-card, .ss-ex, .ex-item, .lift-card');
    var swapped = !preSwap && card && card.getAttribute('data-mc-swap-name');
    if (swapped) return swapped;
    // Fleet audit B-ENG-001: a PM-mode replace (program-overrides.js) is a
    // different lift and keys its own history; a PM rename sets nothing here.
    var pmLift = card && card.getAttribute('data-mc-pm-lift');
    if (pmLift) return pmLift;
    var orig = card && card.getAttribute('data-mc-orig-name');
    if (orig) return orig;
    // A swap repaints the visible name, so before it the name is the one the
    // swap recorded as its "from" (mc-replace.js markSwapped()).
    var from = preSwap && card && card.getAttribute('data-mc-swap-from');
    if (from) return from;
    // injectTrend() below already states the rule this guards: NOTHING may be
    // written inside the name element, because origNameOf() and slugOf() read
    // its textContent as the exercise's IDENTITY for the history key and the
    // Supabase lookup. Some pages break it — a completion chip is rendered as
    // a CHILD of .ex-name — so the history key came out with a tick slugged
    // into it ("x-\u2713incline-db-press"). Found by the Phase 2.1 identity
    // gate, and present on `main` too, so pre-existing.
    //
    // Two defences, in order: prefer the authored name node when the page
    // marks one, then drop tick glyphs, which are decoration wherever they
    // appear and never part of an exercise's name. Deliberately generic — the
    // fix is for the SHAPE of the bug, not for one page's chip.
    var authored = el.querySelector('[data-field="name"]');
    var text = authored ? (authored.textContent || '') : (el.textContent || '');
    text = text.replace(/[\u2713\u2714]/g, '');
    // A name the athlete typed on this page is a label too (mc-replace.js).
    return (window.MC_REPLACE && MC_REPLACE.origOf) ? MC_REPLACE.origOf(text) : text;
  }
  // R4 / D-12: the slug used to be cut at 24 characters, so every name that
  // agrees on its first 24 shared one history key — 12 keys across 34 catalog
  // exercises ("seated-cable-row-(wide-g…" for three different rows), and on
  // a page that renders one day at a time the occurrence suffix below never
  // got the chance to tell them apart. Keys are the whole name now. A name of
  // 24 characters or fewer keys exactly as before; a longer one has its old
  // key carried forward by migrateLegacyHistory() when that key was never
  // shared, and left untouched otherwise.
  function slugOf(el) {
    return origNameOf(el).trim().replace(/\s+/g, '-').toLowerCase() || 'ex';
  }
  // The pre-R4 key rule, kept only so migrateLegacyHistory() can find the
  // bucket an exercise used to write to. Never written to again.
  var LEGACY_SLUG_LEN = 24;
  function legacySlugOf(el) { return slugOf(el).slice(0, LEGACY_SLUG_LEN) || 'ex'; }
  // Per-pass occurrence index. nameId() used to issue a document-wide
  // querySelectorAll — and then slugOf() every result — once PER CARD, purely
  // to learn how many earlier cards share this card's slug. That is O(n²) over
  // the page, re-run on every observer pass, and it was one of the two biggest
  // consumers of main-thread time during a rest period. The answer is identical
  // for every card in a single pass, so compute it once and look it up.
  // Invalidated at the top of run(); nothing else can change the DOM mid-pass.
  var _nameIdx = null;
  function buildNameIdx() {
    var map = new Map(), counts = Object.create(null);
    var all = document.querySelectorAll('.ex-name, .ss-name, .lift-name');
    for (var i = 0; i < all.length; i++) {
      var base = slugOf(all[i]);
      var occ = counts[base] || 0;
      counts[base] = occ + 1;
      map.set(all[i], 'x-' + base + (occ ? '-' + occ : ''));
    }
    return { map: map, counts: counts };
  }
  // Deterministic id from the original exercise name (NO random fallback — that
  // would change every pass, breaking persistence and re-rendering forever).
  // Duplicate names are disambiguated by their occurrence order in the DOM.
  function nameId(card) {
    var mine = card.querySelector('.ex-name, .ss-name, .lift-name');
    if (!_nameIdx) _nameIdx = buildNameIdx();
    var hit = _nameIdx.map.get(mine);
    if (hit) return hit;
    // Name element is not in the document (detached card, or one added since
    // the index was built). The old loop never hit its break in that case and
    // fell through with occ === the total count of matching slugs; preserve
    // that exactly rather than quietly changing an id that may be persisted.
    var base = slugOf(mine);
    var n = _nameIdx.counts[base] || 0;
    return 'x-' + base + (n ? '-' + n : '');
  }

  // ---- exercise identity (audit EN-1, EN-8) --------------------------------
  // A history key must name the EXERCISE, never its POSITION. Measured across
  // 12 pages and 456 cards before this changed: 170 of them (37%) carried a
  // positional data-id — "1-s-3", "ssex-0-2", "0-b-4", "grp-6-0-0" — and on a
  // page that serves several workouts from one document that is catastrophic.
  // On pmc-workout.html, 31 of 32 distinct history keys were shared by
  // DIFFERENT exercises and the worst single key carried EIGHT of them: a
  // squat's logged weight sat in the same bucket as a lat pulldown's, and the
  // suggestion engine averaged them into a progression.
  //
  // The other 286 cards carry NO data-id and have always been keyed by
  // nameId(), which derives from the authored exercise name and survives a
  // rename through data-mc-orig-name. So this is a convergence onto the scheme
  // most of the fleet already uses, not a new one — which is also why the
  // majority of pages see no change at all.
  //
  // data-id is left alone on the card: the engines use it for their own
  // checkState bookkeeping, and it is page-local session state, not history.
  function exIdOf(card) { return nameId(card); }
  // The key a swapped card logged under BEFORE the swap: the same occurrence
  // rule as buildNameIdx(), over every card's pre-swap name. null when the
  // card is not swapped.
  function preSwapIdOf(card) {
    if (!card || !card.getAttribute('data-mc-swap-name')) return null;
    var mine = card.querySelector('.ex-name, .ss-name, .lift-name');
    if (!mine) return null;
    var all = document.querySelectorAll('.ex-name, .ss-name, .lift-name'), counts = Object.create(null);
    for (var i = 0; i < all.length; i++) {
      var base = origNameOf(all[i], true).trim().replace(/\s+/g, '-').toLowerCase() || 'ex';
      var occ = counts[base] || 0;
      counts[base] = occ + 1;
      if (all[i] === mine) return 'x-' + base + (occ ? '-' + occ : '');
    }
    return null;
  }
  // A swap made mid-exercise used to start the substitute at 0/N. The sets
  // already done stay the original's in the store (and count at Finish under
  // its name), so they are shown here as done and read-only, labelled with the
  // lift they were lifted on, and the next tick goes to the next row.
  function paintCarried(card, exId) {
    var d = dayStamp(), store = st(), own = lsess(exId);
    var mineToday = (own && own.d === d && own.sets) || {};
    // Where today's sets for this slot were logged under another identity:
    //   - a swapped card: the original's own key (preSwapIdOf);
    //   - an UN-swapped card (Phase T1.6): any substitute that stood in for
    //     it today. Undoing a swap used to rebuild the card as if the sets on
    //     the substitute never happened. Each of those sets records the lift
    //     it replaced (`sw`, R5), so they are found from the store itself and
    //     survive a reload with no record of the undo.
    var sources = [];
    var oid = preSwapIdOf(card);
    if (oid && oid !== exId) {
      var os = lsess(oid);
      if (os && os.d === d && os.sets) sources.push({ sets: os.sets, from: swapFromOf(card) || 'the original' });
    } else if (!card.getAttribute('data-mc-swap-name')) {
      var me = displayNameOf(card), pre = PID + '|', myKey = ek(exId);
      if (me) Object.keys(store).forEach(function (k) {
        if (k === myKey || k.indexOf(pre) !== 0 || !Array.isArray(store[k])) return;
        var top = store[k][0];
        if (!top || top.d !== d || !top.sets) return;
        var mine = {}, any = false, nm = '';
        Object.keys(top.sets).forEach(function (sn) {
          var v = top.sets[sn];
          if (v && v.sw === me) { mine[sn] = v; any = true; nm = nm || v.n || ''; }
        });
        if (any) sources.push({ sets: mine, from: nm || 'a substitute' });
      });
    }
    if (!sources.length) return;
    var cid = cssId(exId), painted = 0, extra = {};
    sources.forEach(function (src) {
      var wkNow = weekTag();
      Object.keys(src.sets).forEach(function (slot) {
        var v = src.sets[slot], sn = baseSn(slot);
        if (!v || mineToday[slotFor(mineToday, sn, wkNow)]) return;
        if (!sameWk(v.wk, wkNow)) return;    // another week's (T1.5)
        var row = card.querySelector('#mclr-' + cid + '-' + sn);
        // Phase T1.7: a set number this card has no row for (the substitute
        // prescribes fewer sets) used to vanish from the card. It still
        // counts at Finish; now the card says so.
        if (!row) { extra[src.from] = (extra[src.from] || 0) + 1; return; }
        if (row.classList.contains('mcl-carried')) return;
        var w = row.querySelector('.mcl-w');
        if (w && v.w != null && v.w !== '') { w.value = String(v.w); w.classList.remove('mcl-ghost'); delete w.dataset.ghost; }
        Array.prototype.forEach.call(row.querySelectorAll('input'), function (inp) { inp.disabled = true; });
        var ck = row.querySelector('.mcl-ck');
        if (ck) {
          ck.classList.add('done'); ck.textContent = '\u2713';
          ck.setAttribute('aria-checked', 'true');
          ck.disabled = true;
          ck.setAttribute('aria-label', 'Set ' + sn + ' done as ' + src.from);
        }
        row.classList.add('done-row', 'mcl-carried');
        var line = document.createElement('div');
        line.className = 'mcl-carried-line';
        line.textContent = 'Done as ' + src.from;
        row.appendChild(line);
        painted++;
      });
    });
    var wrap = card.querySelector('.mcl-wrap');
    var old = wrap && wrap.querySelector('.mcl-carried-more');
    if (old) old.remove();
    var names = Object.keys(extra);
    if (wrap && names.length) {
      var more = document.createElement('div');
      more.className = 'mcl-carried-line mcl-carried-more';
      more.textContent = names.map(function (n) {
        return '+' + extra[n] + ' more set' + (extra[n] === 1 ? '' : 's') + ' done as ' + n;
      }).join(' · ');
      wrap.appendChild(more);
    }
    if (painted) updateCount(card, exId);
  }
  // R5 / D-09: drop a card's logger so the next pass builds it under the
  // card's CURRENT identity. Called when a swap is applied or undone. Sets
  // already logged stay in the store under the key they were logged under —
  // the original lift's sets stay the original's — and the session record
  // keeps them (it shrinks only on an untick, Finish or Discard, R1).
  function rekeyCard(card) {
    if (!card) return;
    Array.prototype.forEach.call(card.querySelectorAll('.mcl-strip, .mcl-toggle, .mcl-wrap, .a-trend'), function (n) { n.remove(); });
    clearTimeout(card.__mclCollapseTimer);
    card.__mclDone = false;
    card.__mclR3Init = false;
    // The card the athlete is on comes back open under its new identity;
    // a swap made from the sheet happens mid-exercise.
    card.__mclReopen = card.classList.contains('active');
    _nameIdx = null;
    if (window.MC_SCAN && MC_SCAN.schedule) MC_SCAN.schedule(); else setTimeout(run, 0);
  }
  // R5 step 3: rebuild a card in place after today's adjustment changed its
  // row count, keeping every tick: rows are repainted from today's store,
  // the same way a reload restores them (DEF-CR-01).
  function refreshCard(card) {
    card.__mclRepaint = true;
    rekeyCard(card);
  }
  // A card built with sets already logged today (a reload, another tab of the
  // page and back, a second phone) or skipped today shows them from the start.
  // __mclDone first: a repaint is not the moment that opens the next lift.
  function paintToday() {
    document.querySelectorAll(UNIT_SEL_R3).forEach(function (c) {
      if (!c.__mclToday) return;
      c.__mclToday = false;
      if (c.__mclRepaint) return;
      ensureRowsBuilt(c);
      var rows = c.querySelectorAll('.mcl-row'), n = 0;
      Array.prototype.forEach.call(rows, function (r) { if (!r.classList.contains('mcl-carried') && paintLoggedRow(r)) n++; });
      c.__mclDone = c.dataset.mcSkipped === '1' || (n > 0 && n === rows.length);
      updateCountByCard(c);
    });
  }
  function reopenRekeyed() {
    document.querySelectorAll(UNIT_SEL_R3).forEach(function (c) {
      if (c.__mclReopen) { c.__mclReopen = false; setActiveCard(c); }
      if (c.__mclRepaint) {
        c.__mclRepaint = false;
        ensureRowsBuilt(c);
        Array.prototype.forEach.call(c.querySelectorAll('.mcl-row'), function (r) { paintLoggedRow(r, null, true); });
        updateCountByCard(c);
      }
      if (c.__mclHandoff) {
        c.__mclHandoff = false;
        var nx = nextIncompleteUnit(c);
        if (nx) setActiveCard(nx); else setCollapsed(c, true);
      }
    });
  }
  // The name a finished set is banked under: the authored name (it survives
  // a rename through data-mc-orig-name, exactly as the key does), with its
  // whitespace collapsed.
  function displayNameOf(card) {
    var nm = card && card.querySelector('.ex-name, .ss-name, .lift-name, .var-name');
    return nm ? origNameOf(nm).replace(/\s+/g, ' ').trim() : '';
  }
  // The name on screen when the athlete typed their own, for History only: the
  // key and the cloud row keep the authored one, so nothing logged is orphaned.
  function shownNameOf(card) {
    var name = displayNameOf(card), nm = card && card.querySelector('.ex-name, .ss-name, .lift-name, .var-name');
    var el = nm && (nm.querySelector('[data-field="name"]') || nm);
    var seen = el ? el.textContent.replace(/[\u2713\u2714]/g, '').replace(/\s+/g, ' ').trim() : '';
    return (seen && seen !== name && window.MC_REPLACE && MC_REPLACE.origOf &&
            MC_REPLACE.origOf(seen).replace(/\s+/g, ' ').trim() === name) ? seen : name;
  }
  // R5: the lift a substitute stood in for, so History can say so.
  function swapFromOf(card) {
    var f = card && card.getAttribute('data-mc-swap-from');
    return f ? f.replace(/\s+/g, ' ').trim() : '';
  }

  // A positional key holds a MIXTURE of exercises, so moving it forward would
  // attribute one lift's sets to another — worse than leaving it. Only a
  // legacy id that was ALREADY name-derived can be migrated safely. Everything
  // else is left exactly where it is: untouched, still in the store, still
  // recoverable, simply no longer written to.
  function legacyNameDerivedId(card) {
    var raw = card && card.dataset && card.dataset.id;
    if (!raw) return '';
    return /^(?:grp|x)-[a-z]/.test(raw) ? raw : '';
  }
  // R4 / D-12: the truncated key a long name used to write under, with the
  // occurrence suffix it would have carried in this document. Returns '' when
  // that key cannot be trusted to belong to this exercise alone: another name
  // on the page truncates to the same 24 characters, or the catalog knows
  // another one that does (a page rendering one day at a time never saw the
  // other day's name, so the document alone cannot prove the bucket unmixed).
  // That is Phase 2.1's rule — a bucket that may hold two lifts is left where
  // it is, not attributed to either.
  function legacyTruncatedId(card, docBases) {
    var nm = card.querySelector('.ex-name, .ss-name, .lift-name');
    if (!nm) return '';
    var full = slugOf(nm);
    if (full.length <= LEGACY_SLUG_LEN) return '';   // key never changed
    var base = legacySlugOf(nm);
    var names = docBases[base];
    if (names && names.length > 1) return '';
    if (catalogShares(base, full)) return '';
    var cur = exIdOf(card);
    var occ = cur.slice(('x-' + full).length);       // "" or "-N", same as before
    return 'x-' + base + occ;
  }
  // The 24-character prefixes two or more catalog names share, pinned here
  // because the catalog reaches most logging pages late or not at all (it is
  // injected on demand) and this migration runs once, at the first render.
  // tools/test-mc-setlog-plan.js re-derives the list from exercise-catalog.js
  // and fails when it drifts. The live catalog, when present, is checked too.
  var SHARED_LEGACY = ['battle-ropes-\u2014-advanced-', 'incline-db-(slight-incli',
    'incline-db-curl-(incline', 'overhead-tricep-extensio', 'seated-cable-row-(cable,',
    'side-lateral-raise-(cabl', 'single-arm-hammer-streng', 'single-arm-tricep-kickba',
    'slight-incline-dumbbell-', 'smith-machine-calf-raise', 'smith-machine-flat-bench',
    'tricep-cable-press-down-'];
  function catalogShares(base, full) {
    if (SHARED_LEGACY.indexOf(base) !== -1) return true;
    var cat = Array.isArray(window.EXERCISES) ? window.EXERCISES : null;
    if (!cat) return false;
    for (var i = 0; i < cat.length; i++) {
      var f = String(cat[i] && cat[i].name || '').trim().replace(/\s+/g, '-').toLowerCase();
      if (f !== full && f.slice(0, LEGACY_SLUG_LEN) === base) return true;
    }
    return false;
  }
  var _migrated = false;
  function migrateLegacyHistory(cards) {
    if (_migrated) return;
    // Do NOT latch on an empty pass. run() fires before the cards exist on
    // every page that opens as a day LIST (roadmap F3 converted 23 of them),
    // so latching here would mean the migration never ran on exactly the
    // pages with the most history to carry forward.
    if (!cards || !cards.length) return;
    _migrated = true;
    var docBases = Object.create(null);
    document.querySelectorAll('.ex-name, .ss-name, .lift-name').forEach(function (el) {
      var b = legacySlugOf(el), f = slugOf(el), l = docBases[b] || (docBases[b] = []);
      if (l.indexOf(f) === -1) l.push(f);
    });
    var pairs = [];
    for (var i = 0; i < cards.length; i++) {
      var to = ek(exIdOf(cards[i]));
      // Phase 2.1's name-derived data-id first, then R4's truncated key; the
      // first one holding history wins, and an existing new key always does.
      [legacyNameDerivedId(cards[i]), legacyTruncatedId(cards[i], docBases)].forEach(function (legacy) {
        if (!legacy) return;
        var from = ek(legacy);
        if (from !== to) pairs.push([from, to]);
      });
    }
    if (!pairs.length) return;
    try {
      withStore(function (store) {
        pairs.forEach(function (pr) {
          if (store[pr[0]] && !store[pr[1]]) store[pr[1]] = store[pr[0]];
        });
      });
    } catch (e) {}
  }

  // ---- K-3.3/G-08: last-3-session micro-trend on the card header ---------
  // Progression at the point of the load decision (the day's card list),
  // not buried behind the meatball's full trend sheet. Reuses this file's
  // OWN store read (st()) and history key (ek()) — mc-suggest.js has a
  // near-identical completedSessions()/historyKey() pair, but it's private
  // to that file's IIFE, not exported, so this is a deliberate small
  // duplicate rather than a cross-module reach (same reasoning as
  // mc-cond-suggest.js's local copy of workoutInProgress()).
  // A-2/S1: one localStorage read per run() pass, not one per card. The
  // first cut of this called st() straight from trendFor() per-card, which
  // the K-3.1 perf budget caught immediately (storageReads 17 -> 83 on one
  // of its probe pages, well past its 1.5x ceiling) — the exact per-card-
  // storage-read shape S1 spent this whole roadmap eliminating.
  var _stCache = null;
  function trendFor(exId) {
    var hist = (_stCache || (_stCache = st()))[ek(exId)] || [];   // newest-first, capped at 5
    var today = dayStamp(), L = _mcLog();   // FIX-06: st() already dated every sess.d above
    var tops = [];
    for (var i = 0; i < hist.length && tops.length < 3; i++) {
      var sess = hist[i];
      if (!sess || sess.d === today || !sess.sets) continue;   // skip today's in-progress session
      if (L && L.sameStyle && !L.sameStyle(sess, exId)) continue;
      var weights = Object.keys(sess.sets).map(function (k) {
        return parseFloat(sess.sets[k].w) || 0;
      }).filter(Boolean);
      if (!weights.length) continue;                // bodyweight/unweighted session
      tops.push(Math.max.apply(null, weights));
    }
    if (tops.length < 2) return null;                // need 2 sessions for a direction
    var latest = tops[0], prior = tops[1];
    var arrow = latest > prior ? '↑' : (latest < prior ? '↓' : '→');
    return { arrow: arrow, weight: latest };
  }

  function injectTrend(card, exId) {
    var nameEl = card.querySelector('.ex-name, .ss-name, .lift-name');
    // Never write inside nameEl itself — origNameOf()/slugOf() read its
    // textContent as the exercise's identity for history-key + Supabase
    // lookups, and this file's own nameId() depends on that staying exactly
    // the authored name. The badge is a SIBLING, never a child.
    if (!nameEl || !nameEl.parentNode) return;
    var t = trendFor(exId);
    var el = nameEl.nextElementSibling;
    if (!(el && el.classList && el.classList.contains('a-trend'))) el = null;
    if (!t) { if (el) el.parentNode.removeChild(el); return; }
    var dir = t.arrow === '↑' ? 'up' : (t.arrow === '↓' ? 'down' : 'flat');
    var label = t.arrow + ' ' + t.weight + ' lb';
    if (el && el.textContent === label) return;      // A-2: write only on change
    if (!el) {
      el = document.createElement('div');
      nameEl.parentNode.insertBefore(el, nameEl.nextSibling);
    }
    el.className = 'a-trend a-trend-' + dir;
    el.textContent = label;
    el.setAttribute('aria-label', 'Weight trend versus last session: ' + label);
  }

  function run() {
    _nameIdx = null;                            // one index per pass
    _stCache = null;                            // one storage read per pass (K-3.3)
    // EN-1/EN-8: carry forward any history whose old key was already
    // name-derived. One-shot per page load and it exits immediately when
    // there is nothing to move, so it never enters the per-pass hot path
    // this roadmap spent S1 clearing.
    migrateLegacyHistory(document.querySelectorAll('.ex-card, .ss-ex, .ex-item, .lift-card'));
    // Match cards WITH OR WITHOUT data-id. Older templates
    // render .ex-card/.lift-card with no data-id, so a data-id-only selector
    // silently skipped them. Fall back to a stable id derived from the name.
    // A-14: plain units build their strip eagerly (cheap — the 0/N badge has
    // to read right at rest) but their expensive per-set rows only when
    // active — a fresh page starts with nothing active, so nothing beyond
    // the strips gets built until the trainee (or a restored session, or
    // VOC-A2's cold-start auto-open) actually opens one via setActiveCard(),
    // which calls MCSetlogUtil.ensureRowsBuilt(). A card already marked
    // .active from an earlier pass (e.g. this run() re-firing after a DOM
    // mutation elsewhere on the page) keeps its rows built here too, rather
    // than relying on setActiveCard() having been the one to trigger it.
    document.querySelectorAll('.ex-card').forEach(function (c) {
      var host = c.querySelector('.ex-content') || c.querySelector('.ex-body') || c;
      var exId = exIdOf(c), setsStr = setsOf(c), rs = restSecs(c);
      buildStrip(host, c, exId, setsStr, rs);
      if (c.classList.contains('active')) buildRows(host, c, exId, setsStr, rs);
      injectTrend(c, exId);
    });
    // Superset legs stay fully eager (build(), both phases) — excluded from
    // A-14's lazy scope. mc-superset-hop.js's leg-cycling (hasUndoneSet())
    // reads a leg's .mcl-ck directly to decide whether it still has work
    // left; an unbuilt leg reads as "nothing left to do" and gets skipped,
    // which is the exact "handoff skips the second leg" bug S3 already fixed
    // once. Supersets are a small fraction of a page's cards, not the source
    // of the multi-day boot-cost problem A-14 targets, so excluding them
    // trades a small amount of the win for zero risk to that engine.
    document.querySelectorAll('.ss-ex').forEach(function (c) {
      // Read the prescribed rest from the exercise's own .rest-timer (data),
      // not a hardcoded value — fallback 90s. The superset normalizer below
      // then keeps a single timer on the SECOND row and parks it under the logger.
      var exId = exIdOf(c);
      build(c.querySelector('.ss-content') || c.querySelector('.ex-body') || c, c, exId, setsOf(c), restSecs(c) || 90);
      injectTrend(c, exId);
    });
    document.querySelectorAll('.ex-item').forEach(function (c) {
      var exId = exIdOf(c), setsStr = setsOf(c), rs = restSecs(c);
      buildStrip(c, c, exId, setsStr, rs);
      if (c.classList.contains('active')) buildRows(c, c, exId, setsStr, rs);
      injectTrend(c, exId);
    });
    paintToday();
    reopenRekeyed();                            // R5: after a swap re-keyed a card
    normalizeSupersetTimers();
    collapseNotes();
    _nameIdx = null;                            // index is pass-scoped only
    _stCache = null;                            // cache is pass-scoped only
  }

  // ---- superset rest-timer normalization ---------------------------------
  // A superset is "do A then B back-to-back, THEN rest". So there must be a
  // SINGLE rest timer, and it belongs on the SECOND exercise (B) — not the
  // first. We also park it directly under the "Log Sets" dropdown, so the rest
  // auto-starts the moment B's set row is checked off (onCheck handles that).
  function normalizeSupersetTimers() {
    document.querySelectorAll('.ss-card').forEach(function (sc) {
      var exs = sc.querySelectorAll('.ss-ex');
      if (exs.length < 2) return;
      var last = exs[exs.length - 1];
      Array.prototype.forEach.call(exs, function (ex) {
        var timers = ex.querySelectorAll('.rest-timer');
        if (ex !== last) {
          // strip rest timers from every non-final superset row
          Array.prototype.forEach.call(timers, function (t) { t.remove(); });
          return;
        }
        // final row (B): keep exactly one timer, parked under the logger
        var keep = timers[0];
        for (var i = 1; i < timers.length; i++) timers[i].remove();
        if (!keep) return;
        var host = ex.querySelector('.ss-content') || ex;
        var wrap = host.querySelector('.mcl-wrap');
        if (wrap && keep.parentNode && keep.previousElementSibling !== wrap) {
          keep.classList.add('mcl-rest-under');
          wrap.parentNode.insertBefore(keep, wrap.nextSibling);
        }
      });
    });
  }

  // Derives exId the same way run() does (exIdOf(card)) and
  // runs the full updateCount() derivation for that card — badge text, the
  // .checked mirror, the collapsed-strip count, .mcl-alldone, and the
  // auto-collapse timer. Exposed for mc-session.js#restoreSets() (A-7): a
  // reload writes .done directly onto restored rows without going through
  // onCheck(), so none of the above ever ran for a restored card without
  // this being called afterward.
  function updateCountByCard(card) {
    if (!card) return;
    updateCount(card, exIdOf(card));
  }

  // ---- DEF-CR-01: ONE way to repaint a set that is already logged ---------
  // Two restore paths existed and they had drifted apart:
  //
  //   mc-setlog.js  paintRestored()   cloud rehydrate — value + ghost-clear + aria
  //   mc-session.js restoreSets()     local reload    — tick class and text ONLY
  //
  // The local path is the COMMON one: every pull-to-refresh, every accidental
  // reload, and the service worker's own forced reload on a deploy all take it.
  // Because it never repainted the inputs, a restored row kept whatever build()
  // had written there — the PRESCRIPTION, styled .mcl-ghost. So an athlete who
  // reloaded mid-session saw a completed 205 lb x 9 rendered back as 205 x 5.
  //
  // mc_setlog_v1 was never wrong; only the screen was. But the lie did not stay
  // cosmetic: the ghost is a live input, so unchecking and re-checking that row
  // ran onCheck() over the ghost and committed it — 9 really did become 5, and
  // from there into tonnage, session kcal, PR detection and banked history.
  //
  // This is the single implementation both paths now call. Values come from the
  // caller when it has them (cloud rows carry their own), otherwise from TODAY's
  // entry in mc_setlog_v1. They are never read back out of the DOM, because the
  // DOM is precisely what could not be trusted here.
  function paintLoggedRow(row, vals, banked) {
    if (!row) return false;
    var card = row.closest('.ex-card, .ss-ex, .ex-item, .lift-card');
    if (!vals) {
      // Derive the set number from the row id's trailing index, and the
      // exercise id from the owning card via exIdOf — the ONE identity
      // derivation (EN-1). cssId() is lossy, so the row id is never inverted.
      var m = /-(\d+)$/.exec(row.id || '');
      if (!m || !card) return false;
      var sn = m[1];
      var hist = st()[ek(exIdOf(card))];
      if (!Array.isArray(hist)) return false;
      var today = dayStamp(), entry = null;
      for (var i = 0; i < hist.length; i++) {
        if (hist[i] && hist[i].d === today) { entry = hist[i]; break; }
      }
      if (!entry || !entry.sets) return false;
      var wkNow = weekTag();
      vals = entry.sets[slotFor(entry.sets, sn, wkNow)];
      if (!vals) return false;
      // T1.5: a set ticked on another week of the same program is that
      // week's. A set with no tag predates the tag, or came from a page
      // without weeks, and paints as it always did.
      if (!sameWk(vals.wk, wkNow)) return false;
      // A finished workout holds it: the page is ready to train again.
      if (!banked && isBanked(exIdOf(card), slotFor(entry.sets, sn, wkNow), vals)) return false;
    }
    var solid = function (inp, v) {
      if (!inp || v == null || v === '') return;
      inp.value = String(v);
      inp.classList.remove('mcl-ghost');
      delete inp.dataset.ghost;
    };
    solid(row.querySelector('.mcl-w'), vals.w);
    // A cluster stores its mini-sets as "5+5+5" and renders one input each.
    // Splitting keeps a cluster's restored row as truthful as a straight set's;
    // a mini count that no longer matches the prescription is left alone rather
    // than smeared across the wrong bubbles.
    var minis = row.querySelectorAll('.mcl-rmini');
    if (minis.length) {
      var parts = String(vals.r == null ? '' : vals.r).split('+');
      if (parts.length === minis.length) {
        for (var k = 0; k < minis.length; k++) solid(minis[k], parts[k].trim());
      }
    } else {
      solid(row.querySelector('.mcl-r:not(.mcl-rmini)'), vals.r);
    }
    var ck = row.querySelector('.mcl-ck');
    if (ck) {
      ck.classList.add('done');
      ck.textContent = '\u2713';
      // restoreSets() never set this, so every restored set announced itself to
      // a screen reader as "not checked" while showing a visible tick.
      ck.setAttribute('aria-checked', 'true');
    }
    row.classList.add('done-row');
    // The PR line the tick drew, repainted without a second announcement.
    var prW = parseFloat(vals.w);
    if (vals.pr != null && prW > 0) markPR(row, { w: prW, prev: vals.pr }, '', true);
    else clearPR(row);
    return true;
  }

  // The ONE list of targets that must never also tick an exercise off when a
  // card or row carries its own tap-to-check handler. Its last entry,
  // .mcl-host, is every card this logger is attached to: closest() reaches
  // the card itself, so on such a card no tap at all checks it off — the
  // exercise is done when its sets are (owner decision, 2026-10-28). The
  // gesture survives only where there is no logger to do the job. 51 of the 79 logging
  // pages had a handler whose own ignore list predated this logger, so a tap
  // on the rest chip, the coaching-note button or the Log Sets strip ALSO
  // toggled the card's .checked — the struck-through, dimmed "done" state
  // that mc-summary.js counts — and tapping the chip a second time un-did it
  // (QA collision audit, 2026-10-28). Every control in a card is a real
  // <button>/<input> now, so the generic part does most of the work; the
  // class names cover the non-control areas around them. Read at click time,
  // so a handler registered before this file loaded still gets it; each call
  // site keeps a generic fallback for a page that never loads this file.
  window.MC_CARD_TAP_IGNORE =
    'button,a,input,select,textarea,label,[role="button"],[role="checkbox"],' +
    '[contenteditable="true"],.mcl-wrap,.a-notes,.rest-timer,.mc-menu-overlay,.mcl-host';

  // shared parsing helpers for mc-suggest.js (and future analytics) — avoids
  // re-implementing the prescribed-scheme parser anywhere else
  window.MCSetlogUtil = {
    setCount: setCount, repFor: repFor, pid: PID, histKey: ek,
    exIdOf: exIdOf,                   // EN-1/EN-8: the ONE identity derivation,
                                      // so mc-suggest.js cannot key history on a
                                      // different id than the logger writes under
    statesSetCount: statesSetCount,   // P2-12: mc-suggest.js refuses to judge
                                      // progression against a set count the
                                      // prescription never stated

    updateCountByCard: updateCountByCard,
    paintLoggedRow: paintLoggedRow,  // DEF-CR-01: the ONE repaint of an
                                     // already-logged row, so the local reload
                                     // path and the cloud rehydrate path cannot
                                     // show the athlete two different sessions

    view: viewNow, setView: setView, viewPart: viewPart,   // mc-session.js puts the athlete back on the workout they were on
    // A discard's cloud half: these sets' rows, and no other workout's.
    unlogCloud: function (sessions) {
      if (!window.MC_SB || !MC_SB.configured || !MC_SB.unlogSet) return;
      Object.keys(sessions || {}).forEach(function (k) {
        var x = sessions[k], sets = (x && x.sets) || {}, exId = k.slice(PID.length + 1);
        Object.keys(sets).forEach(function (sn) {
          var v = sets[sn], L = _mcLog(), nm = v.n || (L && L.setName ? L.setName({ name: exId }) : exId);
          MC_SB.unlogSet({ session_id: sessionId(x.d, v.wk || ''), exercise: nm, set_number: cloudSn(exId, nm, sn) }).catch(function () {});
        });
      });
    },
    activateCard: setActiveCard,
    closeUnit: closeUnit,         // mc-focus.js: ✕ folds the exercise back to its row
  // §3.4: lets mc-session.js re-open the card
                                    // the athlete was on when a session restores
    prescription: prescription,        // mc-quick-pump.js: "Short on time?"
    plannedSetCount: plannedSetCount,  // S5c-0: lets mc-finish.js size a workout
                                    // from the prescription, not from rendered
                                    // checkboxes (see planFor above)
    refreshCard: refreshCard,        // F-028: program-overrides.js redraws a card whose plan it changed
    rekeyCard: rekeyCard,            // R5 / D-09: mc-replace.js re-keys a swapped card
    deloadNow: deloadNow,            // T1.8: mc-suggest.js holds the load on a deload week
    replayJournal: replayJournal,    // T2.2: the crash journal's load-time replay (tests)
    ensureRowsBuilt: ensureRowsBuilt,  // A-14: lets mc-session.js build a specific
                                    // card's rows before restoring checks onto it
    rowIdPrefix: function (card) {  // R1 / D-01: lets mc-session.js find a row's
      return 'mclr-' + cssId(exIdOf(card)) + '-';   // owner by identity when its
    },                              // stored positional card key went stale
    firstIncompleteUnit: firstIncompleteUnit,  // VOC-A2: lets mc-session.js find
                                    // where to land a genuinely fresh visit
    writeStore: writeStore,          // Phase 5.3: the ONE storage write that
                                     // reports a full device instead of
                                     // swallowing it (manual scenario M7)
    withStore: withStore,            // FIX-01: the ONE guarded read-modify-write
    // A discard takes back every set at once. Without a record of each, the
    // synced copy put them all back on the next pull.
    recordDiscard: function (sessions) {
      var recs = [];
      Object.keys(sessions || {}).forEach(function (k) {
        var x = sessions[k], sets = (x && x.sets) || {};
        Object.keys(sets).forEach(function (sn) { recs.push({ k: k, d: x.d, sn: sn, ts: causalStamp(sets[sn] && sets[sn].t) }); });
      });
      if (recs.length) recordUnticks(recs);
    },
    forgetRecent: forgetRecent,      // ...and the way a discard tells it to stop
                                    // replaying the sets it just removed
                                    // on mc_setlog_v1. mc-finish.js (discard)
                                    // and mc-resume.js (restore) are the only
                                    // other writers of this store; they route
                                    // through here so a concurrent tab cannot
                                    // lose their write either.
  };
  // T2.2: put back any tick the last page load lost to a hard kill.
  // A failure here means crash recovery is off for this load, which nobody
  // would otherwise ever learn; recorded for Diagnostics (council audit cleanup).
  try { replayJournal(); }
  catch (e) { try { if (window.MC_ERRLOG) window.MC_ERRLOG.rec('storage', 'set-log journal replay failed: ' + ((e && e.message) || e)); } catch (_) {} }


  // ---- FIX-01, second half: notice a write from another tab ---------------
  // The lock stops the two tabs destroying each other's data. It does not
  // stop this tab holding a stale VIEW of it — a set logged next door is in
  // the store but not on this screen. Drop the per-pass caches and ask for a
  // rebuild; mc-session.js's restore then repaints the checked rows.
  if (typeof window !== 'undefined' && window.addEventListener) {
    window.addEventListener('storage', function (e) {
      if (e.key !== SK) return;
      _stCache = null;
      if (window.MC_SCAN && MC_SCAN.schedule) MC_SCAN.schedule();
      else run();
    });
  }

  // ---- cross-device pre-fill from Supabase ----------------------------------
  // When localStorage has no history (e.g. new device), query Supabase for the
  // last logged weight per exercise and update data-fill on weight inputs.
  // Non-blocking — runs 2s after the initial render to avoid startup latency.
  // ---- Phase 1.4 (audit EN-2): fill the cloud attribution columns ---------
  // Every one of the 125 live workout_logs rows carried a null muscle AND a
  // null program_id, so any server-side volume, adherence or coaching query
  // had nothing to group by. Both columns had the same shape of bug: the
  // writer read something that is not there on a workout page, and the
  // failure went into an empty catch.
  //
  //   muscle      read MC_EXCATALOG.classify(). mc-exercise-catalog.js loads
  //               on THREE pages; mc-setlog.js loads on 79. On every logging
  //               page the lookup threw and the catch swallowed it.
  //   program_id  read window.activeProg, which is a dashboard-local variable
  //               and simply does not exist on a workout page, so the `||`
  //               fell through to '' every single time.
  //
  // The roadmap offered "load the classifier on the logging pages, or
  // classify server-side". Measuring first found a third option that costs
  // nothing: mc-muscle-map.js is ALREADY loaded on all 79 pages that load
  // this one (checked, not assumed — zero missing), and MC_MUSCLES.classify()
  // is the same taxonomy the recovery curve, the heatmap and the volume stats
  // already use. So the cloud now agrees with the client instead of adding a
  // third opinion, and no page gains a script tag.
  //
  // MC_MUSCLES' own ordering defects are real and known (audit DB-2, DB-8),
  // and roadmap Phase 2 step 2 reconciles the classifiers. A column filled
  // with the app's own taxonomy is still strictly better than a null one, and
  // when that reconciliation lands this improves with it rather than needing
  // its own second fix.
  function classifyForCloud(exName) {
    try {
      if (window.MC_MUSCLES && MC_MUSCLES.classify) {
        var g = MC_MUSCLES.classify(exName);
        if (g && g.label) return g.label;
      }
    } catch (e) {}
    // Not an empty catch this time: a missing classifier is a real regression
    // and the console is where it should show up.
    if (!window.MC_MUSCLES) console.warn('mc-setlog: MC_MUSCLES absent — workout_logs.muscle will be null');
    return null;
  }

  // The active program is a persisted store (mc_active_prog), the same one
  // mc-theme.js reads for the page accent, not a dashboard-only variable.
  function activeProgramId() {
    try {
      var p = JSON.parse(localStorage.getItem('mc_active_prog') || 'null');
      return (p && p.id) ? String(p.id) : null;
    } catch (e) { return null; }
  }

  // ---- FIX-02 (audit L-02): rehydrate today's sets from the cloud ---------
  // A signed-in athlete's sets are already inserted one row per set, and
  // until now nothing ever read them back: only two functions in the tree
  // write this store and neither restores from the server. A device that
  // died mid-session, was wiped, or was restored from a backup lost the local
  // record while a perfect copy sat in the database.
  //
  // Gap-filling only, and deliberately so — a local value ALWAYS wins. This
  // is recovery, not a second sync path: mc-sync.js owns cross-device merge,
  // and overwriting a local entry here would silently undo a correction the
  // athlete made on this device.
  //
  // Only this page's rows, each on the day it was ticked: last night's workout
  // is not this morning's, and the same lift on another page is not this one.
  // A set unticked or discarded since stays gone.
  //
  // A set the store already has is still painted, because the ticks live in
  // mc_session_v1 on the phone that made them: a second phone picking up the
  // workout showed every row open. Not once the workout is finished.
  //
  // Rows are matched to cards by exercise NAME, which is the identity the
  // cloud table actually carries. That is the weakest link and it is the
  // roadmap's Phase 2 step 1 to fix properly; until a stable catalog id
  // exists, a row whose name matches no card on this page is skipped rather
  // than written under a guessed key.
  var REHYDRATE_WINDOW_MS = 12 * 3600 * 1000;
  var _rehydrated = false;

  function cardsByName() {
    var map = {};
    document.querySelectorAll('.ex-card, .ss-ex, .ex-item, .lift-card').forEach(function (card) {
      var nmEl = card.querySelector('.ex-name, .ss-name, .lift-name, .var-name');
      if (!nmEl) return;
      var name = origNameOf(nmEl).trim().toLowerCase();
      if (!name || map[name]) return;          // first card wins, as history does
      map[name] = exIdOf(card);
    });
    return map;
  }

  function finishedToday(d) {
    var L = _mcLog();
    if (!L || !L.readWorkoutLog || !L.dayKey) return false;
    return L.readWorkoutLog().some(function (e) { return e && e.pageId === PID && L.dayKey(e.date) === d; });
  }

  var _bankedFn = null, _bankedOf = '';
  function isBanked(exId, slot, set) {
    var f = bankedNow();
    return !!f && f(exId, slot, set);
  }
  // A workout finished today and opened again is its next run: '~r2' on the tag,
  // so its sets sit beside the finished ones, here and in the cloud.
  var _runOf = null, _run = '';
  function runTag(v, w) {
    var f = bankedNow(), L = _mcLog();
    if (!f || !f.any || !L.runOf) return v;
    var me = String(w || '') + v, key = me + _bankedOf + localStorage.getItem(SK);
    if (key === _runOf) return v + _run;
    var s = st(), day = dayStamp(), open = 0, shut = 0;
    Object.keys(s).forEach(function (k) {
      if (k.indexOf(PID + '|') !== 0) return;
      (s[k] || []).forEach(function (x) {
        if (!x || x.d !== day || !x.sets) return;
        Object.keys(x.sets).forEach(function (sl) {
          var e = x.sets[sl]; if (!e) return;
          var n = L.runOf(e.wk);
          if (e.wk && weekPart(e.wk).replace(/~r\d+$/, '') !== me) return;
          if (f(k.slice(PID.length + 1), sl, e)) shut = Math.max(shut, n); else open = Math.max(open, n);
        });
      });
    });
    var n = Math.max(open, shut + 1);
    _runOf = key; _run = n > 1 ? '~r' + n : '';
    return v + _run;
  }
  function bankedNow() {
    var L = _mcLog(), raw = '';
    if (!L || !L.bankedTest) return null;
    try { raw = dayStamp() + (localStorage.getItem('mc_workout_log_v1') || ''); } catch (e) {}
    if (!_bankedFn || raw !== _bankedOf) { _bankedFn = L.bankedTest(PID, dayStamp()); _bankedOf = raw; }
    return _bankedFn;
  }

  function rehydrateFromCloud() {
    if (_rehydrated) return;
    if (!window.MC_SB || !MC_SB.configured || !MC_SB.getSessionSets) return;
    var byName = cardsByName();
    if (!Object.keys(byName).length) return;   // nothing rendered yet
    _rehydrated = true;
    var since = new Date(Date.now() - REHYDRATE_WINDOW_MS).toISOString();
    MC_SB.getSessionSets(since).then(function (rows) {
      if (!rows || !rows.length) return;
      var d = dayStamp(), added = [], over = finishedToday(d);
      withStore(function (s) {
        rows.forEach(function (row) {
          var exId = byName[String(row.exercise || '').trim().toLowerCase()];
          if (!exId) return;
          if (row.set_number == null) return;
          var occ = Math.floor(row.set_number / 100), base = row.set_number % 100;
          if (occ) exId += '-' + occ;
          var k = ek(exId), day = d, at = Date.parse(row.logged_at) || 0, wk = weekTag(), rowWk = '';
          if (row.session_id) {
            if (String(row.session_id).indexOf(PID + '|') !== 0) return;
            var seg = String(row.session_id).slice(PID.length + 1).split('|');
            day = seg[0];
            if (seg[1]) rowWk = 'page:' + PID + '|' + seg[1];
          }
          var sn = null;
          (s[k] || []).forEach(function (x) { if (x && x.d === day && x.sets) sn = slotFor(x.sets, base, rowWk); });
          if (sn == null) sn = String(base);
          if (untickTs(k, day, sn) >= (at || 1)) return;
          var list = s[k] || [];
          var sess = list.filter(function (x) { return x && x.d === day; })[0];
          var have = sess && sess.sets && sess.sets[sn];
          if (have) {                            // local always wins
            if (day === d && sameWk(have.wk, wk) && !isBanked(exId, sn, have)) added.push({ exId: exId, sn: base, w: have.w, r: have.r, pr: have.pr });
            return;
          }
          if (!sess) {
            sess = { d: day, sets: {}, ts: at || Date.now() };   // EN-10, see above
            list.push(sess);
            list.sort(function (a, b) { return a.d < b.d ? 1 : a.d > b.d ? -1 : 0; });
            s[k] = keepSessions(list);
          }
          sess.sets[sn] = {
            w: row.weight_lbs != null ? String(row.weight_lbs) : '',
            r: row.reps != null ? String(row.reps) : '',
            rpe: row.rpe || undefined,
            n: String(row.exercise || '').trim() || undefined
          };
          if (at) sess.sets[sn].t = at;
          if (rowWk) sess.sets[sn].wk = rowWk;
          if (day === d && (rowWk ? !isBanked(exId, sn, sess.sets[sn]) : !over) && sameWk(rowWk, wk)) added.push({ exId: exId, sn: base, w: sess.sets[sn].w, r: sess.sets[sn].r });
        });
      }).then(function () {
        if (!added.length) return;
        _stCache = null;
        if (window.MC_SCAN && MC_SCAN.schedule) MC_SCAN.schedule();
        else run();
        // Restoring the STORE is only half of it. The ticked state of a row
        // lives in mc_session_v1, a different store that the same crash also
        // lost, and restoreSets() reads row ids from there — so without this
        // the weights come back while every row reads unchecked and the
        // finish counter reads zero. Paint the rows here; mc-session.js's own
        // save() snapshots `.mcl-ck.done` from the DOM, so the restored
        // session persists itself from that point on.
        setTimeout(function () { paintRestored(added); }, 60);
      });
    }).catch(function () { _rehydrated = false; });
  }

  // Mark rehydrated sets as done in the DOM, exactly as a reload from a
  // surviving local session would have. Never clicks the checkbox: a click
  // would re-run onCheck() and insert a duplicate row into the very cloud
  // table these values came from.
  function paintRestored(entries) {
    var cards = [];
    entries.forEach(function (e) {
      var card = document.querySelector('[data-id="' + e.exId + '"]');
      if (!card) {
        // EN-1: exIds are name-derived now, so a card is found by rebuilding
        // the id rather than by matching a data-id attribute that no longer
        // has anything to do with the history key.
        var all = document.querySelectorAll('.ex-card, .ss-ex, .ex-item, .lift-card');
        for (var i = 0; i < all.length; i++) {
          if (exIdOf(all[i]) === e.exId) { card = all[i]; break; }
        }
      }
      if (!card) return;
      if (window.MCSetlogUtil && MCSetlogUtil.ensureRowsBuilt) MCSetlogUtil.ensureRowsBuilt(card);
      var row = document.getElementById('mclr-' + cssId(e.exId) + '-' + e.sn);
      if (!row) return;
      var wasDone = !!row.querySelector('.mcl-ck.done');
      // DEF-CR-01: same repaint the local reload path uses. The cloud row
      // carries its own values, so they are passed rather than re-read.
      paintLoggedRow(row, { w: e.w, r: e.r, pr: e.pr });
      if (!wasDone && cards.indexOf(card) === -1) cards.push(card);
    });
    if (window.MCSetlogUtil && MCSetlogUtil.updateCountByCard) {
      cards.forEach(function (c) { MCSetlogUtil.updateCountByCard(c); });
    }
  }

  // ---- init (A-13) --------------------------------------------------------
  // Was: run(), then a [250,700,1500,2600] retry ladder, then a PRIVATE
  // body-scoped MutationObserver. Nine modules each carried their own copy of
  // that belt-and-braces pair, because nothing told them when a page's cards
  // were actually rendered — ~31 speculative whole-page passes at boot across
  // the fleet, and nine observers waking on every DOM change forever after.
  //
  // program-overrides.js already publishes exactly the signal that was
  // missing: MC_SCAN, ONE shared, debounced body observer with subscribe() /
  // schedule() / withoutObserver(). Subscribing to it replaces both the
  // ladder and the private observer, and MC_SCAN.schedule() is the explicit
  // "cards just rendered" announcement a lazy build (A-14) makes rather than
  // waiting on an observer round-trip.
  //
  // The fallback branch is real, not defensive boilerplate: run-program.html
  // renders exercise cards but does not load program-overrides.js, so MC_SCAN
  // genuinely is absent there. One deferred pass replaces the four-step
  // ladder in that branch too.
  function init() {
    if (window.MC_SCAN && MC_SCAN.subscribe) {
      MC_SCAN.subscribe(run); MC_SCAN.start(); MC_SCAN.schedule();
    } else {
      var mo = new MutationObserver(function () { clearTimeout(init._t); init._t = setTimeout(run, 120); });
      mo.observe(document.body, { childList: true, subtree: true });
      setTimeout(run, 600);
    }
    run();
    // FIX-02: recover today's sets from the durable cloud copy before the
    // pre-fill runs, so a restored set is a real logged set rather than a
    // ghosted suggestion the athlete has to re-check.
    setTimeout(rehydrateFromCloud, 1200);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();

// The full-screen exercise view (mc-focus.js, fullscreen-session-roadmap F1)
// attaches wherever this file's strip + row contract exists, so it is loaded
// here rather than hand-added to every program page — every page that logs
// sets gets it. It replaced guided mode (mc-guided.js, retired 2026-12-03),
// which was loaded from this same spot for the same reason.
if (typeof document !== 'undefined' && !document.querySelector('script[src="mc-focus.js"]')) {
  var _mcFocusLoader = document.createElement('script');
  _mcFocusLoader.src = 'mc-focus.js';
  document.head.appendChild(_mcFocusLoader);
}
