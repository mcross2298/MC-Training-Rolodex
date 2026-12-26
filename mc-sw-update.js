/* ==========================================================================
   mc-sw-update.js  —  shared service-worker registration + reliable auto-update
   --------------------------------------------------------------------------
   Previously only the Dashboard registered the SW and it checked for updates
   just once on load, so users living in the workout pages could stay stuck on
   a stale build for a long time. This shared module:

     - registers sw.js with updateViaCache:'none' (the SW script itself is
       always fetched fresh, never served from the HTTP cache),
     - checks for a new version on load, whenever the tab becomes visible /
       focused, and on a periodic timer,
     - activates a newly-installed worker immediately (skipWaiting) and reloads
       the page exactly once when it takes control,
     - keeps the Dashboard's "Update available" banner working via doSwUpdate().

   Include it (cache-busted) near the end of every page that should self-update.
   ========================================================================== */
(function () {
  // Beyond the fixes D2 (dock-roadmap.md): the one dock for bottom bars.
  // mc-dock.js guards itself against a second load.
  if (!window.MC_DOCK && !document.querySelector('script[src="mc-dock.js"]')) {
    var dk = document.createElement('script');
    dk.src = 'mc-dock.js';
    (document.head || document.documentElement).appendChild(dk);
  }
})();

(function () {
  if (!navigator.serviceWorker) return;
  if (window.__mcSwUpdate) return;
  window.__mcSwUpdate = true;

  var swWaiting = null;
  var pendingReload = false;

  // L2: whether THIS page was already under a worker's control before this
  // module ran. `self.clients.claim()` in sw.js's `activate` handler claims
  // every matching client unconditionally — including a page's very first
  // load, the instant its own registration finishes activating (nothing else
  // was controlling it yet, so no skipWaiting is even needed to get there).
  // That fired 'controllerchange' — and an unconditional reload — on every
  // user's first-ever visit, with no stale content to replace. Captured here,
  // before register() runs below, so the very first claim is recognised and
  // skipped rather than reloaded.
  var wasControlled = !!navigator.serviceWorker.controller;

  // Reload once a fresh worker takes control of the page — except:
  //  - the first-ever claim (see wasControlled above), and
  //  - mid-workout (L2): postMessage('skipWaiting') targets the ONE shared
  //    worker script for the whole origin, not just the tab that sent it, so
  //    self.clients.claim() in its activate handler claims every open tab —
  //    including an idle tab's neighbour that's mid-set. That tab's own
  //    controller genuinely changes too, and this listener had no guard, so
  //    an idle tab applying an update could force-reload a DIFFERENT tab out
  //    from under an in-progress workout, defeating the whole hold mc-sw-
  //    update.js exists to guarantee. The control switch itself can't be
  //    undone from here, but the reload can wait: defer it and let the
  //    existing applyIfIdle() drain (visibilitychange/focus/interval, already
  //    wired below) fire it the moment the user is no longer mid-workout.
  navigator.serviceWorker.addEventListener('controllerchange', function () {
    if (window.__mcSwReloaded) return;
    if (!wasControlled) { wasControlled = true; return; }
    // Held mid-workout, the page is still the old build while its controller
    // (and so every asset it fetches from here on) is the new one. That hold
    // used to be silent: the banner below was shown only for a worker THIS tab
    // found, never for a swap another tab applied. Say so, so the athlete can
    // reload at a moment of their choosing instead of running mixed builds.
    if (!applyNow && workoutInProgress()) { pendingReload = true; showBanner(); return; }
    window.__mcSwReloaded = true;
    window.location.reload();
  });

  // Manual fallback used by the Dashboard's #swUpdate banner (onclick).
  // The reload waits for the new worker to take control, as an automatic update
  // does: reloading while it was still taking over left the page hanging on CI.
  var applyNow = false;
  function updateNow() {
    if (!swWaiting || swWaiting.state === 'activated' || swWaiting.state === 'redundant') { window.location.reload(); return; }
    applyNow = true;
    try { swWaiting.postMessage('skipWaiting'); } catch (e) {}
    setTimeout(function () { if (!window.__mcSwReloaded) window.location.reload(); }, 4000);
  }
  // Asks first when the reload would cost a conditioning workout. MC_SESSION_KEEPS
  // is what a page brings back by itself: 'all' (nothing to warn about), 'steps'
  // (finished steps, not the clock), or unset (nothing).
  window.doSwUpdate = function () {
    var live = false, keeps = window.MC_SESSION_KEEPS;
    try { live = !!(window.MC_SESSION_LIVE && window.MC_SESSION_LIVE()); } catch (e) {}
    if (!live || keeps === 'all') { updateNow(); return; }
    var q = keeps === 'steps'
      ? 'Reload now? Your finished steps are kept, but a running timer will be lost. The update can wait until you leave this page.'
      : 'Reload and lose this workout? Its timers and finished steps will clear. The update can wait until you leave this page.';
    (window.MC_SHEET ? window.MC_SHEET.confirm(q, { ok: 'Reload', cancel: 'Keep going', danger: true }) : Promise.resolve(window.confirm(q)))
      .then(function (ok) { if (ok) updateNow(); });
  };

  // The Dashboard ships its own in-flow #swUpdate banner. Every OTHER page had
  // none, so showBanner() was a silent no-op there — and because
  // workoutInProgress() below stays true for the whole page lifetime once a
  // single set is checked (the .done node stays in the DOM even after the timer
  // stops and the card collapses — verified live), a held update on a workout
  // page was both permanent and invisible. That is how a device ends up running
  // a stale build for days. Self-mount a banner when the page has no #swUpdate,
  // so the hold is always visible and always manually applicable.
  function ensureBanner() {
    var b = document.getElementById('swUpdate');
    if (b) return b;
    if (!document.body) return null;
    if (!document.getElementById('mcSwUpdCss')) {
      var st = document.createElement('style');
      st.id = 'mcSwUpdCss';
      st.textContent =
        '.mc-swupd{position:fixed;left:12px;right:12px;z-index:var(--z-sw-update,60);' +
        'display:none;background:rgba(52,211,153,0.14);border:1px solid rgba(52,211,153,0.4);' +
        'backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);' +
        'border-radius:12px;padding:11px 14px;min-height:44px;box-sizing:border-box;' +
        'font-size:13px;font-weight:800;color:#34d399;text-align:center;cursor:pointer;' +
        'letter-spacing:0.03em;box-shadow:0 6px 20px rgba(0,0,0,0.5);}' +
        '.mc-swupd.show{display:block;}' +
        // Light mode does not redefine --success, so the dark-mode green
        // (#34d399) would land at ~1.8:1 on the #f5f2ec light body.
        'html[data-theme="light"] .mc-swupd{background:rgba(4,120,87,0.10);' +
        'border-color:rgba(4,120,87,0.42);color:#046c4e;' +
        'box-shadow:0 6px 20px rgba(28,26,23,0.16);}';
      document.head.appendChild(st);
    }
    b = document.createElement('button');
    b.id = 'swUpdate';
    b.className = 'mc-swupd';
    b.type = 'button';
    b.textContent = '\u21bb Update available \u2014 tap to reload';
    b.addEventListener('click', function () { window.doSwUpdate(); });
    document.body.appendChild(b);
    return b;
  }

  // Sit clear of whatever fixed chrome already owns the top of this page (the
  // 46px .prog-bar-wrap.mcs-stat session bar, a notch inset, or nothing).
  function positionBanner(b) {
    var top = 0;
    // A page's own top bar is usually position:sticky, often nested, so the
    // fixed body children alone missed it and the offline banner sat over
    // Back, the menu and the theme toggle (fleet audit B-TAP-505).
    // Most pages' top bars are in the flow, not fixed, so it counts the page
    // header on screen at the top as well; the banner also takes no taps.
    var heads = document.querySelectorAll('.topbar, header, .header, .hdr, .page-header');
    // Bars that pin once the page scrolls are nested too, and stack under the
    // session bar: the banner sat on hv-block's week tabs (issue #557).
    var pins = document.querySelectorAll('.tabs-bar, .week-tabs, .week-selector, .phase-tabs, .stats-views, .search-wrap');
    var nodes = Array.prototype.slice.call(document.querySelectorAll('body > *'))
      .concat(Array.prototype.slice.call(heads), Array.prototype.slice.call(pins));
    var bars = [];
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      if (el === b) continue;
      var cs = getComputedStyle(el);
      var isHead = Array.prototype.indexOf.call(heads, el) !== -1;
      if ((!isHead && cs.position !== 'fixed' && cs.position !== 'sticky') || cs.display === 'none' || cs.visibility === 'hidden') continue;
      var r = el.getBoundingClientRect();
      if (r.height > 0 && r.height < innerHeight / 3 && r.bottom > 0) bars.push({ top: r.top, bottom: r.bottom, pin: !isHead });
    }
    // Down from the top edge, each bar that touches the stack so far. The first
    // pinned one may start below a notch.
    bars.sort(function (x, y) { return x.top - y.top; });
    for (i = 0; i < bars.length; i++) {
      if (bars[i].top <= Math.max(top + 20, bars[i].pin ? 70 : 20) && bars[i].bottom > top) top = bars[i].bottom;
    }
    b.style.top = (top + 8) + 'px';
  }

  // What is pinned at the top changes with a scroll, and with the first set
  // ticked (the session bar), so a banner on screen follows it.
  var moving = false;
  function followBars() {
    if (moving) return;
    var on = [document.getElementById('swUpdate'), document.getElementById('mcOfflineBar')].filter(function (b) {
      return b && /mc-swupd|mc-offlinebar/.test(b.className) && b.classList.contains('show');
    });
    if (!on.length) return;
    moving = true;
    requestAnimationFrame(function () { moving = false; on.forEach(positionBanner); });
  }
  window.addEventListener('scroll', followBars, { passive: true });
  window.addEventListener('resize', followBars);
  document.addEventListener('click', function () { setTimeout(followBars, 400); });

  function showBanner() {
    var b = ensureBanner();
    if (!b) return;
    if (b.className.indexOf('mc-swupd') !== -1) positionBanner(b);
    b.classList.add('show');
  }

  // U4: dashboard.html already has its own in-flow #offlineBar with its own
  // online/offline listeners (below, via ensureOfflineBanner() returning that
  // element unchanged) — every OTHER page had no connectivity signal at all
  // until a navigation actually failed and showed the SW's offline shell.
  // Self-mounts the same kind of fixed banner ensureBanner() above already
  // solves the "clear other fixed chrome" problem for, in red rather than
  // green, reusing the same positionBanner() so the two stack instead of
  // overlapping if both are visible at once.
  function ensureOfflineBanner() {
    var b = document.getElementById('offlineBar');
    if (b) return b;   // dashboard.html's own native bar — never touched here
    b = document.getElementById('mcOfflineBar');
    if (b) return b;   // already self-mounted on an earlier online/offline event
    if (!document.body) return null;
    if (!document.getElementById('mcOfflineCss')) {
      var st = document.createElement('style');
      st.id = 'mcOfflineCss';
      st.textContent =
        '.mc-offlinebar{position:fixed;left:12px;right:12px;z-index:var(--z-sw-update,60);' +
        'display:none;background:rgba(248,113,113,0.14);border:1px solid rgba(248,113,113,0.4);' +
        'backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);' +
        'border-radius:12px;padding:11px 14px;min-height:44px;box-sizing:border-box;' +
        'font-size:13px;font-weight:800;color:#f87171;text-align:center;' +
        'letter-spacing:0.03em;box-shadow:0 6px 20px rgba(0,0,0,0.5);}' +
        '.mc-offlinebar.show{display:block;}' +
        // A notice, not a control: a tap goes through to whatever is under it.
        '.mc-offlinebar{pointer-events:none;}' +
        // Same light-mode fix ensureBanner()'s CSS above already carries for
        // its own green (audit: --success/red at low opacity land far under
        // AA on the cream #f5f2ec body) — a darker, more saturated variant.
        'html[data-theme="light"] .mc-offlinebar{background:rgba(185,28,28,0.10);' +
        'border-color:rgba(185,28,28,0.35);color:#b91c1c;' +
        'box-shadow:0 6px 20px rgba(28,26,23,0.16);}';
      document.head.appendChild(st);
    }
    b = document.createElement('div');
    b.id = 'mcOfflineBar';
    b.className = 'mc-offlinebar';
    b.textContent = '📵 Offline — showing cached content';
    document.body.appendChild(b);
    return b;
  }

  // Flagship readiness R3 / D-20: navigator.onLine is true on gym Wi-Fi that
  // has no route out, which is the commonest way to be offline in a gym. So a
  // failed request of our own (the update check below) counts too: the bar
  // shows until a request succeeds again.
  var unreachable = false;
  function setReachable(ok) {
    if (unreachable === !ok) return;
    unreachable = !ok;
    var b = ensureOfflineBanner();
    if (b && b.id === 'offlineBar') {
      // dashboard.html drives its own bar from online/offline. This touches it
      // only when reachability CHANGES, adding the case those events cannot
      // see and clearing only what it added.
      if (unreachable) b.classList.add('show');
      else if (!('onLine' in navigator) || navigator.onLine) b.classList.remove('show');
      return;
    }
    updateOfflineBanner();
  }
  function updateOfflineBanner() {
    var b = ensureOfflineBanner();
    if (!b || b.id === 'offlineBar') return;   // dashboard.html drives its own bar's visibility
    positionBanner(b);
    b.classList.toggle('show', ('onLine' in navigator && !navigator.onLine) || unreachable);
  }
  window.addEventListener('online', updateOfflineBanner);
  window.addEventListener('offline', updateOfflineBanner);
  if (document.body) updateOfflineBanner();
  else document.addEventListener('DOMContentLoaded', updateOfflineBanner);

  var pendingWorker = null;

  // A workout is "in progress" if a rest timer is counting or any set is
  // checked — i.e. the user is mid-session and must not be force-reloaded.
  function workoutInProgress() {
    // M3b stopped setting #timerFloat's .visible on every page with set rows,
    // so that test alone missed a rest running in the inline row (the same
    // root cause R2 fixed in mc-live-tracker.js). TMR.isRunning() is the truth.
    try { if (typeof TMR !== 'undefined' && typeof TMR.isRunning === 'function' && TMR.isRunning()) return true; } catch (e) {}
    // #554: a page that runs its own clock (the 11 conditioning pages) says so.
    try { if (window.MC_SESSION_LIVE && window.MC_SESSION_LIVE()) return true; } catch (e) {}
    var tf = document.getElementById('timerFloat');
    if (tf && tf.classList.contains('visible')) return true;
    return !!document.querySelector(
      '.ex-card.checked, .ss-ex.checked, .lift-card.checked, .mcl-ck.done, .set-check.done');
  }

  function apply(worker) {
    swWaiting = worker;
    try { worker.postMessage('skipWaiting'); } catch (e) {}   // → controllerchange → reload
  }

  function activate(worker) {
    swWaiting = worker;     // keep available so the banner's manual apply works anytime
    showBanner();
    if (workoutInProgress()) { pendingWorker = worker; return; }   // hold: never reload mid-set
    apply(worker);
  }

  // Apply a held update the moment the user is no longer mid-workout (also
  // covered naturally by navigating away, e.g. finishing → dashboard).
  function applyIfIdle() {
    if (pendingReload && !workoutInProgress()) {
      pendingReload = false;
      window.__mcSwReloaded = true;
      window.location.reload();
      return;
    }
    if (pendingWorker && !workoutInProgress()) {
      var w = pendingWorker; pendingWorker = null;
      apply(w);
    }
  }

  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(function (reg) {
    // R3 / D-20: update() returns a promise, and a try/catch never caught its
    // rejection, so every offline check became an unhandled rejection that
    // the head boot script recorded: going offline filled the 20-entry error
    // buffer and pushed the real errors out. Not asked at all while the
    // browser knows it is offline; when it is asked, the answer is the
    // connectivity signal the banner above uses.
    function check() {
      if ('onLine' in navigator && !navigator.onLine) return;
      try {
        var p = reg.update();
        if (p && typeof p.then === 'function') {
          p.then(function () { setReachable(true); }, function () { setReachable(false); });
        }
      } catch (e) {}
    }

    // Check now, on every return to the tab, and periodically — and each of
    // those is also a chance to apply an update that was held during a workout.
    check();
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') { check(); applyIfIdle(); }
    });
    window.addEventListener('focus', function () { check(); applyIfIdle(); });
    window.addEventListener('online', check);   // R3: clear an "unreachable" bar as soon as we can
    setInterval(function () { check(); applyIfIdle(); }, 60000);

    // A new worker may already be waiting from a previous check.
    if (reg.waiting && navigator.serviceWorker.controller) activate(reg.waiting);

    reg.addEventListener('updatefound', function () {
      var nw = reg.installing;
      if (!nw) return;
      nw.addEventListener('statechange', function () {
        // Only auto-activate for UPDATES (a controller already exists); on the
        // very first install there's nothing stale to replace.
        if (nw.state === 'installed' && navigator.serviceWorker.controller) activate(nw);
      });
    });
  }).catch(function () {});
})();
