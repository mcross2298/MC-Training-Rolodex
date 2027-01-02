/* ==========================================================================
   mc-habits.js — a daily habits card (window.MC_HABITS)
   --------------------------------------------------------------------------
   One tap marks a habit done; an amount (grams, minutes) is optional. Walking
   is three after-meal walks (5 min each) plus any extra minutes, and the
   card adds the last 7 days of walking to logged Zone 2 cardio so a weekly
   Zone 2 target can be shown.

   Store: mc_habits_v1, one record per local day —
     { "YYYY-MM-DD": { creatine, creatineG, protein, proteinG,
                        meals: [0|1, 0|1, 0|1], walkMin, sauna, ts } }
   Synced with mc-sync.js's `dictByTs` rule (a day's record, latest edit
   wins) and backed up by mc-export.js. Declared in store-registry.json.

   This module never names a program. Everything program-specific comes in
   through mount()'s cfg:
     { color: '#rrggbb', zone2Routines: ['<routine id>', ...],
       zone2Min: 180, zone2Max: 200, sauna: true,
       weekFrom: 'YYYY-MM-DD' (optional), startedAt: ISO (optional) }
   ========================================================================== */
(function () {
  var KEY = 'mc_habits_v1';
  var MEALS = ['Breakfast', 'Lunch', 'Dinner'];
  var MEAL_MIN = 5;

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function dayKey(d) {
    d = d || new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  function num(v) { var n = parseFloat(v); return isFinite(n) && n > 0 ? n : 0; }

  function readAll() {
    try {
      var o = JSON.parse(localStorage.getItem(KEY) || '{}');
      return (o && typeof o === 'object' && !Array.isArray(o)) ? o : {};
    } catch (e) { return {}; }
  }
  function get(key) {
    var r = readAll()[key || dayKey()];
    r = (r && typeof r === 'object') ? r : {};
    var meals = Array.isArray(r.meals) ? r.meals : [];
    return {
      creatine: !!r.creatine, creatineG: num(r.creatineG),
      protein: !!r.protein, proteinG: num(r.proteinG),
      meals: [0, 1, 2].map(function (i) { return meals[i] ? 1 : 0; }),
      walkMin: num(r.walkMin), sauna: !!r.sauna, ts: r.ts || 0
    };
  }
  function set(key, patch) {
    key = key || dayKey();
    var all = readAll();
    var rec = get(key);
    Object.keys(patch || {}).forEach(function (k) { rec[k] = patch[k]; });
    rec.ts = Date.now();
    all[key] = rec;
    try { localStorage.setItem(KEY, JSON.stringify(all)); }
    catch (e) { try { window.MC_ERRLOG && MC_ERRLOG.rec('storage', 'mc_habits_v1 write failed'); } catch (_) {} }
    try { document.dispatchEvent(new CustomEvent('mc:habits-changed', { detail: { day: key } })); } catch (e) {}
    return rec;
  }

  function walkMinutes(rec) {
    rec = rec || {};
    var m = (rec.meals || []).reduce(function (n, x) { return n + (x ? 1 : 0); }, 0);
    return m * MEAL_MIN + num(rec.walkMin);
  }
  // Daily habits done: creatine, protein, all three after-meal walks.
  function doneCount(rec) {
    return (rec.creatine ? 1 : 0) + (rec.protein ? 1 : 0) +
      ((rec.meals || []).every(function (x) { return x; }) && (rec.meals || []).length === 3 ? 1 : 0);
  }

  // The last 7 local days, today included: walking + logged Zone 2 cardio.
  function zone2Week(cfg, now) {
    now = now || new Date();
    var start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6).getTime();
    var walk = 0, cardio = 0, i;
    for (i = 0; i < 7; i++) {
      var d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      walk += walkMinutes(get(dayKey(d)));
    }
    var ids = (cfg && cfg.zone2Routines) || [];
    if (ids.length) {
      var log = [];
      try { log = JSON.parse(localStorage.getItem('mc_cond_log_v1') || '[]'); } catch (e) {}
      if (Array.isArray(log)) log.forEach(function (e) {
        if (!e || ids.indexOf(e.routineId) < 0) return;
        var t = Date.parse(e.date);
        if (t >= start && t <= now.getTime() + 60000) cardio += num(e.timeSec) / 60;
      });
    }
    return { walk: Math.round(walk), cardio: Math.round(cardio), total: Math.round(walk + cardio) };
  }

  // The current week so far: from cfg.weekFrom ('YYYY-MM-DD', the start of
  // the program week containing today, from MC_PROGRAM_PROGRESS's
  // currentWeekWindow(); the same windows the program's Progress view counts)
  // to today, or the last 7 days when no week is open. Counts days only.
  function weekSoFar(cfg, now) {
    now = now || new Date();
    var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    var from = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 6), days = 7, inProgram = false;
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(cfg && cfg.weekFrom || ''));
    if (m) {
      var s0 = new Date(+m[1], +m[2] - 1, +m[3]);
      var diff = Math.round((today - s0) / 86400000);
      if (diff >= 0 && diff < 366) { from = s0; days = diff + 1; inProgram = true; }
    }
    var out = { creatine: 0, protein: 0, walk: 0, days: days, inProgram: inProgram };
    for (var i = 0; i < days; i++) {
      var r = get(dayKey(new Date(from.getFullYear(), from.getMonth(), from.getDate() + i)));
      if (r.creatine) out.creatine++;
      if (r.protein) out.protein++;
      if (walkMinutes(r) > 0) out.walk++;
    }
    return out;
  }

  // ---- the card -------------------------------------------------------------
  // The card edits today, or one of the last 6 days (a missed entry), never
  // a day before the program's start. off is 0 (today) .. -maxBack(cfg).
  var BACK_DAYS = 6;
  function offsetDay(off, now) {
    now = now || new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate() + (off || 0));
  }
  function maxBack(cfg, now) {
    var st = cfg && cfg.startedAt ? new Date(cfg.startedAt) : null;
    if (!st || isNaN(st.getTime())) return BACK_DAYS;
    var t = offsetDay(0, now), s0 = new Date(st.getFullYear(), st.getMonth(), st.getDate());
    return Math.max(0, Math.min(BACK_DAYS, Math.round((t - s0) / 86400000)));
  }
  function dayLabel(off, now) {
    if (!off) return 'Today';
    if (off === -1) return 'Yesterday';
    return offsetDay(off, now).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  }
  function ensureStylesheet() {
    if (document.querySelector('link[href*="mc-habits.css"]')) return;
    var l = document.createElement('link');
    l.rel = 'stylesheet'; l.href = 'mc-habits.css';
    document.head.appendChild(l);
  }
  function rgbOf(hex) {
    var c = String(hex || '').replace('#', '');
    if (!/^[0-9a-f]{6}$/i.test(c)) return '216,180,99';
    return parseInt(c.slice(0, 2), 16) + ',' + parseInt(c.slice(2, 4), 16) + ',' + parseInt(c.slice(4, 6), 16);
  }
  function tick(k, label, on) {
    return '<button type="button" class="mch-tick" data-k="' + k + '" aria-pressed="' + (on ? 'true' : 'false') + '">' +
      '<span class="mch-box" aria-hidden="true">' + (on ? '✓' : '') + '</span>' + label + '</button>';
  }
  function amt(k, val, unit, label) {
    return '<label class="mch-amt"><input type="text" inputmode="decimal" autocomplete="off" data-amt="' + k + '" value="' +
      (val ? String(val) : '') + '" placeholder="–" aria-label="' + label + '"/><span>' + unit + '</span></label>';
  }

  function render(el, cfg) {
    var lim = maxBack(cfg);
    var off = Math.max(-lim, Math.min(0, el.__mchOff || 0));
    el.__mchOff = off;
    var key = dayKey(offsetDay(off));
    var r = get(key);
    var lbl = dayLabel(off);
    var z = zone2Week(cfg);
    var target = (cfg.zone2Min && cfg.zone2Max) ? cfg.zone2Min + '–' + cfg.zone2Max : (cfg.zone2Min || '');
    el.innerHTML =
      '<section class="mch" style="--mch-rgb:' + rgbOf(cfg.color) + '" aria-label="Habits, ' + lbl + '">' +
        '<div class="mch-h"><span>' + (off ? 'Habits' : 'Today’s habits') + '</span><span class="mch-sum">' + doneCount(r) + ' of 3 done</span></div>' +
        (lim ? '<div class="mch-days">' +
          '<button type="button" class="mch-nav" data-step="-1" aria-label="Previous day"' + (off <= -lim ? ' disabled' : '') + '>‹</button>' +
          '<span class="mch-day" aria-live="polite">' + lbl + (off ? '' : ' · ' + offsetDay(0).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })) + '</span>' +
          '<button type="button" class="mch-nav" data-step="1" aria-label="Next day"' + (off >= 0 ? ' disabled' : '') + '>›</button>' +
        '</div>' : '') +
        '<div class="mch-row">' + tick('creatine', 'Creatine', r.creatine) + amt('creatineG', r.creatineG, 'g', 'Creatine grams (optional)') + '</div>' +
        '<div class="mch-row">' + tick('protein', 'Protein', r.protein) + amt('proteinG', r.proteinG, 'g', 'Protein grams (optional)') + '</div>' +
        '<div class="mch-lbl">Walk after meals · ' + MEAL_MIN + ' min each</div>' +
        '<div class="mch-meals">' + MEALS.map(function (m, i) {
          return '<button type="button" class="mch-meal" data-meal="' + i + '" aria-pressed="' + (r.meals[i] ? 'true' : 'false') + '">' +
            (r.meals[i] ? '✓ ' : '') + m + '</button>';
        }).join('') + '</div>' +
        '<div class="mch-row mch-row-walk"><span class="mch-lbl2">Other walking</span>' + amt('walkMin', r.walkMin, 'min', 'Other walking, minutes') + '</div>' +
        (cfg.sauna ? '<div class="mch-row">' + tick('sauna', 'Sauna + cold <em>(optional)</em>', r.sauna) + '</div>' : '') +
        '<div class="mch-foot">' +
          '<div>Walked ' + (off ? 'that day' : 'today') + ': <b>' + walkMinutes(r) + ' min</b></div>' +
          (function () {
            var wk = weekSoFar(cfg);
            return '<div>' + (wk.inProgram ? 'This week (day ' + wk.days + ')' : 'Last 7 days') + ': creatine <b>' + wk.creatine + '/' + wk.days +
              '</b> · protein <b>' + wk.protein + '/' + wk.days + '</b> · walks <b>' + wk.walk + '/' + wk.days + '</b></div>';
          })() +
          (target ? '<div>Zone 2, last 7 days: <b>' + z.total + ' min</b> of ' + target +
            ' <span class="mch-split">(' + z.walk + ' walking + ' + z.cardio + ' cardio)</span></div>' : '') +
        '</div>' +
      '</section>';
  }

  function mount(el, cfg) {
    if (!el) return;
    cfg = cfg || {};
    ensureStylesheet();
    render(el, cfg);
    if (el.__mchBound) { el.__mchCfg = cfg; return; }
    el.__mchBound = true; el.__mchCfg = cfg;
    el.addEventListener('click', function (e) {
      var nav = e.target.closest('.mch-nav');
      if (nav && el.contains(nav)) {
        if (nav.disabled) return;
        el.__mchOff = (el.__mchOff || 0) + (+nav.getAttribute('data-step') || 0);
        render(el, el.__mchCfg);
        var again = el.querySelector('.mch-nav[data-step="' + nav.getAttribute('data-step') + '"]');
        if (again && !again.disabled) again.focus(); else { var other = el.querySelector('.mch-nav:not([disabled])'); if (other) other.focus(); }
        return;
      }
      var b = e.target.closest('.mch-tick,.mch-meal');
      if (!b || !el.contains(b)) return;
      var key = dayKey(offsetDay(el.__mchOff || 0));
      var r = get(key);
      if (b.hasAttribute('data-meal')) {
        var i = +b.getAttribute('data-meal'), meals = r.meals.slice();
        meals[i] = meals[i] ? 0 : 1;
        set(key, { meals: meals });
      } else {
        var k = b.getAttribute('data-k'), p = {};
        p[k] = !r[k];
        set(key, p);
      }
      try { window.MC_HAPTICS && MC_HAPTICS.tap(); } catch (_) {}
      render(el, el.__mchCfg);
    });
    // An amount saves on change (blur / Done), and typing one marks the habit
    // done: nobody enters 5 g of creatine they did not take.
    el.addEventListener('change', function (e) {
      var inp = e.target.closest('[data-amt]');
      if (!inp) return;
      var k = inp.getAttribute('data-amt'), v = num(inp.value), p = {};
      p[k] = v;
      if (v && k === 'creatineG') p.creatine = true;
      if (v && k === 'proteinG') p.protein = true;
      set(dayKey(offsetDay(el.__mchOff || 0)), p);
      render(el, el.__mchCfg);
    });
    mounted.push(el);
  }

  // A new day, or a pull from another device, repaints on return. One
  // listener for every card; a card no longer in the page is dropped.
  var mounted = [];
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) return;
    mounted = mounted.filter(function (el) { return el.isConnected; });
    mounted.forEach(function (el) { if (!el.contains(document.activeElement)) render(el, el.__mchCfg); });
  });

  window.MC_HABITS = {
    KEY: KEY, dayKey: dayKey, readAll: readAll, get: get, set: set,
    walkMinutes: walkMinutes, doneCount: doneCount, maxBack: maxBack, zone2Week: zone2Week, weekSoFar: weekSoFar, mount: mount
  };
})();
