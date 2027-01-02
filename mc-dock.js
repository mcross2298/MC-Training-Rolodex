/* mc-dock.js — one dock for the fixed bars at the bottom of the screen
   (Beyond the fixes D2, dock-roadmap.md).

   Every bottom bar used to reserve its own guessed room, so two bars on one
   page could cover the last controls at every scroll position. The dock
   measures every visible fixed bar in the lower part of the screen, whether
   or not anyone registered it, and makes the page's bottom padding at least
   their height plus a gap. It never takes room away.

   MC_DOCK.stack(el) sits a bar on top of the other bottom bars.
   MC_DOCK.refresh() re-measures now; the dock also re-measures on resize,
   when a bar changes size, and when the body's children or classes change. */
(function () {
  if (window.MC_DOCK) return;

  var GAP = 8;
  var stacked = [];
  var observed = [];
  var ro = window.ResizeObserver ? new ResizeObserver(schedule) : null;
  var pending = 0;
  var applied = null;

  function isBar(el, vh, vw) {
    if (stacked.indexOf(el) !== -1) return false;
    var s = getComputedStyle(el);
    if (s.position !== 'fixed' || s.display === 'none' || s.visibility === 'hidden') return false;
    if (s.pointerEvents === 'none' || parseFloat(s.opacity) === 0) return false;
    if (el.matches('[role="dialog"],[aria-modal="true"],[data-mc-sheet]')) return false;
    var r = el.getBoundingClientRect();
    if (r.width < vw * 0.6 || r.height <= 0 || r.height > vh * 0.5) return false;
    return r.bottom > vh * 0.6 && r.top < vh;
  }

  function candidates() {
    var out = [];
    var kids = document.body ? document.body.children : [];
    for (var i = 0; i < kids.length; i++) {
      out.push(kids[i]);
      var inner = kids[i].children;
      for (var j = 0; j < inner.length; j++) out.push(inner[j]);
    }
    return out;
  }

  function watch(el) {
    if (ro && observed.indexOf(el) === -1) { observed.push(el); ro.observe(el); }
  }

  function layout() {
    pending = 0;
    var body = document.body;
    if (!body) return;
    // The page's own width, not the window's: on a wide screen base.css
    // centres the app in a phone-width column (fleet audit B-PLAT-010), and
    // its bottom bars are that column's width, not 60% of the window's.
    var vh = window.innerHeight, vw = Math.min(window.innerWidth, (document.body && document.body.clientWidth) || window.innerWidth);
    var top = vh;
    candidates().forEach(function (el) {
      if (isBar(el, vh, vw)) { watch(el); top = Math.min(top, el.getBoundingClientRect().top); }
    });
    stacked.forEach(function (el) {
      watch(el);
      if (!el.isConnected || getComputedStyle(el).display === 'none') return;
      el.style.bottom = Math.max(0, Math.round(vh - top)) + 'px';
      top = Math.min(top, el.getBoundingClientRect().top);
    });
    var height = Math.max(0, Math.round(vh - top));
    document.documentElement.style.setProperty('--mc-dock-h', height + 'px');

    if (applied !== null) body.style.removeProperty('padding-bottom');
    var own = parseFloat(getComputedStyle(body).paddingBottom) || 0;
    var need = height ? height + GAP : 0;
    if (need > own) { body.style.setProperty('padding-bottom', need + 'px', 'important'); applied = need; }
    else applied = null;
  }

  function schedule() {
    if (pending) return;
    pending = requestAnimationFrame(layout);
  }

  function start() {
    schedule();
    window.addEventListener('resize', schedule);
    window.addEventListener('load', schedule);
    if (window.MutationObserver) {
      new MutationObserver(schedule).observe(document.body, { childList: true, attributes: true, attributeFilter: ['class'] });
    }
    [400, 1500].forEach(function (d) { setTimeout(schedule, d); });
  }

  window.MC_DOCK = {
    stack: function (el) { if (stacked.indexOf(el) === -1) stacked.push(el); schedule(); },
    refresh: layout
  };

  if (document.body) start();
  else document.addEventListener('DOMContentLoaded', start);
})();
