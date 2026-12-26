/* mm-revision.js: the approved updates to The Modality Matrix, laid over
   mm-data.js in Revised only (modality-matrix-revision-roadmap.md).
   --------------------------------------------------------------------------
   Each phase has a job: dumbbells build, barbells load, cables finish. So the
   reps and rests of Phases 2 and 3 shift; Phase 1 keeps its numbers. A FIX is
   an edit to mm-data.js itself, so both versions carry it.
   tools/gen-schedules.js runs this file too.

     MC_MM_REVISION.apply(MM_DATA)            // in place; false on Original
     MC_MM_REVISION.warmCard(day)             // '' on Original
     MC_MM_REVISION.signature('p2', 0, 1)     // a signature lift's line, or '' */
(function () {
  'use strict';
  var on = !window.MC_PROGRAM_VERSION || window.MC_PROGRAM_VERSION.isRevised('mm');

  // Feature lifts 2, 5, 6 and 8, one row per week.
  var SETS = {
    p2: [
      ['8, 6, 5, 5, 4', '3×6', '8, 6, 4, 4, + 2×AMRAP', '4×6, + Cluster 6/6/6'],
      ['10, 8, 6, 5, 4', '10, 8, 6', '10, 8, 6, 5, + 2×AMRAP', '10, 8, 6, 5, + Cluster 5/5/5'],
      ['5×6 @ 4-0-1', '3×8 @ 4-0-1', '4×8 @ 3-1-1, + 2×AMRAP', '4×6 @ 4-0-1, + Cluster 6/6/6'],
      ['5×12', '3×12', '4×12, + 2×AMRAP', '4×10, + Cluster 8/8/8'],
      ['5×8', '3×10', '4×10, + 2×AMRAP', '4×8, + Cluster 6/6/6']
    ],
    p3: [
      ['10, 8, 8, 6, 6', '3×8', '10, 8, 8, 6, + 2×AMRAP', '4×8, + Cluster 8/8/8'],
      ['20, 15, 12, 10, 8', '15, 12, 10', '15, 12, 10, 8, + 2×AMRAP', '15, 12, 10, 8, + Cluster 8/10/12'],
      ['5×12 @ 4-0-1', '3×12 @ 4-0-1', '4×12 @ 3-1-1, + 2×AMRAP', '4×10 @ 4-0-1, + Cluster 10/10/10'],
      ['5×20', '3×20', '4×20, + 2×AMRAP', '4×15, + Cluster 15/15/20'],
      ['5×15, + 2×AMRAP', '3×15', '4×15, + 2×AMRAP', '4×15, + Cluster 12/12/12']
    ]
  };
  // Seconds: lift 1, lift 2, after a group, cluster, drop set, finisher.
  var REST = { p2: [120, 120, 90, 90, 60, 60], p3: [90, 60, 60, 60, 45, 45] };
  var FEATURE = [1, 4, 5, 7];
  var HOW = ['LOW-REP', 'PYRAMID · add weight each set', 'TEMPO · lower slowly', 'HIGH-REP · full range every rep', 'SUPERSET'];
  var CLUSTER = ' · lower the weight enough to get every rep on the mini-sets';

  var JOB = { p1: 'Build', p2: 'Load', p3: 'Finish' };
  var THEMES = {
    p2: [
      'The heaviest week. Lifts 2, 5, 6 and 8 go as low as 4 reps.',
      'Lifts 2, 5, 6 and 8 start at 10 reps and work down. Add weight each set.',
      'Lifts 2, 5, 6 and 8 lower slowly for 3 or 4 seconds, for 6 to 8 reps.',
      'Lifts 2, 5, 6 and 8 go up to 10 or 12 reps.',
      'Lifts 4 and 5 pair up, and so do 6 and 7. The barbell and Smith lifts stay on their own.'
    ],
    p3: [
      'Lifts 2, 5, 6 and 8 run 6 to 10 reps with constant tension.',
      'Lifts 2, 5, 6 and 8 start as high as 20 reps and work down. Add weight each set.',
      'Lifts 2, 5, 6 and 8 lower slowly for 3 or 4 seconds, for 10 to 12 reps.',
      'The most reps of the block: lifts 2, 5, 6 and 8 go up to 15 or 20.',
      'Lifts 4 and 5 pair up, and so do 6 and 7. Finish with everything you have left.'
    ]
  };
  var RESTS = {
    p2: ' Rest 2 min on the first two lifts. In a group, 10 sec between lifts, then 90 sec.',
    p3: ' Rest is short: 60 sec on most lifts. In a group, 10 sec between lifts, then 60 sec.'
  };

  // One lift per movement, handed from phase to phase. [day, slot], 0-based.
  var SIGNATURE = {
    p1: { '0|0': 0, '3|0': 1, '2|0': 2, '3|1': 3 },
    p2: { '1|0': 0, '2|1': 1, '0|0': 2, '3|0': 3 },
    p3: { '0|0': 0, '1|0': 1, '2|0': 2, '3|0': 3 }
  };
  var LIFTS = {
    p1: ['Incline DB Press', 'DB Bent-Over Row (bilateral)', 'DB Goblet Squat', 'Seated DB Shoulder Press'],
    p2: ['Barbell Bench Press', 'Barbell Bent-Over Row', 'Barbell Back Squat', 'Barbell Overhead Press (standing)'],
    p3: ['Plate-Loaded Chest Press (Hammer Strength)', 'Plate-Loaded Row (Hammer Strength)', 'Plate-Loaded Leg Press', 'Plate-Loaded Shoulder Press (Hammer Strength)']
  };

  // The form cues of a lift, without week 1's scheme.
  function cues(note) {
    return String(note).split(' · ').filter(function (s) {
      return !/week 1|LOW-REP|^heav|AMRAP|cluster|15 sec|pyramid|4×6|^cable$/i.test(s);
    }).join(' · ');
  }

  function revisePhase(id, p) {
    var rest = REST[id];
    p.days.forEach(function (d) {
      if (!d.exercises) return;
      d.exercises.forEach(function (e, pos) {
        var f = FEATURE.indexOf(pos), tip = cues(e.w[0].note);
        e.w.forEach(function (x, w) {
          if (f >= 0) {
            x.sets = SETS[id][w][f];
            // Push press: its own week 3 note says how to take the tempo.
            if (!(w === 2 && /Push Press/.test(e.name))) {
              // The tempo week's own count replaces a hold or a slow lower.
              var c = w === 2 ? tip.split(' · ').filter(function (s) { return !/\d sec/.test(s); }).join(' · ') : tip;
              x.note = 'Week ' + (w + 1) + ' ' + HOW[w] + (c ? ' · ' + c : '');
            }
          }
          // "Minimal rest" is not what the Load phase rests.
          if (id === 'p2') x.note = x.note.replace(/(superset week)? ?[—·] minimal rest\b/g, '$1').replace(/^ · /, '');
          if (pos < 2) x.rest = rest[pos] + ' sec';
          else if (pos === 4) x.rest = rest[2] + ' sec after tri-set';
          else if (pos === 6) x.rest = rest[2] + ' sec after superset';
          else if (pos === 7) x.rest = rest[3] + ' sec / 15 sec b/t clusters';
          else if (pos === 8) x.rest = rest[4] + ' sec / 0 sec before drop';
          else if (pos === 9) x.rest = rest[5] + ' sec';
        });
      });
    });
  }

  function apply(data) {
    if (!on || !data || data.revised) return !!(data && data.revised);
    data.revised = true;
    Object.keys(data.PROGRAMS).forEach(function (id) {
      var p = data.PROGRAMS[id];
      p.job = JOB[id];
      if (SETS[id]) {
        revisePhase(id, p);
        p.themes = data.WEEK_THEMES.map(function (t, i) { return { icon: t.icon, label: t.label, text: THEMES[id][i] + RESTS[id] }; });
      }
      p.days.forEach(function (d) {
        (d.exercises || []).forEach(function (e, pos) {
          if (pos === 7) e.w.forEach(function (x) { x.note += CLUSTER; });
          if (/Jump Squat/.test(e.name)) {
            e.name = 'Bodyweight Squat (finisher)';
            e.w.forEach(function (x, i) { x.note = (i ? 'beat last week · ' : 'BW only · ') + 'max reps each set · full depth, steady pace'; });
          }
        });
      });
    });
    return true;
  }

  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function plain(n) { return n.replace(/ \([^)]*\)$/, ''); }

  function warmCard(day) {
    var e = day && day.exercises && day.exercises[0];
    if (!on || !e) return '';
    return '<div class="mm-warm" style="border:1px solid var(--border-dim);border-radius:var(--r-md);padding:12px 14px;margin:10px 0;">' +
      '<div style="font-weight:700;font-size:var(--fs-md);color:var(--text);">🔥 Warm-up: 5 easy minutes</div>' +
      '<div style="font-size:var(--fs-sm);color:var(--muted);margin-top:3px;">Then 2 or 3 lighter sets of ' + esc(e.name) + '</div></div>';
  }

  // The heaviest set logged on a lift of another phase: { w, r } or null.
  function best(id, name) {
    var L = window.MC_LOG, store, top = null;
    if (!L || !L.liftHistory) return null;
    try { store = JSON.parse(localStorage.getItem('mc_setlog_v1') || '{}') || {}; } catch (e) { return null; }
    var key = 'mm-' + id + '|x-' + name.trim().replace(/\s+/g, '-').toLowerCase();
    (L.normalizeSessions(L.liftHistory(store, key)) || []).forEach(function (s) {
      var sets = (s && s.sets) || {};
      Object.keys(sets).forEach(function (n) {
        var w = parseFloat((sets[n] || {}).w), r = parseInt((sets[n] || {}).r, 10);
        if (!(w > 0) || !(r > 0)) return;
        if (!top || w > top.w || (w === top.w && r > top.r)) top = { w: w, r: r };
      });
    });
    return top;
  }

  function signature(id, slot, day) {
    var i = on && SIGNATURE[id] ? SIGNATURE[id][day + '|' + slot] : undefined;
    if (i === undefined) return '';
    var n = +id.slice(1), prev = n > 1 ? best('p' + (n - 1), LIFTS['p' + (n - 1)][i]) : null, text;
    if (n > 1) text = 'Phase ' + (n - 1) + ': ' + plain(LIFTS['p' + (n - 1)][i]) + (prev ? ', best ' + prev.w + ' lb × ' + prev.r : '');
    else text = 'Next phase: ' + plain(LIFTS.p2[i]);
    return '<div class="mm-sig" style="font-size:var(--fs-sm);color:var(--muted);padding:6px 0;">' +
      '<b style="color:var(--text);">Signature lift</b> · ' + esc(text) + '</div>';
  }

  window.MC_MM_REVISION = { revised: on, apply: apply, warmCard: warmCard, signature: signature, LIFTS: LIFTS, SIGNATURE: SIGNATURE };
})();
