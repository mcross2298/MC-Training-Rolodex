/* mc-easy-week.js: one optional easy week between two splits of Mike Cross'
   Favorite Splits or Project Muscle Confusion (cross-program-roadmap.md, XP-11).
   --------------------------------------------------------------------------
   Neither program had a lighter week in 20 to 28 weeks. When the last workout
   of a split's week 4 is logged, that split's page offers seven days at about
   two-thirds of the sets, nothing to failure. Skipping is one tap, and nothing
   changes unless the athlete says yes.

   The split pages load this file. The cut itself is the program deload in
   mc-setlog.js (reduceFor), which reads the same store.

   Store: mc_easy_week_v1 = { k: 'mc-s4' | 'pmc-split4', d: 'YYYY-MM-DD', on }.
   d is the day of the answer; on is false for a skip or an ended week. */
(function () {
  'use strict';
  var KEY = 'mc_easy_week_v1', DAYS = 7, RECENT = 14;
  // A novice's three workouts run eight weeks (mc-level.js).
  function novice(at) { return at.prog === 'mc' && !!window.MC_LEVEL && MC_LEVEL.get('mc') === 'novice'; }

  function read(key) {
    try { var v = JSON.parse(localStorage.getItem(key) || '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; }
    catch (e) { return {}; }
  }
  function stamp(d) { return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  function noon(day) { return new Date(day + 'T12:00:00'); }
  function daysSince(day) { return Math.round((noon(stamp(new Date())) - noon(day)) / 864e5); }

  // The split this page lists, and its last lifting workout: { k, prog, last }.
  function here() {
    var m = /^(mc|pmc)-split(\d)$/.exec(location.pathname.split('/').pop().replace('.html', ''));
    if (!m) return null;
    var last = '';
    [].forEach.call(document.querySelectorAll('a.wcard, a.workout-card'), function (a) {
      var h = a.getAttribute('href') || '', id = (/^(mc-s\d-[\w-]+)\.html/.exec(h) || /#(split\d_[a-z0-9]+)/.exec(h) || [])[1];
      if (id && !/_(core|abs)$/.test(id)) last = id;
    });
    return last ? { prog: m[1], k: m[1] === 'mc' ? 'mc-s' + m[2] : 'pmc-split' + m[2], last: last } : null;
  }

  // The day that workout was last trained in its last week, easy sets aside.
  function endedOn(at) {
    var LAST_WEEK = novice(at) ? '8' : '4', log = read('mc_setlog_v1'), day = '';
    Object.keys(log).forEach(function (key) {
      var page = key.split('|')[0];
      if (at.prog === 'mc' ? page !== at.last : page !== 'pmc-workout' && page !== 'cat-pmc') return;
      (Array.isArray(log[key]) ? log[key] : []).forEach(function (s) {
        if (!s || !/^\d{4}-\d\d-\d\d$/.test(s.d || '') || s.d <= day) return;
        var hit = Object.keys(s.sets || {}).some(function (n) {
          var x = s.sets[n] || {}, wk = String(x.wk || '');
          return !x.dl && (/\|(\d+)/.exec(wk) || [])[1] === LAST_WEEK && (at.prog === 'mc' || (wk + '~').indexOf('x' + at.last + '~') > 0);
        });
        if (hit) day = s.d;
      });
    });
    return day;
  }

  function save(at, on) {
    var json = JSON.stringify({ k: at.k, d: stamp(new Date()), on: on });
    if (window.MC_LOG && MC_LOG.writeStore) MC_LOG.writeStore(KEY, json);
    else try { localStorage.setItem(KEY, json); } catch (e) {}
    paint(at);
  }

  function paint(at) {
    var old = document.getElementById('mcEasyWeek'); if (old) old.remove();
    var v = read(KEY), mine = v.k === at.k && /^\d{4}-/.test(v.d || ''), text, buttons;
    var left = mine && v.on ? DAYS - daysSince(v.d) : 0;
    if (left > 0 && left <= DAYS) {
      var end = noon(v.d); end.setDate(end.getDate() + DAYS - 1);
      text = ['Easy week is on', 'Fewer sets in every workout of this split, nothing to failure. It ends after ' +
        end.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' }) + '.'];
      buttons = [['off', 'End it now']];
    } else {
      var day = endedOn(at);
      if (!day || daysSince(day) > RECENT || (mine && v.d >= day)) return;
      text = novice(at) ? ['Eight weeks done. Want an easy week?', 'Seven days of these same workouts with fewer sets. Then start again at week 1 with the weights you built.']
        : ['Split done. Want an easy week?', 'Seven days of these same workouts with about two-thirds of the sets and nothing to failure. Then start your next split fresh.'];
      buttons = [['on', 'Take it'], ['off', 'Skip it']];
    }
    var box = document.createElement('section');
    box.id = 'mcEasyWeek';
    box.setAttribute('aria-label', 'Easy week');
    box.style.cssText = 'width:calc(100% - 32px);max-width:680px;margin:16px auto;padding:16px;border:1px solid var(--border-dim,rgba(255,255,255,0.2));border-radius:var(--r-md,12px);box-sizing:border-box;';
    box.innerHTML = '<div style="font-size:var(--fs-md,16px);font-weight:700;color:var(--text);">' + text[0] + '</div>' +
      '<p style="margin:6px 0 12px;font-size:var(--fs-sm,14px);line-height:1.5;color:var(--muted);">' + text[1] + '</p>' +
      '<div style="display:flex;flex-wrap:wrap;gap:8px;">' + buttons.map(function (b, i) {
        return '<button type="button" data-easy="' + b[0] + '" style="flex:1 1 140px;min-height:48px;padding:0 16px;border-radius:10px;font:inherit;font-size:15px;font-weight:700;cursor:pointer;color:var(--text);background:transparent;border:1px solid ' +
          (i || buttons.length === 1 ? 'var(--border-dim,rgba(255,255,255,0.2))' : 'currentColor') + ';">' + b[1] + '</button>';
      }).join('') + '</div>';
    box.addEventListener('click', function (e) {
      var b = e.target.closest('[data-easy]'); if (b) save(at, b.getAttribute('data-easy') === 'on');
    });
    var tabs = document.querySelector('.week-tabs'), head = tabs || document.querySelector('.hero');
    if (head) head.after(box);
  }

  function start() {
    var at = here();
    if (at && (!window.MC_PROGRAM_VERSION || MC_PROGRAM_VERSION.isRevised(at.prog))) paint(at);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
