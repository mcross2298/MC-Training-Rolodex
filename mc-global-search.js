/* ==========================================================================
   mc-global-search.js — global search overlay (Tier 4 Phase 4)
   --------------------------------------------------------------------------
   Searches across MC_PM_DATA.programs (mc-pm-data.js) and window.EXERCISES
   (exercise-catalog.js) from a single overlay reachable via the dashboard
   topbar's search icon. Token-based substring scoring, same shape as
   mc-macros.js's tokenFilter()/queryTokens() but tuned for this catalog:
   single-token queries ("squat") are the common case here, so — unlike
   mc-macros' short-circuit for length<=1 — a single token still filters.
   Program results link to their own page; exercise results deep-link into
   exercise-library.html?q=<name> (that page reads ?q= to pre-fill its own
   search box — see the _urlQuery read near the bottom of its inline script).

   Seven-area roadmap items 21-23: the athlete's own lifts come first, from
   the workout log (MC_LOG.readAllWorkouts(), read once per open), each with
   its last top set and best weight; conditioning routines
   (conditioning-data.js) are searched too; and the overlay has a Sand theme.
   ========================================================================== */
(function () {
  if (window.MC_GLOBAL_SEARCH) return;

  var MAX_PROGRAMS = 5;
  var MAX_EXERCISES = 15;
  var MAX_LIFTS = 5;
  var MAX_ROUTINES = 5;
  var lifts = null;   // built from the log when the overlay opens

  // name -> { name, last: {w, r}, best }, newest workout first, so the first
  // time a name is seen is its last session. A set with no weight counts for
  // "last" only when that session had no weighted set at all.
  function buildLifts() {
    var byName = {}, out = [];
    var all = [];
    try { all = (window.MC_LOG && MC_LOG.readAllWorkouts) ? MC_LOG.readAllWorkouts() : []; } catch (e) { all = []; }
    all.forEach(function (w) {
      var sets = (window.MC_LOG && MC_LOG.readSets) ? MC_LOG.readSets(w) : (Array.isArray(w && w.sets) ? w.sets : []);
      var top = {};
      sets.forEach(function (st) {
        var nm = st && st.name; if (!nm || typeof nm !== 'string') return;
        var wt = parseFloat(st.weight) || 0, rp = (window.MC_LOG && MC_LOG.repsTop) ? MC_LOG.repsTop(st.reps) : (parseInt(st.reps, 10) || 0);
        if (!top[nm] || wt > top[nm].w) top[nm] = { w: wt, r: rp };
      });
      Object.keys(top).forEach(function (nm) {
        var k = nm.toLowerCase(), t = top[nm];
        if (!byName[k]) { byName[k] = { name: nm, last: t, best: t.w, n: 0 }; out.push(byName[k]); }
        else if (t.w > byName[k].best) byName[k].best = t.w;
        byName[k].n++;
      });
    });
    return out;
  }

  function liftSub(l) {
    var last = l.last.w ? (l.last.w + ' × ' + l.last.r) : (l.last.r ? l.last.r + ' reps' : '');
    return [last ? 'Last ' + last : '', l.best ? 'Best ' + l.best : ''].filter(Boolean).join(' · ');
  }

  function routinesAll() {
    var out = [];
    try {
      var C = (typeof CONDITIONING !== 'undefined') ? CONDITIONING : window.CONDITIONING;
      (C && C.subcategories || []).forEach(function (sc) {
        (sc.routines || []).forEach(function (r) { if (r && r.name && r.href) out.push({ r: r, sc: sc }); });
      });
    } catch (e) {}
    return out;
  }

  function queryTokens(q) { return (q || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean); }

  function score(hay, tokens) {
    return tokens.filter(function (t) { return hay.indexOf(t) >= 0; }).length;
  }

  function threshold(tokens) { return tokens.length >= 4 ? tokens.length : Math.ceil(tokens.length / 2); }

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  }); }

  function search(q) {
    var tokens = queryTokens(q);
    if (!tokens.length) return { lifts: [], programs: [], routines: [], exercises: [] };
    var min = threshold(tokens);

    var mine = [];
    (lifts || []).forEach(function (l) {
      var s = score(l.name.toLowerCase(), tokens);
      if (s >= min) mine.push({ s: s, n: l.n, name: l.name, sub: liftSub(l), href: 'exercise-library.html?q=' + encodeURIComponent(l.name) });
    });
    mine.sort(function (a, b) { return b.s - a.s || b.n - a.n || a.name.localeCompare(b.name); });

    var routines = [];
    routinesAll().forEach(function (x) {
      var r = x.r;
      var hay = ((r.name || '') + ' ' + (r.tag || '') + ' ' + (r.meta || '') + ' ' + (x.sc.name || '') + ' conditioning').toLowerCase();
      var s = score(hay, tokens);
      if (s >= min) routines.push({ s: s, name: r.name, sub: [r.tag, r.meta].filter(Boolean).join(' · '), href: r.href });
    });
    routines.sort(function (a, b) { return b.s - a.s || a.name.localeCompare(b.name); });

    var programs = [];
    (window.MC_PM_DATA ? MC_PM_DATA.programs : []).forEach(function (p) {
      var hay = ((p.name || '') + ' ' + (p.desc || '') + ' ' + (p.meta || '')).toLowerCase();
      var s = score(hay, tokens);
      if (s >= min) programs.push({ s: s, name: p.name, sub: p.meta, href: p.href, icon: p.icon || '🏋️' });
    });
    programs.sort(function (a, b) { return b.s - a.s || a.name.localeCompare(b.name); });

    var exercises = [];
    (window.EXERCISES || []).forEach(function (e) {
      var hay = ((e.name || '') + ' ' + (e.muscle || '') + ' ' + (e.equipment || '') + ' ' + (e.movement || '')).toLowerCase();
      var s = score(hay, tokens);
      if (s >= min) exercises.push({ s: s, name: e.name, sub: [e.muscle, e.equipment].filter(Boolean).join(' · '), href: 'exercise-library.html?q=' + encodeURIComponent(e.name) });
    });
    exercises.sort(function (a, b) { return b.s - a.s || a.name.localeCompare(b.name); });

    // A lift already listed under "Your lifts" is not repeated below it.
    var seen = {};
    mine.slice(0, MAX_LIFTS).forEach(function (l) { seen[l.name.toLowerCase()] = 1; });
    exercises = exercises.filter(function (e) { return !seen[e.name.toLowerCase()]; });

    return { lifts: mine.slice(0, MAX_LIFTS), programs: programs.slice(0, MAX_PROGRAMS),
             routines: routines.slice(0, MAX_ROUTINES), exercises: exercises.slice(0, MAX_EXERCISES) };
  }

  // ---- overlay ----------------------------------------------------------
  var overlay, input, results;

  function row(icon, name, sub, href) {
    return '<a class="mcgs-row" href="' + esc(href) + '">' +
      '<span class="mcgs-row-ico">' + icon + '</span>' +
      '<span class="mcgs-row-body"><span class="mcgs-row-name">' + esc(name) + '</span>' +
      (sub ? '<span class="mcgs-row-sub">' + esc(sub) + '</span>' : '') + '</span></a>';
  }

  function renderSection(label, items, icon) {
    if (!items.length) return '';
    return '<div class="mcgs-sec-label">' + esc(label) + '</div>' +
      items.map(function (it) { return row(icon, it.name, it.sub, it.href); }).join('');
  }

  function render() {
    var q = input.value.trim();
    if (!q) {
      results.innerHTML = '<div class="mcgs-msg">Search your lifts, programs, conditioning and ' + ((window.EXERCISES || []).length) + ' exercises…</div>';
      return;
    }
    var r = search(q);
    if (!r.lifts.length && !r.programs.length && !r.routines.length && !r.exercises.length) {
      results.innerHTML = '<div class="mcgs-msg">No exact matches — try fewer keywords.</div>';
      return;
    }
    results.innerHTML = renderSection('Your lifts', r.lifts, '📈') + renderSection('Programs', r.programs, '🏋️') +
      renderSection('Conditioning', r.routines, '🔥') + renderSection('Exercises', r.exercises, '💪');
  }

  function injectCSS() {
    if (document.getElementById('mcgsCss')) return;
    var st = document.createElement('style');
    st.id = 'mcgsCss';
    st.textContent =
      '.mcgs-overlay{position:fixed;inset:0;z-index:200;background:rgba(5,5,6,0.88);' +
        'backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);display:none;flex-direction:column;}' +
      '.mcgs-overlay.open{display:flex;}' +
      '.mcgs-bar{display:flex;align-items:center;gap:10px;padding:14px 16px;' +
        'padding-top:calc(14px + env(safe-area-inset-top));border-bottom:1px solid rgba(255,255,255,0.08);}' +
      '.mcgs-input{flex:1;min-width:0;background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.14);' +
        'border-radius:12px;padding:12px 14px;color:#ede7d9;font-size:16px;font-weight:600;outline:none;' +
        'font-family:inherit;}' +
      '.mcgs-input::placeholder{color:#59534b;}' +
      '.mcgs-close{flex-shrink:0;width:48px;height:48px;border-radius:10px;background:rgba(255,255,255,0.06);' +
        'border:1px solid rgba(255,255,255,0.1);color:#ede7d9;font-size:16px;display:flex;' +
        'align-items:center;justify-content:center;cursor:pointer;-webkit-tap-highlight-color:transparent;}' +
      '.mcgs-results{flex:1;overflow-y:auto;padding:6px 10px calc(20px + env(safe-area-inset-bottom));}' +
      '.mcgs-sec-label{font-size:11px;font-weight:800;letter-spacing:0.08em;text-transform:uppercase;' +
        'color:#59534b;padding:14px 10px 6px;}' +
      '.mcgs-row{display:flex;align-items:center;gap:12px;padding:12px 10px;border-radius:12px;' +
        'text-decoration:none;-webkit-tap-highlight-color:transparent;}' +
      '.mcgs-row:active{background:rgba(255,255,255,0.06);}' +
      '.mcgs-row-ico{font-size:18px;flex-shrink:0;width:28px;text-align:center;}' +
      '.mcgs-row-body{min-width:0;flex:1;}' +
      '.mcgs-row-name{display:block;font-size:14px;font-weight:700;color:#ede7d9;overflow-wrap:break-word;}' +
      '.mcgs-row-sub{display:block;font-size:12px;color:#797267;font-weight:600;margin-top:2px;}' +
      '.mcgs-msg{padding:24px 12px;color:#a8a196;font-size:13px;font-weight:600;text-align:center;}' +
      // Sand (item 23): the overlay kept its dark glass on the cream app.
      'html[data-theme="light"] .mcgs-overlay{background:rgba(245,242,236,0.94);}' +
      'html[data-theme="light"] .mcgs-bar{border-bottom-color:rgba(28,26,23,0.1);}' +
      'html[data-theme="light"] .mcgs-input{background:#faf7f0;border-color:rgba(28,26,23,0.16);color:#1c1a17;}' +
      'html[data-theme="light"] .mcgs-input::placeholder{color:#6b6459;}' +
      'html[data-theme="light"] .mcgs-close{background:#faf7f0;border-color:rgba(28,26,23,0.14);color:#1c1a17;}' +
      'html[data-theme="light"] .mcgs-row:active{background:rgba(28,26,23,0.06);}' +
      'html[data-theme="light"] .mcgs-row-name{color:#1c1a17;}' +
      'html[data-theme="light"] .mcgs-row-sub,html[data-theme="light"] .mcgs-sec-label,html[data-theme="light"] .mcgs-msg{color:#6b6459;}';
    document.head.appendChild(st);
  }

  function build() {
    injectCSS();
    overlay = document.createElement('div');
    overlay.className = 'mcgs-overlay';
    overlay.innerHTML =
      '<div class="mcgs-bar">' +
        '<input class="mcgs-input" id="mcgsInput" type="text" placeholder="Search lifts, programs &amp; workouts…" autocomplete="off" aria-label="Search"/>' +
        '<div class="mcgs-close" id="mcgsClose" role="button" aria-label="Close search" title="Close">✕</div>' +
      '</div>' +
      '<div class="mcgs-results" id="mcgsResults"></div>';
    document.body.appendChild(overlay);
    input = overlay.querySelector('#mcgsInput');
    results = overlay.querySelector('#mcgsResults');
    input.addEventListener('input', render);
    overlay.querySelector('#mcgsClose').addEventListener('click', close);
    overlay.addEventListener('click', function (e) { if (e.target === overlay) close(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && overlay.classList.contains('open')) close(); });
  }

  function open() {
    if (!overlay) build();
    overlay.classList.add('open');
    lifts = buildLifts();
    render();
    setTimeout(function () { input.focus(); }, 60);
  }

  function close() {
    if (overlay) overlay.classList.remove('open');
  }

  window.MC_GLOBAL_SEARCH = {
    open: open,
    close: close,
    toggle: function () { if (overlay && overlay.classList.contains('open')) close(); else open(); }
  };
})();
