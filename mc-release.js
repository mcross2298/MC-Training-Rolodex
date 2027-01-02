/* ==========================================================================
   mc-release.js  —  which build this phone runs, and what changed in it
   --------------------------------------------------------------------------
   An update used to be invisible: the app reloaded itself and said nothing.
   Now Home says so once ("Updated Dec 31", with the list one tap away), and
   Settings > Help always shows the version and whether it is the latest
   (owner, 2026-12-31).

   ADDING A NOTE: any change an athlete can see adds one line at the TOP of
   NOTES in the same PR, with the next n. A deploy with no new note says
   nothing on Home; the version in Settings still moves.

   STAMP (version and build time) is written by tools/build-sw.py --version at deploy,
   with the same version it gives sw.js's CACHE_NAME. Never edit it here.
   ========================================================================== */
(function () {
  if (window.MC_RELEASE) return;
  // A tagged string, not a named variable: the deploy's minifier renames
  // variables, and status() has to find this in the live file's text.
  var STAMP = 'mc-build=market-ci-586=2027-01-02T14:29:41Z';
  var BUILD = STAMP.split('=')[1], BUILT_AT = STAMP.split('=')[2];

  var NOTES = [
    { n: 16, date: '2026-12-31', text: 'The Streaks push is gone, with its switch in Settings. Your streak still shows in the app.' },
    { n: 15, date: '2026-12-31', text: 'The Quick Tour, Executive Summary and program guides are corrected in 25 places, and now cover levels, styles and every program.' },
    { n: 14, date: '2026-12-31', text: 'Short on time? now cuts sets and keeps the rest of the plan: reps, clusters, drop sets and whole supersets. A Full Body Quick Pump always has a leg lift.' },
    { n: 13, date: '2026-12-31', text: 'Recovery no longer jumps up after an extra light workout. The record trophy follows one rule everywhere. A long break ends a streak for good. Home counts only the days you trained that program.' },
    { n: 12, date: '2026-12-31', text: 'Favorite foods stay saved after a sync. A food you delete on one phone no longer comes back from the other.' },
    { n: 11, date: '2026-12-31', text: 'A new order stays as you left it, supersets included. The rest countdown stays on screen when a lift closes. Undo fits every phone. Reorder no longer covers Log workout.' },
    { n: 10, date: '2026-12-31', text: 'Edits in Program Manager show in the set rows at once. An added drop set or cluster has rows to log on. A new name that is another lift asks: same lift, or a different one?' },
    { n: 9, date: '2026-12-31', text: 'A workout or program shared by link now arrives whole: supersets, drop sets, clusters, tempo, rest and every rep. Saving a workout with no sets logged asks first, and does not count the day as done.' },
    { n: 8, date: '2026-12-31', text: 'Badges match the sets on the card. Mid Set is up to 4 sets, High Set is 5 or more, and Low Rep is 8 reps or fewer.' },
    { n: 7, date: '2026-12-31', text: 'With automatic rest off, a tap meant for "Next exercise" no longer logs the first set of the next lift by mistake.' },
    { n: 6, date: '2026-12-31', text: 'The app no longer tells you to add weight after a set you left empty. Calories burned now use the published figures for lifting, so they are lower than before, and a goal that already counts your training days no longer gets the workout added again.' },
    { n: 5, date: '2026-12-31', text: 'The Coach Note, Describe what you ate and the AI picks in Replace are hidden for now, because the service behind them is not answering.' },
    { n: 4, date: '2026-12-31', text: 'Sign out and Remove from phone now makes sure your training is in your account first. With no signal, nothing is removed.' },
    { n: 3, date: '2026-12-31', text: 'Notes, exercise order, tempo and added drop sets are kept from both phones when you change different lifts on each.' },
    { n: 2, date: '2026-12-31', text: 'Answering "How did that feel?" on a timed hold keeps its seconds, and a new best keeps its mark.' },
    { n: 1, date: '2026-12-31', text: 'After an update, Home tells you once what changed. Settings, under Help, always shows your version and whether it is the latest.' }
  ];

  var SEEN_KEY = 'mc_release_seen_v1';   // highest note number seen, this phone only
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  function dayName(d) { return MONTHS[d.getMonth()] + ' ' + d.getDate(); }
  function noteDay(note) { var p = note.date.split('-'); return MONTHS[+p[1] - 1] + ' ' + (+p[2]); }
  // The day this build went out; a copy that was never deployed has only its notes.
  function builtDay() {
    var d = BUILT_AT ? new Date(BUILT_AT) : null;
    return d && !isNaN(d) ? dayName(d) : noteDay(NOTES[0]);
  }
  function has(k) { try { return !!localStorage.getItem(k); } catch (e) { return false; } }
  function seen() {
    var n = NaN;
    try { n = parseInt(localStorage.getItem(SEEN_KEY), 10); } catch (e) {}
    return n;
  }
  function markSeen() { try { localStorage.setItem(SEEN_KEY, String(NOTES[0].n)); } catch (e) {} }

  // What this phone has not been told yet. No record: someone already training
  // gets the newest day's notes, and a brand-new phone gets nothing.
  function unseen() {
    var n = seen();
    if (!isNaN(n)) return NOTES.filter(function (x) { return x.n > n; });
    if (has('mc_workout_log_v1') || has('mc_active_prog')) return NOTES.filter(function (x) { return x.date === NOTES[0].date; });
    markSeen();
    return [];
  }

  // True only when every file is from this one build. While an update installs,
  // the old and the new cache are both here and a page can hold files of each.
  // The Rolodex shares this origin, so its caches are not ours to count.
  function settled() {
    if (!window.caches || !caches.keys) return Promise.resolve(true);
    var market = BUILD.indexOf('market-') === 0;
    return caches.keys().then(function (keys) {
      var app = keys.filter(function (k) {
        return k.indexOf('mc-training-') === 0 && !/(carry|fonts)-v1$/.test(k) &&
          (k.indexOf('mc-training-market-') === 0) === market;
      });
      if (!app.length) return true;
      return app.length === 1 && (BUILD === 'dev' || app[0] === 'mc-training-' + BUILD);
    }).catch(function () { return true; });
  }

  // 'latest' | 'waiting' | 'unknown'. Asks the server; sw.js lets ?fresh= through.
  function status() {
    var asked = fetch('mc-release.js?fresh=' + Date.now(), { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.text() : ''; })
      .then(function (t) { var m = /mc-build=([\w.-]+)=/.exec(t); return m ? m[1] : ''; })
      .catch(function () { return ''; });
    return Promise.all([asked, settled()]).then(function (a) {
      if (!a[0]) return 'unknown';
      return a[0] === BUILD && a[1] ? 'latest' : 'waiting';
    });
  }

  function open(list) {
    var notes = (list && list.length ? list : NOTES).slice(0, 12);
    var last = '', out = [];
    notes.forEach(function (x) {
      var d = noteDay(x);
      if (d !== last) { out.push((out.length ? '\n' : '') + d); last = d; }
      out.push('• ' + x.text);
    });
    markSeen();
    var msg = 'What changed\n\n' + out.join('\n');
    return window.MC_SHEET ? MC_SHEET.alert(msg, { ok: 'Got it' }) : Promise.resolve(window.alert(msg));
  }

  function show(row, on) { row.classList.toggle('show', on); row.parentNode.classList.toggle('upd-on', on); }
  // Home's message. It stands in for the greeting, so nothing on Home moves.
  function mountHome() {
    var row = document.getElementById('updNote');
    if (!row) return;
    var list = unseen();
    if (!list.length) return;
    settled().then(function (ok) {
      if (!ok) return;   // still installing: the reload that finishes it asks again
      document.getElementById('updTitle').textContent = 'Updated ' + builtDay();
      document.getElementById('updSub').textContent = list.length === 1 ? 'See the change' : 'See ' + list.length + ' changes';
      show(row, true);
      document.getElementById('updOpen').addEventListener('click', function () { show(row, false); open(list); });
      document.getElementById('updClose').addEventListener('click', function () { show(row, false); markSeen(); });
    });
  }

  window.MC_RELEASE = {
    build: BUILD, notes: NOTES, unseen: unseen, settled: settled, status: status, open: open,
    label: function () { return BUILD === 'dev' ? 'Development copy' : 'Updated ' + builtDay() + ', build ' + BUILD.replace(/^(market-)?ci-/, ''); }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountHome);
  else mountHome();
})();
