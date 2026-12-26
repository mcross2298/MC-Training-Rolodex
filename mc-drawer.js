/* ==========================================================================
   mc-drawer.js — the side menu (settings review, Phase 2)
   --------------------------------------------------------------------------
   The household finance app's grouped side menu, ported as a pattern: a
   drawer from the left with the app's name and a sync line, then Home and
   three groups. The owner chose its contents (2026-12-02):

     Home
     Train   Quick Pump · Max-Out Calculator · Bonus workouts
     Track   Stats · MC Wrapped
     System  Settings · Account · Quick Tour · Program guide · Report a problem

   Programs, Conditioning, Nutrition and History are NOT listed: the bottom
   tabs already reach them, and the owner chose not to repeat them.

   Opened only from hub screens (the ☰ .mc-drawer-btn on Home's greeting row,
   the Programs / Conditioning / Nutrition top bars, History and Stats). Never
   on a workout page: a floating top control there was retired once already
   (M4) because the session bar covered it. tools/check-drawer.js holds both.

   The overlay carries data-mc-sheet, so mc-sheet.js gives it the dialog role,
   focus, Escape, Back and scroll lock; it closes on a click on its own
   backdrop or its ✕ (aria-label="Close"), which is that contract's way out.

   window.MC_DRAWER: open(), close(), ITEMS (read by tools/check-drawer.js).
   ========================================================================== */
(function () {
  'use strict';
  if (window.MC_DRAWER) return;

  var SVG = function (d) {
    return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
      'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>';
  };
  var ICON = {
    home: SVG('<path d="M4 11l8-7 8 7M6 9.5V20h12V9.5"/>'),
    bolt: SVG('<path d="M13 3L5 13h6l-1 8 8-10h-6l1-8z"/>'),
    gauge: SVG('<path d="M4 15a8 8 0 1 1 16 0"/><path d="M12 15l4-4"/>'),
    plus: SVG('<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M12 8v8M8 12h8"/>'),
    chart: SVG('<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>'),
    gift: SVG('<rect x="3" y="8" width="18" height="13" rx="2"/><path d="M12 8v13M3 12h18M12 8S10 3 7.5 4.5 9 8 12 8zm0 0s2-5 4.5-3.5S15 8 12 8z"/>'),
    gear: SVG('<circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/>'),
    user: SVG('<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>'),
    map: SVG('<path d="M9 4L3 6v14l6-2 6 2 6-2V4l-6 2-6-2zM9 4v14M15 6v14"/>'),
    book: SVG('<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2V5z"/><path d="M8 7h7"/>'),
    flag: SVG('<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>')
  };

  // group: '' is the ungrouped top item. here: when this item is the screen
  // on show (Home is current on any dashboard tab but the hub's tab screens,
  // which the bottom nav already marks, so only ?tab=dashboard or none).
  var ITEMS = [
    { group: '', label: 'Home', href: 'dashboard.html?tab=dashboard', icon: 'home', here: function (p, q) { return /dashboard\.html$/.test(p) && (!/tab=/.test(q) || /tab=dashboard/.test(q)); } },
    { group: 'Train', label: 'Quick Pump', href: 'quick-pump.html', icon: 'bolt' },
    { group: 'Train', label: 'Max-Out Calculator', href: 'max-out.html', icon: 'gauge' },
    { group: 'Train', label: 'Bonus workouts', href: 'bonus-workouts.html', icon: 'plus' },
    { group: 'Track', label: 'Stats', href: 'stats.html', icon: 'chart' },
    { group: 'Track', label: 'MC Wrapped', href: 'wrapped.html', icon: 'gift' },
    { group: 'System', label: 'Settings', href: 'workout-settings.html', icon: 'gear' },
    { group: 'System', label: 'Account', action: 'account', icon: 'user' },
    { group: 'System', label: 'Quick Tour', href: 'quick-tour.html', icon: 'map' },
    { group: 'System', label: 'Program guide', href: 'program-guide.html', icon: 'book' },
    { group: 'System', label: 'Report a problem', action: 'report', icon: 'flag' }
  ];

  var CSS =
    '.mcd-overlay{position:fixed;inset:0;z-index:var(--z-modal,175);display:none;background:rgba(0,0,0,.55);}' +
    'html[data-theme="light"] .mcd-overlay{background:rgba(28,26,23,.35);}' +
    '.mcd-overlay.open{display:block;}' +
    '.mcd-panel{position:absolute;top:0;bottom:0;left:0;width:min(82vw,320px);overflow-y:auto;overscroll-behavior:contain;' +
      'background:var(--card-bg);color:var(--text);border-right:1px solid var(--hairline);' +
      'padding:calc(12px + env(safe-area-inset-top)) 12px calc(16px + env(safe-area-inset-bottom)) max(12px,env(safe-area-inset-left));' +
      'transform:translateX(-100%);transition:transform .2s ease;}' +
    '.mcd-overlay.in .mcd-panel{transform:none;}' +
    'html[data-motion="off"] .mcd-panel{transition:none;}' +
    '@media (prefers-reduced-motion:reduce){.mcd-panel{transition:none;}}' +
    '.mcd-head{display:flex;align-items:center;gap:10px;margin:0 0 6px 4px;}' +
    '.mcd-mark{width:32px;height:32px;border-radius:var(--r-md);flex-shrink:0;background:var(--accent);}' +
    '.mcd-name{flex:1;min-width:0;font-family:var(--font-display,inherit);font-size:var(--fs-xl);font-weight:var(--fw-black);}' +
    '.mcd-x{width:48px;height:48px;flex-shrink:0;border-radius:var(--r-md);border:1px solid var(--hairline);background:transparent;' +
      'color:var(--text);font:inherit;font-size:var(--fs-md);cursor:pointer;}' +
    '.mcd-sync{display:flex;align-items:center;gap:8px;min-height:48px;margin:4px 0 8px;padding:0 14px;border-radius:24px;' +
      'border:1px solid var(--hairline);background:transparent;color:var(--text);font:inherit;font-size:var(--fs-sm);' +
      'font-weight:var(--fw-semi);text-align:left;width:100%;cursor:pointer;}' +
    '.mcd-dot{width:8px;height:8px;border-radius:50%;flex-shrink:0;background:var(--muted);}' +
    '.mcd-sync[data-state="ok"] .mcd-dot{background:#3dbb7a;}' +
    '.mcd-sync[data-state="wait"] .mcd-dot{background:#e0a53d;}' +
    '.mcd-sync[data-state="bad"] .mcd-dot{background:#e0533d;}' +
    '.mcd-label{font-size:var(--fs-xs);font-weight:var(--fw-bold);letter-spacing:.12em;text-transform:uppercase;color:var(--muted);margin:14px 0 4px 12px;}' +
    '.mcd-item{display:flex;align-items:center;gap:12px;width:100%;min-height:48px;padding:0 12px;border-radius:var(--r-md);' +
      'border:0;background:transparent;color:var(--text);text-decoration:none;font:inherit;font-size:var(--fs-md);font-weight:var(--fw-semi);' +
      'text-align:left;cursor:pointer;}' +
    '.mcd-item+.mcd-item{margin-top:2px;}' +
    '.mcd-item svg{flex-shrink:0;color:var(--muted);}' +
    '.mcd-item[aria-current="page"]{background:color-mix(in srgb,var(--accent) 16%,transparent);font-weight:var(--fw-bold);}' +
    '.mcd-item[aria-current="page"] svg{color:var(--text);}' +
    '.mcd-item:focus-visible,.mcd-x:focus-visible,.mcd-sync:focus-visible{outline:2px solid var(--accent);outline-offset:2px;}';

  function esc(t) {
    return String(t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  }

  // A module this page does not load is fetched the first time it is needed,
  // so History and Stats get Account and Report a problem without carrying
  // both on every load.
  function need(src, global, then) {
    if (window[global]) return then();
    var s = document.createElement('script');
    s.src = src;
    s.onload = function () { if (window[global]) then(); };
    document.body.appendChild(s);
  }
  var ACTIONS = {
    account: function () { need('mc-account.js', 'MC_ACCOUNT', function () { MC_ACCOUNT.open(); }); },
    report: function () {
      need('mc-report.js', 'MC_REPORT', function () { MC_REPORT.open(); });
    }
  };

  var overlay = null;

  function build() {
    if (overlay) return;
    if (!document.getElementById('mcDrawerCss')) {
      var st = document.createElement('style');
      st.id = 'mcDrawerCss';
      st.textContent = CSS;
      document.head.appendChild(st);
    }
    var p = location.pathname, q = location.search;
    var html = '', last = null;
    ITEMS.forEach(function (it) {
      if (it.group && it.group !== last) html += '<div class="mcd-label" role="presentation">' + esc(it.group) + '</div>';
      last = it.group;
      var cur = it.here ? it.here(p, q) : (it.href && new RegExp('(^|/)' + it.href.replace(/[.?]/g, '\\$&') + '$').test(p));
      var inner = ICON[it.icon] + '<span>' + esc(it.label) + '</span>';
      html += it.href
        ? '<a class="mcd-item" href="' + esc(it.href) + '"' + (cur ? ' aria-current="page"' : '') + '>' + inner + '</a>'
        : '<button type="button" class="mcd-item" data-act="' + esc(it.action) + '">' + inner + '</button>';
    });
    overlay = document.createElement('div');
    overlay.className = 'mcd-overlay';
    overlay.setAttribute('data-mc-sheet', '');
    overlay.setAttribute('aria-label', 'Menu');
    overlay.innerHTML =
      '<nav class="mcd-panel" aria-label="Menu">' +
        '<div class="mcd-head"><span class="mcd-mark" aria-hidden="true"></span><span class="mcd-name">MC Training</span>' +
        '<button type="button" class="mcd-x" aria-label="Close">✕</button></div>' +
        '<button type="button" class="mcd-sync" id="mcdSync" data-state="off"><span class="mcd-dot" aria-hidden="true"></span><span id="mcdSyncText">On this phone only</span></button>' +
        html +
      '</nav>';
    document.body.appendChild(overlay);
    overlay.addEventListener('click', function (e) {
      if (e.target === overlay || e.target.closest('.mcd-x')) { close(); return; }
      var act = e.target.closest('[data-act]');
      if (act && ACTIONS[act.dataset.act]) { close(); ACTIONS[act.dataset.act](); return; }
      if (e.target.closest('#mcdSync')) { close(); ACTIONS.account(); return; }
      var a = e.target.closest('a.mcd-item');
      if (a && a.getAttribute('aria-current') === 'page') { e.preventDefault(); close(); }
    });
  }

  function ago(t) {
    var m = Math.round((Date.now() - t) / 60000);
    if (m < 1) return 'just now';
    if (m < 60) return m + ' min ago';
    var h = Math.round(m / 60);
    return h < 24 ? h + ' h ago' : Math.round(h / 24) + ' d ago';
  }
  // The same facts Home's sync chip reads (dashboard.html paintSyncChip),
  // plus who is signed in.
  function paintSync() {
    var btn = overlay.querySelector('#mcdSync'), txt = overlay.querySelector('#mcdSyncText');
    function set(state, text) { btn.setAttribute('data-state', state); txt.textContent = text; }
    var st = null;
    try { st = window.MC_SYNC && MC_SYNC.status ? MC_SYNC.status() : null; } catch (e) {}
    var outbox = 0;
    try { var v = JSON.parse(localStorage.getItem('mc_workout_logs_outbox_v1') || '[]'); outbox = Array.isArray(v) ? v.length : 0; } catch (e) {}
    if (st && st.blocked && st.blocked.length) return set('bad', 'Storage full — not syncing');
    if (outbox) return set('wait', outbox + (outbox === 1 ? ' set' : ' sets') + ' waiting to sync');
    set('off', 'On this phone only · Sign in');
    var SB = window.MC_SB;
    if (!SB || !SB.ready) return;
    SB.ready.then(function (c) { return c ? SB.currentUser() : null; }).then(function (u) {
      if (!u || !overlay) return;
      var last = st ? Math.max(st.lastPull || 0, st.lastPush || 0) : 0;
      set('ok', 'Signed in' + (last ? ' · synced ' + ago(last) : ''));
    }).catch(function () {});
  }

  function open() {
    build();
    paintSync();
    overlay.classList.add('open');
    // next frame, so the slide runs from off-screen
    requestAnimationFrame(function () { requestAnimationFrame(function () { overlay.classList.add('in'); }); });
    document.querySelectorAll('.mc-drawer-btn').forEach(function (b) { b.setAttribute('aria-expanded', 'true'); });
    if (window.MC_SHEET && MC_SHEET.check) MC_SHEET.check();
  }
  function close() {
    if (!overlay) return;
    overlay.classList.remove('in', 'open');
    document.querySelectorAll('.mc-drawer-btn').forEach(function (b) { b.setAttribute('aria-expanded', 'false'); });
  }

  document.addEventListener('click', function (e) {
    if (e.target.closest && e.target.closest('.mc-drawer-btn')) { e.preventDefault(); open(); }
  });

  window.MC_DRAWER = { open: open, close: close, ITEMS: ITEMS };
})();
