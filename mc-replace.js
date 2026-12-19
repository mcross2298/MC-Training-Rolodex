/* mc-replace.js — renders saved exercise replacements (REPLACED badge).
   Replacement itself is triggered from the meatball menu in
   mc-card-actions.js; this module only re-applies saved swaps. */
// ── REPLACE EXERCISE ──
(function() {
  const _PAGE_ID = location.pathname.split('/').pop().split('?')[0];
  const REPLACE_KEY = 'mc_replacements|' + _PAGE_ID;
  // The legacy unscoped 'mc_replacements' meant every page. It used to be
  // copied into each page's key on load and never cleared, so a swap removed
  // from a page came back on the next load and spread to every page visited
  // (fleet audit B-ENG-004). It moves ONCE into mc_replacements_global, which
  // also means every page, ranks below a page's own key the way the copy did,
  // and can be removed in Manage swaps; the legacy key is then deleted.
  (function(){
    try{
      var _old = JSON.parse(localStorage.getItem('mc_replacements')||'{}');
      if(_old && typeof _old === 'object' && !Array.isArray(_old) && Object.keys(_old).length){
        var _g = JSON.parse(localStorage.getItem('mc_replacements_global')||'{}');
        ((window.MC_LOG&&MC_LOG.writeStore)?MC_LOG.writeStore('mc_replacements_global',JSON.stringify(Object.assign({}, _old, _g))):localStorage.setItem('mc_replacements_global',JSON.stringify(Object.assign({}, _old, _g))));
      }
      localStorage.removeItem('mc_replacements');
    }catch(e){}
  }());
  // Swaps made from the meatball menu (mc-card-actions.js) default to a
  // global key so the same exercise substitution follows onto other program
  // pages too; a page-specific entry (this page's REPLACE_KEY) still wins
  // when both exist, so an existing per-page override keeps working.
  const GLOBAL_REPLACE_KEY = 'mc_replacements_global';

  // Flagship readiness R5 / D-10: a swap made from the substitute sheet is for
  // TODAY, on THIS page, unless the athlete chooses "Keep this swap". It used
  // to be written to the global key, so swapping a busy machine once changed
  // that lift on every program page for good. The global key is still READ,
  // so a swap kept before this change keeps working; nothing writes it now
  // except the one-time move of the legacy 'mc_replacements' key above.
  // { d: 'YYYY-MM-DD' (local), pages: { pageId: { origLower: newName } } }.
  // Anything from another day reads as empty.
  const TODAY_KEY = 'mc_swaps_today_v1';
  function localDay() {
    const t = new Date();
    return t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0');
  }
  function readJSONObj(k) {
    try { const v = JSON.parse(localStorage.getItem(k) || '{}'); return (v && typeof v === 'object' && !Array.isArray(v)) ? v : {}; }
    catch (e) { return {}; }
  }
  function todayAll() {
    const v = readJSONObj(TODAY_KEY);
    return (v.d === localDay() && v.pages && typeof v.pages === 'object') ? v : { d: localDay(), pages: {} };
  }
  function todayMap() { return Object.assign({}, todayAll().pages[_PAGE_ID] || {}); }
  function writeTodayMap(map) {
    const all = todayAll();
    if (map && Object.keys(map).length) all.pages[_PAGE_ID] = map; else delete all.pages[_PAGE_ID];
    try {
      if (Object.keys(all.pages).length) localStorage.setItem(TODAY_KEY, JSON.stringify(all));
      else localStorage.removeItem(TODAY_KEY);
    } catch (e) {}
  }
  // Every swap that applies on this page right now: kept-global (legacy),
  // kept-for-this-page, then today's, each later one winning.
  function effectiveMap() {
    return Object.assign({}, readJSONObj(GLOBAL_REPLACE_KEY), readJSONObj(REPLACE_KEY), todayMap());
  }

  // R5 / D-09: the card says which exercise it is NOW. mc-setlog.js keys
  // history off data-mc-swap-name before the rename original, so a
  // substitute's sets go to the substitute; data-mc-swap-from carries the
  // lift it stood in for, which History shows as "swapped from …".
  function markSwapped(card, newName, fromName) {
    const changed = card.getAttribute('data-mc-swap-name') !== newName;
    if (changed) {
      card.setAttribute('data-mc-swap-name', newName);
      card.setAttribute('data-mc-swap-from', fromName);
      if (window.MCSetlogUtil && MCSetlogUtil.rekeyCard) MCSetlogUtil.rekeyCard(card);
    }
  }
  function clearSwapped(card) {
    if (!card.hasAttribute('data-mc-swap-name')) return;
    card.removeAttribute('data-mc-swap-name');
    card.removeAttribute('data-mc-swap-from');
    if (window.MCSetlogUtil && MCSetlogUtil.rekeyCard) MCSetlogUtil.rekeyCard(card);
  }

  // B-04: the name text each card had after the last pass, so the MC_SCAN hook
  // below re-reads the swap stores only when a card's name actually changed.
  const _seen = new WeakMap();
  function remember() {
    document.querySelectorAll('.ex-card, .ex-item, .lift-card').forEach(card => {
      const n = card.querySelector('.ex-name, .lift-name');
      if (n) _seen.set(card, n.textContent);
    });
  }
  function applyReplacements() {
    const replacements = effectiveMap();
    if (!Object.keys(replacements).length) { remember(); return; }
    document.querySelectorAll('.ex-card, .ex-item, .lift-card').forEach(card => {
      const nameEl = card.querySelector('.ex-name, .lift-name');
      if (!nameEl) return;
      const origName = nameEl.textContent.trim();
      const replacement = replacements[origName.toLowerCase()];
      if (replacement) {
        markSwapped(card, replacement, origName);
        nameEl.textContent = replacement;
        // Cyan tint + badge styling both come from base.css's --replaced token
        // and .replaced-badge rule (single source of truth; see U4 note there).
        nameEl.style.color = 'var(--replaced)';
        if (!card.querySelector('.replaced-badge')) {
          const badge = document.createElement('span');
          badge.className = 'replaced-badge';
          badge.textContent = 'REPLACED';
          nameEl.parentNode.insertBefore(badge, nameEl.nextSibling);
        }
      }
    });
    remember();
  }
  // B-04: re-apply on the shared scan pass, not only after render(). A PM
  // override can land after this module's own DOMContentLoaded pass (the
  // published layer is fetched from Supabase) and repaint a card's name; the
  // swap is keyed by the name the athlete saw, so it has to be looked up again
  // once that name is on screen. program-overrides.js subscribes first (it
  // defines MC_SCAN and loads after this file), so within one pass it paints
  // the PM name and this then applies the swap over it. Cheap when nothing
  // changed: one query, and the stores are read only if some card's name text
  // differs from the last pass. Writes go through withoutObserver so this
  // never schedules itself.
  function scanPass() {
    let dirty = false;
    document.querySelectorAll('.ex-card, .ex-item, .lift-card').forEach(card => {
      if (dirty) return;
      const n = card.querySelector('.ex-name, .lift-name');
      if (n && _seen.get(card) !== n.textContent) dirty = true;
    });
    if (!dirty) return;
    if (window.MC_SCAN && MC_SCAN.withoutObserver) MC_SCAN.withoutObserver(applyReplacements);
    else applyReplacements();
  }
  document.addEventListener('DOMContentLoaded', function () {
    if (window.MC_SCAN && MC_SCAN.subscribe) MC_SCAN.subscribe(scanPass);
  });
  // Run after render.
  //
  // This is an ORDERING CONTRACT, not just a feature check (audit G-09): the
  // page's own engine must have defined a global `render` BEFORE this script
  // tag. If it hasn't, the wrapper below is never installed and saved
  // replacements stop re-painting when the page re-renders (switching week
  // tabs, toggling a day) — silently, with no error. The audit verified the
  // ordering holds on all 64 pages that load this module today, but nothing
  // enforced it, so a future page that loads its engine after mc-replace.js
  // would lose the behaviour with no signal.
  //
  // The DOMContentLoaded pass below still paints replacements once, so the
  // failure is partial rather than total — which is exactly what makes it easy
  // to miss. Say so out loud instead.
  if (typeof render === 'function') {
    const origRender = render;
    window.render = function() { origRender.apply(this, arguments); setTimeout(applyReplacements, 100); };
  } else if (document.querySelector('.ex-card, .ss-card')) {
    // Only a page that actually renders exercise cards is expected to have a
    // render(); a static list page (exercise-library.html) legitimately has none.
    console.warn('[mc-replace] no global render() at load time — replacement badges ' +
      'will paint once but not survive a re-render. Load the page engine before mc-replace.js.');
  }
  document.addEventListener('DOMContentLoaded', function() { setTimeout(applyReplacements, 400); });
  // NOTE: "Replace exercise" is now triggered from the meatball (⋮) menu in
  // mc-card-actions.js (Phase 1 consolidation). applyReplacements() above is
  // kept so previously saved replacements still render with their badge.

  // Public hook (Volume II Phase 4 / Initiative 06) for an engine whose own
  // `render` is IIFE-scoped rather than global (mm-engine.js — window.MM.init
  // is the only export) — the wrap above can't find that render to hook, so
  // such an engine calls MC_REPLACE.apply() directly from inside its own
  // render() instead, same as this page's own DOMContentLoaded pass does.
  window.MC_REPLACE = {
    apply: applyReplacements,
    // R5: the today-only store and the card identity marks, for
    // mc-card-actions.js's substitute sheet (one owner of each).
    todayMap: todayMap, writeTodayMap: writeTodayMap, effectiveMap: effectiveMap,
    markSwapped: markSwapped, clearSwapped: clearSwapped,
    TODAY_KEY: TODAY_KEY
  };
})();
