/* mm-revision.js: the approved updates to The Modality Matrix, laid over
   mm-data.js in Revised only (modality-matrix-revision-roadmap.md).
   --------------------------------------------------------------------------
   Each phase has a job: dumbbells build, barbells load, cables finish. So the
   reps and rests of Phases 2 and 3 shift; Phase 1 keeps its numbers. A FIX is
   an edit to mm-data.js itself, so both versions carry it.
   tools/gen-schedules.js runs this file too.

     MC_MM_REVISION.apply(MM_DATA)            // in place; false on Original
     MC_MM_REVISION.warmCard(day)             // '' on Original
     MC_MM_REVISION.signature('p2', 0, 1)     // a signature lift's line, or ''

   The levels are here too (levels-roadmap.md). Expert is the program above.
   Advanced is a rule over it; Novice is its own twelve weeks. */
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
      'Lifts 4 and 5 pair up, and so do 6 and 7. The big barbell lifts and the Smith lifts stay on their own.'
    ],
    p3: [
      'Lifts 2, 5, 6 and 8 run 6 to 10 reps with constant tension.',
      'Lifts 2, 5, 6 and 8 start as high as 20 reps and work down. Add weight each set.',
      'Lifts 2, 5, 6 and 8 lower slowly for 3 or 4 seconds, for 10 to 12 reps.',
      'The most reps of the block: lifts 2, 5, 6 and 8 go up to 15 or 20.',
      'Lifts 4 and 5 pair up, and so do 6 and 7. Lift 3 is on its own.'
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

  // ---- levels ---------------------------------------------------------------
  function levelNow() {
    if (!on) return 'expert';
    try { var v = (JSON.parse(localStorage.getItem('mc_program_level_v1') || '{}') || {}).mm; return v === 'novice' || v === 'advanced' ? v : 'expert'; }
    catch (e) { return 'expert'; }
  }

  // What the finisher's first round stops at, when only the last goes to failure.
  function first(name) {
    return /Lunge/.test(name) ? '10 each' : /Diamond|Pike|Inverted/.test(name) ? '10' : /Squat/.test(name) ? '15' : '12';
  }
  var ALL_OUT = /AMRAP|failure|double-drop|strip|max (?:reps|steps)|working sets|minimal rest|beat (?:W1|last)|chase|burn|metabolic|\d clusters|ascending cluster|15 sec|shorter rest|lower the weight enough|home week|immediate drop|^heavy \d/i;
  // Advanced: all ten lifts and all seven styles with one fewer set. The drop and
  // the last finisher round go to failure; nothing else does.
  function advanced(e, slot) {
    e.w.forEach(function (x) {
      var s = x.sets.replace(/, \+ 2×AMRAP$/, ''), tip = slot > 1 && slot !== 3 && slot !== 4;
      if (slot === 10) s = first(e.name) + ', AMRAP';
      else if (/^\d×/.test(s)) s = (+s[0] - 1) + s.slice(1);
      else s = s.replace(/, \d+( each)?(?=$|, \+)/, '$1');
      x.sets = s;
      var parts = x.note.replace(/([345])×(?=\d)/g, function (m, n) { return (n - 1) + '×'; }).replace('across the 3 sets', 'across the sets')
        .replace(/ (?:working sets )?\+ (?:2 AMRAP|3 clusters|ascending)[^·]*?(?= ·|$)/g, '').replace(/ working sets(?= ·|$)/, '').replace(/ ·$/, '')
        .split(' · ').filter(function (t) { return t.trim() && !(tip && ALL_OUT.test(t)); });
      if (slot === 8) parts.push('15 sec between mini-sets', 'lower the weight enough to get every rep');
      else if (slot === 9) parts.push('after the last set, take about 30% off and go to failure');
      else if (slot === 10) parts.push('one round of ' + first(e.name) + ', then one to failure');
      else if (tip) parts.push('stop 2 reps short of failure');
      x.note = parts.join(' · ');
    });
  }
  var ADV_P1 = [
    'The heaviest week. Lifts 2, 5, 6 and 8 go as low as 4 to 6 reps.',
    'Lifts 2, 5, 6 and 8 start as high as 15 reps and work down. Add weight each set.',
    'Lifts 2, 5, 6 and 8 lower slowly for 3 or 4 seconds.',
    'Lifts 2, 5, 6 and 8 go up to 15 or 20 reps.',
    'Lifts 4 and 5 pair up, and so do 6 and 7. Lifts 2 and 8 stay on their own.'
  ];

  // Novice: three full-body days, four weeks on each kind of equipment. A row is
  // one movement: its lift with dumbbells, with a barbell, then on cables and
  // machines, each [name, cue]. The first four lifts get 3 sets, the last two 2.
  var NOVICE = [
    [
      [['DB Goblet Squat', 'Hold it at your chest. Sit back, then stand tall.'], ['Barbell Back Squat', 'Set the safety bars just below your lowest point.'], ['Plate-Loaded Leg Press', 'Feet shoulder width. Lower back stays on the pad.']],
      [['Flat DB Press', 'Shoulder blades back. Lower to chest height.'], ['Barbell Bench Press', 'Use the safety arms or a spotter. Touch the chest lightly.'], ['Plate-Loaded Chest Press (Hammer Strength)', 'Handles level with mid chest.']],
      [['Single-Arm DB Row (one hand on bench)', 'Row to the hip. Every set each arm.'], ['Barbell Bent-Over Row', 'Flat back. Pull to your belly button.'], ['Lat Pulldown (cable)', 'Pull your elbows to your ribs.']],
      [['DB Romanian Deadlift (bilateral)', 'Push your hips back, flat back.'], ['Barbell RDL', 'Bar close to your legs. Stop when your back would round.'], ['Cable Pull-Through (hinge)', 'Push your hips back, squeeze at the top.']],
      [['Seated DB Shoulder Press', 'Back against the pad. Lower to ear height.'], ['Barbell Overhead Press (standing)', 'Squeeze your glutes. Press straight up.'], ['Plate-Loaded Shoulder Press (Hammer Strength)', 'Slow on the way down.']],
      [['DB Hammer Curl', 'Thumbs up, elbows still.'], ['EZ-Bar Curl', 'Elbows at your sides, no swing.'], ['Cable Bicep Curl', 'Pulley at the bottom. Elbows still.']]
    ], [
      [['DB Romanian Deadlift (bilateral)', 'Push your hips back, flat back.'], ['Barbell Deadlift', 'Bar over mid foot. Set it down between reps and reset your back.'], ['Cable Romanian Deadlift', 'Push your hips back, flat back.']],
      [['Incline DB Press', 'Low incline. Slow on the way down.'], ['Barbell Incline Bench Press', 'Use the safety arms or a spotter. Touch the upper chest lightly.'], ['Plate-Loaded Incline Press', 'Handles level with your upper chest.']],
      [['Prone Incline DB Row (face down on incline bench)', 'Chest stays on the bench. Squeeze for a second.'], ['Inverted Row', 'Bar at waist height. Walk your feet in if you cannot get every rep.'], ['Seated Cable Row', 'Sit tall. Squeeze for a second.']],
      [['DB Step-Up (to bench height)', 'Use a lower step if you wobble. Drive through the whole foot.'], ['Smith Machine Squat', 'Feet a little forward. Sit straight down.'], ['Plate-Loaded Hack Squat', 'Back flat on the pad. Slow on the way down.']],
      [['Seated DB Overhead Tricep Extension (bilateral)', 'Elbows point forward.'], ['EZ-Bar Skull Crusher', 'Light bar. Lower to your forehead slowly.'], ['Cable Tricep Pushdown', 'Elbows at your sides.']],
      [['Seated DB Calf Raise (seated on bench edge)', 'Pause for 2 seconds at the bottom.'], ['Smith Machine Calf Raise', 'Toes on a plate. Pause for 2 seconds at the bottom.'], ['Leg Press Calf Raise', 'Toes on the edge. Pause for 2 seconds at the bottom.']]
    ], [
      [['DB Goblet Squat', 'Hold it at your chest. Sit back, then stand tall.'], ['Barbell Back Squat', 'Set the safety bars just below your lowest point.'], ['Plate-Loaded Leg Press', 'Feet shoulder width. Lower back stays on the pad.']],
      [['Seated DB Shoulder Press', 'Back against the pad. Lower to ear height.'], ['Smith Machine Shoulder Press', 'Bench upright. Lower to chin height.'], ['Plate-Loaded Shoulder Press (Hammer Strength)', 'Slow on the way down.']],
      [['Single-Arm DB Row (one hand on bench)', 'Row to the hip. Every set each arm.'], ['Barbell Bent-Over Row', 'Flat back. Pull to your belly button.'], ['Plate-Loaded Row (Hammer Strength)', 'Chest on the pad. Squeeze for a second.']],
      [['DB Hip Thrust (shoulders on bench)', 'Chin down. Squeeze at the top.'], ['Barbell Hip Thrust (bar on hips)', 'Use a pad on the bar. Squeeze at the top.'], ['Plate-Loaded Leg Curl', 'Slow on the way back up.']],
      [['Flat DB Fly', 'Light weight. Elbows slightly bent.'], ['Smith Machine Bench Press', 'Set the stops above your chest.'], ['Cable Fly (high-to-low)', 'Elbows slightly bent. Hands meet at your waist.']],
      [['Dead Bug', 'Per side. Lower back stays on the floor.'], ['Dead Bug', 'Per side. Lower back stays on the floor.'], ['Cable Crunch', 'Kneel. Curl your ribs to your hips.']]
    ]
  ];
  var NOV_SETS = { p1: ['3×10', '2×10', '2×12'], p2: ['3×8', '2×8', '2×10'], p3: ['3×12', '2×12', '2×15'] };
  var NOV_REST = { p1: ['90 sec', '60 sec'], p2: ['120 sec', '90 sec'], p3: ['75 sec', '60 sec'] };
  var NOV_NEW = { p1: 'dumbbells', p2: 'the barbell', p3: 'cables and machines' };
  function novice(data) {
    var icon = data.WEEK_THEMES.map(function (t) { return t.icon; });
    Object.keys(data.PROGRAMS).forEach(function (id, ph) {
      var p = data.PROGRAMS[id], reps = NOV_SETS[id][0].slice(2);
      function rest(n) { return { type: 'rest', label: 'Day ' + n, session: 'Rest Day', color: '#334155' }; }
      p.days = [];
      NOVICE.forEach(function (rows, d) {
        p.days.push({ type: 'training', label: 'Day ' + (d * 2 + 1), session: 'Full Body ' + 'ABC'[d], color: ['#e11d48', '#16a34a', '#7c3aed'][d], icon: '🏋️',
          exCount: rows.length, meta: p.modality, exercises: rows.map(function (row, i) {
            var sets = NOV_SETS[id][i < 4 ? 0 : i - 3], lift = row[ph];
            if (/Step-Up/.test(lift[0])) sets += ' each';
            return { name: lift[0], w: [0, 1, 2, 3].map(function () { return { sets: sets, rest: NOV_REST[id][i < 4 ? 0 : 1], tag: null, note: lift[1] }; }) };
          }) }, rest(d * 2 + 2));
      });
      p.days.push(rest(7));
      p.block = '4-week block · 3 days a week';
      p.estPerSession = '40–50 min';
      p.themes = [
        ['Start light', 'Your first week with ' + NOV_NEW[id] + '. Use a weight you could lift 5 more times and learn each lift.'],
        ['Add weight', 'Do ' + reps + ' reps on the first four lifts. Where you hit every rep last week, add a little weight.'],
        ['Add weight', 'Same lifts. Keep adding a little where you hit every rep, and stop 2 or 3 reps short of failure.'],
        ['Last week', id === 'p3' ? 'The last week of the program. You have now trained with every kind of equipment.' : 'Your last week with ' + NOV_NEW[id] + '. Next phase keeps the movements and changes the equipment.']
      ].map(function (t, i) { return { icon: icon[i], label: 'Week ' + (i + 1) + ' · ' + t[0], text: t[1] }; });
    });
    data.WEEK_THEMES = data.PROGRAMS.p1.themes;
    SIGNATURE = {}; LIFTS = {};
    Object.keys(NOV_SETS).forEach(function (id, ph) {
      SIGNATURE[id] = { '0|0': 0, '0|1': 1, '0|2': 2, '0|4': 3 };
      LIFTS[id] = [0, 1, 2, 4].map(function (i) { return NOVICE[0][i][ph][0]; });
    });
  }

  // The owner's own names (flagship-titles-roadmap.md). Four are the same lift said
  // shorter, and mc-log-read.js keeps their history. The high row is another lift.
  var NAMES = {
    'DB Concentration Curl (seated on bench)': 'DB Concentration Curls',
    'DB Pullover (supine on flat bench)': 'DB Pullover',
    'Prone Incline DB Rear Delt Fly (face down on incline bench)': 'Prone Incline Rear Delt Flies',
    'Prone Incline DB Trap Shrug (face down on incline bench)': 'Prone Incline DB Shrugs',
    'Prone Incline DB Row (face down on incline bench)': 'Incline Supported High DB Row'
  };

  function apply(data) {
    if (!on || !data || data.revised) return !!(data && data.revised);
    data.revised = true;
    var level = levelNow();
    data.level = level;
    Object.keys(data.PROGRAMS).forEach(function (id) {
      var p = data.PROGRAMS[id];
      p.job = JOB[id];
      p.level = { novice: 'Novice', advanced: 'Advanced' }[level] || '';
      if (level === 'novice') return;
      if (SETS[id]) {
        revisePhase(id, p);
        p.themes = data.WEEK_THEMES.map(function (t, i) { return { icon: t.icon, label: t.label, text: THEMES[id][i] + RESTS[id] }; });
      }
      p.days.forEach(function (d) {
        (d.exercises || []).forEach(function (e, pos) {
          if (pos === 7) e.w.forEach(function (x) { x.note += CLUSTER; });
          if (NAMES[e.name]) e.name = NAMES[e.name];
          if (/High DB Row/.test(e.name)) e.w.forEach(function (x) {
            x.note = x.note.replace(' · elbows drive back', '') + ' · elbows out wide, pull to the upper chest';
          });
          // Eight sets of rows against forty of chest (cross-program-roadmap.md, XP-08).
          if (e.name === 'DB Upright Row') {
            e.name = 'Single-Arm DB Row (one hand on bench)';
            e.w.forEach(function (x) {
              x.note = x.note.replace('elbows drive high', 'row to the hip').replace('shoulder pump peak', 'back pump peak') + ' · every set each arm';
            });
          }
          // One arm, kneeling, so the whole tri-set stays at one column (ALL-008).
          if (id === 'p3' && pos === 2 && e.name === 'Seated Cable Row') {
            e.name = 'Single-Arm Kneeling Cable Row (same column)';
            e.w.forEach(function (x) {
              x.note = x.note.replace('drive elbows back', 'drive the elbow back') + ' · every set each arm';
            });
          }
          if (/Jump Squat/.test(e.name)) {
            e.name = 'Bodyweight Squat (finisher)';
            e.w.forEach(function (x, i) { x.note = (i ? 'beat last week · ' : 'BW only · ') + 'max reps each set · full depth, steady pace'; });
          }
          if (level === 'advanced') advanced(e, pos + 1);
        });
      });
      if (level !== 'advanced') return;
      p.themes = (p.themes || data.WEEK_THEMES).map(function (t, i) {
        return { icon: t.icon, label: t.label, text: id === 'p1' ? ADV_P1[i] : t.text };
      });
      p.estPerSession = id === 'p3' ? '50–60 min' : '55–70 min';
    });
    if (level === 'novice') novice(data);
    return true;
  }

  // ── The training style (training-styles-roadmap.md) ──
  // One day in one week, for the screen only: MM_DATA stays as written. Returns new
  // exercises; `w` is replaced for that week alone. A lift typed over keeps its text.
  function styled(list, week, style, S) {
    var groups = [], size = { 'TRI-SET': 3, SUPERSET: 2 }, i, g, all = [];
    for (i = 0; i < list.length; i += g.length) {
      g = list.slice(i, i + (size[list[i].w[week].tag] || 1));
      groups.push({ rest: g[g.length - 1].w[week].rest, lifts: g.map(function (e) {
        var x = e.w[week], was = x.__mcAuthored;
        return { name: e.name, sets: x.sets, note: x.note, tempo: e.tut ? 'tut' : '', keep: !!was && ['sets', 'rest'].some(function (f) { return f in was && was[f] !== x[f]; }) };
      }) });
    }
    S.day(groups, style).forEach(function (n, gi) {
      n.lifts.forEach(function (l, li) {
        var e = list[all.length], x = Object.assign({}, e.w[week]), was = groups[gi];
        if (n.rest !== was.rest && li === n.lifts.length - 1) x.rest = n.rest + (/ after .*/.exec(was.rest) || [''])[0];
        if (l.sets !== was.lifts[li].sets) {
          x.sets = l.sets.replace(/^(\d+)x/, '$1\u00d7').replace(/,\s*/g, ', ');
          // What the week was about, and any sets a cue counts, go with the old reps.
          x.note = l.note.split(' \u00b7 ').filter(function (s) { return !/week|\bW\d|\d\u00d7|\d\/\d|\bload\b|minimal rest|^(low|high|tempo|superset)\b/i.test(s) || /^\d sec/.test(s); }).join(' \u00b7 ');
        }
        var c = Object.assign({}, e); c.w = e.w.slice(); c.w[week] = x;
        all.push(c);
      });
    });
    return all;
  }
  // The open day's lifts. `week` counts from 0 in the phase, `wk` from 1 in the program.
  function shown(day, dIdx, week, wk, phase) {
    var S = window.MC_STYLE;
    if (!S) return day.exercises;
    try {
      if (!on || levelNow() === 'novice') { S.on = 'written'; return day.exercises; }
      var st = S.use('mm', phase, 'mm-p' + phase, wk, 'd' + dIdx);
      return st === 'written' ? day.exercises : styled(day.exercises, week, st, S);
    } catch (e) { S.on = 'written'; return day.exercises; }
  }
  // Each phase can have its own style, under the week tabs of its list of days.
  function styleRow(phase) {
    var L = window.MC_LEVEL;
    if (window.MC_STYLE && L && on && !L.isNew('mm')) MC_STYLE.mount('mm', document.querySelector('#app .week-selector'), phase);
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

  window.MC_MM_REVISION = {
    styled: styled, shown: shown, styleRow: styleRow, revised: on, apply: apply, warmCard: warmCard, signature: signature, get LIFTS() { return LIFTS; }, get SIGNATURE() { return SIGNATURE; } };
})();
