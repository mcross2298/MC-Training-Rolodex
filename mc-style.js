/* mc-style.js: how a flagship program's sets are done (training-styles-roadmap.md).
   --------------------------------------------------------------------------
   "As written" is the program and is what everyone gets until they pick something else.
   A style changes the reps, tempo or rest of normal sets on the way to the screen. The
   program's own data is never edited, so As written always comes back exactly.

     MC_STYLE.get('mc', '2')           the style of a program, or of one of its splits
     MC_STYLE.day(groups, 'low')       one day's groups in that style (a copy)
     MC_STYLE.use('mc', '2', page, week, part)  what a workout page trains now; sets MC_STYLE.on.
                                       `part` is the workout, on a page that holds several
     MC_STYLE.mount('mc', afterEl, '2')   the row under the level

   A workout under way keeps the style it began with: each set is saved with its style
   (`st`, absent for As written), and use() reads today's sets before the choice.

   Store: mc_program_style_v1 = { mc: 'pyramid', 'mc/2': 'tempo' }, synced per program and
   split. '' on a split means the same as the program. Anything unreadable is As written. */
(function (root) {
  'use strict';
  if (root.MC_STYLE) return;
  var KEY = 'mc_program_style_v1', ORDER = ['written', 'low', 'pyramid', 'tempo', 'volume', 'highreps', 'heavylight'];
  var NAME = { written: 'As written', low: 'Low reps', pyramid: 'Pyramid', tempo: 'Tempo', volume: 'High volume', highreps: 'High reps', heavylight: 'Heavy & light' };
  var WHAT = {
    written: 'The program exactly as it was made.',
    low: 'Big lifts in sets of 5 with 2 minutes rest. Small lifts in sets of 8.',
    pyramid: 'Add weight and do fewer reps each set, like 12, 10, 8, 6.',
    tempo: 'Slower reps with less weight: 3 seconds down, or a 2 second pause at the bottom.',
    volume: 'One more set on as many lifts as fit in 90 minutes.',
    highreps: 'Lighter weights. Big lifts in sets of 15, small lifts in sets of 20. Deadlifts stay as written.',
    heavylight: 'Big lifts heavy, in sets of 5. Small lifts light, in sets of 12 to 15.'
  };
  // The programs that offer styles. `split` names a part that can choose its own.
  // `note` is what this program keeps as written on top of the shared rules.
  var PROGRAMS = {
    mc: { split: 'Split', splits: 5 },
    ss: { note: 'Your main lifts stay as written too, so you can keep beating them. High volume leaves week 6, the easy week, alone.' },
    // Every working lift here is a pyramid already, so that style would change nothing.
    ks: { split: 'Split', splits: 6, without: 'pyramid', note: 'Pyramid is not listed: these lifts are pyramids already.' },
    pmc: { split: 'Split', splits: 6, note: 'Your anchor lift stays as written too, so you can keep beating it. So do Split 7\u2019s giant sets and the core workouts. The Chaos card is off while a style is on.' },
    hv: { note: 'The circuits stay as written too. This program is built on high reps and short rests, so Low reps works against its goal.' },
    mm: { split: 'Phase', splits: 3, note: 'Supersets with all-out rounds and the finisher stay as written too. With a style on, the other lifts keep it every week instead of changing by the week.' },
    btl: { note: 'Your four main lifts, the tests and all of week 8 stay as written too. High volume leaves week 7, the easy week, alone. As written gives the fairest test in week 8.' }
  };

  // ---- the choice ----------------------------------------------------------
  function read(key) {
    try { var v = JSON.parse(localStorage.getItem(key) || '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; }
    catch (e) { return {}; }
  }
  function known(v) { return ORDER.indexOf(v) >= 0 ? v : ''; }
  function saved(prog, key) { var v = known(read(KEY)[key]); return v === PROGRAMS[prog].without ? '' : v; }
  function own(prog, split) { return split ? saved(prog, prog + '/' + split) : ''; }
  function get(prog, split) { return PROGRAMS[prog] && (own(prog, split) || saved(prog, prog)) || 'written'; }

  // ---- the workout under way -----------------------------------------------
  function dayKey(d) { return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  // The style of the newest set logged on this page and week today that no finished
  // workout holds, or '' with none: once a workout is finished, the next one is free.
  // Before 6am, last night's workout counts for 3 hours, as in MC_LOG.sessionDay().
  function begun(page, week, part) {
    var now = new Date(), today = dayKey(now), last = 0, st = '', all = read('mc_setlog_v1'), done = null;
    var night = now.getHours() < 6 ? dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 12)) : '';
    Object.keys(all).forEach(function (k) {
      if (k.indexOf(page + '|') !== 0 || !Array.isArray(all[k])) return;
      all[k].forEach(function (s) {
        if (!s || !s.sets || (s.d !== today && s.d !== night)) return;
        Object.keys(s.sets).forEach(function (n) {
          var e = s.sets[n], at = e && (e.t || s.ts) || 1;
          if (!e || at < last || (s.d === night && now - at > 3 * 3600 * 1000)) return;
          var tag = String(e.wk || '').split('|').pop(), w = parseInt(tag.replace(/^w/, ''), 10), p = /~(?!r\d+$)([^~]+)/.exec(tag);
          if (week && w && w !== +week || part && p && p[1] !== part) return;
          done = done || finished(page);
          if (done[k.split('|')[1] + '|' + n] >= at) return;
          last = at; st = known(e.st) || 'written';
        });
      });
    });
    return st;
  }
  // Sets a finished workout holds, by lift and set, as in MC_LOG.bankedTest(). Read
  // here because a page draws its workout before mc-log-read.js has loaded.
  function finished(page) {
    var by = {}, log = [];
    try { log = JSON.parse(localStorage.getItem('mc_workout_log_v1') || '[]'); } catch (e) {}
    (Array.isArray(log) ? log : []).slice(0, 30).forEach(function (w) {
      if (!w || String(w.pageId || '').replace(/\.html$/, '') !== page) return;
      var at = Date.parse(w.endedAt || w.date) || 0;
      (Array.isArray(w.sets) ? w.sets : []).forEach(function (s) {
        if (s && s.key) by[s.key + '|' + (s.slot || s.setNum)] = Math.max(at, by[s.key + '|' + (s.slot || s.setNum)] || 0);
      });
    });
    return by;
  }
  function use(prog, split, page, week, part) { return (API.on = PROGRAMS[prog] && begun(page, week, part) || get(prog, split)); }

  // ---- the lifts -----------------------------------------------------------
  // Small: one joint, or a hinge that loads the low back at arm's length.
  function small(n) {
    return /\blateral(?! lunge)|raise|fl(y|ies|yes)\b|flye|crossover|pec+k? deck|curl|tricep(?! or close)|skull|kickback|pushdown|extension|calf|calves|shrug|face pull|adduct|abduct|pullover|straight.?arm|upright row|pull-through|wrist|rear delt|twist|crunch|good morning|french press|crunch/i.test(n);
  }
  // Work no style touches: drops, clusters, failure, warm-ups, tests, bodyweight and
  // explosive lifts, anything counted another way, and what its program marks `keep`.
  function kept(l) {
    var s = String(l.sets);
    return l.keep || !reps(s) || /amrap|fail|max|drop|cluster|→|\+|ladder|sec|\(|each|\//i.test(s) || /^\s*1\s*[x×]/.test(s) ||
      /back-off|\(test\)|\(light\)|21s|15s|1½|explosive|jump|push-?ups?|pull-?ups?\b|\bchin-?ups?\b|\bdips\b|plank|body-?weight|\bBW\b|warm|clean|push press|swing|snatch|throw|woodchop|rotation|in & outs|heels to heaven|step-?up|amrap| \+ /i.test(l.name);
  }
  // High reps leaves every deadlift alone: tired reps there land on the low back (owner).
  function stays(l, style) { return kept(l) || style === 'highreps' && /deadlift|\bRDLs?\b/i.test(l.name); }
  // [12, 10, 8, 8] for "12,10,8,8", [5, 5, 5, 5, 5] for "5x5"; null for anything else.
  function reps(sets) {
    var s = String(sets), m = /^\s*(\d+)\s*[x×]\s*(\d+)(?:[–-](\d+))?(?!\d*[-–]?\d*\s*sec)/.exec(s), a = [], i;
    if (m) { for (i = 0; i < +m[1]; i++) a.push(+(m[3] || m[2])); return a; }
    return /^[\d,\s]+$/.test(s) && s.indexOf(',') > 0 ? s.match(/\d+/g).map(Number) : null;
  }
  function flat(r) { return r.every(function (x) { return x === r[0]; }); }
  function write(r) { return flat(r) ? r.length + 'x' + r[0] : r.join(','); }
  function top(r) { return Math.max.apply(null, r); }
  function fill(n, x) { var a = []; while (a.length < n) a.push(x); return a; }

  var LOW = { big: { 2: [5, 5], 3: [6, 5, 4], 4: [6, 5, 4, 4], 5: [6, 5, 5, 4, 4], 6: [6, 6, 5, 5, 4, 4] },
    small: { 2: [8, 8], 3: [10, 8, 8], 4: [10, 10, 8, 8], 5: [12, 10, 10, 8, 8], 6: [12, 10, 10, 8, 8, 8] } };
  // The pyramid for a straight set, by the reps it asks for.
  var PYRAMID = [[6, { 2: [6, 4], 3: [8, 6, 4], 4: [8, 6, 4, 4], 5: [8, 6, 5, 4, 4], 6: [8, 6, 6, 4, 4, 4] }],
    [10, { 2: [10, 8], 3: [12, 10, 8], 4: [12, 10, 8, 6], 5: [12, 10, 8, 8, 6], 6: [12, 12, 10, 8, 8, 6] }],
    [12, { 2: [12, 10], 3: [15, 12, 10], 4: [15, 12, 10, 8], 5: [15, 12, 10, 10, 8], 6: [15, 12, 12, 10, 10, 8] }],
    [17, { 2: [15, 12], 3: [20, 15, 12], 4: [20, 15, 12, 10], 5: [20, 15, 15, 12, 10] }],
    [99, { 2: [20, 15], 3: [25, 20, 15], 4: [25, 20, 15, 15], 5: [25, 20, 20, 15, 15] }]];
  // New reps for one lift, or null to leave it.
  var REPS = {
    low: function (r, sm) {
      if (flat(r)) return r[0] <= (sm ? 8 : 6) ? null : fill(r.length, sm ? 8 : 5);
      var t = (sm ? LOW.small : LOW.big)[r.length]; if (!t) return null;
      if (r[0] < r[r.length - 1]) t = t.slice().reverse();
      return r.map(function (x, i) { return Math.min(x, t[i]); });
    },
    pyramid: function (r, sm) {
      if (!flat(r)) return null;
      var t = PYRAMID.filter(function (p) { return r[0] <= p[0]; })[0][1][r.length];
      return t ? t.map(function (x) { return sm ? Math.max(Math.min(8, r[0]), x) : x; }) : null;
    },
    highreps: function (r, sm) { var n = sm ? 20 : 15; return Math.min.apply(null, r) >= n ? null : fill(r.length, n); },
    heavylight: function (r, sm) {
      if (sm) return Math.min.apply(null, r) >= 12 ? null : fill(r.length, 15);
      return top(r) <= 6 ? null : fill(r.length, 5);
    }
  };

  // ---- time ----------------------------------------------------------------
  // The estimate tools/test-level-rules.js holds the programs to: 7 minutes of warm-up,
  // 2 to set up each lift or group, 3 seconds a rep unless a tempo says otherwise.
  function secs(rest) { return (parseInt(rest, 10) || 0) * (/min/.test(rest) ? 60 : 1); }
  function work(l) {
    var s = String(l.sets), t = /@ (\d)-(\d)-(\d)/.exec(s), per = t ? +t[1] + +t[2] + +t[3] : 3, each = /each/.test(s) ? 2 : 1;
    // "15, 12 → 3×10" and "12, 10, 8 → AMRAP, AMRAP": extra rows 15 seconds apart.
    var tail = /\s→\s*(.*)$/.exec(s), rep = tail && /^(\d+)\s*[x×]\s*(\d+)/.exec(tail[1]), more = !tail ? [] : rep ? fill(+rep[1], +rep[2]) : tail[1].split(',').map(function (x) { return parseInt(x, 10) || 12; });
    if (tail) s = s.slice(0, tail.index);
    // "4×6, + Cluster 6/6/6" and "4×8, 2× Drop AMRAP" and "4×12, + 2×AMRAP": extra rows.
    var add = /,\s*\+\s*Cluster\s+([\d\/]+)|,\s*(\d+)×\s*Drop AMRAP|,\s*\+\s*(\d+)×AMRAP/i.exec(s);
    if (add) { more = add[1] ? add[1].split('/').map(Number) : add[2] ? fill(+add[2], 12) : fill(+add[3], 15); s = s.slice(0, add.index); }
    var core = s.replace(/ @ [\d-]+/, ''), drop = /\bdrop\b\s*(\d+)?/i.exec(core), list = core.replace(/\s*\bdrop\b.*$/i, '');
    var m = /^\s*(\d+)\s*[x×]\s*(\d+)?/.exec(list), up = /(\d+)\D*$/.exec(s);
    if (/ladder/.test(s) && up) return { n: 1, secs: up[1] * (+up[1] + 1) / 2 * per };
    if (!/\d/.test(list)) list = '3 sets';                         // a bare AMRAP is logged as 3
    list = list.replace(/^\s*AMRAP\s*[x×]\s*(\d+)\s*$/i, '$1 sets');
    m = m || /^\s*(\d+)\s*sets?\b/.exec(list);
    var r = m ? fill(+m[1], +m[2] || 15) : list.split(',').map(function (x) { return parseInt(x, 10) || 15; });
    var total = r.reduce(function (a, x) { return a + x * (/sec/.test(s) ? 1 : per) * each; }, 0);
    return { n: r.length, secs: more.reduce(function (a, x) { return a + 15 + x * 3 * each; }, total) + (drop ? 15 + (+drop[1] || 12) * 3 * each : 0) };
  }
  function minutes(groups) {
    return groups.reduce(function (t, g) {
      var w = g.lifts.map(work), n = Math.max.apply(null, w.map(function (x) { return x.n; }));
      return t + 120 + (n - 1) * secs(g.rest) + n * (g.lifts.length - 1) * 10 + w.reduce(function (a, x) { return a + x.secs; }, 0);
    }, 420) / 60;
  }
  var LIMIT = 89;                                         // 90 is the owner's; one minute spare

  // ---- labels --------------------------------------------------------------
  // A note that names a rep target, a load or a speed the style changed is taken off.
  var ABOUT_REPS = /\d reps\b|(low|high)[ -]?reps?\b|pyramid|high sets|high volume|\bheav(y|ier|iest)\b|\blight(er|est)?\b|moderate weight|increase weight|pump|burnout|endurance|beat week/i;
  var ABOUT_SPEED = /\d sec(?! rest)|slow|explosive|pause|controlled|control the|tempo|eccentric|negative|continuous|constant tension|\d:\d:\d/i;
  function trimNote(note, re) {
    var out = String(note || '').split(' · ').filter(function (t) { return t && !re.test(t); }).join(' · ');
    return re === ABOUT_REPS ? out.replace(/\d+(?:[–-]\d+)? per (leg|arm)/g, 'per $1') : out;
  }
  function badge(b, r) {
    var out = (b || []).filter(function (x) { return !/^tb-(lowrep|midset|highrep(12|20)?|pyramid|highset)$/.test(x); });
    out.push(!flat(r) ? 'tb-pyramid' : r[0] <= 6 ? 'tb-lowrep' : r[0] >= 15 ? 'tb-highrep' : 'tb-midset');
    return out;
  }

  // ---- tempo ---------------------------------------------------------------
  // Down, pause at the bottom, up. A pause where the stretch or the bottom is the hard
  // part, a slow way down elsewhere, and up to two small lifts with both.
  var TEMPO = { down: ['3-0-1', '3 sec down'], pause: ['1-2-1', '2 sec pause at the bottom'], both: ['3-2-1', '3 sec down, 2 sec pause at the bottom'] };
  function slow(l) { return l.tempo || /\d[-:]\d[-:]\d|tempo|negative|sec (down|lower|pause)|slow|hold the stretch/i.test(l.sets + ' ' + (l.note || '') + ' ' + l.name); }
  function tempo(list) {
    var can = list.filter(function (l) { return !kept(l) && !slow(l); });
    var both = can.filter(function (l) { return small(l.name) && !/barbell|\bBB\b|smith|squat|deadlift|RDL/i.test(l.name) && top(reps(l.sets)) <= 15; }).slice(-2);
    can.forEach(function (l) {
      var t = TEMPO[both.indexOf(l) >= 0 ? 'both' : /squat|leg press|lunge|fl(y|ies|yes)\b|flye|crossover|pec+k? deck|calf|calves|chest press/i.test(l.name) ? 'pause' : 'down'];
      l.sets += ' @ ' + t[0];
      var pair = /^⚡[^·]*(?= · )/.exec(l.note || '');           // "Superset 1 A" stays first
      l.note = [pair && pair[0], t[1], trimNote(pair ? l.note.slice(pair[0].length) : l.note, ABOUT_SPEED)].filter(Boolean).join(' · ');
      l.b = (l.b || []).concat('tb-tempo');
    });
  }

  // groups: [{ rest, lifts: [{ name, sets, note, b }] }], a group being what is done before
  // resting. Returns new groups; other fields ride along.
  function copy(o) { var c = {}, k; for (k in o) c[k] = o[k]; return c; }
  function day(groups, style) {
    if (!known(style) || style === 'written') return groups;
    var out = groups.map(function (g) { var c = copy(g); c.lifts = g.lifts.map(copy); return c; });
    var list = [].concat.apply([], out.map(function (g) { return g.lifts; })), was = [].concat.apply([], groups.map(function (g) { return g.lifts; }));
    changed = {};
    if (style === 'volume') return mark(volume(out), was);
    if (style === 'tempo') tempo(list);
    else list.forEach(function (l) {
      if (stays(l, style)) return;
      var r = REPS[style](reps(l.sets), small(l.name));
      if (!r || write(r) === write(reps(l.sets))) return;
      // A lift that already has a speed keeps it: only the reps change.
      l.sets = write(r) + (/ @ [\d-]+/.exec(l.sets) || [''])[0]; l.note = trimNote(l.note, ABOUT_REPS); l.b = badge(l.b, r); l.heavy = !small(l.name) && top(r) <= 6;
    });
    out.forEach(function (g) {
      if (g.lifts.some(function (l) { return l.heavy; }) && secs(g.rest) < 120) g.rest = '120 sec';
      if (style === 'highreps' && secs(g.rest) > 90 && !g.lifts.some(function (l) { return stays(l, style); })) g.rest = '90 sec';
    });
    // Too long: shorter rests on small lifts, then the last lifts as written, until it fits.
    var i, j, all = list.length;
    for (i = out.length - 1; i >= 0 && minutes(out) > LIMIT; i--)
      if (secs(out[i].rest) > 60 && out[i].lifts.every(function (l) { return small(l.name); })) out[i].rest = '60 sec';
    for (i = out.length - 1; i >= 0 && minutes(out) > LIMIT; i--)
      for (j = out[i].lifts.length - 1; j >= 0; j--) out[i].lifts[j] = copy(was[--all]);
    list.forEach(function (l) { delete l.heavy; });
    return mark(out, was);
  }
  // Each style has its own weights, but a lift it leaves as written is the same lift
  // either way. forLift() is the style a set counts under: '' for as written.
  var changed = {};
  function slug(n) { return String(n || '').trim().replace(/\s+/g, '-').toLowerCase(); }
  function mark(out, was) {
    var i = 0;
    out.forEach(function (g) { g.lifts.forEach(function (l) { var k = slug(l.name); changed[k] = changed[k] || String(l.sets) !== String(was[i].sets); i++; }); });
    return out;
  }
  function forLift(exId) { return API.on === 'written' || changed[String(exId).replace(/^x-/, '')] === false ? '' : API.on; }
  // One more set, whole groups at a time and small lifts first, while it fits.
  function volume(out) {
    var small1st = out.slice().sort(function (a, b) { return small(b.lifts[0].name) - small(a.lifts[0].name); });
    small1st.forEach(function (g) {
      if (g.lifts.some(function (l) { return kept(l) || /\b[2-9] sets\b|every 2|\d (close|high)/.test(l.name + ' ' + l.note); })) return;
      var old = g.lifts.map(function (l) { return l.sets; });
      g.lifts.forEach(function (l) { var r = reps(l.sets), s = String(l.sets); l.sets = flat(r) ? s.replace(/\d+/, r.length + 1) : write(r.concat(r[r.length - 1])); });
      if (minutes(out) > LIMIT) g.lifts.forEach(function (l, i) { l.sets = old[i]; });
    });
    return out;
  }

  // ---- the row -------------------------------------------------------------
  function esc(s) { return s.replace('&', '&amp;'); }
  function save(key, style) {
    var all = read(KEY); all[key] = style;
    var json = JSON.stringify(all);
    if (root.MC_LOG && MC_LOG.writeStore) MC_LOG.writeStore(KEY, json);
    else try { localStorage.setItem(KEY, json); } catch (e) {}
    location.reload();
  }
  // Under the level row, whose look it shares. Advanced and Expert only; the owner's
  // Original has neither row.
  function mount(prog, after, split) {
    var L = root.MC_LEVEL, P = PROGRAMS[prog];
    if (!after || !P || !L || document.getElementById('mcStyle')) return;
    if (L.isNew(prog)) return void document.addEventListener('mc:level-chosen', function () { mount(prog, after, split); }, { once: true });
    if (L.get(prog) === 'novice') return;
    var box = document.createElement('section'), key = split ? prog + '/' + split : prog;
    if (L.look) L.look();
    box.id = 'mcStyle'; box.setAttribute('aria-label', 'Your training style');
    after.after(box);
    function btn(v, name, what, on) { return '<button type="button" class="mclv-b" data-style="' + v + '" aria-pressed="' + on + '">' + name + '<span>' + what + '</span></button>'; }
    function label(move) {
      box.className = 'mclv mclv-row';
      box.innerHTML = '<h2>Style: ' + esc(NAME[get(prog, split)]) + '</h2><button type="button" class="mclv-t" data-style-pick aria-label="Change your training style">Change</button>';
      if (move) focus();
    }
    function focus() { var h = box.querySelector('h2'); h.tabIndex = -1; h.focus({ preventScroll: true });
      // Clear of the week tabs, which stay at the top of the screen.
      var bar = 0, at = box.getBoundingClientRect();
      document.querySelectorAll('.week-tabs,.topbar,.week-bar,.week-tab-bar,.tabs-bar,.week-selector').forEach(function (x) { if (/sticky|fixed/.test(getComputedStyle(x).position)) bar = Math.max(bar, x.offsetHeight); });
      if (at.top < bar + 8 || at.bottom > innerHeight) window.scrollBy(0, at.top - bar - 8);
    }
    function pick() {
      var mine = own(prog, split), apart = [], i, on = split ? mine : get(prog);
      if (!split) for (i = 1; i <= P.splits; i++) if (own(prog, i) && own(prog, i) !== get(prog)) apart.push(P.split + ' ' + i + ' has its own style: ' + esc(NAME[own(prog, i)]) + '.');
      box.className = 'mclv';
      box.innerHTML = '<h2>' + (split ? 'Style for ' + P.split + ' ' + split : 'Choose your style') + '</h2>' +
        '<p>Same lifts, same order. Drop sets, clusters and sets to failure stay as written. A workout you have started finishes the way it began. ' +
        'Each style remembers its own weights.' + (P.note ? ' ' + P.note : '') + (split || !P.splits ? '' : ' A ' + P.split.toLowerCase() + ' can have its own style, on its page. ' + apart.join(' ')) + '</p>' +
        (split ? btn('', 'Same as the program', esc(NAME[get(prog)]) + ' right now.', !mine) : '') +
        ORDER.filter(function (s) { return s !== P.without; }).map(function (s) { return btn(s, esc(NAME[s]), WHAT[s], s === on); }).join('') +
        '<button type="button" class="mclv-t" data-style-cancel>Cancel</button>';
      focus();
    }
    box.addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      if (b.hasAttribute('data-style-pick')) pick();
      else if (b.hasAttribute('data-style-cancel')) label(true);
      else save(key, b.getAttribute('data-style'));
    });
    label();
  }

  var API = { get: get, use: use, day: day, mount: mount, forLift: forLift, minutes: minutes, NAME: NAME, ORDER: ORDER, PROGRAMS: PROGRAMS, on: 'written' };
  root.MC_STYLE = API;
})(typeof window !== 'undefined' ? window : globalThis);
