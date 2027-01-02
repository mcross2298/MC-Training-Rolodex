/* ==========================================================================
   cookbook-sw.js  —  Phase 9 (offline level-up)
   --------------------------------------------------------------------------
   Shared service-worker registration + lightweight toasts, included on every
   page (replaces the per-page inline registration snippets).

     • First install  → "Ready to use offline" confirmation (auto-dismiss).
     • New version     → a brief "Updating…" toast. sw.js skipWaiting()s on
                         install, so the new worker takes control by itself and
                         controllerchange reloads the page (deferred while
                         Cooking Mode is on). There is nothing to tap.

   No framework, no build step.
   ========================================================================== */
(function () {
  "use strict";
  if (!("serviceWorker" in navigator)) return;

  function toast(msg, actionLabel, onAction) {
    var t = document.createElement("div");
    t.className = "sw-toast";
    var span = document.createElement("span");
    span.className = "sw-toast-msg";
    span.textContent = msg;
    t.appendChild(span);
    if (actionLabel) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "sw-toast-btn";
      btn.textContent = actionLabel;
      btn.addEventListener("click", onAction);
      t.appendChild(btn);
    }
    (document.body || document.documentElement).appendChild(t);
    // Next frame so the entrance transition runs.
    requestAnimationFrame(function () { t.classList.add("show"); });
    return t;
  }
  function dismiss(t) {
    if (!t) return;
    t.classList.remove("show");
    setTimeout(function () { if (t.parentNode) t.parentNode.removeChild(t); }, 300);
  }

  // Would a reload right now throw away something the cook is in the middle of?
  // Asked by the update reload below and by mc-sync.js's.
  window.MC_BUSY = function () {
    var b = document.body, a = document.activeElement;
    if (!b) return false;
    if (b.classList.contains("cooking") || b.classList.contains("picking")) return true;
    if (document.querySelector(".acct-overlay, .ckt-overlay, .ckr-ov, .bc-overlay")) return true;
    return !!(a && /^(INPUT|TEXTAREA)$/.test(a.tagName) && a.value);
  };

  window.addEventListener("load", function () {
    // No controller on the very first visit; used to tell first-install from update.
    var hadController = !!navigator.serviceWorker.controller;
    var reloading = false;

    navigator.serviceWorker.register("sw.js").then(function (reg) {
      reg.addEventListener("updatefound", function () {
        var installing = reg.installing;
        if (!installing) return;
        installing.addEventListener("statechange", function () {
          // Installed while a controller exists → an update is ready. The new
          // worker self-activates (skipWaiting), so we just flash a brief
          // notice; controllerchange below reloads the page onto the new code.
          if (installing.state === "installed" && navigator.serviceWorker.controller) {
            var t = toast("Updating…");
            setTimeout(function () { dismiss(t); }, 2500);
          }
        });
      });
    }).catch(function () { /* offline / unsupported — silent */ });

    // A deploy landing while a cook is mid-recipe (cookbook.js's Cooking
    // Mode, body.cooking) would otherwise reload the page out from under
    // them — wake lock released, voice control stopped, dropped back on the
    // Overview tab with wet hands. The same goes for a sheet that is open or a
    // field with something typed in it (#217: a half-typed recipe was lost).
    // A scroll position is still fine to lose. A held reload is applied as
    // soon as the cook is done: on mc:cookingchange, on returning to the app,
    // and once a second while one is waiting.
    var reloadPending = false;
    function shouldDeferReload() { return window.MC_BUSY(); }
    function reloadNow() {
      if (reloading) return;
      reloading = true;
      window.location.reload();
    }
    // "mc:cookingchange" is dispatched by cookbook.js's enterCook()/
    // exitCook() the instant body.cooking toggles — needed because leaving
    // Cooking Mode with the tab still in the foreground the whole time never
    // fires visibilitychange at all, and a deferred reload should apply the
    // moment the cook is actually done, not wait for an unrelated tab switch.
    document.addEventListener("visibilitychange", function () {
      if (reloadPending && !shouldDeferReload()) reloadNow();
    });
    document.addEventListener("mc:cookingchange", function () {
      if (reloadPending && !shouldDeferReload()) reloadNow();
    });

    navigator.serviceWorker.addEventListener("controllerchange", function () {
      if (!hadController) {
        // First install completed — the app is now fully cached for offline use.
        hadController = true;
        var t = toast("Ready to use offline 🟢");
        setTimeout(function () { dismiss(t); }, 3200);
        return;
      }
      // An accepted update took control — reload once to pick it up, unless
      // Cooking Mode is active right now.
      if (reloading) return;
      if (shouldDeferReload()) {
        reloadPending = true;
        setInterval(function () { if (!shouldDeferReload()) reloadNow(); }, 1000);
        return;
      }
      reloadNow();
    });
  });
})();
