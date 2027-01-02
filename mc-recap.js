/* ==========================================================================
   mc-recap.js — weekly stats data layer + dashboard pulse strip
   --------------------------------------------------------------------------
   Reads mc_workout_log_v1 (finished sessions) + mc_activity (streak) and
   exposes weekly summaries: sessions, sets, tonnage (Σ weight×reps), PRs.

   window.MC_RECAP.weeklyStats() — trailing-7-days-from-now window. Kept
   exactly as-is: mc-macros.js (Phase 2.2, training-load-aware calorie
   targets) depends on this precise contract for a real volume signal.

   window.MC_RECAP.statsForWeek(offset) — a discrete **calendar week**
   (Mon-Sun), offset weeks back from the current week (0 = this week, 1 =
   last week, ...). Different window definition from weeklyStats() on
   purpose — a "Weekly Review" picker needs nameable, non-overlapping weeks,
   not a rolling trailing window. Powers stats.html's Weekly Review section
   (mc-stats.js); also returns {start, end} timestamps so that section can
   scope its own muscle-volume-for-that-week computation to the same bounds
   without re-deriving the Monday-start math itself.

   readiness-stats-roadmap.md (2026-08-03): the old #recapCard full card
   (Strain/Readiness rings, Workouts/Sets/Tonnage/PRs grid, 7-day spark) was
   dashboard-only and has been retired along with the div — its detail now
   lives in Stats' Weekly Review instead. renderPulseStrip() replaces it on
   the dashboard with a single glanceable line (readiness % + this week's
   workout count, Monday to Sunday), so the Current Program hero and Programs rail — what
   most trainees actually open the app to reach — aren't pushed below a
   full card's worth of stats every time. Requires mc-chart.js only for the
   (now-removed) rings/spark; kept as a dependency of the page, not this
   file, since Stats' own Weekly Review still uses it.
   ========================================================================== */
(function () {

  // ---- cluster reps: one implementation, in mc-log-read.js (audit P2-08) ---
  // Resolved LAZILY, never captured at parse time: <script> order across ~140
  // pages does not guarantee mc-log-read.js has run when this file parses.
  // These are thin delegators, not a second copy of the arithmetic — the same
  // shape this file already uses for logs()/setsOf(), and the reason
  // check-single-impl.js is not the right tool for them.
  function _mcLog() {
    if (typeof window !== 'undefined' && window.MC_LOG) return window.MC_LOG;
    try { return require('./mc-log-read.js'); } catch (e) { return null; }
  }
  function repsTotal(v) { var L = _mcLog(); return L ? L.repsTotal(v) : 0; }
  function repsTop(v)   { var L = _mcLog(); return L ? L.repsTop(v) : 0; }

  // FIX-04 (audit L-03): `(e.sets || [])` guards a MISSING set list and
  // nothing else — an object where an array belongs throws
  // `.forEach is not a function`, and a null member throws one level in.
  // One-line delegation to the single implementation in mc-log-read.js
  // rather than a seventh private copy of the filtering itself.
  function setsOf(e) {
    return (typeof window !== 'undefined' && window.MC_LOG && window.MC_LOG.readSets)
      ? window.MC_LOG.readSets(e) : [];
  }
  var DAY = 24 * 3600 * 1000;

  // FIX-04 (audit L-03): one shared, TOTAL reader. The local copy this
  // replaced caught malformed text and nothing else, so valid JSON of the
  // wrong shape threw straight through it. See mc-log-read.js.
  function logs() {
    // typeof-guarded: mc-maxout.js and this file's siblings are require()'d
    // from tools/ in Node, where a bare `window` is a ReferenceError.
    var L = typeof window !== 'undefined' ? window.MC_LOG : null;
    // The archive too: a week paged back past the newest 200 workouts, and the
    // normal built from it, would otherwise read as no training.
    if (L && L.readAllWorkouts) return L.readAllWorkouts();
    return (L && L.readWorkoutLog) ? L.readWorkoutLog() : [];
  }

  function startOfDay(d) { var x = new Date(d); x.setHours(0, 0, 0, 0); return x; }

  function summarize(entries) {
    var s = { sessions: 0, sets: 0, tonnage: 0, prs: 0 };
    entries.forEach(function (e) {
      s.sessions++;
      s.prs += (window.MC_LOG && window.MC_LOG.prLifts) ? window.MC_LOG.prLifts(e) : (e.prs || 0);
      setsOf(e).forEach(function (set) {
        s.sets++;
        // P2-08: cluster sets store "5+5+6"; parseInt counted only the first.
        var w = parseFloat(set.weight) || 0, r = repsTotal(set.reps);
        s.tonnage += w * r;
      });
    });
    return s;
  }

  // Trailing-7-day { sessions, sets, tonnage, prs } — callable from anywhere,
  // independent of any host div existing on the current page.
  function weeklyStats() {
    var now = Date.now();
    var weekStart = startOfDay(new Date(now - 6 * DAY)).getTime();
    var thisWeek = logs().filter(function (e) { return new Date(e.date || 0).getTime() >= weekStart; });
    return summarize(thisWeek);
  }

  function startOfWeek(d) {
    var x = startOfDay(d);
    var day = x.getDay(); // 0=Sun..6=Sat
    var diff = (day === 0 ? 6 : day - 1); // days back to Monday
    x.setDate(x.getDate() - diff);
    return x;
  }

  // Discrete calendar week (Mon-Sun), `offset` weeks back from the current
  // week (0 = this week, 1 = last week, ...) — see file header for why this
  // is a separate window definition from weeklyStats() above.
  function statsForWeek(offset, all) {
    // Calendar steps, not 24 h multiples: a week with a clock change is 167 or
    // 169 hours long, and fixed steps put its bounds an hour off.
    var mon = startOfWeek(new Date());
    mon.setDate(mon.getDate() - (offset || 0) * 7);
    function dayAt(n) { return new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + n).getTime(); }
    var start = mon.getTime(), end = dayAt(7);
    var entries = (all || logs()).filter(function (e) {
      var t = new Date(e.date || 0).getTime();
      return t >= start && t < end;
    });
    var s = summarize(entries);
    var perDay = [];
    for (var i = 0; i < 7; i++) {
      var d0 = dayAt(i), d1 = dayAt(i + 1);
      var sets = 0;
      entries.forEach(function (e) {
        var t = new Date(e.date || 0).getTime();
        if (t >= d0 && t < d1) sets += setsOf(e).length;
      });
      perDay.push({ label: new Date(d0).toLocaleDateString('en-US', { weekday: 'narrow' }), value: sets });
    }
    s.perDay = perDay;
    s.start = start;
    s.end = end;
    s.entries = entries;
    return s;
  }

  // command-center-roadmap.md PR 3: what's normal. The average of the up to
  // six calendar weeks before week `offset` that have a finished workout in
  // them, built from statsForWeek() so it is the same arithmetic as the week
  // it sits beside. A week with no training is left out (a holiday is not a
  // normal week), and with fewer than three weeks to go on there is no normal
  // yet: null, never an average of one or two.
  var NORMAL_WEEKS = 6, NORMAL_MIN = 3;
  function normalWeeks(offset) {
    var base = offset || 0, got = [], all = logs();
    for (var i = 1; i <= NORMAL_WEEKS; i++) {
      var w = statsForWeek(base + i, all);
      if (w.sessions > 0) got.push(w);
    }
    return got.length < NORMAL_MIN ? null : got;
  }
  function weekNormal(offset) {
    var got = normalWeeks(offset);
    if (!got) return null;
    function avg(k) { return got.reduce(function (t, w) { return t + w[k]; }, 0) / got.length; }
    return {
      weeks: got.length,
      sessions: Math.round(avg('sessions') * 10) / 10,
      sets: Math.round(avg('sets')),
      tonnage: Math.round(avg('tonnage'))
    };
  }

  // stats-tiles-roadmap.md: the week by muscle beside the same normal weeks as
  // weekNormal(), so the differences add up to the week's own difference.
  // `normalSets` / `normalTonnage` are null when there is no normal yet.
  function weekByMuscle(offset) {
    var norm = normalWeeks(offset), by = {};
    function add(week, sets, tonnage) {
      week.entries.forEach(function (e) {
        setsOf(e).forEach(function (s) {
          var g = window.MC_MUSCLES.classify(s.name);
          var r = by[g.id] || (by[g.id] = { id: g.id, label: g.label, sets: 0, tonnage: 0, normalSets: norm ? 0 : null, normalTonnage: norm ? 0 : null });
          r[sets]++;
          r[tonnage] += (parseFloat(s.weight) || 0) * repsTotal(s.reps);
        });
      });
    }
    add(statsForWeek(offset), 'sets', 'tonnage');
    (norm || []).forEach(function (w) { add(w, 'normalSets', 'normalTonnage'); });
    return Object.keys(by).map(function (k) {
      if (norm) { by[k].normalSets /= norm.length; by[k].normalTonnage /= norm.length; }
      return by[k];
    });
  }

  window.MC_RECAP = { weeklyStats: weeklyStats, statsForWeek: statsForWeek, weekNormal: weekNormal, weekByMuscle: weekByMuscle };

  // ---- dashboard pulse strip (#weeklyPulseStrip) ---------------------------
  // Same "empty host, hidden until earned" convention as #todayStrip/
  // #momentumStrip — a brand-new trainee with zero logged history sees
  // nothing here. Deliberately one line: readiness-stats-roadmap.md's whole
  // point is that Current Program/Programs rail shouldn't compete with a
  // full card's worth of stats for the top of Home.
  var READY_COLOR = { fresh: '#34d399', accumulating: '#f59e0b', overreached: '#f87171' };

  function injectPulseCss() {
    if (document.getElementById('mcPulseCss')) return;
    var st = document.createElement('style');
    st.id = 'mcPulseCss';
    st.textContent =
      '#weeklyPulseStrip:empty{display:none;}' +
      '.pulse-strip{display:flex;align-items:center;gap:8px;margin:0 18px 24px;min-height:48px;padding:12px 14px;' +
        'background:var(--card-bg,#0f0f0f);border:1px solid rgba(255,255,255,0.07);border-radius:14px;' +
        'text-decoration:none;}' +
      '.pulse-dot{width:8px;height:8px;border-radius:50%;flex-shrink:0;}' +
      '.pulse-val{font-size:var(--fs-xs,12px);font-weight:800;color:var(--text,#ede7d9);}' +
      '.pulse-sep{color:#797267;font-size:var(--fs-xs,12px);}' +
      '.pulse-link{margin-left:auto;font-size:var(--fs-xs,12px);font-weight:800;color:var(--accent,#d4af37);flex-shrink:0;}';
    document.head.appendChild(st);
  }

  function renderPulseStrip() {
    var host = document.getElementById('weeklyPulseStrip');
    if (!host) return;

    // Monday to Sunday, the week Stats and History count (owner decision,
    // value-stream-roadmap.md).
    var wk = statsForWeek(0);
    var hasReady = window.MC_READY && MC_READY.overall && MC_READY.hasHistory();
    var ov = hasReady ? MC_READY.overall() : { pct: null, status: null };
    if (!wk.sessions && ov.pct == null) { host.innerHTML = ''; return; }

    var readyHtml = ov.pct != null
      ? '<span class="pulse-dot" style="background:' + (READY_COLOR[ov.status] || '#34d399') + '"></span>' +
        '<span class="pulse-val">' + ov.pct + '% ready</span>'
      : '';
    var workoutsHtml = wk.sessions
      ? '<span class="pulse-val">' + wk.sessions + ' workout' + (wk.sessions === 1 ? '' : 's') + ' this week</span>'
      : '';
    var sepHtml = (readyHtml && workoutsHtml) ? '<span class="pulse-sep">·</span>' : '';

    injectPulseCss();
    host.innerHTML =
      '<a class="pulse-strip" href="stats.html">' +
        readyHtml + sepHtml + workoutsHtml +
        '<span class="pulse-link">Stats →</span>' +
      '</a>';
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', renderPulseStrip);
  else renderPulseStrip();
})();
