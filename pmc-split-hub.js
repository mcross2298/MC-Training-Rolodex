/* pmc-split-hub.js — the workout list and week tabs of the six Project Muscle
   Confusion split hubs (pmc-split1..6.html), fleet audit B-RED-001: one copy
   instead of six. Each page keeps its own WORKOUTS data and calls
   MC_PMC_SPLIT_HUB.mount(WORKOUTS, opts) from an inline script after the
   #content element.

   opts.dash  text between the focus and "Week 2" (default ' — ')
   opts.tab   { on, off }: colours for tabs styled inline (pmc-split5/6);
              leave it out for tabs styled by class (pmc-split1..4)

   A workout's optional `cls` is added to its card (pmc-split1/2 colour each
   card by muscle). The current week is published as window.MC_WEEK, the first
   thing program-overrides.js reads for its per-week bucket; the pages used to
   hold it in a top-level `week` variable, which that file read last. */
(function () {
  function mount(WORKOUTS, opts) {
    opts = opts || {};
    var dash = opts.dash == null ? ' — ' : opts.dash;
    var week = 1;
    window.MC_WEEK = week;

    function render() {
      document.getElementById('content').innerHTML =
        '<div class="section-head">Week ' + week + ' Workouts</div>' +
        WORKOUTS.map(function (w) {
          return '<a href="' + w.href + (w.href.indexOf('#') < 0 ? '?w=' + week : '-w' + week) + '" class="workout-card' + (w.cls ? ' ' + w.cls : '') + '">' +
            '<div class="wc-tag">' + w.tag + '</div>' +
            '<div class="wc-name">' + w.name + '</div>' +
            '<div class="wc-focus">' + w.focus + (week === 2 ? dash + 'Week 2' : '') + '</div>' +
            '<div class="wc-criteria">' +
            w.criteria.map(function (c) { return '<span class="crit">' + c + '</span>'; }).join('') +
            '</div>' +
            '<div class="wc-arrow">→</div></a>';
        }).join('');
    }

    var tabs = document.querySelectorAll('.wtab');
    tabs.forEach(function (b) {
      b.addEventListener('click', function () {
        week = parseInt(b.dataset.w, 10);
        window.MC_WEEK = week;
        tabs.forEach(function (t) {
          t.classList.remove('active');
          if (opts.tab) { t.style.borderBottomColor = 'transparent'; t.style.color = opts.tab.off; }
        });
        b.classList.add('active');
        if (opts.tab) { b.style.borderBottomColor = opts.tab.on; b.style.color = opts.tab.on; }
        render();
      });
    });
    render();
  }

  window.MC_PMC_SPLIT_HUB = { mount: mount };
})();
