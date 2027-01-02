/* ==========================================================================
   mc-cond.js — conditioning results, personal bests, page decoration (4.3)
   --------------------------------------------------------------------------
   Store: localStorage 'mc_cond_log_v1' — append-only
     [{id:'<routineId>|<iso>', routineId, date, timeSec,
       variant?, reps?, complete?, drills?}]
   (synced across devices via mc-sync.js 'arrayByIdTs').

   A workout page saves by announcing 'mc:cond-session-done'
   (conditioning-revision-roadmap.md, C1/C2):
     { routineId, variant?, reps?, timeSec?, complete?, drills?, extra? }
   The listener below is the only writer. timeSec may be left out: the clock
   here runs from the moment the session went live (MC_SESSION_LIVE).

   Three jobs:
     • window.MCCond — log(routineId, timeSec[, opts]) / best(routineId[, variant]) / all(id)
     • decorate(): appends a "PB 41:32" pill to any <a> whose href points at
       a conditioning routine (dashboard cards, cat-faint cards) — re-runs on
       DOM changes since the dashboard renders its cards late
     • on a workout page itself (filename matches a routine href): injects an
       action bar with "🏁 Log result" (manual mm:ss entry, for a workout done
       away from the page) and the current best
   Requires conditioning-data.js when decoration / the action bar should run;
   the MCCond API itself works standalone.
   ========================================================================== */
(function () {
  if (window.MCCond) return;

  var KEY = 'mc_cond_log_v1';

  function read() {
    try { return JSON.parse(localStorage.getItem(KEY) || '[]') || []; }
    catch (e) { return []; }
  }
  // Council audit cleanup: a failed write of athlete data used to vanish in an
  // empty catch. MC_LOG.writeStore (mc-log-read.js) shows the storage-full
  // banner and records it in Diagnostics; without that module the old quiet
  // fallback stands. Returns whether the write landed.
  function write(a) {
    var _v = JSON.stringify(a);
    if (window.MC_LOG && typeof window.MC_LOG.writeStore === 'function') return window.MC_LOG.writeStore(KEY, _v);
    try { localStorage.setItem(KEY, _v); return true; } catch (e) { return false; }
  }

  // Same 'mc_activity' shape/format mc-live-tracker.js reads for the dashboard's
  // streak strip — duplicated in full rather than imported, since this module
  // is documented to work standalone and mc-live-tracker.js isn't loaded on
  // conditioning routine pages at all. Conditioning routines have no shared
  // '.ex-card'-style DOM for mc-live-tracker.js to detect anyway (each routine
  // page is its own bespoke layout), so completing one here was previously
  // invisible to the streak even on the standard 5-on-2-off Conditioning day.
  function markActivityDay() {
    try {
      var d = new Date();
      var key = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
      var a = JSON.parse(localStorage.getItem('mc_activity') || '{}') || {};
      if (window.MC_LOG && MC_LOG.markDay) MC_LOG.markDay(a, key, true);
      else { a.days = a.days || {}; a.days[key] = true; }
      var _v = JSON.stringify(a);
      // B-WIRE-005: the streak's day mark warns on a full device, like write().
      if (window.MC_LOG && typeof window.MC_LOG.writeStore === 'function') window.MC_LOG.writeStore('mc_activity', _v);
      else localStorage.setItem('mc_activity', _v);
    } catch (e) {}
  }

  function fmt(s) {
    s = Math.max(0, Math.round(s));
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }

  function all(routineId) {
    return read().filter(function (e) { return e.routineId === routineId; });
  }
  // What a best result is depends on the workout (conditioning-data.js `best`):
  // 'time' = fastest, 'reps' = most, per level; '' = no best, because a
  // fixed-length workout's "fastest" only means something was skipped.
  function ruleOf(routineId, variant) {
    var r = routines().filter(function (x) { return x.id === routineId; })[0];
    if (!r) return 'time';
    var b = r.best;
    if (b && typeof b === 'object') b = b[variant || ''];
    return b || '';
  }
  function bestIn(entries, rule) {
    var b = null;
    entries.forEach(function (e) {
      if (rule === 'time' && e.complete !== false && e.timeSec > 0 && (!b || e.timeSec < b.timeSec)) b = e;
      if (rule === 'reps' && e.reps > 0 && (!b || e.reps > b.reps)) b = e;
    });
    return b;
  }
  function best(routineId, variant) {
    return bestIn(all(routineId).filter(function (e) { return (e.variant || '') === (variant || ''); }), ruleOf(routineId, variant));
  }
  function bestLabel(e, rule, unit) {
    return (rule === 'reps' ? e.reps + ' ' + (unit || 'reps') : fmt(e.timeSec)) + (e.variant ? ' · ' + e.variant : '');
  }
  // `opts.name` names a session that has no Conditioning Corner routine of its
  // own (a program's cardio day); a registered routine's name still wins.
  // `opts.done`: finished on its page, so it is kept even with no clock time.
  function log(routineId, timeSec, opts) {
    opts = opts || {};
    timeSec = Math.max(0, Math.round(Number(timeSec) || 0));
    if (!routineId || !(timeSec > 0 || opts.done)) return null;
    var iso = new Date().toISOString();
    var entry = { id: routineId + '|' + iso, routineId: routineId, date: iso, timeSec: timeSec };
    if (opts.variant) entry.variant = String(opts.variant);
    if (opts.reps > 0) entry.reps = Math.round(opts.reps);
    if (opts.complete === false) entry.complete = false;
    if (opts.drills) entry.drills = opts.drills;
    var a = read();
    a.unshift(entry);
    write(a.slice(0, 500));

    // Also write to the shared workout log so the calendar and logs page see it
    try {
      var r = routines().filter(function (x) { return x.id === routineId; })[0];
      var srcProg = '';
      try { srcProg = sessionStorage.getItem('mc_cond_src_prog') || ''; } catch (e) {}
      var wlEntry = {
        id: routineId + '|' + iso,
        pageId: routineId,
        workoutName: ((r && r.name) ? r.name : (opts.name ? String(opts.name) : routineId)) + (entry.variant ? ' — ' + entry.variant : ''),
        date: iso,
        time: new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }),
        duration: fmt(timeSec),
        sets: [],
        prs: 0,
        setsChecked: 0,
        type: 'conditioning',
        timeSec: timeSec,
        programId: srcProg
      };
      if (entry.reps) wlEntry.reps = entry.reps;
      Object.keys(opts.extra || {}).forEach(function (k) { if (k === 'setsChecked' || !(k in wlEntry)) wlEntry[k] = opts.extra[k]; });
      // R1 / D-38: the one append (shape guard, cap, id, storage-full warning).
      MC_LOG.appendWorkout(wlEntry);
      try { sessionStorage.removeItem('mc_cond_src_prog'); } catch (e) {}
    } catch (e) {}

    markActivityDay();
    try { if (window.MC_SYNC && MC_SYNC.push) MC_SYNC.push(); } catch (e) {}
    return entry;
  }

  window.MCCond = { log: log, best: best, all: all, fmt: fmt };

  // The clock for a page that keeps none of its own: it starts when the
  // session goes live and clears when the page is reset.
  var liveSince = 0;
  function watchLive() {
    if (typeof window.MC_SESSION_LIVE !== 'function') return;
    var live = false;
    try { live = !!window.MC_SESSION_LIVE(); } catch (e) {}
    if (!live) liveSince = 0; else if (!liveSince) liveSince = Date.now();
  }
  document.addEventListener('click', function () { setTimeout(watchLive, 0); }, true);

  document.addEventListener('mc:cond-session-done', function (ev) {
    var d = (ev && ev.detail) || {};
    if (!d.routineId) return;
    var secs = Number(d.timeSec) || (liveSince ? (Date.now() - liveSince) / 1000 : 0);
    secs = Math.min(5 * 3600, Math.round(secs));
    var rule = ruleOf(d.routineId, d.variant), prev = best(d.routineId, d.variant);
    var e = log(d.routineId, secs, { done: true, variant: d.variant, reps: d.reps,
      complete: d.complete, drills: d.drills, extra: d.extra });
    if (!e) return;
    liveSince = 0;
    var r = routines().filter(function (x) { return x.id === d.routineId; })[0] || {};
    var now = best(d.routineId, d.variant);
    var msg = '🏁 Saved to History' + (secs ? ' — ' + fmt(secs) : '') + '.';
    if (now && now.id === e.id) {
      msg = prev ? '🏆 New best: ' + bestLabel(e, rule, r.unit) + '. Before: ' + bestLabel(prev, rule, r.unit).split(' · ')[0] + '.'
        : '🏁 Saved. Your first result: ' + bestLabel(e, rule, r.unit) + '.';
    }
    try { toast(msg); } catch (x) {}
    paintBar(r, true);
  });

  // ---- routines lookup ------------------------------------------------------
  function routines() {
    var out = [];
    if (typeof CONDITIONING === 'undefined') return out;
    CONDITIONING.subcategories.forEach(function (sub) {
      (sub.routines || []).forEach(function (r) { if (r.id) out.push(r); });
    });
    return out;
  }
  function byHref(href) {
    var base = (href || '').split('?')[0].split('/').pop();
    return routines().filter(function (r) { return r.href === base; })[0] || null;
  }

  // ---- PB pills on routine links ---------------------------------------------
  // "Last done" beside the PB (app-areas-roadmap.md A6): read from the same
  // log, so no new store. Calendar days, local time.
  function agoLabel(iso) {
    var d = new Date(iso); if (isNaN(d)) return '';
    var t = new Date(); t.setHours(0, 0, 0, 0);
    var day = new Date(d); day.setHours(0, 0, 0, 0);
    var n = Math.round((t - day) / 864e5);
    if (n <= 0) return 'Last done today';
    if (n === 1) return 'Last done yesterday';
    if (n <= 60) return 'Last done ' + n + ' days ago';
    return 'Last done ' + d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }
  // A card has room for one best: the level trained most recently that has one.
  function shownBest(r, list) {
    var seen = {}, out = null;
    list.slice().sort(function (a, b) { return a.date < b.date ? 1 : -1; }).some(function (e) {
      var v = e.variant || '';
      if (seen[v]) return false;
      seen[v] = 1;
      var rule = ruleOf(r.id, v);
      var b = bestIn(list.filter(function (x) { return (x.variant || '') === v; }), rule);
      if (b) out = { e: b, label: bestLabel(b, rule, r.unit) };
      return !!out;
    });
    return out;
  }
  // ONE read of the log per pass, folded into best + last per routine.
  // decorate() re-runs on every DOM change, and a read per routine per pass
  // put mm-p1.html over the perf gate's storageReads budget (43 vs 26).
  function decorate() {
    var byId = {};
    read().forEach(function (e) {
      if (e && e.routineId) (byId[e.routineId] || (byId[e.routineId] = [])).push(e);
    });
    routines().forEach(function (r) {
      var list = byId[r.id]; if (!list) return;
      var b = shownBest(r, list), last = null;
      list.forEach(function (e) { if (e.date && (!last || e.date > last)) last = e.date; });
      if (!b && !last) return;
      document.querySelectorAll('a[href="' + r.href + '"]').forEach(function (a) {
        // A card with a chip row gets its pills there, so they read as facts.
        var host = a.querySelector('.cond-stats') || a;
        if (b && !a.querySelector('.mcc-pb')) {
          var pill = document.createElement('span');
          pill.className = 'mcc-pb';
          pill.textContent = '🏆 Best ' + b.label;
          host.appendChild(pill);
        }
        if (last && !a.querySelector('.mcc-last')) {
          var l = document.createElement('span');
          l.className = 'mcc-last';
          l.textContent = agoLabel(last);
          host.appendChild(l);
        }
      });
    });
  }

  // ---- action bar on the challenge page itself --------------------------------
  var bar = null;
  function paintBar(r, saved) {
    if (!bar || !r || !r.id) return;
    var b = shownBest(r, all(r.id)), list = all(r.id);
    bar.querySelector('.mcc-best').textContent = b ? '🏆 Best ' + b.label
      : (list.length ? agoLabel(list[0].date) : 'No result yet');
    // Already saved on this visit: a second tap would log it twice.
    var btn = bar.querySelector('.mcc-log');
    btn.disabled = !!saved;
    btn.textContent = saved ? '✓ Saved' : '🏁 Log result';
  }
  function injectBar() {
    var page = (location.pathname.split('/').pop() || '');
    var r = byHref(page);
    if (!r) return;

    bar = document.createElement('div');
    bar.className = 'mcc-bar';
    bar.innerHTML = '<button class="mcc-btn mcc-log" type="button"></button><span class="mcc-best"></span>';
    paintBar(r, false);
    document.body.appendChild(bar);
    document.body.classList.add('mcc-has-bar');

    // some challenge pages ship their own fixed Finish bar — sit above it
    // Measured, not assumed (fleet audit B-TAP-002/B-TAP-503): a fixed 74px
    // lift cleared only a one-row Finish bar, and the ones with a progress
    // line ("0 / 7 steps") are up to ~145px tall, so they covered both
    // buttons. Sit on the top edge of the Finish bar's outermost fixed box.
    // D2 (dock-roadmap.md): the dock stacks this bar over every other bottom
    // bar and reserves the room for both; the measured lift below remains
    // only for a page where mc-dock.js has not loaded.
    if (window.MC_DOCK) { window.MC_DOCK.stack(bar); }
    var watched = null;
    function liftAboveFw() {
      if (window.MC_DOCK) { window.MC_DOCK.stack(bar); return; }
      var fw = document.querySelector('.fw-bar');
      if (!fw) return;
      var box = fw, n = fw.parentElement;
      while (n && n !== document.body) {
        if (getComputedStyle(n).position === 'fixed') box = n;
        n = n.parentElement;
      }
      var r = box.getBoundingClientRect();
      if (!r.height) return;
      bar.classList.add('mcc-raised');
      bar.style.bottom = Math.max(0, Math.round(window.innerHeight - r.top)) + 'px';
      if (window.ResizeObserver && watched !== box) {
        watched = box;
        new ResizeObserver(liftAboveFw).observe(box);
      }
    }
    liftAboveFw();
    [400, 1200, 2500].forEach(function (d) { setTimeout(liftAboveFw, d); });
    window.addEventListener('resize', liftAboveFw);

    // Only real mm:ss, or whole minutes, up to five hours (fleet audit
    // B-TAP-003): "1.5" used to log as 1:00 and become the PB, "99:99" as
    // 99:00, and "9999" as 9999:00. Anything else is 0, which validate refuses.
    function parseTime(v) {
      var m = String(v || '').trim().match(/^(\d{1,3})(?::([0-5]\d))?$/);
      if (!m) return 0;
      var secs = parseInt(m[1], 10) * 60 + (m[2] ? parseInt(m[2], 10) : 0);
      return secs <= 5 * 3600 ? secs : 0;
    }
    bar.querySelector('.mcc-log').addEventListener('click', function () {
      MCInputSheet.prompt({
        title: 'Log result',
        label: 'Finish time for "' + r.name + '"',
        placeholder: 'mm:ss, e.g. 41:32',
        validate: function (v) { return (parseTime(v) > 0) ? null : 'Use mm:ss — e.g. 41:32'; }
      }).then(function (v) {
        var secs = parseTime(v), rule = ruleOf(r.id, ''), prev = best(r.id);
        log(r.id, secs);
        toast(rule !== 'time' ? '🏁 Logged ' + fmt(secs) + '.'
          : prev && secs < prev.timeSec ? '🏆 New best: ' + fmt(secs) + '. Before: ' + fmt(prev.timeSec) + '.'
          : '🏁 Logged ' + fmt(secs) + (prev ? '. Best stays ' + fmt(prev.timeSec) + '.' : '. That is the time to beat.'));
        paintBar(r, true);
      }, function () {});
    });
  }

  function injectCSS() {
    if (document.getElementById('mccCss')) return;
    var st = document.createElement('style');
    st.id = 'mccCss';
    st.textContent =
      '.mcc-pb{display:inline-block;margin-top:8px;font-size:11px;font-weight:900;color:#fbbf24;' +
        'background:rgba(212,175,55,0.12);border:1px solid rgba(212,175,55,0.3);border-radius:6px;' +
        'padding:2px 8px;letter-spacing:0.04em;}' +
      '.mcc-last{display:inline-block;margin-top:8px;font-size:11px;font-weight:700;color:var(--muted,#a59d90);' +
        'border:1px solid var(--border-dim,rgba(255,255,255,0.12));border-radius:6px;padding:2px 8px;}' +
      '.cond-stats .mcc-pb,.cond-stats .mcc-last{margin-top:0;}' +
      '.mcc-bar{position:fixed;bottom:0;left:0;right:0;z-index:60;display:flex;gap:8px;align-items:center;' +
        'padding:10px 14px calc(10px + env(safe-area-inset-bottom));background:rgba(10,10,10,0.96);' +
        '-webkit-backdrop-filter:blur(14px);backdrop-filter:blur(14px);border-top:1px solid rgba(255,255,255,0.08);}' +
      'body.mcc-has-bar{padding-bottom:86px;}' +
      'body.mcc-has-bar .mc-nav{display:none;}' +
      '.mcc-bar.mcc-raised{bottom:74px;border-radius:14px 14px 0 0;}' +
      '.mcc-btn{flex-shrink:0;min-height:48px;display:inline-flex;align-items:center;justify-content:center;padding:11px 14px;border-radius:11px;font-size:13px;font-weight:900;' +
        'text-decoration:none;border:none;cursor:pointer;font-family:inherit;-webkit-tap-highlight-color:transparent;}' +
      '.mcc-log{background:rgba(255,255,255,0.07);border:1px solid rgba(255,255,255,0.14);color:#ede7d9;}' +
      '.mcc-best{margin-left:auto;font-size:12px;font-weight:800;color:#fbbf24;text-align:right;}' +
      '.mcc-log:disabled{opacity:0.7;cursor:default;}' +
      // result toast (replaces a blocking alert() for the post-log PB message)
      '.mcc-toast{position:fixed;left:50%;bottom:calc(84px + env(safe-area-inset-bottom));z-index:1360;' +
        'transform:translate(-50%,16px);max-width:calc(100vw - 32px);text-align:center;' +
        'padding:12px 16px;background:#0e0e0e;color:#ede7d9;' +
        'border:1px solid rgba(255,255,255,0.1);border-radius:14px;' +
        'box-shadow:0 8px 28px rgba(0,0,0,0.55);font-size:13.5px;font-weight:700;' +
        'opacity:0;pointer-events:none;transition:opacity 200ms ease,transform 200ms ease;}' +
      '.mcc-toast.show{opacity:1;transform:translate(-50%,0);}';
    document.head.appendChild(st);
  }

  function toast(msg) {
    var t = document.createElement('div');
    t.className = 'mcc-toast';
    t.textContent = msg;
    document.body.appendChild(t);
    requestAnimationFrame(function () { t.classList.add('show'); });
    setTimeout(function () {
      t.classList.remove('show');
      setTimeout(function () { t.remove(); }, 300);
    }, 3200);
  }

  function init() {
    injectCSS();
    decorate();
    injectBar();
    // dashboard renders conditioning cards late + re-renders on tab switches
    var mo = new MutationObserver(function () {
      clearTimeout(init._t);
      init._t = setTimeout(decorate, 150);
    });
    mo.observe(document.body, { childList: true, subtree: true });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
