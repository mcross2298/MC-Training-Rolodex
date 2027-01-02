/* ==========================================================================
   mc-track.js — the block track: one segment per week of a program
   --------------------------------------------------------------------------
   Beyond the fixes D3 (home-finish-roadmap.md). Home's day card and Session
   Complete both show where you are in the block, and this is the only
   renderer of it, so the two cannot drift. It reads what it is given and
   stores nothing.

   window.MC_TRACK:
     html({ weeks, week, phases, deload, label }) -> markup
       weeks   number of weeks in the block
       week    the current week (1-based); earlier weeks are drawn done
       phases  optional list of phase lengths in weeks, e.g. [5, 5, 5]; each
               later phase is drawn a step darker
       deload  optional list of deload week numbers, drawn with a dashed edge
     fromRecord(rec, P) -> the options above, from an MC_PROGRAM_PROGRESS
               record (P is window.MC_PROGRAM_PROGRESS)
     fromStore(progId, week) -> options from the saved record alone, for
               pages that do not load mc-program-progress.js
   ========================================================================== */
(function () {
  'use strict';
  if (window.MC_TRACK) return;

  var KEY = 'mc_program_progress_v1';

  function css() {
    if (document.getElementById('mcTrackCss')) return;
    var st = document.createElement('style');
    st.id = 'mcTrackCss';
    st.textContent =
      '.mct{display:flex;gap:3px;align-items:center;margin:0;padding:3px 3px;}' +
      '.mct i{flex:1 1 0;min-width:4px;height:7px;border-radius:4px;background:rgba(212,175,55,0.24);}' +
      '.mct i[data-ph="1"]{background:rgba(255,255,255,0.14);}' +
      '.mct i[data-ph="2"],.mct i[data-ph="3"]{background:rgba(255,255,255,0.08);}' +
      '.mct i.is-deload{background:transparent;box-shadow:inset 0 0 0 1px rgba(255,255,255,0.28);}' +
      '.mct i.is-done{background:#d4af37;box-shadow:none;}' +
      '.mct i.is-now{background:#f5d76e;box-shadow:0 0 0 2px #0a0a0a,0 0 0 3px #d4af37;}' +
      'html[data-theme="light"] .mct i{background:rgba(122,90,18,0.22);}' +
      'html[data-theme="light"] .mct i[data-ph="1"]{background:rgba(28,26,23,0.14);}' +
      'html[data-theme="light"] .mct i[data-ph="2"],html[data-theme="light"] .mct i[data-ph="3"]{background:rgba(28,26,23,0.08);}' +
      'html[data-theme="light"] .mct i.is-deload{background:transparent;box-shadow:inset 0 0 0 1px rgba(28,26,23,0.3);}' +
      'html[data-theme="light"] .mct i.is-done{background:#7a5a12;}' +
      'html[data-theme="light"] .mct i.is-now{background:#d4af37;box-shadow:0 0 0 2px #fffdf9,0 0 0 3px #7a5a12;}';
    document.head.appendChild(st);
  }

  function intOr(v, d) { var n = parseInt(v, 10); return isFinite(n) ? n : d; }

  function html(o) {
    o = o || {};
    var weeks = Math.max(0, Math.min(intOr(o.weeks, 0), 52));
    if (weeks < 2) return '';
    var week = Math.max(1, Math.min(intOr(o.week, 1), weeks));
    var phases = (o.phases || []).map(function (n) { return intOr(n, 0); }).filter(function (n) { return n > 0; });
    var deload = o.deload || [];
    css();
    var bounds = [], acc = 0;
    phases.forEach(function (n) { acc += n; bounds.push(acc); });
    var segs = '';
    for (var w = 1; w <= weeks; w++) {
      var ph = 0;
      while (ph < bounds.length && w > bounds[ph]) ph++;
      if (ph >= bounds.length) ph = bounds.length ? bounds.length - 1 : 0;
      var cls = w < week ? 'is-done' : w === week ? 'is-now' : '';
      if (deload.indexOf(w) >= 0) cls += (cls ? ' ' : '') + 'is-deload';
      segs += '<i' + (cls ? ' class="' + cls + '"' : '') + ' data-ph="' + Math.min(ph, 3) + '"></i>';
    }
    var label = o.label || ('Week ' + week + ' of ' + weeks);
    return '<div class="mct" role="img" aria-label="' + String(label).replace(/"/g, '&quot;') + '">' + segs + '</div>';
  }

  function fromRecord(rec, P) {
    if (!rec || !P) return null;
    var day = P.currentDayFrom(rec);
    return {
      weeks: rec.weeks,
      week: P.weekOf(rec, day),
      phases: (rec.phases || []).map(function (ph) { return ph.weeks; }),
      deload: rec.deloadWeeks || []
    };
  }

  function fromStore(progId, week) {
    if (!progId) return null;
    try {
      var rec = (JSON.parse(localStorage.getItem(KEY) || '{}') || {})[progId];
      if (!rec || !rec.weeks) return null;
      return { weeks: rec.weeks, week: week };
    } catch (e) { return null; }
  }

  window.MC_TRACK = { html: html, fromRecord: fromRecord, fromStore: fromStore };
})();
