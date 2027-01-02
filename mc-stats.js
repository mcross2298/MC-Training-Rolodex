/* ==========================================================================
   mc-stats.js — Stats hub renderer (Phase 3.3)
   --------------------------------------------------------------------------
   Renders stats.html entirely from on-device data, so the page works offline:
     • headline counters     mc_workout_log_v1
     • consistency heatmap   mc_activity.days  (via MC_CHART.heatmap)
     • volume per muscle     mc_workout_log_v1 sets × MC_MUSCLES.classify
     • monthly tonnage       mc_workout_log_v1 (via MC_CHART.bars)
     • PR timeline           sets flagged pr:true by mc-finish.js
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
  var ACT_KEY = 'mc_activity';
  var DAY = 24 * 3600 * 1000;

  // FIX-04 (audit L-03): one shared, TOTAL reader, plus the same treatment
  // one level down. `setsOf(e)` guards a MISSING list and nothing else:
  // an object where an array belongs throws `.forEach is not a function`, and
  // a null member throws on `s.name` — both reached this page from real
  // stored data and left it half-rendered. Found by TEST 3.
  function setsOf(entry) {
    if (typeof window !== 'undefined' && window.MC_LOG && window.MC_LOG.readSets) {
      return window.MC_LOG.readSets(entry);
    }
    var s = entry && entry.sets;
    if (!Array.isArray(s)) return [];
    return s.filter(function (x) { return x && typeof x === 'object'; });
  }

  function logs() {
    // typeof-guarded: mc-maxout.js and this file's siblings are require()'d
    // from tools/ in Node, where a bare `window` is a ReferenceError.
    // R7 / D-39: the archive too, so lifetime totals and past months
    // still count workouts older than the log's newest 200.
    var L = typeof window !== 'undefined' ? window.MC_LOG : null;
    if (L && L.readAllWorkouts) return L.readAllWorkouts();
    return (L && L.readWorkoutLog) ? L.readWorkoutLog() : [];
  }
  function activity() {
    try { return JSON.parse(localStorage.getItem(ACT_KEY) || '{}') || {}; }
    catch (e) { return {}; }
  }
  function fmtTons(n) {
    if (n >= 1000000) return (Math.round(n / 100000) / 10) + 'M';
    if (n >= 1000) return (Math.round(n / 100) / 10) + 'k';
    return String(Math.round(n));
  }

  // UX review #2: tap a headline figure to see how it is counted. The sheet
  // is named, so ?sheet=stat&id=sets links straight to it.
  function openStatExplain(id) {
    var ex = window.MC_LOG && MC_LOG.EXPLAIN && MC_LOG.EXPLAIN[id];
    if (ex && window.MC_SHEET && MC_SHEET.explain) MC_SHEET.explain(ex.title, ex.lines, 'stat', 'id=' + id);
  }
  function wireStatExplain(host) {
    if (host.dataset.statWired) return;
    host.dataset.statWired = '1';
    host.addEventListener('click', function (e) {
      var b = e.target.closest('[data-stat]');
      if (b) openStatExplain(b.getAttribute('data-stat'));
    });
    (function reg(t) {
      if (window.MC_SHEET && MC_SHEET.register) { MC_SHEET.register('stat', function (q) { openStatExplain(q.get('id')); }); return; }
      if (t < 20) setTimeout(function () { reg(t + 1); }, 150);
    })(0);
  }

  function renderTop(all) {
    var host = document.getElementById('statsTop');
    if (!host) return;
    var sets = 0, prs = 0;
    all.forEach(function (e) { sets += setsOf(e).length; prs += MC_LOG.prLifts(e); });
    host.innerHTML =
      '<button type="button" class="stat-cell" data-stat="workouts" aria-label="' + all.length + ' workouts. How this is counted."><div class="stat-num">' + all.length + '</div><div class="stat-lbl">Workouts</div></button>' +
      '<button type="button" class="stat-cell" data-stat="sets" aria-label="' + sets + ' sets logged. How this is counted."><div class="stat-num">' + sets + '</div><div class="stat-lbl">Sets Logged</div></button>' +
      '<button type="button" class="stat-cell" data-stat="prs" aria-label="' + prs + ' weight PRs. How this is counted."><div class="stat-num">' + prs + '</div><div class="stat-lbl">Weight PRs</div></button>';
    wireStatExplain(host);
  }

  // app-areas-roadmap.md B10: the heatmap is built from the workout log —
  // the same reader as the totals above it, so the page cannot say "12
  // workouts" over "no training days recorded". mc_activity.days is folded
  // in as well, because it also marks conditioning days, which the workout
  // log does not hold.
  function dayKeyOf(d) {
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function trainingDays(all) {
    var a = activity();
    var days = (window.MC_LOG && MC_LOG.trainedDays) ? MC_LOG.trainedDays(a.days) : Object.assign({}, a.days);
    (all || []).forEach(function (e) {
      var d = new Date(e && e.date || NaN);
      if (!isNaN(d)) days[dayKeyOf(d)] = true;
    });
    return days;
  }
  function renderHeatmap(all) {
    var host = document.getElementById('heatmapCard');
    if (!host) return;
    var days = trainingDays(all);
    if (!Object.keys(days).length) {
      host.innerHTML = '<div class="empty">No training days recorded yet — check off a workout to light this up.</div>';
      return;
    }
    var streak = 0, unit = 'day';
    // The unit comes from the count's own mode: an adherence streak counts
    // prescribed WORKOUTS, not calendar days (roadmap Phase 4 step 1).
    try {
      if (window.MCActivity) {
        var act = MCActivity.get();
        streak = act.streak || 0;
        unit = act.streakUnit || 'day';
      }
    } catch (e) {}
    host.innerHTML = MC_CHART.heatmap(days, { weeks: 16 }) +
      (streak > 0 ? '<div class="streak-line">🔥 ' + streak + '-' + unit + ' streak</div>' : '');
  }

  // ---- Muscle Map (flagship-immersive-roadmap.md H1) ----------------------
  // Replaces the old bar-list renderMuscles() with MC_CHART.bodyMap() over
  // the same two data sources the roadmap already computes elsewhere:
  // Volume from this file's own 30-day set tally (unchanged math, new
  // rendering), Recovery straight from mc-readiness.js's MC_READY.byMuscle().
  //
  // Tap-through targets a chip legend, not the SVG regions themselves — a
  // region on a phone-width figure (two views side by side, ~120-150px each)
  // measures well under the app's 44px touch floor once you account for how
  // thin a forearm or bicep region actually renders at that scale, and
  // padding every limb's hit-area out to 44px would make neighboring
  // regions' hit zones overlap so much that tapping one reliably hits
  // another instead. The chip grid reuses .ready-board/.ready-chip's
  // existing pattern (the weekly readiness grid had it until app-areas B11), which is already
  // a real ≥44px target — same visual language, not a second component.
  // H1 locked Recovery as the default. Flagship readiness R5 step 6 asks for
  // the toggle to be remembered, so it is kept for this browsing session
  // (sessionStorage): a refresh or a trip back keeps your choice, and a fresh
  // launch still opens on Recovery.
  var MAP_MODE_KEY = 'mc_ui_stats_mode_v1';
  var muscleMapMode = (function () {
    try { return sessionStorage.getItem(MAP_MODE_KEY) === 'volume' ? 'volume' : 'recovery'; } catch (e) { return 'recovery'; }
  })();

  function exerciseTally(all, cutoff) {
    var byGroup = {};
    all.forEach(function (e) {
      if (cutoff != null && new Date(e.date || 0).getTime() < cutoff) return;
      setsOf(e).forEach(function (s) {
        var g = MC_MUSCLES.classify(s.name);
        if (g.id === 'other') return;
        var b = byGroup[g.id] || (byGroup[g.id] = { g: g, sets: 0, byExercise: {} });
        b.sets++;
        var nm = String(s.name || '').trim();
        if (nm) b.byExercise[nm] = (b.byExercise[nm] || 0) + 1;
      });
    });
    return byGroup;
  }

  function topExerciseName(tally) {
    var best = null, bestN = 0;
    Object.keys(tally || {}).forEach(function (nm) {
      if (tally[nm] > bestN) { bestN = tally[nm]; best = nm; }
    });
    return best;
  }

  function escAttr(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  // dataPct: {groupId: 0-100}. tapNameByGroup: {groupId: exerciseName|undefined}.
  // labelFor(groupId) -> display string for a group WITH data (never called otherwise).
  function renderMuscleChips(dataPct, tapNameByGroup, labelFor, byMuscleTap) {
    var groups = MC_MUSCLES.groups.filter(function (g) { return g.id !== 'other'; });
    return '<div class="ready-board">' + groups.map(function (g) {
      var pct = dataPct[g.id];
      var hasData = (pct != null && !isNaN(pct));
      var col = hasData ? MC_CHART.bodyMapColorFor(Math.max(0, Math.min(100, pct)), {}) : 'rgba(255,255,255,0.12)';
      var label = hasData ? labelFor(g.id) : '';
      var exName = tapNameByGroup[g.id];
      // command-center-roadmap.md PR 2: in Recovery mode a chip explains its
      // figure (MC_RECOVERY_SHEET); in Volume mode it opens the top lift.
      var tap = byMuscleTap ? ' data-muscle="' + g.id + '"' : (exName ? ' data-ex="' + escAttr(exName) + '"' : '');
      var tag = tap ? 'button' : 'div';
      var cls = 'ready-chip mg-chip' + (tap ? '' : ' static');
      return '<' + tag + (tap ? ' type="button"' : '') + ' class="' + cls + '"' + tap +
        ' aria-label="' + escAttr(g.label + (label ? ', ' + label : '') + (byMuscleTap ? '. Explain this figure.' : exName ? '. Open ' + exName + '.' : '')) + '">' +
        '<span class="ready-lbl">' + g.label + '</span>' +
        '<span class="ready-bar" style="background:' + col + '"></span>' +
        '<span class="mg-chip-val">' + (label || '—') + '</span>' +
      '</' + tag + '>';
    }).join('') + '</div>';
  }

  function renderMuscleMap(all) {
    var host = document.getElementById('muscleCard');
    if (!host) return;
    var mode = muscleMapMode;
    var cutoff = Date.now() - 30 * DAY;
    var tally30 = exerciseTally(all, cutoff);
    var tallyAll = exerciseTally(all, null); // tap-through should find a lift even outside the 30-day window
    var tapNameByGroup = {};
    Object.keys(tallyAll).forEach(function (id) { tapNameByGroup[id] = topExerciseName(tallyAll[id].byExercise); });

    var bodyData = {}, chipHtml, note = '';
    if (mode === 'recovery') {
      var ready = (window.MC_READY && window.MC_MUSCLES && MC_READY.hasHistory()) ? MC_READY.byMuscle() : null;
      if (!ready) {
        chipHtml = '<div class="empty">Log a session or two to see your recovery by muscle group.</div>';
      } else {
        Object.keys(ready).forEach(function (id) { bodyData[id] = ready[id].pct; });
        chipHtml = renderMuscleChips(bodyData, tapNameByGroup, function (id) { return Math.round(ready[id].pct) + '%'; }, !!window.MC_RECOVERY_SHEET);
      }
    } else {
      var rows = Object.keys(tally30).map(function (k) { return tally30[k]; });
      if (!rows.length) {
        chipHtml = '<div class="empty">Finish a workout with logged sets to see your muscle-group split.</div>';
      } else {
        var max = rows.reduce(function (m, r) { return Math.max(m, r.sets); }, 1);
        var setsById = {};
        rows.forEach(function (r) { bodyData[r.g.id] = (r.sets / max) * 100; setsById[r.g.id] = r.sets; });
        chipHtml = renderMuscleChips(bodyData, tapNameByGroup, function (id) { return setsById[id] + ' sets'; });
        note = '<div class="mg-note">last 30 days</div>';
      }
    }

    var figHtml = '<div class="mg-figures">' +
      '<div class="mg-fig">' + MC_CHART.bodyMap(bodyData, { view: 'front', width: 130 }) + '<div class="mg-fig-cap">Front</div></div>' +
      '<div class="mg-fig">' + MC_CHART.bodyMap(bodyData, { view: 'back', width: 130 }) + '<div class="mg-fig-cap">Back</div></div>' +
    '</div>';

    host.innerHTML =
      '<div class="mg-toggle">' +
        '<button type="button" data-mode="recovery" class="' + (mode === 'recovery' ? 'active' : '') + '">Recovery</button>' +
        '<button type="button" data-mode="volume" class="' + (mode === 'volume' ? 'active' : '') + '">Volume</button>' +
      '</div>' +
      figHtml + note + chipHtml;

    host.querySelectorAll('.mg-toggle button').forEach(function (btn) {
      btn.addEventListener('click', function () {
        muscleMapMode = btn.getAttribute('data-mode');
        try { sessionStorage.setItem(MAP_MODE_KEY, muscleMapMode); } catch (e) {}
        renderMuscleMap(all);
      });
    });
    host.querySelectorAll('.mg-chip[data-ex]').forEach(function (chip) {
      chip.addEventListener('click', function () {
        if (window.MCTrends) MCTrends.open(chip.getAttribute('data-ex'));
      });
    });
  }

  // One delegated listener for every chip that explains a recovery figure,
  // on the map's legend and on This Week's Readiness alike.
  document.addEventListener('click', function (e) {
    var chip = e.target.closest ? e.target.closest('[data-muscle]') : null;
    if (chip && window.MC_RECOVERY_SHEET) MC_RECOVERY_SHEET.muscle(chip.getAttribute('data-muscle'));
    // A record's lift name opens that lift's history sheet.
    var lift = e.target.closest ? e.target.closest('.pr-row[data-lift]') : null;
    if (lift && window.MCTrends) MCTrends.open(lift.getAttribute('data-lift'));
  });

  function renderTonnage(all) {
    var host = document.getElementById('tonnageCard');
    if (!host) return;
    var months = [];
    var now = new Date();
    for (var i = 5; i >= 0; i--) {
      var d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      months.push({ key: d.getFullYear() + '-' + d.getMonth(),
                    label: d.toLocaleDateString('en-US', { month: 'short' }), value: 0 });
    }
    var byKey = {};
    months.forEach(function (m) { byKey[m.key] = m; });
    var any = false;
    all.forEach(function (e) {
      var d = new Date(e.date || 0);
      var m = byKey[d.getFullYear() + '-' + d.getMonth()];
      if (!m) return;
      setsOf(e).forEach(function (s) {
        // P2-08: "5+5+6" is a cluster set, not 5 reps — see mc-log-read.js.
        var t = (parseFloat(s.weight) || 0) * repsTotal(s.reps);
        if (t) { m.value += t; any = true; }
      });
    });
    if (!any) {
      host.innerHTML = '<div class="empty">Tonnage builds as you log weights — Σ weight × reps per month.</div>';
      return;
    }
    host.innerHTML = MC_CHART.bars(months.map(function (m) {
      return { label: m.label + ' · ' + fmtTons(m.value), value: m.value };
    }), { labels: true, height: 120, highlight: 5 });
  }

  function lk(n) { return (window.MC_LOG && MC_LOG.liftKey) ? MC_LOG.liftKey(n) : String(n || ''); }
  function renderPRs(all) {
    var host = document.getElementById('prCard');
    if (!host) return;
    var prs = [];
    all.forEach(function (e) {
      var by = {};
      setsOf(e).forEach(function (s) {
        if (!s.pr) return;
        var k = lk(s.name), p = by[k];
        if (!p) prs.push(p = by[k] = { name: s.name, weight: s.weight, reps: s.reps, date: e.date });
        else if (parseFloat(s.weight) > parseFloat(p.weight)) { p.weight = s.weight; p.reps = s.reps; }
      });
    });
    if (!prs.length) {
      host.innerHTML = '<div class="empty">No PRs yet — beat a previous weight on any exercise and it lands here automatically. 🏆</div>';
      return;
    }
    // app-areas-roadmap.md B13: the latest 5, then a button for the rest.
    var SHOW = 5;
    host.innerHTML = prs.slice(0, 30).map(function (p, i) {
      var d = new Date(p.date || 0).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
      return '<button type="button" class="pr-row" data-lift="' + escAttr(p.name) + '"' + (i >= SHOW ? ' hidden' : '') + '>' +
        '<span class="pr-ico">' + (window.MC_ICONS ? MC_ICONS.html('trophy') : '') + '</span>' +
        '<span class="pr-name">' + String(p.name || '').replace(/</g, '&lt;') + '</span>' +
        '<span class="pr-wt">' + p.weight + ' lb × ' + (p.reps || '?') + '</span>' +
        '<span class="pr-date">' + d + '</span>' +
      '</button>';
    }).join('') +
      (Math.min(prs.length, 30) > SHOW ? '<button type="button" class="pr-more" aria-expanded="false">All ' + Math.min(prs.length, 30) + ' PRs</button>' : '');
    var more = host.querySelector('.pr-more');
    if (more) more.onclick = function () {
      host.querySelectorAll('.pr-row[hidden]').forEach(function (r) { r.hidden = false; });
      more.remove();
    };
  }

  // app-areas-roadmap.md B12: This week · Strength · Body. The view lives in
  // the URL hash (no store), so Back from a lift's history lands on it again.
  var VIEWS = ['week', 'strength', 'body'];
  function wireViews() {
    var content = document.querySelector('.content');
    var btns = document.querySelectorAll('[data-view-btn]');
    if (!content || !btns.length) return;
    function show(v, push) {
      if (VIEWS.indexOf(v) < 0) v = 'week';
      content.setAttribute('data-stats-view', v);
      for (var i = 0; i < btns.length; i++) {
        var on = btns[i].getAttribute('data-view-btn') === v;
        btns[i].classList.toggle('active', on);
        btns[i].setAttribute('aria-selected', on ? 'true' : 'false');
      }
      if (push) { try { history.replaceState(history.state, '', v === 'week' ? location.pathname + location.search : '#' + v); } catch (e) {} }
    }
    for (var i = 0; i < btns.length; i++) {
      btns[i].addEventListener('click', function () {
        show(this.getAttribute('data-view-btn'), true);
        var bar = document.querySelector('.stats-views');
        if (bar && bar.getBoundingClientRect().top < 0) bar.scrollIntoView({ block: 'start' });
      });
    }
    show((location.hash || '').replace('#', ''), false);
  }

  // verified 1RMs from max-out mode (mc_max_v1) — best per lift
  function renderMaxes() {
    var host = document.getElementById('maxCard');
    if (!host) return;
    var best = {};
    try {
      (JSON.parse(localStorage.getItem('mc_max_v1') || '[]') || []).forEach(function (m) {
        var k = lk(m.exercise);
        if (!best[k] || m.weight > best[k].weight) best[k] = m;
      });
    } catch (e) {}
    var rows = Object.keys(best).map(function (k) { return best[k]; })
      .sort(function (a, b) { return b.weight - a.weight; });
    if (!rows.length) {
      host.innerHTML = '<div class="empty">No verified maxes yet — Max-Out Mode walks you ' +
        'through a proper 1RM test day, warm-ups to attempts.</div>';
      return;
    }
    host.innerHTML = rows.slice(0, 12).map(function (m) {
      var d = new Date(m.date || 0).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
      return '<button type="button" class="pr-row" data-lift="' + escAttr(m.exercise) + '"><span class="pr-ico">' + (window.MC_ICONS ? MC_ICONS.html('medal') : '') + '</span>' +
        '<span class="pr-name">' + String(m.exercise).replace(/</g, '&lt;') + '</span>' +
        '<span class="pr-wt">' + m.weight + ' lb</span>' +
        '<span class="pr-date">' + d + '</span></button>';
    }).join('');
  }

  // ---- Weekly Review (readiness-stats-roadmap.md, 2026-08-03) --------------
  // A prev/next calendar-week picker over MC_RECAP.statsForWeek(offset).
  // The muscle panel underneath swaps meaning by week: offset 0 (this week)
  // shows the live 9-chip Readiness grid (MC_READY.byMuscle()) since
  // recovery % is only ever a right-now figure; any past week instead shows
  // that week's actual volume-by-muscle split (fully reconstructable from
  // the dated log — same classify-and-sum approach renderMuscles() above
  // uses for its 30-day window, just scoped to the picked week's bounds).
  function weekLabel(offset, start, end) {
    if (offset === 0) return 'This Week';
    if (offset === 1) return 'Last Week';
    var fmt = function (t) { return new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); };
    return 'Week of ' + fmt(start) + ' – ' + fmt(end - DAY);
  }

  function renderWeekMuscles(all, start, end) {
    var byGroup = {};
    all.forEach(function (e) {
      var t = new Date(e.date || 0).getTime();
      if (t < start || t >= end) return;
      setsOf(e).forEach(function (s) {
        var g = MC_MUSCLES.classify(s.name);
        var b = byGroup[g.id] || (byGroup[g.id] = { g: g, sets: 0 });
        b.sets++;
      });
    });
    var rows = Object.keys(byGroup).map(function (k) { return byGroup[k]; })
      .sort(function (a, b) { return b.sets - a.sets; });
    if (!rows.length) return '<div class="empty">No sets logged that week.</div>';
    var max = rows[0].sets;
    return rows.map(function (r) {
      return '<div class="mg-row">' +
        '<span class="mg-ico">' + r.g.icon + '</span>' +
        '<span class="mg-name">' + r.g.label + '</span>' +
        '<div class="mg-bar-wrap"><div class="mg-bar" style="width:' + Math.round((r.sets / max) * 100) + '%"></div></div>' +
        '<span class="mg-val">' + r.sets + ' sets</span>' +
      '</div>';
    }).join('');
  }

  // stats-tiles-roadmap.md: the four weekly figures open what they are made
  // of. No good or bad color anywhere: this app shows figures, not verdicts.
  function weekTile(id, label, value, sub) {
    return '<button type="button" class="wk-tile" data-week-stat="' + id + '"><span class="wk-tile-l">' + label + '<span aria-hidden="true">›</span></span>' +
      '<span class="wk-tile-v">' + value + '</span><span class="wk-tile-s">' + (sub || '&nbsp;') + '</span></button>';
  }
  function signed(n) { return (n < 0 ? '−' : '+') + fmtTons(Math.abs(n)); }
  function weekTonnage(e) {
    return setsOf(e).reduce(function (t, s) { return t + (parseFloat(s.weight) || 0) * repsTotal(s.reps); }, 0);
  }
  function normalNote(nm) {
    return nm ? '<p class="mcrs-note">Your normal is the average of the ' + nm.weeks + ' weeks with training before this one.</p>' : '';
  }
  var MOVED_ROWS = 6;
  function movedHtml(offset, wk, nm) {
    if (!nm) return '';
    var rows = MC_RECAP.weekByMuscle(offset).map(function (r) { return { label: r.label, d: r.tonnage - r.normalTonnage }; })
      .filter(function (r) { return Math.round(r.d); })
      .sort(function (a, b) { return Math.abs(b.d) - Math.abs(a.d); });
    if (!rows.length) return '';
    if (rows.length > MOVED_ROWS) {
      var rest = rows.splice(MOVED_ROWS - 1).reduce(function (t, r) { return t + r.d; }, 0);
      rows.push({ label: 'Everything else', d: rest });
    }
    var max = Math.max.apply(null, rows.map(function (r) { return Math.abs(r.d); })) || 1;
    var zero = rows.some(function (r) { return r.d < 0; }) ? 50 : 0;
    return '<div class="wk-moved-h">What moved it</div>' +
      '<p class="wk-moved-s">' + signed(wk.tonnage - nm.tonnage) + ' lb against your normal ' + fmtTons(nm.tonnage) + ' lb</p>' +
      rows.map(function (r) {
        return '<div class="wk-mv"><span class="wk-mv-n">' + r.label + '</span>' +
          '<span class="wk-mv-t" aria-hidden="true" style="--zero:' + zero + '%"><i class="' + (r.d < 0 ? 'less' : 'more') + '" style="width:' +
            (Math.abs(r.d) / max * (100 - zero)).toFixed(1) + '%"></i></span>' +
          '<span class="wk-mv-v">' + signed(r.d) + '</span></div>';
      }).join('');
  }
  // One row per lift with a record that week: its heaviest one, and the
  // heaviest set of that lift in any workout before it.
  function weekPRs(all, wk) {
    var by = {};
    wk.entries.forEach(function (e) {
      setsOf(e).forEach(function (s) {
        var w = parseFloat(s.weight) || 0;
        var k = lk(s.name);
        if (s.pr && (!by[k] || w > by[k].w)) by[k] = { name: s.name, w: w, reps: s.reps, e: e };
      });
    });
    return Object.keys(by).map(function (k) {
      var p = by[k], at = new Date(p.e.date || 0).getTime();
      p.best = 0;
      all.forEach(function (e) {
        if (new Date(e.date || 0).getTime() >= at) return;
        setsOf(e).forEach(function (s) { if (lk(s.name) === k) p.best = Math.max(p.best, parseFloat(s.weight) || 0); });
      });
      return p;
    });
  }
  function openWeekStat(id, all, offset) {
    var sheet = window.MC_RECOVERY_SHEET;
    if (!sheet || !sheet.open) return;
    var wk = MC_RECAP.statsForWeek(offset), nm = MC_RECAP.weekNormal(offset);
    var titles = { workouts: 'Workouts', sets: 'Sets', tonnage: 'Tonnage', prs: 'Weight PRs' };
    function top(big, tag) { return '<p class="mcrs-big">' + big + '</p><p class="mcrs-tag">' + tag + '</p>'; }
    function row(attr, name, sub, val, valSub) {
      return '<' + (attr ? 'button type="button"' + attr : 'div') + ' class="mcrs-row"><span>' + name + (sub ? '<small>' + sub + '</small>' : '') + '</span><b>' + val +
        (attr ? ' ›' : '') + (valSub ? '<small>' + valSub + '</small>' : '') + '</b></' + (attr ? 'button' : 'div') + '>';
    }
    function rows(list) { return list.length ? '<div class="mcrs-rows wk-rows">' + list.join('') + '</div>' : ''; }
    function dayOf(e) { return new Date(e.date).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }); }
    function name(e) { return escAttr(e.split || e.workoutName || 'Workout'); }
    var week = weekLabel(offset, wk.start, wk.end), body;
    if (id === 'workouts') {
      body = top(wk.sessions, week + (nm ? ' · normal ' + nm.sessions : '')) + rows(wk.entries.map(function (e) {
        return row(' data-log="' + escAttr(MC_LOG.workoutKey(e)) + '"', name(e), dayOf(e) + (e.duration ? ' · ' + escAttr(e.duration) : ''),
          setsOf(e).length + ' sets · ' + fmtTons(weekTonnage(e)) + ' lb');
      }));
    } else if (id === 'prs') {
      body = top(wk.prs || 0, week + ' · heavier than any session before') + rows(weekPRs(all, wk).map(function (p) {
        return row(' data-lift="' + escAttr(p.name) + '"', escAttr(p.name), dayOf(p.e) + ' · ' + name(p.e),
          p.w + ' lb × ' + escAttr(p.reps || '?'), p.best ? 'best was ' + p.best + ' lb' : '');
      }));
    } else {
      var ton = id === 'tonnage';
      body = top(ton ? fmtTons(wk.tonnage) + ' lb' : wk.sets, week + (nm ? ' · normal ' + (ton ? fmtTons(nm.tonnage) + ' lb' : nm.sets) : '')) +
        rows(MC_RECAP.weekByMuscle(offset).sort(function (a, b) { return ton ? b.tonnage - a.tonnage : b.sets - a.sets; }).map(function (r) {
          return row('', r.label, '', ton ? fmtTons(r.tonnage) + ' lb' : Math.round(r.sets),
            nm ? 'normal ' + (ton ? fmtTons(r.normalTonnage) + ' lb' : Math.round(r.normalSets * 10) / 10) : '');
        })) + (ton ? '<p class="mcrs-note">Tonnage is weight × reps, added up over every set.</p>' : '');
    }
    sheet.open(titles[id], body + (id === 'prs' ? '' : normalNote(nm)), sheet.goRow);
  }

  function renderWeekReview(all) {
    if (!window.MC_RECAP) return;
    var prevBtn = document.getElementById('weekPrev'), nextBtn = document.getElementById('weekNext');
    var labelEl = document.getElementById('weekLabel');
    var gridEl = document.getElementById('weekStatsGrid');
    var sparkEl = document.getElementById('weekSpark');
    var movedEl = document.getElementById('weekMoved');
    var muscleTitleEl = document.getElementById('weekMuscleTitle');
    var muscleCardEl = document.getElementById('weekMuscleCard');
    if (!prevBtn || !nextBtn || !labelEl || !gridEl || !movedEl) return;

    var earliest = all.reduce(function (min, e) {
      var t = new Date(e.date || 0).getTime();
      return (t && (min == null || t < min)) ? t : min;
    }, null);

    var weekOffset = 0;

    function paint() {
      var wk = MC_RECAP.statsForWeek(weekOffset);
      labelEl.textContent = weekLabel(weekOffset, wk.start, wk.end);
      var nm = MC_RECAP.weekNormal(weekOffset);
      var prLifts = weekPRs(all, wk).length;
      gridEl.innerHTML =
        weekTile('workouts', 'Workouts', wk.sessions, nm && 'normal ' + nm.sessions) +
        weekTile('sets', 'Sets', wk.sets, nm && 'normal ' + nm.sets) +
        weekTile('tonnage', 'Tonnage', fmtTons(wk.tonnage) + ' lb', nm && 'normal ' + fmtTons(nm.tonnage) + ' lb') +
        weekTile('prs', 'Weight PRs', wk.prs || '—', prLifts ? 'in ' + prLifts + (prLifts === 1 ? ' lift' : ' lifts') : wk.prs ? '' : weekOffset ? 'none' : 'none yet');
      // The week in progress has no bars: part of a week always reads low.
      movedEl.innerHTML = weekOffset > 0 && wk.sessions ? movedHtml(weekOffset, wk, nm) : '';
      sparkEl.innerHTML = (window.MC_CHART && wk.perDay.some(function (p) { return p.value > 0; }))
        ? MC_CHART.bars(wk.perDay, { labels: true, height: 64 })
        : '';

      // app-areas-roadmap.md B11: every week, this one included, shows what
      // was trained. Today's readiness tiles were a copy of the Muscle Map's
      // Recovery view below, which keeps them (and their explain sheets).
      muscleTitleEl.textContent = 'Volume by Muscle — ' + weekLabel(weekOffset, wk.start, wk.end);
      muscleCardEl.innerHTML = renderWeekMuscles(all, wk.start, wk.end);

      nextBtn.disabled = weekOffset === 0;
      prevBtn.disabled = (earliest == null) || (earliest >= wk.start);
    }

    prevBtn.onclick = function () { weekOffset++; paint(); };
    nextBtn.onclick = function () { if (weekOffset > 0) { weekOffset--; paint(); } };
    gridEl.addEventListener('click', function (e) {
      var b = e.target.closest('[data-week-stat]');
      if (b) openWeekStat(b.getAttribute('data-week-stat'), all, weekOffset);
    });
    paint();
  }

  function init() {
    var all = logs();
    renderTop(all);
    renderHeatmap(all);
    renderMuscleMap(all);
    renderTonnage(all);
    renderPRs(all);
    renderMaxes();
    renderWeekReview(all);
    wireViews();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
