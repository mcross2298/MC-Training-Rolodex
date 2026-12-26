/* ks-revision.js: the approved updates to the six Kitchen Sink splits, laid
   over a page's DATA in Revised only (kitchen-sink-revision-roadmap.md).
   --------------------------------------------------------------------------
   A FIX is an edit to the page's own DATA, so both versions carry it. An
   UPDATE lives here, as a rule by slot, name and split, so the owner can still
   train the original. Load after mc-program-version.js and before the page
   renders.

     MC_KS_REVISION.apply(DATA, split)     // changes DATA in place; false on Original
     MC_KS_REVISION.restText()             // banner and legend wording
     MC_KS_REVISION.warmCard(day)          // '' on Original */
(function () {
  'use strict';
  var on = !window.MC_PROGRAM_VERSION || window.MC_PROGRAM_VERSION.isRevised('ks');
  // The timer shows the rest, so a revised note does not repeat it.
  var REST = /\s*(?:Rest 2 min after[^.]*|60 sec rest(?: after superset)?|No rest between A and B|No rest — stay (?:on|at) machine|No rest(?=\.|$))\.?(?=\s|$)/g;
  var BAR = /^(BB|Barbell|EZ-Bar)\b/;

  // Most sets at 8 reps or fewer: all of them, or all but one.
  function heavy(sets) {
    var n = (String(sets).match(/\d+/g) || []).map(Number);
    return n.filter(function (x) { return x <= 8; }).length >= n.length - 1;
  }
  function set(e, name, note) { e.name = name; e.note = note; }
  function noFailure(s) {
    return s.replace(/\s*(?:Push to )?(?:true|technical) failure(?: (?:on )?(?:the )?(?:last|final)(?: two)? sets?)?\.?/gi, '').trim();
  }

  // The line above the days makes the same promise. Drops still go to failure.
  function weekNote(s) {
    return s.replace('True failure on final sets and on both', 'True failure on both')
      .replace(/ (?:Push to technical|True) failure on final sets[^.]*\./, '');
  }

  function revise(e, slot, split, day) {
    var n = e.name, bar = BAR.test(n);
    // Exact reps on a bar, and no failure wording on the heavy barbell lifts.
    if (bar && /\d\+$/.test(e.sets)) {
      e.sets = e.sets.slice(0, -1);
      e.note = e.note.replace(/,? ?push(?: for)? (?:extra|more) reps(?: if (?:the )?weight is (?:the )?same)?\.?/i, '.')
        .replace(/\.\s*\./g, '.').trim();
    }
    if (bar && slot <= 2) e.note = noFailure(e.note);
    if (slot === 4 && /^BW .*Calf Raise/.test(n)) {
      var hack = /Hack/.test(n);
      set(e, (hack ? 'Hack Squat' : 'Leg Press') + ' Calf Raise',
        'Stay on the ' + (hack ? 'hack squat' : 'leg press') + ', with weight. Toes on the edge, pause at the top.');
    }
    if (/Clap Push-Up/.test(n)) set(e, 'BW Push-Up', 'Full range, chest to floor.');
    if (slot === 8 && split === 5 && day === 'Full Body')
      set(e, 'Leg Press', e.sets.split('→')[0].trim() + ', then 3 mini-sets with 15 sec rest between.');
    if (slot === 9 && ((split === 5 && day === 'Full Body') || (split === 4 && /Quad/.test(day))) && /Romanian/.test(n))
      set(e, 'Seated Leg Curl', '4 base sets. After the last one, drop 25% twice → AMRAP each drop. No rest between drops.');
    if (split === 6 && day === 'Chest & Triceps' && slot === 8)
      set(e, 'Machine Rear Delt Fly', 'Rear delts. Same machine, facing the pad. 3 base sets, then 3 mini-sets with 15 sec rest between.');
    if (split === 6 && day === 'Chest & Triceps' && slot === 9)
      set(e, 'DB Lateral Raise', 'Side delts. 4 base sets. After the last one, drop the weight twice → AMRAP each drop. No rest between drops.');
    if (slot === 10) {
      if (/Jump Lunge/.test(n)) set(e, 'BW Reverse Lunge', 'Alternate legs, step back softly. 3 rounds to failure.');
      else if (/Jump/.test(n)) set(e, 'BW Squat', 'Full depth, steady pace. 3 rounds to failure.');
      else if (/Burpee|Sprawl/.test(n)) set(e, 'BW Push-Up', 'Full range. 3 rounds to failure.');
    }
    if (slot === 8) e.note += ' Lower the weight enough to get every rep on the mini-sets.';
    if (slot >= 3 && slot <= 7) e.note = e.note.replace(REST, '').trim();
    // Pyramids and drop sets stay at 90, finishers at 45, tri-sets at 2 min.
    if (slot <= 2 && heavy(e.sets)) e.rest = '120 sec';
    if (slot === 7) e.rest = '120 sec';
    if (slot === 8) e.rest = '75 sec';
  }

  function apply(data, split) {
    if (!on) return false;
    data.weeks.forEach(function (w) {
      if (split >= 5) w.note = weekNote(w.note);
      w.days.forEach(function (d) {
        (d.exercises || []).forEach(function (e, i) { revise(e, i + 1, split, d.session); });
      });
      if (split === 5) {
        // A rest day between the Romanian deadlifts and the deadlifts.
        var d = w.days;
        w.days = [d[0], d[1], d[3], d[2], d[4]];
        w.days.forEach(function (x, i) { x.label = 'Day ' + (i + 1); });
      }
    });
    if (split === 5) data.schedule = data.schedule.replace('3-On 2-Off', '2-On 1-Off 1-On 1-Off');
    return true;
  }

  function restText() {
    return on ? {
      superset: '10 sec between A & B · Rest 2 min after both',
      compounds: '90 sec rest, 2 min when heavy', supersetAfter: '10 sec between, 2 min after'
    } : {
      superset: 'No rest between A & B · Rest 60 sec after both',
      compounds: '90 sec rest', supersetAfter: '60 sec after'
    };
  }

  function warmCard(day) {
    var e = day && day.exercises && day.exercises[0];
    if (!on || !e) return '';
    var name = String(e.name).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; });
    return '<div class="ks-warm" style="border:1px solid var(--border-dim);border-radius:var(--r-md);padding:12px 14px;margin:10px 0;">' +
      '<div style="font-weight:700;font-size:var(--fs-md);color:var(--text);">🔥 Warm-up: 5 easy minutes</div>' +
      '<div style="font-size:var(--fs-sm);color:var(--muted);margin-top:3px;">Then 2 or 3 lighter sets of ' + name + '</div></div>';
  }

  window.MC_KS_REVISION = { revised: on, apply: apply, restText: restText, warmCard: warmCard };
})();
