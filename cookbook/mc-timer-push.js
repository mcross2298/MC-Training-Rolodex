/* mc-timer-push.js: kitchen timer alerts on a locked phone
   (docs/timer-alerts-roadmap.md).

   mc-timers.js can only ring while the page is alive. Once a cook turns alerts
   on, every running timer is also handed to the kitchen-timer-push Edge
   Function with this phone's push address, and taken back when it is paused or
   cleared. Only this phone is alerted: timers are not synced. Needs a signed-in
   account and, on an iPhone, the Home Screen app. */
(function () {
  "use strict";
  var KEY = "mc-cookbook:timerpush";   // { on, key, armed: { timerId: endsAt } }, this device only
  // The public half of the pair MC Training's functions sign with
  // (its mc-push.js). A rotation there has to change this too.
  var VAPID = "BPWXv67jiwoE8DAGU1lqtQ5XgyblYMsIDiRaYsGi1MzIZUV3fycwdfsbHtH0DucRAbaTw5CDYQivIuhLzPMul28";
  var RETRY_MS = 20000;
  var busy = {}, failed = {}, retryAt = {}, blockedNow = false;

  function read() {
    try { return JSON.parse(localStorage.getItem(KEY) || "null") || {}; } catch (e) { return {}; }
  }
  function write(fn) {
    var s = read(); s.armed = s.armed || {}; fn(s);
    try { localStorage.setItem(KEY, JSON.stringify(s)); return true; }
    catch (e) { console.warn("[MCTimerPush]", e && e.message); return false; }
  }
  function signedIn() {
    try {
      for (var i = 0; i < localStorage.length; i++) if (/^sb-.+-auth-token$/.test(localStorage.key(i))) return true;
    } catch (e) {}
    return false;
  }
  function supported() {
    return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  }

  // 'unsupported' | 'signed-out' | 'blocked' | 'ask' | 'off' | 'on'
  function state() {
    if (!supported()) return "unsupported";
    if (!signedIn()) return "signed-out";
    if (Notification.permission === "denied") return "blocked";
    var on = read().on;
    if (on === true && Notification.permission === "granted") return "on";
    return on === false ? "off" : "ask";
  }

  var sbReady = null;
  function sb() {   // the recipe page doesn't load the sign-in code until it is needed
    if (window.MC_SB) return Promise.resolve(window.MC_SB);
    if (!sbReady) sbReady = new Promise(function (resolve, reject) {
      var s = document.createElement("script");
      s.src = "mc-supabase.js";
      s.onload = function () { resolve(window.MC_SB); };
      s.onerror = function () { sbReady = null; reject(new Error("offline")); };
      document.head.appendChild(s);
    });
    return sbReady;
  }
  function call(body) {
    return sb().then(function (S) { return S.callFunction("kitchen-timer-push", body); })
      .then(function (r) { if (!r || !r.ok) throw new Error((r && r.reason) || "failed"); });
  }

  function keyBytes() {
    var raw = atob((VAPID + "=").replace(/-/g, "+").replace(/_/g, "/")), out = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  }
  function subscription() {
    return navigator.serviceWorker.ready.then(function (reg) {
      return reg.pushManager.getSubscription().then(function (sub) {
        if (sub && read().key === VAPID) return sub;
        return Promise.resolve(sub && sub.unsubscribe()).then(function () {
          return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes() });
        }).then(function (fresh) { write(function (s) { s.key = VAPID; }); return fresh; });
      });
    });
  }

  function arm(t) {
    return subscription().then(function (sub) {
      return call({
        action: "schedule", timer_id: t.id, delay_ms: Math.max(0, t.endsAt - Date.now()),
        subscription: sub.toJSON(), tag: tagFor(t),
        title: t.label + " is up",
        body: [t.recipeTitle, t.stepNumber && "Step " + t.stepNumber + (t.stepTitle ? ", " + t.stepTitle : "")]
          .filter(Boolean).join(" · "),
        url: t.recipeId ? "recipe.html?id=" + encodeURIComponent(t.recipeId) + "&cook=1" : "index.html"
      });
    });
  }
  // The page's own background notification uses the same tag, so a phone that
  // gets both shows one.
  function tagFor(t) { return "mc-timer-" + t.id + "-" + t.endsAt; }

  // Runs on every timer change and tick: makes the server's list match ours.
  function sync(timers) {
    var s = read(), armed = s.armed || {}, on = state() === "on", want = {};
    if (!on && !Object.keys(armed).length) return;
    if (on) timers.forEach(function (t) { if (!t.paused && !t.ringing) want[t.id] = t; });

    function run(id, job, done) {
      if (busy[id] || Date.now() < (retryAt[id] || 0)) return;
      busy[id] = true;
      job().then(function () { failed[id] = false; retryAt[id] = 0; write(done); }, function () {
        failed[id] = true; retryAt[id] = Date.now() + RETRY_MS;
      }).then(function () { busy[id] = false; });
    }
    Object.keys(want).forEach(function (id) {
      var t = want[id];
      if (armed[id] !== t.endsAt) run(id, function () { return arm(t); }, function (n) { n.armed[id] = t.endsAt; });
    });
    Object.keys(armed).forEach(function (id) {
      if (want[id]) return;
      if (armed[id] <= Date.now() || !signedIn()) { write(function (n) { delete n.armed[id]; }); return; }
      run(id, function () { return call({ action: "cancel", timer_id: id }); }, function (n) { delete n.armed[id]; });
    });
  }
  function syncNow() { sync(window.MCTimers.list()); }

  // Call straight from the tap: iPhones only show the permission prompt then.
  // Resolves the new state().
  function enable() {
    return Promise.resolve(Notification.requestPermission()).then(function (p) {
      blockedNow = p === "denied";
      if (p === "granted") { write(function (s) { s.on = true; }); syncNow(); }
      return state();
    });
  }
  function disable() { write(function (s) { s.on = false; }); syncNow(); }

  // What to tell the cook about one running timer, or null for nothing.
  // 'ask' | 'blocked' | 'signed-out' | 'pending' | 'armed' | 'failed'
  function statusFor(t) {
    var st = state(), s = read();
    if (st === "ask") return "ask";
    if (st === "blocked") return blockedNow || s.on ? "blocked" : null;
    if (st === "signed-out") return s.on ? "signed-out" : null;
    if (st !== "on") return null;
    if ((s.armed || {})[t.id] === t.endsAt) return "armed";
    return failed[t.id] ? "failed" : "pending";
  }

  window.MCTimers.onChange(sync);
  window.MCTimerPush = { state: state, enable: enable, disable: disable, statusFor: statusFor, tagFor: tagFor, sync: sync };
})();
