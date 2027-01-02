/* ==========================================================================
   mc-nav.js  —  Phase 2.1 shared bottom navigation
   --------------------------------------------------------------------------
   Adds a persistent Dashboard / Programs / Conditioning tab bar to every
   content page (workouts, category pages, tools), so the hub is reachable from
   anywhere. Programs/Conditioning deep-link into the dashboard's own tabs via
   ?tab=. Skips pages that already have a native .tab-bar (the dashboard).
   Self-contained IIFE; portable; no per-page wiring.
   ========================================================================== */

// ── PWA COLD-LAUNCH GUARD + THEME EARLY-APPLY — MOVED (audit G-02/G-03) ───────
// Both used to live here. This file is loaded from the END of <body> on 132 of
// the 133 pages that carry it, so neither could do its job: a returning
// light-mode user saw a flash of dark before the theme flipped, and an
// installed-app cold launch rendered a whole deep page before bouncing to the
// dashboard. They now live in the generated head block that every deployable
// page carries (tools/apply-head-contract.py), which runs before first paint.
// Do not re-add them here — tools/apply-head-contract.py --check owns them, and
// a second copy would silently diverge, which is the defect that motivated the
// move in the first place.
//
// mc-appearance.js is still loaded from here: the head block only needs to set
// data-theme before paint, while window.MC_APPEARANCE is what the theme toggle
// button below binds to, and that isn't needed until the nav renders.
(function () {
  if (!document.querySelector('script[src="mc-appearance.js"]')) {
    var s = document.createElement('script');
    s.src = 'mc-appearance.js';
    (document.head || document.documentElement).appendChild(s);
  }
  // Flagship readiness R5 (D-15, D-16): the one sheet contract and Back
  // handling. Loaded from here for the same reason as mc-appearance.js: this
  // file is on every page that has a sheet or a day list, so no page needs
  // its own tag. mc-sheet.js guards itself against a second load.
  if (!document.querySelector('script[src="mc-sheet.js"]')) {
    var sh = document.createElement('script');
    sh.src = 'mc-sheet.js';
    (document.head || document.documentElement).appendChild(sh);
  }
  // Beyond the fixes D2 (dock-roadmap.md): the one dock for bottom bars.
  // mc-dock.js guards itself against a second load.
  if (!window.MC_DOCK && !document.querySelector('script[src="mc-dock.js"]')) {
    var dk = document.createElement('script');
    dk.src = 'mc-dock.js';
    (document.head || document.documentElement).appendChild(dk);
  }
})();

// ── SAFE-AREA / NOTCH ────────────────────────────────────────────────────────
// Activate iOS safe-area insets (viewport-fit=cover) so the fixed bottom chrome
// — nav, Finish bar, rest-timer float, all already padded with
// env(safe-area-inset-bottom) — actually clears the home indicator, and pad the
// few fixed/sticky TOP bars so they clear the status bar/notch in standalone.
// env() is 0 in non-notch / browser contexts, so this is a no-op there.
// Central + reversible: no per-page edits.
(function () {
  try {
    var vp = document.querySelector('meta[name="viewport"]');
    if (vp) {
      var c = vp.getAttribute('content') || '';
      if (!/viewport-fit/.test(c)) vp.setAttribute('content', c.replace(/\s*,?\s*$/, '') + ', viewport-fit=cover');
    }
    if (!document.getElementById('mcSafeAreaCss')) {
      var st = document.createElement('style');
      st.id = 'mcSafeAreaCss';
      st.textContent =
        '@supports (top: env(safe-area-inset-top)) {' +
          '.topbar{padding-top:calc(20px + env(safe-area-inset-top));}' +
          '.week-tabs{padding-top:env(safe-area-inset-top);}' +
          '.fw-auto-banner{padding-top:calc(12px + env(safe-area-inset-top));}' +
          '.prog-bar-wrap{top:env(safe-area-inset-top);}' +
        '}';
      document.head.appendChild(st);
    }
  } catch (e) {}
})();

(function () {
  if (window.__mcNav) return;
  window.__mcNav = true;

  var HUB = 'dashboard.html';
  // Flagship readiness G: ONE bottom nav. The dashboard drew its own bar with
  // line icons and "History" as the fifth tab, while every other page got
  // this one with emoji and "Stats" -- so the bar changed under the athlete's
  // thumb depending on the screen (audit pain point 5). These are the
  // dashboard's own icons, and the owner chose History for the fifth tab;
  // Stats is reached from History's top bar and Home's Training Tools.
  var SVG = function (d, extra) {
    return '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
      'stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + (extra || '') + '</svg>';
  };
  var TABS = [
    // ?tab=dashboard (not the bare hub): the dashboard reopens the tab a
    // session was last on when none is named (R5 step 6), and tapping Home
    // here is an explicit choice of Home.
    { label: 'Dashboard',    href: HUB + '?tab=dashboard',    ico: SVG('<path d="M4 11l8-7 8 7M6 9.5V20h12V9.5"/>') },
    { label: 'Programs',     href: HUB + '?tab=programs',     ico: SVG('<path d="M6.5 6.5v11M17.5 6.5v11M3.5 9v6M20.5 9v6M6.5 12h11"/>') },
    { label: 'Conditioning', href: HUB + '?tab=conditioning', ico: SVG('<path d="M3 12h4l2.5-6 5 12 2.5-6h4"/>') },
    { label: 'Nutrition',    href: HUB + '?tab=nutrition',    ico: SVG('<path d="M7 3v18M4.5 3v5a2.5 2.5 0 0 0 5 0V3M17 21V3c-2 0-3.5 2.5-3.5 6v4H17"/>') },
    { label: 'History',      href: 'workout-logs.html',       ico: SVG('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>'),
      // a finished workout's detail page is part of History
      here: /(^|\/)(workout-logs|workout-detail)\.html$/ }
  ];

  function build() {
    // dashboard already ships its own tab bar — don't double up
    if (document.querySelector('.tab-bar') || document.querySelector('.mc-nav')) return;

    var nav = document.createElement('nav');
    nav.className = 'mc-nav';
    nav.setAttribute('aria-label', 'Primary');
    var path = location.pathname;
    TABS.forEach(function (t) {
      var a = document.createElement('a');
      a.className = 'mc-nav-tab';
      a.href = t.href;
      a.innerHTML = '<span class="mc-nav-ico">' + t.ico + '</span><span>' + t.label + '</span>';
      if (t.here && t.here.test(path)) { a.classList.add('is-current'); a.setAttribute('aria-current', 'page'); }
      nav.appendChild(a);
    });
    document.body.appendChild(nav);
    document.body.classList.add('mc-has-nav');
    // a fixed Finish-Workout bar needs to clear the nav bar + extra body padding.
    // It is often rendered late by the page's own JS, so re-check for a bit.
    flagFinishBar();
    [300, 900, 1800].forEach(function (d) { setTimeout(flagFinishBar, d); });
  }
  function flagFinishBar() {
    if (document.querySelector('.fw-bar')) document.body.classList.add('mc-has-fw');
  }

  // Toggle button — identical markup/behavior to the one hand-placed in
  // dashboard.html's topbar. Pages here have no topbar icon rail to slot
  // into, so it renders as its own fixed circular button (mc-nav.css
  // positions it top-right, mirroring .back-link's top-left placement).
  // Skips dashboard.html/stats.html, which already ship their own.
  function buildThemeToggle() {
    // M4: the floating theme toggle is retired. It was pinned top-right on
    // every page including mid-workout, and M1/D11 measured it as 39 of its
    // 40px behind the z999 session bar on a notched phone -- a dead button on
    // exactly the pages it cluttered. Theme is a set-once preference, and the
    // Dashboard and Stats pages both carry a real toggle in their topbar, so
    // nothing is stranded: those pages already made this function stand down
    // via the guard below.
    return;
  }

  // ── SMART BACK (history trail fix) ──────────────────────────────────────
  // Every "← Back" is a plain forward <a href> pointing at the page's known
  // parent (its category page), so tapping it — like tapping any other
  // link — pushes a NEW history entry instead of popping the one already
  // there. A real gym session (cat page -> workout -> Back -> another
  // workout -> ...) then leaves a long trail behind it, and an iOS
  // back-swipe replays that whole trail hop by hop instead of retracing one
  // step at a time.
  //
  // Fix: when this page's referrer is exactly the back-link's target (true
  // for the overwhelming majority of real taps — you arrived here BY
  // clicking a link on that page), call history.back() instead of
  // navigating forward, so Back actually pops the stack. If there's no
  // referrer or it doesn't match (deep link, PWA cold launch, direct URL),
  // the link falls back to normal forward navigation — never broken, just
  // not optimized in that edge case.
  function fileName(path) {
    return (path || '').split('/').pop().split('?')[0].split('#')[0];
  }
  function initSmartBack() {
    var links = document.querySelectorAll('.back-link, .back');
    if (!links.length || history.length <= 1) return;
    var ref;
    try { ref = document.referrer ? new URL(document.referrer) : null; } catch (e) { ref = null; }
    if (!ref || ref.origin !== location.origin) return;
    var refFile = fileName(ref.pathname);
    Array.prototype.forEach.call(links, function (a) {
      if (fileName(a.getAttribute('href')) === refFile) {
        a.addEventListener('click', function (e) {
          e.preventDefault();
          history.back();
        });
      }
    });
  }

  function init() {
    build();
    buildThemeToggle();
    initSmartBack();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
