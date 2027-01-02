/* ==========================================================================
   mc-focus.js — the full-screen exercise view (fullscreen-session-roadmap F1)
   --------------------------------------------------------------------------
   Tapping an exercise in today's list opens it full-screen. The list stays
   the overview; this is where sets are logged. Owner decisions, 2026-12-03:
   always on (no compact-card setting), the bottom nav hidden while open, the
   Hybrid layout (every set of the lift visible, plus one pinned Log button
   that logs the next open set as shown), and supersets / tri-sets keep
   today's grouped card inside the full-screen shell.

   The real card is PROMOTED IN PLACE (position:fixed), never moved or
   copied. mc-setlog.js walks siblings to find the next exercise
   (nextTopUnit()), and every engine, store and gate keys off the card where
   it is, so a moved or cloned card would break the day. Logging is the
   card's own ✓ buttons: the Log button clicks the next one, so a set logged
   here is the same set, through the same onCheck(), as one logged in the
   list. Nothing here writes a store.

   Opening follows the athlete's tap on an exercise strip (.mcl-strip).
   Nothing opens on its own: not at load, not on a session restore. While
   open, the view follows mc-setlog.js — its auto-advance after a finished
   exercise (setActiveCard(next)) moves the view to the next exercise, and a
   unit that closes (header tap, Collapse, the day's last set) closes the
   view. That following is a 250ms poll that runs ONLY while the view is
   open: a MutationObserver over the list would fire on every row repaint,
   which the perf gate (measure-session.js) exists to stop.

   History follows mc-sheet.js's contract: an entry is pushed on open, an
   on-screen close marks it spent (replaceState {mcSpent:1}), the phone's
   Back closes the view, and a reload spends it (mc-sheet.js recognises the
   {mcSheet} key at load).

   Replaces guided mode (mc-guided.js, retired with this file): one exercise
   at a time, auto-advance, nothing else on screen.

   F2 · Rest Takeover: while the view is open and TMR runs a rest, the
   screen below the top bar is the rest (#mcfRest): the countdown, ±15s,
   what is up next, Skip rest and Show sets. It keeps no clock of its own;
   it reads TMR on the same 250ms poll and calls TMR.adjust() / TMR.stop().

   window.MC_FOCUS:
     open(unit)  open full-screen on a card / superset (its strip's job)
     close()     back to the list (the exercise stays open there)
     isOpen()    true while the view is open
     current()   the promoted top-level unit, or null
   ========================================================================== */
(function () {
  'use strict';
  if (typeof window === 'undefined' || window.MC_FOCUS) return;

  var TOP_SEL = '.ex-card, .ss-card, .ex-item';
  var STATE = 'mc-focus';
  var ANC_PROPS = ['transform', 'filter', 'perspective', 'backdropFilter', 'webkitBackdropFilter'];

  var isOpen = false;
  var cur = null;
  var poll = null;
  var ancs = [];
  var ui = null;
  var last = {};

  function topOf(el) {
    if (!el || !el.closest) return null;
    return el.closest('.ss-card') || el.closest('.ex-card, .ex-item');
  }
  function legsOf(unit) {
    if (unit && unit.classList.contains('ss-card')) {
      var l = unit.querySelectorAll('.ss-ex');
      if (l.length) return Array.prototype.slice.call(l);
    }
    return unit ? [unit] : [];
  }
  function isShown(el) { return !!(el && el.getClientRects().length); }
  // A unit this logger adopted (it carries a strip) and that is on screen —
  // a page that renders every day keeps the other days display:none.
  function units() {
    var out = [];
    var all = document.querySelectorAll(TOP_SEL);
    for (var i = 0; i < all.length; i++) {
      var u = all[i];
      if (topOf(u) !== u) continue;
      if (!u.querySelector('.mcl-strip')) continue;
      // Finished exercises fold behind one row in the list, but they still count here.
      if (u !== cur && !isShown(u) && !(u.classList.contains('mcl-folded') && isShown(u.parentElement))) continue;
      out.push(u);
    }
    return out;
  }
  // The exercise to go on to: the next one with sets left. ‹ and › reach every one.
  function nextUnit(unit) {
    var us = units(), i = us.indexOf(unit);
    return i < 0 ? null : us.slice(i + 1).filter(function (u) { return !isDone(u); })[0] || null;
  }
  function isCollapsed(unit) {
    return legsOf(unit).every(function (l) { return l.classList.contains('mcl-collapsed'); });
  }
  function isDone(unit) {
    return legsOf(unit).every(function (l) {
      return l.__mclDone || l.classList.contains('checked') || (l.dataset && l.dataset.mcSkipped === '1');
    });
  }
  function nameOf(unit) {
    var hdr = unit.classList.contains('ss-card') && unit.querySelector('.ss-header');
    var lbl = hdr && (hdr.querySelector('.ss-label, .ss-title, .ss-tag') || hdr);
    var nm = lbl || unit.querySelector('.mcl-strip-name, .a-name, .ex-name, .ss-name');
    var t = nm ? nm.textContent.replace(/\s+/g, ' ').trim() : '';
    return t.length > 60 ? t.slice(0, 57) + '…' : t;
  }

  // ---- the next set the athlete owes in THIS unit ---------------------------
  // Round order in a group: the leg with the fewest sets done, earliest leg
  // first — mc-setlog.js's nextOpenSet() rule, kept inside the unit so the
  // Log button never reaches into the next exercise.
  function nextSet(unit) {
    var best = null;
    legsOf(unit).forEach(function (leg) {
      if (leg.dataset && leg.dataset.mcSkipped === '1') return;
      var rows = leg.querySelectorAll('.mcl-row');
      for (var i = 0; i < rows.length; i++) {
        var ck = rows[i].querySelector('.mcl-ck');
        if (ck && !ck.classList.contains('done')) {
          if (!best || i < best.idx) best = { leg: leg, row: rows[i], ck: ck, idx: i };
          return;
        }
      }
    });
    return best;
  }
  function fieldVal(row, sel) {
    var f = row.querySelector(sel);
    if (!f) return '';
    // The button names what a tap will save, and a hint in a weight box is not saved.
    return String(f.value || (sel === '.mcl-w' ? '' : f.placeholder) || '').trim();
  }
  function logLabel(unit) {
    var s = nextSet(unit);
    if (!s) {
      return { text: nextUnit(unit) ? 'Next exercise' : 'Back to the list', set: null };
    }
    var letter = '';
    if (s.leg !== unit) {
      var n = s.leg.querySelector('.ss-num');
      letter = n ? n.textContent.trim() + ' · ' : '';
    }
    var w = fieldVal(s.row, '.mcl-w'), r = fieldVal(s.row, '.mcl-r');
    var num = s.row.querySelector('.mcl-num');
    var sn = num ? num.textContent.trim() : String(s.idx + 1);
    var wr = (w && /\d/.test(w) && r && /\d/.test(r)) ? ' · ' + w + ' × ' + r : '';
    return { text: 'Log ' + letter + 'set ' + sn + wr, set: s };
  }

  // ---- UI -----------------------------------------------------------------
  function injectCSS() {
    if (document.getElementById('mcfCss')) return;
    var st = document.createElement('style');
    st.id = 'mcfCss';
    st.textContent =
      'body.mcf-on{overflow:hidden;}' +
      'body.mcf-on .mc-nav,body.mcf-on .sshop-buffer,body.mcf-on .fw-bar,' +
      'body.mcf-on .mc-theme-toggle-float{display:none!important;}' +
      // F3 field check: a first-run tip (mc-hints.js) is drawn in PAGE
      // coordinates beside the control it explains, so once that card is
      // promoted it points at nothing and floats over the set rows. On a
      // 320x568 phone its ✕ (which takes taps on purpose) landed on the set
      // ✓ column of pmc-workout's first exercise: the first tap on ✓
      // dismissed the tip and logged nothing. Tips are list furniture.
      'body.mcf-on .mc-hint{display:none!important;}' +
      '#mcfScrim{position:fixed;left:0;right:0;bottom:0;top:var(--mcf-top,0px);' +
        'background:var(--body-bg);z-index:var(--z-focus,90);display:none;}' +
      'body.mcf-on #mcfScrim{display:block;}' +
      '#mcfBar,#mcfActs{position:fixed;left:0;right:0;z-index:var(--z-focus-card,91);' +
        'background:var(--body-bg);display:none;box-sizing:border-box;}' +
      'body.mcf-on #mcfBar,body.mcf-on #mcfActs{display:block;}' +
      '#mcfBar{top:var(--mcf-top,0px);padding:calc(8px + var(--mcf-pad,0px)) 16px 8px;' +
        'border-bottom:1px solid rgba(255,255,255,0.06);}' +
      '.mcf-row{display:flex;align-items:center;gap:12px;}' +
      '.mcf-btn{appearance:none;-webkit-appearance:none;font:inherit;margin:0;padding:0;' +
        'min-width:48px;height:48px;border-radius:var(--r-pill);border:1px solid rgba(255,255,255,0.12);' +
        'background:var(--card-bg);color:var(--text);display:inline-flex;align-items:center;' +
        'justify-content:center;cursor:pointer;touch-action:manipulation;' +
        '-webkit-tap-highlight-color:transparent;font-size:var(--fs-2xl);font-weight:800;}' +
      '.mcf-btn:active{transform:scale(0.96);}' +
      '.mcf-btn[disabled]{opacity:0.35;cursor:default;}' +
      '.mcf-btn:focus-visible{outline:2px solid var(--accent);outline-offset:2px;}' +
      '.mcf-ttl{flex:1;min-width:0;}' +
      '.mcf-pos{font-size:var(--fs-sm);font-weight:800;color:var(--muted);letter-spacing:0.04em;}' +
      '.mcf-name{font-size:var(--fs-lg);font-weight:800;color:var(--text);white-space:nowrap;' +
        'overflow:hidden;text-overflow:ellipsis;}' +
      '.mcf-seg{display:flex;gap:4px;margin-top:8px;}' +
      '.mcf-seg span{flex:1;height:4px;border-radius:var(--r-xs);background:rgba(255,255,255,0.12);}' +
      '.mcf-seg span.is-done{background:var(--success);}' +
      '.mcf-seg span.is-cur{background:var(--accent);}' +
      '#mcfActs{bottom:var(--mcf-bot,0px);padding:12px 16px calc(12px + env(safe-area-inset-bottom,0px));' +
        'border-top:1px solid rgba(255,255,255,0.06);}' +
      'body.mcf-rest #mcfActs{padding-bottom:12px;}' +
      '.mcf-acts{display:grid;grid-template-columns:56px 1fr 56px;gap:8px;align-items:center;}' +
      '.mcf-acts .mcf-btn{height:56px;}' +
      '.mcf-log{appearance:none;-webkit-appearance:none;font:inherit;margin:0;height:56px;' +
        'border:0;border-radius:var(--r-pill);background:var(--accent);color:var(--ink-3);' +
        'font-size:var(--fs-xl);font-weight:900;padding:0 16px;cursor:pointer;' +
        'touch-action:manipulation;-webkit-tap-highlight-color:transparent;white-space:nowrap;' +
        'overflow:hidden;text-overflow:ellipsis;}' +
      '.mcf-log:active{transform:scale(0.98);}' +
      '.mcf-log:focus-visible{outline:2px solid var(--text);outline-offset:2px;}' +
      '.mcf-log.is-next{background:var(--card-bg);color:var(--text);border:1px solid var(--accent);}' +
      // The promoted card. Every !important beats a page's own card rules;
      // none of them survives close(), which only removes the class.
      '.mcf-cur{position:fixed!important;top:var(--mcf-card-top,120px)!important;' +
        'bottom:var(--mcf-card-bot,96px)!important;left:0!important;right:0!important;' +
        'width:auto!important;max-width:none!important;height:auto!important;max-height:none!important;' +
        'margin:0!important;transform:none!important;animation:none!important;' +
        'z-index:var(--z-focus-card,91)!important;overflow-y:auto!important;' +
        'overscroll-behavior:contain;-webkit-overflow-scrolling:touch;' +
        'border-radius:0!important;box-sizing:border-box!important;padding-bottom:24px!important;' +
        'content-visibility:visible!important;contain:none!important;}' +
      // An ancestor that makes a containing block or a stacking context would
      // trap the fixed card inside the list (mc-focus.js marks only those).
      '.mcf-anc{transform:none!important;filter:none!important;perspective:none!important;' +
        'backdrop-filter:none!important;-webkit-backdrop-filter:none!important;' +
        'contain:none!important;will-change:auto!important;z-index:auto!important;' +
        'isolation:auto!important;content-visibility:visible!important;opacity:1!important;}' +
      // Bigger targets for the set rows: every set is on screen and the
      // whole screen is the card, so the rows can be the size of a thumb.
      '.mcf-cur .mcl-row{grid-template-columns:32px 1fr 1fr 56px;gap:10px;padding:6px 2px;}' +
      '.mcf-cur .mcl-inp{min-height:56px;font-size:var(--fs-3xl);}' +
      '.mcf-cur .mcl-ck{width:56px;height:56px;}' +
      '.mcf-cur .mcl-num{font-size:var(--fs-lg);}' +
      // Hide keeps its job here (check-tap-intent.js CLOSE): it folds the
      // exercise to its strip, which ends the view, the same as a header tap.
      'html[data-theme="light"] #mcfBar{border-bottom-color:rgba(0,0,0,0.08);}' +
      'html[data-theme="light"] #mcfActs{border-top-color:rgba(0,0,0,0.08);}' +
      'html[data-theme="light"] .mcf-btn{border-color:rgba(0,0,0,0.14);}' +
      'html[data-theme="light"] .mcf-seg span{background:rgba(0,0,0,0.12);}' +
      'html[data-theme="light"] .mcf-seg span.is-done{background:var(--success);}' +
      'html[data-theme="light"] .mcf-seg span.is-cur{background:var(--accent);}' +
      'html[data-theme="light"] .mcf-log{color:var(--body-bg);}' +
      'html[data-theme="light"] .mcf-log.is-next{color:var(--text);}' +
      // The Tonal Bands look itself (no outlines, the band, filled fields)
      // lives in mc-setlog.css, because the list wears it too (decision 9)
      // and that sheet is in the head of every logger page. Here: only what
      // the full-screen shell adds on top of it.
      'body.mcf-on #mcfBar,body.mcf-on #mcfActs{border:0;}' +
      'body.mcf-on .mcf-btn{border-color:transparent;background:var(--mcf-fill);}' +
      'body.mcf-on .mcf-log.is-next{border:0;background:var(--mcf-fill-2);}' +
      '.mcf-log.is-wait{opacity:.55;}' +
      'body.mcf-on .mcf-cur{background:var(--body-bg)!important;box-shadow:none!important;}' +
      // ---- F2 · Rest Takeover: while a rest runs, the screen below the top
      // bar is the countdown and what comes next. The card, the Log button
      // and the rest timer's own bar / video view step aside; nothing here
      // keeps a clock of its own (every figure is read from TMR).
      '#mcfRest{position:fixed;left:0;right:0;top:var(--mcf-card-top,120px);bottom:0;' +
        'z-index:var(--z-focus-card,91);background:var(--body-bg);display:none;' +
        'flex-direction:column;align-items:stretch;justify-content:flex-start;gap:16px;box-sizing:border-box;' +
        'padding:16px 16px calc(16px + env(safe-area-inset-bottom,0px));overflow-y:auto;}' +
      'body.mcf-take #mcfRest{display:flex;}' +
      // Centred while it fits, scrolled (never squeezed) when it does not:
      // a 320x568 phone with the session toolbar up has ~400px here.
      '#mcfRest>*{flex-shrink:0;}' +
      '#mcfRest>:first-child{margin-top:auto;}#mcfRest>:last-child{margin-bottom:auto;}' +
      '@media (max-height:700px){#mcfRest{gap:12px;}}' +
      'body.mcf-take #mcfActs,body.mcf-take #timerFloat,body.mcf-take #timerVideo{display:none!important;}' +
      '.mcfr-lbl{text-align:center;font-size:var(--fs-sm);font-weight:800;letter-spacing:0.12em;' +
        'text-transform:uppercase;color:var(--muted);}' +
      '.mcfr-time{text-align:center;font-size:clamp(56px,13vh,96px);line-height:1;font-weight:900;color:var(--text);' +
        'font-variant-numeric:tabular-nums;letter-spacing:-0.02em;}' +
      '.mcfr-time.is-up{color:var(--success);}' +
      '.mcfr-bar{height:8px;border-radius:var(--r-pill);background:var(--mcf-fill);overflow:hidden;}' +
      '.mcfr-bar span{display:block;height:100%;width:100%;background:var(--accent);border-radius:inherit;' +
        'transition:width 1s linear;}' +
      '.mcfr-bar.is-up span{background:var(--success);}' +
      '.mcfr-adj{display:grid;grid-template-columns:1fr 1fr;gap:8px;}' +
      '.mcfr-adj .mcf-btn{height:56px;font-size:var(--fs-lg);}' +
      '.mcfr-next{background:var(--mcf-band);border-radius:var(--r-md);padding:12px 16px;}' +
      '.mcfr-next-lbl{font-size:var(--fs-sm);font-weight:800;color:var(--muted);letter-spacing:0.04em;}' +
      '.mcfr-next-name{font-size:var(--fs-lg);font-weight:800;color:var(--text);margin-top:4px;' +
        'white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}' +
      '.mcfr-next-set{font-size:var(--fs-xl);font-weight:900;color:var(--text);margin-top:4px;' +
        'font-variant-numeric:tabular-nums;}' +
      '.mcfr-next-set:empty{display:none;}' +
      '.mcfr-skip{width:100%;}' +
      '.mcfr-peek{appearance:none;-webkit-appearance:none;font:inherit;margin:0;min-height:48px;' +
        'border:0;background:transparent;color:var(--muted);font-size:var(--fs-md);font-weight:800;' +
        'cursor:pointer;touch-action:manipulation;-webkit-tap-highlight-color:transparent;}' +
      '.mcfr-peek:focus-visible{outline:2px solid var(--accent);outline-offset:2px;}' +
      'html[data-motion="off"] .mcfr-bar span{transition:none;}' +
      '@media (prefers-reduced-motion:reduce){.mcfr-bar span{transition:none;}}' +
      'html[data-motion="off"] .mcf-btn:active,html[data-motion="off"] .mcf-log:active{transform:none;}' +
      '@media (prefers-reduced-motion:reduce){.mcf-btn:active,.mcf-log:active{transform:none;}}';
    document.head.appendChild(st);
  }

  function build() {
    if (ui) return ui;
    injectCSS();
    var scrim = document.createElement('div');
    scrim.id = 'mcfScrim';
    scrim.setAttribute('aria-hidden', 'true');

    var bar = document.createElement('div');
    bar.id = 'mcfBar';
    bar.innerHTML =
      '<div class="mcf-row">' +
        '<button type="button" class="mcf-btn mcf-x" aria-label="Back to the exercise list">' +
          '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
          'stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>' +
        '</button>' +
        '<div class="mcf-ttl"><div class="mcf-pos"></div><div class="mcf-name"></div></div>' +
      '</div>' +
      '<div class="mcf-seg" aria-hidden="true"></div>';

    var acts = document.createElement('div');
    acts.id = 'mcfActs';
    acts.innerHTML =
      '<div class="mcf-acts">' +
        '<button type="button" class="mcf-btn mcf-prev" aria-label="Previous exercise">‹</button>' +
        '<button type="button" class="mcf-log" data-mc-one-tap></button>' +
        '<button type="button" class="mcf-btn mcf-next" aria-label="Next exercise">›</button>' +
      '</div>';

    var rest = document.createElement('div');
    rest.id = 'mcfRest';
    rest.setAttribute('role', 'region');
    rest.setAttribute('aria-label', 'Rest');
    rest.innerHTML =
      '<div class="mcfr-lbl">Rest</div>' +
      // TMR announces the start, 10 s and the end to screen readers; a
      // per-second live region here would talk over it.
      '<div class="mcfr-time" aria-hidden="true">0s</div>' +
      '<div class="mcfr-bar" aria-hidden="true"><span></span></div>' +
      '<div class="mcfr-adj">' +
        '<button type="button" class="mcf-btn mcfr-minus" aria-label="15 seconds less rest">−15s</button>' +
        '<button type="button" class="mcf-btn mcfr-plus" aria-label="15 seconds more rest">+15s</button>' +
      '</div>' +
      '<div class="mcfr-next">' +
        '<div class="mcfr-next-lbl">Up next</div>' +
        '<div class="mcfr-next-name"></div>' +
        '<div class="mcfr-next-set"></div>' +
      '</div>' +
      '<button type="button" class="mcf-log mcfr-skip">Skip rest</button>' +
      '<button type="button" class="mcfr-peek">Show sets</button>';

    document.body.appendChild(scrim);
    document.body.appendChild(bar);
    document.body.appendChild(acts);
    document.body.appendChild(rest);

    ui = {
      rest: rest, rTime: rest.querySelector('.mcfr-time'), rBar: rest.querySelector('.mcfr-bar'),
      rLbl: rest.querySelector('.mcfr-lbl'),
      rName: rest.querySelector('.mcfr-next-name'), rSet: rest.querySelector('.mcfr-next-set'),
      scrim: scrim, bar: bar, acts: acts,
      x: bar.querySelector('.mcf-x'), pos: bar.querySelector('.mcf-pos'),
      name: bar.querySelector('.mcf-name'), seg: bar.querySelector('.mcf-seg'),
      prev: acts.querySelector('.mcf-prev'), next: acts.querySelector('.mcf-next'),
      log: acts.querySelector('.mcf-log')
    };
    ui.x.addEventListener('click', function () { close('x'); });
    ui.prev.addEventListener('click', function () { step(-1); });
    ui.next.addEventListener('click', function () { step(1); });
    ui.log.addEventListener('click', onLog);
    rest.querySelector('.mcfr-minus').addEventListener('click', function () { tmrDo('adjust', -15); });
    rest.querySelector('.mcfr-plus').addEventListener('click', function () { tmrDo('adjust', 15); });
    rest.querySelector('.mcfr-skip').addEventListener('click', function () { tmrDo('stop'); });
    rest.querySelector('.mcfr-peek').addEventListener('click', function () {
      var T = tmr();
      peekFor = T ? T.startTime : null; paintRest();
      // The set just logged is the one most likely to need a fix.
      var c = cur && cur.querySelector('.mcl-ck.done');
      var all = cur ? cur.querySelectorAll('.mcl-ck.done') : [];
      if (all.length) c = all[all.length - 1];
      try { if (c) c.scrollIntoView({ block: 'center' }); } catch (e) {}
    });
    return ui;
  }

  // ---- F2 · Rest Takeover ----------------------------------------------------
  // Shown while the view is open and TMR runs a rest, unless the athlete
  // chose Show sets for THIS rest (kept by its start time, so leaving and
  // reopening the exercise mid-rest does not bring it back; the next rest
  // takes the screen again). Every figure comes from TMR (the app's one rest
  // timer); the buttons call its own adjust() / stop().
  var peekFor = null;
  function tmr() { return typeof TMR !== 'undefined' ? TMR : null; }
  function tmrDo(fn, arg) {
    var T = tmr();
    if (T && typeof T[fn] === 'function') T[fn](arg);
    paintRest();
  }
  function restRunning() {
    var T = tmr();
    return !!(T && T.isRunning && T.isRunning());
  }
  // What the athlete does after this rest: the set owed in this unit, or the
  // next exercise's first open set once this one is finished.
  function upNext() {
    var u = cur, s = u && nextSet(u);
    if (!s) {
      u = nextUnit(cur);
      if (!u) return { name: 'Last exercise of the day', set: '' };
      s = nextSet(u);
    }
    var name = nameOf(u);
    if (s && s.leg !== u) {
      var ln = s.leg.querySelector('.ss-name');
      var lt = s.leg.querySelector('.ss-num');
      if (ln) name = (lt ? lt.textContent.trim() + ' · ' : '') + ln.textContent.replace(/\s+/g, ' ').trim();
    }
    var set = '';
    if (s) {
      var w = fieldVal(s.row, '.mcl-w'), r = fieldVal(s.row, '.mcl-r');
      var num = s.row.querySelector('.mcl-num');
      set = 'Set ' + (num ? num.textContent.trim() : String(s.idx + 1)) +
        ((w && /\d/.test(w) && r && /\d/.test(r)) ? ' · ' + w + ' × ' + r : '');
    }
    return { name: name, set: set };
  }
  function paintRest() {
    if (!ui) return;
    var on = isOpen && restRunning();
    var show = on && !(peekFor != null && peekFor === tmr().startTime);
    if (document.body.classList.contains('mcf-take') !== show) {
      document.body.classList.toggle('mcf-take', show);
      if (show) measure();
    }
    if (!show) { last.rsig = ''; return; }
    var T = tmr(), rem = T.remaining(), dur = T.duration || 0;
    var up = rem != null && rem <= 0;
    var t = up ? 'Go' : T.formatTime(rem);
    var nx = upNext();
    var pct = up || !dur ? 100 : Math.max(0, Math.min(100, Math.round(rem / dur * 100)));
    var sig = t + '|' + pct + '|' + nx.name + '|' + nx.set;
    if (sig === last.rsig) return;
    last.rsig = sig;
    ui.rTime.textContent = t;
    ui.rTime.classList.toggle('is-up', up);
    ui.rLbl.textContent = up ? 'Rest is over' : 'Rest';
    ui.rBar.classList.toggle('is-up', up);
    ui.rBar.firstChild.style.width = pct + '%';
    ui.rName.textContent = nx.name;
    ui.rSet.textContent = nx.set;
  }
  document.addEventListener('mc:rest-state', function () { if (isOpen) paintRest(); });

  function setVar(name, val) {
    if (last[name] === val) return;
    last[name] = val;
    document.documentElement.style.setProperty(name, val);
  }
  // Where the view's own furniture sits. Measured, not assumed: the session
  // toolbar (mc-summary.js) appears with the first tick and its height
  // carries the top inset; the rest timer's bar (#timerFloat) comes and goes.
  function measure() {
    var tb = document.querySelector('.prog-bar-wrap.mcs-stat');
    var top = 0;
    if (tb && isShown(tb)) {
      var r = tb.getBoundingClientRect();
      if (r.top <= 1 && r.bottom > 3) top = Math.round(r.bottom);
    }
    setVar('--mcf-top', top + 'px');
    setVar('--mcf-pad', top ? '0px' : 'env(safe-area-inset-top, 0px)');
    var tf = document.getElementById('timerFloat');
    var tfOn = !!(tf && getComputedStyle(tf).display !== 'none' && tf.offsetHeight);
    setVar('--mcf-bot', tfOn ? tf.offsetHeight + 'px' : '0px');
    if (document.body.classList.contains('mcf-rest') !== tfOn) document.body.classList.toggle('mcf-rest', tfOn);
    setVar('--mcf-card-top', Math.round(ui.bar.getBoundingClientRect().bottom) + 'px');
    setVar('--mcf-card-bot', Math.round(window.innerHeight - ui.acts.getBoundingClientRect().top) + 'px');
  }

  function markAncestors(unit) {
    clearAncestors();
    for (var a = unit.parentElement; a && a !== document.body && a !== document.documentElement; a = a.parentElement) {
      var cs = getComputedStyle(a);
      var trap = ANC_PROPS.some(function (p) { return cs[p] && cs[p] !== 'none'; }) ||
        (cs.contain && cs.contain !== 'none') ||
        (cs.willChange && cs.willChange !== 'auto') ||
        (cs.zIndex !== 'auto' && cs.position !== 'static') ||
        parseFloat(cs.opacity) < 1 || cs.isolation === 'isolate' ||
        (cs.contentVisibility && cs.contentVisibility !== 'visible');
      if (trap) { a.classList.add('mcf-anc'); ancs.push(a); }
    }
  }
  function clearAncestors() {
    ancs.forEach(function (a) { a.classList.remove('mcf-anc'); });
    ancs = [];
  }

  // The band: the row of the set the athlete owes (a single lift), or the
  // whole leg that set belongs to (a superset / tri-set). Checked on every
  // paint, before the signature, because a row repaint can drop the class
  // while nothing the signature reads has changed.
  function clearBand() {
    if (last.now) last.now.classList.remove('mcf-now');
    if (last.leg) last.leg.classList.remove('mcf-band-leg');
    last.now = last.leg = null;
  }
  function markBand() {
    var s = cur && nextSet(cur);
    var row = s ? s.row : null;
    var leg = s && s.leg !== cur ? s.leg : null;
    if (row === last.now && leg === last.leg &&
        (!row || row.classList.contains('mcf-now')) &&
        (!leg || leg.classList.contains('mcf-band-leg'))) return;
    clearBand();
    if (row) row.classList.add('mcf-now');
    if (leg) leg.classList.add('mcf-band-leg');
    last.now = row; last.leg = leg;
  }
  function paint() {
    if (!cur) return;
    markBand();
    var us = units(), i = us.indexOf(cur);
    var pos = (i >= 0 ? (i + 1) : '–') + ' / ' + us.length;
    var nm = nameOf(cur);
    var lab = logLabel(cur);
    var segSig = us.map(function (u) { return u === cur ? 'c' : (isDone(u) ? 'd' : 'o'); }).join('');
    var sig = pos + '|' + nm + '|' + lab.text + '|' + segSig;
    if (sig === last.sig) return;
    last.sig = sig;
    ui.pos.textContent = 'Exercise ' + pos;
    ui.name.textContent = nm;
    ui.log.textContent = lab.text;
    ui.log.classList.toggle('is-next', !lab.set);
    ui.prev.disabled = i <= 0;
    ui.next.disabled = i < 0 || i >= us.length - 1;
    if (ui.seg.children.length !== us.length) {
      ui.seg.innerHTML = us.map(function () { return '<span></span>'; }).join('');
    }
    for (var k = 0; k < us.length; k++) {
      var c = segSig.charAt(k);
      ui.seg.children[k].className = c === 'c' ? 'is-cur' : (c === 'd' ? 'is-done' : '');
    }
  }

  // ---- open / switch / close ----------------------------------------------
  function promote(unit) {
    if (cur && cur !== unit) { cur.classList.remove('mcf-cur'); clearBand(); }
    cur = unit;
    markAncestors(unit);
    unit.classList.add('mcf-cur');
    unit.scrollTop = 0;
    last.sig = '';
    paint();
  }
  function markResume(unit) {
    var prev = document.querySelectorAll('.mcf-resume');
    for (var i = 0; i < prev.length; i++) if (prev[i] !== unit) prev[i].classList.remove('mcf-resume');
    if (unit) unit.classList.add('mcf-resume');
  }
  function open(unit) {
    unit = topOf(unit) || unit;
    if (!unit || !unit.querySelector('.mcl-strip')) return false;
    build();
    if (!isOpen) {
      isOpen = true;
      document.body.classList.add('mcf-on');
      try {
        var st = history.state;
        if (st && st.mcSpent) history.replaceState({ mcSheet: STATE }, '');
        else if (!(st && st.mcSheet === STATE)) history.pushState({ mcSheet: STATE }, '');
      } catch (e) {}
      poll = setInterval(tick, 250);
    }
    measure();
    promote(unit);
    markResume(null);
    measure();
    paintRest();
    return true;
  }
  function close(how) {
    if (!isOpen) return;
    isOpen = false;
    clearInterval(poll); poll = null;
    var was = cur;
    if (was) was.classList.remove('mcf-cur');
    clearBand();
    clearAncestors();
    document.body.classList.remove('mcf-on', 'mcf-rest', 'mcf-take');
    last.rsig = '';
    cur = null;
    last.sig = '';
    if (how !== 'pop') {
      try { if (history.state && history.state.mcSheet === STATE) history.replaceState({ mcSpent: 1 }, ''); } catch (e) {}
    }
    // ✕ and Back fold the exercise back to its row (decision 9): the list
    // is the overview, and a row tap opens full screen again at the next
    // set. An unfinished one is marked to resume. MC_FOCUS.close() (gates,
    // other modules) leaves the card open in the list, as before.
    if (was && (how === 'x' || how === 'pop')) {
      var U = window.MCSetlogUtil;
      if (U && U.closeUnit) U.closeUnit(was);
      markResume(isDone(was) ? null : was);
    }
    if (was) {
      try { was.scrollIntoView({ block: 'center' }); } catch (e) {}
    }
  }

  // Follow mc-setlog.js while open: its auto-advance moves .active to the
  // next exercise; a unit folded back to its strip ends the view.
  function tick() {
    if (!isOpen || !cur) return;
    if (!document.body.contains(cur)) { close('auto'); return; }
    if (document.querySelector('.mc-reordering')) { close('auto'); return; }
    var act = document.querySelector('.ex-card.active, .ss-ex.active, .ex-item.active');
    var top = act && topOf(act);
    if (top && top !== cur && !isCollapsed(top) && top.querySelector('.mcl-strip')) {
      var wasNext = ui.log.classList.contains('is-next');
      promote(top);
      if (wasNext) holdLog();
    } else if (isCollapsed(cur)) {
      close('auto');
      return;
    }
    measure();
    paint();
    paintRest();
  }

  function stripOf(unit) {
    var leg = legsOf(unit)[0];
    return leg && leg.querySelector('.mcl-strip');
  }
  // Prev / Next go through the exercise's own strip, the one path that
  // opens a card (setActiveCard() builds its rows and folds the others).
  function step(dir) {
    var us = units();
    goTo(us[us.indexOf(cur) + dir]);
  }
  function goTo(t) {
    if (!t) return;
    var s = stripOf(t);
    if (s) s.click();
    else open(t);
  }
  // The app moved on by itself, so "Next exercise" has just become "Log set 1"
  // under a finger already on its way down: that tap logged a set nobody did
  // (F-031). The button rests, dimmed, for a second.
  var LOG_HOLD_MS = 1000, holdTimer = null;
  function holdLog() {
    clearTimeout(holdTimer);
    ui.log.classList.add('is-wait');
    ui.log.setAttribute('aria-disabled', 'true');
    holdTimer = setTimeout(function () {
      ui.log.classList.remove('is-wait');
      ui.log.removeAttribute('aria-disabled');
    }, LOG_HOLD_MS);
  }
  function onLog() {
    if (!cur || ui.log.classList.contains('is-wait')) return;
    var lab = logLabel(cur);
    if (lab.set) {
      try { lab.set.row.scrollIntoView({ block: 'nearest' }); } catch (e) {}
      lab.set.ck.click();
      // In a group the next set is often another movement further down the
      // card (A1 → B1): bring it on screen, inside the card's own scroll.
      setTimeout(function () {
        last.sig = ''; paint();
        var n = cur && nextSet(cur);
        if (!n) return;
        var r = n.row.getBoundingClientRect(), c = cur.getBoundingClientRect();
        if (r.top >= c.top && r.bottom <= c.bottom) return;
        var still = document.documentElement.getAttribute('data-motion') === 'off' ||
          (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
        try { n.row.scrollIntoView(still ? { block: 'center' } : { behavior: 'smooth', block: 'center' }); } catch (e) {}
      }, 60);
      return;
    }
    var n = nextUnit(cur);
    if (n) goTo(n);
    else close('x');
  }

  // ---- entry: a tap on an exercise strip ------------------------------------
  // Capture phase, because the strip's own handler stops propagation. The
  // open waits a tick so setActiveCard() has expanded the unit first.
  // The strip's chevron (⌄, a 48px zone at its end) is "log here": the
  // strip's own handler opens the exercise in the list as it always has,
  // and the full-screen view stays shut (decision 9: ticking from the list
  // stays possible).
  document.addEventListener('click', function (e) {
    var s = e.target && e.target.closest && e.target.closest('.mcl-strip');
    if (!s) return;
    var u = topOf(s);
    if (!u) return;
    var here = !!e.target.closest('.mcl-strip-chev');
    setTimeout(function () {
      if (here) { if (!isCollapsed(u) && u.classList.contains('mcf-resume')) markResume(null); return; }
      if (!isCollapsed(u)) open(u);
    }, 0);
  }, true);

  // ---- re-entry: a tap on an OPEN card's header in the list ---------------
  // mc-setlog.js folds a card on a header tap; in the list, with the view
  // closed, that same tap opens the view instead — the card is already open,
  // so the athlete means "this one". Inside the view the tap still folds it
  // (and so closes the view). Same header and skip lists as mc-setlog.js's
  // CLOSE_HDR_SEL / CLOSE_SKIP_SEL: a control in the header keeps its job.
  var HDR_SEL = '.a-hdr, .ss-ex > .ss-num, .ss-ex .ss-name, .ss-card > .ss-header, .ex-item > .ex-name';
  var SKIP_SEL = 'button,a,input,select,textarea,label,[role="button"],' +
                 '[role="checkbox"],[contenteditable="true"],[data-mcpo-click-wired],.editable';
  document.addEventListener('click', function (e) {
    if (isOpen) return;
    var t = e.target;
    if (!t || !t.closest || t.closest(SKIP_SEL)) return;
    var hdr = t.closest(HDR_SEL);
    var u = hdr && topOf(hdr);
    if (!u || !u.querySelector('.mcl-strip') || isCollapsed(u)) return;
    e.stopPropagation();
    open(u);
  }, true);

  window.addEventListener('popstate', function () {
    if (!isOpen) return;
    var st = history.state;
    if (st && st.mcSheet === STATE) return;
    // A sheet opened over the view (Replace, notes) owns its own entry; the
    // view only closes when Back lands below its own.
    if (st && st.mcSheet) return;
    close('pop');
  });
  window.addEventListener('resize', function () { if (isOpen) measure(); });

  window.MC_FOCUS = {
    open: open,
    close: function () { close('ui'); },
    isOpen: function () { return isOpen; },
    current: function () { return cur; }
  };
})();
