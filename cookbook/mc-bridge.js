/* ==========================================================================
   mc-bridge.js  —  shared cross-app READ layer (cookbook ↔ workout)
   --------------------------------------------------------------------------
   Roadmap B0. A deployment-agnostic, READ-ONLY view over the data the two apps
   share. It only ever reads localStorage — it never writes, and it is
   IDENTICAL in both repos (4-Weeks-to-Open- and Mikes-Cookbook), the same way
   the nutrition modules are kept in lock-step. Edit one, copy to the other.

   How the data gets here differs by deployment shape, but this module doesn't
   care — it just reads whatever keys are present:
     • Standalone PWAs (two origins): each app's mc-sync.js PULLS the other
       app's stores read-only from the shared Supabase user_sync table into
       local localStorage. Signed out, the cross-app keys simply aren't there
       and every getter degrades to an empty/neutral result.
     • Rolodex market mount (same origin): the cookbook lives under ./cookbook/
       alongside the workout app, so both apps' keys are already local.

   Keys it reads (see cookbook-bridge-roadmap.md for the ownership contract):
     mc-cookbook:mealplan   — cookbook-owned; today's planned meals
     mc_activity            — workout-owned; trained-today / streak / last
     mc_workout_log_v1      — workout-owned; finished sessions (recap)
     mc_macros_v1           — shared; goals -> per-day macro TARGETS

   Recipe titles/macros only resolve where recipes-data.js is loaded (the
   cookbook). Off-cookbook (e.g. the workout dashboard) meals come back as bare
   references {recipeId, serving, slot} with title/macros null — the consumer
   decides how to render that. Consumers MUST escape any string before
   inserting it via innerHTML; this module returns data, not markup.
   ========================================================================== */
(function () {
  "use strict";
  if (window.MCBridge) return;

  var MEALPLAN_KEY = 'mc-cookbook:mealplan';
  var ACT_KEY      = 'mc_activity';
  var WLOG_KEY     = 'mc_workout_log_v1';
  var MACROS_KEY   = 'mc_macros_v1';
  var DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]; // == cookbook-home.js

  function read(k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } }
  function dayKey(d) {
    d = d || new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function todayCode() { return DAYS[(new Date().getDay() + 6) % 7]; } // JS getDay(): Sun=0..Sat=6

  // Recipe metadata is only available where recipes-data.js is loaded.
  function recipeMeta(id) {
    var R = window.RECIPES;
    if (!Array.isArray(R)) return null;
    for (var i = 0; i < R.length; i++) if (R[i] && R[i].recipe_id === id) return R[i];
    return null;
  }
  // macro_profiles are per single serving and identical across authored tiers,
  // so the first present tier is representative.
  // recipes-data.js's macro_profiles fields are calories/protein_g/fat_g/carbs_g
  // (see Mikes-Cookbook/recipes-data.js) — normalized here to {kcal,p,f,c}, the
  // shape mc_macros_v1 entries already use natively, so a caller can pass this
  // straight into an addEntry() `per:` field with no further translation. This
  // mirrors the normalization cookbook-home.js's mealSnapshot() does when it
  // denormalizes macros directly onto a meal entry (the primary path); this is
  // only the fallback for legacy entries that predate that snapshot.
  function perServingMacros(r) {
    if (!r || !r.macro_profiles) return null;
    var m = null;
    for (var k in r.macro_profiles) if (r.macro_profiles[k]) { m = r.macro_profiles[k]; break; }
    return m ? { kcal: m.calories || 0, p: m.protein_g || 0, f: m.fat_g || 0, c: m.carbs_g || 0 } : null;
  }

  // The training streak, counted the way the workout app counts it (fleet
  // audit B-WIRE-004). Inside MC Training, MCActivity.get() (mc-live-tracker.js
  // over mc-streak.js) is the one answer: schedule, history or calendar mode.
  // Anywhere else (the cookbook) the history rule is applied here: a weekday
  // the athlete historically rests on (likelyTrainingDays() false) neither
  // counts nor breaks the run, so a Mon-Fri athlete's weekend is not a miss.
  // With no established pattern it falls back to consecutive calendar days.
  // Returns { n, unit } — unit is 'workout' when rest days are skipped, else 'day'.
  var STREAK_MAX_WALK_DAYS = 730;
  function streakInfo(days) {
    try {
      if (typeof window !== "undefined" && window.MCActivity && typeof window.MCActivity.get === "function") {
        var g = window.MCActivity.get();
        if (g && typeof g.streak === "number") return { n: g.streak, unit: g.streakUnit || "day" };
      }
    } catch (e) {}
    days = days || {};
    var pattern = likelyTrainingDays();
    var hasPattern = DAYS.some(function (c) { return pattern[c]; });
    var cur = new Date(), n = 0, walked = 0;
    if (!hasPattern) {
      if (!days[dayKey(cur)]) cur.setDate(cur.getDate() - 1); // today not logged yet: don't break it
      while (days[dayKey(cur)] && walked++ < STREAK_MAX_WALK_DAYS) { n++; cur.setDate(cur.getDate() - 1); }
      return { n: n, unit: "day" };
    }
    var codeOf = function (d) { return DAYS[(d.getDay() + 6) % 7]; };
    if (!days[dayKey(cur)]) cur.setDate(cur.getDate() - 1);
    while (walked++ < STREAK_MAX_WALK_DAYS) {
      if (pattern[codeOf(cur)]) {             // same rule as mc-streak.js historyStreak()
        if (!days[dayKey(cur)]) break;        // a missed training weekday ends it
        n++;
      }
      cur.setDate(cur.getDate() - 1);
    }
    return { n: n, unit: "workout" };
  }
  function weekStartMs() {
    var d = new Date(); d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); // back to Monday
    return d.getTime();
  }

  // Historical per-weekday training pattern (roadmap B2) — NOT a predicted
  // future schedule (neither app tracks one); the trainee's own established
  // rhythm from real finished-workout dates over a trailing window. Powers
  // Smart Week's day-aware meal bias without inventing certainty the data
  // doesn't have. Returns {} (no pattern) until enough real history exists.
  var TRAIN_PATTERN_LOOKBACK_DAYS = 56; // ~8 weeks
  var TRAIN_PATTERN_MIN_SESSIONS = 3;   // trained that weekday on ~half the weeks in the window
  function likelyTrainingDays() {
    var log = read(WLOG_KEY);
    if (!Array.isArray(log)) return {};
    var cutoff = Date.now() - TRAIN_PATTERN_LOOKBACK_DAYS * 86400000;
    var counts = {};
    log.forEach(function (e) {
      if (!e || !e.date) return;
      var t = +new Date(e.date);
      if (isNaN(t) || t < cutoff) return;
      var code = DAYS[(new Date(t).getDay() + 6) % 7];
      counts[code] = (counts[code] || 0) + 1;
    });
    var out = {};
    DAYS.forEach(function (code) { out[code] = (counts[code] || 0) >= TRAIN_PATTERN_MIN_SESSIONS; });
    return out;
  }

  // ---- public reads (all safe when signed out / data absent) ---------------

  // Today's planned meals (cookbook meal plan), scoped to today's weekday code.
  // Meals with day === null are unscheduled and excluded from "today".
  //
  // The cookbook denormalizes {title,icon,macros} directly onto each meal
  // entry when it's added (see cookbook-home.js's mealSnapshot()) — that
  // snapshot is what makes rendering possible here on the workout side, which
  // never loads recipes-data.js and so has no other way to resolve a bare
  // recipe id. Prefer the snapshot; fall back to a live window.RECIPES lookup
  // (used on the cookbook itself, and for any pre-snapshot legacy entries).
  function todaysMeals() {
    var plan = read(MEALPLAN_KEY);
    var meals = (plan && Array.isArray(plan.meals)) ? plan.meals : [];
    var code = todayCode();
    return meals.filter(function (m) { return m && m.day === code; }).map(function (m) {
      var r = recipeMeta(m.id);
      return {
        uid: m.uid, recipeId: m.id, serving: m.serving || null,
        slot: m.slot || null, completed: !!m.completed,
        title: m.title || (r ? r.title : null),
        icon: m.icon || (r ? r.icon : null),
        macros: m.macros || (r ? perServingMacros(r) : null) // per single serving
      };
    });
  }

  // Today's workout state, from the workout app's activity ping.
  function todaysWorkout() {
    var a = read(ACT_KEY) || {};
    var days = a.days || {}, last = a.last || null;
    var st = streakInfo(days);
    return {
      trainedToday: !!days[dayKey()],
      streak: st.n,
      streakUnit: st.unit,
      last: last ? { pageId: last.pageId, title: last.title, done: last.done, total: last.total, ts: last.ts } : null
    };
  }

  // Per-day macro TARGETS. These live in the SHARED tracker store's goals,
  // not in any workout-only store — both apps already write mc_macros_v1.
  function macroTargets() {
    var m = read(MACROS_KEY), g = m && m.goals;
    if (!g) return null;
    return { kcal: g.kcal || null, protein: g.p || null, fat: g.f || null, carbs: g.c || null };
  }

  // Recent finished workouts (newest-first), for the fused weekly recap.
  function recentWorkouts(limit) {
    var log = read(WLOG_KEY);
    if (!Array.isArray(log)) return [];
    // Fleet audit C-DATA-004: a null entry (a synced wrong shape) blanked the
    // Cookbook's Home. Skip anything that isn't a workout object.
    return log.filter(function (e) { return e && typeof e === 'object'; }).slice(0, limit || 7).map(function (e) {
      return { id: e.id, pageId: e.pageId, name: e.workoutName, date: e.date, prs: e.prs || 0, duration: e.duration || null };
    });
  }

  // Count of finished workouts since a cutoff (Date/ISO/ms; default: this week).
  function workoutsSince(since) {
    var log = read(WLOG_KEY);
    if (!Array.isArray(log)) return 0;
    var cut = since != null ? +new Date(since) : weekStartMs();
    return log.filter(function (e) { return e && +new Date(e.date) >= cut; }).length;
  }

  // Rolled-up activity for a training-aware planner / recap (B2).
  function recentActivity() {
    var w = todaysWorkout();
    return {
      trainedToday: w.trainedToday,
      streak: w.streak,
      streakUnit: w.streakUnit,
      workoutsThisWeek: workoutsSince(),
      recentWorkouts: recentWorkouts(7)
    };
  }

  // Coarse day-type for today (formerly a private helper in mc-macros.js,
  // moved here in the CI initiative roadmap Phase 3 / Initiative 03 so both
  // mc-macros.js's cookbook deep-link AND mc-finish.js's session-summary
  // store share one implementation instead of drifting copies), derived from
  // what was actually logged today — not a schedule prediction. No program
  // tracks a machine-readable day-of-week -> day-type mapping (the CLAUDE.md
  // archetype table is authoring content, not runtime data), so this reads
  // the majority muscle group among today's *finished* sets instead, via the
  // same catalog-name-lookup technique mc-quick-pump.js uses for its <48h
  // bias — collapsing the catalog's granular muscle strings ('Legs - Quads',
  // 'Legs - Hamstrings', ...) into the coarse push/pull/legs/core buckets the
  // cookbook handoff actually needs.
  var DAY_TYPE_GROUPS = {
    'Chest': 'push', 'Shoulders': 'push', 'Triceps': 'push',
    'Back': 'pull', 'Biceps': 'pull', 'Forearms': 'pull',
    'Legs - Quads': 'legs', 'Legs - Hamstrings': 'legs', 'Legs - Glutes': 'legs', 'Calves': 'legs', 'Adductors': 'legs',
    'Core': 'core'
  };
  function catalogMuscle(name) {
    if (!window.EXERCISES) return null;
    var nl = (name || '').toLowerCase();
    for (var i = 0; i < window.EXERCISES.length; i++) {
      if (window.EXERCISES[i].name.toLowerCase() === nl) return window.EXERCISES[i].muscle;
    }
    return null;
  }
  function todaysDayType() {
    var log = read(WLOG_KEY);
    if (!Array.isArray(log)) return null;
    var tk = dayKey();
    var counts = {};
    log.forEach(function (e) {
      if (!e || !e.date || dayKey(new Date(e.date)) !== tk) return;
      // The log syncs from every device, so an entry's sets are whatever was
      // written: a list, or a wrong shape that would throw here (L-03).
      (Array.isArray(e.sets) ? e.sets : []).forEach(function (s) {
        if (!s) return;
        var group = DAY_TYPE_GROUPS[catalogMuscle(s.name)];
        if (group) counts[group] = (counts[group] || 0) + 1;
      });
    });
    var best = null, bestN = 0;
    Object.keys(counts).forEach(function (g) { if (counts[g] > bestN) { best = g; bestN = counts[g]; } });
    // require a real majority (3+ sets), not one stray isolation set, before
    // confidently labeling the whole day
    return bestN >= 3 ? best : null;
  }

  // Today's session energy/strain (CI roadmap Phase 2 / Initiative 01) — a
  // real MET-based kcal estimate plus the 0-21 daily strain score, both from
  // mc-strain.js. Only present where mc-strain.js is loaded (today, just
  // dashboard.html); degrades to nulls everywhere else the same way every
  // other bridge getter degrades when its source store/module is absent.
  function energyToday() {
    try {
      if (window.MC_STRAIN && window.MC_STRAIN.today) {
        var e = window.MC_STRAIN.today();
        return { kcal: e.kcal || 0, strain: e.strain };
      }
    } catch (e) {}
    return { kcal: 0, strain: null };
  }

  // Per-muscle recovery snapshot (CI roadmap Phase 2 / Initiative 02) — the
  // same {pct, status, hoursSince, sets} map the dashboard readiness board
  // renders, exposed so the cookbook can bias protein timing/meal weighting
  // against real muscle-group fatigue instead of a weekday guess. {} (not
  // null) when mc-readiness.js isn't loaded, so a consumer can iterate the
  // result unconditionally either way.
  function recovery() {
    try {
      if (window.MC_READY && window.MC_READY.byMuscle) return window.MC_READY.byMuscle();
    } catch (e) {}
    return {};
  }

  // One call for a unified "Today" strip (B3).
  function today() {
    var energy = energyToday();
    return {
      meals: todaysMeals(), workout: todaysWorkout(), targets: macroTargets(),
      expenditure: energy.kcal, strain: energy.strain
    };
  }

  window.MCBridge = {
    todaysMeals: todaysMeals,
    todaysWorkout: todaysWorkout,
    macroTargets: macroTargets,
    recentWorkouts: recentWorkouts,
    workoutsSince: workoutsSince,
    recentActivity: recentActivity,
    likelyTrainingDays: likelyTrainingDays,
    energyToday: energyToday,
    recovery: recovery,
    todaysDayType: todaysDayType,
    today: today,
    _todayCode: todayCode // exposed for tests
  };
})();
