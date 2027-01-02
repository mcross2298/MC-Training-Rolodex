/* ==========================================================================
   mc-program-tabs.js — the program landing's Overview | Program list tabs
   --------------------------------------------------------------------------
   program-flow-roadmap.md, phase F1. A cat-*.html page is the program LANDING
   (F0 moved the day-by-day module off it and onto dashboard.html), so this is
   where a program's identity content lives: what it is, who it is for, how the
   week is shaped, and the list of workouts you can tap into.

   Built as a fourth view state on pages that already have three
   (#view-dashboard / #view-split / #view-workout) — no new page, no new
   architecture, and the drill-in below reuses #view-split's own mechanism
   rather than inventing a second one.

   ADAPTIVE, because `splits` in mc-pm-data.js means three different things
   (roadmap decision 6). A program's "splits" are either its days directly, or
   phases that are really days in sequence, or true splits that hold days of
   their own — and within that last shape the depth still varies. (The
   program-by-program breakdown lives in program-flow-roadmap.md, which is
   scratch-listed; naming licensed ids here would ship them into the public
   build, which is exactly what tools/build-market.py --check is for.) So the
   caller hands over `groups`, and this file decides how many levels to render:

     one group   -> its days, directly. No drill-in, no back button.
     many groups -> the group rows first; tapping one shows a slim context
                    header (decision 7) above that group's days.

   The ROW COMPONENT IS IDENTICAL at both levels on purpose — a group row and
   a day row differ only in what their meta line says — so the list reads as
   one control rather than as two screens.

   A PURE RENDERER over mc-program-progress.js, same contract as
   mc-day-hero.js: the caller supplies the record and the definition, this
   file owns no state beyond which group is open. Completion ticks and the
   `Day N` numbering both come from the record, so a reordered week renumbers
   itself with no work here.

   REORDER is not reimplemented. mc-program-menu.js already owns a keyboard-
   operable ▲/▼ reorder sheet backed by MC_PROGRAM_PROGRESS.reorderWeek(); the
   affordance on the list opens that. One implementation, per the repo's
   single-implementation rule.

   Usage:
     MC_PROGRAM_TABS.mount(el, {
       progId, accent, def,          // def = the block definition (weeks/perWeek/rest/order)
       rec,                          // optional; re-read from the store when absent
       week,                         // week whose order/completion the list reflects (default: current)
       forWho,                       // "Who this is for" copy (mc-pm-data.js `forWho`)
       desc,                         // one-line program pitch
       guide: { href, label },       // <id>-instructions.html entry point
       groups: [ { id, name, desc, meta, icon, days:[dayId,...] } ],
       dayMeta: fn(dayId) -> { title, icon, tags[], ex, sets, min },
       pickWeek,                     // true: ‹ Week 2 of 6 › steps through the block
       onOpen: fn(dayId, week),      // tap a day row
       onLog:  fn(dayId, logId)      // tap a completed day row's log
     })
   ========================================================================== */
(function () {
  'use strict';
  if (window.MC_PROGRAM_TABS) return;

  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function hexToRgb(hex) {
    var h = String(hex || '#c9505a').replace('#', '');
    if (h.length === 3) h = h.split('').map(function (c) { return c + c; }).join('');
    var r = parseInt(h.substring(0, 2), 16), g = parseInt(h.substring(2, 4), 16), b = parseInt(h.substring(4, 6), 16);
    if (!isFinite(r) || !isFinite(g) || !isFinite(b)) return '201,80,90';
    return r + ',' + g + ',' + b;
  }

  // A program's accent is tuned to sit on a near-black ground. Used as TEXT on
  // the cream light theme it fails badly — the contrast ratchet caught two
  // programs at 1.77:1 and 1.87:1 against a 3:1 floor. So derive a darkened
  // variant for light-mode text rather than reusing the brand hue: same colour
  // family, enough luminance contrast to read. Computed per program, so a new
  // program needs no hand-tuned entry and cannot be forgotten.
  var LIGHT_BG = { r: 245, g: 242, b: 236 };   // the sand theme's page ground

  function relLum(c) {
    function f(v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }
    return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
  }
  function ratio(a, b) {
    var l1 = relLum(a), l2 = relLum(b);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  }
  function inkFor(hex, target) {
    var parts = hexToRgb(hex).split(',');
    var c = { r: +parts[0], g: +parts[1], b: +parts[2] };
    var want = target || 4.5;
    // Step toward black in 5% increments until the ratio clears the target.
    for (var i = 0; i <= 20; i++) {
      var k = 1 - i * 0.05;
      var t = { r: Math.round(c.r * k), g: Math.round(c.g * k), b: Math.round(c.b * k) };
      if (ratio(t, LIGHT_BG) >= want) {
        return 'rgb(' + t.r + ',' + t.g + ',' + t.b + ')';
      }
    }
    return '#1c1a17';
  }

  // The warm graphite night look lifts the card to #2d2a25 at its lightest, and
  // a program colour that clears AA on true black can fall under it there
  // (cat-strength's rose, 3.88:1). Step toward white until it clears 4.5:1.
  var NIGHT_CARD = { r: 45, g: 42, b: 37 };
  function nightFor(hex) {
    var parts = hexToRgb(hex).split(',');
    var c = { r: +parts[0], g: +parts[1], b: +parts[2] };
    for (var i = 0; i <= 20; i++) {
      var k = i * 0.05;
      var t = { r: Math.round(c.r + (255 - c.r) * k), g: Math.round(c.g + (255 - c.g) * k), b: Math.round(c.b + (255 - c.b) * k) };
      if (ratio(t, NIGHT_CARD) >= 4.5) return 'rgb(' + t.r + ',' + t.g + ',' + t.b + ')';
    }
    return '#f5f2ec';
  }

  // ---- the list model ------------------------------------------------------
  // Split out from rendering so tools/test-mc-program-tabs.js can assert the
  // adaptive decisions (how many levels, which day numbers, what is ticked)
  // without a DOM. Everything the two panels draw comes from here.

  function groupsOf(cfg) {
    var g = (cfg && cfg.groups) || [];
    return g.filter(function (x) { return x && x.days && x.days.length; });
  }

  // Does this program have a split layer worth drilling into? One group is a
  // program whose "splits" are its days (ss, pump) — showing a single row that
  // opens a list is a level of nothing, so it is skipped.
  function hasDrillIn(cfg) {
    return groupsOf(cfg).length > 1;
  }

  // `Day N` for a day row. The record is the authority: a day's number is its
  // continuous position in the block, so the same workout is Day 2 in week 1
  // and Day 9 in week 2, and a reordered week renumbers with no work here.
  // A day the record does not schedule (a group holding extra workouts, which
  // is normal for a collection program) gets no number rather than a wrong one.
  function dayNumber(rec, week, dayId, P) {
    if (!rec || !P) return null;
    return P.dayFor(rec, week, dayId);
  }

  function dayRow(cfg, rec, week, dayId, P) {
    var meta = (cfg.dayMeta && cfg.dayMeta(dayId)) || {};
    var day = dayNumber(rec, week, dayId, P);
    var info = (day && P) ? P.dayInfoFrom(rec, day) : null;
    var bits = [];
    if (day) bits.push('Day ' + day);
    if (meta.min) bits.push(meta.min + ' min');
    else if (meta.ex) bits.push(meta.ex + ' exercises');
    // F6 — pre-existing since F1b, found by driving cat-faint's new list: a
    // page whose dayMeta() authors a `meta` STRING had it silently dropped.
    // All three derived bits come from a schedule record, and the seven
    // programs that never got one (F5: they describe collections, not blocks)
    // therefore rendered every row with a bare title and no subtitle at all —
    // "Split 1 · 5-On 2-Off", "Phase 1 · Weeks 1–5" and the rest, authored on
    // six landings and shown on none. The derived form still wins where it
    // exists, since Day N + duration says more than a static tag.
    if (!bits.length && meta.meta) bits.push(meta.meta);
    return {
      kind: 'day',
      id: dayId,
      name: meta.title || dayId,
      icon: meta.icon || '•',
      meta: bits.join(' · '),
      day: day,
      complete: !!(info && info.complete),
      logId: info ? info.logId : null
    };
  }

  function groupRow(cfg, g) {
    var n = (g.days || []).length;
    return {
      kind: 'group',
      id: g.id,
      name: g.name || g.id,
      icon: g.icon || '▣',
      meta: g.meta || (n + (n === 1 ? ' workout' : ' workouts')),
      day: null,
      complete: false,
      logId: null
    };
  }

  // The whole Program list panel as data: which level we are on, the context
  // header for a drilled-in group, and the rows.
  function listModel(cfg, state) {
    var P = (state && state.P) || window.MC_PROGRAM_PROGRESS;
    var rec = (state && state.rec) || null;
    var week = (state && state.week) || 1;
    var gs = groupsOf(cfg);
    var openId = state && state.openGroup;
    var open = null;
    for (var i = 0; i < gs.length; i++) if (gs[i].id === openId) open = gs[i];

    // Single-group programs render their days with no level above them, so an
    // openGroup that was never selectable must not strand the list.
    if (!hasDrillIn(cfg)) open = gs[0] || null;

    if (!open) {
      return {
        level: 'groups',
        header: null,
        rows: gs.map(function (g) { return groupRow(cfg, g); })
      };
    }
    // Rows follow THE WEEK'S ORDER, not the group's authored order. Driving
    // the reorder sheet showed why: moving a workout down renumbered the rows
    // (Legs became "Day 2") while leaving them in the same visual order, so
    // reordering appeared to do nothing. Days the record does not schedule
    // have no number to sort by and keep their authored position, after the
    // scheduled ones.
    var rows = open.days.map(function (d) { return dayRow(cfg, rec, week, d, P); });
    rows.sort(function (a, b) {
      if (a.day && b.day) return a.day - b.day;
      if (a.day) return -1;
      if (b.day) return 1;
      return 0;
    });
    return {
      level: 'days',
      header: hasDrillIn(cfg)
        ? { name: open.name || open.id, desc: open.desc || '', meta: open.meta || '' }
        : null,
      rows: rows
    };
  }

  // ---- rendering ----------------------------------------------------------
  function section(title, body) {
    return '<section class="mpt-sec"><h2 class="mpt-sec-h">' + escapeHtml(title) + '</h2>' + body + '</section>';
  }

  /* F6 — Overview is an overview again.

     F2's decision 10 rendered the ENTIRE program guide inline here, from the
     generated <id>-instructions.gen.js: 384-838 words of full guide markup on
     top of everything else, which made the tab that exists to introduce the
     program longer than the program list it introduces. The guide goes back to
     being a destination (<id>-instructions.html was a complete authored page
     the whole time), and the embed pipeline is retired with it rather than
     left generating artifacts nobody loads.

     The week strip and equipment chips went with it: the stat row in the hero
     carries the shape of the block now, above the tab bar, so it reads from
     both tabs instead of only this one. What is left is what the owner asked
     for - what the program is, who it is for, and the way in to the guide. */
  function overviewHtml(cfg) {
    var out = '';
    if (cfg.desc) out += '<p class="mpt-lede">' + escapeHtml(cfg.desc) + '</p>';
    if (cfg.forWho) {
      out += section('Who this is for', '<p class="mpt-body">' + escapeHtml(cfg.forWho) + '</p>');
    }

    var links = '';
    if (cfg.guide && cfg.guide.href) {
      links += '<a class="mpt-link" href="' + escapeHtml(cfg.guide.href) + '">' +
        '<span class="mpt-link-ico">\u{1F4CB}</span>' +
        '<span class="mpt-link-t">' + escapeHtml(cfg.guide.label || 'Program guide') + '</span>' +
        '<span class="mpt-link-arrow" aria-hidden="true">\u2192</span></a>';
    }
    links += '<a class="mpt-link" href="program-guide.html">' +
      '<span class="mpt-link-ico">\u{1F4DA}</span>' +
      '<span class="mpt-link-t">All program guides</span>' +
      '<span class="mpt-link-arrow" aria-hidden="true">\u2192</span></a>';
    out += section('Learn the program', links);
    return out;
  }

  function rowHtml(r) {
    // The tick only exists once a day is banked. An always-present empty
    // circle reads as an unchecked checkbox, and tapping a row opens the
    // workout — it does not check anything.
    var tick = (r.kind === 'day' && r.complete)
      ? '<span class="mpt-row-tick is-done" aria-hidden="true">✓</span>' : '';
    var attrs = r.kind === 'day'
      ? ' data-mpt-day="' + escapeHtml(r.id) + '"'
      : ' data-mpt-group="' + escapeHtml(r.id) + '"';
    var label = r.name + (r.meta ? ', ' + r.meta : '') + (r.complete ? ', completed' : '');
    return '<button type="button" class="mpt-row' + (r.complete ? ' is-done' : '') + '"' + attrs +
      ' aria-label="' + escapeHtml(label) + '">' +
      '<span class="mpt-row-art" aria-hidden="true">' + escapeHtml(r.icon) + '</span>' +
      '<span class="mpt-row-body">' +
        '<span class="mpt-row-n">' + escapeHtml(r.name) + '</span>' +
        (r.meta ? '<span class="mpt-row-m">' + escapeHtml(r.meta) + '</span>' : '') +
      '</span>' + tick +
      '<span class="mpt-row-arrow" aria-hidden="true">›</span></button>';
  }

  function weekStep(by, off) {
    return '<button type="button" class="mpt-wk" data-mpt-act="week" data-by="' + by + '" aria-label="' +
      (by < 0 ? 'Previous' : 'Next') + ' week"' + (off ? ' disabled' : '') + '>' + (by < 0 ? '‹' : '›') + '</button>';
  }
  function listHtml(cfg, model, week, canReorder, weeks) {
    var out = '';
    if (model.header) {
      out += '<div class="mpt-ctx">' +
        '<button type="button" class="mpt-back" data-mpt-act="back">← All splits</button>' +
        '<div class="mpt-ctx-t">' + escapeHtml(model.header.name) + '</div>' +
        (model.header.meta ? '<div class="mpt-ctx-m">' + escapeHtml(model.header.meta) + '</div>' : '') +
        (model.header.desc ? '<p class="mpt-ctx-d">' + escapeHtml(model.header.desc) + '</p>' : '') +
        '</div>';
    }
    if (model.level === 'days' && canReorder) {
      out += '<div class="mpt-listbar">' +
        (cfg.pickWeek && weeks > 1
          ? weekStep(-1, week <= 1) + '<span class="mpt-listbar-t" aria-live="polite">Week ' + week + ' of ' + weeks + '</span>' + weekStep(1, week >= weeks)
          : '<span class="mpt-listbar-t">Week ' + week + '</span>') +
        '<button type="button" class="mpt-reorder" data-mpt-act="reorder">Reorder days</button>' +
        '</div>';
    }
    if (!model.rows.length) {
      out += '<p class="mpt-body">No workouts to show yet.</p>';
    } else {
      out += '<div class="mpt-rows">' + model.rows.map(rowHtml).join('') + '</div>';
    }
    return out;
  }

  // `list:false` renders Overview alone, with no tab bar at all — for a
  // program whose landing has exactly one destination (F1b decision). A tab
  // strip over a Program list holding a single row is a level of nothing, the
  // same reasoning that skips drill-in for a single group.
  function shellHtml(cfg) {
    var tab = function (key, label, sel) {
      return '<button type="button" role="tab" class="mpt-tab' + (sel ? ' is-on' : '') + '"' +
        ' id="mpt-t-' + key + '" aria-controls="mpt-p-' + key + '"' +
        ' aria-selected="' + (sel ? 'true' : 'false') + '" data-mpt-tab="' + key + '">' +
        escapeHtml(label) + '</button>';
    };
    var head = cfg.list === false ? '' :
      '<div class="mpt-tabs" role="tablist" aria-label="Program sections">' +
        tab('overview', 'Overview', true) + tab('list', 'Program list', false) +
      '</div>';
    var listPanel = cfg.list === false ? '' :
      '<div class="mpt-panel is-hidden" id="mpt-p-list" role="tabpanel" aria-labelledby="mpt-t-list"></div>';
    return '<div class="mpt' + (cfg.list === false ? ' mpt-solo' : '') +
      '" style="--mpt-accent:' + escapeHtml(cfg.accent || '#c9505a') +
      ';--mpt-accent-rgb:' + hexToRgb(cfg.accent) +
      ';--mpt-accent-ink:' + inkFor(cfg.accent) +
      ';--mpt-accent-night:' + nightFor(cfg.accent || '#c9505a') + ';">' +
      head +
      '<div class="mpt-panel" id="mpt-p-overview" role="tabpanel"' +
        (cfg.list === false ? '' : ' aria-labelledby="mpt-t-overview"') + '></div>' +
      listPanel +
      '</div>';
  }

  // ---- mount --------------------------------------------------------------
  function mount(el, cfg) {
    if (!el || !cfg) return null;
    var P = window.MC_PROGRAM_PROGRESS;
    // No `def` means the program has no schedule record (only `ss` has one
    // until F5, and a collection like a five-split library never will). Build
    // NO record in that case rather than letting normalize() invent defaults:
    // a fabricated 7-day / 2-rest week would render as this program's real
    // schedule, which is the same "invented pattern" that got the full hero
    // variant retired in F1a. Everything downstream already degrades cleanly —
    // no week strip, no day numbers, no ticks, no reorder.
    var state = {
      P: P,
      rec: cfg.rec || ((P && cfg.def) ? P.get(cfg.progId, cfg.def) : null),
      week: cfg.week || 1,
      openGroup: null,
      tab: 'overview'
    };
    if (P && state.rec && !cfg.week) state.week = P.weekOf(state.rec, P.currentDayFrom(state.rec));

    el.innerHTML = shellHtml(cfg);
    var root = el.querySelector('.mpt');
    var pOverview = el.querySelector('#mpt-p-overview');
    var pList = el.querySelector('#mpt-p-list');

    function drawOverview() {
      pOverview.innerHTML = overviewHtml(cfg);
    }
    function drawList() {
      if (!pList) return;
      var model = listModel(cfg, state);
      // Reorder edits one week's order, which only means anything when the
      // record actually schedules these days.
      var canReorder = !!(P && state.rec && model.level === 'days' &&
        model.rows.some(function (r) { return r.day; }));
      pList.innerHTML = listHtml(cfg, model, state.week, canReorder, (state.rec && state.rec.weeks) || (cfg.def && cfg.def.weeks));
    }
    function showTab(key) {
      if (!pList) return;                       // Overview-only: nothing to switch
      state.tab = key;
      Array.prototype.forEach.call(root.querySelectorAll('.mpt-tab'), function (b) {
        var on = b.getAttribute('data-mpt-tab') === key;
        b.classList.toggle('is-on', on);
        b.setAttribute('aria-selected', on ? 'true' : 'false');
      });
      pOverview.classList.toggle('is-hidden', key !== 'overview');
      pList.classList.toggle('is-hidden', key !== 'list');
    }

    // One delegated listener on the component root. `data-mpt-*` rather than
    // the `data-act` the D0-D3 drawer first used: mc-card-actions.js keeps its
    // own sheet hidden in the same document with the same values, and a
    // document-wide query opened the wrong one.
    root.addEventListener('click', function (ev) {
      var t = ev.target;
      if (!t || !t.closest) return;
      var tab = t.closest('[data-mpt-tab]');
      if (tab) { showTab(tab.getAttribute('data-mpt-tab')); return; }
      var act = t.closest('[data-mpt-act]');
      if (act) {
        var a = act.getAttribute('data-mpt-act');
        if (a === 'back') { state.openGroup = null; drawList(); }
        else if (a === 'reorder') { openReorder(); }
        else if (a === 'week') {
          var by = +act.getAttribute('data-by');
          state.week += by;
          drawList();
          var again = pList.querySelector('.mpt-wk[data-by="' + by + '"]:not([disabled])') || pList.querySelector('.mpt-wk:not([disabled])');
          if (again) again.focus({ preventScroll: true });
        }
        return;
      }
      var grp = t.closest('[data-mpt-group]');
      if (grp) { state.openGroup = grp.getAttribute('data-mpt-group'); drawList(); return; }
      var day = t.closest('[data-mpt-day]');
      if (day) {
        var id = day.getAttribute('data-mpt-day');
        var row = null, model = listModel(cfg, state);
        for (var i = 0; i < model.rows.length; i++) if (model.rows[i].id === id) row = model.rows[i];
        if (row && row.complete && row.logId && cfg.onLog) cfg.onLog(id, row.logId);
        else if (cfg.onOpen) cfg.onOpen(id, state.week);
      }
    });

    // mc-program-menu.js owns the reorder sheet; `view` opens straight into it
    // rather than making the athlete walk the six-item root menu to reach the
    // control they just tapped. Its onChange takes no argument and mutates its
    // own cfg.rec, so the record is re-read from the store here.
    function openReorder() {
      var M = window.MC_PROGRAM_MENU;
      if (!M || !P || !state.rec) return;
      M.open({
        progId: cfg.progId, def: cfg.def, rec: state.rec, week: state.week,
        accent: cfg.accent, programName: cfg.programName || '',
        dayMeta: cfg.dayMeta,
        view: 'reorder',
        onNavigate: cfg.onNavigate,
        onChange: function () { refresh(); }
      });
    }

    function refresh(next) {
      if (next && next.rec) state.rec = next.rec;
      else if (P) state.rec = P.get(cfg.progId, cfg.def);
      if (next && next.week) state.week = next.week;
      drawOverview();
      drawList();
    }

    drawOverview();
    drawList();
    showTab('overview');
    restoreView();

    // ── where the athlete was (flagship readiness R6) ──────────────────────
    // Back from a workout used to land on Overview at the top of the page,
    // so the list they had scrolled through was lost every time. The tab,
    // the open group and the scroll position are kept for this browsing
    // session and restored on Back / reload only: a fresh visit from a link
    // still opens on Overview, the way a landing should.
    function viewKey() { return location.pathname.split('/').pop() || 'index.html'; }
    function readViews() {
      try { var v = JSON.parse(sessionStorage.getItem(VIEW_KEY) || '{}'); return (v && typeof v === 'object') ? v : {}; }
      catch (e) { return {}; }
    }
    function saveView() {
      try {
        var all = readViews();
        all[viewKey()] = { tab: state.tab, group: state.openGroup, week: cfg.pickWeek && state.week, y: Math.round(window.scrollY || 0) };
        sessionStorage.setItem(VIEW_KEY, JSON.stringify(all));
      } catch (e) {}
    }
    function restoreView() {
      var nav = null;
      try { nav = performance.getEntriesByType('navigation')[0]; } catch (e) {}
      if (!nav || (nav.type !== 'back_forward' && nav.type !== 'reload')) return;
      var v = readViews()[viewKey()];
      if (!v) return;
      if (cfg.pickWeek && v.week && pList) { state.week = v.week; drawList(); }
      if (v.group && pList) { state.openGroup = v.group; drawList(); }
      if (v.tab === 'list' && pList) showTab('list');
      if (v.y > 0) {
        try { history.scrollRestoration = 'manual'; } catch (e) {}
        requestAnimationFrame(function () { window.scrollTo(0, v.y); });
      }
    }
    var saveT = null;
    window.addEventListener('scroll', function () { clearTimeout(saveT); saveT = setTimeout(saveView, 200); }, { passive: true });
    window.addEventListener('pagehide', saveView);
    root.addEventListener('click', function () { setTimeout(saveView, 0); });

    return { refresh: refresh, showTab: showTab, model: function () { return listModel(cfg, state); } };
  }
  var VIEW_KEY = 'mc_ui_landing_v1';

  window.MC_PROGRAM_TABS = {
    mount: mount,
    listModel: listModel,
    hasDrillIn: hasDrillIn,
    dayNumber: dayNumber
  };

  // tools/test-mc-program-tabs.js drives this exact source in a vm-sandboxed
  // window (the test-mc-bridge.js technique), so the browser IIFE stays the
  // only runtime path and the test can never drift from what ships.
})();
