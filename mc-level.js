/* mc-level.js: which level of a program this account trains (levels-roadmap.md).
   --------------------------------------------------------------------------
   Expert is the program as written and is what everyone gets until they say
   otherwise. Someone who has never trained the program is asked three short
   questions once, on its page. Anyone with a set or workout logged in it is not
   asked. A label on the same page changes the level at any time. The app never
   suggests moving up (owner, 2026-12-27).

     MC_LEVEL.get('mc')                -> 'novice' | 'advanced' | 'expert'
     MC_LEVEL.mount('mc', afterEl)     the questions, or the label
     MC_LEVEL.isNew('mm')              true when the questions would be asked

   Store: mc_program_level_v1 = { mc: 'novice' }, synced per program. mc-pm-data.js
   reads it to give Home a leveled program's own week (ss, mm), or
   its own description (ks). The Mike Cross workout pages read it in mc-engine.js
   and the Kitchen Sink pages in ks-revision.js, which they load instead;
   the Modality Matrix reads it in mm-revision.js,
   Project Muscle Confusion in pmc-revision.js, High-Volume in hv-revision.js and Built to Last
   in btl-data.js. */
(function () {
  'use strict';
  if (window.MC_LEVEL) return;
  var KEY = 'mc_program_level_v1', ORDER = ['novice', 'advanced', 'expert'];
  var NAME = { novice: 'Novice', advanced: 'Advanced', expert: 'Expert' };
  var PROGRAMS = {
    mc: {
      page: /^mc-s\d-/,
      novice: '3 days a week. 14 or 15 sets with machines, dumbbells and cables. Nothing to failure.',
      advanced: 'All five splits with one fewer set on each lift. Only the last failure set of a workout stays.',
      expert: 'The full program: high volume and failure finishers.'
    },
    ss: {
      page: /^cat-strength\b/,
      novice: '3 full-body days a week. 14 sets with machines, dumbbells and cables. Nothing to failure.',
      advanced: 'All five days with one fewer set on each lift, and half the reps on the long finishers.',
      expert: 'The full program: high volume and 50 to 100 rep finishers.',
      // Novice is another week, so the days already ticked would not match it.
      change: 'Moving to or from Novice starts the 6 weeks again. '
    },
    ks: {
      page: /^(kitchen-sink|iron-engine)/,
      novice: '3 days a week for 8 weeks. 14 to 18 sets, one new training style every two weeks. Nothing to failure.',
      advanced: 'All six splits and all ten slots, with one fewer set on each lift. Two all-out sets a workout.',
      expert: 'The full program: 35 sets a workout, plus clusters, drops and finishers to failure.'
    },
    mm: {
      page: /^mm-p\d/,
      novice: '3 full-body days a week for 12 weeks: dumbbells, then barbells, then cables. 16 sets. Nothing to failure.',
      advanced: 'All 15 weeks and all ten lifts, with one fewer set on each. Two all-out sets a workout.',
      expert: 'The full program: 38 sets a workout, plus burnouts, clusters, drops and finishers to failure.',
      change: 'Moving to or from Novice starts the program again at week 1. '
    },
    // No novice: a beginner is pointed to Mike Cross, whose Novice teaches the lifts.
    pmc: {
      page: /^(cat-)?pmc\b/,
      advanced: 'All seven splits and every lift, with one fewer set on each. Two all-out sets a workout at most.',
      expert: 'The full program: about 30 to 35 sets a workout, with drop sets, max reps and sets to failure.'
    },
    hv: {
      page: /^hv-block\b/,
      advanced: 'All four weeks and every lift, with one fewer set on each. One drop set and one cluster set a workout.',
      expert: 'The full program: 27 to 40 sets a workout with short rest, plus drop sets and clusters.'
    },
    btl: {
      page: /^btl-block\b/,
      advanced: 'All eight weeks and every lift, with one fewer set on each. The two tests are the same.',
      expert: 'The full program: 30 sets a workout, heavy work on two lifts and one drop set.'
    }
  };
  // Each answer is worth a level; the lowest of the three is the level.
  var ASK = [
    ['How long have you lifted weights regularly?', 'Less than 6 months', '6 months to 3 years', 'More than 3 years'],
    ['What can you do with good form, without a coach?', 'Machines and light dumbbells', 'Barbell squats, benches and rows', 'All of that, and safe sets to failure'],
    ['How many days can you lift in most weeks?', '3 or fewer', '4', '5 or more']
  ];

  function read(key) {
    try { var v = JSON.parse(localStorage.getItem(key) || '{}'); return v && typeof v === 'object' ? v : {}; }
    catch (e) { return {}; }
  }
  // The owner's Original has one level: the program as first written.
  function applies(prog) { return !!PROGRAMS[prog] && (!window.MC_PROGRAM_VERSION || MC_PROGRAM_VERSION.isRevised(prog)); }
  function levels(prog) { return ORDER.filter(function (l) { return PROGRAMS[prog][l]; }); }
  function chosen(prog) { var v = read(KEY)[prog]; return levels(prog).indexOf(v) >= 0 ? v : ''; }
  function get(prog) { return applies(prog) && chosen(prog) || 'expert'; }
  function trained(prog) {
    var page = PROGRAMS[prog].page;
    if (Object.keys(read('mc_setlog_v1')).some(function (k) { return page.test(k); })) return true;
    var all = window.MC_LOG && MC_LOG.readAllWorkouts ? MC_LOG.readAllWorkouts() : [];
    return (Array.isArray(all) ? all : []).some(function (w) { return w && page.test(String(w.pageId || w.page || w.href || '')); });
  }
  function set(prog, level) {
    var all = read(KEY); if (Array.isArray(all)) all = {};
    all[prog] = level;
    var json = JSON.stringify(all);
    if (window.MC_LOG && MC_LOG.writeStore) MC_LOG.writeStore(KEY, json);
    else try { localStorage.setItem(KEY, json); } catch (e) {}
  }
  function save(prog, level) {
    var was = get(prog); set(prog, level);
    var P = window.MC_PROGRAM_PROGRESS, D = window.MC_PM_DATA;
    if (PROGRAMS[prog].change && (was === 'novice') !== (level === 'novice') && P && D && read('mc_program_progress_v1')[prog])
      P.restart(prog, P.defFromSchedule(D.program(prog).schedule));
    // The workout in the address belongs to the level just left.
    if (PROGRAMS[prog].change && location.search) location.replace(location.pathname);
    else location.reload();
  }

  var CSS =
    '.mclv{width:calc(100% - 32px);max-width:680px;margin:16px auto;padding:16px;box-sizing:border-box;border:1px solid var(--border-dim,var(--border));border-radius:var(--r-md,12px);color:var(--text);}' +
    '.page-wrap .mclv{width:100%;}' +
    '.mclv-row{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:4px 4px 4px 16px;}' +
    '.mclv h2{margin:0;font-size:var(--fs-lg);font-weight:700;color:var(--text);}' +
    '.mclv p{margin:6px 0 12px;font-size:var(--fs-md);line-height:1.5;color:var(--text);}' +
    '.mclv-b{display:block;width:100%;min-height:48px;margin-top:8px;padding:10px 14px;box-sizing:border-box;border:1px solid var(--ink-6,var(--muted));border-radius:10px;background:transparent;color:var(--text);font:inherit;font-size:var(--fs-lg);font-weight:600;line-height:1.4;text-align:left;text-decoration:none;cursor:pointer;}' +
    '.mclv-b span{display:block;font-size:var(--fs-md);font-weight:400;}' +
    '.mclv-b[aria-pressed="true"]{border:2px solid var(--accent);font-weight:700;}' +
    '.mclv-t{min-height:48px;min-width:48px;padding:0 12px;border:0;background:transparent;color:var(--text);font:inherit;font-size:var(--fs-md);font-weight:700;text-decoration:underline;text-underline-offset:3px;cursor:pointer;}' +
    '.mclv button:focus-visible,.mclv a:focus-visible{outline:2px solid var(--accent);outline-offset:2px;}';

  // Shared with the style row, which also stands on pages with no level row.
  function look() {
    if (document.getElementById('mclvCss')) return;
    var st = document.createElement('style'); st.id = 'mclvCss'; st.textContent = CSS; document.head.appendChild(st);
  }

  function mount(prog, after) {
    if (!after || !applies(prog) || document.getElementById('mcLevel')) return;
    look();
    var box = document.createElement('section'), answers = [];
    box.id = 'mcLevel'; box.setAttribute('aria-label', 'Your level');
    after.after(box);

    function paint(html, row, move) {
      box.className = 'mclv' + (row ? ' mclv-row' : '');
      box.innerHTML = html;
      if (move) { var h = box.querySelector('h2'); if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }); box.scrollIntoView({ block: 'nearest' }); } }
    }
    function label(move) { paint('<h2>Level: ' + NAME[get(prog)] + '</h2><button type="button" class="mclv-t" data-lv="pick" aria-label="Change your level">Change</button>', true, move); }
    function ask(move) {
      var q = ASK[answers.length];
      paint('<h2>' + q[0] + '</h2><p>Question ' + (answers.length + 1) + ' of ' + ASK.length + ', to set your level. You can change it any time.</p>' +
        q.slice(1).map(function (t, i) { return '<button type="button" class="mclv-b" data-ans="' + i + '">' + t + '</button>'; }).join('') +
        '<button type="button" class="mclv-t" data-lv="skip">Skip, use the full program</button>', false, move);
    }
    var CARE = 'Talk to a doctor first if you have a health condition, are pregnant, or are coming back from an injury or surgery.</p>';
    function suggest() {
      var low = ORDER[Math.min.apply(null, answers)];
      if (low !== 'novice' || PROGRAMS[prog].novice) return pick(low);
      // Few days a week does not make someone a beginner.
      if (Math.min(answers[0], answers[1]) > 0) return pick('advanced');
      paint('<h2>This one is not built for beginners</h2><p>Mike Cross has a Novice version that teaches the main lifts first. ' + CARE +
        '<a class="mclv-b" href="cat-mc.html">Open Mike Cross</a>' +
        '<button type="button" class="mclv-b" data-set="advanced">Use Advanced here<span>' + PROGRAMS[prog].advanced + '</span></button>', false, true);
    }
    function pick(best) {
      var on = best || get(prog);
      paint('<h2>' + (best ? 'We suggest ' + NAME[best] : 'Choose your level') + '</h2><p>' +
        (best ? 'Tap a level to start. ' : 'The sets you logged stay as they are. ' + (PROGRAMS[prog].change || '')) +
        CARE +
        levels(prog).map(function (l) {
          return '<button type="button" class="mclv-b" data-set="' + l + '" aria-pressed="' + (l === on) + '">' + NAME[l] + '<span>' + PROGRAMS[prog][l] + '</span></button>';
        }).join('') +
        (best ? '' : '<button type="button" class="mclv-t" data-lv="ask">Help me choose</button><button type="button" class="mclv-t" data-lv="label">Cancel</button>'), false, true);
    }

    box.addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      var lv = b.getAttribute('data-lv'), a = b.getAttribute('data-ans'), s = b.getAttribute('data-set');
      if (s) return save(prog, s);
      if (a !== null) { answers.push(+a); return answers.length < ASK.length ? ask(true) : suggest(); }
      if (lv === 'skip') { if (!chosen(prog)) set(prog, 'expert'); label(true); document.dispatchEvent(new Event('mc:level-chosen')); }
      if (lv === 'pick') pick();
      if (lv === 'ask') { answers = []; ask(true); }
      if (lv === 'label') label(true);
    });
    if (chosen(prog) || trained(prog)) label(); else ask();
  }

  function isNew(prog) { return applies(prog) && !chosen(prog) && !trained(prog); }

  window.MC_LEVEL = { get: get, mount: mount, look: look, isNew: isNew };
})();
