/* ==========================================================================
   mc-plan.js — which week a meal plan belongs to, and what "logged" means
   --------------------------------------------------------------------------
   Value stream audit, December 2026 (value-stream-roadmap.md). A plan was a
   list of weekday names with no date, so last Monday's dinner came back the
   next Monday already ticked. Three pages also added meals with three copies
   of the code, and the recipe page's "Cooked it" knew nothing of the plan.
   One definition of each now lives here, for index.html, recipe.html and
   collection.html.

     mc-cookbook:mealplan = {
       meals: [ {uid,id,serving,day,slot,completed,…} ],
       startedAt,                 // when its first meal was added (ISO)
       weekOf: "YYYY-MM-DD"       // the Monday this plan is for
     }

   Owner decisions, 2026-12-25:
   - A plan is for one week. On Monday the finished week moves to Past weeks.
   - With no plan running, a plan made on Saturday or Sunday is for the week
     that starts on Monday. While this week has a plan, you are editing it.
   - "Cooked it" on a recipe planned today logs that meal, once.

   Every date here is the phone's own calendar day. A timestamp's first ten
   characters are the UTC day, which is tomorrow for an evening dinner in the
   Americas.

   Exposed as window.MCPlan; pure helpers are exported under Node for
   tools/test-mc-plan.js.
   ========================================================================== */
(function () {
  "use strict";

  var PLAN_KEY    = "mc-cookbook:mealplan";
  var HISTORY_KEY = "mc-cookbook:mealplan:history";
  var MACRO_KEY   = "mc-cookbook:mealplan:macrohistory";
  var COOKED_KEY  = "mc-cookbook:cooked";
  var DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  var HISTORY_MAX = 12;
  var ADOPT_MS = 3 * 3600000;
  var SLOT_HOUR = { Breakfast: 8, Lunch: 12, Dinner: 18 };

  /* ── Calendar days ──────────────────────────────────────────────────── */
  function toDate(v) { return v == null ? new Date() : v instanceof Date ? new Date(v.getTime()) : new Date(v); }
  function pad(n) { return String(n).padStart(2, "0"); }
  // The phone's calendar day of a Date, a timestamp or an ISO string.
  function dayKey(v) {
    var d = toDate(v);
    return isNaN(d.getTime()) ? "" : d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  }
  // Noon, so adding days never lands on the wrong side of a clock change.
  function fromKey(k) { var p = String(k).split("-"); return new Date(+p[0], +p[1] - 1, +p[2], 12); }
  function addDays(k, n) { var d = fromKey(k); d.setDate(d.getDate() + n); return dayKey(d); }
  function dayCode(v) { return DAYS[(toDate(v).getDay() + 6) % 7]; }
  function mondayOf(v) { var d = toDate(v); return addDays(dayKey(d), -((d.getDay() + 6) % 7)); }
  // Whole calendar days between a moment and now: 9 pm last night is 1.
  function daysAgo(v, now) {
    var a = dayKey(v);
    return a ? Math.round((fromKey(dayKey(now)) - fromKey(a)) / 86400000) : null;
  }
  function weekLabel(k) {
    var a = fromKey(k), b = fromKey(addDays(k, 6));
    var f = function (d, o) { return d.toLocaleDateString("en-US", o); };
    return f(a, { month: "short", day: "numeric" }) + "–" +
      (a.getMonth() === b.getMonth() ? b.getDate() : f(b, { month: "short", day: "numeric" }));
  }

  /* ── Which week ─────────────────────────────────────────────────────── */
  // The week a plan started now is for: this one, or on a weekend the next.
  function newPlanWeek(now) {
    var code = dayCode(now), mon = mondayOf(now);
    return code === "Sat" || code === "Sun" ? addDays(mon, 7) : mon;
  }
  function plausible(t, now) { return t > 1735689600000 && t < +toDate(now) + 86400000 ? t : null; }
  // When a meal went on the plan. A uid starts with the time it was made.
  function addedAt(m, now) {
    return plausible(m && m.addedAt, now) || plausible(parseInt(String((m && m.uid) || "").slice(0, 8), 36), now) || 0;
  }
  // The plan's Monday, or null when it is empty. A plan saved before weekOf
  // existed is dated by when it was started or last touched, whichever is
  // later, so nothing in use is filed early.
  function weekOf(p, now) {
    if (!p || !Array.isArray(p.meals) || !p.meals.length) return null;
    if (/^\d{4}-\d\d-\d\d$/.test(p.weekOf || "")) return p.weekOf;
    var start = plausible(Date.parse(p.startedAt || ""), now), last = null, done = false;
    p.meals.forEach(function (m) {
      if (!m) return;
      var a = addedAt(m, now), t = Math.max(a, plausible(m.mts, now) || 0);
      if (start == null && a) start = a;
      if (t && t > (last || 0)) last = t;
      if (m.completed) done = true;
    });
    if (start == null && last == null) return mondayOf(now);
    var k = start == null ? mondayOf(last) : done ? mondayOf(start) : newPlanWeek(start);
    var l = last == null ? k : mondayOf(last);
    return l > k ? l : k;
  }
  function isCurrent(p, now) { return weekOf(p, now) === mondayOf(now); }
  // Meals planned for the calendar day it is now. A plan for next week has none.
  function todaysMeals(p, now) {
    var code = dayCode(now);
    return isCurrent(p, now) ? p.meals.filter(function (m) { return m && m.day === code; }) : [];
  }
  // The days of a week still ahead: today to Sunday, or all of a later week.
  function daysLeft(week, now) {
    return week > mondayOf(now) ? DAYS.slice() : DAYS.slice(DAYS.indexOf(dayCode(now)));
  }

  /* ── A recipe's macros, per single serving ──────────────────────────── */
  // Not every recipe authors every tier, and a cook's own recipe can carry
  // empty ones. Null means "unknown", which is never logged as 0 kcal.
  function macroTier(r, serving) {
    var mp = (r && r.macro_profiles) || {};
    var keys = ["serving_" + serving, "serving_" + (r && r.native_serving)].concat(Object.keys(mp));
    for (var i = 0; i < keys.length; i++) {
      var m = mp[keys[i]];
      if (m && ["calories", "protein_g", "fat_g", "carbs_g"].some(function (k) { return m[k] != null; })) return m;
    }
    return null;
  }
  function macrosOf(r, serving) {
    var m = macroTier(r, serving);
    return m ? {
      kcal: Math.round(m.calories || 0), p: Math.round(m.protein_g || 0),
      f: Math.round(m.fat_g || 0), c: Math.round(m.carbs_g || 0)
    } : null;
  }
  // Copied onto each planned meal: the workout app shows today's meals and
  // never loads the recipes (mc-bridge.js).
  function snapshot(r, serving) {
    return r ? { title: r.title || null, icon: r.icon || null, macros: macrosOf(r, serving) }
      : { title: null, icon: null, macros: null };
  }

  /* ── Past weeks ─────────────────────────────────────────────────────── */
  function capHistory(arr) {
    arr = arr.slice();
    while (arr.length > HISTORY_MAX) {
      // A week filed by itself makes room before one the cook chose to save.
      var i = arr.length - 1;
      for (var j = arr.length - 1; j > 0; j--) if (arr[j] && arr[j].auto) { i = j; break; }
      arr.splice(i, 1);
    }
    return arr;
  }
  // savedAt is a past week's identity in the sync. It comes from the week, not
  // the clock, so two phones filing the same week make one entry.
  function autoWeek(p, week, grocery, label) {
    return { savedAt: addDays(week, 6) + "T12:00:00.000Z", label: label, meals: p.meals,
             grocery: grocery || [], weekOf: week, auto: true };
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = {
      DAYS: DAYS, HISTORY_MAX: HISTORY_MAX, dayKey: dayKey, addDays: addDays, dayCode: dayCode, mondayOf: mondayOf,
      daysAgo: daysAgo, weekLabel: weekLabel, newPlanWeek: newPlanWeek, addedAt: addedAt, weekOf: weekOf,
      isCurrent: isCurrent, todaysMeals: todaysMeals, daysLeft: daysLeft, macroTier: macroTier,
      macrosOf: macrosOf, eatenAt: eatenAt, goalShare: goalShare, snapshot: snapshot, capHistory: capHistory, autoWeek: autoWeek
    };
  }
  if (typeof window === "undefined" || window.MCPlan) return;

  // When a planned meal was eaten, for the log. Ticked on its own day (or ahead
  // of it) that is now; ticked late, it is its planned day, at its slot's hour
  // (owner decision 2026-12-25). The seconds stay, so two entries never share
  // a timestamp, which is what the cook log and the sync tell them apart by.
  function eatenAt(m, week, now) {
    var t = toDate(now), i = DAYS.indexOf(m && m.day);
    if (!week || i < 0 || addDays(week, i) >= dayKey(t)) return t;
    var d = fromKey(addDays(week, i));
    d.setHours(SLOT_HOUR[m.slot] || 12, 0, t.getSeconds(), t.getMilliseconds());
    return d;
  }
  // The part of a day's goals the planned meals stand for: a third each, the
  // share the recipe picker already sizes a serving to. Two dishes in one slot
  // are one meal.
  function goalShare(goals, meals) {
    var seen = {}, n = 0;
    (meals || []).forEach(function (m) {
      var k = m.day && m.slot ? m.day + "|" + m.slot : null;
      if (k && seen[k]) return;
      if (k) seen[k] = 1;
      n++;
    });
    var part = function (v) { return Math.round((v || 0) * n / 3); };
    return { meals: n, kcal: part(goals.kcal), p: part(goals.p), f: part(goals.f), c: part(goals.c) };
  }

  /* ── Storage ────────────────────────────────────────────────────────── */
  function read(key, fallback) {
    try { var v = JSON.parse(localStorage.getItem(key) || "null"); return v == null ? fallback : v; }
    catch (e) { return fallback; }
  }
  function write(key, v) {
    try { localStorage.setItem(key, JSON.stringify(v)); return true; }
    catch (e) {
      if (typeof window.MCPlan.onWriteFail === "function") {
        try { window.MCPlan.onWriteFail(e); } catch (e2) {}
      }
      return false;
    }
  }
  function load() {
    var p = read(PLAN_KEY, null);
    if (!p || typeof p !== "object") p = {};
    p.meals = Array.isArray(p.meals) ? p.meals.filter(function (m) { return m && typeof m === "object"; }) : [];
    p.startedAt = p.startedAt || null;
    p.weekOf = weekOf(p);
    return p;
  }
  function save(p) {
    if (p.meals && p.meals.length) {
      p.startedAt = p.startedAt || new Date().toISOString();
      p.weekOf = p.weekOf || newPlanWeek();
    } else { p.startedAt = null; p.weekOf = null; }
    delete p.day7Dismissed;      // the day-7 prompt went when weeks got dates
    return write(PLAN_KEY, p);
  }
  // Every in-place edit bumps mts, so mc-sync.js can tell which device's copy
  // of a meal is the newer one.
  function stamp(m) { if (m) m.mts = Date.now(); return m; }
  function newUid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  function makeMeal(r, id, o) {
    o = o || {};
    var serving = o.serving || (r && ((r.scaling_options && r.scaling_options[0]) || r.native_serving)) || 2;
    return stamp(Object.assign({
      uid: newUid(), id: id, serving: serving, day: o.day || null, slot: o.slot || null,
      completed: false, completedAt: null
    }, snapshot(r, serving)));
  }
  // Returns the meal, or null when the write failed. o.tonight puts it in the
  // week it is now, whatever the day; o.week names one.
  function add(r, o) {
    var p = load(), meal = makeMeal(r, r.recipe_id, o);
    if (!p.meals.length && o && (o.tonight || o.week)) p.weekOf = o.week || mondayOf();
    p.meals.push(meal);
    return save(p) ? meal : null;
  }
  function remove(uid) {
    var p = load();
    p.meals = p.meals.filter(function (m) { return m.uid !== uid; });
    return save(p);
  }

  /* ── Logging a planned meal: plan, cook log, macro history, tracker ──── */
  function trackerId(uid) { return "pm-" + uid; }
  function atOf(e) { return String((typeof e === "string" ? e : e && e.at) || ""); }
  function logInto(m, r, week) {
    var when = eatenAt(m, week), late = dayKey(when) !== dayKey(), at = when.toISOString(), macros = macrosOf(r, m.serving);
    m.completed = true; m.completedAt = at; m.cookLogAt = at;
    stamp(m);
    var cooked = read(COOKED_KEY, {});
    if (Array.isArray(cooked)) cooked = {};
    // `meal` lets the sync see that two phones logged one dinner.
    cooked[m.id] = (Array.isArray(cooked[m.id]) ? cooked[m.id] : []).concat({ at: at, photo: null, meal: m.uid })
      .sort(function (a, b) { return atOf(a) < atOf(b) ? -1 : atOf(a) > atOf(b) ? 1 : 0; });
    write(COOKED_KEY, cooked);
    if (!macros) return;
    var hist = read(MACRO_KEY, []);
    hist = (Array.isArray(hist) ? hist : []).filter(function (e) { return e && e.uid !== m.uid; });
    hist.push({ uid: m.uid, recipeId: m.id, day: m.day || null, slot: m.slot || null, serving: m.serving || 2,
                completedAt: at, date: dayKey(at), kcal: macros.kcal, p: macros.p, f: macros.f, c: macros.c });
    write(MACRO_KEY, hist);
    var T = window.MCTrackerStore;
    if (!T) return;
    var title = (r && r.title) || m.id, key = dayKey(when);
    // Already logged from the recipe's own "Log to tracker" button: the same
    // plate, so the tracker keeps that one entry. For a late tick, any time on
    // the planned day.
    var mine = T.entriesFor(key).some(function (e) {
      return e && e.source === "recipe" && e.name === title && !/^pm-/.test(e.id || "") &&
        (late || Date.now() - (e.ts || 0) < ADOPT_MS);
    });
    if (mine) return;
    var entry = T.addEntry({ name: title, source: "recipe", unit: "serving", qty: 1, per: macros }, Date.parse(at), trackerId(m.uid));
    m.trackerEntryId = entry.id;
    m.trackerDayKey = key;
  }
  function unlogFrom(m, keepCook) {
    if (!keepCook && m.cookLogAt) {
      var cooked = read(COOKED_KEY, {}), list = Array.isArray(cooked[m.id]) ? cooked[m.id] : [];
      var gone = list.filter(function (e) {
        return (typeof e === "string" ? e : e && e.at) === m.cookLogAt || (e && e.meal === m.uid);
      });
      cooked[m.id] = list.filter(function (e) { return gone.indexOf(e) < 0; });
      if (!cooked[m.id].length) delete cooked[m.id];
      write(COOKED_KEY, cooked);
      if (window.MCPhotos) gone.forEach(function (e) { MCPhotos.removeCookPhoto(m.id, typeof e === "string" ? e : e.at); });
    }
    write(MACRO_KEY, (read(MACRO_KEY, []) || []).filter(function (e) { return e && e.uid !== m.uid; }));
    if (window.MCTrackerStore && m.trackerEntryId && m.trackerDayKey) {
      MCTrackerStore.removeEntry(m.trackerDayKey, m.trackerEntryId);
    }
    m.completed = false;
    m.completedAt = m.cookLogAt = m.trackerEntryId = m.trackerDayKey = null;
    stamp(m);
  }
  function find(p, uid) { return p.meals.filter(function (m) { return m.uid === uid; })[0] || null; }
  function complete(uid, r) {
    var p = load(), m = find(p, uid);
    if (!m || m.completed) return null;
    logInto(m, r, p.weekOf);
    save(p);
    return { meal: m, allDone: p.meals.every(function (x) { return x.completed; }) };
  }
  function uncomplete(uid) {
    var p = load(), m = find(p, uid);
    if (!m || !m.completed) return false;
    unlogFrom(m);
    return save(p);
  }
  // A different dish in the same place: whatever the old one logged is taken
  // back, and the copied title and macros become the new dish's.
  function swap(uid, r) {
    var p = load(), m = find(p, uid);
    if (!m || !r) return false;
    if (m.completed) unlogFrom(m);
    m.id = r.recipe_id;
    Object.assign(m, snapshot(r, m.serving));
    m.addedAt = Date.now();
    stamp(m);
    return save(p);
  }
  // Today's planned meals for one recipe: [{…}], unlogged ones first.
  function plannedToday(id) {
    return todaysMeals(load()).filter(function (m) { return m.id === id; })
      .sort(function (a, b) { return (a.completed ? 1 : 0) - (b.completed ? 1 : 0); });
  }
  // The recipe page removed a cook-log entry a planned meal had made.
  function cookRemoved(id, at) {
    var p = load(), m = p.meals.filter(function (x) { return x.id === id && x.completed && x.cookLogAt === at; })[0];
    if (!m) return false;
    unlogFrom(m, true);
    return save(p);
  }

  // What to call the plan a meal was just added to.
  function planName() { return load().weekOf > mondayOf() ? "Next Week" : "This Week"; }

  // File a plan whose week is over. Nothing is cleared unless it was kept.
  function fileWeek(p, week, grocery, labelFor) {
    var row = autoWeek(p, week, grocery, labelFor(p.meals, week)), hist = read(HISTORY_KEY, []);
    hist = Array.isArray(hist) ? hist : [];
    if (hist.some(function (w) { return w && w.savedAt === row.savedAt; })) return true;
    return write(HISTORY_KEY, capHistory([row].concat(hist)));
  }
  function defaultLabel(meals, week) { return "Week of " + weekLabel(week); }
  function rollover(grocery, labelFor) {
    var stored = read(PLAN_KEY, null), p = load();
    if (!p.meals.length) return false;
    if (p.weekOf >= mondayOf()) {
      if (stored.weekOf !== p.weekOf) save(p);     // date an older plan once
      return false;
    }
    return fileWeek(p, p.weekOf, grocery, labelFor || defaultLabel) && save({ meals: [] });
  }

  window.MCPlan = {
    DAYS: DAYS, dayKey: dayKey, addDays: addDays, dayCode: dayCode, mondayOf: mondayOf, daysAgo: daysAgo,
    weekLabel: weekLabel, newPlanWeek: newPlanWeek, addedAt: addedAt, weekOf: weekOf, isCurrent: isCurrent,
    todaysMeals: todaysMeals, daysLeft: daysLeft, macroTier: macroTier, macrosOf: macrosOf, eatenAt: eatenAt, goalShare: goalShare, snapshot: snapshot,
    capHistory: capHistory, load: load, save: save, stamp: stamp, newUid: newUid, makeMeal: makeMeal, add: add, remove: remove,
    complete: complete, uncomplete: uncomplete, swap: swap, plannedToday: plannedToday, planName: planName, cookRemoved: cookRemoved,
    fileWeek: fileWeek, defaultLabel: defaultLabel, rollover: rollover, onWriteFail: null
  };
})();
