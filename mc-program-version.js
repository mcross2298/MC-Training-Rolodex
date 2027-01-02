/* mc-program-version.js: which version of a program this account trains
   (mike-cross-revision-roadmap.md, strength-supersets-revision-roadmap.md,
   kitchen-sink-revision-roadmap.md, high-volume-revision-roadmap.md,
   modality-matrix-revision-roadmap.md,
   project-muscle-confusion-revision-roadmap.md,
   conditioning-revision-roadmap.md).
   --------------------------------------------------------------------------
   Every athlete gets the current program, and nothing in the app says there is
   another. The owner can train a program as it was first written, with its
   errors fixed, from PM Mode > Program Versions. That choice is the owner's
   alone: it changes no one else's program.

   It is read only on a device that has confirmed the owner (the flag
   program-manager.js keeps), so it works offline, and a choice an athlete made
   while the switch was public (2026-12-26) no longer does anything.

     MC_PROGRAM_VERSION.isRevised('ss')   // false only for the owner, on the original
     MC_PROGRAM_VERSION.open()            // the owner's sheet

   mc-engine.js carries its own isRevised(), because the Mike Cross workout
   pages do not load this file. Store: mc_program_version_v1. */
(function () {
  'use strict';
  if (window.MC_PROGRAM_VERSION) return;
  var KEY = 'mc_program_version_v1';
  var PROGRAMS = [
    { id: 'mc', name: 'Mike Cross\' Favorite Splits' },
    { id: 'ss', name: 'Strength & Supersets' },
    { id: 'ks', name: 'Everything Under the Kitchen Sink' },
    { id: 'hv', name: 'High-Volume Training Template' },
    { id: 'mm', name: 'The Modality Matrix' },
    { id: 'pmc', name: 'Project Muscle Confusion' },
    // Battle Ropes' early levels, and the camp's punch 5 and weekly focus.
    { id: 'cond', name: 'Battle Ropes & Boxing Camp' }
  ];

  function read() {
    try { var v = JSON.parse(localStorage.getItem(KEY) || '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; }
    catch (e) { return {}; }
  }
  function owner() { try { return localStorage.getItem('mc_pm_owner_seen') === '1'; } catch (e) { return false; } }
  function isRevised(prog) { return !owner() || read()[prog] !== 'original'; }

  var CSS =
    '.pver-name{margin:16px 0 8px;font-size:15px;font-weight:700;color:#ede7d9;}' +
    '.pver-seg{display:flex;gap:8px;}' +
    '.pver-opt{flex:1;min-height:48px;border-radius:10px;border:1px solid rgba(255,255,255,0.2);background:transparent;color:#ede7d9;font:inherit;font-size:15px;font-weight:500;cursor:pointer;}' +
    '.pver-opt[aria-checked="true"]{border-color:#22d3ee;background:rgba(34,211,238,0.12);font-weight:700;}' +
    '.pver-opt:focus-visible{outline:2px solid #22d3ee;outline-offset:2px;}' +
    '.pver-note{margin:0;font-size:13px;line-height:1.5;color:#d9d3c8;}';

  function open() {
    if (!owner() || document.getElementById('pverSheet')) return;
    if (!document.getElementById('pverCss')) {
      var st = document.createElement('style'); st.id = 'pverCss'; st.textContent = CSS; document.head.appendChild(st);
    }
    // The PM tools hub's own shell; program-manager.js holds its styles.
    var ov = document.createElement('div');
    ov.id = 'pverSheet'; ov.className = 'mc-pm-hub-bd'; ov.setAttribute('data-mc-sheet', '');
    ov.innerHTML = '<div class="mc-pm-hub" role="dialog" aria-label="Program versions">' +
      '<div class="mc-pm-hub-hd"><div class="mc-pm-hub-ttl">Program versions</div>' +
      '<button type="button" class="mc-pm-hub-x" style="width:48px;height:48px" aria-label="Close">✕</button></div>' +
      '<p class="pver-note">Only you see this, and it only changes your own workouts. Everyone else trains the current version. Your logged sets stay either way.</p>' +
      PROGRAMS.map(function (p) {
        var name = p.name.replace(/&/g, '&amp;');
        return '<div class="pver-name" id="pver-' + p.id + '">' + name + '</div>' +
          '<div class="pver-seg" role="radiogroup" aria-labelledby="pver-' + p.id + '" data-prog="' + p.id + '">' +
          '<button type="button" class="pver-opt" role="radio" data-ver="revised">Current</button>' +
          '<button type="button" class="pver-opt" role="radio" data-ver="original">Original</button></div>';
      }).join('') +
      '<p class="pver-note" style="margin-top:16px">A change shows the next time you open a workout. Original workouts say so beside the week.</p></div>';
    function paint() {
      [].forEach.call(ov.querySelectorAll('.pver-opt'), function (b) {
        var on = b.dataset.ver === (isRevised(b.parentNode.dataset.prog) ? 'revised' : 'original');
        b.setAttribute('aria-checked', String(on));
        b.tabIndex = on ? 0 : -1;
      });
    }
    function pick(b) {
      var v = read(); v[b.parentNode.dataset.prog] = b.dataset.ver;
      var json = JSON.stringify(v);
      if (window.MC_LOG && MC_LOG.writeStore) MC_LOG.writeStore(KEY, json);
      else try { localStorage.setItem(KEY, json); } catch (e) {}
      paint();
    }
    ov.addEventListener('click', function (e) {
      if (e.target === ov || e.target.closest('.mc-pm-hub-x')) { ov.remove(); return; }
      var b = e.target.closest('.pver-opt'); if (b) pick(b);
    });
    ov.addEventListener('keydown', function (e) {
      var b = /^Arrow/.test(e.key) && e.target.closest('.pver-opt'); if (!b) return;
      e.preventDefault();
      var o = b.nextElementSibling || b.previousElementSibling; pick(o); o.focus();
    });
    paint();
    document.body.appendChild(ov);
  }

  window.MC_PROGRAM_VERSION = { isRevised: isRevised, open: open };
})();
