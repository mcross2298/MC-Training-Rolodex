/* ==========================================================================
   mc-wrapped.js — MC Wrapped: the periodic recap card (Horizon 4)
   --------------------------------------------------------------------------
   Auto-generates a month / year recap from data already on the device:
     mc_workout_log_v1  workouts, sets, tonnage, PRs, favorite lift
     mc_activity.days   training days + longest streak in the period
     mc_max_v1          verified maxes set in the period
     MC_MUSCLES         most-trained muscle group
   Renders the on-page card and exports a 1080×1350 PNG via canvas
   ("Save card") for sharing anywhere. Fully offline.
   ========================================================================== */
(function () {

  // ---- cluster reps: one implementation, in mc-log-read.js (audit P2-08) ---
  // Resolved LAZILY, never captured at parse time: <script> order across ~140
  // pages does not guarantee mc-log-read.js has run when this file parses.
  // These are thin delegators, not a second copy of the arithmetic — the same
  // shape this file already uses for logs()/setsOf(), and the reason
  // check-single-impl.js is not the right tool for them.
  function _mcLog() {
    if (typeof window !== 'undefined' && window.MC_LOG) return window.MC_LOG;
    try { return require('./mc-log-read.js'); } catch (e) { return null; }
  }
  function repsTotal(v) { var L = _mcLog(); return L ? L.repsTotal(v) : 0; }
  function repsTop(v)   { var L = _mcLog(); return L ? L.repsTop(v) : 0; }

  // FIX-04 (audit L-03): `(e.sets || [])` guards a MISSING set list and
  // nothing else — an object where an array belongs throws
  // `.forEach is not a function`, and a null member throws one level in.
  // One-line delegation to the single implementation in mc-log-read.js
  // rather than a seventh private copy of the filtering itself.
  function setsOf(e) {
    return (typeof window !== 'undefined' && window.MC_LOG && window.MC_LOG.readSets)
      ? window.MC_LOG.readSets(e) : [];
  }
  var $ = function (id) { return document.getElementById(id); };
  var DAY = 24 * 3600 * 1000;

  function read(k, fb) {
    try { return JSON.parse(localStorage.getItem(k) || fb) || JSON.parse(fb); }
    catch (e) { return JSON.parse(fb); }
  }
  function fmtTons(n) {
    if (n >= 1000000) return (Math.round(n / 100000) / 10) + 'M';
    if (n >= 1000) return (Math.round(n / 100) / 10) + 'k';
    return String(Math.round(n));
  }

  // ---- periods ---------------------------------------------------------------
  function periods() {
    var now = new Date();
    var mStart = new Date(now.getFullYear(), now.getMonth(), 1);
    var lmStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    var yStart = new Date(now.getFullYear(), 0, 1);
    return [
      { id: 'month', lbl: 'This Month', from: mStart.getTime(), to: Date.now(),
        title: now.toLocaleDateString('en-US', { month: 'long', year: 'numeric' }) },
      { id: 'lastmonth', lbl: 'Last Month', from: lmStart.getTime(), to: mStart.getTime() - 1,
        title: lmStart.toLocaleDateString('en-US', { month: 'long', year: 'numeric' }) },
      { id: 'year', lbl: 'This Year', from: yStart.getTime(), to: Date.now(),
        title: String(now.getFullYear()) }
    ];
  }

  // ---- compute -----------------------------------------------------------------
  function compute(p) {
    // Fleet audit B-WIRE-003 / R7: the whole history, archive included; the
    // log alone holds only the newest 200, so a busy year was cut short.
    var logs = (window.MC_LOG && typeof MC_LOG.readAllWorkouts === 'function')
      ? MC_LOG.readAllWorkouts() : read('mc_workout_log_v1', '[]');
    if (!Array.isArray(logs)) logs = [];
    var act = read('mc_activity', '{}');
    var maxes = read('mc_max_v1', '[]');

    var s = { title: p.title, workouts: 0, sets: 0, tonnage: 0, prs: 0,
              topPr: null, fav: null, muscle: null, streak: 0, days: 0, maxes: 0 };
    var favCount = {}, muscleSets = {};

    logs.forEach(function (e) {
      var t = new Date(e.date || 0).getTime();
      if (t < p.from || t > p.to) return;
      s.workouts++;
      s.prs += (window.MC_LOG && window.MC_LOG.prLifts) ? window.MC_LOG.prLifts(e) : (e.prs || 0);
      var seen = {};
      setsOf(e).forEach(function (set) {
        s.sets++;
        // P2-08: cluster sets store "5+5+6"; parseInt counted only the first.
        var w = parseFloat(set.weight) || 0, r = repsTotal(set.reps);
        s.tonnage += w * r;
        if (set.pr && w && (!s.topPr || w > s.topPr.w)) s.topPr = { name: set.name, w: w };
        var k = String(set.name || '').trim();
        if (k && !seen[k]) { favCount[k] = (favCount[k] || 0) + 1; seen[k] = 1; }
        if (window.MC_MUSCLES && k) {
          var g = MC_MUSCLES.classify(k);
          muscleSets[g.id] = muscleSets[g.id] || { g: g, n: 0 };
          muscleSets[g.id].n++;
        }
      });
    });

    Object.keys(favCount).forEach(function (k) {
      if (!s.fav || favCount[k] > s.fav.n) s.fav = { name: k, n: favCount[k] };
    });
    Object.keys(muscleSets).forEach(function (k) {
      if (!s.muscle || muscleSets[k].n > s.muscle.n) s.muscle = muscleSets[k];
    });

    maxes.forEach(function (m) {
      var t = new Date(m.date || 0).getTime();
      if (t >= p.from && t <= p.to) s.maxes++;
    });

    // training days + longest streak inside the period. Fleet audit
    // B-WIRE-004: counted by the rule the dashboard's streak uses
    // (mc-streak.js history mode) — a weekday the athlete historically rests
    // on neither counts nor breaks a run — so a Mon-Fri athlete's best is not
    // capped at 5 here while Home shows 20. With no established pattern it
    // falls back to consecutive calendar days, and says so in its unit.
    var days = (window.MC_LOG && MC_LOG.trainedDays) ? MC_LOG.trainedDays(act.days) : (act.days || {});
    var pattern = null;
    try { if (window.MCBridge && MCBridge.likelyTrainingDays) pattern = MCBridge.likelyTrainingDays(); } catch (e) {}
    var CODES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    var usePattern = !!pattern && CODES.some(function (c) { return pattern[c]; });
    s.streakUnit = usePattern ? 'workout' : 'day';
    var run = 0, cur = new Date(p.from);
    while (cur.getTime() <= p.to) {
      var key = cur.getFullYear() + '-' + String(cur.getMonth() + 1).padStart(2, '0') +
                '-' + String(cur.getDate()).padStart(2, '0');
      var restDay = usePattern && !pattern[CODES[(cur.getDay() + 6) % 7]];
      if (days[key]) s.days++;
      if (!restDay) {
        if (days[key]) { run++; if (run > s.streak) s.streak = run; }
        else run = 0;
      }
      cur = new Date(cur.getTime() + DAY);
    }
    return s;
  }

  // ---- on-page render ------------------------------------------------------------
  var current = null;

  function rows(s) {
    var out = [
      ['🏋️', s.workouts + ' workouts', s.days + ' training days'],
      ['🔩', s.sets + ' sets logged', fmtTons(s.tonnage) + ' lb moved'],
    ];
    if (s.streak > 1) out.push(['🔥', s.streak + '-' + (s.streakUnit || 'day') + ' best streak', '']);
    if (s.topPr) out.push(['🏆', s.prs + ' PRs', 'biggest: ' + s.topPr.name + ' · ' + s.topPr.w + ' lb']);
    else if (s.prs) out.push(['🏆', s.prs + ' PRs', '']);
    if (s.maxes) out.push(['🥇', s.maxes + ' verified max' + (s.maxes > 1 ? 'es' : ''), 'tested in Max-Out Mode']);
    if (s.fav) out.push(['❤️', 'Favorite lift', s.fav.name + ' · ' + s.fav.n + ' sessions']);
    if (s.muscle) out.push([s.muscle.g.icon, 'Most-trained muscle', s.muscle.g.label + ' · ' + s.muscle.n + ' sets']);
    return out;
  }

  function render(p) {
    current = compute(p);
    var s = current;
    var host = $('wrapCard');
    if (!s.workouts && !s.days) {
      host.innerHTML = '<div class="wr-empty">Nothing logged in this period yet.<br>' +
        'Finish a workout and come back — Wrapped builds itself.</div>';
      $('wrapSave').style.display = 'none';
      return;
    }
    host.innerHTML =
      '<div class="wr-eyebrow">MC TRAINING · WRAPPED</div>' +
      '<div class="wr-title">' + s.title + '</div>' +
      rows(s).map(function (r) {
        return '<div class="wr-row"><span class="wr-ico">' + r[0] + '</span>' +
          '<span class="wr-main">' + r[1] + '</span>' +
          '<span class="wr-sub">' + String(r[2]).replace(/&/g, '&amp;').replace(/</g, '&lt;') + '</span></div>';
      }).join('') +
      '<div class="wr-foot">Every rep counted. ⚡</div>';
    $('wrapSave').style.display = 'block';
  }

  // ---- PNG export ------------------------------------------------------------------
  function save() {
    if (!current) return;
    var s = current;
    var W = 1080, H = 1350;
    var cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    var x = cv.getContext('2d');
    var gold = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#d4af37';

    x.fillStyle = '#0a0a0a'; x.fillRect(0, 0, W, H);
    var grad = x.createRadialGradient(W * 0.2, H * 0.15, 60, W * 0.2, H * 0.15, 900);
    grad.addColorStop(0, 'rgba(212,175,55,0.14)'); grad.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = grad; x.fillRect(0, 0, W, H);
    x.strokeStyle = gold; x.lineWidth = 6; x.strokeRect(24, 24, W - 48, H - 48);

    x.fillStyle = gold;
    x.font = '700 34px system-ui'; x.letterSpacing = '10px';
    x.fillText('MC TRAINING · WRAPPED', 70, 130);
    x.letterSpacing = '0px';
    x.fillStyle = '#ffffff'; x.font = '900 92px system-ui';
    x.fillText(s.title, 70, 240);

    var y = 360;
    rows(s).forEach(function (r) {
      x.font = '56px system-ui'; x.fillText(r[0], 70, y);
      x.fillStyle = '#ffffff'; x.font = '900 52px system-ui';
      x.fillText(r[1], 170, y);
      if (r[2]) {
        x.fillStyle = '#a8a196'; x.font = '600 34px system-ui';
        x.fillText(r[2], 170, y + 46);
      }
      x.fillStyle = '#ede7d9';
      y += r[2] ? 128 : 96;
    });

    x.fillStyle = gold; x.font = '800 36px system-ui';
    x.fillText('Every rep counted. ⚡', 70, H - 90);

    cv.toBlob(function (blob) {
      var file = new File([blob], 'mc-wrapped.png', { type: 'image/png' });
      if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
        navigator.share({ files: [file], title: 'MC Wrapped — ' + s.title }).catch(function () {});
      } else {
        var a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'mc-wrapped-' + s.title.replace(/\s+/g, '-').toLowerCase() + '.png';
        a.click();
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000);
      }
    }, 'image/png');
  }

  // ---- wire --------------------------------------------------------------------------
  var ps = periods();
  $('wrapTabs').innerHTML = ps.map(function (p, i) {
    return '<button class="wr-tab' + (i === 0 ? ' on' : '') + '" data-i="' + i + '">' + p.lbl + '</button>';
  }).join('');
  $('wrapTabs').addEventListener('click', function (e) {
    var b = e.target.closest('.wr-tab'); if (!b) return;
    document.querySelectorAll('.wr-tab').forEach(function (t) { t.classList.toggle('on', t === b); });
    render(ps[parseInt(b.dataset.i, 10)]);
  });
  $('wrapSave').addEventListener('click', save);
  render(ps[0]);
})();
