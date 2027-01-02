/* ==========================================================================
   mc-account.js  —  user-facing account UI (sign in / sign out) for sync
   --------------------------------------------------------------------------
   Cookbook port of 4-Weeks-to-Open-'s mc-account.js. Same invite-only accounts
   (the owner provisions them in Supabase; no public sign-up here either) — a
   trainee signs in with the same email/password they use in the workout app,
   and their tracker data (mc_macros_v1) reconciles across both.

   Two ways in, as in the workout app: email + password, or "Email me a code
   instead" (MC_SB.sendCode / verifyCode), for accounts with no password and
   for an installed iPhone app, which can't see the session an email link
   opens in Safari (#181). The sign-in functions are copied from
   4-Weeks-to-Open- and tools/check-auth-parity.js fails CI if they drift.

   Entry point: a small account button in the Home top bar, to the left of the
   search button. Home re-renders from scratch on every visit (cookbook-home.js
   is a hub-and-spoke SPA, not a persistent header), so cookbook-home.js calls
   window.MCAccount.mount(container) each time it builds the top bar rather
   than this module owning a fixed DOM node the way the workout app's .avatar
   does.
   ========================================================================== */
(function () {
  "use strict";
  if (window.MCAccount) return;
  if (!window.MC_SB || !MC_SB.configured) { window.MCAccount = { mount: function () {} }; return; }

  var overlay = null, currentUserObj = null, buttons = [];

  function initials(email) {
    var p = (email || '').split('@')[0].replace(/[^a-z0-9]/gi, '');
    return (p.slice(0, 2) || '?').toUpperCase();
  }

  function injectStyles() {
    if (document.getElementById('mcAcctStyles')) return;
    var css =
      '.home-account-btn{position:absolute;top:calc(20px + env(safe-area-inset-top));right:68px;z-index:21;' +
        'width:44px;height:44px;border-radius:50%;display:flex;align-items:center;justify-content:center;' +
        'background:var(--bg-elev);border:1px solid var(--line-dark);color:var(--on-dark);' +
        'font-size:13px;font-weight:800;cursor:pointer;transition:transform var(--dur-fast) var(--ease-out);}' +
      '.home-account-btn:active{transform:scale(0.92);}' +
      '.home-account-btn.acct-on{box-shadow:0 0 0 2px rgba(200,122,83,0.6);}' +
      '.acct-overlay{position:fixed;inset:0;background:rgba(0,0,0,0.6);' +
        'backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);' +
        'display:none;align-items:flex-end;justify-content:center;z-index:1200;}' +
      '.acct-overlay.open{display:flex;}' +
      '.acct-sheet{width:100%;max-width:520px;background:var(--bg-elev);' +
        'border-top:1px solid var(--line-dark);border-radius:24px 24px 0 0;' +
        'padding:18px 18px calc(28px + env(safe-area-inset-bottom));color:var(--on-dark);' +
        'font-family:var(--sans);}' +
      '.acct-handle{width:36px;height:4px;background:var(--line-dark);border-radius:2px;margin:0 auto 16px;}' +
      '.acct-title{font-family:var(--serif);font-size:19px;font-weight:700;margin-bottom:4px;}' +
      '.acct-sub{font-size:13px;color:var(--on-dark-dim);margin-bottom:16px;line-height:1.5;}' +
      '.acct-sub b{color:var(--on-dark);}' +
      '.acct-sheet input{width:100%;box-sizing:border-box;background:rgba(255,255,255,0.06);' +
        'border:1px solid var(--line-dark);border-radius:var(--r-md);padding:13px 14px;margin-bottom:10px;' +
        'color:var(--on-dark);font-size:15px;font-weight:600;outline:none;font-family:inherit;}' +
      '.acct-btn{width:100%;border:none;border-radius:var(--r-md);padding:14px;font-size:15px;font-weight:800;' +
        'cursor:pointer;font-family:inherit;margin-top:4px;}' +
      '.acct-primary{background:var(--accent);color:#fff;}' +
      '.acct-primary:disabled{opacity:0.5;cursor:default;}' +
      '.acct-secondary{background:rgba(255,255,255,0.07);color:var(--on-dark);border:1px solid var(--line-dark);}' +
      '.acct-note{font-size:12px;color:var(--on-dark-dim);margin-top:14px;line-height:1.5;text-align:center;}' +
      '.acct-info{font-size:13px;color:var(--sage);background:rgba(125,140,119,0.12);' +
        'border:1px solid rgba(125,140,119,0.3);border-radius:var(--r-sm);padding:11px 12px;margin-bottom:16px;line-height:1.5;}' +
      '.acct-err{font-size:13px;color:#e0685a;margin-top:10px;min-height:18px;text-align:center;}' +
      '.acct-or{font-size:13px;color:var(--on-dark-dim);text-align:center;margin:14px 0 2px;}' +
      '.acct-row{display:flex;gap:8px;}.acct-row .acct-btn{flex:1;}' +
      '.acct-secondary:disabled{opacity:0.5;cursor:default;}' +
      '.acct-sheet input#acctCode{font-size:22px;font-weight:800;letter-spacing:0.3em;text-align:center;}' +
      '.acct-hr{border-top:1px solid var(--line-dark);margin:18px 0 14px;}' +
      '.acct-backup .acct-btn{margin-top:8px;}';
    var st = document.createElement('style');
    st.id = 'mcAcctStyles';
    st.textContent = css;
    document.head.appendChild(st);
  }

  function close() { if (overlay) overlay.classList.remove('open'); }

  function render() {
    var body = overlay.querySelector('#acctBody');
    if (currentUserObj) {
      body.innerHTML =
        '<div class="acct-title">Account</div>' +
        '<div class="acct-sub">Signed in as <b>' + (currentUserObj.email || 'your account') + '</b></div>' +
        '<div class="acct-info">✓ Your tracker, meal plan, macro history and My Recipes sync across your devices — and your tracker reconciles with the workout app if you use both.</div>' +
        '<button class="acct-btn acct-secondary" id="acctSignout">Sign out</button>';
      body.querySelector('#acctSignout').addEventListener('click', doSignOut);
    } else if (MC_SB.sdkLoadFailed) {
      // C-I3 (VOC/VOA Kaizen audit): the sign-in SDK now loads from a local
      // vendored file rather than a CDN, so this branch should be rare in
      // practice -- but if the app shell was never installed while online,
      // say so instead of the sign-in form failing with a misleading
      // "Supabase not configured" error.
      body.innerHTML =
        '<div class="acct-title">Sign in</div>' +
        '<div class="acct-sub">Sign-in needs an internet connection, and this device is currently offline. Everything else — your tracker, meal plan and My Recipes — keeps working normally offline; come back here once you’re back online.</div>' +
        '<div class="acct-note">Accounts are provided by the app owner — ask for an invite to get one.</div>';
    } else if (readPending()) {
      renderCodeEntry(body);
    } else {
      body.innerHTML =
        '<div class="acct-title">Sign in</div>' +
        '<div class="acct-sub">Sign in to sync your tracker, meal plan, and My Recipes across devices — the same account works in the workout app.</div>' +
        '<input id="acctEmail" type="email" autocomplete="email" placeholder="Email"/>' +
        '<input id="acctPw" type="password" autocomplete="current-password" placeholder="Password"/>' +
        '<button class="acct-btn acct-primary" id="acctSignin">Sign in</button>' +
        '<div class="acct-or">No password? Get a one-time code by email.</div>' +
        '<button class="acct-btn acct-secondary" id="acctCodeStart">Email me a code instead</button>' +
        '<div class="acct-err" id="acctErr"></div>' +
        '<div class="acct-note">Accounts are provided by the app owner — ask for an invite to get one.</div>';
      body.querySelector('#acctSignin').addEventListener('click', doSignIn);
      body.querySelector('#acctPw').addEventListener('keydown', function (e) { if (e.key === 'Enter') doSignIn(); });
      body.querySelector('#acctCodeStart').addEventListener('click', doSendCode);
    }
    appendInstallSection(body);
    appendTimerAlertSection(body);
    appendBackupSection(body);
  }

  // Add to Home Screen (roadmap B4 — ported from 4-Weeks-to-Open-'s
  // mc-account.js so both apps offer the same install moment; mc-install.js
  // captures the native Android prompt at page load, this just renders
  // whatever state it stashed). Byte-for-byte the same section/copy pattern
  // as the workout app's, app name swapped.
  function appendInstallSection(body) {
    if (!window.MC_INSTALL) return;
    var wrap = document.createElement('div');
    wrap.innerHTML =
      '<div class="acct-hr"></div>' +
      '<div class="acct-sub">Install — add Mike’s Cookbook to your home screen for a full-screen, app-like experience.</div>' +
      '<div id="acctInstallBody"></div>';
    body.appendChild(wrap);
    renderInstallBody(wrap.querySelector('#acctInstallBody'));
    MC_INSTALL.onChange(function () {
      var slot = wrap.querySelector('#acctInstallBody');
      if (slot) renderInstallBody(slot);
    });
  }

  // Kitchen timer alerts on a locked phone (mc-timer-push.js). Cooking Mode
  // asks once; this is where the answer is changed.
  function appendTimerAlertSection(body) {
    if (!window.MCTimerPush) return;
    var wrap = document.createElement('div');
    body.appendChild(wrap);
    function paint() {
      var st = MCTimerPush.state();
      var ios = window.MC_INSTALL && MC_INSTALL.platform === 'ios' && !MC_INSTALL.isInstalled();
      wrap.innerHTML = '<div class="acct-hr"></div><div class="acct-sub"><b>Kitchen timer alerts</b><br>' + ({
        on: 'On. This phone alerts you when a timer ends, even locked.',
        off: 'Off. Timers only ring while the app is open.',
        ask: 'Get an alert when a timer ends, even with this phone locked.',
        blocked: 'Notifications are off for this app. Turn them on in your phone’s settings to get timer alerts.',
        'signed-out': 'Sign in to get an alert when a timer ends, even with this phone locked.',
        unsupported: ios ? 'Add the app to your Home Screen and open it from there to get timer alerts on a locked phone.'
          : 'This browser can’t show alerts on a locked phone.'
      })[st] + '</div>' + (st === 'on' || st === 'off' || st === 'ask'
        ? '<button type="button" class="acct-btn acct-secondary" id="acctTimerAlerts">' + (st === 'on' ? 'Turn off' : 'Turn on') + '</button>' : '');
      var btn = wrap.querySelector('#acctTimerAlerts');
      if (btn) btn.addEventListener('click', function () {
        if (st === 'on') { MCTimerPush.disable(); paint(); } else MCTimerPush.enable().then(paint);
      });
    }
    paint();
  }

  function renderInstallBody(slot) {
    if (MC_INSTALL.isInstalled()) {
      slot.innerHTML = '<div class="acct-info">✓ Already installed on this device.</div>';
      return;
    }
    if (MC_INSTALL.platform === 'ios') {
      slot.innerHTML =
        '<div class="acct-sub" style="margin-bottom:0;line-height:1.7;">' +
        '1. Tap the <b>Share</b> icon in Safari’s toolbar<br>' +
        '2. Scroll down and tap <b>Add to Home Screen</b><br>' +
        '3. Tap <b>Add</b> — Mike’s Cookbook now opens full-screen, just like an app</div>';
      return;
    }
    if (MC_INSTALL.canPrompt()) {
      slot.innerHTML = '<button type="button" class="acct-btn acct-secondary" id="acctInstall">Install app</button>';
      slot.querySelector('#acctInstall').addEventListener('click', function () {
        MC_INSTALL.prompt();
      });
      return;
    }
    slot.innerHTML = '<div class="acct-sub" style="margin-bottom:0;">Look for <b>Install app</b> or <b>Add to Home Screen</b> in your browser’s menu.</div>';
  }

  // Manual backup — available whether signed in or not (window.MCExport is
  // a separate module; no-op here if it isn't loaded for some reason).
  // Since G6 (2026-12-08) this sheet is the app's one backup home — Home's
  // full Backup & Restore card is gone — so it says when the last one was.
  function lastBackupLine() {
    var iso = null;
    try { iso = localStorage.getItem('mc-cookbook:lastBackupAt'); } catch (e) {}
    var t = iso ? Date.parse(iso) : NaN;
    if (isNaN(t)) return 'No backup yet.';
    var d = window.MCPlan ? MCPlan.daysAgo(t) : Math.floor((Date.now() - t) / 86400000);
    return 'Last backup: ' + (d <= 0 ? 'today' : d === 1 ? 'yesterday' : d + ' days ago') + '.';
  }
  function appendBackupSection(body) {
    if (!window.MCExport) return;
    var wrap = document.createElement('div');
    wrap.className = 'acct-backup';
    wrap.innerHTML =
      '<div class="acct-hr"></div>' +
      '<div class="acct-sub">Back up your data as a file, or restore from one — works whether you’re signed in or not. Photos stay on this device and are not in the file.</div>' +
      '<div class="acct-sub" id="acctBackupLast">' + lastBackupLine() + '</div>' +
      '<button class="acct-btn acct-secondary" id="acctExport">Export data</button>' +
      '<button class="acct-btn acct-secondary" id="acctImport">Import data</button>' +
      '<input type="file" id="acctImportFile" accept="application/json" style="display:none">' +
      '<div class="acct-err" id="acctBackupMsg"></div>';
    body.appendChild(wrap);
    wrap.querySelector('#acctExport').addEventListener('click', function () {
      MCExport.exportJSON();                    // stamps mc-cookbook:lastBackupAt
      var last = wrap.querySelector('#acctBackupLast');
      if (last) last.textContent = lastBackupLine();
    });
    var fileInput = wrap.querySelector('#acctImportFile');
    wrap.querySelector('#acctImport').addEventListener('click', function () { fileInput.click(); });
    fileInput.addEventListener('change', function () {
      var file = fileInput.files && fileInput.files[0];
      if (!file) return;
      var msg = wrap.querySelector('#acctBackupMsg');
      MCExport.importJSON(file).then(function (res) {
        if (res && res.cancelled) { fileInput.value = ''; return; }   // C-TAP-003: asked, and the cook said no
        location.reload();
      }).catch(function (e) {
        msg.textContent = (e && e.message) || 'Import failed.';
        msg.style.color = '#e0685a';
      });
    });
  }

  function openSheet() {
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.className = 'acct-overlay';
      overlay.innerHTML = '<div class="acct-sheet"><div class="acct-handle"></div><div id="acctBody"></div></div>';
      document.body.appendChild(overlay);
      overlay.addEventListener('click', function (e) { if (e.target === overlay) close(); });
    }
    render();
    overlay.classList.add('open');
  }

  function doSignIn() {
    var email = (document.getElementById('acctEmail').value || '').trim();
    var pw = document.getElementById('acctPw').value || '';
    var err = document.getElementById('acctErr');
    var btn = document.getElementById('acctSignin');
    if (!email || !pw) { err.textContent = 'Enter your email and password.'; return; }
    btn.disabled = true; btn.textContent = 'Signing in…'; err.textContent = '';
    MC_SB.signInPassword(email, pw).then(onSignedIn).catch(function (e) {
      var m = (e && e.message) ? e.message : 'Sign-in failed.';
      // W2-2: covers the race where the sheet opened (and the form still
      // rendered) before MC_SB.ready settled -- by the time this rejects,
      // the SDK-load outcome is known, so re-check rather than surface the
      // raw "Supabase not configured" throw.
      if (MC_SB.sdkLoadFailed) m = 'Sign-in needs an internet connection — you’re currently offline. Try again once you’re back online.';
      else if (/invalid login/i.test(m)) m = 'Wrong email or password.';
      else if (/email not confirmed/i.test(m)) m = 'Please confirm your email (check your inbox) before signing in.';
      err.textContent = m;
      btn.disabled = false; btn.textContent = 'Sign in';
    });
  }

  // Shared by password and email-code sign-in. The workout app's copy paints
  // its .avatar; the Cookbook repaints every mounted Home account button.
  function onSignedIn() {
    return MC_SB.currentUser().then(function (u) {
      currentUserObj = u;
      updateButtons();
      close();
      if (window.MC_SYNC && MC_SYNC.kick) MC_SYNC.kick();   // start syncing now
    });
  }

  // ---- Email-code sign-in ------------------------------------------------
  // The pending email survives the app being closed while the user checks
  // their inbox (iOS often unloads an installed app in the background), so
  // reopening the sheet goes straight back to the code box. It is cleared on
  // success, on "Use a different email", and after an hour, when the code has
  // expired anyway. Device-only bookkeeping: never synced or exported.
  var PENDING_KEY = 'mc-cookbook:authCodePending';   // the workout app's is mc_auth_code_pending
  var PENDING_TTL_MS = 60 * 60 * 1000;
  var RESEND_WAIT_S = 60;   // Supabase's default wait between codes
  var resendTimer = null;

  function readPending() {
    try {
      var p = JSON.parse(localStorage.getItem(PENDING_KEY) || 'null');
      if (p && typeof p.email === 'string' && p.email && typeof p.t === 'number' &&
          Date.now() - p.t < PENDING_TTL_MS) return p;
    } catch (e) {}
    clearPending();
    return null;
  }
  function writePending(email) {
    try { localStorage.setItem(PENDING_KEY, JSON.stringify({ email: email, t: Date.now() })); } catch (e) {}
  }
  function clearPending() {
    try { localStorage.removeItem(PENDING_KEY); } catch (e) {}
  }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }

  function sendErrorText(e) {
    var m = (e && e.message) ? e.message : '';
    if (MC_SB.sdkLoadFailed) return 'Sign-in needs an internet connection — you’re currently offline. Try again once you’re back online.';
    if (/signups? not allowed|user not found|otp_disabled/i.test(m)) return 'There’s no account for that email. Ask the app owner for an invite.';
    if (/security purposes|rate limit|after \d+ seconds/i.test(m)) return 'A code was just sent. Wait a minute before asking for another.';
    if (/invalid.*email|email.*invalid/i.test(m)) return 'That doesn’t look like a valid email address.';
    return m || 'Couldn’t send the code. Try again.';
  }

  function doSendCode() {
    var email = (document.getElementById('acctEmail').value || '').trim();
    var err = document.getElementById('acctErr');
    var btn = document.getElementById('acctCodeStart');
    if (!email) { err.textContent = 'Enter your email first.'; return; }
    btn.disabled = true; btn.textContent = 'Sending code…'; err.textContent = '';
    MC_SB.sendCode(email).then(function () {
      writePending(email);
      render();
      var codeEl = document.getElementById('acctCode');
      if (codeEl) codeEl.focus();
    }).catch(function (e) {
      err.textContent = sendErrorText(e);
      btn.disabled = false; btn.textContent = 'Email me a code instead';
    });
  }

  function renderCodeEntry(body) {
    var p = readPending();
    body.innerHTML =
      '<div class="acct-title">Enter your code</div>' +
      '<div class="acct-sub">We emailed a sign-in code to <b>' + esc(p.email) + '</b>. ' +
        'Keep this screen open, check your email, then type the code here. ' +
        'It can take a minute to arrive — check spam too.</div>' +
      '<input id="acctCode" type="text" inputmode="numeric" pattern="[0-9]*" ' +
        'autocomplete="one-time-code" maxlength="10" placeholder="Code" aria-label="Sign-in code"/>' +
      '<button class="acct-btn acct-primary" id="acctCodeVerify">Sign in</button>' +
      '<div class="acct-err" id="acctErr"></div>' +
      '<div class="acct-row">' +
        '<button class="acct-btn acct-secondary" id="acctResend">Resend code</button>' +
        '<button class="acct-btn acct-secondary" id="acctCodeBack">Different email</button>' +
      '</div>' +
      '<div class="acct-note">Each code works once and expires after a while. Use the newest email if you get more than one.</div>';
    var codeEl = body.querySelector('#acctCode');
    body.querySelector('#acctCodeVerify').addEventListener('click', doVerifyCode);
    codeEl.addEventListener('keydown', function (e) { if (e.key === 'Enter') doVerifyCode(); });
    body.querySelector('#acctResend').addEventListener('click', doResendCode);
    body.querySelector('#acctCodeBack').addEventListener('click', function () {
      clearPending();
      render();
    });
    startResendCountdown(p.t);
  }

  function startResendCountdown(sentAt) {
    if (resendTimer) { clearInterval(resendTimer); resendTimer = null; }
    function tick() {
      var btn = document.getElementById('acctResend');
      if (!btn) { clearInterval(resendTimer); resendTimer = null; return; }
      var left = RESEND_WAIT_S - Math.floor((Date.now() - sentAt) / 1000);
      if (left > 0) { btn.disabled = true; btn.textContent = 'Resend in ' + left + 's'; }
      else {
        btn.disabled = false; btn.textContent = 'Resend code';
        clearInterval(resendTimer); resendTimer = null;
      }
    }
    tick();
    if (RESEND_WAIT_S - Math.floor((Date.now() - sentAt) / 1000) > 0) resendTimer = setInterval(tick, 1000);
  }

  function doResendCode() {
    var p = readPending();
    var err = document.getElementById('acctErr');
    var btn = document.getElementById('acctResend');
    if (!p) { render(); return; }
    btn.disabled = true; btn.textContent = 'Sending…'; err.textContent = '';
    MC_SB.sendCode(p.email).then(function () {
      writePending(p.email);
      err.textContent = '';
      startResendCountdown(Date.now());
    }).catch(function (e) {
      err.textContent = sendErrorText(e);
      btn.disabled = false; btn.textContent = 'Resend code';
    });
  }

  function doVerifyCode() {
    var p = readPending();
    var err = document.getElementById('acctErr');
    var btn = document.getElementById('acctCodeVerify');
    if (!p) { render(); return; }
    var code = (document.getElementById('acctCode').value || '').replace(/\D/g, '');
    if (code.length < 6) { err.textContent = 'Enter the full code from the email.'; return; }
    btn.disabled = true; btn.textContent = 'Signing in…'; err.textContent = '';
    MC_SB.verifyCode(p.email, code).then(function () {
      clearPending();
      return onSignedIn();
    }).catch(function (e) {
      var m = (e && e.message) ? e.message : '';
      if (MC_SB.sdkLoadFailed) m = 'Sign-in needs an internet connection — you’re currently offline. Try again once you’re back online.';
      else if (/expired|invalid|otp/i.test(m)) m = 'That code is wrong or has expired. Use the newest email, or tap Resend code.';
      else m = m || 'Sign-in failed. Try again.';
      err.textContent = m;
      btn.disabled = false; btn.textContent = 'Sign in';
    });
  }

  function doSignOut() {
    // Fleet audit B-SEC-005: a shared or handed-down phone. The workouts stay
    // in the account either way; this only decides whether they stay on the
    // phone too. mc-sync.js asks again if a different account signs in here.
    var ask = window.MC_SHEET && MC_SHEET.confirm
      ? MC_SHEET.confirm('Also remove your workouts from this phone? They stay in your account and come back when you sign in again.', { ok: 'Remove from phone', cancel: 'Keep on phone', danger: true })
      : Promise.resolve(false);
    ask.catch(function () { return false; }).then(function (clear) {
      var before = (clear && window.MC_SYNC && MC_SYNC.clearAccountData) ? MC_SYNC.clearAccountData() : Promise.resolve();
      return before.catch(function () { return false; }).then(function (gone) {
        if (!clear || gone) return signOutNow();
        // Something here is not in the account yet, so nothing was removed.
        return MC_SHEET.confirm('Some of your training on this phone hasn\u2019t reached your account yet, so nothing was removed. Get a signal and try again, or sign out and leave it on this phone.', { ok: 'Sign out, keep it here', cancel: 'Stay signed in' })
          .then(function (go) { if (go) signOutNow(); });
      });
    });
  }
  function signOutNow() {
    MC_SB.signOut().then(function () {
      // full reload gives a clean signed-out state and stops the sync loop
      try { sessionStorage.removeItem('mc_sync_reloaded'); } catch (e) {}
      location.reload();
    }).catch(function () { location.reload(); });
  }

  function paintButton(btn) {
    if (currentUserObj) { btn.textContent = initials(currentUserObj.email); btn.classList.add('acct-on'); }
    else { btn.textContent = '👤'; btn.classList.remove('acct-on'); }
  }

  function updateButtons() { buttons.forEach(paintButton); }

  // Called by cookbook-home.js each time the Home top bar is (re)built.
  function mount(container) {
    injectStyles();
    buttons = buttons.filter(function (b) { return document.contains(b); });
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'home-account-btn';
    btn.setAttribute('aria-label', 'Account');
    btn.addEventListener('click', openSheet);
    paintButton(btn);
    container.appendChild(btn);
    buttons.push(btn);
  }

  MC_SB.ready
    .then(function (c) { return c ? MC_SB.currentUser() : null; })
    .then(function (u) { currentUserObj = u; updateButtons(); })
    .catch(function () {});

  // `open` lets Home's stale-backup nudge send the cook straight here (G6).
  window.MCAccount = { mount: mount, open: openSheet };
})();
