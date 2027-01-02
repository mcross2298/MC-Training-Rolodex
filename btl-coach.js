/* btl-coach.js: the weight Built to Last suggests, and the week 8 result
   (built-to-last-roadmap.md). It only suggests: it fills a box the athlete has not
   touched, the way mc-suggest.js does, and never changes one they typed in.
   --------------------------------------------------------------------------
     MC_BTL_COACH.advise(store, kind, lift, week)  -> { w, text }   pure
     MC_BTL_COACH.results(store)                   -> the four lifts, week 1 and week 8

   mc-suggest.js leaves a card alone while it carries data-mc-coach. */
(function () {
  'use strict';
  var PAGE = 'btl-block|x-', STEP = 5;

  function slug(name) { return String(name).trim().replace(/\s+/g, '-').toLowerCase(); }
  function num(v) { var n = parseFloat(v); return isFinite(n) && n > 0 && n <= 5000 ? n : 0; }
  function round5(n) { return Math.max(45, Math.round(n / 5) * 5); }

  // The sets of one lift in one program week, newest day first. A set says which
  // week it was ticked in: `wk` is "btl|3", with a suffix the logger may add.
  function inWeek(store, name, week, since) {
    var list = store && store[PAGE + slug(name)], out = [];
    (Array.isArray(list) ? list : []).forEach(function (s) {
      if (!s || !s.sets || typeof s.sets !== 'object' || (since && String(s.d) < since)) return;
      var sets = Object.keys(s.sets).sort(function (a, b) { return parseFloat(a) - parseFloat(b); })
        .map(function (k) { return s.sets[k]; })
        .filter(function (x) { return x && num(x.w) && +(/^btl\|(\d+)/.exec(x.wk || '') || [])[1] === week; });
      if (sets.length) out.push({ d: String(s.d), sets: sets });
    });
    return out.sort(function (a, b) { return a.d < b.d ? 1 : a.d > b.d ? -1 : 0; })[0] || null;
  }
  function test(store, lift, week, since) {
    var s = inWeek(store, lift + ' (test)', week, since), x = s && s.sets[0];
    return x && num(x.r) ? { d: s.d, w: num(x.w), r: Math.round(num(x.r)) } : null;
  }
  // The latest heavy work before `week` in this run of the program, and whether every
  // rep the card asked for was done.
  function heavy(store, lift, before, since) {
    for (var w = before - 1; w >= 1; w--) {
      var s = inWeek(store, lift, w, since);
      if (!s) continue;
      var top = Math.max.apply(null, s.sets.map(function (x) { return num(x.w); }));
      var ask = /^(\d+)\D+(\d+)/.exec((s.sets[0].sc || '')) || [];
      return { week: w, w: top, hit: s.sets.length >= (+ask[1] || 1) && s.sets.every(function (x) { return num(x.r) >= (+ask[2] || 1); }) };
    }
    return null;
  }
  function lb(w) { return w + ' lb'; }

  function compare(was, now) {
    if (now.w !== was.w) return 'Week 1 was ' + lb(was.w) + ' × ' + was.r + '. Today was ' + lb(now.w) + ' × ' + now.r + ', a different weight, so the reps don\'t compare.';
    var up = now.r - was.r, head = lb(was.w) + ': ' + was.r + ' in week 1, ' + now.r + ' now. ';
    if (up >= 2) return head + up + ' more reps, a clear sign you got stronger.';
    if (up === 1) return head + '1 more rep. Two or more is a clearer sign.';
    if (up === 0) return head + 'The same as week 1.';
    return head + 'Fewer than week 1. One test is one day. You can test again when you feel fresh.';
  }

  function advise(store, kind, lift, week) {
    var T = test(store, lift, 1), since = T ? T.d : '', prev;
    if (kind === 'test') {
      if (week === 1) return { w: 0, text: T ? 'Logged: ' + lb(T.w) + ' × ' + T.r + '. Week 8 uses this same weight.' : 'Your test: 5 to 8 good reps, stop one short. Type the reps you did.' };
      if (!T) return { w: 0, text: 'No week 1 test on this phone. Pick a weight for 5 to 8 good reps and stop one short.' };
      var now = test(store, lift, 8, since);
      return { w: T.w, text: now ? compare(T, now) : 'Week 1: ' + lb(T.w) + ' × ' + T.r + '. Same weight today, stop one short. Type the reps you did.' };
    }
    if (kind === 'light') {
      prev = heavy(store, lift, 9, since);
      var from = prev ? prev.w : T ? T.w * 0.9 : 0;
      if (!from) return { w: 0, text: 'Light: pick a weight you could lift about 15 times.' };
      return { w: round5(from * 0.8), text: 'Light: about 80% of your heavy ' + lb(prev ? prev.w : round5(from)) + '.' };
    }
    if (week === 1) return T ? { w: round5(T.w * 0.9), text: '90% of today\'s ' + lb(T.w) + ' test.' }
                             : { w: 0, text: 'Do the test first. Then these sets are at 90% of that weight.' };
    if (week === 7) {
      var four = inWeek(store, lift, 4, since);
      if (four) return { w: Math.max.apply(null, four.sets.map(function (x) { return num(x.w); })), text: 'Easy week: week 4\'s weight, fewer sets.' };
      return T ? { w: T.w, text: 'Easy week: your test weight, fewer sets.' } : { w: 0, text: 'Easy week: a weight that never feels hard.' };
    }
    prev = heavy(store, lift, week, since);
    if (week === 4 && T) {
      if (prev && prev.w > T.w) return { w: prev.w, text: 'Last week\'s ' + lb(prev.w) + ' is already above your ' + lb(T.w) + ' test. Stay there.' };
      return { w: T.w, text: 'Start at your test weight.' };
    }
    if (!prev) {
      if (!T) return { w: 0, text: 'Pick a weight that leaves about 2 good reps.' };
      return week < 4 ? { w: round5(T.w * 0.9), text: '90% of your ' + lb(T.w) + ' test.' } : { w: T.w, text: 'Start at your test weight.' };
    }
    return prev.hit ? { w: prev.w + STEP, text: 'Every rep done in week ' + prev.week + ', so add ' + STEP + ' lb.' }
                    : { w: prev.w, text: 'Some reps were missed in week ' + prev.week + ', so repeat ' + lb(prev.w) + '.' };
  }

  function results(store, lifts) {
    return lifts.map(function (l) {
      var was = test(store, l.name, 1);
      return { name: l.short, was: was, now: was && test(store, l.name, 8, was.d) };
    });
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { advise: advise, results: results, compare: compare };
  if (typeof window === 'undefined') return;

  function read() { try { return JSON.parse(localStorage.getItem('mc_setlog_v1') || '{}') || {}; } catch (e) { return {}; } }

  function fill(inp, w) {
    if ((inp.value.trim() && !inp.dataset.ghost) || (inp.value === String(w) && inp.dataset.ghost)) return;
    inp.value = inp.dataset.fill = String(w); inp.placeholder = w + ' lb';
    inp.dataset.ghost = '1'; inp.classList.add('mcl-ghost');
  }
  function paint() {
    var cards = document.querySelectorAll('[data-btl-coach]'); if (!cards.length) return;
    var store = read();
    [].forEach.call(cards, function (card) {
      var line = card.querySelector('.btl-coach');
      // Swapped for another lift: these numbers belong to the first one.
      if (card.hasAttribute('data-mc-swap-name')) {
        card.removeAttribute('data-mc-coach'); if (line) line.hidden = true;
        return;
      }
      var kind = card.dataset.btlCoach, a = advise(store, kind, card.dataset.btlLift, +card.dataset.btlWeek);
      if (!card.hasAttribute('data-mc-coach')) card.setAttribute('data-mc-coach', '');
      if (line) { if (line.hidden) line.hidden = false; if (line.textContent !== a.text) line.textContent = a.text; }
      [].forEach.call(card.querySelectorAll('.mcl-row:not(.mcl-row-amrap):not(.mcl-carried)'), function (row) {
        if (row.querySelector('.mcl-ck.done')) return;
        if (a.w) fill(row.querySelector('.mcl-w'), a.w);
        // The test is only worth the reps really done, so nothing is filled in for them.
        var r = kind === 'test' && row.querySelector('.mcl-r');
        if (r && r.dataset.ghost) { r.value = ''; r.placeholder = 'reps'; r.classList.remove('mcl-ghost'); delete r.dataset.ghost; delete r.dataset.fill; }
      });
    });
  }
  // No reps typed, no test: ask for them instead of logging a blank.
  document.addEventListener('click', function (e) {
    var ck = e.target.closest && e.target.closest('[data-btl-coach="test"][data-mc-coach] .mcl-ck');
    if (ck && !ck.classList.contains('done')) {
      var r = ck.closest('.mcl-row').querySelector('.mcl-r');
      if (r && !r.value.trim()) {
        e.preventDefault(); e.stopImmediatePropagation(); r.focus();
        var line = ck.closest('[data-btl-coach]').querySelector('.btl-coach');
        if (line) line.textContent = 'Type the reps you did, then tick the set.';
        return;
      }
    }
    if (e.target.closest && e.target.closest('.mcl-ck')) setTimeout(paint, 60);
  }, true);

  function start() {
    if (window.MC_SCAN && MC_SCAN.subscribe) { MC_SCAN.subscribe(paint); MC_SCAN.start(); }
    paint();
  }
  window.MC_BTL_COACH = { advise: advise, results: results, compare: compare, paint: paint };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
