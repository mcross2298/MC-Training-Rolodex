/* mm-matrix.js: the 3 x 5 grid on The Modality Matrix's program page
   (modality-matrix-revision-roadmap.md). Equipment across, week style down.
   A novice's is 3 x 4: twelve weeks, the same style in each.
   --------------------------------------------------------------------------
   A square is one week. It fills when every day of that week is
   done, reads from mc_program_progress_v1 and writes nothing. Tapping one
   opens that week. Shown in Revised only.

     MC_MM_MATRIX.mount(el) */
(function () {
  'use strict';
  var COLS = [['Dumbbell', 'Build'], ['Barbell', 'Load'], ['Cable', 'Finish']];
  var ROWS = ['Low-rep', 'Pyramid', 'Tempo', 'High-rep', 'Superset'];

  var CSS = '.mmx{margin:16px 0;padding:14px;border:1px solid var(--border);border-radius:var(--r-lg,16px);background:var(--surface)}' +
    '.mmx h2{margin:0;font-size:var(--fs-md,14px);color:var(--text)}.mmx p{margin:4px 0 12px;font-size:var(--fs-sm,13px);color:var(--muted)}' +
    '.mmx-g{display:grid;grid-template-columns:minmax(64px,auto) repeat(3,1fr);gap:8px;align-items:center}' +
    '.mmx-h{font-size:var(--fs-sm,13px);color:var(--text);font-weight:700;text-align:center}.mmx-h small{display:block;font-size:var(--fs-sm,13px);font-weight:500;color:var(--muted)}' +
    '.mmx-r{font-size:var(--fs-sm,13px);color:var(--muted)}' +
    '.mmx-c{display:flex;align-items:center;justify-content:center;min-height:48px;border:1px solid var(--border);border-radius:var(--r-md,12px);' +
    'color:var(--muted);font-size:var(--fs-sm,13px);font-weight:700;text-decoration:none}' +
    '.mmx-c.is-now{border:2px solid var(--accent);color:var(--text)}.mmx-c.is-done{background:var(--accent-dim);border-color:var(--accent);color:var(--text)}' +
    '.mmx-c:active{opacity:.7}.mmx-c:focus-visible{outline:2px solid var(--accent);outline-offset:2px}';

  function program() { var D = window.MC_PM_DATA; return D && D.program && D.program('mm'); }
  function record() {
    var P = window.MC_PROGRAM_PROGRESS, prog = program();
    if (!P || !prog || !prog.schedule) return null;
    return P.get('mm', P.defFromSchedule(prog.schedule));
  }
  // One week: how many of its days are done, out of how many.
  function weekState(rec, week) {
    var days = rec ? window.MC_PROGRAM_PROGRESS.weekFrom(rec, week).filter(function (d) { return !d.rest; }) : [];
    return { done: days.filter(function (d) { return d.complete; }).length, of: days.length };
  }
  function html(rec) {
    var started = rec && rec.startedAt, now = started ? window.MC_PROGRAM_PROGRESS.weekOf(rec, window.MC_PROGRAM_PROGRESS.currentDayFrom(rec)) : 0, full = 0;
    var prog = program(), weeks = prog && prog.schedule ? prog.schedule.weeks : 15, per = weeks / 3;
    var rows = per === 5 ? ROWS : ['Week 1', 'Week 2', 'Week 3', 'Week 4'];
    var cells = rows.map(function (r, i) {
      return '<div class="mmx-r">' + r + '</div>' + COLS.map(function (c, k) {
        var w = k * per + i + 1, s = weekState(rec, w), all = s.of > 0 && s.done === s.of;
        if (all) full++;
        var state = all ? 'done' : s.done ? s.done + ' of ' + s.of + ' days done' : w === now ? 'this week' : 'not started';
        return '<a class="mmx-c' + (all ? ' is-done' : w === now ? ' is-now' : '') + '" href="mm-p' + (k + 1) + '.html?week=' + (i + 1) + '"' +
          ' aria-label="Week ' + w + ', ' + c[0] + ', ' + r + ', ' + state + '">' + (all ? '✓' : s.done ? s.done + '/' + s.of : 'W' + w) + '</a>';
      }).join('');
    }).join('');
    return '<style>' + CSS + '</style><section class="mmx" aria-label="The matrix"><h2>The Matrix</h2>' +
      '<p>' + (started ? full + ' of ' + weeks + ' weeks filled. ' : '') + 'Finish every day of a week to fill its square.</p><div class="mmx-g"><div></div>' +
      COLS.map(function (c) { return '<div class="mmx-h">' + c[0] + '<small>' + c[1] + '</small></div>'; }).join('') + cells + '</div></section>';
  }
  function mount(el) {
    if (!el || (window.MC_PROGRAM_VERSION && !window.MC_PROGRAM_VERSION.isRevised('mm'))) return;
    el.innerHTML = html(record());
  }
  window.MC_MM_MATRIX = { mount: mount, weekState: weekState };
})();
