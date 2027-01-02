/* ==========================================================================
   mc-quick-pump.js — "Quick Pump" 30/45-min smart workout generator.
   --------------------------------------------------------------------------
   Two modes:
     generate({minutes, muscles})   — cross-program variety: builds a fresh
       session from the full 580-exercise catalog (exercise-catalog.js),
       sized to the time budget.
     abbreviateCurrentPage(minutes) — trims the workout page you're already
       on down to fit the time budget (fewer sets, same schemes; a group
       keeps every lift; no persisted "my current program" concept exists in this
       app, so this only makes sense from inside a live workout page).

   Both modes emit the exact object shape build-workout.html's
   createWorkout() already produces, and save into the SAME
   mc_custom_workouts_v1 store — so run-workout.html (the existing custom-
   workout runner) plays the result with zero new runner code, and the
   generated session shows up in "My Custom Workouts" / Bonus Workouts like
   any hand-built one.

   Time-budget heuristic (pump pace — higher rep, shorter rest than a
   strength day): a standalone exercise costs ~5 min (3 sets), a
   station-anchored superset pair costs ~8 min for both lifts combined.
   One standalone "anchor" compound, then as many pairs as fit.
   ========================================================================== */
(function () {

  // FIX-04 (audit L-03): `(e.sets || [])` guards a MISSING set list and
  // nothing else — an object where an array belongs throws
  // `.forEach is not a function`, and a null member throws one level in.
  // One-line delegation to the single implementation in mc-log-read.js
  // rather than a seventh private copy of the filtering itself.
  function setsOf(e) {
    return (typeof window !== 'undefined' && window.MC_LOG && window.MC_LOG.readSets)
      ? window.MC_LOG.readSets(e) : [];
  }
  if (window.MCQuickPump) return;

  var CW_KEY = 'mc_custom_workouts_v1';
  var OVERHEAD_MIN = 5;
  var MIN_PER_SINGLE = 5;
  var MIN_PER_PAIR = 8;

  var MUSCLE_GROUPS = {
    'Full Body': ['Chest', 'Back', 'Shoulders', 'Biceps', 'Triceps', 'Legs - Quads', 'Legs - Hamstrings', 'Core'],
    'Push': ['Chest', 'Shoulders', 'Triceps'],
    'Pull': ['Back', 'Biceps', 'Forearms'],
    'Legs': ['Legs - Quads', 'Legs - Hamstrings', 'Legs - Glutes', 'Calves', 'Adductors'],
    'Core': ['Core']
  };

  function shuffle(arr) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  // ---- history-aware selection (Phase 2.4) ---------------------------------
  // Catalog lookup by exercise name — the same technique mc-suggest.js's
  // equipCat() uses. Reading e.muscle here (not a separate classifier) keeps
  // this in the exact taxonomy MUSCLE_GROUPS already keys on, so nothing
  // needs reconciling against mc-recap.js/mc-stats.js's different muscle
  // grouping or mc-setlog.js's own classifier.
  function catalogEntry(name) {
    if (!window.EXERCISES) return null;
    var nl = (name || '').toLowerCase();
    for (var i = 0; i < window.EXERCISES.length; i++) {
      if (window.EXERCISES[i].name.toLowerCase() === nl) return window.EXERCISES[i];
    }
    return null;
  }

  // FIX-04 (audit L-03): one shared, TOTAL reader. The local copy this
  // replaced caught malformed text and nothing else, so valid JSON of the
  // wrong shape threw straight through it. See mc-log-read.js.
  function workoutLog() {
    // typeof-guarded: mc-maxout.js and this file's siblings are require()'d
    // from tools/ in Node, where a bare `window` is a ReferenceError.
    return (typeof window !== 'undefined' && window.MC_LOG && window.MC_LOG.readWorkoutLog)
      ? window.MC_LOG.readWorkoutLog()
      : [];
  }

  // Muscles trained within the trailing `hours` — a set is over the whole
  // window's real logs, not just today, so a Monday/Wednesday split still
  // gets it right.
  function recentlyTrainedMuscles(hours) {
    var cutoff = Date.now() - (hours || 48) * 3600 * 1000;
    var trained = {};
    workoutLog().forEach(function (e) {
      if (new Date(e.date || 0).getTime() < cutoff) return;
      setsOf(e).forEach(function (s) {
        var cat = catalogEntry(s.name);
        if (cat && cat.muscle) trained[cat.muscle] = true;
      });
    });
    return trained;
  }

  // Sets logged per muscle over the trailing 7 days — for biasing a Full
  // Body pump toward whatever's seen the least volume this week, instead of
  // uniformly random across every muscle the focus spans.
  function weeklySetsByMuscle() {
    var cutoff = Date.now() - 7 * 24 * 3600 * 1000;
    var counts = {};
    workoutLog().forEach(function (e) {
      if (new Date(e.date || 0).getTime() < cutoff) return;
      setsOf(e).forEach(function (s) {
        var cat = catalogEntry(s.name);
        if (cat && cat.muscle) counts[cat.muscle] = (counts[cat.muscle] || 0) + 1;
      });
    });
    return counts;
  }

  // Bias away from muscles trained <48h — prefer candidates whose muscle
  // wasn't recently hit, but never narrow the pool so far a workout can't be
  // built (a Push day still needs chest+shoulders+triceps even if one of
  // those was trained yesterday).
  function preferFresh(candidates, recent) {
    if (!Object.keys(recent).length) return candidates;
    var fresh = candidates.filter(function (e) { return !recent[e.muscle]; });
    return fresh.length >= 4 ? fresh : candidates;
  }

  // Full Body spans several muscle groups — bias toward whichever have seen
  // the least volume this week, so a "just give me a workout" pump fills
  // gaps instead of reinforcing whatever's already been trained most.
  function balanceFullBody(candidates, muscleList) {
    var counts = weeklySetsByMuscle();
    // Ties in random order: with nothing logged, every muscle ties, and list
    // order always left legs and core out (F-025).
    var sorted = shuffle(muscleList).sort(function (a, b) { return (counts[a] || 0) - (counts[b] || 0); });
    var under = {};
    sorted.slice(0, Math.ceil(sorted.length / 2)).forEach(function (m) { under[m] = true; });
    var prioritized = candidates.filter(function (e) { return under[e.muscle]; });
    return prioritized.length >= 4 ? prioritized : candidates;
  }

  // Additional freshness pass using mc-readiness.js's real recovery-curve
  // model (CI roadmap Phase 2 / Initiative 02) when it's loaded, layered ON
  // TOP of the catalog-muscle-field-keyed preferFresh()/balanceFullBody()
  // above rather than replacing them: exercise-catalog.js's e.muscle values
  // (e.g. "Legs - Quads") are a finer-grained taxonomy than
  // MC_MUSCLES.classify()'s 9-10 groups, and reconciling the two would need
  // a real translation table this module has no business owning. Classifying
  // each CANDIDATE'S OWN NAME via MC_MUSCLES.classify() sidesteps that
  // mismatch entirely — same classifier mc-readiness.js itself already uses,
  // no translation table. A no-op (returns candidates unchanged) on any page
  // that hasn't loaded mc-readiness.js/mc-muscle-map.js — including this
  // module's own test harness, which is why the existing preferFresh() /
  // balanceFullBody() tests needed no changes for this to land.
  function preferReadiness(candidates) {
    if (!window.MC_READY || !window.MC_MUSCLES) return candidates;
    var byId = window.MC_READY.byMuscle();
    var ready = candidates.filter(function (e) {
      var id = window.MC_MUSCLES.classify(e.name).id;
      var r = byId[id];
      return !r || r.pct >= 40; // no data for that id -> don't penalize it
    });
    return ready.length >= 4 ? ready : candidates;
  }

  // Most recent logged weight for this exercise name, local-only (no
  // sign-in needed) — mc_setlog_v1 can't be used here (a fresh Quick Pump
  // session gets a new id every generation, so it's siloed with no history
  // to read), but mc_workout_log_v1 is timestamped and keyed by exercise
  // name regardless of which page/session logged it. When there's no local
  // match, this returns null and the weight box stays empty.
  function lastWeightFor(name) {
    var nl = (name || '').toLowerCase();
    var log = workoutLog();
    for (var i = 0; i < log.length; i++) {
      var sets = setsOf(log[i]);
      for (var j = 0; j < sets.length; j++) {
        var s = sets[j];
        if ((s.name || '').toLowerCase() === nl && parseFloat(s.weight) > 0) return parseFloat(s.weight);
      }
    }
    return null;
  }

  function blockCounts(minutes) {
    var avail = Math.max(minutes - OVERHEAD_MIN, 10);
    var pairs = Math.max(1, Math.floor((avail - MIN_PER_SINGLE) / MIN_PER_PAIR));
    return { singles: 1, pairs: pairs };
  }

  // ---- variety mode: pull from the full catalog ---------------------------
  function pool(muscles) {
    if (!window.EXERCISES) return [];
    var set = {};
    muscles.forEach(function (m) { set[m] = true; });
    return window.EXERCISES.filter(function (e) { return set[e.muscle]; });
  }

  function pickAnchor(candidates) {
    var compounds = candidates.filter(function (e) { return e.movement !== 'Isolation'; });
    var src = compounds.length ? compounds : candidates;
    return shuffle(src)[0];
  }

  // Two exercises sharing equipment need no walk across the floor — the
  // simplest reliable stand-in for the archetype rules (A-D) without knowing
  // a specific gym's floor layout.
  // spread: two different muscles, when one station has them.
  function pickPair(candidates, used, spread) {
    var byEquip = {};
    candidates.forEach(function (e) {
      if (used[e.name]) return;
      (byEquip[e.equipment] = byEquip[e.equipment] || []).push(e);
    });
    var equips = shuffle(Object.keys(byEquip).filter(function (k) { return byEquip[k].length >= 2; }));
    var two = function (list) {
      var a = shuffle(list), b = spread && a.filter(function (e) { return e.muscle !== a[0].muscle; })[0];
      return b ? [a[0], b] : a.slice(0, 2);
    };
    if (spread) {
      var mixed = equips.filter(function (k) { return byEquip[k].some(function (e) { return e.muscle !== byEquip[k][0].muscle; }); });
      if (mixed.length) equips = mixed;
    }
    if (equips.length) return two(byEquip[equips[0]]);
    return two(candidates.filter(function (e) { return !used[e.name]; }));
  }

  function toExercise(e, opts) {
    var ex = {
      name: e.name, muscle: e.muscle,
      sets: opts.sets, reps: opts.reps, tempo: '', rest: opts.rest,
      drops: [], superset: !!opts.superset, cluster: '', clusterRest: ''
    };
    var w = lastWeightFor(e.name);
    if (w) ex.seedWeight = w;
    return ex;
  }

  function generate(cfg) {
    cfg = cfg || {};
    var minutes = cfg.minutes === 45 ? 45 : 30;
    var focus = MUSCLE_GROUPS[cfg.focus] ? cfg.focus : 'Full Body';
    var candidates = pool(MUSCLE_GROUPS[focus]);
    if (!candidates.length) return { name: 'Quick Pump', exercises: [] };

    // History-aware selection (Phase 2.4): fill weekly volume gaps first
    // (Full Body only — a single-focus pump has no gaps to balance within
    // itself), then bias away from whatever's already sore from <48h ago.
    if (focus === 'Full Body') candidates = balanceFullBody(candidates, MUSCLE_GROUPS[focus]);
    candidates = preferFresh(candidates, recentlyTrainedMuscles(48));
    candidates = preferReadiness(candidates);

    var counts = blockCounts(minutes);
    var used = {};
    var exercises = [];

    // Full Body opens on a leg lift, every time, and then moves through muscles
    // it has not used yet (F-025).
    var full = focus === 'Full Body', leg = function (e) { return /^Legs/.test(e.muscle); };
    var legs = full ? candidates.filter(leg) : [];
    if (full && !legs.length) legs = pool(MUSCLE_GROUPS[focus]).filter(leg);
    var anchor = pickAnchor(legs.length ? legs : candidates), worked = {};
    if (anchor) {
      used[anchor.name] = worked[anchor.muscle] = true;
      exercises.push(toExercise(anchor, { sets: 3, reps: '12', rest: 60, superset: false }));
    }

    for (var i = 0; i < counts.pairs; i++) {
      var left = full ? candidates.filter(function (e) { return !leg(e) && !worked[e.muscle]; }) : candidates;
      var pair = pickPair(left.length >= 2 ? left : candidates, used, full);
      if (!pair.length) break;
      pair.forEach(function (e, idx) {
        used[e.name] = worked[e.muscle] = true;
        // only the second half of the pair carries a rest timer — the first
        // move straight into its partner (mirrors mc-s1-back.html's rSS()).
        exercises.push(toExercise(e, { sets: 3, reps: '15', rest: idx === 1 ? 60 : 0, superset: idx === 1 }));
      });
      if (pair.length < 2) break;
    }

    var label = focus === 'Full Body' ? '' : ' · ' + focus;
    return { name: 'Quick Pump — ' + minutes + ' min' + label, exercises: exercises };
  }

  // ---- abbreviate mode: trim the page you're already on -------------------
  // Sets are cut, never the scheme: 5 x 5 becomes 3 x 5, a pyramid keeps its
  // first steps, and clusters, drop sets, tempo and rest stay. A group keeps
  // every lift in it (F-039). The page's own set logger says what each lift
  // prescribes, so this can not disagree with the rows on screen.
  var LIFT_SEL = '.ex-card, .ex-item, .lift-card, .ss-ex';
  var MIN_SETS = 2;
  function liftCost(l, n, grouped) {
    return n * (grouped ? MIN_PER_PAIR / 6 : MIN_PER_SINGLE / 3) + l.drops.length * 0.5;
  }
  function blockCost(b, floor) {
    return b.lifts.reduce(function (t, l) {
      return t + liftCost(l, floor ? Math.min(l.sets, MIN_SETS) : l.keep, b.lifts.length > 1);
    }, 0);
  }
  // blocks: [{ lifts: [{ sets, drops, ... }] }] in page order. Leaves out whole
  // blocks from the end only when two sets of everything is still too long,
  // then takes one round at a time from the block with the most.
  function fitToTime(blocks, avail) {
    var total = function (floor) { return out.reduce(function (t, b) { return t + blockCost(b, floor); }, 0); };
    var most = function (b) { return Math.max.apply(null, b.lifts.map(function (l) { return l.keep; })); };
    var out = blocks.slice();
    out.forEach(function (b) { b.lifts.forEach(function (l) { l.keep = l.sets; }); });
    while (out.length > 1 && total(true) > avail) out.pop();
    while (total(false) > avail) {
      var pick = null;
      out.forEach(function (b) { if (most(b) > MIN_SETS && (!pick || most(b) >= most(pick))) pick = b; });
      if (!pick) break;
      var top = most(pick);
      pick.lifts.forEach(function (l) { if (l.keep === top) l.keep--; });
    }
    return out;
  }
  function readPage() {
    var U = window.MCSetlogUtil, blocks = [], byGroup = [];
    var cards = Array.prototype.filter.call(document.querySelectorAll(LIFT_SEL), function (c) { return !c.querySelector('.ss-ex'); });
    var shown = cards.filter(function (c) { return c.getClientRects().length; });
    (shown.length ? shown : cards).forEach(function (c) {
      var l = U && U.prescription ? U.prescription(c) : null;
      if (!l || !l.sets) return;
      var g = c.closest('.ss-card'), at = g ? byGroup.map(function (x) { return x.g; }).indexOf(g) : -1;
      if (at >= 0) { byGroup[at].b.lifts.push(l); return; }
      var b = { lifts: [l] };
      if (g) byGroup.push({ g: g, b: b });
      blocks.push(b);
    });
    return blocks;
  }
  function abbreviateCurrentPage(minutes) {
    minutes = minutes === 45 ? 45 : 30;
    var exercises = [];
    fitToTime(readPage(), Math.max(minutes - OVERHEAD_MIN, 10)).forEach(function (b) {
      b.lifts.forEach(function (l, k) {
        var reps = l.reps.slice(0, l.keep), same = reps.every(function (r) { return r === reps[0]; });
        var ex = toExercise({ name: l.name, muscle: '' },
          { sets: l.keep, reps: same ? reps[0] : reps.join(','), rest: l.rest, superset: k > 0 });
        ex.drops = l.drops; if (l.dropKind) ex.dropKind = l.dropKind; if (l.noDrop) ex.noDrop = true;
        ex.tempo = l.tempo; ex.cluster = l.cluster; ex.clusterRest = l.clusterRest;
        exercises.push(ex);
      });
    });
    var title = (document.querySelector('.title, .header-inner .title') || {}).textContent || 'Workout';
    return { name: 'Quick Pump — ' + minutes + ' min (from ' + title.trim() + ')', exercises: exercises };
  }

  // ---- Conditioning Corner fast-finisher suggestion ------------------------
  function conditioningPick(minutes) {
    // CONDITIONING is declared with `const` in conditioning-data.js, so it's
    // a shared top-level binding visible to every script on the page but
    // never a window property — check the bare identifier, not window.*.
    if (typeof CONDITIONING === 'undefined') return null;
    var fits = [];
    CONDITIONING.subcategories.forEach(function (sub) {
      (sub.routines || []).forEach(function (r) {
        if (r.kind && r.kind !== 'conditioning') return;   // a challenge is not a time-saver
        var mins = null;
        (r.stats || []).forEach(function (s) {
          var m = /(\d+)\s*min/i.exec(s);
          if (m) mins = parseInt(m[1], 10);
        });
        if (mins && mins <= minutes) fits.push(r);
      });
    });
    if (!fits.length) return null;
    return shuffle(fits)[0];
  }

  // ---- persist + hand off to the existing custom-workout runner -----------
  function saveAndStart(built) {
    if (!built || !built.exercises.length) return;
    var all; try { all = JSON.parse(localStorage.getItem(CW_KEY) || '[]'); } catch (e) { all = []; }
    var now = new Date().toISOString();
    var wk = {
      id: 'cw-' + Date.now().toString(36),
      name: built.name, created: now, publishedAt: now,
      program: '', collection: '', exercises: built.exercises
    };
    if (!Array.isArray(all)) all = [];
    all.unshift(wk);
    // Council audit cleanup: on a full device the write used to fail silently
    // and run-workout.html then opened on an id that was never saved -- a
    // "workout not found" screen with no reason. Stay here and say why.
    var v = JSON.stringify(all), saved;
    if (window.MC_LOG && typeof window.MC_LOG.writeStore === 'function') saved = window.MC_LOG.writeStore(CW_KEY, v);
    else { try { localStorage.setItem(CW_KEY, v); saved = true; } catch (e) { saved = false; } }
    if (!saved) {
      var msg = 'Quick Pump could not save this workout \u2014 this device is out of storage space.';
      if (window.MC_SHEET && MC_SHEET.alert) MC_SHEET.alert(msg); else window.alert(msg);
      return;
    }
    location.href = 'run-workout.html?id=' + encodeURIComponent(wk.id);
  }

  window.MCQuickPump = {
    MUSCLE_GROUPS: MUSCLE_GROUPS,
    generate: generate,
    abbreviateCurrentPage: abbreviateCurrentPage,
    readPage: readPage,
    conditioningPick: conditioningPick,
    saveAndStart: saveAndStart
  };

  // Node-side hook so CI can regression-test the history-aware selection
  // math (see tools/test-mc-quick-pump.js) against the real source file.
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      MUSCLE_GROUPS: MUSCLE_GROUPS,
      generate: generate,
      preferFresh: preferFresh,
      balanceFullBody: balanceFullBody,
      preferReadiness: preferReadiness,
      recentlyTrainedMuscles: recentlyTrainedMuscles,
      weeklySetsByMuscle: weeklySetsByMuscle,
      lastWeightFor: lastWeightFor,
      pickAnchor: pickAnchor,
      fitToTime: fitToTime
    };
  }
})();
