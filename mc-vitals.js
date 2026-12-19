/* ==========================================================================
   mc-vitals.js — manual daily wellness entry (flagship-immersive-roadmap.md H3)
   --------------------------------------------------------------------------
   Store: localStorage 'mc_vitals_v1' — append-only [{id:<iso>, date,
   restingHr, sleepHrs, readiness, source:'manual'}], synced via mc-sync.js
   'arrayById' (same pattern as mc_body_v1). One entry per log; all three
   fields are optional per entry.

   NOT the same thing as the daily_health Supabase table, and audit P2-06 read
   it that way — "two homes for one signal", with a recommendation to point
   this client at that table or retire it. Measured against the live schema,
   they are two DIFFERENT signals: daily_health's columns are all
   device-measured (steps, resting_heart_rate, hrv_ms, sleep_hours,
   active_calories) and this store is a manual self-report. Two of five fields
   overlap; `readiness` is subjective with no device equivalent, and steps /
   HRV / active calories have no manual one. The `source:'manual'` stamped on
   every entry above is this design anticipating the second source rather than
   duplicating it. daily_health is the WEARABLE ingest H3 deferred pending a
   platform-support spike; see supabase/daily-health.sql for the full record.

   Deliberately NOT wired into mc-readiness.js's per-muscle recovery formula
   — that function is real, already tested (tools/test-mc-readiness.js) and
   consumed everywhere (dashboard readiness board, mc-quick-pump.js's Full
   Body balancing, the Stats hub's Recovery mode, exercise-card freshness
   dots), so changing its math is its own, separately-verified follow-up per
   this phase's locked AskUserQuestion decision. recoveryScore() below reads
   ONLY this store — never mc_workout_log_v1 — so it cannot silently
   influence any of those consumers.

   window.MC_VITALS.log(entry)      append a manual entry, arms mc-sync push
   window.MC_VITALS.latest()        most recent entry, or null
   window.MC_VITALS.recoveryScore() 0-100 reading from the latest entry alone,
     or null with no entry logged yet (never a fabricated number)
   ========================================================================== */
(function () {
  if (window.MC_VITALS) return;

  var KEY = 'mc_vitals_v1';

  function read() {
    try { return JSON.parse(localStorage.getItem(KEY) || '[]') || []; }
    catch (e) { return []; }
  }
  // Council audit cleanup: a failed write of athlete data used to vanish in an
  // empty catch. MC_LOG.writeStore (mc-log-read.js) shows the storage-full
  // banner and records it in Diagnostics; without that module the old quiet
  // fallback stands. Returns whether the write landed.
  function write(a) {
    var _v = JSON.stringify(a);
    if (window.MC_LOG && typeof window.MC_LOG.writeStore === 'function') return window.MC_LOG.writeStore(KEY, _v);
    try { localStorage.setItem(KEY, _v); return true; } catch (e) { return false; }
  }

  function log(entry) {
    var iso = new Date().toISOString();
    var e = { id: iso, date: iso, source: 'manual' };
    if (entry && entry.restingHr != null) e.restingHr = entry.restingHr;
    if (entry && entry.sleepHrs != null) e.sleepHrs = entry.sleepHrs;
    if (entry && entry.readiness != null) e.readiness = entry.readiness;
    var a = read();
    a.unshift(e);
    write(a.slice(0, 1000));
    try { if (window.MC_SYNC && MC_SYNC.push) MC_SYNC.push(); } catch (e2) {}
    return e;
  }

  function latest() {
    var a = read();
    return a.length ? a[0] : null;
  }

  // Bounded 0-100 reading from the latest entry alone. readiness (1-5,
  // self-reported) is the anchor when logged (1->20 ... 5->100); sleepHrs
  // nudges +/-15 around an 8h baseline (clamped). restingHr is informational
  // only and does not move the score — moving it would need a personal
  // baseline history this phase deliberately doesn't build (a single reading
  // means nothing without one to compare against). No entry at all -> null.
  /* Fleet audit B-TRUTH-003: a months-old entry was shown, undated, as
     today's recovery, on Home and in the Readiness Brief. A score is read
     only from an entry logged in the last 36 hours. */
  var FRESH_MS = 36 * 3600 * 1000;
  function current(now) {
    var e = latest();
    if (!e) return null;
    var t = Date.parse(e.date || e.id);
    if (!isFinite(t) || (now == null ? Date.now() : now) - t > FRESH_MS) return null;
    return e;
  }

  function recoveryScore() {
    var e = current();
    if (!e) return null;
    var score = (e.readiness != null) ? e.readiness * 20 : 70;
    if (e.sleepHrs != null) score += Math.max(-15, Math.min(15, (e.sleepHrs - 8) * 6));
    return Math.round(Math.max(0, Math.min(100, score)));
  }

  // command-center-roadmap.md PR 2: the score's parts, for the Recovery
  // sheet. Built from the same arithmetic as recoveryScore() above and checked
  // against it, so the sheet adds up to the ring.
  function explain() {
    var e = current();
    if (!e) return null;
    var parts = [];
    var base = (e.readiness != null) ? e.readiness * 20 : 70;
    parts.push(e.readiness != null
      ? { label: 'How ready you said you felt', value: e.readiness + ' of 5', effect: base, base: true }
      : { label: 'No readiness answer', value: 'starts at 70', effect: 70, base: true });
    if (e.sleepHrs != null) {
      var nudge = Math.round(Math.max(-15, Math.min(15, (e.sleepHrs - 8) * 6)));
      parts.push({ label: 'Sleep, against 8 hours', value: e.sleepHrs + ' h', effect: nudge });
    }
    if (e.restingHr != null) parts.push({ label: 'Resting heart rate', value: e.restingHr + ' bpm', effect: 0, info: true });
    return { score: recoveryScore(), date: e.date, parts: parts };
  }

  window.MC_VITALS = { log: log, latest: latest, current: current, recoveryScore: recoveryScore, explain: explain };
})();
