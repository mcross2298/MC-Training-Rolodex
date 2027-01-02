/* btl-data.js: Built to Last, the whole program (built-to-last-roadmap.md).
   --------------------------------------------------------------------------
     MC_BTL.weeks(level)   eight weeks of seven days, in High-Volume's shape
     MC_BTL.META           what each week is for
     MC_BTL.LIFTS          the four main lifts, in the order they are tested

   A main lift carries `coach` ('test' | 'heavy' | 'light') and `lift`, which is how
   btl-coach.js knows what weight to suggest. Its "(light)" and "(test)" names keep
   the three histories apart. */
(function () {
  'use strict';
  var BENCH = 'Barbell Bench Press', PRESS = 'Standing Overhead Barbell Press',
      SQUAT = 'Barbell Back Squat', DEAD = 'Barbell Deadlift';
  var LIFTS = [{ name: BENCH, short: 'Bench press' }, { name: SQUAT, short: 'Squat' },
               { name: PRESS, short: 'Overhead press' }, { name: DEAD, short: 'Deadlift' }];

  var META = [
    { short: 'Find', label: 'Week 1 · Find', text: 'One honest test set on the day\'s heavy lift, then sets of 5 at 90% of that weight.' },
    { short: 'Build', label: 'Week 2 · Build', text: 'Sets of 5. If you hit every rep last time, add the smallest jump.' },
    { short: 'Build', label: 'Week 3 · Build', text: 'Sets of 5 again, the last week before it gets heavier.' },
    { short: 'Load', label: 'Week 4 · Load', text: 'Sets of 4, starting at your test weight.' },
    { short: 'Load', label: 'Week 5 · Load', text: 'Sets of 4. Add the smallest jump if you hit every rep.' },
    { short: 'Load', label: 'Week 6 · Load', text: 'Sets of 4. The heaviest week.' },
    { short: 'Easy', label: 'Week 7 · Easy', text: 'Week 4\'s weight, a third fewer sets, no drop sets. Leave feeling fresh.' },
    { short: 'Prove', label: 'Week 8 · Prove', text: 'Week 1\'s weight, as many good reps as you can, stopping one short.' }
  ];

  var CONTROL = 'Safeties just below your bottom position, or a spotter. Neither? Use dumbbells or a machine today';
  var FLOOR = 'Flat back, bar close. Reset on the floor before every rep';
  var DAYS = [
    { session: 'Upper 1', focus: 'Bench heavy, overhead press light', icon: '🏋️', color: '#e11d48',
      power: ['Explosive Push-Up', 5, 'Push so hard your hands leave the floor. Too hard? Hands on a bench'],
      heavy: [BENCH, CONTROL], light: [PRESS, 'Squeeze your glutes, bar close to your face'],
      pair: ['Incline Chest-Supported DB Row', 'Slight Incline DB Press', 'One bench, two pairs of dumbbells'],
      drop: ['Wide-Grip Lat Pulldown', 'Full stretch at the top'],
      block: ['Tricep Pushdown (Rope)', 'Face Pull (Rope)', 'One cable column'] },
    { session: 'Lower 1', focus: 'Squat heavy, deadlift light', icon: '🦵', color: '#16a34a',
      power: ['Jump Squat', 3, 'Bodyweight only. Land softly, stand still, then jump again'],
      heavy: [SQUAT, CONTROL], light: [DEAD, FLOOR],
      pair: ['Leg Press', 'Leg Press Calf Raise', 'Same machine, no walking'],
      drop: ['Leg Curl (Seated)', 'Slow on the way back'],
      block: ['Leg Extension', 'Reverse Lunge', 'Lunge beside the machine, bodyweight only'] },
    { type: 'conditioning', session: 'Conditioning Day', color: '#d97706' },
    { session: 'Upper 2', focus: 'Overhead press heavy, bench light', icon: '🎯', color: '#7c3aed',
      power: ['Explosive Push-Up', 5, 'Push so hard your hands leave the floor. Too hard? Hands on a bench'],
      heavy: [PRESS, 'Set the safeties at chest height. Squeeze your glutes, no leg drive'], light: [BENCH, 'Pause for a moment on your chest'],
      pair: ['Lat Pulldown (neutral grip)', 'DB Lateral Raise', 'Bring the dumbbells to the cable'],
      drop: ['Seated Cable Row (Cable, Seated, Neutral)', 'Elbows to your hips, still body'],
      block: ['Cable Curl (Cable)', 'Overhead Tricep Extension (cable rope)', 'One cable column'] },
    { session: 'Lower 2 & Core', focus: 'Deadlift heavy, squat light', icon: '⚡', color: '#f97316',
      power: ['Standing Long Jump', 3, 'Land softly and hold it. Step back, then jump again'],
      heavy: [DEAD, FLOOR], light: [SQUAT, 'Full depth, brace before every rep'],
      pair: ['Leg Curl (Lying)', 'DB Goblet Squat', 'Bring the dumbbell to the machine'],
      drop: ['Leg Extension', 'Hold the top for a second'],
      block: ['Cable Crunch', 'Plank', 'Kneel at the cable, then plank on the floor beside it', '30 sec'] },
    { type: 'activerest', session: 'Active Rest Day', color: '#0d9488' },
    { type: 'rest', session: 'Rest Day', color: '#334155' }
  ];

  // One day, one week. `n()` is the Advanced rule: one fewer set on every lift.
  function lifts(d, week, level) {
    var adv = level === 'advanced', prove = week === 8, out = [];
    function n(sets) { return (adv ? sets - 1 : sets) + '×'; }
    function add(name, sets, rest, note, more) {
      var e = { name: name, tag: null, sets: sets, rest: rest, note: note };
      for (var k in more) e[k] = more[k];
      out.push(e);
    }
    add(d.power[0], (prove ? '2×' : n(4)) + d.power[1], '60 sec', 'Every rep as fast as you can. ' + d.power[2]);
    if (week === 1 || prove) add(d.heavy[0] + ' (test)', prove ? '1×5+' : '1×5-8', '3 min',
      (prove ? 'Rest 3 minutes first. ' : 'Pick a weight you expect to lift 5 to 8 times. ') +
      'Stop with one good rep left, or when your form changes. ' + d.heavy[1], { coach: 'test', lift: d.heavy[0] });
    if (!prove) {
      add(d.heavy[0], week === 1 ? n(4) + 5 : week < 4 ? n(5) + 5 : n(6) + 4, '2 min', d.heavy[1], { coach: 'heavy', lift: d.heavy[0] });
      add(d.light[0] + ' (light)', n(4) + 5, '90 sec', 'Fast on the way up, every rep. ' + d.light[1], { coach: 'light', lift: d.light[0] });
    }
    var pair = { tag: 'SUPERSET', group: 'Superset' }, block = { tag: 'SUPERSET', group: 'Short-rest block' };
    var ten = (prove ? '2×' : n(4)) + 10;
    add(d.pair[0], ten, '2 min', d.pair[2], pair);
    add(d.pair[1], ten, '2 min', '', pair);
    if (prove) return out;
    if (week === 7) add(d.drop[0], n(3) + 12, '75 sec', 'No drop this week. ' + d.drop[1]);
    else add(d.drop[0], n(3) + '12, Drop 12', '75 sec', 'After the last set, drop about 25% and do 12 more. ' + d.drop[1], { tag: 'DROP' });
    add(d.block[0], n(3) + 15, '45 sec', d.block[2], block);
    add(d.block[1], n(3) + (d.block[3] || (d.block[1] === 'Reverse Lunge' ? '10 each' : 15)), '45 sec', '', block);
    return out;
  }

  function weeks(level) {
    return META.map(function (m, w) {
      return { days: DAYS.map(function (d, i) {
        var day = { type: d.type || 'training', label: 'Day ' + (i + 1), session: d.session, focus: w === 7 && d.heavy ? LIFTS.filter(function (l) { return l.name === d.heavy[0]; })[0].short + ' test' : d.focus || '', icon: d.icon || '', color: d.color };
        if (d.type) return day;
        day.exercises = lifts(d, w + 1, level);
        // The test is the heavy lift again, so it is not a ninth exercise.
        day.exCount = day.exercises.filter(function (e) { return w === 7 || e.coach !== 'test'; }).length;
        return day;
      }) };
    });
  }

  // The training style (training-styles-roadmap.md): one day's lifts, for the screen only.
  // The four main lifts and the tests are as written, and so is all of week 8. The easy
  // week never gets more sets.
  function styled(list, week, style, S) {
    if (week === 8 || (week === 7 && style === 'volume')) return list;
    var groups = [], i, g, all = [];
    for (i = 0; i < list.length; i += g.length) {
      g = list.slice(i, i + (list[i].tag === 'SUPERSET' ? 2 : 1));
      groups.push({ rest: g[g.length - 1].rest, lifts: g.map(function (e) { return { name: e.name, sets: e.sets, note: e.note, keep: !!e.coach }; }) });
    }
    S.day(groups, style).forEach(function (n) {
      n.lifts.forEach(function (l) {
        var e = Object.assign({}, list[all.length], { rest: n.rest });
        if (l.sets !== e.sets) { e.sets = l.sets.replace(/^(\d+)x/, '$1\u00d7').replace(/,\s*/g, ', '); e.note = l.note; }
        all.push(e);
      });
    });
    return all;
  }
  // The open day's lifts. `week` from 1, `d` from 0. Anything wrong with the style file and it is as written.
  function shown(day, week, d) {
    var S = window.MC_STYLE;
    if (!S) return day.exercises;
    try {
      var st = S.use('btl', '', 'btl-block', week, 'd' + d);
      var list = st === 'written' ? day.exercises : styled(day.exercises, week, st, S);
      // A workout no style touches is as written, and its sets are saved that way.
      if (list === day.exercises) S.on = 'written';
      return list;
    } catch (e) { S.on = 'written'; return day.exercises; }
  }

  function level() {
    try { return (JSON.parse(localStorage.getItem('mc_program_level_v1') || '{}') || {}).btl === 'advanced' ? 'advanced' : 'expert'; }
    catch (e) { return 'expert'; }
  }

  var API = { weeks: weeks, level: level, styled: styled, shown: shown, META: META, LIFTS: LIFTS, deloadWeeks: [7], testWeeks: [8] };
  if (typeof window !== 'undefined') window.MC_BTL = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})();
