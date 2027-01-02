/* pmc-revision.js: the approved updates to Project Muscle Confusion, laid over
   pmc-data.js in Revised only (project-muscle-confusion-revision-roadmap.md).
   --------------------------------------------------------------------------
   Chaos with an anchor: one heavy lift per workout stays the same for all four
   weeks of a split, so it can be beaten, and everything around it changes. A
   FIX is an edit to pmc-data.js itself, so both versions carry it.

   Load after mc-program-version.js and pmc-data.js. The pages call:
     MC_PMC_REVISION.warmCard(id, week)     // '' on Original
     MC_PMC_REVISION.chaosCard(id, week)
     MC_PMC_REVISION.anchorLine(ex, week)   // an anchor's best so far, or ''

   Advanced (levels-roadmap.md) is a rule over the finished week, so an edit to
   the program reaches it by itself. Expert is the program as written.

   Store: mc_pmc_chaos_v1, today's shuffle. */
(function () {
  'use strict';
  var D = window.MC_PMC_DATA;
  var on = !window.MC_PROGRAM_VERSION || window.MC_PROGRAM_VERSION.isRevised('pmc');
  var KEY = 'mc_pmc_chaos_v1';

  // ── The anchors: five sets, heavier every set and every week ──
  var HEAVY = ['10,8,8,6,6', '8,8,6,6,5', '8,6,5,5,4', '6,5,4,3,3'];
  var ARMS = ['12,10,10,8,8', '10,10,8,8,6', '10,8,8,6,6', '8,8,6,6,6'];
  // w1/w2: where the anchor sits in weeks 1 and 2 (0-based). cut: the week 2
  // lift it takes the place of, when that is another slot. add: week 1 had none.
  var ANCHORS = {
    split1_legs: { w1: 1, w2: 1, cut: 2 }, split1_back: { w1: 1, w2: 1 }, split1_chest: { w1: 1, w2: 1, cut: 2 },
    split1_bistris: { w1: 1, w2: 1, arm: 1 }, split1_leghams: { w1: 1, w2: 1 },
    split2_legs: { w1: 1, w2: 1 }, split2_chest: { w1: 1, w2: 1 }, split2_back: { w1: 1, w2: 1 },
    split2_cst: { w1: 1, w2: 1 }, split2_legs2: { w1: 1, w2: 1 },
    split3_back: { w1: 0, w2: 0 }, split3_legs: { w1: 2, w2: 2 }, split3_chest: { w1: 1, w2: 1 },
    split3_shoulders: { w1: 0, w2: 0 }, split3_back2: { w1: 0, w2: 0, cut: 1 },
    split4_legsback: { w1: 2, w2: 2 }, split4_chesttris: { w1: 3, w2: 3, cut: 0 },
    split4_shoulders: { w1: 1, w2: 1, add: 'Barbell or DB Shoulder Press' }, split4_legs2: { w1: 1, w2: 1, cut: 2 },
    split4_bistris: { w1: 3, w2: 2, side: 'a', arm: 1 },
    split5_push: { w1: 0, w2: 0 }, split5_pull: { w1: 0, w2: 0 }, split5_legs: { w1: 1, w2: 1 },
    split6_chest: { w1: 1, w2: 1 }, split6_deltsarms: { w1: 1, w2: 1, side: 'b', arm: 1 },
    split6_legs: { w1: 2, w2: 2 }, split6_backtraps: { w1: 1, w2: 1 }
  };

  // ── Supersets that needed two stations: one lift changes, same sets and reps ──
  var LIFT = {
    rdl: ['DB RDL', 'dumbbells beside the machine · feel the hamstring stretch'],
    sldl: ['DB Stiff-Leg Deadlift', 'dumbbells beside the machine · soft knees, flat back'],
    goblet: ['Goblet Squat', 'dumbbell beside the machine · full depth'],
    sumo: ['DB Sumo Squat', 'dumbbell beside the machine · wide stance, controlled descent'],
    row: ['DB Incline Row', 'chest on the bench, in front of the pulldown'],
    rear: ['DB Rear Delt Fly', 'bend over beside the machine · light weight'],
    rearInc: ['DB Rear Delt Fly', 'chest on the same incline bench · light weight'],
    curl: ['DB Curl', 'dumbbells beside the machine · full range'],
    cable: ['Cable Curl', 'same cable column · both arms'],
    ohx: ['DB Overhead Extension', 'dumbbell beside your station · full stretch'],
    seatOhx: ['Seated DB Overhead Extension', 'stay on the machine seat · full stretch'],
    upright: ['Cable Upright Row', 'same cable column · elbows drive up'],
    calf: ['Bodyweight Calf Raises', 'on a step at the Smith machine · 2 sec pause at top']
  };
  // workout: { 'week|slot|side': lift }, slots 0-based in the authored week.
  var SWAPS = {
    split1_legs: { '1|0|b': 'rdl', '2|0|b': 'rdl' },
    split1_back: { '1|0|b': 'rear', '2|0|b': 'row' },
    split1_leghams: { '1|0|b': 'goblet', '2|0|b': 'goblet' },
    split2_legs: { '1|0|b': 'rdl', '2|0|b': 'goblet' },
    split2_back: { '1|0|b': 'rear', '2|0|b': 'row' },
    split2_legs2: { '1|0|b': 'rdl', '2|0|b': 'goblet' },
    split3_back: { '1|2|b': 'rear' },
    split3_shoulders: { '2|3|a': 'upright' },
    split4_legsback: { '1|3|b': 'sumo' },
    split4_chesttris: { '2|4|b': 'ohx', '2|5|b': 'seatOhx' },
    split4_shoulders: { '2|3|b': 'rearInc' },
    split4_legs2: { '2|5|a': 'calf' },
    split4_bistris: { '1|3|b': 'ohx', '2|1|b': 'ohx' },
    split5_push: { '1|4|a': 'upright' },
    split5_pull: { '1|3|b': 'curl', '1|4|b': 'cable', '2|3|b': 'curl', '2|4|b': 'cable' },
    split5_legs: { '1|0|b': 'sldl', '2|0|b': 'rdl' }
  };

  // The owner's own picks, and no lift twice in one workout. By 'week|slot' in the
  // authored week, with a side in a superset. Weeks 3 and 4 follow.
  var PICKS = {
    split1_legs: { '1|2': 'Seated Hamstring Curl', '2|1': 'DB Sumo Goblet Squat', '2|3': 'Quad Extensions' },
    split1_bistris: { '1|6': 'DB Hammer Curls' },
    split5_legs: { '2|4': 'Seated Hamstring Curl' },
    split6_backtraps: { '1|5|b': 'Close Grip Lat Pulldowns', '2|5|b': 'Close Grip Lat Pulldowns' }
  };

  // ── Split 6, week 2: same lifts, another style. [slot+side, sets, styles, note] ──
  var T = '4 sec negatives · 4:0:1:0';
  var WEEK2 = {
    split6_chest: [
      ['0', '12,10,8,8', ['tb-pyramid'], 'Pyramid up · add a plate each set'],
      ['2', '4x10 @ 4-0-1', ['tb-tempo'], T + ' · alternate arms'],
      ['3', '4x8 @ 4-0-1 drop 15', ['tb-tempo', 'tb-drop'], T + ' · full + quarter rep at bottom · drop set final set'],
      ['4a', '4x12 drop 20', ['tb-highrep12', 'tb-drop'], '12 reps · deep stretch · drop set final set'],
      ['4b', '4x10 @ 4-0-1', ['tb-tempo'], T + ' · neutral grip']
    ],
    split6_deltsarms: [
      ['0', '12,10,8,8 drop 15', ['tb-pyramid', 'tb-drop'], 'Pyramid up · rear delt squeeze · drop set final set'],
      ['1a', '4x12 @ 4-0-1', ['tb-tempo'], T + ' · no swinging'],
      ['2', '4x12 drop 20', ['tb-highrep12', 'tb-drop'], '12 reps · strict form · drop set final set'],
      ['3a', '12,10,8,8', ['tb-pyramid'], 'Pyramid up · 2 sec pause at peak'],
      ['3b', '4x10 @ 4-0-1', ['tb-tempo'], T + ' · full stretch'],
      ['4', '4x12 @ 4-0-1', ['tb-tempo'], T + ' · rear delt / upper trap focus'],
      ['5', '12,10,8,8 drop 15', ['tb-pyramid', 'tb-drop'], 'Pyramid up · 2 sec pause at bottom · drop set final set']
    ],
    split6_legs: [
      ['0', '12,10,8,8 drop 15', ['tb-pyramid', 'tb-drop'], 'Pyramid up · squeeze at full extension · drop set final set'],
      ['1a', '4x10 @ 4-0-1', ['tb-tempo'], T + ' · feet together heels elevated'],
      ['1b', '12,10,8,8', ['tb-pyramid'], 'Pyramid up · feel the hamstring stretch'],
      ['3', '4x12 drop 15BW', ['tb-highrep12', 'tb-drop'], '12 reps · torso upright'],
      ['4', '4x8 each leg', ['tb-lowrep'], 'Heavier, 8 reps · drive through the heel'],
      ['5', '4x12 @ 4-0-1', ['tb-tempo'], T + ' · full stretch at the bottom']
    ],
    split6_backtraps: [
      ['0', '4x12 drop 20', ['tb-highrep12', 'tb-drop'], '12 reps · full stretch at top · drop set final set'],
      ['2', '12,10,8,8 drop 15', ['tb-pyramid', 'tb-drop'], 'Pyramid up · 2 sec pause at top · drop set final set'],
      ['3', '4xAMRAP', ['tb-amrap'], 'Max reps each set · 2 sec pause at peak'],
      ['4', '4x10 @ 4-0-1 drop 15', ['tb-tempo', 'tb-drop'], T + ' · drop set final set'],
      ['5b', '4x12 @ 4-0-1', ['tb-tempo'], T + ' · full stretch']
    ]
  };

  var BENCH_DROP = 'for the drop, pick up dumbbells or do push-ups at the bench, no plate stripping';
  var LUNGE_DROP = 'drop to bodyweight lunges';
  var LIGHTER = 'use a lighter weight than usual';

  function has(ex, b) { return (ex.badges || []).indexOf(b) >= 0; }
  function sides(ex) { return ex.type === 'superset' ? [ex.a, ex.b] : [ex]; }
  function listOf(w, k) { var d = w.data[k]; return Array.isArray(d) ? d : d.exercises; }

  // ── Weeks 1 and 2, edited in place. Weeks 3 and 4 rotate from them ──
  function revise(id) {
    var w = D.splits[id], A = ANCHORS[id], name;
    [1, 2].forEach(function (k) {
      var list = listOf(w, k);
      Object.keys(SWAPS[id] || {}).forEach(function (at) {
        var p = at.split('|'); if (+p[0] !== k) return;
        var ex = list[+p[1]][p[2]], to = LIFT[SWAPS[id][at]];
        var reps = String(ex.note).split(' · ').filter(function (s) { return /\brep|pyramid/i.test(s); })[0];
        ex.name = to[0];
        ex.note = '⚡ Superset ' + p[2].toUpperCase() + ' · ' + (reps ? reps + ' · ' : '') + to[1];
      });
      Object.keys(PICKS[id] || {}).forEach(function (at) {
        var p = at.split('|');
        if (+p[0] === k) (p[2] ? list[+p[1]][p[2]] : list[+p[1]]).name = PICKS[id][at];
      });
      if (k === 2) (WEEK2[id] || []).forEach(function (r) {
        var ex = list[parseInt(r[0], 10)], s = r[0].slice(1);
        if (s) ex = ex[s];
        ex.sets = r[1];
        ex.badges = (s ? ['tb-superset'] : []).concat(r[2]);
        ex.note = (s ? '⚡ Superset ' + s.toUpperCase() + ' · ' : '') + r[3];
      });
      list.forEach(function (ex) {
        sides(ex).forEach(function (x) {
          // The push day pressed for the chest twice and the shoulders never.
          if (id === 'split2_cst' && x.name === 'Incline Machine Press') x.name = 'Machine Shoulder Press';
          if (has(x, 'tb-drop') && /Bench$|Bench \(1\.5/.test(x.name) && /barbell/i.test(x.name)) x.keep = BENCH_DROP;
          if (/15BW/.test(x.sets)) x.keep = LUNGE_DROP;
          if (x.keep) x.note += ' · ' + x.keep;
          if (x.name === 'Walking Lunges') {
            x.sets = '100–200 reps'; x.badges = ['tb-optional'];
            x.note = '⭐ Optional finisher · bodyweight only';
          }
        });
      });
      var i = k === 1 ? A.w1 : A.w2, slot;
      if (A.side) slot = list[i][A.side];
      else if (k === 1 && A.add) { slot = { type: 'single', name: A.add, note: 'strict press' }; list.splice(i, 0, slot); }
      else {
        slot = list[i];
        if (k === 2) {
          list.splice(A.cut == null ? i : A.cut, 1);
          slot = { type: 'single' };
          list.splice(i, 0, slot);
        }
      }
      if (k === 1) name = slot.name;
      slot.name = name;
      slot.anchor = A.arm ? 'arm' : 'heavy';
      list.forEach(function (ex, n) { ex.num = n + 1; });
    });
  }

  // ── One week as it is shown: anchors, rests, tempo reminder, shuffle ──
  function dress(x, week, ss) {
    var y = Object.assign({}, x);
    if (y.anchor) {
      y.sets = (y.anchor === 'arm' ? ARMS : HEAVY)[week - 1];
      y.badges = (ss ? ['tb-superset'] : []).concat(y.anchor === 'arm' ? ['tb-pyramid'] : ['tb-pyramid'].concat(/\b(9|[1-9]\d+)\b/.test(y.sets) ? [] : ['tb-lowrep']));   // Low Rep is 8 or fewer (F-006)
      y.note = (ss ? '⚡ Superset ' + ss + ' · ' : '') + 'Anchor lift: the same all 4 weeks · add weight each set' + (week > 1 ? ', and beat last week' : '');
    } else {
      // Two styles rotating together can leave an AMRAP badge on a set of 20.
      if (has(y, 'tb-amrap') && !/amrap|failure/i.test(y.sets)) y.badges = y.badges.filter(function (b) { return b !== 'tb-amrap'; });
      if (y.keep && String(y.note).indexOf(y.keep) < 0) y.note += ' · ' + y.keep;
      if (has(y, 'tb-tempo')) y.note += ' · ' + LIGHTER;
    }
    return y;
  }
  function finish(list, id, week) {
    var seed = shuffled(id, week);
    // Four sets to failure say less than a pyramid and two drops (the owner's edit).
    if (id === 'split1_legs' && week === 4) list = list.map(function (x) {
      return x.name !== 'Quad Extensions' ? x : Object.assign({}, x, { badges: ['tb-pyramid', 'tb-drop'] }, level === 'advanced'
        ? { sets: '12,10,8 drop 15', note: 'Pyramid up · drop set on final set' }
        : { sets: '12,10,8 drop AMRAP, AMRAP', note: 'Pyramid up · after the last set, drop the weight twice and go to failure both times' });
    });
    if (seed) list = deal(list, seed);
    return list.map(function (ex) {
      if (ex.type === 'superset') {
        var a = dress(ex.a, week, 'A'), b = dress(ex.b, week, 'B');
        return Object.assign({}, ex, { a: a, b: b, rest: a.anchor || b.anchor ? '120 sec' : '90 sec' });
      }
      var y = dress(ex, week, '');
      y.rest = y.anchor ? '120 sec' : has(y, 'tb-minrest') ? '20 sec' : '75 sec';
      return y;
    });
  }

  // Expert does the heavy anchor first, while fresh (flagship-strength-roadmap.md).
  // After the shuffle, so moving it changes no style. Arm days keep their order.
  function anchorFirst(list) {
    var i = list.findIndex(function (ex) { return ex.anchor === 'heavy'; });
    if (i < 1) return list;
    return [list[i]].concat(list.slice(0, i), list.slice(i + 1)).map(function (ex, n) { return Object.assign({}, ex, { num: n + 1 }); });
  }

  // ── Chaos card: today's styles, dealt again to the lifts around the anchor ──
  // The workout keeps its own hand of styles; only who gets which changes. The
  // rotation's safety rules hold: no max reps or 20s on a big barbell lift.
  function baseOf(x) { return (x.badges || []).filter(D.isBase)[0]; }
  function canDeal(x) {
    return !x.anchor && baseOf(x) && !D.isNamed(x.name) && !has(x, 'tb-minrest') && !/failure/i.test(x.sets);
  }
  function allowed(style, x) { return !(D.isBig(x.name) && (style === 'tb-amrap' || style === 'tb-highrep20')); }
  function rng(seed) {
    return function () {
      seed = (seed + 0x6D2B79F5) | 0;
      var t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function deal(list, seed) {
    list = list.map(function (ex) {
      return ex.type === 'superset' ? Object.assign({}, ex, { a: Object.assign({}, ex.a), b: Object.assign({}, ex.b) }) : Object.assign({}, ex);
    });
    var lifts = [];
    list.forEach(function (ex) { sides(ex).forEach(function (x, i) { if (canDeal(x)) lifts.push([x, ex.type === 'superset' ? 'AB'[i] : '']); }); });
    var hand = lifts.map(function (l) { return baseOf(l[0]); }), rand = rng(seed), best = null, top = 0;
    for (var t = 0; t < 40; t++) {
      var h = hand.slice(), moved = 0, ok = true;
      for (var i = h.length - 1; i > 0; i--) { var j = Math.floor(rand() * (i + 1)), v = h[i]; h[i] = h[j]; h[j] = v; }
      h.forEach(function (s, n) { if (!allowed(s, lifts[n][0])) ok = false; if (s !== hand[n]) moved++; });
      if (ok && moved > top) { top = moved; best = h; }
    }
    if (!best) return list;
    lifts.forEach(function (l, n) {
      if (best[n] === hand[n]) return;
      var x = l[0], done = false;
      x.badges = x.badges.map(function (b) { if (!D.isBase(b)) return b; if (done) return null; done = true; return best[n]; }).filter(Boolean);
      x.sets = D.buildSets(x.sets, x.badges, x.name);
      x.note = (l[1] ? '⚡ Superset ' + l[1] + ' · ' : '') + '🎲 was ' + D.labelOf(hand[n], x.name) + ' → ' + D.labelOf(best[n], x.name) + ', today only';
    });
    return list;
  }

  function today() {
    var d = new Date();
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  }
  function read(key) {
    try { var v = JSON.parse(localStorage.getItem(key) || '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; }
    catch (e) { return {}; }
  }
  var still = false;                                         // a style never takes a shuffle
  function shuffled(id, week) {
    if (still) return 0;
    var v = read(KEY);
    return v.d === today() && v.k === id + '|' + week ? (+v.n || 0) : 0;
  }
  function setShuffle(id, week, n) {
    var json = JSON.stringify({ d: today(), k: id + '|' + week, n: n });
    if (window.MC_LOG && MC_LOG.writeStore) MC_LOG.writeStore(KEY, json);
    else try { localStorage.setItem(KEY, json); } catch (e) {}
  }

  // ── Advanced: every lift and style, one set fewer. Two all-out sets at most:
  // one drop, and the last set of one max-rep or to-failure lift ──
  var level = 'expert';
  try { if (on && (JSON.parse(localStorage.getItem('mc_program_level_v1') || '{}') || {}).pmc === 'advanced') level = 'advanced'; } catch (e) {}
  var ALL_OUT = /AMRAP|failure/i, SHORT = 'stop 2 reps short of failure';
  function oneFewer(sets) {
    var p = /^([^@]*?)( @.*| drop.*|)$/.exec(sets), core = p[1];
    if (/^\d+[x×]/.test(core)) core = (parseInt(core, 10) - 1) + core.replace(/^\d+/, '');
    else if (/^\d+(,\d+)+$/.test(core)) core = core.replace(/,\d+$/, '');
    return core + p[2];
  }
  // What a set to failure stops at when it is not the one that goes all out.
  function stopAt(name) { return /Dips/.test(name) ? 8 : /Push-Up|Pelican/.test(name) ? 10 : 12; }
  function ease(x, keepDrop, keepMax) {
    if (x.name === 'Walking Lunges') return;                 // optional already
    var max = ALL_OUT.test(x.sets), r = stopAt(x.name), n;
    x.sets = oneFewer(x.sets);
    var note = String(x.note || '').split(' · ').filter(function (t) {
      return !/^\d(-\d)? sets$|^AMRAP style$/.test(t) && !(max && /sets to failure|^Max reps each set$/.test(t));
    }).map(function (t) { return t.replace(' + AMRAP', '').replace('after each set', 'after the last set').replace(/^(2 sets close) \/ 2 sets wide$|^2 sets each grip$/, '2 sets close, 1 wide'); });
    if (!keepDrop) {
      x.sets = x.sets.replace(/ drop .*$/, '');
      x.badges = (x.badges || []).filter(function (b) { return b !== 'tb-drop'; });
      note = note.filter(function (t) { return !/^(for the )?drop/i.test(t); }).map(function (t) { return t.replace(/ \+ drop set/g, ''); });
    }
    if (max) {
      n = parseInt(x.sets, 10);
      x.sets = x.sets.replace(/^\d+[x×](AMRAP|failure)/i, function (m, w) {
        return keepMax ? Array(n).join(r + ', ') + w : n + '×' + r;
      });
      note = note.map(function (t) { return t.replace('→ AMRAP', '→ ' + (keepMax ? 'one AMRAP set' : r + ' reps')); });
      note.push(keepMax ? 'only the last set is to failure' : SHORT);
      if (!keepMax) x.badges = (x.badges || []).map(function (b) { return b === 'tb-amrap' ? 'tb-highrep12' : b; });
    }
    x.note = note.join(' · ');
  }
  function advanced(list) {
    var lifts = list.reduce(function (a, ex) { return a.concat(sides(ex)); }, []);
    var drops = lifts.filter(function (x) { return / drop /.test(x.sets); });
    // A lift named for its drop keeps it; otherwise the workout's last one does.
    var drop = drops.filter(function (x) { return / drop /.test(x.name); }).pop() || drops[drops.length - 1];
    var max = lifts.filter(function (x) { return ALL_OUT.test(x.sets); })[0];
    lifts.forEach(function (x) { ease(x, x === drop, x === max); });
    return list;
  }

  // ── The training style (training-styles-roadmap.md) ──
  // Laid over the finished week for the screen only. The anchor, the 20 second
  // rests and the optional lunges are as written.
  function styled(list, style, S) {
    var main = list.filter(function (ex) { return ex.name !== 'Walking Lunges'; });
    var out = S.day(main.map(function (ex) {
      return { rest: ex.rest, lifts: sides(ex).map(function (x) {
        return Object.assign({}, x, { b: x.badges, keep: !!x.anchor || has(x, 'tb-minrest') });
      }) };
    }), style), n = 0;
    // These pages name rep badges by range, and have none for 8 to 12.
    function back(l, was) {
      if (l.sets === was.sets) return was;
      var y = Object.assign({}, l, { badges: (l.b || []).filter(function (b) { return b !== 'tb-midset'; }).map(function (b) {
        return b !== 'tb-highrep' ? b : /[x,]20/.test(l.sets) ? 'tb-highrep20' : 'tb-highrep12';
      }) });
      delete y.b; y.keep = was.keep;
      return y;
    }
    return list.map(function (ex) {
      if (ex.name === 'Walking Lunges') return ex;
      var g = out[n++];
      return ex.type === 'superset' ? Object.assign({}, ex, { a: back(g.lifts[0], ex.a), b: back(g.lifts[1], ex.b), rest: g.rest })
        : Object.assign({}, back(g.lifts[0], ex), { rest: g.rest });
    });
  }
  // What the page draws: the week as written, or in the style chosen. Anything
  // wrong with the style file and it is as written.
  function shown(workout, week) {
    var S = window.MC_STYLE, st = 'written';
    try {
      if (S && on) st = S.use('pmc', (/^split(\d)/.exec(workout.id) || [])[1], location.pathname.split('/').pop().replace('.html', ''), week, 'x' + workout.id);
      if (st !== 'written') {
        still = true;
        var d = D.getWeekData(workout, week);
        return { exercises: styled(d.exercises, st, S), warmup: d.warmup };
      }
    } catch (e) { S.on = 'written'; } finally { still = false; }
    return D.getWeekData(workout, week);
  }
  function styleOn() { return on && window.MC_STYLE && MC_STYLE.on !== 'written' ? MC_STYLE.NAME[MC_STYLE.on] : ''; }

  // ── Cards ──
  var BOX = 'border:1px solid var(--border-dim, rgba(139,127,240,0.35));border-radius:12px;padding:12px 14px;margin:0 0 12px;';
  var INK = 'color:var(--text, #ede7d9);', SOFT = 'color:var(--muted, #a8a297);';
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function plain(n) { return n.replace(/\*+$/, '').trim(); }

  function warmCard(id, week) {
    var w = D.splits[id], lift = '';
    if (!on || !w) return '';
    if (w.s7) lift = 'DB Flat Bench';
    else if (w.type === 'standard') D.getWeekData(w, week).exercises.forEach(function (ex) { sides(ex).forEach(function (x) { if (x.anchor) lift = x.name; }); });
    if (!lift) return '';
    return '<div class="pmc-warm" style="' + BOX + '">' +
      '<div style="font-weight:700;font-size:16px;' + INK + '">🔥 Warm-up: 5 easy minutes</div>' +
      '<div style="font-size:14px;line-height:1.5;margin-top:3px;' + SOFT + '">Then 2 or 3 lighter sets of ' + esc(plain(lift)) + '</div></div>';
  }

  function chaosCard(id, week) {
    var w = D.splits[id];
    if (!on || !w || w.type !== 'standard') return '';
    // The mark stays: paint() finds the open workout by it.
    if (styleOn()) return '<div class="pmc-chaos" hidden data-id="' + id + '" data-w="' + week + '"></div>';
    var hot = shuffled(id, week);
    var btn = 'min-height:48px;padding:0 16px;border-radius:10px;font:inherit;font-size:15px;font-weight:700;cursor:pointer;background:transparent;' + INK;
    return '<div class="pmc-chaos" data-id="' + id + '" data-w="' + week + '" style="' + BOX + 'display:flex;flex-wrap:wrap;align-items:center;gap:10px;">' +
      '<div style="flex:1 1 180px;"><div style="font-weight:700;font-size:16px;' + INK + '">🎲 Chaos card</div>' +
      '<div style="font-size:14px;line-height:1.4;margin-top:3px;' + SOFT + '">' +
      (hot ? 'Shuffled for today. Your anchor did not move.' : 'New styles around your anchor, today only.') + '</div></div>' +
      '<div style="display:flex;gap:8px;">' +
      '<button type="button" data-chaos="deal" style="' + btn + 'border:1px solid #8b7ff0;">' + (hot ? 'Shuffle again' : 'Shuffle') + '</button>' +
      (hot ? '<button type="button" data-chaos="undo" style="' + btn + 'border:1px solid var(--border-dim, rgba(139,127,240,0.35));">Put it back</button>' : '') +
      '</div></div>';
  }

  // The best set logged on an anchor in an earlier week of this split. A split
  // is four weeks, so 28 days back never reaches the last one.
  function best(name, week) {
    var L = window.MC_LOG, top = null, store = read('mc_setlog_v1');
    var slug = name.trim().replace(/\s+/g, '-').toLowerCase(), since = Date.now() - 28 * 864e5;
    if (!L || !L.liftHistory) return null;
    ['pmc-workout', 'cat-pmc'].forEach(function (page) {
      (L.normalizeSessions(L.liftHistory(store, page + '|x-' + slug)) || []).forEach(function (s) {
        var day = Date.parse(String((s && s.d) || '') + 'T12:00:00');
        if (!(day >= since)) return;
        var sets = s.sets || {};
        Object.keys(sets).forEach(function (n) {
          var x = sets[n] || {}, wk = /\|(\d+)/.exec(x.wk || ''), lb = parseFloat(x.w), r = parseInt(x.r, 10);
          if (!wk || +wk[1] >= week || !(lb > 0) || !(r > 0)) return;
          if (!top || lb > top.lb || (lb === top.lb && r > top.r)) top = { lb: lb, r: r, wk: +wk[1] };
        });
      });
    });
    return top;
  }
  function anchorLine(ex, week) {
    if (!on || !ex || !ex.anchor) return '';
    var b = best(ex.name, week);
    return '<div class="pmc-anchor" style="font-size:14px;line-height:1.5;padding:6px 0;' + SOFT + '"><b style="' + INK + '">⚓ Anchor lift</b> · ' +
      (b ? 'best so far ' + b.lb + ' lb × ' + b.r + ' in week ' + b.wk : week === 1 ? 'log it today, beat it for the next 3 weeks' : 'nothing logged in an earlier week yet') + '</div>';
  }

  if (on && D) {
    D.rules.floor = true;
    Object.keys(D.confusionSwaps).forEach(function (k) { delete D.confusionSwaps[k]; });
    Object.keys(ANCHORS).forEach(revise);
    var base = D.getWeekData;
    D.getWeekData = function (workout, week) {
      var d = base(workout, week);
      if (!d) return d;
      var list = finish(d.exercises, workout.id, +week || 1);
      list = level === 'advanced' ? advanced(list) : anchorFirst(list);
      // "12–15 Reps" stays on a lift only while its main sets are 12 to 15 reps.
      list.forEach(function (ex) { sides(ex).forEach(function (x) { x.badges = (x.badges || []).filter(function (b) {
        var r = { 'tb-highrep12': [12, 15], 'tb-highrep20': [20, 30] }[b];
        return !r || (String(x.sets).split(/ drop /)[0].replace(/\d+\s*[×x]\s*/g, '').match(/\d+/g) || []).every(function (n) { return +n >= r[0] && +n <= r[1]; });
      }); }); });
      return { exercises: list, warmup: d.warmup };
    };
    // Core and abs are plain lists.
    if (level === 'advanced') Object.keys(D.splits).forEach(function (id) {
      if (D.splits[id].type === 'blocks') D.splits[id].data.forEach(function (x) { x.sets = oneFewer(x.sets); });
    });
    // The set logger is one of many modules that read history. The page draws
    // before mc-log-read.js is there, so the best line is filled in after.
    var paint = function () {
      var w = window.MC_LOG && document.querySelector('.pmc-chaos'); if (!w) return;
      var data = D.getWeekData(D.splits[w.dataset.id], +w.dataset.w), line = document.querySelector('.pmc-anchor');
      if (line) data.exercises.forEach(function (ex) { sides(ex).forEach(function (x) { if (x.anchor) line.outerHTML = anchorLine(x, +w.dataset.w); }); });
    };
    if (document.addEventListener) document.addEventListener('DOMContentLoaded', paint);
    if (document.addEventListener) document.addEventListener('click', function (e) {
      var b = e.target.closest && e.target.closest('[data-chaos]'); if (!b) return;
      var c = b.closest('.pmc-chaos'), id = c.dataset.id, week = +c.dataset.w;
      setShuffle(id, week, b.dataset.chaos === 'undo' ? 0 : shuffled(id, week) + 1 + Math.floor(Math.random() * 1e6));
      if (typeof window.render === 'function') window.render();
      var next = document.querySelector('.pmc-chaos [data-chaos="deal"]');
      if (next) next.focus({ preventScroll: true });
    });
  }

  window.MC_PMC_REVISION = {
    revised: on, level: level, tag: level === 'advanced' ? ' · Advanced' : '',
    // The pull-up warm-up is max reps in Expert.
    pullups: level === 'advanced' ? ['Easy Pull-Ups', 'stop well short of failure · full hang · no kipping'] : ['Pull-Ups (AMRAP)', 'max reps · full hang · no kipping'],
    warmCard: warmCard, chaosCard: chaosCard, anchorLine: anchorLine, deal: deal, styled: styled, shown: shown,
    weekName: function (week) { var s = styleOn(); return 'Week ' + week + (s ? ' \u00b7 ' + s : ''); }, styleOn: styleOn,
    HEAVY: HEAVY, ARMS: ARMS, ANCHORS: ANCHORS, SWAPS: SWAPS, PICKS: PICKS, LIFT: LIFT
  };
})();
