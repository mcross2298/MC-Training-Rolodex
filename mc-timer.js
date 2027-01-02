/* ==========================================================================
   mc-timer.js — shared rest-timer engine (extracted from the per-page copy)
   Globals kept: TMR, buildTimerFloat, makeRestTimer, updateProgress,
   addTimerPresets — mc-setlog.js / inline onclick handlers all keep
   working unmodified.

   CI initiative roadmap Volume II Phase 4 / Initiative 06 ("The Render
   Contract") — makeRestTimer USED to be per-page by explicit convention
   (this comment used to say so). Six behaviorally distinct copies existed
   across 21 sites, and every copy's apostrophe handling was actually broken
   (D-3): the plain sites used `.replace(/'/g,"\'")`, a no-op in a
   double-quoted JS string; the two esc()-based sites (former hv-block.html /
   mm-engine.js copies) looked safer but had the SAME live bug through a
   different door — verified by execution — an HTML attribute's `&#39;`
   entity is decoded back to a raw `'` by the browser BEFORE the onclick
   string is parsed as JS, so the string literal still breaks. Only a real
   backslash-escaped JS string literal survives that decode step correctly.
   Phase 4 fixed the escape; Volume II Phase 6 / Initiative 08 ("Operable by
   Everyone") went further and removed the onclick string-literal argument
   entirely — the rest-timer chip is a real `<button>` now (also closes D-5:
   it used to be a `<span>` with a click handler, unreachable by keyboard and
   announced as nothing in particular by a screen reader), and the exercise
   name travels as a data-* attribute read by one delegated click listener
   instead. See makeRestTimer() below.
   ========================================================================== */
// ── cue preferences (mc_prefs_v1) ──
const MC_PREFS = {
  KEY: 'mc_prefs_v1',
  get() {
    let p = {};
    try { p = JSON.parse(localStorage.getItem(this.KEY) || '{}') || {}; } catch (e) {}
    return { sound: p.sound !== false, haptics: p.haptics !== false, cue10s: p.cue10s !== false, restView: p.restView === 'video' ? 'video' : 'list',
             // Flagship readiness R2: "Keep screen on during workouts", default
             // on. Off keeps the screen awake only while a rest counts down,
             // which is what the app did before R2 (mc-live-tracker.js).
             keepAwake: p.keepAwake !== false,
             // Phase S1 (owner decision 2026-10-25): finishing an exercise
             // opens the next one, as it has since S3 — now switchable — and,
             // opt-in, a rest reaching zero moves to the next open set.
             autoMoveLog: p.autoMoveLog !== false,
             autoMoveRest: p.autoMoveRest === true,
             // Workout Settings page (owner's reference screen, 2026-10-25):
             // ticking a set starts the rest, as it always has — now
             // switchable; and the all-time heaviest weight beside "Last".
             autoRest: p.autoRest !== false,
             showMax: p.showMax === true };
  },
  set(k, v) {
    const p = this.get(); p[k] = v;
    try { localStorage.setItem(this.KEY, JSON.stringify(p)); } catch (e) {}
    // Readers that hold state off a pref (the wake lock) re-sync on this
    // rather than polling the store.
    try { document.dispatchEvent(new CustomEvent('mc:prefs-changed', { detail: { key: k, value: v } })); } catch (e) {}
  }
};

// Flagship readiness R2: the rest's state, announced. mc-live-tracker.js used
// to infer "a rest is running" from #timerFloat's .visible class, which M3b
// stopped setting on every page with set rows (the inline row replaced the
// float), so the rest-time wake lock was never requested on those pages.
function _mcRestState() {
  try { document.dispatchEvent(new CustomEvent('mc:rest-state', { detail: { running: TMR.startTime != null } })); } catch (e) {}
}

// Flagship readiness R2 / step 5: a rest ending has to be SEEN. Sound and
// vibration are the only cues the app had, and an iPhone on silent with music
// playing delivers neither — so the end of every rest was invisible unless
// the athlete happened to be watching the countdown. A full-width bar, shown
// until the rest is dismissed (the existing 4s auto-dismiss, or any way the
// athlete ends it).
//
// It is deliberately NOT tappable (pointer-events:none) and sits BELOW the
// session toolbar rather than over it. The first draft was a button across
// the top of the screen, and check-journey.js caught it covering End workout
// and the progress control for as long as it showed — a cue that blocks the
// control that ends the session is worse than no cue. Purely visual, it can
// never take a tap meant for the page either (audit VOC-A1).
function _mcRestEndCue(upNext) {
  try {
    injectTimerEnhCss();
    let el = document.getElementById('mcRestEnd');
    if (!el) {
      el = document.createElement('div');
      el.id = 'mcRestEnd';
      el.className = 'mc-rest-end';
      el.setAttribute('role', 'status');
      el.setAttribute('aria-live', 'assertive');
      document.body.appendChild(el);
    }
    // Under the session toolbar when it is on screen; at the very top (and
    // clear of the notch) when it is not.
    const bar = document.querySelector('.prog-bar-wrap.mcs-stat, #progBarWrap');
    const r = bar && bar.getBoundingClientRect();
    const below = r && r.height > 0 && r.bottom > 0 && r.top < 1 ? Math.round(r.bottom) : 0;
    el.style.top = below + 'px';
    el.classList.toggle('mc-rest-end-under', below > 0);
    el.textContent = 'Rest over' + (upNext ? ' \u2014 ' + upNext : ' \u2014 next set');
    el.classList.add('show');
    _mcRestFlash();
  } catch (e) {}
}
// Phase S2: the bar above is 56px at the top of a phone that is usually lying
// on a bench, face up, at arm's length. The web cannot read the iOS silent
// switch, so this does not try to: the whole screen washes green twice at 0s
// whatever the sound pref says. Two pulses over 1.2s stays under WCAG 2.3.1's
// three-flashes-a-second ceiling; reduced motion gets one still tint instead.
// Never tappable, removed when it ends, so it can never sit over a control.
function _mcRestFlash() {
  try {
    const old = document.getElementById('mcRestFlash');
    if (old) old.remove();
    const f = document.createElement('div');
    f.id = 'mcRestFlash';
    f.className = 'mc-rest-flash';
    f.setAttribute('aria-hidden', 'true');
    document.body.appendChild(f);
    setTimeout(() => { try { f.remove(); } catch (e) {} }, 1300);
  } catch (e) {}
}
function _mcRestEndClear() {
  const el = document.getElementById('mcRestEnd');
  if (el) el.classList.remove('show');
}

// The video view's "SEC" caption belongs under a seconds-only readout
// ("45s"), not under "1:30" or "DONE!".
function _mcTvUnit() {
  const v = document.getElementById('timerVideo');
  if (!v || !v.classList.contains('visible')) return;   // nothing to keep in step
  const t = document.getElementById('tvTime'), u = v.querySelector('.tv-unit');
  if (!t || !u) return;
  const show = /^\+?\d+s$/.test((t.textContent || '').trim());
  if ((u.style.visibility === 'hidden') === show) u.style.visibility = show ? '' : 'hidden';
}

// Web Audio contexts start suspended on iOS until a user gesture; keep one
// primed singleton so cues can actually play (a fresh context mid-countdown
// stays silent on iPhone).
let _tmrCtx = null;
function _tmrPrime() {
  try {
    if (!_tmrCtx) _tmrCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (_tmrCtx.state === 'suspended') _tmrCtx.resume();
  } catch (e) { _tmrCtx = null; }
}
document.addEventListener('pointerdown', _tmrPrime, { passive: true });

// Looks at the DOM from the rest-timer's own card outward to find the next
// exercise, so "Up Next" works on every page/mode without any page wiring —
// no dependency on any per-mode step tracking.
function getUpNext(el) {
  try {
    const unit = el && el.closest && el.closest('.ex-card, .ss-ex');
    const card = el && el.closest && el.closest('.ex-card, .ss-card');
    if (!card) return null;

    // Same exercise, sets remaining: this rest is just between sets of the
    // SAME movement, not a new one — say so instead of naming the next
    // exercise on the card (mc-setlog.js's mcl-count-<id> "done/total" badge
    // is already updated by the time the rest timer starts, since onCheck
    // calls updateCount() before TMR.start()).
    if (unit) {
      const countEl = unit.querySelector('[class*="mcl-count-"]');
      const m = countEl && countEl.textContent.match(/^(\d+)\/(\d+)$/);
      if (m) {
        const done = parseInt(m[1], 10), total = parseInt(m[2], 10);
        if (total > 0 && done < total) return { name: 'Set ' + (done + 1) + ' of ' + total, reps: '' };
      }
    }

    let next = card.nextElementSibling;
    while (next && !(next.classList && (next.classList.contains('ex-card') || next.classList.contains('ss-card')))) {
      next = next.nextElementSibling;
    }
    if (!next) return null;
    const nameEl = next.querySelector('.ex-name, .ss-name');
    const name = nameEl ? nameEl.textContent.trim() : '';
    if (!name) return null;
    const repsEl = next.querySelector('.a-reps, .a-ss-reps');
    return { name: name, reps: repsEl ? repsEl.textContent.trim() : '' };
  } catch (e) { return null; }
}

// Single source of truth for which rest surface is on screen: List (compact
// float) or Video (full-screen). Both surfaces' text/time stay updated every
// tick regardless of which is shown, so switching mid-rest is instant.

/* ── M3b · INLINE REST ROW ────────────────────────────────────────────────
   The rest timer stops being furniture and becomes a member of the set list:
   a row directly beneath the set just logged, carrying the same -15s / +15s
   controls as the float it replaces.

   Why this is the same timer and not a second one: TMR still owns state and
   the tick. This only mounts a DOM row and lets the existing tick write into
   it, exactly as it already writes the float and the video view. The permanent
   one-rest-timer rule holds -- there is no second controller here.

   "Can this page do inline" is answered at runtime by asking whether it has
   set rows at all, not by a hardcoded page list. Pages with mc-setlog.js get
   the row; the two timer pages without it (a conditioning timer and a 1RM
   calculator) keep the float, and stay correct without being named here.     */
function _mcCanInlineRest() {
  return !!document.querySelector('.mcl-row');
}

function _mcInlineRestHidden() {
  const row = document.getElementById('mclRest'), full = document.querySelector('.mcfr-time');
  return !!row && !row.getClientRects().length && !(full && full.getClientRects().length);
}

function _mcInlineRestUnmount() {
  const r = document.getElementById('mclRest');
  if (r && r.parentNode) r.parentNode.removeChild(r);
}

// Anchor: the last row the athlete actually checked inside this card, so the
// countdown appears where their eye already is. Falls back to the last row of
// the card when rest was started by tapping a chip rather than checking a set.
function _mcInlineRestMount(el, durationSecs) {
  _mcInlineRestUnmount();
  if (!el || !_mcCanInlineRest()) return;
  const card = el.closest('.ex-card, .ss-ex, .lift-card, .ex-item') || el.parentElement;
  if (!card) return;
  const rows = card.querySelectorAll('.mcl-row');
  if (!rows.length) return;
  let anchor = null;
  for (let i = rows.length - 1; i >= 0; i--) {
    const ck = rows[i].querySelector('.mcl-ck.done, .set-check.done');
    if (ck) { anchor = rows[i]; break; }
  }
  if (!anchor) anchor = rows[rows.length - 1];

  const row = document.createElement('div');
  row.className = 'mcl-rest';
  row.id = 'mclRest';
  row.innerHTML =
    '<button type="button" class="mcl-rest-adj" aria-label="Subtract 15 seconds">\u221215s</button>' +
    '<div class="mcl-rest-mid">' +
      '<span class="mcl-rest-val" id="mclRestVal">' + TMR.formatTime(durationSecs) + '</span>' +
      '<span class="mcl-rest-lbl">Rest remaining</span>' +
    '</div>' +
    '<button type="button" class="mcl-rest-adj" aria-label="Add 15 seconds">+15s</button>' +
    // The float's 🎬 and ⚙️ were the only way to video view and to the
    // sound / vibrate / 10s cue toggles, and the float never shows on a page
    // with set rows (this row replaces it). So on most workout pages neither
    // could be reached mid-session (flagship readiness R2 residual).
    '<div class="mcl-rest-tools">' +
      '<button type="button" class="mcl-rest-tool" data-rest-tool="video">\uD83C\uDFAC Full screen</button>' +
      '<button type="button" class="mcl-rest-tool" data-rest-tool="cues" aria-expanded="false">\u2699\uFE0F Rest cues</button>' +
    '</div>' +
    '<div class="mcl-rest-cues" hidden></div>';
  const adj = row.querySelectorAll('.mcl-rest-adj');
  adj[0].addEventListener('click', function (e) { e.stopPropagation(); TMR.adjust(-15); });
  adj[1].addEventListener('click', function (e) { e.stopPropagation(); TMR.adjust(15); });
  const cues = row.querySelector('.mcl-rest-cues');
  row.querySelector('[data-rest-tool="video"]').addEventListener('click', function (e) {
    e.stopPropagation(); TMR.setRestView('video');
  });
  row.querySelector('[data-rest-tool="cues"]').addEventListener('click', function (e) {
    e.stopPropagation();
    const open = cues.hidden;
    if (open) renderPrefToggles(cues);
    cues.hidden = !open;
    this.setAttribute('aria-expanded', String(open));
    this.classList.toggle('on', open);
  });
  anchor.insertAdjacentElement('afterend', row);
}
let _mcRestEl = null;   // what the running rest was started from, for remounting

function applyRestView() {
  const pref = MC_PREFS.get().restView;
  const running = TMR.startTime != null;
  const float = document.getElementById('timerFloat');
  const video = document.getElementById('timerVideo');
  // The 220px float was the single largest piece of chrome on a workout page --
  // measured, it put total covered viewport at 470px of 844 (55.7%) during a
  // rest period. On any page with set rows the inline row replaces it entirely;
  // the float remains for pages that have nowhere to put a row, and the video
  // view is untouched either way.
  const inline = running && pref === 'list' && _mcCanInlineRest();
  if (float) float.classList.toggle('visible', running && pref === 'list' && !inline);
  if (video) video.classList.toggle('visible', running && pref === 'video');
  if (!running || pref !== 'list') _mcInlineRestUnmount();
  // M3: the session toolbar shows ONE timer at a time. While rest is running
  // the elapsed readout is replaced by the rest countdown, because the two do
  // not fit together -- measured at 390px, elapsed + rest + the sets readout +
  // End workout needs 464px against a 390px bar. Swapping is keyed off rest
  // running, not scroll position, so the bar never mutates under a thumb.
  //
  // Flagship readiness R6 ("one rest readout", the owner's call): when the
  // inline row is counting down under the set just logged, it IS the readout,
  // with its -15s/+15s beside it, and the toolbar keeps elapsed. The toolbar
  // takes the countdown only where there is no inline row (the float and
  // video views). The rest-end bar still lands when the rest is over.
  // F-015: the row goes out of sight with its lift when the lift closes. The
  // toolbar takes the countdown then, unless the full-screen view has it.
  document.body.classList.toggle('mcs-resting', running && (!inline || _mcInlineRestHidden()));
}

// Screen-reader announcer — a visually-hidden polite live region. Announces
// timer STATE changes only (started / 10 s warning / done); never the 1 Hz
// tick, which would make the countdown unbearable on a screen reader.
function mcTimerAnnounce(msg) {
  let n = document.getElementById('mcTimerLive');
  if (!n) {
    n = document.createElement('div');
    n.id = 'mcTimerLive';
    n.setAttribute('role', 'status');
    n.setAttribute('aria-live', 'polite');
    n.style.cssText = 'position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);clip-path:inset(50%);white-space:nowrap;';
    document.body.appendChild(n);
  }
  n.textContent = '';
  n.textContent = msg;
}
function mcTimerSpeakSecs(secs) {
  const m = Math.floor(Math.abs(secs) / 60), s = Math.abs(secs) % 60;
  if (m && s) return m + (m === 1 ? ' minute ' : ' minutes ') + s + ' seconds';
  if (m) return m + (m === 1 ? ' minute' : ' minutes');
  return s + ' seconds';
}

// Safe for HTML text/attribute content (data-rest, data-label, data-name,
// the visible label span) — this content is only ever read back via the DOM
// (which auto-decodes entities), never re-parsed as JS. Volume II Phase 6 /
// Initiative 08 ("Operable by Everyone") removed the JS-string-literal path
// entirely — the exercise name used to be embedded inside an
// onclick="...TMR.toggle(this,secs,'name')" attribute, which is exactly what
// made D-3 possible in the first place (see below). It now travels only as a
// data-* attribute read by the delegated listener, so a single HTML-entity
// escape is both correct and sufficient for everything this function emits;
// the separate JS-string escape function this comment used to describe
// (_mcEscRestTimerJsArg) no longer has anything to escape for and is gone.
function _mcEscRestTimerAttr(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

// ---- write-on-change helpers -------------------------------------------
// The countdown ticks once a second for the length of every rest period, and
// the DOM queues a mutation record for an attribute write whether or not the
// value actually changed. Of the writes the tick used to make, only the
// countdown TEXT genuinely changes each second — the four className strings
// hold the same value for the whole rest, and the OVERTIME labels for the
// whole overtime. Those unchanged writes were the metronome: every one of them
// woke all eleven body-scoped observers, which is what kept the re-scan storm
// running for as long as a timer was up. Guarding them here removes the churn
// at its source rather than downstream of it.
function _mcSetText(node, text) {
  if (node && node.textContent !== text) node.textContent = text;
}
function _mcSetCls(node, cls) {
  if (node && node.className !== cls) node.className = cls;
}
// The chip's PRESCRIPTION text — what this exercise's rest is SUPPOSED to be.
// Static for the life of the card. See makeRestTimer below for why.
function _mcRestTargetText(restStr) {
  var s = String(restStr == null ? '' : restStr).trim();
  return s ? 'Rest: ' + s : 'Rest';
}

// Renders a rest-timer chip: a real `<button>` (D-5 — was a `<span>`
// with an onclick, keyboard-unreachable and announced as nothing in
// particular by a screen reader). secs/name travel as data-* attributes for
// the delegated listener below, not embedded in an inline handler string —
// D-3's whole bug class (an apostrophe breaking the emitted onclick's JS
// string literal) is now structurally impossible, not just correctly
// escaped. Always ensures #timerFloat exists first (buildTimerFloat() is
// idempotent) — three pages' former local copies omitted that call, which
// meant the float those pages depend on might never get constructed (D-4).
//
// STATIC TARGET, NOT A THIRD COUNTDOWN. This chip used to be a live readout:
// start() overwrote its label with the remaining time and its className with
// running/done/overtime, and the 1 Hz tick rewrote both every second. Measured
// on all six engine pages, that made THREE elements count the same rest down
// at once — this chip, the inline row directly beneath the set just logged
// (#mclRest), and the session toolbar (#mcsRest) — three renderings of one
// piece of state within one thumb's reach of each other.
//
// The two that stayed are the two with a distinct job: the toolbar is the
// glanceable one that survives scrolling, and the inline row is the one
// carrying the −15s/+15s controls, sitting where the athlete's eye already is.
// This chip's job is the one neither of those can do — saying what the
// PRESCRIBED rest is, which is what you want to read while the timer ISN'T
// running. The live countdown destroyed exactly that: mid-rest the card no
// longer showed its own target at all.
//
// So the label is written once, here, and nothing ever writes it again. The
// button stays tappable — it is still the only way to start a rest without
// logging a set, and the delegated listener below is what check-one-timer.js's
// ORPHAN CHIP rule is built around — it just no longer renders timer state.
// aria-label carries the intent explicitly, because the visible text can no
// longer change to signal that a tap did anything.
//
// data-label is gone with the state: its only reader was stop()'s "put the
// prescription back" restore, which exists solely to undo a label overwrite
// that no longer happens. data-rest stays — mc-setlog.js's restSecs() reads it
// to size the auto-started rest, and that is unrelated to display.
function makeRestTimer(restStr, exerciseName) {
  var secs = TMR.parseSeconds(restStr);
  var label = _mcEscRestTimerAttr(restStr);
  if (!secs) return '<span class="ex-sets" style="opacity:0.5">⏱️ ' + label + '</span>';
  var name = _mcEscRestTimerAttr(String(exerciseName || ''));
  var target = _mcEscRestTimerAttr(_mcRestTargetText(restStr));
  return '<button type="button" class="rest-timer idle" data-rest="' + label + '" ' +
    'data-secs="' + secs + '" data-name="' + name + '" ' +
    'aria-label="' + target + '. Tap to start or stop the rest timer." ' +
    'title="Tap to start rest timer">' +
    // UX hybrid A, PR 2: a line timer (the mc-icons.js 'timer' path, inlined
    // because most workout pages do not load mc-icons.js) instead of the emoji.
    '<span class="rest-timer-icon"><svg class="mc-ic" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="13" r="7"/><path d="M12 9.5V13l2.5 1.5M10 3h4"/></svg></span>' +
    '<span class="rest-timer-label">' + target + '</span>' +
    '</button>';
}
// Delegated click handling (Volume II Phase 6 / Initiative 08) for every
// .rest-timer button on the page, however it was rendered — makeRestTimer()
// above, or one of a few page-local chip-builder clones sharing the same
// data-secs/data-name contract (different call signatures — some take a
// pre-computed seconds count instead of a duration string — so left as
// separate functions rather than folded into this one, but all now emit
// this same button shape). A single listener here survives every re-render
// for free: a freshly
// rendered card's new button already matches '.rest-timer[data-secs]', no
// rebinding required — this is exactly the class of problem the
// MutationObserver retry passes elsewhere in the fleet exist to work around
// for OTHER reasons, avoided here from the start.
document.addEventListener('click', function (e) {
  var btn = e.target.closest && e.target.closest('.rest-timer[data-secs]');
  if (!btn) return;
  buildTimerFloat();
  TMR.toggle(btn, parseInt(btn.dataset.secs, 10) || 0, btn.dataset.name || '');
});

const TMR = {
  interval: null,
  startTime: null,
  duration: 0,
  activeEl: null,
  activeName: '',
  _autoDismiss: null,
  _cued10: false,
  _done: false,

  // A-8: the source of truth for "is a rest actually running", for callers
  // outside this file. mc-live-tracker.js's wake lock (and its catch-up
  // alert) used to probe #timerFloat's .visible class instead — which
  // applyRestView() only ever sets when the List rest view is the active
  // preference, so under restView:'video' the wake lock was never requested
  // and the screen slept through the one rest view built to be glanced at
  // across the gym. startTime is set the instant start()/setTime() runs and
  // cleared the instant stop() runs, independent of which surface (or
  // neither) is currently shown.
  isRunning() { return this.startTime != null; },

  parseSeconds(str) {
    if (!str || str === '—') return 0;
    str = str.toLowerCase().trim();
    // e.g. "90 sec", "2 min", "75 sec between & after", "30, 30, 30 sec"
    const minMatch = str.match(/(\d+)\s*min/);
    const secMatch = str.match(/(\d+)\s*sec/);
    let secs = 0;
    if (minMatch) secs += parseInt(minMatch[1]) * 60;
    if (secMatch) secs += parseInt(secMatch[1]);
    if (!secs) {
      // plain number
      const plain = str.match(/^(\d+)/);
      if (plain) secs = parseInt(plain[1]);
    }
    return secs;
  },

  formatTime(secs) {
    const neg = secs < 0;
    const abs = Math.abs(secs);
    const m = Math.floor(abs / 60);
    const s = abs % 60;
    return (neg ? '+' : '') + (m > 0 ? m + ':' + String(s).padStart(2,'0') : String(s) + 's');
  },

  _tones(spec) {
    // spec: [{t, hz, vol, len}] — played on the primed context (iOS-safe)
    try {
      _tmrPrime();
      const ctx = _tmrCtx || new (window.AudioContext || window.webkitAudioContext)();
      spec.forEach(s => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.frequency.value = s.hz;
        osc.type = 'sine';
        gain.gain.setValueAtTime(s.vol, ctx.currentTime + s.t);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + s.t + s.len);
        osc.start(ctx.currentTime + s.t);
        osc.stop(ctx.currentTime + s.t + s.len);
      });
    } catch(e) {}
  },

  buzz() {
    const p = MC_PREFS.get();
    // Vibrate (no-op on iOS — audio is the only cue there, so never gate it on haptics)
    if (p.haptics && navigator.vibrate) navigator.vibrate([200, 100, 200, 100, 400]);
    if (p.sound) this._tones([
      { t: 0,   hz: 660, vol: 0.4, len: 0.25 },
      { t: 0.3, hz: 660, vol: 0.4, len: 0.25 },
      { t: 0.6, hz: 880, vol: 0.4, len: 0.25 }
    ]);
  },

  // soft 10-seconds-left warning: quieter double-beep + short tap
  cue10() {
    const p = MC_PREFS.get();
    if (!p.cue10s) return;
    if (p.haptics && navigator.vibrate) navigator.vibrate(100);
    if (p.sound) this._tones([
      { t: 0,    hz: 520, vol: 0.22, len: 0.12 },
      { t: 0.18, hz: 520, vol: 0.22, len: 0.12 }
    ]);
  },

  start(el, durationSecs, exerciseName) {
    this.stop();
    this.duration = durationSecs;
    this.startTime = Date.now();
    this.activeEl = el;
    this.activeName = exerciseName;
    this._cued10 = false;
    this._done = false;
    this.upNext = getUpNext(el);

    // The chip is a static prescription now (see makeRestTimer) — no label
    // overwrite, no state class. Note what the removed `el.className = ...`
    // also did by accident: a bare className ASSIGNMENT wiped every other
    // class on the chip, including the .mcl-rest-under that mc-setlog.js's
    // normalizeSupersetTimers() adds to park a superset's single timer under
    // the logger. Starting a rest on a superset silently unstyled its own
    // chip; nothing puts that class back.
    const barSeed = document.getElementById('mcsRestVal');
    if (barSeed) barSeed.textContent = this.formatTime(durationSecs);
    _mcRestEl = el;
    if (MC_PREFS.get().restView === 'list') _mcInlineRestMount(el, durationSecs);

    const floatTime = document.getElementById('timerFloatTime');
    const floatProgress = document.getElementById('timerFloatProgress');
    const floatEx = document.getElementById('timerFloatEx');
    const floatLabel = document.getElementById('timerFloatLabel');
    const tvTime = document.getElementById('tvTime');
    const tvEx = document.getElementById('tvEx');
    const tvLabel = document.getElementById('tvLabel');
    const tvUpNext = document.getElementById('tvUpNext');
    const tvUpNextName = document.getElementById('tvUpNextName');
    const tvUpNextReps = document.getElementById('tvUpNextReps');

    // Header reads "REST · <exercise>". Suppress a generic "Rest" name so it
    // doesn't render as the redundant "REST Rest".
    const exLabel = (exerciseName && !/^rest$/i.test(exerciseName.trim())) ? exerciseName : '';
    floatEx.textContent = exLabel;
    floatLabel.textContent = 'REST';
    floatTime.setAttribute('role', 'timer');
    floatTime.setAttribute('aria-label', 'Rest countdown');
    mcTimerAnnounce('Rest timer started — ' + mcTimerSpeakSecs(durationSecs) + (exLabel ? ', after ' + exLabel : ''));
    floatTime.className = 'timer-float-time';
    floatProgress.className = 'timer-float-progress';
    floatProgress.style.width = '100%';
    if (tvEx) tvEx.textContent = exLabel;
    if (tvLabel) tvLabel.textContent = 'REST';
    if (tvTime) tvTime.className = 'tv-time';
    if (tvUpNext) {
      if (this.upNext && this.upNext.name) {
        if (tvUpNextName) tvUpNextName.textContent = this.upNext.name;
        if (tvUpNextReps) tvUpNextReps.textContent = this.upNext.reps || '';
        tvUpNext.classList.add('show');
      } else {
        tvUpNext.classList.remove('show');
      }
    }
    applyRestView();
    _mcRestEndClear();
    _mcRestState();

    this.interval = setInterval(() => {
      const elapsed = (Date.now() - this.startTime) / 1000;
      const remaining = Math.ceil(this.duration - elapsed);

      // Every visible readout, written from this one tick so none can drift:
      // the float or the inline row (whichever is showing), the video view,
      // and the session toolbar. The card chip is deliberately NOT in this
      // list any more — it is a static prescription, not a countdown.
      //
      // _mcSetText already skips a write when the text is unchanged, but a
      // countdown changes every second, so an off-screen readout would still
      // queue a mutation record per second for something nobody can see. Since
      // M3b the float is hidden on any page with set rows -- writing it there
      // was pure waste, and measurably so: this loop went 15 -> 18 records/s
      // before these guards and back to 15 after, against a budget of 15.
      const t = this.formatTime(remaining);
      if (floatTime && floatTime.offsetParent !== null) _mcSetText(floatTime, t);
      if (tvTime && tvTime.offsetParent !== null) _mcSetText(tvTime, t);
      const barTime = document.getElementById('mcsRestVal');
      if (barTime && barTime.offsetParent !== null) _mcSetText(barTime, t);
      const inlineTime = document.getElementById('mclRestVal');
      if (inlineTime) _mcSetText(inlineTime, t);

      if (remaining > 0) {
        // exactly-10 check means a tick missed while backgrounded skips the
        // warning rather than firing it late
        if (remaining === 10 && this.duration > 15 && !this._cued10) {
          this._cued10 = true;
          this.cue10();
          mcTimerAnnounce('10 seconds left');
        }
        const pct = (remaining / this.duration) * 100;
        floatProgress.style.width = pct + '%';
        _mcSetCls(floatTime, 'timer-float-time');
        _mcSetCls(floatProgress, 'timer-float-progress');
        if (tvTime) _mcSetCls(tvTime, 'tv-time');
      } else if (!this._done) {
        // First tick where remaining has reached zero. Using a latch (rather
        // than an exact remaining===0 match) matters because a backgrounded/
        // locked tab throttles or skips ticks — remaining is recomputed from
        // Date.now() each tick, so on resume it can jump straight from +3 to
        // -87 and never equal exactly 0. That single overshoot tick used to
        // fall through to the Overtime branch below with no DONE handling
        // ever firing: no buzz, no auto-dismiss scheduled — stuck in
        // overtime until the trainee manually stopped it.
        this._done = true;
        this.buzz();
        mcTimerAnnounce('Rest done' + (this.upNext && this.upNext.name ? '. Up next: ' + this.upNext.name : ''));
        _mcSetCls(floatTime, 'timer-float-time done');
        _mcSetCls(floatProgress, 'timer-float-progress done');
        floatProgress.style.width = '100%';
        _mcSetText(floatLabel, 'DONE!');
        if (tvTime) _mcSetCls(tvTime, 'tv-time done');
        if (tvLabel) _mcSetText(tvLabel, 'DONE!');
        _mcRestEndCue(this.upNext && this.upNext.name);
        // Phase S3: a rest that ran to zero (not one skipped or stopped) —
        // mc-setlog.js moves to the next open set when autoMoveRest is on.
        try { document.dispatchEvent(new CustomEvent('mc:rest-over', { detail: { name: this.activeName || null, el: this.activeEl || null } })); } catch (e) {}
        if(!this._autoDismiss)this._autoDismiss=setTimeout(()=>this.stop(),4000);
      } else {
        // Overtime
        _mcSetText(floatTime, '+' + this.formatTime(-remaining));
        _mcSetCls(floatTime, 'timer-float-time overtime');
        _mcSetCls(floatProgress, 'timer-float-progress overtime');
        _mcSetText(floatLabel, 'OVERTIME');
        if (tvTime) _mcSetText(tvTime, '+' + this.formatTime(-remaining));
        if (tvTime) _mcSetCls(tvTime, 'tv-time overtime');
        if (tvLabel) _mcSetText(tvLabel, 'OVERTIME');
      }
      _mcTvUnit();
      applyRestView();
    }, 1000);
  },

  stop() {
    if (this.interval) clearInterval(this.interval);
    this.interval = null;
    // No chip state to unwind: the label was never overwritten and no state
    // class was ever added, so the chip is already in the only appearance it
    // has. (The `const secs = ...parseSeconds(...)` that used to open this
    // block was assigned and never read — dead before this change, gone with
    // the rest of it.)
    this.activeEl = null;
    this.upNext = null;
    this.startTime = null;
    _mcInlineRestUnmount();
    applyRestView();
    _mcRestEndClear();
    if(this._autoDismiss){clearTimeout(this._autoDismiss);this._autoDismiss=null;}
    _mcRestState();
  },

  // R2: the catch-up path (mc-live-tracker.js) shows the same cue when a rest
  // ran out while the page was hidden and the tick's own cue was missed.
  restEndCue(upNext) { _mcRestEndCue(upNext || (this.upNext && this.upNext.name)); },
  // Seconds left on the running rest, from TMR's own clock (null if none).
  remaining() {
    return this.startTime == null ? null : Math.ceil(this.duration - (Date.now() - this.startTime) / 1000);
  },

  toggle(el, durationSecs, exerciseName) {
    if (this.activeEl === el && this.interval) {
      this.stop();
    } else {
      this.start(el, durationSecs, exerciseName);
    }
  },

  // Extend / trim the rest currently running without cancelling it — the
  // prescribed rest often isn't what you want that day (heavy set → +15s,
  // feeling good → −15s). Works for both the rest flow and the preset flow.
  adjust(delta) {
    if (this.startTime == null || !this.interval) return;
    this.duration = Math.max(0, this.duration + delta);
    if (this._autoDismiss) { clearTimeout(this._autoDismiss); this._autoDismiss = null; }
    const remaining = Math.ceil(this.duration - (Date.now() - this.startTime) / 1000);
    if (remaining > 10) this._cued10 = false;   // re-arm the 10s cue if we bought time back
    if (remaining > 0) this._done = false;      // re-arm the DONE latch too — +15s can pull it back out of overtime
    const ft = document.getElementById('timerFloatTime');   // snappy immediate repaint
    if (ft) {
      ft.textContent = this.formatTime(remaining);
      ft.className = 'timer-float-time' + (remaining <= 0 ? ' overtime' : '');
    }
    const tv = document.getElementById('tvTime');
    if (tv) {
      tv.textContent = this.formatTime(remaining);
      tv.className = 'tv-time' + (remaining <= 0 ? ' overtime' : '');
    }
    if (remaining > 0) _mcRestEndClear();   // +15s pulled it back out of "over"
    _mcTvUnit();
    const p = MC_PREFS.get();   // light tick so the tap registers
    if (p.haptics && navigator.vibrate) navigator.vibrate(10);
  },
  setRestView(view) {
    MC_PREFS.set('restView', view === 'video' ? 'video' : 'list');
    // Back from video view mid-rest: the inline row was unmounted when video
    // opened, so put it back under the same set, at the time remaining.
    if (view !== 'video' && this.startTime != null && _mcRestEl && !document.getElementById('mclRest'))
      _mcInlineRestMount(_mcRestEl, Math.max(0, this.remaining ? this.remaining() : this.duration));
    applyRestView();
    _mcTvUnit();
  },
  setTime(secs,label){
    this.stop();
    if(this.interval){clearInterval(this.interval);this.interval=null;}
    this.duration=secs;this.startTime=Date.now();
    const ft=document.getElementById("timerFloat");
    if(ft){
      const tl=ft.querySelector(".timer-float-label"),tt=ft.querySelector(".timer-float-time"),tp=ft.querySelector(".timer-float-progress");
      if(tl)tl.textContent=label||(secs+"s");
      if(tt){tt.textContent=secs+"s";tt.className="timer-float-time";}
      if(tp){tp.style.width="100%";tp.className="timer-float-progress";}
    }
    const tvLabel0=document.getElementById('tvLabel'),tvTime0=document.getElementById('tvTime'),tvEx0=document.getElementById('tvEx'),tvUpNext0=document.getElementById('tvUpNext');
    if(tvLabel0)tvLabel0.textContent=label||(secs+"s");
    if(tvTime0){tvTime0.textContent=secs+"s";tvTime0.className="tv-time";}
    if(tvEx0)tvEx0.textContent='';
    if(tvUpNext0)tvUpNext0.classList.remove('show');
    this.activeEl=null;
    this.upNext=null;
    this._cued10=false;
    this._done=false;
    applyRestView();
    _mcRestEndClear();
    _mcRestState();
    _mcTvUnit();
    this.interval=setInterval(()=>{
      const rem=Math.ceil(this.duration-(Date.now()-this.startTime)/1000);
      const ft2=document.getElementById("timerFloat");if(!ft2)return;
      const tt2=ft2.querySelector(".timer-float-time"),tp2=ft2.querySelector(".timer-float-progress"),tl2=ft2.querySelector(".timer-float-label");
      const tv2=document.getElementById('tvTime'),tvl2=document.getElementById('tvLabel');
      if(rem>0){if(rem===10&&this.duration>15&&!this._cued10){this._cued10=true;this.cue10();}if(tt2){tt2.textContent=rem+"s";tt2.className="timer-float-time";}if(tp2){tp2.style.width=Math.round((rem/this.duration)*100)+"%";tp2.className="timer-float-progress";}if(tv2){tv2.textContent=rem+"s";tv2.className="tv-time";}}
      else if(!this._done){this._done=true;if(tt2){tt2.textContent="DONE!";tt2.className="timer-float-time done";}if(tp2){tp2.style.width="100%";tp2.className="timer-float-progress done";}if(tl2)tl2.textContent="DONE ✓";if(tv2){tv2.textContent="DONE!";tv2.className="tv-time done";}if(tvl2)tvl2.textContent="DONE ✓";this.buzz();_mcRestEndCue();if(!TMR._autoDismiss)TMR._autoDismiss=setTimeout(()=>TMR.stop(),4000);}
      else{if(tt2){tt2.textContent="+"+Math.abs(rem)+"s";tt2.className="timer-float-time overtime";}if(tp2)tp2.className="timer-float-progress overtime";if(tv2){tv2.textContent="+"+Math.abs(rem)+"s";tv2.className="tv-time overtime";}}
      _mcTvUnit();
    },1000);
  }
};

// Timer-float layout + cosmetics, injected once into <head> at runtime so they
// apply on EVERY workout page identically. The per-page inline .timer-float CSS
// is duplicated and divergent across ~11 pages (a cramped 64px single-row bar);
// a runtime <head> rule lands after those linked/inline styles in the cascade,
// so this fully re-owns the float as a clean vertical "card" without editing
// each page. The set-once controls (cue prefs + quick-timer presets) collapse
// behind a ⚙️ gear so a live rest shows only the essentials.
function injectTimerEnhCss() {
  if (document.getElementById('mcTimerEnhCss')) return;
  const st = document.createElement('style');
  st.id = 'mcTimerEnhCss';
  st.textContent =
    // ── container: bottom sheet, auto-height vertical stack, centered on wide ──
    '.timer-float{height:auto!important;width:auto!important;left:0!important;right:0!important;' +
      'flex-direction:column!important;align-items:stretch!important;justify-content:flex-start!important;' +
      'gap:9px!important;max-width:480px;margin:0 auto;' +
      'padding:10px 18px calc(16px + env(safe-area-inset-bottom,0px))!important;' +
      'border-radius:20px 20px 0 0;border:1px solid rgba(255,255,255,0.1);border-bottom:none;}' +
    '.tf-grip{width:38px;height:4px;border-radius:2px;background:rgba(255,255,255,0.18);margin:0 auto 2px;flex-shrink:0;}' +
    // ── header: REST · exercise on the left, gear on the right ──
    '.tf-head{display:flex;align-items:center;justify-content:space-between;gap:10px;}' +
    '.tf-head-text{display:flex;align-items:baseline;gap:8px;min-width:0;}' +
    '.timer-float-label{flex-shrink:0;}' +
    '.timer-float-ex{text-align:left!important;max-width:none!important;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}' +
    '.tf-head-text .timer-float-ex:not(:empty)::before{content:"· ";color:#59534b;}' +
    '.tf-gear{flex-shrink:0;width:34px;height:34px;border-radius:9px;border:1px solid rgba(255,255,255,0.12);' +
      'background:rgba(255,255,255,0.05);color:#a8a196;font-size:15px;cursor:pointer;display:flex;' +
      'align-items:center;justify-content:center;-webkit-tap-highlight-color:transparent;transition:transform .2s;}' +
    '.tf-gear.on{color:#fbbf24;border-color:rgba(212,175,55,0.4);background:rgba(212,175,55,0.12);transform:rotate(60deg);}' +
    // ── List↔Video view toggle, same footprint as the gear ──
    '.tf-video-btn{flex-shrink:0;width:34px;height:34px;border-radius:9px;border:1px solid rgba(255,255,255,0.12);' +
      'background:rgba(255,255,255,0.05);color:#a8a196;font-size:15px;cursor:pointer;display:flex;' +
      'align-items:center;justify-content:center;-webkit-tap-highlight-color:transparent;}' +
    // ── full-screen Video view: big countdown + Up Next, above the float and any scrim ──
    '.timer-video{display:none;position:fixed;inset:0;z-index:150;background:#0a0a0b;' +
      'flex-direction:column;align-items:center;justify-content:center;gap:14px;padding:24px;text-align:center;}' +
    '.timer-video.visible{display:flex;}' +
    '.tv-list-btn{position:absolute;top:calc(16px + env(safe-area-inset-top,0px));right:16px;' +
      'padding:8px 14px;border-radius:20px;border:1px solid rgba(255,255,255,0.15);background:rgba(255,255,255,0.06);' +
      'color:#d9d3c8;font-size:12px;font-weight:800;cursor:pointer;-webkit-tap-highlight-color:transparent;}' +
    '.tv-label{font-size:13px;font-weight:800;letter-spacing:0.22em;text-transform:uppercase;color:#797267;}' +
    '.tv-ex{font-size:15px;color:#a8a196;max-width:320px;}' +
    '.tv-time{font-size:112px;font-weight:900;line-height:1;font-variant-numeric:tabular-nums;color:#fbbf24;transition:color .25s ease;}' +
    '.tv-time.done{color:#34d399;}' +
    '.tv-time.overtime{color:#f87171;}' +
    '.tv-unit{font-size:12px;font-weight:800;letter-spacing:0.18em;color:#59534b;margin-top:-10px;}' +
    '.tv-adjust{display:flex;gap:12px;}' +
    '.tv-adj{padding:10px 18px;border-radius:10px;border:1px solid rgba(255,255,255,0.14);' +
      'background:rgba(255,255,255,0.05);color:#d9d3c8;font-size:14px;font-weight:800;cursor:pointer;' +
      'font-family:inherit;-webkit-tap-highlight-color:transparent;}' +
    '.tv-adj:active{background:rgba(212,175,55,0.16);color:#fbbf24;border-color:rgba(212,175,55,0.4);}' +
    '.tv-upnext{display:none;margin-top:18px;padding:14px 22px;border-radius:14px;' +
      'background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.1);max-width:340px;}' +
    '.tv-upnext.show{display:block;}' +
    '.tv-upnext-label{font-size:11px;font-weight:800;letter-spacing:0.14em;text-transform:uppercase;color:#a3e635;margin-bottom:6px;}' +
    '.tv-upnext-name{font-size:17px;font-weight:800;color:#ede7d9;}' +
    '.tv-upnext-reps{font-size:13px;color:#797267;margin-top:2px;}' +
    '.tv-actions{display:flex;gap:10px;margin-top:20px;}' +
    '.tv-btn{padding:11px 20px;border-radius:10px;border:none;font-size:13px;font-weight:800;' +
      'letter-spacing:0.04em;cursor:pointer;font-family:inherit;-webkit-tap-highlight-color:transparent;}' +
    '.tv-done{background:rgba(52,211,153,0.15);color:#34d399;border:1px solid rgba(52,211,153,0.3);}' +
    // R2 / step 6: every video-view control clears the owner's 48px floor.
    '.tv-list-btn,.tv-adj,.tv-btn{min-height:48px;min-width:48px;box-sizing:border-box;}' +
    '.tv-list-btn{display:inline-flex;align-items:center;}' +
    // R2 / step 5: the full-width rest-end bar. Literal colours on purpose:
    // the ink ramp flips between themes, and this must read the same in both.
    '.mc-rest-end{display:none;position:fixed;left:0;right:0;top:0;z-index:160;pointer-events:none;' +
      'padding:calc(14px + env(safe-area-inset-top,0px)) 16px 14px;min-height:56px;box-sizing:border-box;' +
      'background:#34d399;color:#03271a;font-size:17px;font-weight:900;letter-spacing:0.02em;' +
      'text-align:center;box-shadow:0 6px 24px rgba(0,0,0,0.35);}' +
    '.mc-rest-end.mc-rest-end-under{padding-top:14px;}' +
    '.mc-rest-end.show{display:block;animation:mcRestEndIn .25s ease-out;}' +
    '@keyframes mcRestEndIn{from{transform:translateY(-100%)}to{transform:none}}' +
    '@media (prefers-reduced-motion:reduce){.mc-rest-end.show{animation:none;}}' +
    '.mc-rest-flash{position:fixed;inset:0;z-index:159;pointer-events:none;background:#34d399;opacity:0;' +
      'animation:mcRestFlash 1.2s ease-in-out forwards;}' +
    '@keyframes mcRestFlash{0%{opacity:0}20%{opacity:.5}45%{opacity:0}70%{opacity:.5}100%{opacity:0}}' +
    '@media (prefers-reduced-motion:reduce){.mc-rest-flash{animation:none;opacity:.22;}}' +
    'html[data-motion="off"] .mc-rest-flash{opacity:.22;}' +
    // ── big glanceable numerals + full-width progress ──
    '.timer-float-time{font-size:54px!important;text-align:center;width:100%;line-height:1;margin:2px 0;transition:color .25s ease;}' +
    '.timer-float-bar{width:100%!important;margin:0!important;}' +
    // ── one tidy control row: adjust group left, actions group right ──
    '.tf-controls{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:2px;}' +
    '.timer-float-adjust{display:flex;gap:8px;margin:0!important;justify-content:flex-start;}' +
    '.timer-float-actions{display:flex;gap:8px;margin:0!important;}' +
    '.timer-float-adj{padding:9px 15px;border-radius:9px;border:1px solid rgba(255,255,255,0.14);' +
      'background:rgba(255,255,255,0.05);color:#d9d3c8;font-size:13px;font-weight:800;letter-spacing:0.03em;' +
      'cursor:pointer;font-family:inherit;-webkit-tap-highlight-color:transparent;}' +
    '.timer-float-adj:active{background:rgba(212,175,55,0.16);color:#fbbf24;border-color:rgba(212,175,55,0.4);}' +
    '.timer-float-btn{padding:9px 16px!important;font-size:13px!important;}' +
    // ── collapsible tray: cue prefs + presets, hidden until the gear is tapped ──
    '.tf-tray{max-height:0;overflow:hidden;transition:max-height .25s ease;}' +
    '.tf-tray.open{max-height:200px;}' +
    '.timer-float-prefs{margin:6px 0 0!important;flex-wrap:wrap;}' +
    '.timer-presets{margin-top:8px!important;}' +
    // Flagship readiness R6: the float's own controls to the owner's 48px /
    // 8px / 13px standard (D-30 measured them at 24-38px: gear and video 34,
    // adjust and done 38, the cue toggles 24). It shows on pages with no set
    // rows to put the inline rest under, which is why no journey page sees it.
    '.tf-gear,.tf-video-btn{width:48px!important;height:48px!important;}' +
    '.tf-head{gap:8px;}' +
    '.timer-float-adj,.timer-float-btn,.tf-pref,.timer-preset{min-height:48px;min-width:48px;box-sizing:border-box;}' +
    '.timer-float-prefs,.timer-presets{gap:8px!important;}' +
    '.timer-float-label,.timer-float-ex,.tf-pref,.timer-preset{font-size:13px!important;}' +
    '.tf-pref{padding:4px 12px!important;}' +
    // ── carried-over motion ──
    '@keyframes mcTmrDonePop{0%{transform:scale(.9);opacity:.65}60%{transform:scale(1.05)}100%{transform:scale(1)}}' +
    '.timer-float-time.done{animation:mcTmrDonePop .45s ease-out;}' +
    '@keyframes mcTmrSlideUp{from{transform:translateY(100%)}to{transform:translateY(0)}}' +
    '.timer-float.visible{animation:mcTmrSlideUp .22s ease-out;}';
  document.head.appendChild(st);
}

function buildTimerFloat() {
  if (document.getElementById('timerFloat')) return;
  injectTimerEnhCss();
  const div = document.createElement('div');
  div.id = 'timerFloat';
  div.className = 'timer-float';
  div.innerHTML = `
    <div class="tf-grip"></div>
    <div class="tf-head">
      <div class="tf-head-text">
        <span id="timerFloatLabel" class="timer-float-label">REST</span>
        <span id="timerFloatEx" class="timer-float-ex"></span>
      </div>
      <button class="tf-video-btn" id="tfVideoBtn" onclick="TMR.setRestView('video')" aria-label="Video view">🎬</button>
      <button class="tf-gear" id="tfGear" aria-label="Timer settings">⚙️</button>
    </div>
    <div id="timerFloatTime" class="timer-float-time">0s</div>
    <div class="timer-float-bar"><div id="timerFloatProgress" class="timer-float-progress"></div></div>
    <div class="tf-controls">
      <div class="timer-float-adjust">
        <button class="timer-float-adj" onclick="TMR.adjust(-15)">−15s</button>
        <button class="timer-float-adj" onclick="TMR.adjust(15)">+15s</button>
      </div>
      <div class="timer-float-actions">
        <button class="timer-float-btn timer-float-skip" onclick="TMR.stop()">✓ Done</button>
        <button class="timer-float-btn timer-float-reset" onclick="TMR.stop()" aria-label="Cancel rest">✕</button>
      </div>
    </div>
    <div class="tf-tray" id="tfTray">
      <div class="timer-float-prefs" id="timerFloatPrefs"></div>
    </div>`;
  document.body.appendChild(div);
  renderTimerPrefs();
  // ⚙️ gear reveals/hides the set-once tray (cue prefs + quick-timer presets).
  const gear = document.getElementById('tfGear'), tray = document.getElementById('tfTray');
  if (gear && tray) {
    gear.addEventListener('click', function (e) {
      e.stopPropagation();
      const open = tray.classList.toggle('open');
      gear.classList.toggle('on', open);
    });
  }
  // Deliberately NO full-screen tap-to-dismiss overlay here (audit VOC-A1).
  // One used to sit at z-index 99 across the whole page with a lone
  // TMR.stop() handler, so during rest the FIRST tap on anything — the next
  // set's weight field, its checkbox — was swallowed to kill the clock, and a
  // second tap was needed to reach the control. Verified live: tap 1 stopped
  // the timer and did not focus the field. That punished exactly the athlete
  // rest timers exist for (supersets, any mid-rest logging), and the overlay
  // was never a designed feature — it arrived incidentally in a commit about
  // three unrelated fixes. Rest is dismissed from the float's "done"/"cancel"
  // buttons, the .rest-timer chip toggle, or the 4s auto-dismiss at zero —
  // four routes, none of which intercept a tap meant for the page.
}

// Full-screen "Video view" — same TMR state as the float (adjust/stop share
// the exact calls), just a different, more immersive presentation with the
// Up Next card front and center. Toggled via TMR.setRestView().
function buildTimerVideo() {
  if (document.getElementById('timerVideo')) return;
  injectTimerEnhCss();
  const div = document.createElement('div');
  div.id = 'timerVideo';
  div.className = 'timer-video';
  div.innerHTML = `
    <button class="tv-list-btn" onclick="TMR.setRestView('list')">☰ List view</button>
    <div class="tv-label" id="tvLabel">REST</div>
    <div class="tv-ex" id="tvEx"></div>
    <div id="tvTime" class="tv-time">0s</div>
    <div class="tv-unit">SEC</div>
    <div class="tv-adjust">
      <button class="tv-adj" onclick="TMR.adjust(-15)">−15s</button>
      <button class="tv-adj" onclick="TMR.adjust(15)">+15s</button>
    </div>
    <div class="tv-upnext" id="tvUpNext">
      <div class="tv-upnext-label">⚡ Up Next</div>
      <div class="tv-upnext-name" id="tvUpNextName"></div>
      <div class="tv-upnext-reps" id="tvUpNextReps"></div>
    </div>
    <div class="tv-actions">
      <button class="tv-btn tv-done" onclick="TMR.stop()">✓ End rest</button>
    </div>`;
  // R2 / step 6: "Done" and "Cancel" both called TMR.stop() — two labels for
  // one action, the second implying a difference that did not exist. One
  // button now, saying what it does.
  document.body.appendChild(div);
}
// ── cue preference toggles inside the timer float ──
function renderTimerPrefs() {
  renderPrefToggles(document.getElementById('timerFloatPrefs'));
}
// The cue toggles, rendered into any host: the float's tray, or the inline
// rest row's "Rest cues" panel. One list, so the two cannot offer different
// settings.
function renderPrefToggles(host) {
  if (!host) return;
  if (!document.getElementById('mcTimerPrefsCss')) {
    const st = document.createElement('style');
    st.id = 'mcTimerPrefsCss';
    st.textContent =
      '.timer-float-prefs{display:flex;gap:6px;margin-top:8px;justify-content:center;}' +
      '.tf-pref{padding:4px 10px;border-radius:8px;border:1px solid rgba(255,255,255,0.12);' +
        'background:rgba(255,255,255,0.05);color:#59534b;font-size:10px;font-weight:800;' +
        'letter-spacing:0.05em;cursor:pointer;-webkit-tap-highlight-color:transparent;}' +
      '.tf-pref.on{color:#fbbf24;border-color:rgba(212,175,55,0.4);background:rgba(212,175,55,0.12);}' +
      '.tf-allset{display:inline-flex;align-items:center;min-height:48px;padding:0 12px;font-size:13px;font-weight:800;' +
        'color:var(--accent,#d4af37);text-decoration:none;}';
    document.head.appendChild(st);
  }
  const defs = [
    { k: 'sound',   lbl: '🔊 Sound' },
    { k: 'haptics', lbl: '📳 Vibrate' },
    { k: 'cue10s',  lbl: '⏰ 10s cue' },
    { k: 'keepAwake', lbl: '☀️ Screen on' }
  ];
  const p = MC_PREFS.get();
  host.innerHTML = '';
  defs.forEach(d => {
    const b = document.createElement('button');
    b.className = 'tf-pref' + (p[d.k] ? ' on' : '');
    b.textContent = d.lbl;
    b.addEventListener('click', ev => {
      ev.stopPropagation();
      const cur = MC_PREFS.get();
      MC_PREFS.set(d.k, !cur[d.k]);
      b.classList.toggle('on', !cur[d.k]);
    });
    host.appendChild(b);
  });
  // Every other workout switch lives on its own page. Linked from here because
  // this panel is the one settings surface reachable mid-session: the session
  // toolbar has no width left for another control. Leaving is safe — the
  // session, ticks, drafts and a running rest all survive a navigation (R1).
  if (!host.querySelector('.tf-allset')) {
    const a = document.createElement('a');
    a.className = 'tf-allset';
    a.href = 'workout-settings.html';
    a.textContent = 'All settings \u2192';
    host.appendChild(a);
  }
}

buildTimerFloat();
buildTimerVideo();

// ── SESSION PROGRESS BAR ──
function updateProgress() {
  const all = document.querySelectorAll('.ex-card, .ss-ex');
  const done = document.querySelectorAll('.ex-card.checked, .ss-ex.checked');
  const pct = all.length ? Math.round((done.length / all.length) * 100) : 0;
  const fill = document.getElementById('progFill');
  if (fill) fill.style.width = pct + '%';
}
// Observe DOM for check changes
const _progObs = new MutationObserver(updateProgress);
document.addEventListener('DOMContentLoaded', function() {
  const app = document.getElementById('app');
  if (app) _progObs.observe(app, {subtree:true, attributes:true, attributeFilter:['class']});
  updateProgress();
});

// ── TIMER PRESETS ──
function addTimerPresets() {
  const tf = document.getElementById('timerFloat');
  if (!tf || tf.querySelector('.timer-presets')) return;
  // Presets are a manual-timer convenience, not needed during an auto-rest —
  // park them in the collapsible tray (behind the ⚙️ gear) to keep the live
  // rest view clean. Fall back to the float root if the tray isn't present.
  const host = document.getElementById('tfTray') || tf;
  const presets = document.createElement('div');
  presets.className = 'timer-presets';
  presets.innerHTML = ['45s','60s','90s','2min'].map(function(l) {
    const s = l==='2min'?120:parseInt(l);
    return '<button class="timer-preset" onclick="TMR.setTime && TMR.setTime('+s+',\''+l+'\')" >' + l + '</button>';
  }).join('');
  host.appendChild(presets);
}
document.addEventListener('DOMContentLoaded', function() {
  setTimeout(addTimerPresets, 500);
});

// ── REST PUSH (rest-push-roadmap.md) ──
// A Home Screen app's countdown stops when the phone is locked, so when the
// page is hidden mid-rest the server is asked to push "10 secs left in your
// rest" (supabase/functions/rest-push). Coming back to the page cancels it.
// A rest with 12 s or less left when the page hides is not worth a push.
// mc_rest_push_v1 (sessionStorage) says one is armed, so the next page load
// in the app cancels it when the rest did not survive the navigation.
const MC_REST_PUSH_KEY = 'mc_rest_push_v1';
function _mcRestPushDelay(now, startTime, durationSecs) {
  if (startTime == null || !(durationSecs > 0)) return null;
  const endAt = startTime + durationSecs * 1000;
  if (endAt - now <= 12000) return null;
  return endAt - 10000 - now;
}
function _mcRestPushArm() {
  const sb = window.MC_SB;
  if (!sb || !sb.restPush) return;
  const delay = _mcRestPushDelay(Date.now(), TMR.startTime, TMR.duration);
  if (delay == null) return;
  try { sessionStorage.setItem(MC_REST_PUSH_KEY, '1'); } catch (e) {}
  // The page and theme a tap should bring back (2026-12-06: the tap opened
  // Home, in Sand, after a rest begun in dark on a workout page).
  const page = (location.pathname.split('/').pop() || '') + location.search;
  const theme = document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
  sb.restPush('schedule', delay, { page: page, theme: theme }).catch(function () {});
}
function _mcRestPushDisarm() {
  let armed = false;
  try { armed = sessionStorage.getItem(MC_REST_PUSH_KEY) === '1'; sessionStorage.removeItem(MC_REST_PUSH_KEY); } catch (e) {}
  const sb = window.MC_SB;
  if (armed && sb && sb.restPush) sb.restPush('cancel').catch(function () {});
}
// Cache the auth token while the page is visible: a hiding page may be frozen
// before an async lookup finishes.
document.addEventListener('mc:rest-state', function (e) {
  if (e.detail && e.detail.running && window.MC_SB && MC_SB.primeRestPush) MC_SB.primeRestPush();
});
document.addEventListener('visibilitychange', function () {
  if (document.visibilityState === 'hidden') _mcRestPushArm(); else _mcRestPushDisarm();
});
// On load, after the shared modules (MC_SB) have run.
window.addEventListener('load', function () { if (document.visibilityState !== 'hidden') _mcRestPushDisarm(); });
