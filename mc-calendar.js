/* ==========================================================================
   mc-calendar.js — interactive workout-history calendar (Phase 4)
   --------------------------------------------------------------------------
   Fills the #calendarCard placeholder on the dashboard with a fully tappable
   month grid built from the same history the rest of the app uses:

     • mc_workout_log_v1 — finished sessions (date, name, sets, prs, duration)
     • mc_daily_v1       — live per-day sessions (logged before "Finish")
     • mc_setlog_v1      — days with saved sets and neither of the above

   A day with a *finished* workout is a "completed day" and is painted with
   green diagonal slashes. Days that only have a live/in-progress session get a
   subtler green dot. Tapping any day reveals that day's workout history below
   the grid; the ‹ › arrows page between months. Self-contained: injects its
   own CSS (mirrors mc-recap.js) so base.css needs no changes.

   Market-safe: no brand terms, no licensed-file references — survives the
   Rolodex build untouched.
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
  'use strict';
  function prN(log) { return window.MC_LOG && MC_LOG.prLifts ? MC_LOG.prLifts(log) : log.prs || 0; }
  // The same name History gives it.
  function titleOf(log) {
    var L = window.MC_LOG;
    return (L && L.splitTitle && L.splitTitle(log)) || log.workoutName || 'Workout';
  }

  var host = document.getElementById('calendarCard');
  if (!host) return;

  var DAILY_KEY = 'mc_daily_v1';
  var WD = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'];

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // local YYYY-MM-DD for a Date (history is keyed in local time elsewhere)
  function keyOf(d) {
    return d.getFullYear() + '-' +
      String(d.getMonth() + 1).padStart(2, '0') + '-' +
      String(d.getDate()).padStart(2, '0');
  }

  // FIX-04 (audit L-03): one shared, TOTAL reader. The local copy this
  // replaced caught malformed text and nothing else, so valid JSON of the
  // wrong shape threw straight through it. See mc-log-read.js.
  function finishedLogs() {
    // typeof-guarded: mc-maxout.js and this file's siblings are require()'d
    // from tools/ in Node, where a bare `window` is a ReferenceError.
    // R7 / D-39: the archive too, so lifetime totals and past months
    // still count workouts older than the log's newest 200.
    var L = typeof window !== 'undefined' ? window.MC_LOG : null;
    if (L && L.readAllWorkouts) return L.readAllWorkouts();
    return (L && L.readWorkoutLog) ? L.readWorkoutLog() : [];
  }
  function liveSessions() {
    try {
      var o = JSON.parse(localStorage.getItem(DAILY_KEY) || '{}') || {};
      return Object.keys(o).map(function (k) { return o[k]; });
    } catch (e) { return []; }
  }

  // Build { 'YYYY-MM-DD': { finished:[...], live:[...] } } from both sources.
  function indexHistory() {
    var byDay = {};
    function bucket(key) { return (byDay[key] = byDay[key] || { finished: [], live: [] }); }
    finishedLogs().forEach(function (e) {
      if (!e || !e.date) return;
      var d = new Date(e.date);
      if (isNaN(d)) return;
      bucket(keyOf(d)).finished.push(e);
    });
    liveSessions().forEach(function (e) {
      if (!e || !e.date) return;
      bucket(e.date).live.push(e);   // mc_daily_v1 already stores local YYYY-MM-DD
    });
    var sets = (window.MC_LOG && MC_LOG.setDays) ? MC_LOG.setDays() : {};
    Object.keys(sets).forEach(function (d) {
      var b = bucket(d);
      if (!b.finished.length && !b.live.length) b.live.push({ program: 'Sets logged', doneSets: sets[d] });
    });
    return byDay;
  }

  // ── state ──
  var byDay = indexHistory();
  var today = new Date();
  var todayKey = keyOf(today);
  var viewY = today.getFullYear();
  var viewM = today.getMonth();
  var selKey = todayKey;
  var CAL_COLLAPSED_KEY = 'mc_cal_collapsed';
  var collapsed = localStorage.getItem(CAL_COLLAPSED_KEY) !== '0';

  function setMonth(y, m) {
    // normalize overflow (m === 12 → next year, m === -1 → prev year)
    var d = new Date(y, m, 1);
    viewY = d.getFullYear();
    viewM = d.getMonth();
    render();
  }

  // command-center-roadmap.md PR 3: a finished day is shaded by its working
  // sets, against the busiest day in the 90 days to today, in four steps.
  // Relative rather than fixed so a lighter program still reads as a range.
  function daySets(rec) {
    return rec ? rec.finished.reduce(function (t, e) { return t + setsOf(e).length; }, 0) : 0;
  }
  var HEAT_DAYS = 90;
  function heatScale() {
    var from = keyOf(new Date(today.getFullYear(), today.getMonth(), today.getDate() - HEAT_DAYS));
    var max = 0;
    Object.keys(byDay).forEach(function (k) {
      if (k < from || k > todayKey) return;
      max = Math.max(max, daySets(byDay[k]));
    });
    return max || 1;
  }
  function heatLevel(sets, scale) {
    if (!sets) return 1;
    return Math.max(1, Math.min(4, Math.ceil(sets / scale * 4)));
  }

  // ── render ──
  function render() {
    byDay = indexHistory();
    var scale = heatScale();

    var first = new Date(viewY, viewM, 1);
    var lead = (first.getDay() + 6) % 7;            // Mon=0 offset of the 1st
    var daysIn = new Date(viewY, viewM + 1, 0).getDate();

    var cells = '';
    for (var i = 0; i < lead; i++) cells += '<div class="cal-cell cal-blank"></div>';
    for (var day = 1; day <= daysIn; day++) {
      var key = viewY + '-' + String(viewM + 1).padStart(2, '0') + '-' + String(day).padStart(2, '0');
      var rec = byDay[key];
      var done = !!(rec && rec.finished.length);
      var live = !!(rec && !rec.finished.length && rec.live.length);
      var future = key > todayKey;
      var cls = 'cal-cell cal-day';
      if (done) cls += ' cal-done';
      else if (live) cls += ' cal-live';
      if (key === todayKey) cls += ' cal-today';
      if (key === selKey) cls += ' cal-sel';
      if (future) cls += ' cal-future';
      var ds = done ? daySets(rec) : 0;
      cells += '<button class="' + cls + '" data-key="' + key + '" ' +
        'aria-label="' + esc(MONTHS[viewM] + ' ' + day) + (done ? ', workout completed, ' + ds + (ds === 1 ? ' set' : ' sets') : '') + '">' +
        '<span class="cal-num">' + day + '</span>' +
        (done ? '<span class="cal-heat cal-h' + heatLevel(ds, scale) + '"></span>' : '') +
        (live ? '<span class="cal-dot"></span>' : '') +
        '</button>';
    }

    var chevron = collapsed ? '▸' : '▾';
    var head =
      // UX review #1: a real control (role, focus, Enter/Space, 48px), not a
      // clickable div that only a pointer could reach.
      '<div class="sec-header cal-toggle-header" style="margin-bottom:0;cursor:pointer;min-height:48px;" id="calToggleHeader" role="button" tabindex="0" aria-controls="calendarCard" aria-label="Training calendar, ' + (collapsed ? 'collapsed' : 'expanded') + '" aria-expanded="' + (!collapsed) + '">' +
        '<div class="sec-title">History <span class="cal-chevron">' + chevron + '</span></div>' +
        '<a class="sec-link" href="workout-logs.html" style="text-decoration:none;" onclick="event.stopPropagation()">All logs →</a>' +
      '</div>';

    var nav =
      '<div class="cal-monthbar">' +
        '<button class="cal-nav" data-step="-1" aria-label="Previous month">‹</button>' +
        '<button class="cal-month" id="calMonthLbl">' + esc(MONTHS[viewM]) + ' ' + viewY + '</button>' +
        '<button class="cal-nav" data-step="1" aria-label="Next month">›</button>' +
      '</div>';

    var dow = '<div class="cal-dow">' +
      WD.map(function (w) { return '<div>' + w[0] + '</div>'; }).join('') + '</div>';

    var bodyHtml = collapsed ? '' :
      '<div class="cal-card">' +
        nav +
        dow +
        '<div class="cal-grid">' + cells + '</div>' +
        '<div class="cal-legend">' +
          '<span class="cal-lg">Fewer sets <i class="cal-lg-heat cal-h1"></i><i class="cal-lg-heat cal-h2"></i>' +
            '<i class="cal-lg-heat cal-h3"></i><i class="cal-lg-heat cal-h4"></i> More</span>' +
          '<span class="cal-lg"><i class="cal-lg-dot"></i>Not finished</span>' +
        '</div>' +
        '<div class="cal-detail" id="calDetail"></div>' +
      '</div>';

    host.innerHTML = head + bodyHtml;

    // wire header toggle
    var toggleHeader = host.querySelector('#calToggleHeader');
    if (toggleHeader) {
      toggleHeader.onclick = function () { toggle(); };
      toggleHeader.onkeydown = function (e) {
        if (e.target !== toggleHeader) return;
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); }
      };
    }

    // wire interactions (only when expanded)
    host.querySelectorAll('.cal-nav').forEach(function (b) {
      b.onclick = function () { setMonth(viewY, viewM + parseInt(b.getAttribute('data-step'), 10)); };
    });
    var lbl = host.querySelector('#calMonthLbl');
    if (lbl) lbl.onclick = jumpToToday;
    host.querySelectorAll('.cal-day').forEach(function (b) {
      b.onclick = function () { selKey = b.getAttribute('data-key'); render(); };
    });

    if (!collapsed) renderDetail();
    injectCss();
  }

  function jumpToToday() {
    selKey = todayKey;
    setMonth(today.getFullYear(), today.getMonth());
  }

  function toggle() {
    collapsed = !collapsed;
    localStorage.setItem(CAL_COLLAPSED_KEY, collapsed ? '1' : '0');
    render();
    if (!collapsed) {
      try { host.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (e) {}
    }
  }

  function prettyKey(key) {
    var p = key.split('-');
    var d = new Date(+p[0], +p[1] - 1, +p[2]);
    return d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
  }

  function renderDetail() {
    var box = host.querySelector('#calDetail');
    if (!box) return;
    var rec = byDay[selKey];
    var html = '<div class="cal-detail-date">' + esc(prettyKey(selKey)) +
      (selKey === todayKey ? ' <span class="cal-detail-today">Today</span>' : '') + '</div>';

    var hasFinished = rec && rec.finished.length;
    var hasLive = rec && rec.live.length;

    if (!hasFinished && !hasLive) {
      html += '<div class="cal-empty">' +
        (selKey > todayKey ? 'Nothing scheduled yet.' : 'No workout logged this day.') +
        '</div>';
      box.innerHTML = html;
      return;
    }

    if (hasFinished) {
      rec.finished.forEach(function (log) {
        var sets = setsOf(log).length;
        // A day opens its workout: each finished one links to its read-only page.
        var tag = log.id ? 'a' : 'div';
        html +=
          '<' + tag + ' class="cal-log"' + (log.id ? ' href="workout-detail.html?id=' + encodeURIComponent(log.id) + '"' : '') + '>' +
            '<div class="cal-log-head">' +
              '<span class="cal-log-name">' + esc(titleOf(log)) + (log.id ? ' ›' : '') + '</span>' +
              (log.time ? '<span class="cal-log-time">' + esc(log.time) + '</span>' : '') +
            '</div>' +
            '<div class="cal-log-tags">' +
              '<span class="cal-tag">' + sets + ' set' + (sets === 1 ? '' : 's') + '</span>' +
              (log.duration ? '<span class="cal-tag">⏱ ' + esc(log.duration) + '</span>' : '') +
              (prN(log) ? '<span class="cal-tag gold">🏆 ' + prN(log) + ' PR' + (prN(log) > 1 ? 's' : '') + '</span>' : '') +
            '</div>' +
          '</' + tag + '>';
      });
    }

    if (hasLive) {
      rec.live.forEach(function (e) {
        html +=
          '<div class="cal-log cal-log-live">' +
            '<div class="cal-log-head">' +
              '<span class="cal-log-name">' + esc(e.program || e.pid || 'Session') + '</span>' +
              '<span class="cal-log-time cal-live-badge">' + (selKey === todayKey ? 'In progress' : 'Not finished') + '</span>' +
            '</div>' +
            '<div class="cal-log-tags">' +
              '<span class="cal-tag">' + (e.doneSets || 0) + ' set' + (e.doneSets === 1 ? '' : 's') + '</span>' +
              (e.pct == null ? '' : '<span class="cal-tag gold">' + e.pct + '% complete</span>') +
            '</div>' +
          '</div>';
      });
    }

    box.innerHTML = html;
  }

  // ── self-contained styles (mirrors mc-recap.js) ──
  function injectCss() {
    if (document.getElementById('mcCalCss')) return;
    var st = document.createElement('style');
    st.id = 'mcCalCss';
    st.textContent =
      '#calendarCard{display:block;}' +
      '.cal-toggle-header{-webkit-tap-highlight-color:transparent;user-select:none;}' +
      '.cal-chevron{font-size:var(--fs-md,14px);color:var(--muted2,#8a8377);margin-left:6px;transition:transform 0.2s;}' +
      '.cal-card{margin:0 18px 28px;background:var(--card-bg,#0f0f0f);border:1px solid rgba(255,255,255,0.07);border-radius:16px;padding:14px 14px 16px;}' +
      '.cal-monthbar{display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;}' +
      '.cal-nav{width:48px;height:48px;border-radius:10px;background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.08);color:var(--gold,#d4af37);font-size:var(--fs-2xl,18px);font-weight:900;cursor:pointer;line-height:1;-webkit-tap-highlight-color:transparent;}' +
      '.cal-nav:active{background:rgba(255,255,255,0.1);}' +
      '.cal-month{flex:1;text-align:center;background:none;border:none;color:var(--text,#fff);font-size:var(--fs-lg,15px);font-weight:900;letter-spacing:-0.01em;cursor:pointer;font-family:inherit;}' +
      '.cal-dow{display:grid;grid-template-columns:repeat(7,1fr);gap:4px;margin-bottom:4px;}' +
      '.cal-dow div{text-align:center;font-size:var(--fs-3xs,10px);font-weight:800;letter-spacing:0.04em;color:#8a8377;}' +
      '.cal-grid{display:grid;grid-template-columns:repeat(7,1fr);gap:4px;}' +
      '.cal-cell{aspect-ratio:1/1;border-radius:9px;}' +
      '.cal-blank{background:transparent;}' +
      '.cal-day{position:relative;display:flex;align-items:center;justify-content:center;background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.06);color:#d9d3c8;font-family:inherit;font-size:var(--fs-sm,13px);font-weight:700;cursor:pointer;padding:0;-webkit-tap-highlight-color:transparent;overflow:hidden;}' +
      '.cal-day:active{transform:scale(0.94);}' +
      '.cal-num{position:relative;z-index:1;}' +
      '.cal-future{opacity:0.4;}' +
      // green diagonal slashes for completed days
      '.cal-done{border-color:rgba(52,211,153,0.55);}' +
      '.cal-heat{position:absolute;left:0;right:0;bottom:0;height:6px;z-index:0;}' +
      '.cal-h1{background:rgba(52,211,153,0.3);}.cal-h2{background:rgba(52,211,153,0.55);}' +
      '.cal-h3{background:rgba(52,211,153,0.8);}.cal-h4{background:#34d399;}' +
      '.cal-dot{position:absolute;bottom:4px;left:50%;transform:translateX(-50%);width:5px;height:5px;border-radius:50%;background:#34d399;z-index:1;}' +
      '.cal-today{box-shadow:inset 0 0 0 1.5px var(--gold,#d4af37);color:var(--gold,#d4af37);}' +
      '.cal-sel{outline:2px solid var(--gold,#d4af37);outline-offset:1px;}' +
      '.cal-sel .cal-num{color:#fff;}' +
      '.cal-legend{display:flex;flex-wrap:wrap;gap:8px 16px;justify-content:center;margin-top:12px;}' +
      '.cal-lg{display:flex;align-items:center;gap:6px;font-size:var(--fs-sm,13px);font-weight:700;color:#a8a196;}' +
      '.cal-lg-heat{display:inline-block;width:12px;height:12px;border-radius:3px;margin:0 1px;vertical-align:middle;}' +
      '.cal-lg-dot{width:7px;height:7px;border-radius:50%;background:#34d399;margin:0 3px;}' +
      '.cal-detail{margin-top:14px;border-top:1px solid rgba(255,255,255,0.07);padding-top:12px;}' +
      '.cal-detail-date{font-size:var(--fs-sm,13px);font-weight:900;color:var(--text,#ede7d9);margin-bottom:10px;display:flex;align-items:center;gap:8px;}' +
      '.cal-detail-today{font-size:var(--fs-sm,13px);font-weight:900;letter-spacing:0.08em;color:#000;background:var(--gold,#d4af37);border-radius:5px;padding:2px 6px;}' +
      '.cal-empty{font-size:var(--fs-sm,13px);font-weight:600;color:#8a8377;padding:8px 0 4px;}' +
      'a.cal-log{display:block;text-decoration:none;color:inherit;min-height:48px;-webkit-tap-highlight-color:transparent;}' +
      '.cal-log{background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.06);border-left:3px solid #34d399;border-radius:10px;padding:10px 12px;margin-bottom:8px;}' +
      '.cal-log-live{border-left-color:#fbbf24;}' +
      '.cal-log-head{display:flex;align-items:baseline;justify-content:space-between;gap:8px;margin-bottom:6px;}' +
      '.cal-log-name{font-size:var(--fs-sm,13px);font-weight:800;color:#ede7d9;line-height:1.3;}' +
      '.cal-log-time{font-size:var(--fs-sm,13px);font-weight:600;color:#8a8377;white-space:nowrap;flex-shrink:0;}' +
      '.cal-live-badge{color:#fbbf24;font-weight:800;}' +
      '.cal-log-tags{display:flex;gap:6px;flex-wrap:wrap;}' +
      '.cal-tag{font-size:var(--fs-sm,13px);font-weight:800;padding:3px 8px;border-radius:6px;background:rgba(255,255,255,0.05);color:#a8a196;border:1px solid rgba(255,255,255,0.07);letter-spacing:0.03em;}' +
      '.cal-tag.gold{background:rgba(212,175,55,0.12);color:var(--gold,#d4af37);border-color:rgba(212,175,55,0.25);}' +
      // Sand: every ink above was picked for the dark card.
      'html[data-theme="light"] :is(.cal-day,.cal-sel .cal-num,.cal-log-name){color:#1c1a17;}' +
      'html[data-theme="light"] .cal-day{background:rgba(28,26,23,0.04);border-color:rgba(28,26,23,0.08);}' +
      'html[data-theme="light"] .cal-done{border-color:rgba(52,211,153,0.9);}' +
      'html[data-theme="light"] :is(.cal-dow div,.cal-lg,.cal-empty,.cal-log-time,.cal-tag){color:#6b6459;}' +
      'html[data-theme="light"] .cal-log{background:rgba(28,26,23,0.03);border-color:rgba(28,26,23,0.08);}' +
      'html[data-theme="light"] .cal-live-badge{color:#92400e;}' +
      'html[data-theme="light"] .cal-tag.gold{color:#7a6214;}' +
      'html[data-theme="light"] .cal-detail-today{color:#fff;}';
    document.head.appendChild(st);
  }

  // expose hooks so the topbar 📅 can toggle/focus the calendar
  window.MCCalendar = {
    toggle: function () { toggle(); },
    focus: function () {
      if (collapsed) { collapsed = false; localStorage.setItem(CAL_COLLAPSED_KEY, '0'); render(); }
      jumpToToday();
      try { host.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (e) {}
    }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', render);
  else render();
})();
