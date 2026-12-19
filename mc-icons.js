/* ==========================================================================
   mc-icons.js — one line-icon set for chrome (UX review #4, direction D)
   --------------------------------------------------------------------------
   Emoji draw in the platform's colour cartoon style and ignore the theme, so
   a row of them is what made screens read as a toy (measured: up to 43 per
   screen on Stats, 0 in the household finance app's equivalent). Chrome —
   section titles, eyebrows, tabs, record markers — uses these instead: one
   24px grid, 1.8 stroke, round caps, currentColor, so an icon takes the
   text colour of whatever it sits in and follows every theme.

   Two ways in:
     MC_ICONS.html('calendar')                 -> an <svg> string
     <i data-mc-icon="calendar"></i>            -> filled in on DOMContentLoaded
                                                  (and on MC_ICONS.hydrate())
   MC_ICONS.strip(text) removes leading emoji from a label that arrives from
   data (a program name, say) without touching the data itself.

   Program content is NOT changed: the `icon:` fields in mc-pm-data.js and the
   program data files stay as authored.
   ========================================================================== */
(function () {
  if (window.MC_ICONS) return;

  var P = {
    calendar: '<rect x="4" y="5" width="16" height="15" rx="2.5"/><path d="M4 10h16M9 3v4M15 3v4"/>',
    timer: '<circle cx="12" cy="13" r="7"/><path d="M12 9.5V13l2.5 1.5M10 3h4"/>',
    pulse: '<path d="M3 12h4l2-5 4 10 2-5h6"/>',
    grid: '<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>',
    body: '<circle cx="12" cy="4.5" r="2"/><path d="M8 9h8M12 9v6M12 15l-3 6M12 15l3 6M8 9l-2 5M16 9l2 5"/>',
    bars: '<path d="M5 20V12M10 20V6M15 20V10M20 20V4"/>',
    scale: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M9 9a4 4 0 0 1 6 0l-3 3"/>',
    medal: '<circle cx="12" cy="15" r="5"/><path d="M9 3l3 7 3-7M12 13v4"/>',
    trophy: '<path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8 20h8"/>',
    swap: '<path d="M7 7h12l-3-3M17 17H5l3 3"/>',
    chart: '<path d="M4 20h16M7 16v-4M12 16V8M17 16v-6"/>',
    history: '<path d="M4 12a8 8 0 1 0 2.4-5.7L4 8.5"/><path d="M4 4v4.5h4.5M12 8v4l3 2"/>',
    dumbbell: '<path d="M6.5 6.5v11M17.5 6.5v11M3.5 9v6M20.5 9v6M6.5 12h11"/>',
    trash: '<path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13"/>',
    coach: '<path d="M5 5h14v10H9l-4 4z"/><path d="M9 10h6"/>',
    cloud: '<path d="M7 18h10a4 4 0 0 0 0-8 6 6 0 0 0-11.5 2A3 3 0 0 0 7 18z"/>',
    flame: '<path d="M12 3c1.6 3 4 4.2 4 7.5A4 4 0 0 1 8 11c0-1 .3-1.7.8-2.4C8 9 7 10.3 7 12.5A5 5 0 0 0 17 12.5"/>',
    meal: '<path d="M7 3v8M5 3v5a2 2 0 0 0 4 0V3M7 11v10M16 3c-2 2-2 6 0 8v10"/>',
    target: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/>',
    gift: '<rect x="4" y="9" width="16" height="11" rx="1.5"/><path d="M3 9h18M12 9v11M12 9c-2-4-6-4-6-1s6 1 6 1c2-4 6-4 6-1s-6 1-6 1"/>',
    list: '<path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01"/>',
    chevron: '<path d="M9 6l6 6-6 6"/>',
    moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>',
    walk: '<circle cx="13" cy="4.5" r="1.8"/><path d="M11 21l2-6-2.5-2.5L11 8l3 2.5 3 1M10.5 12.5L8 14v4M14 15l2 6"/>'
  };

  function html(name, cls) {
    var d = P[name];
    if (!d) return '';
    return '<svg class="mc-ic' + (cls ? ' ' + cls : '') + '" viewBox="0 0 24 24" width="1em" height="1em" fill="none" ' +
      'stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' +
      d + '</svg>';
  }

  // Leading pictographs plus their variation selectors / joiners / spacing.
  var LEAD = /^(?:[☀-➿⬀-⯿⌀-⏿]|\uD83C[\uDC00-\uDFFF]|\uD83D[\uDC00-\uDFFF]|\uD83E[\uDC00-\uDFFF]|[︎️‍])+\s*/;
  function strip(text) { return String(text == null ? '' : text).replace(LEAD, ''); }

  function hydrate(root) {
    var els = (root || document).querySelectorAll('[data-mc-icon]:not([data-mc-icon-done])');
    for (var i = 0; i < els.length; i++) {
      els[i].innerHTML = html(els[i].getAttribute('data-mc-icon'));
      els[i].setAttribute('data-mc-icon-done', '1');
      els[i].setAttribute('aria-hidden', 'true');
    }
  }

  if (!document.getElementById('mc-icons-css')) {
    var st = document.createElement('style');
    st.id = 'mc-icons-css';
    st.textContent = '.mc-ic{display:inline-block;width:1.15em;height:1.15em;vertical-align:-0.2em;flex-shrink:0;}' +
      '[data-mc-icon]{display:inline-flex;align-items:center;font-style:normal;}';
    (document.head || document.documentElement).appendChild(st);
  }

  window.MC_ICONS = { html: html, strip: strip, hydrate: hydrate, names: Object.keys(P) };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { hydrate(); });
  else hydrate();
})();
