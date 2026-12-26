/* hv-revision.js: the approved updates to the High-Volume Training Template,
   laid over hv-block.html's WEEKS in Revised only
   (high-volume-revision-roadmap.md).
   --------------------------------------------------------------------------
   A FIX is an edit to WEEKS itself, so both versions carry it. An UPDATE lives
   here, so the owner can still train the original. tools/gen-schedules.js runs
   this file too: Home and the program tabs show the program athletes train.

     MC_HV_REVISION.apply(WEEKS, WEEK_META)   // in place; false on Original
     MC_HV_REVISION.warmCard(day)             // '' on Original */
(function () {
  'use strict';
  var on = !window.MC_PROGRAM_VERSION || window.MC_PROGRAM_VERSION.isRevised('hv');

  // Bent-over, squatted or pressed: at 20 to 25 reps the back and grip quit first.
  var HEAVY = /^(Barbell (Bench Press|Back Squat|Row)|Incline Barbell Bench|Standing Overhead Barbell)/;
  var BAR = /^(Barbell|Incline Barbell|Wide-Grip Barbell|Standing Overhead Barbell|Close-Grip Bench|EZ Bar|Skull Crushers)/;
  var HINGE = 'hinge at the hips, flat back, feel the hamstrings stretch';
  // week|day|slot, 1-based
  var SWAP = {
    '1|4|2': { name: 'DB Romanian Deadlift', sets: '15, 15, 12, 12', note: 'Standalone compound · ascending-weight pyramid · ' + HINGE },
    '2|3|5': { name: 'DB Romanian Deadlift', sets: '15, 15, 12, 12', note: 'SUPERSET 3 · ascending-weight pyramid, dumbbells at the hack squat · ' + HINGE },
    '3|5|3': { name: 'DB Romanian Deadlift', sets: '15, 15, 12, 12', note: 'Ascending-weight pyramid · ' + HINGE }
  };
  ['4|1', '4|5'].forEach(function (d) {
    SWAP[d + '|5'] = { name: 'DB Bent-Over Row', sets: '5×15', note: 'CIRCUIT · dumbbells beside the mat, flat back, elbows to the hips' };
    SWAP[d + '|8'] = { name: 'DB Lateral Raise', sets: '5×15', note: 'CIRCUIT · finisher · light dumbbells · rest 2 min, then start the next round' };
  });

  // Drop a set from a pyramid, keeping both ends of it.
  var FIVE = { '15, 15, 15, 12, 12, 12': '15, 15, 12, 12, 12', '25, 25, 20, 20, 15, 15': '25, 20, 20, 15, 15' };
  var FOUR = {
    '12, 12, 15, 20, 25': '12, 15, 20, 25', '15, 15, 20, 20, 25': '15, 20, 20, 25',
    '25, 25, 20, 20, 15, 15': '25, 20, 15, 15'
  };
  var LOWER = {
    '25, 20, 20, 15, 12': '15, 12, 10, 10, 8', '20, 20, 15, 15': '15, 12, 10, 8',
    '25, 25, 20, 20, 15, 15': '15, 15, 12, 10, 10, 8'
  };

  function revise(e, week, day, slot) {
    var s = SWAP[week + '|' + day + '|' + slot];
    if (s) { e.name = s.name; e.sets = s.sets; e.note = s.note; }
    if (HEAVY.test(e.name)) e.sets = LOWER[e.sets] || e.sets;
    if (week === 2 || (week === 3 && slot <= 2)) e.sets = FIVE[e.sets] || e.sets;
    if (week === 3 && slot > 2) e.sets = FOUR[e.sets] || e.sets;
    if (week === 3 && e.note) e.note = e.note.replace('6-set pyramid · hold reps in pairs, add load every 2 sets', '5-set pyramid · add load as reps drop').replace('6-set pyramid', '5-set pyramid');
    if (week === 4) return;                       // already 60 sec, and circuits rest once a round
    if (/superset/.test(e.rest)) e.rest = '75 sec after superset';
    else if (week === 2) e.rest = '75 sec';
    else e.rest = BAR.test(e.name) ? '90 sec' : '60 sec';
  }

  function apply(weeks, meta) {
    if (!on) return false;
    weeks.forEach(function (w, wi) {
      w.days.forEach(function (d, di) {
        (d.exercises || []).forEach(function (e, i) { revise(e, wi + 1, di + 1, i + 1); });
        if (d.meta) d.meta = d.meta.replace('120 sec Rest', '75 sec Rest');
      });
    });
    var rest = 'Rest: 90 sec on barbell lifts · 60 sec on everything else · supersets 10 sec between lifts, 75 sec after.';
    (meta || []).forEach(function (m, i) {
      if (i === 0 || i === 2) m.text = m.text.replace(/Rest: .*$/, rest).replace('(12–25 reps', '(8–25 reps');
      if (i === 1) m.text = m.text.replace(/Rest: .*$/, 'Rest: 10 sec between lifts, 75 sec after every superset, all week.');
    });
    return true;
  }

  function warmCard(day) {
    var e = day && day.exercises && day.exercises[0];
    if (!on || !e) return '';
    var name = String(e.name).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; });
    return '<div class="hv-warm" style="border:1px solid var(--border-dim);border-radius:var(--r-md);padding:12px 14px;margin:10px 0;">' +
      '<div style="font-weight:700;font-size:var(--fs-md);color:var(--text);">🔥 Warm-up: 5 easy minutes</div>' +
      (e.tag === 'CIRCUIT' ? '' : '<div style="font-size:var(--fs-sm);color:var(--muted);margin-top:3px;">Then 2 or 3 lighter sets of ' + name + '</div>') + '</div>';
  }

  window.MC_HV_REVISION = { revised: on, apply: apply, warmCard: warmCard };
})();
