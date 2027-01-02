/* hv-revision.js: the approved updates to the High-Volume Training Template,
   laid over hv-block.html's WEEKS in Revised only
   (high-volume-revision-roadmap.md).
   --------------------------------------------------------------------------
   A FIX is an edit to WEEKS itself, so both versions carry it. An UPDATE lives
   here, so the owner can still train the original. tools/gen-schedules.js runs
   this file too: Home and the program tabs show the program athletes train.

     MC_HV_REVISION.apply(WEEKS, WEEK_META)   // in place; false on Original
     MC_HV_REVISION.warmCard(day)             // '' on Original
     MC_HV_REVISION.level, .tag, .rounds      // 'advanced' is one set fewer (levels-roadmap.md) */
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
    // DB Shrug is this day's heavy cluster too, so the light set is a chest-down shrug.
    '2|5|2': { name: 'Prone Incline DB Shrugs', sets: '5×20', note: 'SUPERSET 1 · same bench, set to an incline · chest on the pad, squeeze your shoulder blades back and up · static 5×20' },
    '3|5|3': { name: 'DB Romanian Deadlift', sets: '15, 15, 12, 12', note: 'Ascending-weight pyramid · ' + HINGE }
  };
  ['4|1', '4|5'].forEach(function (d) {
    SWAP[d + '|5'] = { name: 'DB Bent-Over Row', sets: '5×15', note: 'CIRCUIT · dumbbells beside the mat, flat back, elbows to the hips' };
    SWAP[d + '|8'] = { name: 'DB Lateral Raise', sets: '5×15', note: 'CIRCUIT · finisher · light dumbbells · rest 2 min, then start the next round' };
  });

  // The stretch finish (ironclad-roadmap.md, C1): one lift a workout holds its
  // stretch on the last set. A machine, cable or dumbbell isolation lift, never a
  // barbell, press, squat, drop or cluster, so three workouts and the circuits have none.
  var HOLD = ['1|1|3', '1|5|2', '1|7|2', '2|1|1', '2|2|4', '2|3|2', '2|4|3', '2|5|3', '3|2|3', '3|4|2', '3|5|4', '3|6|4', '4|3|2', '4|7|2'];
  // Drops that build (E1): one in week 1, two in week 2, three in week 3.
  function build(e, week) {
    if (e.tag !== 'DROP' || week < 2 || week > 3) return;
    e.sets = e.sets.replace('Drop AMRAP', week + '× Drop AMRAP');
    e.note = e.note.replace(/ (·|—) strip (the pin )?~30% · AMRAP$/, '') + ' · ' + week + ' drops: strip ~30%, AMRAP, then ' + (week === 2 ? 'once more' : 'twice more') + ', no rest between';
  }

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
    build(e, week);
    if (HOLD.indexOf(week + '|' + day + '|' + slot) >= 0) e.note = 'Last set: hold the stretch 10 sec. ' + e.note;
    if (week === 4) return;                       // already 60 sec, and circuits rest once a round
    if (/superset/.test(e.rest)) e.rest = '75 sec after superset';
    else if (week === 2) e.rest = '75 sec';
    else e.rest = BAR.test(e.name) ? '90 sec' : '60 sec';
  }

  // ── Advanced: every lift, one set fewer. The drop and the cluster stay ──
  var level = 'expert';
  try { if (on && (JSON.parse(localStorage.getItem('mc_program_level_v1') || '{}') || {}).hv === 'advanced') level = 'advanced'; } catch (e) {}
  // Both ends of a pyramid stay: a repeated set near the middle goes, or the
  // second one when no two are alike.
  function oneFewer(sets) {
    if (sets === '5×AMRAP') return '15, 15, 15, AMRAP';
    if (/^\d+×/.test(sets)) return (parseInt(sets, 10) - 1) + sets.replace(/^\d+/, '');
    var s = sets.split(', '), cut = 1, best = Infinity;
    for (var i = 1; i < s.length; i++) {
      var off = Math.abs(i - s.length / 2);
      if (s[i] === s[i - 1] && off < best) { best = off; cut = i; }
    }
    s.splice(cut, 1);
    return s.join(', ');
  }
  function fewerText(t) { return t.replace(/5×(?=\d)/g, '4×').replace(/\b4 low-volume sets/, '3 low-volume sets').replace(/\b5-set pyramid/, '4-set pyramid'); }
  function ease(e) {
    if (e.sets === '5×AMRAP') e.note = 'CIRCUIT · all out in the last round only';
    else if (e.note) e.note = fewerText(e.note);
    e.sets = oneFewer(e.sets);
  }

  function apply(weeks, meta) {
    if (!on) return false;
    weeks.forEach(function (w, wi) {
      w.days.forEach(function (d, di) {
        (d.exercises || []).forEach(function (e, i) { revise(e, wi + 1, di + 1, i + 1); if (level === 'advanced') ease(e); });
        if (d.meta) d.meta = d.meta.replace('120 sec Rest', '75 sec Rest');
      });
    });
    var rest = 'Rest: 90 sec on barbell lifts · 60 sec on everything else · supersets 10 sec between lifts, 75 sec after.';
    (meta || []).forEach(function (m, i) {
      if (i === 0 || i === 2) m.text = m.text.replace(/Rest: .*$/, rest).replace('(12–25 reps', '(8–25 reps');
      if (i === 1) m.text = m.text.replace(/Rest: .*$/, 'Rest: 10 sec between lifts, 75 sec after every superset, all week.');
      if (i === 1) m.text = m.text.replace('low-volume drop set', 'low-volume drop set (2 drops)');
      if (i === 2) m.text = m.text.replace('low-volume drop set (6–10 reps)', 'low-volume drop set (6–10 reps, 3 drops)');
      if (level === 'advanced') m.text = fewerText(m.text);
    });
    return true;
  }

  // ── The training style (training-styles-roadmap.md) ──
  // One day's lifts in the style chosen, for the screen only: WEEKS stays as written.
  // A circuit is as written, and so is a lift the athlete typed over.
  function styled(list, style, S) {
    if (!list.length || list[0].tag === 'CIRCUIT') return list;
    var groups = [], i, g;
    for (i = 0; i < list.length; i += g.length) {
      g = list.slice(i, i + (list[i].tag === 'SUPERSET' ? 2 : 1));
      groups.push({ rest: g[g.length - 1].rest, lifts: g.map(function (e) {
        return { name: e.name, sets: e.sets, note: e.note, keep: !!e.__mcAuthored && ['sets', 'rest'].some(function (f) { return f in e.__mcAuthored && e.__mcAuthored[f] !== e[f]; }) };
      }) });
    }
    var all = [];
    S.day(groups, style).forEach(function (x, gi) {
      var was = groups[gi], touched = x.lifts.some(function (l, li) { return l.sets !== was.lifts[li].sets; });
      x.lifts.forEach(function (l, li) {
        var c = Object.assign({}, list[all.length]), t = / @ ([\d-]+)$/.exec(l.sets), sets = l.sets.replace(/ @ .*/, '');
        if (x.rest !== was.rest) c.rest = x.rest + (/ after superset/.exec(was.rest) || [''])[0];
        if (l.sets !== was.lifts[li].sets) { c.sets = sets.replace(/x/, '\u00d7').replace(/,\s*/g, ', '); c.note = l.note; if (t) c.tempo = t[1]; }
        // Its partner's reps are named in a lift's note, so both go when either changes.
        if (touched && style !== 'tempo') c.note = String(c.note || '').split(' \u00b7 ').map(function (s) { return s.replace(/, paired with .*/, ''); })
          .filter(function (s) { return s && !/^static|\d\u00d7\d|\d-set |as reps drop/.test(s); }).join(' \u00b7 ');
        all.push(c);
      });
    });
    return all;
  }
  // The lifts of the open day. Anything wrong with the style file and it is as written.
  function shown(day, dIdx, wIdx) {
    var S = window.MC_STYLE;
    if (!S) return day.exercises;
    try {
      if (!on) { S.on = 'written'; return day.exercises; }
      var st = S.use('hv', '', 'hv-block', wIdx + 1, 'd' + dIdx);
      var list = st === 'written' ? day.exercises : styled(day.exercises, st, S);
      // A workout no style touches is as written, and its sets are saved that way.
      if (list === day.exercises) S.on = 'written';
      return list;
    } catch (e) { S.on = 'written'; return day.exercises; }
  }
  // The style's name for the open day, or for the list of days; '' as written.
  function styleName(list) {
    var S = window.MC_STYLE, st = S && on ? (list ? S.get('hv') : S.on) : 'written';
    return st === 'written' ? '' : S.NAME[st];
  }

  function warmCard(day) {
    var e = day && day.exercises && day.exercises[0];
    if (!on || !e) return '';
    var name = String(e.name).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; });
    return '<div class="hv-warm" style="border:1px solid var(--border-dim);border-radius:var(--r-md);padding:12px 14px;margin:10px 0;">' +
      '<div style="font-weight:700;font-size:var(--fs-md);color:var(--text);">🔥 Warm-up: 5 easy minutes</div>' +
      (e.tag === 'CIRCUIT' ? '' : '<div style="font-size:var(--fs-sm);color:var(--muted);margin-top:3px;">Then 2 or 3 lighter sets of ' + name + '</div>') + '</div>';
  }

  window.MC_HV_REVISION = {
    revised: on, apply: apply, warmCard: warmCard, styled: styled, shown: shown, styleName: styleName,
    level: level, tag: level === 'advanced' ? ' · Advanced' : '', rounds: level === 'advanced' ? 4 : 5
  };
})();
