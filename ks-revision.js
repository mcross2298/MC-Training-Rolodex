/* ks-revision.js: the approved updates to the six Kitchen Sink splits, laid
   over a page's DATA in Revised only (kitchen-sink-revision-roadmap.md).
   --------------------------------------------------------------------------
   A FIX is an edit to the page's own DATA, so both versions carry it. An
   UPDATE lives here, as a rule by slot, name and split, so the owner can still
   train the original. Load after mc-program-version.js and before the page
   renders.

     MC_KS_REVISION.apply(DATA, split)     // changes DATA in place; false on Original
     MC_KS_REVISION.restText()             // banner and legend wording
     MC_KS_REVISION.warmCard(day)          // '' on Original

   The levels are here too (levels-roadmap.md). Expert is the program above.
   Advanced is a rule over it; Novice is its own eight weeks on Split 5. */
(function () {
  'use strict';
  var on = !window.MC_PROGRAM_VERSION || window.MC_PROGRAM_VERSION.isRevised('ks');
  // The timer shows the rest, so a revised note does not repeat it.
  var REST = /\s*(?:Rest 2 min after[^.]*|60 sec rest(?: after superset)?|No rest between A and B|No rest — stay (?:on|at) machine(?: for next exercise)?|No rest(?=\.|$))\.?(?=\s|$)/g;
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

  // Splits 1, 2 and 3 shared their leg days lift for lift, and so did Splits 5 and 6
  // (flagship-titles-roadmap.md, phase 6). Splits 2, 3 and 6 get their own: a dumbbell
  // lift swaps for another at the same station, plus a cluster or drop.
  function ownLegDay(e, slot, split, day, week, n) {
    var dumbbell = { 'DB Sumo Squat': 'Wide stance, toes out. One heavy DB, straight down between your knees.', 'DB Goblet Squat': 'DB at your chest, elbows inside your knees. Full depth.',
      'DB Stiff-Leg Deadlift': 'Knees almost straight, hips back, flat back. Stop when your hamstrings stop you.', 'DB Romanian Deadlift': 'Soft knees, push your hips back, DBs close to your legs.',
      'DB Reverse Lunge': 'Alternate legs, step back softly, front heel down.', 'DB Walking Lunge': 'Long steps, front heel down, torso tall.' };
    function to(name) { set(e, name, dumbbell[name]); }
    function drop(name) { set(e, name, '4 base sets. After the last one, drop 25% twice → AMRAP each drop. No rest between drops.'); }
    if (split === 2 && /^Legs/.test(day)) {
      if (slot === 5) to('DB Sumo Squat');
      if (slot === 7) to('DB Stiff-Leg Deadlift');
      if (slot === 9 && week > 1) drop(week === 3 ? 'Leg Extension (Drop)' : 'Seated Leg Curl');
    }
    if (split === 3 && day === 'Legs' && week === 3) {
      if (slot === 5) to('DB Goblet Squat');
      if (slot === 7) to('DB Romanian Deadlift');
    }
    if (split === 6 && day === 'Legs') {
      if (slot === 5 && week !== 2) to(/Goblet/.test(n) ? 'DB Sumo Squat' : 'DB Goblet Squat');
      if (slot === 7 && week !== 2) to({ 1: 'DB Reverse Lunge', 3: 'DB Stiff-Leg Deadlift', 4: 'DB Walking Lunge', 5: 'DB Reverse Lunge' }[week]);
      if (slot === 8) set(e, 'Hack Squat Machine', 'Feet low on the plate, full depth. 3 base sets, then 3 mini-sets with 15 sec rest between.');
    }
  }

  function revise(e, slot, split, day, prev, week) {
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
    // The curl moves to the row's own low pulley, so the pair is one station (ALL-008).
    if (slot === 7 && split === 5 && day === 'Full Body' && n === 'Cable Bicep Curl' && /seated row/.test(prev))
      set(e, 'Lying Cable Bicep Curl', 'Stay at the row and lie on your back, feet on the plate. Straight bar on the low pulley. Elbows at your sides, curl to your chest.');
    if (slot === 8 && split === 5 && day === 'Full Body')
      set(e, 'Leg Press', e.sets.split('→')[0].trim() + ', then 3 mini-sets with 15 sec rest between.');
    if (slot === 9 && ((split === 5 && day === 'Full Body') || (split === 4 && /Quad/.test(day))) && /Romanian/.test(n))
      set(e, 'Seated Leg Curl', '4 base sets. After the last one, drop 25% twice → AMRAP each drop. No rest between drops.');
    // A day trains only the muscles in its name (tools/test-day-muscles.js).
    if (split === 6 && day === 'Chest & Triceps' && slot === 8)
      set(e, 'Cable Rope Pushdown', 'Elbows at your sides, spread the rope at the bottom. 3 base sets, then 3 mini-sets with 15 sec rest between.');
    if (split === 6 && day === 'Chest & Triceps' && slot === 9)
      set(e, 'Overhead Cable Rope Extension', 'Same column, facing away. 4 base sets. After the last one, drop the weight twice → AMRAP each drop. No rest between drops.');
    // The second Romanian deadlift of the day becomes its third back lift.
    if (split === 6 && day === 'Legs & Back' && slot === 7)
      set(e, 'DB Chest-Supported Row', 'Set the same bench to an incline, chest on the pad. Elbows back, squeeze for a second.');
    // Drops to failure leave the barbell (XP-10).
    if (slot === 9 && n === 'BB Close-Grip Bench Press')
      set(e, 'Close-Grip DB Press', 'Flat bench, dumbbells touching. 4 base sets. After the last one, drop 20-25% twice → AMRAP each drop. No rest between drops.');
    if (slot === 9 && n === 'BB Upright Row')
      set(e, 'Cable Upright Row', 'Low pulley, elbows high. 4 base sets. After the last one, drop 20-25% twice → AMRAP each drop. No rest between drops.');
    if (slot === 10) {
      if (/Jump Lunge/.test(n)) set(e, 'BW Reverse Lunge', 'Alternate legs, step back softly. 3 rounds to failure.');
      else if (/Jump/.test(n)) set(e, 'BW Squat', 'Full depth, steady pace. 3 rounds to failure.');
      else if (/Burpee/.test(n) && day === 'Legs & Back') set(e, 'BW Inverted Row', 'Bar at waist height, body straight, chest to the bar. 3 rounds to failure.');
      else if (/Burpee|Sprawl/.test(n)) set(e, 'BW Push-Up', 'Full range. 3 rounds to failure.');
    }
    ownLegDay(e, slot, split, day, week, n);
    if (slot === 8) e.note += ' Lower the weight enough to get every rep on the mini-sets.';
    if (slot >= 3 && slot <= 7) e.note = e.note.replace(REST, '').trim();
    // Pyramids and drop sets stay at 90, finishers at 45, tri-sets at 2 min.
    if (slot <= 2 && heavy(e.sets)) e.rest = '120 sec';
    if (slot === 7) e.rest = '120 sec';
    if (slot === 8) e.rest = '75 sec';
  }

  // The stretch finish: one lift a workout holds its stretch on the last set
  // (ironclad-roadmap.md, C1). Always a cable, machine or dumbbell isolation
  // lift from the tri-set or superset, never a barbell, press, squat, cluster
  // or drop. The first pattern with a match decides which.
  var STRETCH = [/Fly|Crossover(?! Curl)/, /Overhead .*Extension/, /Incline .*Curl/, /Calf Raise/, /Leg Curl/, /Pulldown|Pullover/, /Preacher|Concentration/, /Lateral Raise/, /Curl/];
  function stretch(list) {
    for (var p = 0; p < STRETCH.length; p++) for (var i = 6; i >= 2; i--) {
      var e = list[i];
      if (e && STRETCH[p].test(e.name) && !BAR.test(e.name) && !/^BW|Rear|Reverse|Straight-Arm/.test(e.name)) { e.note = 'Last set: hold the stretch 10 sec. ' + e.note; return; }
    }
  }

  // ---- levels ---------------------------------------------------------------
  function levelNow() {
    if (!on) return 'expert';
    try { var v = (JSON.parse(localStorage.getItem('mc_program_level_v1') || '{}') || {}).ks; return v === 'novice' || v === 'advanced' ? v : 'expert'; }
    catch (e) { return 'expert'; }
  }
  var level = 'expert';     // of the split on this page, set by apply()

  // What the finisher's first round stops at, when only the last goes to failure.
  function rounds(name) {
    return /Wall Sit|Climber/.test(name) ? '30 sec' : /Crawl/.test(name) ? '20 m' : /Pull-Up|Chin-Up/.test(name) ? '8'
      : /Lunge/.test(name) ? '10 each' : /Donkey/.test(name) ? '15 each' : /Dip|Pike|Diamond|Archer|Inverted|Close-Grip/.test(name) ? '10'
      : /Push-Up/.test(name) ? '12' : '15';
  }
  function keep(note, drop) { return note.split(/(?<=\.)\s+/).filter(function (t) { return !drop.test(t); }).join(' '); }
  // Advanced: all ten slots with one fewer set. One drop and the last finisher
  // round go to failure; nothing else does.
  var ALL_OUT = /failure|Leave (?:everything|nothing)|leave it all|All-out|Max effort|push (?:for )?(?:extra )?reps/i;
  function advanced(e, slot) {
    var add = '', first = rounds(e.name);
    if (slot === 10) {
      e.sets = first + ', AMRAP';
      e.note = keep(e.note, /round|rest between|failure|maximum|spike|Peak|Final|Leave nothing|Hold until/i);
      add = '2 rounds: ' + first + (/^\d+$/.test(first) ? ' reps' : '') + ', then one ' + (/Wall Sit|Climber|Crawl/.test(e.name) ? 'as long as you can.' : 'to failure.');
    } else if (slot === 9) {
      e.sets = e.sets.replace(/, \d+ → AMRAP, AMRAP$/, ' → AMRAP');
      e.note = keep(e.note, /base sets|Total:|drop|AMRAP|failure|spike|Peak|Final|Leave nothing/i);
      add = '3 base sets. After the last one, drop 25% once and go to failure.';
    } else if (slot === 8) {
      var mini = /3×(\d+)$/.exec(e.sets)[1];
      e.sets = e.sets.replace(/, \d+ → /, ' → ');
      e.note = keep(e.note, /\d base|micro-set|mini-set|Total:|spike|Peak|Final|Max |Leave nothing/i);
      add = '2 base sets, then 3 mini-sets of ' + mini + ' with 15 sec rest between. Lower the weight enough to get every rep on the mini-sets.';
    } else {
      e.sets = e.sets.replace(/, \d+\+?$/, '');
      if (ALL_OUT.test(e.note)) { e.note = keep(e.note, ALL_OUT); add = 'Stop 2 reps short of failure.'; }
    }
    e.note = (e.note + ' ' + add).trim();
  }

  // Novice: the same three workouts for eight weeks, with one new style every two.
  // Lift 5 grows into a tri-set at one station, lift 4 ends with a cluster, then
  // lift 5 ends with a drop, on a weight stack so changing it is a pin.
  function novice(data) {
    var STYLE = [
      ['Straight sets and one superset. Learn the lifts and hit every rep, then add weight.', 'Same workouts. Add a little weight wherever you hit every rep.'],
      ['New this week: the tri-set. The last lift becomes three in a row at one station, then rest.', 'Second week of tri-sets. Move from lift to lift without rushing the reps.'],
      ['New this week: the cluster. Lift 5 ends with two short mini-sets at a lighter weight, 15 seconds apart.', 'Second week of clusters. The mini-sets should feel smooth, not all-out.'],
      ['New this week: the drop set. After the last round, lower the weight and do 10 more. Stop 2 reps short of failure.', 'Last week. You have now done every style the full workouts use.']
    ];
    function ex(name, sets, rest, note, tag) { return { name: name, sets: sets, rest: rest, tempo: '', tag: tag || '', note: note }; }
    // l: two main lifts, the superset pair, the cluster lift, the drop lift, the
    // two lifts that join it in week 3. Each is [name, note, sets].
    function day(w, d, session, color, icon, l) {
      var tri = w >= 3, c = ex(l[4][0], l[4][2], '60 sec', l[4][1]), z = ex(l[5][0], '12, 12', tri ? '2 min' : '60 sec', l[5][1], tri ? 'TRI-SET' : '');
      if (w >= 5) { c.sets += ' → 2×6'; c.tag = 'CLUSTER'; c.note += ' After the last set, 2 mini-sets of 6 at a lighter weight, 15 sec apart.'; }
      if (w >= 7) { z.sets += ' → 10'; z.note += ' After the last round, take 25% off and do 10 more. Stop 2 reps short of failure.'; }
      return { type: 'training', label: 'Day ' + d, session: session, color: color, icon: icon, exercises: [
        ex(l[0][0], '8, 8, 8', '120 sec', l[0][1]), ex(l[1][0], '8, 8, 8', '120 sec', l[1][1]),
        ex(l[2][0], '12, 12', '—', l[2][1], 'SUPERSET'), ex(l[3][0], '12, 12', '120 sec', l[3][1], 'SUPERSET'), c
      ].concat(tri ? [l[6], l[7]].map(function (x) { return ex(x[0], x[2], '—', x[1], 'TRI-SET'); }) : [], z) };
    }
    data.schedule = '8 Weeks · 3 Days a Week · Station-Anchored';
    if (window.KS_CFG) { window.KS_CFG.eyebrow = '3 Days a Week · 8 Weeks · One New Style Every Two Weeks'; window.KS_CFG.schedRevised = '3 days a week'; }
    data.weeks = [1, 2, 3, 4, 5, 6, 7, 8].map(function (w) {
      return { id: 'w' + w, label: 'Week ' + w, note: STYLE[Math.ceil(w / 2) - 1][(w + 1) % 2], days: [
        day(w, 1, 'Upper Body', '#e11d48', '💪', [
          ['Machine Chest Press', 'Shoulder blades back, handles level with mid chest.'], ['Wide-Grip Lat Pulldown', 'Pull your elbows to your ribs.'],
          ['DB Incline Press', 'Low incline. Slow on the way down.'], ['DB Chest-Supported Row', 'Same incline bench, chest on the pad.'],
          ['DB Lateral Raise', 'Light weight. Stop at shoulder height.', '15, 15'], ['Cable Rope Pushdown', 'Pulley at the top. Elbows at your sides.'],
          ['Cable Rope Face Pull', 'Pull to your forehead, elbows high.', '15, 15'], ['Cable Rope Curl', 'Same column, pulley at the bottom. Elbows still.', '12, 12']]),
        { type: 'rest', label: 'Day 2', session: 'Rest Day', color: '#334155' },
        day(w, 3, 'Lower Body', '#16a34a', '🦵', [
          ['Leg Press', 'Feet shoulder width. Lower back stays on the pad.'], ['Seated Leg Curl Machine', 'Slow on the way back up.'],
          ['DB Goblet Squat', 'Sit back to a bench, touch, then stand.'], ['DB Romanian Deadlift', 'Same spot. Push your hips back, flat back.'],
          ['DB Calf Raise', 'Pause for 2 seconds at the bottom.', '15, 15'], ['Leg Extension', 'Squeeze for a second at the top.'],
          ['Glute Bridge', 'On the floor beside the leg extension. Squeeze at the top.', '15, 15'], ['BW Reverse Lunge', 'Same spot, per side. Step back softly.', '10, 10']]),
        { type: 'rest', label: 'Day 4', session: 'Rest Day', color: '#334155' },
        day(w, 5, 'Full Body', '#7c3aed', '⚡', [
          ['Leg Press', 'Feet shoulder width. Slow on the way down.'], ['Cable Seated Row', 'Sit tall. Squeeze for a second.'],
          ['DB Seated Shoulder Press', 'Back against the pad. Lower to ear height.'], ['DB Romanian Deadlift', 'Next to the bench. Push your hips back, flat back.'],
          ['DB Hammer Curl', 'Thumbs up, elbows still.', '12, 12'], ['Cable Rope Pushdown', 'Pulley at the top. Elbows at your sides.'],
          ['Cable Rope Face Pull', 'Pull to your forehead, elbows high.', '15, 15'], ['Cable Crunch', 'Same column, kneeling. Curl your ribs to your hips.', '12, 12']]),
        { type: 'activerest', label: 'Day 6', session: 'Active Rest Day', color: '#0d9488' },
        { type: 'rest', label: 'Day 7', session: 'Rest Day', color: '#334155' }
      ] };
    });
  }
  // The session totals under the workouts are written for Expert.
  function totals() {
    var box = document.querySelector('.sum-section'); if (!box) return;
    if (level === 'novice') { box.style.display = 'none'; return; }
    var v = box.querySelectorAll('.sum-tv'), now = ['~25 sets/day', '~260-300 reps', '~55 min'];
    for (var i = 0; i < v.length && i < 3; i++) v[i].textContent = now[i];
  }

  function apply(data, split) {
    if (!on) return false;
    // A novice trains Split 5 only, so another split opens at Advanced.
    level = levelNow();
    if (level === 'novice' && split !== 5) level = 'advanced';
    if (level !== 'expert' && typeof document !== 'undefined') document.addEventListener('DOMContentLoaded', totals);
    if (level === 'novice') { novice(data); return true; }
    data.weeks.forEach(function (w, wi) {
      if (split >= 5) w.note = weekNote(w.note);
      w.days.forEach(function (d) {
        (d.exercises || []).forEach(function (e, i) {
          revise(e, i + 1, split, d.session, i ? d.exercises[i - 1].name.toLowerCase() : '', wi + 1);
        });
        if (d.exercises) stretch(d.exercises);
        if (level === 'advanced') (d.exercises || []).forEach(function (e, i) { advanced(e, i + 1); });
      });
      if (level === 'advanced') w.note = keep(w.note.replace('Max effort on all compounds — ', 'On compounds, '), /failure|Leave nothing|on both|each drop|pace yourself|max effort/i);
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
    var t = rests(), adv = level === 'advanced', nov = level === 'novice';
    t.level = { novice: ' · Novice', advanced: ' · Advanced', expert: '' }[level];
    t.legend = !nov;          // it numbers the ten slots
    t.cluster = nov ? 'CLUSTER SET · 2 sets, then 2 lighter mini-sets, 15 sec apart' : 'CLUSTER SET · Base pyramid sets, then 3 micro-sets with 15 sec intra-rest';
    t.drop = nov ? '' : adv ? 'DROP SET · Base pyramid sets, then 1 immediate drop to AMRAP' : 'DROP SET · Base pyramid sets, then 2 immediate drops to AMRAP';
    t.finisher = adv ? 'FINISHER · 2 rounds, the last one to failure · 45 sec rest between' : 'FINISHER · 3×AMRAP · 45 sec rest between rounds · Leave nothing behind';
    t.dropShort = adv ? 'base + 1 AMRAP drop' : 'base + 2×AMRAP drops';
    t.finisherShort = adv ? '2 rounds, last one AMRAP' : '3×AMRAP';
    return t;
  }
  function rests() {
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

  // ---- the training style (training-styles-roadmap.md) -----------------------
  // One day's lifts in the style chosen, for the screen only: DATA stays as written.
  // The program writes sentences and "12, 12, 12" where mc-style.js reads " \u00b7 " and
  // "3x12". A lift the athlete typed over keeps what they typed.
  function styled(list, style, S) {
    var groups = [], n = { 'TRI-SET': 3, SUPERSET: 2 }, i, g;
    for (i = 0; i < list.length; i += g.length) {
      g = list.slice(i, i + (n[list[i].tag] || 1));
      groups.push({ rest: g[g.length - 1].rest, lifts: g.map(function (e) {
        return { name: e.name, sets: e.sets, tempo: e.tempo, keep: !!e.__mcAuthored && ['sets', 'rest'].some(function (f) { return f in e.__mcAuthored && e.__mcAuthored[f] !== e[f]; }),
          note: String(e.note || '').replace(/^REVERSE PYRAMID \u2014 /, '').replace(/, start heavy/, '').replace(/ \u00b7 /g, ' \u2219 ').replace(/([.])\s+/g, '$1 \u00b7 ') };
      }) });
    }
    var out = S.day(groups, style), at = 0, all = [];
    out.forEach(function (x, gi) {
      x.lifts.forEach(function (l, li) {
        var e = list[at++], old = groups[gi].lifts[li], single = x.lifts.length === 1, c = {}, k, t = / @ ([\d-]+)$/.exec(l.sets);
        for (k in e) c[k] = e[k];
        // A pair or tri-set keeps the rest its banner states.
        if (single && !old.keep) c.rest = x.rest;
        if (l.sets !== old.sets) {
          var m = /^(\d+)x(\d+)$/.exec(l.sets.replace(/ @ .*/, '')), sets = m ? Array(+m[1] + 1).join(m[2] + ', ').slice(0, -2) : l.sets.replace(/ @ .*/, '').replace(/,\s*/g, ', ');
          var r = sets.split(', ').map(Number);
          c.sets = sets; if (t) c.tempo = t[1];
          c.note = l.note.split(' \u00b7 ').filter(Boolean).map(function (s) { return s.charAt(0).toUpperCase() + s.slice(1) + (/[.!?]$/.test(s) ? '' : '.'); }).join(' ').replace(/ \u2219 /g, ' \u00b7 ');
          if (/^REVERSE PYRAMID/.test(e.note || '') && r[0] < r[r.length - 1]) c.note = 'REVERSE PYRAMID \u2014 ' + c.note.replace(/^[A-Z](?=[a-z])/, function (a) { return a.toLowerCase(); });
        }
        all.push(c);
      });
    });
    return all;
  }
  // The lifts of the open day. Anything wrong with the style file and it is as written.
  function shown(day, dIdx, week, split) {
    var S = window.MC_STYLE;
    if (!S) return day.exercises;
    try {
      if (!on || level === 'novice') { S.on = 'written'; return day.exercises; }
      var st = S.use('ks', split, location.pathname.split('/').pop().replace('.html', ''), parseInt(String(week).slice(1), 10), 'd' + dIdx);
      return st === 'written' ? day.exercises : styled(day.exercises, st, S);
    } catch (e) { S.on = 'written'; return day.exercises; }
  }
  // The style row, on the list of days, and the style named beside the open week.
  function row(split) {
    var S = window.MC_STYLE, bar = document.querySelector('.tabs-bar'), head = document.querySelector('.phase-note strong'), listed = !document.querySelector('[data-mc-day-back]');
    var box = document.querySelector('.sum-grid'), st = S && on && level !== 'novice' ? (listed ? S.get('ks', split) : S.on) : 'written';
    if (box) box.style.display = st === 'written' ? '' : 'none';     // totals of the program as written
    if (!S || !on || level === 'novice') return;
    if (listed) S.mount('ks', bar, split);
    else if (head && st !== 'written') head.textContent = head.textContent.replace(/:$/, ' \u00b7 ' + S.NAME[st] + ':');
  }

  window.MC_KS_REVISION = { styled: styled, shown: shown, row: row, revised: on, apply: apply, restText: restText, warmCard: warmCard };
})();
