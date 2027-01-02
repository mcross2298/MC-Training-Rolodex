/* ==========================================================================
   mc-program-progress.js — per-program day progression state
   --------------------------------------------------------------------------
   program-day-view-roadmap.md, phase D0. The single answer to "which day of
   this program am I on, which days are done, and which are rest days."

   WHY THIS STORE EXISTS AT ALL (the D0 finding). A day-by-day program view
   needs to know that a finished session was *Day 8 of the block*. Nothing in
   mc_workout_log_v1 can say that for a multi-day SPA page: cat-strength.html
   serves all five training days and all six weeks, does not set
   MC_PID_OVERRIDE, so every module keying off page identity resolves the same
   pageId ('cat-strength') for Legs Week 1 and Arms Week 6 — and the entry's
   only other identifying field, workoutName, is document.title, a constant.
   MC_PID_OVERRIDE is not the fix either: every consumer (mc-finish.js,
   mc-setlog.js, mc-session.js, mc-summary.js) captures it at MODULE LOAD, so
   setting it when a view opens would be read by nobody.

   So the prescribed-day identity is recorded HERE, explicitly, by the page
   that knows it — with the banked log entry's id stored alongside, so a
   completed day can still deep-link into real history. Division of truth:
     mc_workout_log_v1  — what was lifted (unchanged, still authoritative)
     mc_program_progress_v1 — which prescribed day that was

   SHAPE, keyed by program id (mc-pm-data.js's `id`):
     {
       "ss": {
         startedAt: "<iso>",
         weeks: 6, perWeek: 7,
         order: ["legs","chest",...],     // training days, in week order
         rest:  [6, 7],                   // 1-based positions within a week
         weekOrder: { "2": [...] },       // per-week reorder override, sparse
         completed: { "8": { ts, workoutId, week, logId } },
         cursor: 8,                       // explicit override; usually derived
         ts: <ms>
       }
     }

   Day numbers are CONTINUOUS across the block — Day 8 is week 2, position 1 —
   matching the reference UI. Rest positions are data (defaulting to the Weekly
   Layout Standard's 5-on 2-off), never hardcoded in a renderer.

   Synced under mc-sync.js's existing 'dictBase' strategy — per-program key
   granularity, exactly as mc_weekly_overrides_v1 already works, so two devices
   advancing two different programs both survive. Declared in
   store-registry.json and mc-export.js's KEYS in the same change.
   ========================================================================== */
(function () {
  'use strict';
  if (window.MC_PROGRAM_PROGRESS) return;

  var KEY = 'mc_program_progress_v1';

  // Weekly Layout Standard (CLAUDE.md): 7-day week, days 1-5 train, 6-7 recover.
  var DEFAULT_PER_WEEK = 7;
  var DEFAULT_REST = [6, 7];

  function readAll() {
    try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; }
    catch (e) { return {}; }
  }
  function writeAll(all) {
    // A failed save shows the storage-full banner (MC_LOG.writeStore) rather
    // than vanishing -- a banked day lost here silently un-banks (cleanup).
    var v = JSON.stringify(all);
    if (window.MC_LOG && typeof window.MC_LOG.writeStore === 'function') window.MC_LOG.writeStore(KEY, v);
    else { try { localStorage.setItem(KEY, v); } catch (e) {} }
    try { if (window.MC_SYNC && MC_SYNC.push) MC_SYNC.push(); } catch (e) {}
  }
  function nowIso() { return new Date().toISOString(); }
  function intOr(v, d) { var n = parseInt(v, 10); return isFinite(n) ? n : d; }

  // ---- record access -------------------------------------------------------

  // Normalizes whatever is stored (possibly nothing, possibly a record written
  // by an older shape) against the caller's declared program definition. `def`
  // is the program's own truth — { weeks, perWeek, order, rest } — so a program
  // that later gains a week or reorders its days doesn't need a migration.
  function normalize(rec, def) {
    def = def || {};
    rec = rec || {};
    // A stored day the program no longer has (another level's week, a renamed
    // day) would open nothing, so that order is dropped for the program's own.
    var known = (def.phases || []).reduce(function (a, ph) { return a.concat(ph.order || []); }, def.order || []);
    var mine = function (o) { return !!(o && o.length) && (!known.length || o.every(function (id) { return known.indexOf(id) >= 0; })); };
    var order = mine(rec.order) ? rec.order : (def.order || []);
    var weekOrder = {};
    for (var wk in (rec.weekOrder || {})) if (mine(rec.weekOrder[wk])) weekOrder[wk] = rec.weekOrder[wk];
    // The program says how many rest days a week has; the athlete says which
    // days they are (weekRest). A stored pattern of another length, which the
    // old free switches allowed, dropped a workout or left a day with none.
    var rest = def.rest || (rec.rest && rec.rest.length ? rec.rest : DEFAULT_REST);
    if (def.rest && rec.rest && rec.rest.length === def.rest.length) rest = rec.rest;
    var perWeek = intOr(rec.perWeek, intOr(def.perWeek, DEFAULT_PER_WEEK));
    return {
      startedAt: rec.startedAt || null,
      weeks: intOr(rec.weeks, intOr(def.weeks, 1)),
      perWeek: perWeek,
      order: order.slice(),
      rest: rest.slice().filter(function (p) { return p >= 1 && p <= perWeek; }),
      // AUTHORED phase content (roadmap F5), re-derived from `def` on every
      // read and deliberately NEVER persisted. A multi-phase block runs a
      // different day set in each phase -- The Modality Matrix is 15 weeks of
      // three 5-week phases with entirely different lifts -- which a single
      // flat `order` cannot express.
      //
      // It is kept separate from weekOrder because weekOrder is ATHLETE state
      // (reorderWeek writes it, sparse, per week). Carrying authored phase
      // content in there would let a reorder of week 6 overwrite phase 2's
      // real prescription, and restart() would wipe the program's own
      // definition along with the athlete's progress.
      phases: (def.phases || []).map(function (ph) {
        return {
          weeks: intOr(ph.weeks, 0),
          order: (ph.order || []).slice(),
          // Per-phase rest, because a real program needed it: the High-Volume
          // block rests at positions [3,6] in week 1 and [6,7] in week 2. A
          // single flat `rest` cannot describe that, and assuming it could
          // would silently mark a training day as rest. Absent -> the phase
          // inherits the program's flat rest.
          rest: (ph.rest || []).slice().filter(function (q) { return q >= 1 && q <= perWeek; })
        };
      }),
      // AUTHORED like `phases`, and re-derived on every read for the same
      // reason: which weeks of this block are DELOAD weeks (roadmap Phase 4
      // step 3, audit PG-2). No flagship program had one, including the
      // fifteen-week one. It is data rather than "the last week", so a program
      // can declare none, or later declare more than one, without a renderer
      // learning a rule. Never persisted — an athlete's stored record must not
      // be able to contradict the program's own prescription.
      deloadWeeks: (def.deloadWeeks || []).slice().filter(function (w) {
        return w >= 1 && w <= intOr(rec.weeks, intOr(def.weeks, 1));
      }),
      weekOrder: weekOrder,
      weekRest: rec.weekRest || {},
      completed: rec.completed || {},
      cursor: rec.cursor != null ? intOr(rec.cursor, null) : null,
      cursorAt: intOr(rec.cursorAt, 0) || undefined,   // when the athlete chose the day themselves
      ts: intOr(rec.ts, 0)
    };
  }

  function get(progId, def) {
    return normalize(readAll()[progId], def);
  }

  function save(progId, rec) {
    var all = readAll();
    rec.ts = Date.now();
    all[progId] = rec;
    writeAll(all);
    return rec;
  }

  // First touch stamps startedAt so "day 1" has a real calendar anchor.
  function ensure(progId, def) {
    var all = readAll();
    var rec = normalize(all[progId], def);
    if (!rec.startedAt) {
      rec.startedAt = nowIso();
      all[progId] = rec;
      rec.ts = Date.now();
      writeAll(all);
    }
    return rec;
  }

  // ---- the day model -------------------------------------------------------

  function totalDays(rec) { return Math.max(0, rec.weeks * rec.perWeek); }

  // 1-based position of a continuous day number within its week.
  function positionOf(rec, day) {
    return ((day - 1) % rec.perWeek) + 1;
  }
  function weekOf(rec, day) {
    return Math.floor((day - 1) / rec.perWeek) + 1;
  }
  function isRest(rec, day) {
    return restForWeek(rec, weekOf(rec, day)).indexOf(positionOf(rec, day)) >= 0;
  }

  // The rest pattern in effect for one week: the authored phase's own, when it
  // declares one, else the program's flat pattern. Every rest-aware read goes
  // through here so a phase-varying block cannot be half-supported.
  function restForWeek(rec, week) {
    var own = rec.weekRest && rec.weekRest[String(week)], authored = authoredRest(rec, week);
    return own && own.length === authored.length ? own : authored;
  }
  function authoredRest(rec, week) {
    var ph = phaseForWeek(rec, week);
    return (ph && ph.rest && ph.rest.length) ? ph.rest : rec.rest;
  }

  // The training-day order in effect for one week — the per-week reorder
  // override when the athlete has dragged days around, else the program order.
  // Precedence: the athlete's own reorder for THIS week wins; then the
  // authored phase that contains the week; then the program's flat order.
  // Anything else would make a reorder invisible or a phase unreachable.
  function orderForWeek(rec, week) {
    var o = rec.weekOrder && rec.weekOrder[String(week)];
    return o && o.length ? o : authoredOrder(rec, week);
  }
  function authoredOrder(rec, week) {
    var ph = phaseForWeek(rec, week);
    if (ph && ph.order.length) return ph.order;
    return rec.order;
  }

  // Which authored phase a block week falls in. Phases are consecutive and
  // 1-based: with three 5-week phases, week 6 is the first week of phase 2.
  function phaseForWeek(rec, week) {
    var list = rec.phases || [];
    if (!list.length) return null;
    var start = 1;
    for (var i = 0; i < list.length; i++) {
      var end = start + list[i].weeks - 1;
      if (week >= start && week <= end) return list[i];
      start = end + 1;
    }
    return null;
  }

  // Which workout a continuous day number prescribes. Rest days map to null.
  // Training positions are ranked among the week's NON-rest positions, so a
  // rest pattern of [4,7] and one of [6,7] both index the order array 0..n-1
  // without either renderer or caller special-casing the pattern.
  function workoutFor(rec, day) {
    if (isRest(rec, day)) return null;
    var pos = positionOf(rec, day);
    var rest = restForWeek(rec, weekOf(rec, day));
    var rank = 0;
    for (var p = 1; p < pos; p++) {
      if (rest.indexOf(p) < 0) rank++;
    }
    var order = orderForWeek(rec, weekOf(rec, day));
    return order[rank] != null ? order[rank] : null;
  }

  // The day of `week` that holds a workout, or null: workoutFor() backwards.
  function dayFor(rec, week, workoutId) {
    var first = (week - 1) * rec.perWeek + 1;
    for (var d = first; d < first + rec.perWeek; d++) {
      if (workoutId != null && workoutFor(rec, d) === workoutId) return d;
    }
    return null;
  }
  // A program page knows the slot a workout was WRITTEN in. After a reorder or
  // a moved rest day the athlete's week holds it somewhere else, and the slot
  // number would tick another workout's day.
  function dayOfAuthored(rec, def, week, position) {
    var asWritten = (week - 1) * rec.perWeek + position;
    var plain = normalize({}, def);
    var id = plain.perWeek === rec.perWeek ? workoutFor(plain, asWritten) : null;
    if (id == null || workoutFor(rec, asWritten) === id) return asWritten;
    return dayFor(rec, week, id) || asWritten;
  }

  function completionOf(rec, day) {
    return (rec.completed && rec.completed[String(day)]) || null;
  }
  function isComplete(rec, day) { return !!completionOf(rec, day); }

  // Everything a renderer needs about one day, in one object.
  function dayInfo(progId, day, def) {
    var rec = (def && def.__rec) ? def.__rec : get(progId, def);
    return dayInfoFrom(rec, day);
  }
  function dayInfoFrom(rec, day) {
    var rest = isRest(rec, day);
    var done = completionOf(rec, day);
    return {
      day: day,
      week: weekOf(rec, day),
      position: positionOf(rec, day),
      rest: rest,
      workoutId: workoutFor(rec, day),
      complete: !!done,
      completedAt: done ? done.ts : null,
      logId: done ? done.logId : null,
      inBlock: day >= 1 && day <= totalDays(rec)
    };
  }

  // One week's worth of dayInfo, for the schedule bar.
  function week(progId, weekNum, def) {
    var rec = (def && def.__rec) ? def.__rec : get(progId, def);
    return weekFrom(rec, weekNum);
  }
  function weekFrom(rec, weekNum) {
    var out = [];
    var first = (weekNum - 1) * rec.perWeek + 1;
    for (var i = 0; i < rec.perWeek; i++) out.push(dayInfoFrom(rec, first + i));
    return out;
  }

  // The day the UI should open on: an explicit cursor when one is set (the
  // athlete jumped somewhere, or completion advanced it), else the first
  // incomplete day, else the last day of the block once everything is done.
  function currentDay(progId, def) {
    var rec = (def && def.__rec) ? def.__rec : get(progId, def);
    return currentDayFrom(rec);
  }
  function currentDayFrom(rec, now) {
    if (rec.cursor && rec.cursor >= 1 && rec.cursor <= totalDays(rec)) return pastRest(rec, rec.cursor, now);
    return firstIncompleteFrom(rec);
  }
  // A rest day lasts one calendar day (owner decision, value-stream-roadmap.md):
  // finish on Friday with two rest days next, and Monday opens on the next
  // workout. Only rest is ever passed. Derived on read, never stored, so
  // looking at Home changes nothing.
  function pastRest(rec, day, now) {
    if (!isRest(rec, day)) return day;
    var from = rec.cursorAt || 0, over = 0;
    if (!from) {
      for (var k in rec.completed) from = Math.max(from, (rec.completed[k] && rec.completed[k].ts) || 0);
      over = 1;                               // the first rest day is the day AFTER the workout
    }
    if (!from) return day;
    var a = new Date(from), b = new Date(now == null ? Date.now() : now);
    var left = Math.round((Date.UTC(b.getFullYear(), b.getMonth(), b.getDate()) -
      Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) / 864e5) - over;
    var total = totalDays(rec), d = day;
    while (left > 0 && d < total && isRest(rec, d)) { d++; left--; }
    return isComplete(rec, d) ? cursorAfter(rec, d) : d;
  }
  function firstIncompleteFrom(rec) {
    var total = totalDays(rec);
    for (var d = 1; d <= total; d++) {
      if (isRest(rec, d)) continue;          // a rest day is never "owed"
      if (!isComplete(rec, d)) return d;
    }
    return total || 1;
  }

  // The next day after `day` that is still in the block. Rest days are real
  // stops, not skipped — the spec's progression advances onto them.
  function nextDayFrom(rec, day) {
    var total = totalDays(rec);
    return day < total ? day + 1 : null;
  }

  // Where the cursor goes once `day` is done: the next day, passing over days
  // already finished and rest days already trained past. Finishing a missed
  // day 2 after days 3 and 4 used to send Home back to the finished day 3.
  function cursorAfter(rec, day) {
    var total = totalDays(rec), d = day + 1;
    while (d <= total) {
      if (isComplete(rec, d)) { d++; continue; }
      if (!isRest(rec, d)) return d;
      var t = nextTrainingFrom(rec, d);
      if (t == null || !isComplete(rec, t)) return d;
      d = t;
    }
    return day >= total ? day : firstIncompleteFrom(rec);
  }

  // The next TRAINING day at or after `day` — what a rest hero peeks at.
  function nextTrainingFrom(rec, day) {
    var total = totalDays(rec);
    for (var d = day; d <= total; d++) {
      if (!isRest(rec, d)) return d;
    }
    return null;
  }

  // ---- mutations -----------------------------------------------------------

  // Mark a day done and advance the cursor onto the next day (training or
  // rest, whichever is next chronologically — the spec's automatic
  // progression). meta carries the banked log entry so the completed hero can
  // deep-link: { logId, workoutId }.
  function complete(progId, day, meta, def) {
    var rec = get(progId, def);
    if (!rec.startedAt) rec.startedAt = nowIso();
    meta = meta || {};
    // Logged twice on one day (cardio's "Log again"): both sessions count.
    var was = rec.completed[String(day)], more = [];
    if (meta.also && was) more = [was.logId].concat(was.more || []).filter(function (id) { return id && id !== meta.logId; });
    rec.completed[String(day)] = {
      // A caller banking a session that already happened (reconcileOpen())
      // passes the session's own time, so the next open day anchors after
      // THAT session rather than after the moment the reconcile ran.
      ts: (typeof meta.ts === 'number' && isFinite(meta.ts)) ? meta.ts : Date.now(),
      week: weekOf(rec, day),
      workoutId: meta.workoutId || workoutFor(rec, day),
      logId: meta.logId || null
    };
    if (more.length) rec.completed[String(day)].more = more;
    rec.cursor = cursorAfter(rec, day);
    delete rec.cursorAt;
    return save(progId, rec);
  }

  // Undo one day's completion (a mis-tap on Finish). Does not move the cursor
  // backwards on its own — an athlete who un-completes Day 8 while sitting on
  // Day 9 usually means to go back, so callers pass `rewind` when they do.
  function uncomplete(progId, day, rewind, def) {
    var rec = get(progId, def);
    delete rec.completed[String(day)];
    if (rewind) { rec.cursor = day; delete rec.cursorAt; }
    return save(progId, rec);
  }

  // A workout was deleted from History: the day it finished is not done any
  // more, in whichever program it was. The newest finished day is offered again;
  // for an older one the athlete stays where they are.
  function forget(logIds) {
    var all = readAll(), gone = {}, hit = 0;
    (logIds || []).forEach(function (id) { gone[id] = 1; });
    Object.keys(all).forEach(function (progId) {
      var rec = all[progId], done = rec && rec.completed, changed = false;
      if (!done || typeof done !== 'object') return;
      var last = furthestCompleted(rec);
      Object.keys(done).forEach(function (k) {
        var c = done[k];
        if (!c || !c.logId) return;
        var left = [c.logId].concat(c.more || []).filter(function (id) { return !gone[id]; });
        if (left.length === 1 + (c.more || []).length) return;
        changed = true; hit++;
        if (!left.length) {
          delete done[k];
          if (+k === last) { rec.cursor = +k; delete rec.cursorAt; }
        } else {
          c.logId = left[0]; delete c.more;
          if (left.length > 1) c.more = left.slice(1);
        }
      });
      if (changed) save(progId, rec);
    });
    return hit;
  }

  // Explicit jump — the schedule bar tapping a day pill.
  function setCursor(progId, day, def) {
    var rec = get(progId, def);
    var total = totalDays(rec);
    if (day < 1) day = 1;
    if (total && day > total) day = total;
    rec.cursor = day;
    rec.cursorAt = Date.now();
    return save(progId, rec);
  }

  // Drag-and-drop within one week. `order` is that week's training-day ids in
  // their new order; stored per-week so other weeks keep the program order.
  // Passing an order equal to the program order clears the override rather
  // than storing a redundant copy that would drift if the program changes.
  // A finished day keeps the workout it was finished as, for a reset too: the
  // open days take the asked order around it.
  function reorderWeek(progId, weekNum, order, def) {
    var rec = get(progId, def);
    var authored = authoredOrder(rec, weekNum), was = orderForWeek(rec, weekNum);
    var kept = finishedSlots(rec, weekNum);
    order = (order && order.length ? order : authored).slice();
    kept.forEach(function (i) {
      var at = order.indexOf(was[i]);
      if (at >= 0) order.splice(at, 1);
    });
    kept.forEach(function (i) { order.splice(i, 0, was[i]); });   // lowest slot first
    if (order.join('\u0000') === authored.join('\u0000')) {
      delete rec.weekOrder[String(weekNum)];
    } else {
      rec.weekOrder[String(weekNum)] = order.slice();
    }
    return save(progId, rec);
  }

  // Which slots of a week's order are already finished (0-based, ascending).
  function finishedSlots(rec, weekNum) {
    var first = (weekNum - 1) * rec.perWeek + 1, slot = 0, out = [];
    for (var d = first; d < first + rec.perWeek; d++) {
      if (isRest(rec, d)) continue;
      if (isComplete(rec, d) && workoutFor(rec, d) != null) out.push(slot);
      slot++;
    }
    return out;
  }

  function restVaries(rec) {
    for (var w = 2; w <= rec.weeks; w++) if (authoredRest(rec, w).join() !== authoredRest(rec, 1).join()) return true;
    return false;
  }

  // Which days of a week are rest. The number stays the program's own (owner
  // decision, value-stream-roadmap.md), so no workout is dropped and no day is
  // left empty. From `week` on where every week rests on the same days; that
  // week alone where the program varies them. A week already trained keeps its
  // days, and a move that would relabel a finished day of THIS week is refused:
  // the record comes back unchanged.
  function setRest(progId, positions, def, week) {
    var rec = get(progId, def), clean = [];
    (positions || []).forEach(function (p) {
      p = intOr(p, 0);
      if (p >= 1 && p <= rec.perWeek && clean.indexOf(p) < 0) clean.push(p);
    });
    clean.sort(function (a, b) { return a - b; });
    week = week || weekOf(rec, currentDayFrom(rec));
    if (clean.length !== authoredRest(rec, week).length) return rec;
    function put(w) {
      var first = (w - 1) * rec.perWeek + 1, was = [], old = rec.weekRest[String(w)], d;
      for (d = first; d < first + rec.perWeek; d++) was.push(workoutFor(rec, d));
      if (clean.join() === authoredRest(rec, w).join()) delete rec.weekRest[String(w)];
      else rec.weekRest[String(w)] = clean.slice();
      for (d = first; d < first + rec.perWeek; d++) {
        if (isComplete(rec, d) && workoutFor(rec, d) !== was[d - first]) {
          if (old) rec.weekRest[String(w)] = old; else delete rec.weekRest[String(w)];
          return false;
        }
      }
      return true;
    }
    if (!put(week)) return rec;
    if (!restVaries(rec)) for (var w = week + 1; w <= rec.weeks; w++) put(w);
    return save(progId, rec);
  }

  // Full reset back to Day 1. Returns the fresh record.
  function restart(progId, def) {
    var all = readAll();
    delete all[progId];
    writeAll(all);
    return ensure(progId, def);
  }

  // ---- rollup for the rest hero -------------------------------------------

  // Days since the most recent completion, and this week's completed count —
  // the two recovery numbers the rest hero shows. `null` days-since means
  // nothing has ever been completed for this program.
  // Calendar days, not 24-hour blocks: a 6pm workout is yesterday's by breakfast.
  // Never negative, for a phone whose clock is ahead.
  function daysBetween(a, b) {
    var x = new Date(a), y = new Date(b);
    return Math.max(0, Math.round((Date.UTC(y.getFullYear(), y.getMonth(), y.getDate()) -
                                   Date.UTC(x.getFullYear(), x.getMonth(), x.getDate())) / 86400000));
  }
  function stats(progId, day, def) {
    var rec = (def && def.__rec) ? def.__rec : get(progId, def);
    var latest = 0, thisWeek = 0, total = 0;
    var wk = weekOf(rec, day || currentDayFrom(rec));
    for (var k in rec.completed) {
      if (!Object.prototype.hasOwnProperty.call(rec.completed, k)) continue;
      var c = rec.completed[k];
      total++;
      if (c.ts > latest) latest = c.ts;
      if (weekOf(rec, intOr(k, 0)) === wk) thisWeek++;
    }
    var trainPerWeek = rec.perWeek - restForWeek(rec, wk).length, all = 0;
    for (var w = 1; w <= rec.weeks; w++) all += rec.perWeek - restForWeek(rec, w).length;
    return {
      daysSinceLast: latest ? daysBetween(latest, Date.now()) : null,
      lastTs: latest || null,
      completedThisWeek: thisWeek,
      trainingDaysPerWeek: trainPerWeek,
      completedTotal: total,
      totalTrainingDays: all
    };
  }

  // The `def` a caller passes in, derived from a program's own `schedule` block
  // in mc-pm-data.js. It lived inline in dashboard.html's dayModuleDef(), which
  // was fine while the day module was the only consumer; the adherence streak
  // (mc-streak.js) is the second, and it runs on stats.html too, where the day
  // module's own dependencies are not loaded. One derivation, so a phased
  // program cannot describe itself differently to two readers.
  // Is this week of the block a deload? Reads the record's own declared list,
  // so a program with none never gets one invented for it — the same rule
  // mount() learned in F1b, where normalizing an absent schedule silently
  // rendered a 7-day 2-rest week as the program's real prescription.
  function isDeloadWeek(rec, week) {
    var list = (rec && rec.deloadWeeks) || [];
    return list.indexOf(intOr(week, 0)) >= 0;
  }

  function defFromSchedule(sc) {
    if (!sc || !sc.days || !sc.days.length) return null;
    var phases = (sc.phases || []).map(function (ph) {
      return { weeks: ph.weeks, order: (ph.days || []).slice(), rest: (ph.rest || []).slice() };
    });
    return {
      weeks: sc.weeks,
      perWeek: sc.perWeek,
      rest: (sc.rest || []).slice(),
      deloadWeeks: (sc.deloadWeeks || []).slice(),
      // Training days that prescribe NO exercises of their own -- The Modality
      // Matrix's "Conditioning Corner" days (ex: 0). No lift page can finish
      // one, so mc-program-day.js's bank() never reaches them; reconcileOpen()
      // banks them from a finished conditioning routine instead.
      openDays: sc.days.filter(function (d) { return d && d.id && d.ex === 0; })
                       .map(function (d) { return d.id; }),
      // Which routines finish each of those days, where the program says; a day
      // with none listed is finished by any Conditioning Corner session.
      openRoutines: sc.days.reduce(function (m, d) { if (d && d.id && d.routines) m[d.id] = d.routines; return m; }, {}),
      phases: phases,
      order: (phases.length ? phases[0].order
                            : sc.days.map(function (d) { return d.id; })).slice()
    };
  }

  // ---- open (conditioning) days ---------------------------------------------
  //
  // THE DEFECT (council audit, 2026-11-21). The Modality Matrix prescribes two
  // "Conditioning Corner" days a week as TRAINING positions. The only thing
  // that completes a program day is mc-program-day.js's bank(), on a lift page
  // that registers a day resolver -- and a conditioning routine page has
  // neither a resolver nor a program. So those days could never be completed:
  // Home's cursor sat on the first one every week and the adherence streak
  // (mc-streak.js) ended there.
  //
  // THE RULE (owner decision): finishing ANY Conditioning Corner routine while
  // the program is active completes the next open day that is owed.
  //   * "owed" = the first non-rest day after the furthest completed day. The
  //     cursor is deliberately NOT used: tapping a future pill to look ahead
  //     moves it, and a look-ahead must not decide which day a session counts
  //     for.
  //   * a session counts only if it ended AFTER that furthest completion (or
  //     after the program was started), so a routine done last week cannot be
  //     claimed by this week's conditioning day.
  //   * one session banks one day; a session already banked (its log id sits
  //     in `completed`) is never reused.
  // It is DERIVED from mc_workout_log_v1 rather than written by the
  // conditioning page, so a session logged on another device banks the day
  // here once both stores have synced, and nothing new has to load on the ten
  // conditioning pages.
  function entryTime(e) {
    var t = e && Date.parse(e.date);
    return isFinite(t) ? t : NaN;
  }
  function furthestCompleted(rec) {
    var best = 0;
    for (var k in rec.completed) {
      if (!Object.prototype.hasOwnProperty.call(rec.completed, k)) continue;
      var n = intOr(k, 0);
      if (n > best) best = n;
    }
    return best;
  }
  function reconcileOpen(progId, def, entries) {
    if (!def || !def.openDays || !def.openDays.length) return 0;
    var list = (Array.isArray(entries) ? entries : []).filter(function (e) {
      return e && typeof e === 'object' && e.type === 'conditioning' && e.id && isFinite(entryTime(e));
    }).sort(function (a, b) { return entryTime(a) - entryTime(b); });
    if (!list.length) return 0;
    var rec = get(progId, def);
    if (!rec.startedAt) return 0;               // never opened: nothing is owed yet
    var used = {};
    Object.keys(rec.completed).forEach(function (k) {
      var c = rec.completed[k];
      if (c && c.logId) used[c.logId] = 1;
      ((c && c.more) || []).forEach(function (id) { used[id] = 1; });
    });
    var total = totalDays(rec), banked = 0;
    for (var guard = 0; guard < total; guard++) {
      var last = furthestCompleted(rec);
      var day = nextTrainingFrom(rec, last + 1);
      if (!day || isComplete(rec, day)) break;
      var wid = workoutFor(rec, day);
      if (def.openDays.indexOf(wid) < 0) break;   // a lift day is owed: not ours
      var prior = last ? completionOf(rec, last) : null;
      var anchor = (prior && prior.ts) || Date.parse(rec.startedAt) || 0;
      var hit = null;
      var only = (def.openRoutines || {})[wid];
      for (var i = 0; i < list.length; i++) {
        if (only && only.indexOf(list[i].pageId) < 0) continue;
        if (!used[list[i].id] && entryTime(list[i]) > anchor) { hit = list[i]; break; }
      }
      if (!hit) break;
      used[hit.id] = 1;
      complete(progId, day, { logId: hit.id, workoutId: wid, ts: entryTime(hit) }, def);
      rec = get(progId, def);
      banked++;
    }
    return banked;
  }
  // The same, reading the log itself. Uses mc-log-read.js when the page has it
  // (all of history, archive included); returns 0 when it does not, rather
  // than parsing the store a second, unguarded way.
  function reconcileFromLog(progId, def) {
    try {
      var L = window.MC_LOG;
      if (!L || typeof L.readAllWorkouts !== 'function') return 0;
      return reconcileOpen(progId, def, L.readAllWorkouts());
    } catch (e) { return 0; }
  }


  // ---- habit weeks (week windows that follow the workouts) -------------------
  // For each program week, the calendar dates it covered: from its first
  // completed day (week 1: the start date when earlier) to the day before the
  // next week started. A missed day therefore stretches its week instead of
  // sliding a fixed 7-day block. The latest started week runs to today; the
  // final week ends 6 days after it started or on its last completion,
  // whichever is later, never after today. A week with no completion yet is
  // open only as the next week after the last started one, from the later of
  // the day after that week's last completion and 7 days after it started.
  // Returns [ { from: 'YYYY-MM-DD', to: 'YYYY-MM-DD', days: n } | null, ... ].
  function weekWindows(rec, now) {
    rec = rec || {};
    var weeks = intOr(rec.weeks, 0), perWeek = intOr(rec.perWeek, DEFAULT_PER_WEEK);
    function local(t) {
      var d = new Date(t);
      return isNaN(d.getTime()) ? null : new Date(d.getFullYear(), d.getMonth(), d.getDate());
    }
    function plus(d, n) { return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); }
    function key(d) { return d.getFullYear() + '-' + (d.getMonth() < 9 ? '0' : '') + (d.getMonth() + 1) + '-' + (d.getDate() < 10 ? '0' : '') + d.getDate(); }
    var today = local(now == null ? Date.now() : now);
    var first = [], last = [], w, i;
    var completed = rec.completed || {};
    Object.keys(completed).forEach(function (k) {
      var c = completed[k], day = parseInt(k, 10);
      if (!c || !(day >= 1)) return;
      var wk = intOr(c.week, Math.floor((day - 1) / perWeek) + 1);
      var d = local(c.ts);
      if (!d || wk < 1 || wk > weeks) return;
      if (!first[wk] || d < first[wk]) first[wk] = d;
      if (!last[wk] || d > last[wk]) last[wk] = d;
    });
    var st = rec.startedAt ? local(rec.startedAt) : null;
    if (st && (!first[1] || st < first[1])) first[1] = st;
    var lastWithFirst = 0;
    for (w = 1; w <= weeks; w++) if (first[w]) lastWithFirst = w;
    var starts = [];
    for (w = 1; w <= weeks; w++) {
      var s = first[w] || null, prev = w > 1 ? starts[w - 1] : null;
      if (!s && w === lastWithFirst + 1 && prev) {
        s = plus(prev, 7);
        if (last[w - 1] && plus(last[w - 1], 1) > s) s = plus(last[w - 1], 1);
      }
      if (s && prev && s <= prev) s = plus(prev, 1);   // out-of-order banking
      if (s && today && s > today) s = null;
      starts[w] = s;
    }
    var out = [];
    for (w = 1; w <= weeks; w++) {
      var from = starts[w];
      if (!from) { out.push(null); continue; }
      var next = null;
      for (i = w + 1; i <= weeks; i++) if (starts[i]) { next = starts[i]; break; }
      var to;
      if (next) to = plus(next, -1);
      else if (w < weeks) to = today;
      else {
        to = plus(from, 6);
        if (last[w] && last[w] > to) to = last[w];
        if (today && to > today) to = today;
      }
      if (to < from) to = from;
      out.push({ from: key(from), to: key(to), days: Math.round((to - from) / 864e5) + 1 });
    }
    return out;
  }

  window.MC_PROGRAM_PROGRESS = {
    KEY: KEY,
    reconcileOpen: reconcileOpen,
    reconcileFromLog: reconcileFromLog,
    get: get,
    defFromSchedule: defFromSchedule,
    ensure: ensure,
    save: save,
    totalDays: function (rec) { return totalDays(rec); },
    weekOf: function (rec, d) { return weekOf(rec, d); },
    weekWindows: weekWindows,
    // The window holding today (the open program week), or null.
    currentWeekWindow: function (rec, now) {
      var W = weekWindows(rec, now), d = new Date(now == null ? Date.now() : now);
      var k = d.getFullYear() + '-' + (d.getMonth() < 9 ? '0' : '') + (d.getMonth() + 1) + '-' + (d.getDate() < 10 ? '0' : '') + d.getDate();
      for (var i = W.length - 1; i >= 0; i--) if (W[i] && W[i].from <= k && W[i].to >= k) return W[i];
      return null;
    },
    positionOf: function (rec, d) { return positionOf(rec, d); },
    isRest: function (rec, d) { return isRest(rec, d); },
    isDeloadWeek: isDeloadWeek,
    workoutFor: function (rec, d) { return workoutFor(rec, d); },
    orderForWeek: orderForWeek,
    phaseForWeek: phaseForWeek,
    restForWeek: restForWeek,
    dayFor: dayFor,
    dayOfAuthored: dayOfAuthored,
    restVaries: restVaries,
    dayInfo: dayInfo,
    dayInfoFrom: dayInfoFrom,
    week: week,
    weekFrom: weekFrom,
    currentDay: currentDay,
    currentDayFrom: currentDayFrom,
    nextDayFrom: nextDayFrom,
    nextTrainingFrom: nextTrainingFrom,
    complete: complete,
    uncomplete: uncomplete,
    forget: forget,
    setCursor: setCursor,
    reorderWeek: reorderWeek,
    finishedSlots: finishedSlots,
    setRest: setRest,
    restart: restart,
    stats: stats
  };

  // tools/test-mc-program-progress.js drives this exact source in a
  // vm-sandboxed window/localStorage (the test-mc-bridge.js technique), so
  // the browser IIFE stays the only runtime path and the test can never
  // drift from a copy.
})();
