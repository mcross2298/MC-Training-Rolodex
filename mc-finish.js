/* mc-finish.js — Finish-Workout module (extracted from the per-page copy).
   Contracts kept: window._FW, mc_workout_log_v1 entry shape. */
/* ── FINISH-WORKOUT MODULE ── */
(function(){

  // ---- cluster reps: one implementation, in mc-log-read.js (audit P2-08) ---
  // Resolved LAZILY, never captured at parse time: <script> order across ~140
  // pages does not guarantee mc-log-read.js has run when this file parses.
  // These are thin delegators, not a second copy of the arithmetic — the same
  // shape this file already uses for logs()/setsOf(), and the reason
  // check-single-impl.js is not the right tool for them.
  function _mcLog() {
    if (typeof window !== 'undefined' && window.MC_LOG) return window.MC_LOG;
    try { return require('./mc-log-read.js'); } catch (e) { return null; }
  }
  function repsTotal(v) { var L = _mcLog(); return L ? L.repsTotal(v) : 0; }
  // Fleet audit B-WIRE-005: athlete-data writes on the Finish path used to sit
  // in empty catches, so a full device lost the session summary, the set-log
  // cleanup or the activity mark with no message. MC_LOG.writeStore shows the
  // storage-full banner and records the failure in Diagnostics; without it
  // the plain write (and its caller's catch) stand, as before.
  function putStore(key, value) {
    var L = _mcLog();
    if (L && typeof L.writeStore === 'function') return L.writeStore(key, value);
    localStorage.setItem(key, value); return true;
  }

  function repsTop(v)   { var L = _mcLog(); return L ? L.repsTop(v) : 0; }
  // FIX-06 (roadmap Phase 5.1): mc_setlog_v1's session key carries a year now.
  // This file reads that store in three places through its OWN copy of the
  // read, not mc-setlog.js's st(), so it upgrades a legacy year-less label
  // here before comparing. It is the highest-stakes of the private readers:
  // a mismatch does not misgrade a suggestion, it banks a finished workout
  // with ZERO sets and discards nothing. Same two delegators as above, so
  // there is one implementation of the day key in the tree, not a second.
  // The open workout's day, not the clock's: MC_LOG.sessionDay(). Held for the
  // length of a finish or discard, because banking the sets is what ends it.
  var _heldDay = null;
  function holdDay(fn) {
    return function () {
      _heldDay = dayToday();
      try { return fn.apply(this, arguments); } finally { _heldDay = null; }
    };
  }
  function dayToday() {
    if (_heldDay) return _heldDay;
    var L = _mcLog();
    return (L && L.sessionDay) ? L.sessionDay(pageId)
      : new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  }
  function datedSessions(arr) {
    var L = _mcLog();
    return (L && L.normalizeSessions) ? L.normalizeSessions(arr) : (arr || []);
  }
  var SL_KEY='mc_setlog_v1';
  var SS_KEY='mc_session_summary_v1';
  // Same absolute cross-app URL mc-macros.js's Nutrition tab already deep-links
  // to (roadmap B3) — this file is loaded on ~75 workout pages, not just
  // dashboard.html, so the relative-path MARKET:STRIP swap that dashboard.html's
  // nav icon uses isn't practical here; the absolute URL works unchanged in
  // both the standalone build and the Rolodex market mount.
  var COOKBOOK_URL='https://mcross2298.github.io/Mikes-Cookbook/index.html';
  var startTime=Date.now();
  // MC_PID_OVERRIDE namespaces custom program/workout runners (run-program.html)
  // so each saved day keeps its own history instead of colliding on the filename
  var pageId=(window.MC_PID_OVERRIDE||location.pathname.split('/').pop().replace('.html',''));

  // Get workout name from page title
  function getWorkoutName(){
    var t=document.title||pageId;
    return t.replace(' — MC Training','').replace(/^P?MC — /,'');
  }

  // Get duration string
  // From when the workout began, not when this page last loaded: the first of
  // its sets, the live session's own start, or this page load if that came
  // before either and nothing has been finished on it since.
  var finishedAt=0;
  function workoutStart(first){
    var a=[first,window.MCSession&&MCSession.startedTs].filter(function(t){return t>0&&t>finishedAt;});
    if(startTime>finishedAt)a.push(startTime);
    return a.length?Math.min.apply(null,a):Date.now();
  }
  function getDuration(first,last){
    var mins=Math.round(((last||Date.now())-(last?first:workoutStart(first)))/60000);
    if(mins<1)return '<1 min';
    return mins+' min';
  }

  // ---- what counts as "this workout" (S5c-0) ------------------------------
  // A multi-day program page holds EVERY day of the block in the DOM at once,
  // so a document-wide checkbox count sizes the whole block instead of the
  // session. Finishing all 43 sets of Day 1 on mm-p1.html read "43 / 172", and
  // done>=total (the auto-open Finish modal) needed all four days in one
  // sitting. 23 of the 78 pages loading this module render more than one day;
  // the worst page holds 767 set rows across 26 days.
  //
  // Scope is therefore the OPEN day(s) — summed, because most engines let two
  // sit open at once, while a couple are true accordions). A page with no
  // .day-card at all scopes to the document, which is what single-day pages
  // were already doing correctly.
  var UNIT_SEL_FW='.ex-card, .ss-ex, .ex-item';
  function scopeRoots(){
    if(!document.querySelector('.day-card'))return [document.querySelector('.week-panel.active')||document];   // a page holding every week counts the open one
    var open=[].slice.call(document.querySelectorAll('.day-card.open'));
    if(open.length)return open;
    // Every day closed but sets already logged (the athlete collapsed the day
    // mid-session): stay on the day they actually worked rather than dropping
    // the bar to "0 / 0" and appearing to lose their session.
    return [].slice.call(document.querySelectorAll('.day-card')).filter(function(d){
      return d.querySelector('.set-check.done');
    });
  }
  function eachInScope(sel){
    var out=[];
    scopeRoots().forEach(function(root){
      [].push.apply(out,[].slice.call(root.querySelectorAll(sel)));
    });
    return out;
  }

  // Count checked sets — DOM-derived, narrowed to the same scope. Deliberately
  // NOT read from mc_setlog_v1: save() runs on check but is not cleared on
  // uncheck, so a store-derived count would over-report every unchecked set.
  function getCheckedSets(){
    return eachInScope('.set-check.done').length;
  }
  // Total comes from the PRESCRIPTION, not from rendered checkboxes, so it is
  // right whether or not a card's logger has been built (which is what makes
  // A-14's lazy build safe). Falls back to counting the DOM where mc-setlog.js
  // isn't loaded or a page ships its own logger.
  function getTotalSets(){
    var planned=window.MCSetlogUtil&&MCSetlogUtil.plannedSetCount;
    if(!planned)return eachInScope('.set-check').length;
    var units=eachInScope(UNIT_SEL_FW);
    if(!units.length)return eachInScope('.set-check').length;
    var n=0;
    units.forEach(function(u){
      var c=MCSetlogUtil.plannedSetCount(u);
      // a unit mc-setlog.js doesn't build (page-native logger) still counts
      // whatever checkboxes it did render
      n+=c||u.querySelectorAll('.set-check').length;
    });
    return n;
  }

  // The sets this workout banks: every set logged on this page today, under
  // its lift's name, with PRs marked against every earlier session of that
  // lift on any page (R4 / D-11, G-03). The rules live in mc-log-read.js's
  // sessionSets() since command-center-roadmap.md PR 4, so the automatic
  // finish on Home banks a session exactly the way this button does.
  // A set a finished workout already holds (this one, an earlier one today, or
  // the same one finished on another phone) is not banked twice, and a page's
  // workouts are kept apart (sessionGroups()).
  function setStore(){
    try{return JSON.parse(localStorage.getItem(SL_KEY)||'{}')||{};}catch(e){return {};}
  }
  function getGroups(){
    try{
      var L=_mcLog();
      return (L&&L.sessionGroups)?L.sessionGroups(setStore(),pageId,dayToday(),L.splitOf()):[];
    }catch(e){return[];}
  }
  function anyToday(){
    try{return _mcLog().sessionSets(setStore(),pageId,dayToday()).length>0;}catch(e){return false;}
  }
  // What Log workout saves and Exit & discard throws away: every unfinished set
  // of today on this page, including a day, tab or lift that is not on screen.
  function getPendingSets(){
    var n=getGroups().reduce(function(t,g){return t+g.sets.length;},0);
    return n||(anyToday()?0:getCheckedSets());
  }

  // ── recap helpers (Phase 5: Finish-Workout payoff) ──────────────────────
  function esc(s){
    return String(s).replace(/[&<>"]/g,function(c){
      return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c];
    });
  }
  function sessionTonnage(sets){
    var t=0;
    (sets||[]).forEach(function(s){
      // P2-08: a cluster set stores one value per mini-set ("5+5+6") and
      // parseInt stops at the first '+', so tonnage counted a third of it.
      var w=parseFloat(s.weight)||0, r=repsTotal(s.reps);
      t+=w*r;
    });
    return t;
  }
  function fmtLb(n){ return Math.round(n).toLocaleString('en-US'); }
  // Beyond the fixes D5: a finished figure counts up from 0 instead of
  // jumping. Motion off (Settings or the OS) writes the final figure at once.
  function motionOff(){
    var de=document.documentElement;
    return de.getAttribute('data-motion')==='off'||
      !!(window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }
  function countUp(el,to,fmt){
    if(!el)return;
    fmt=fmt||function(n){return String(Math.round(n));};
    if(motionOff()||!(to>0)){el.textContent=fmt(to);return;}
    var t0=null,dur=600;
    function step(t){
      if(t0===null)t0=t;
      var k=Math.min((t-t0)/dur,1),e=1-Math.pow(1-k,3);
      el.textContent=fmt(to*e);
      if(k<1)requestAnimationFrame(step);
    }
    el.textContent=fmt(0);
    requestAnimationFrame(step);
  }
  // Dynamic "1 sec" / "45 sec" / "1h 12m" duration text for the exit-dialog
  // stats row — distinct from getDuration() above, whose coarser "<1 min"/"N
  // min" format is a stored field on the mc_workout_log_v1 entry and must
  // stay byte-stable for existing history readers.
  function fmtElapsed(ms){
    var s=Math.max(0,Math.round(ms/1000));
    if(s<60)return s+' sec';
    var m=Math.floor(s/60);
    if(m<60)return m+' min';
    var h=Math.floor(m/60);
    return h+'h '+(m%60)+'m';
  }
  // PR'd exercises with the best (heaviest) PR weight each.
  function prSpotlight(sets){
    var best={};
    (sets||[]).forEach(function(s){
      if(!s.pr)return;
      var w=parseFloat(s.weight)||0, nm=s.name;
      if(!(nm in best)||w>best[nm])best[nm]=w;
    });
    return Object.keys(best).map(function(nm){return {name:nm,weight:best[nm]};});
  }

  // Bug: mc-summary.js's live 'daily' snapshot (mc_daily_v1, todayKey()+'|'+PID)
  // was never cleared once a workout was actually Finished and banked here,
  // so the same session could show up twice in Workout Logs — a real
  // finished card plus a stale "in progress" ghost for the same day that
  // never goes away on its own. Clear today's entry for this page the
  // moment it's superseded by a real banked log.
  var DAILY_KEY='mc_daily_v1';
  function clearTodaysDailyEntry(){
    try{
      var store=JSON.parse(localStorage.getItem(DAILY_KEY)||'{}');
      var k=dayToday()+'|'+pageId;
      if(k in store){ delete store[k]; putStore(DAILY_KEY,JSON.stringify(store)); }
    }catch(e){}
  }

  // Save to workout log
  var emptySave=false;   // an empty workout saved on purpose: History only
  function saveWorkouts(){
    var gs=getGroups();
    if(!gs.length)gs=[null];
    // Newest last, a millisecond apart, so each has its own id.
    var now=Date.now();
    var out=gs.map(function(g,i){return saveWorkout(g,new Date(now-(gs.length-1-i)),i===gs.length-1);});
    finishedAt=now;
    clearTodaysDailyEntry();
    return out;
  }
  // The workout after this one, in the order the page itself lists them (value
  // stream row 39). Home has no schedule for most programs, so it used to match
  // program labels against workout names and point at the wrong split. Saved on
  // the entry, so it follows the workout to another phone. null: no order here.
  function nextUp(g,here){
    try{
      if(g&&here&&here.split&&g.split&&g.split!==here.split)return null;
      if(here&&here.prog)return null;                     // a scheduled program has its own day
      if(typeof window.MC_NEXT_WORKOUT==='function')return window.MC_NEXT_WORKOUT()||null;
      if(typeof DATA==='undefined'||typeof openDayIdx==='undefined'||openDayIdx===null)return null;
      var weeks=DATA.weeks||null, wi=0;
      if(weeks)weeks.forEach(function(w,i){if(w.id===activeWeek)wi=i;});
      var last=weeks?weeks.length-1:0;
      for(var w=wi;w<=last+(weeks?0:1);w++){
        var days=weeks?weeks[w].days:DATA.days;
        for(var i=(w===wi?openDayIdx+1:0);i<days.length;i++){
          var d=days[i];
          if(!d.exercises||!d.exercises.length||(d.type&&d.type!=='training')||(typeof freqIsRest==='function'&&freqIsRest(d)))continue;
          var v={d:i}; if(weeks)v.w=weeks[w].id;
          return {t:(weeks&&weeks.length>1?(weeks[w].label||'')+' · ':'')+(d.session||d.name),
                  href:pageId+'.html?resume='+encodeURIComponent(JSON.stringify(v))};
        }
      }
    }catch(e){}
    return null;
  }
  function saveWorkout(g,when,isLast){
    var sets=g?g.sets:[];
    var prs=prSpotlight(sets).length;   // one per lift, however many sets beat the old best
    var L=_mcLog(), filed=(L&&L.filedAt)?L.filedAt(when,dayToday()):when;
    var iso=filed.toISOString();
    var entry={
      id:pageId+'|'+iso,   // dedupe key for cross-device sync (mc-sync.js)
      pageId:pageId,
      workoutName:getWorkoutName(),
      date:iso,
      time:new Date().toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit'}),
      duration:getDuration(g&&g.first,isLast?0:g.last),
      sets:sets,
      prs:prs,
      setsChecked:g?sets.length:getCheckedSets()
    };
    if(filed!==when)entry.endedAt=when.toISOString();
    if(g&&g.style)entry.style=g.style;   // trained in a style (mc-style.js); absent is as written
    // History redesign H1: the split this session trained ("Chest", "Push"),
    // so History can title the card by the day lifted, not the page. Extra
    // fields ride along in sync and the archive (R7's lossless compact form).
    try{
      var sp=g&&g.split?g:_mcLog().splitOf&&_mcLog().splitOf();
      if(sp&&sp.split){
        entry.split=sp.split;
        if(sp.prog){entry.prog=sp.prog;entry.week=sp.week;entry.day=sp.day;}
      }
    }catch(e){}
    if(emptySave)entry.empty=true;   // no day done, no streak: mc-program-day.js, MC_LOG.trainedDays()
    if(isLast&&!emptySave){var nx=nextUp(g,(_mcLog().splitOf&&_mcLog().splitOf())||null);if(nx)entry.next=nx;}
    // Phase 5.3: banking a finished workout is the single write in this app
    // it is least acceptable to lose silently, so it goes through the shared
    // guarded writer and a full device says so. Flagship readiness R1 (D-38):
    // MC_LOG.appendWorkout() is the one append for this store — it guards
    // the shape (L-03), keeps the newest 200 and archives the rest (R7) and warns.
    try{ _mcLog().appendWorkout(entry); }catch(e){}
    return entry;
  }

  // ── CI initiative roadmap Phase 3 / Initiative 03 ("The Refuel Handoff")
  // — mc_session_summary_v1: { "<entry.id>": {date,dayType,kcal,strain,
  // proteinTarget,muscles,ts} }, one record per finished session, registered
  // in mc-sync.js under the same 'dictByTs' strategy as mc_daily_v1/
  // mc_plan_targets_v1 (union keys, greater ts wins on conflict). Keyed by
  // entry.id (pageId+'|'+iso, the same dedupe key mc_workout_log_v1 already
  // uses) rather than date|pageId, since a real two-a-day should keep two
  // distinct summaries — unlike mc-strain.js's daily aggregate, this is a
  // per-SESSION record.
  //
  // dayType reuses mc-macros.js's push/pull/legs/core buckets, but classifies
  // via mc-muscle-map.js's MC_MUSCLES (already loaded on every page that
  // loads this file, since mc-setlog.js — a hard dependency of getSessionSets()
  // above — pulls it in fleet-wide) rather than mc-bridge.js's catalog-name
  // lookup, which is dashboard-only. Two different classifiers landing in the
  // same 4-bucket vocabulary is intentional here: mc-bridge.js's version
  // answers "what's today's AGGREGATE day type across every session logged
  // today," which needs the catalog-driven, page-independent view; this
  // answers "what was THIS session," which only needs the sets already on
  // the page.
  var DAY_TYPE_BUCKET = {
    chest:'push', shoulders:'push', triceps:'push',
    back:'pull', biceps:'pull', forearms:'pull',
    legs:'legs', calves:'legs',
    core:'core'
  };
  function sessionMuscles(sets){
    var seen={}, out=[];
    (sets||[]).forEach(function(s){
      if(!window.MC_MUSCLES)return;
      var id=MC_MUSCLES.classify(s.name).id;
      if(id==='other'||seen[id])return;
      seen[id]=1;out.push(id);
    });
    return out;
  }
  function sessionDayType(sets){
    if(!window.MC_MUSCLES)return null;
    var counts={};
    (sets||[]).forEach(function(s){
      var bucket=DAY_TYPE_BUCKET[MC_MUSCLES.classify(s.name).id];
      if(bucket)counts[bucket]=(counts[bucket]||0)+1;
    });
    var best=null,bestN=0;
    Object.keys(counts).forEach(function(b){if(counts[b]>bestN){best=b;bestN=counts[b];}});
    // same 3-set majority floor mc-bridge.js's todaysDayType() uses, so a
    // stray isolation set can't mislabel the whole session
    return bestN>=3?best:null;
  }
  function saveSessionSummary(entry){
    try{
      var summary={
        date:entry.date,
        dayType:sessionDayType(entry.sets),
        kcal:(window.MC_STRAIN&&MC_STRAIN.session)?MC_STRAIN.session(entry).kcal:0,
        strain:(window.MC_STRAIN&&MC_STRAIN.today)?MC_STRAIN.today().strain:null,
        proteinTarget:(window.MC_STRAIN&&MC_STRAIN.proteinTarget)?MC_STRAIN.proteinTarget():null,
        muscles:sessionMuscles(entry.sets),
        ts:Date.now()
      };
      var store=JSON.parse(localStorage.getItem(SS_KEY)||'{}');
      store[entry.id]=summary;
      putStore(SS_KEY,JSON.stringify(store));
    }catch(e){}
  }

  // Update progress display + auto-trigger the Finish flow the moment every
  // set is logged. Guarded on the done<total -> done>=total TRANSITION only
  // (wasComplete), so this fires once — not on every render pass while the
  // workout stays complete, and never again after the workout is saved.
  var wasComplete=false;
  function updateProgress(){
    var done=getCheckedSets();
    var total=getTotalSets();
    var el=document.getElementById('fwProgress');
    // Write ONLY on change (A-2's rule). This function is now also driven by
    // MC_SCAN, whose observer watches childList on body — so an unconditional
    // textContent write here queues a record, which schedules another scan,
    // which writes again. Measured as a real feedback loop before this guard:
    // steady-state mutation records 15 -> 53.9/s and querySelectorAll
    // 291.7 -> 927.1/s. Same output, no write when the readout has not moved.
    // Compact form: this readout now lives in the 390px session toolbar, where
    // 'done / total sets' left only 4px of slack and a three-digit total would
    // have overflowed. The button's aria-label carries the full meaning.
    var txt=done+'/'+total;
    if(el&&el.textContent!==txt){
      el.textContent=txt;
      // UX hybrid A, PR 2: the toolbar's ring fills with the same ratio. Set
      // inside the on-change branch, so it obeys the write-on-change rule.
      el.style.setProperty('--mcs-pct',String(total>0?Math.round(done*100/total):0));
    }
    // P2-07: an aria-label OVERRIDES the element's own text, so the numbers
    // above were never announced — a screen reader heard "sets completed" with
    // no count at all. This is the same defect card-integration R3 fixed on
    // .mcl-strip, recurring on a different element, so the label is rebuilt
    // with the count rather than left as a static string. Write-on-change for
    // A-2's reason, same as the text above.
    if(el){
      var lbl='Session progress, '+done+' of '+total+' sets completed — open workout summary';
      if(el.getAttribute('aria-label')!==lbl)el.setAttribute('aria-label',lbl);
    }
    // M3c: a session is "active" the moment the first set is logged -- not when
    // the page loads. Until then the athlete is still browsing and the nav is
    // how they browse. classList.toggle with an explicit boolean is idempotent,
    // so this queues no mutation record once the state settles (A-2's rule).
    document.body.classList.toggle('mc-in-session', done>0);
    var isComplete=total>0&&done>=total;
    if(isComplete&&!wasComplete&&!window._FW.finished){
      var modal=document.getElementById('fwModal');
      var already=modal&&modal.classList.contains('open');
      if(!already)window._FW.open();
    }
    wasComplete=isComplete;
  }

  // Build the bottom bar HTML — Finish Workout is the primary action;
  // Workout Summary lives directly underneath it as the secondary one
  // (mc-summary.js appends its button into this bar right after fw-btn).
  var barHTML='<div class="fw-bar" id="fwBar">'+
    '<button class="fw-btn" onclick="_FW.open()">Finish / Exit</button>'+
    '<span class="fw-progress" id="fwProgress">0 / 0 sets</span>'+
    '</div>';

  // Build modal HTML — this IS the exit-confirmation pull-up: opening it
  // (whether by tapping the bar button or via the auto-trigger above)
  // already populates the Total time / Total sets stats below.
  var modalHTML='<div class="fw-modal-overlay" id="fwModal">'+
    '<div class="fw-modal">'+
      '<div class="fw-modal-title">Finish and log workout?</div>'+
      "<div class=\"fw-modal-sub\">Log your workout to complete it and track your progress. If you exit, your workout won't be recorded.</div>"+
      '<div class="fw-stats-row">'+
        '<div class="fw-stat-cell"><div class="fw-stat-val" id="fwStatTime">0 sec</div><div class="fw-stat-lbl">Total time</div></div>'+
        '<div class="fw-stat-cell"><div class="fw-stat-val" id="fwStatSets">0 sets</div><div class="fw-stat-lbl">Total sets</div></div>'+
      '</div>'+
      '<div class="fw-modal-btns" id="fwModalBtns">'+
        '<button class="fw-cancel" onclick="_FW.discard()">Exit &amp; discard</button>'+
        '<button class="fw-confirm" onclick="_FW.confirm()">Log workout</button>'+
      '</div>'+
    '</div>'+
  '</div>';

  // Celebratory "Session Complete" recap shown after Log Workout.
  var doneHTML='<div class="fw-modal-overlay" id="fwDone">'+
    '<div class="fw-modal fw-done-card">'+
      '<div class="fw-done-ring" id="fwDoneRing"></div>'+
      '<div class="fw-done-title" id="fwDoneTitle">Session Complete</div>'+
      '<div class="fw-done-sub" id="fwDoneSub"></div>'+
      '<div class="fw-done-track" id="fwDoneTrack"></div>'+
      '<div class="fw-strain-wrap" id="fwStrainWrap"></div>'+
      '<div class="fw-muscle-wrap" id="fwMuscleWrap"></div>'+
      '<div class="fw-done-prs" id="fwDonePRs"></div>'+
      '<div class="fw-refuel-wrap" id="fwRefuelWrap"></div>'+
      '<button class="fw-confirm" style="flex:none;width:100%;" onclick="_FW.doneClose()">Done</button>'+
    '</div>'+
  '</div>';

  function injectDoneCss(){
    if(document.getElementById('fwDoneCss'))return;
    var st=document.createElement('style');st.id='fwDoneCss';
    st.textContent=
      '.fw-done-card{text-align:center;}'+
      '.fw-done-ring{position:relative;width:96px;height:96px;margin:0 auto 10px;animation:fwPop .5s ease-out;}'+
      '.fw-done-ring svg{display:block;transform:rotate(-90deg);}'+
      '.fw-done-ring-c{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;}'+
      '.fw-done-ring-v{font-size:22px;font-weight:900;color:#fff;line-height:1;font-variant-numeric:tabular-nums;}'+
      '.fw-done-ring-v small{font-size:13px;font-weight:800;color:#a8a196;}'+
      '.fw-done-ring .fw-done-lbl{margin-top:3px;letter-spacing:0;text-transform:none;font-size:13px;color:#a8a196;}'+
      '.fw-done-track:not(:empty){margin:-6px auto 16px;max-width:240px;}'+
      'html[data-motion="off"] .fw-done-ring{animation:none;}'+
      '@keyframes fwPop{0%{transform:scale(.5);opacity:0}60%{transform:scale(1.15)}100%{transform:scale(1)}}'+
      '.fw-done-arc{animation:fwSweep .7s ease-out;}@keyframes fwSweep{from{stroke-dasharray:0 264;}}'+
      '.fw-vh{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;}'+
      '.fw-done-title{font-size:22px;font-weight:900;letter-spacing:-0.02em;color:#fff;}'+
      '.fw-done-sub{font-size:13px;color:#797267;font-weight:700;margin:2px 0 16px;}'+
      '.fw-strain-wrap:not(:empty){display:flex;flex-direction:column;align-items:center;margin-bottom:16px;}'+
      '.fw-strain-circle{position:relative;width:76px;height:76px;}'+
      '.fw-strain-center{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;}'+
      '.fw-strain-val{font-size:19px;font-weight:900;color:#d4af37;line-height:1.1;text-align:center;}'+
      '.fw-strain-val span{display:block;font-size:9px;font-weight:800;color:#797267;margin-top:2px;letter-spacing:0.02em;}'+
      '.fw-strain-lbl{font-size:11px;font-weight:700;color:#a8a196;margin-top:8px;}'+
      '.fw-muscle-wrap:not(:empty){margin-bottom:16px;}'+
      '.fw-muscle-figs{display:flex;justify-content:center;gap:14px;}'+
      '.fw-muscle-lbl{font-size:11px;font-weight:700;color:#a8a196;margin-top:10px;}'+
      '.fw-muscle-save{margin-top:10px;padding:9px 16px;border-radius:10px;border:1px solid rgba(212,175,55,0.35);'+
        'background:rgba(212,175,55,0.1);color:#f5d76e;font-size:12px;font-weight:800;cursor:pointer;-webkit-tap-highlight-color:transparent;'+
        /* ~34px tall at padding:9px 16px on 12px text -- under the 44px touch
           floor. Same min-height fix base.css's own .back-link uses (W-I2). */
        'min-height:44px;display:inline-flex;align-items:center;box-sizing:border-box;}'+
      '.fw-muscle-save:active{transform:scale(0.97);}'+
      '.fw-done-lbl{font-size:13px;font-weight:700;color:#a8a196;}'+
      '.fw-done-prs:not(:empty){margin-bottom:16px;}'+
      '.fw-done-prs-title{font-size:11px;font-weight:800;letter-spacing:0.1em;text-transform:uppercase;color:#d4af37;margin-bottom:8px;}'+
      '.fw-pr-chip{display:flex;align-items:center;gap:10px;margin:6px 0;padding:8px 12px;border-radius:12px;background:rgba(212,175,55,0.10);border:1px solid rgba(212,175,55,0.30);color:#f5d76e;font-size:13px;font-weight:800;text-align:left;}'+
      '.fw-pr-medal{flex:0 0 auto;width:28px;height:28px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:linear-gradient(135deg,#e9cb7d,#c79c4f);color:#1a1409;font-size:13px;font-weight:900;box-shadow:0 0 0 2px rgba(212,175,55,0.35);}'+
      '.fw-pr-name{flex:1 1 auto;min-width:0;overflow-wrap:anywhere;}'+
      '.fw-pr-w{flex:0 0 auto;font-variant-numeric:tabular-nums;}'+
      /* Roadmap Phase 4 step 5: the one ask, shown under the records it is
         about. Both controls clear the 44px touch floor — the H2/H3/H4
         buttons missed it by reusing classes whose padding base.css scopes
         elsewhere (PR #331), so these carry their own min-height. */
      '.fw-push-offer{margin-top:14px;padding-top:12px;border-top:1px solid rgba(255,255,255,0.08);}'+
      '.fw-push-line{font-size:12px;font-weight:700;color:#d9d3c8;margin-bottom:9px;}'+
      '.fw-push-offer button{min-height:44px;padding:0 14px;margin:0 4px;border-radius:10px;font-size:12px;font-weight:800;cursor:pointer;-webkit-tap-highlight-color:transparent;}'+
      '.fw-push-yes{background:rgba(212,175,55,0.16);border:1px solid rgba(212,175,55,0.45);color:#f5d76e;}'+
      '.fw-push-no{background:transparent;border:1px solid rgba(255,255,255,0.14);color:#a8a196;}'+
      '.fw-refuel-wrap:not(:empty){margin-bottom:16px;padding:14px;border-radius:14px;background:rgba(212,175,55,0.08);border:1px solid rgba(212,175,55,0.25);text-align:left;}'+
      '.fw-refuel-title{font-size:11px;font-weight:800;letter-spacing:0.1em;text-transform:uppercase;color:#d4af37;}'+
      '.fw-refuel-sub{font-size:13px;font-weight:700;color:#ede7d9;margin-top:4px;}'+
      '.fw-refuel-btn{display:block;margin-top:10px;padding:11px;border-radius:10px;background:#d4af37;color:#0a0a0a;text-align:center;text-decoration:none;font-size:13px;font-weight:800;}'+
      /* QA cycle 2 (check B): base.css turns .fw-modal cream in light theme,
         and every literal above was written for the dark card -- the title
         measured 1.12:1 (white on cream), Save card 1.19:1, the refuel line
         was invisible. The same jobs, on the light theme's own ink. */
      'html[data-theme="light"] .fw-done-title{color:#1c1a17;}'+
      'html[data-theme="light"] .fw-done-sub,html[data-theme="light"] .fw-done-lbl,html[data-theme="light"] .fw-strain-val span{color:#6b6459;}'+
      'html[data-theme="light"] .fw-strain-lbl,html[data-theme="light"] .fw-muscle-lbl,html[data-theme="light"] .fw-push-no{color:#6b6459;}'+
      'html[data-theme="light"] .fw-strain-val,html[data-theme="light"] .fw-done-prs-title,html[data-theme="light"] .fw-refuel-title{color:#7a5a12;}'+
      'html[data-theme="light"] .fw-muscle-save,html[data-theme="light"] .fw-pr-chip,html[data-theme="light"] .fw-push-yes{color:#6e4f0c;background:rgba(169,118,47,0.10);border-color:rgba(169,118,47,0.40);}'+
      'html[data-theme="light"] .fw-done-ring-v{color:#1c1a17;}'+
      'html[data-theme="light"] .fw-done-ring-v small,html[data-theme="light"] .fw-done-ring .fw-done-lbl{color:#6b6459;}'+
      'html[data-theme="light"] .fw-push-offer{border-top-color:rgba(28,26,23,0.10);}'+
      'html[data-theme="light"] .fw-push-line,html[data-theme="light"] .fw-refuel-sub{color:#2e2a24;}'+
      'html[data-theme="light"] .fw-push-no{border-color:rgba(28,26,23,0.16);}';
    document.head.appendChild(st);
  }

  // Beyond the fixes D3.3: sets logged against sets planned, as a ring.
  function ringHtml(done,planned){
    var light=document.documentElement.getAttribute('data-theme')==='light';
    var tot=Math.max(planned||0,done,1), f=Math.min(done/tot,1);
    var R=42, C=2*Math.PI*R;
    return '<svg width="96" height="96" viewBox="0 0 96 96" aria-hidden="true">'+
        '<circle cx="48" cy="48" r="'+R+'" fill="none" stroke="'+(light?'rgba(28,26,23,0.10)':'rgba(255,255,255,0.08)')+'" stroke-width="8"/>'+
        '<circle class="fw-done-arc" cx="48" cy="48" r="'+R+'" fill="none" stroke="'+(light?'#7a5a12':'#d4af37')+'" stroke-width="8" stroke-linecap="round" '+
          'stroke-dasharray="'+(C*f).toFixed(1)+' '+C.toFixed(1)+'"/>'+
      '</svg>'+
      '<div class="fw-done-ring-c"><div class="fw-done-ring-v"><span class="fw-vh">'+done+'</span><span aria-hidden="true" data-fw-count="'+done+'">'+done+'</span>'+(planned?'<small>/'+planned+'</small>':'')+'</div>'+
      '<div class="fw-done-lbl">sets</div></div>';
  }
  function loadTrack(){
    return new Promise(function(res){
      if(window.MC_TRACK) return res(window.MC_TRACK);
      var t=document.createElement('script');
      t.src='mc-track.js';
      t.onload=function(){res(window.MC_TRACK||null);};
      t.onerror=function(){res(null);};
      document.head.appendChild(t);
    });
  }
  function renderTrack(entry){
    var host=document.getElementById('fwDoneTrack');
    if(!host)return;
    host.innerHTML='';
    if(!entry.prog||!entry.week)return;
    try{ if(!(JSON.parse(localStorage.getItem('mc_program_progress_v1')||'{}')||{})[entry.prog])return; }catch(e){return;}
    loadTrack().then(function(T){
      if(T)host.innerHTML=T.html(T.fromStore(entry.prog,entry.week));
    });
  }
  // CI roadmap Phase 2 / Initiative 01 — session kcal (mc-strain.js's
  // session(), a pure function over the entry just saved) plus today's
  // aggregate 0-21 strain score (today(), which already includes this
  // session — saveWorkout() persisted it to mc_workout_log_v1 before
  // showDone() runs). No-op (leaves the host empty) on any page that hasn't
  // loaded mc-strain.js, or when there's nothing to estimate from yet.
  function renderStrain(entry){
    var wrap=document.getElementById('fwStrainWrap');
    if(!wrap)return;
    wrap.innerHTML='';
    if(!window.MC_STRAIN)return;
    try{
      var s=MC_STRAIN.session(entry);
      if(!s.kcal)return;
      var day=MC_STRAIN.today();
      var pct=day.strain==null?0:Math.round((day.strain/21)*100);
      var ringSvg=window.MC_CHART?MC_CHART.ring(pct,{size:76,stroke:6,color:'#d4af37'}):'';
      var lbl=day.strain==null?'Building your strain baseline':"Today's Strain: "+day.strain+' / 21';
      wrap.innerHTML=
        '<div class="fw-strain-circle">'+ringSvg+
          '<div class="fw-strain-center"><span class="fw-strain-val">'+s.kcal+'<span>kcal</span></span></div>'+
        '</div>'+
        '<div class="fw-strain-lbl">'+lbl+'</div>';
    }catch(e){wrap.innerHTML='';}
  }
  // flagship-immersive-roadmap.md H2 — Post-Session Muscle Map. Static (no
  // stagger animation — this repo's own sandbox can't verify animation
  // timing in a real browser, so a verifiable static render shipped instead
  // of an animation nobody here could actually watch run). Per-group value
  // is this SESSION's own set count normalized to its own max group, same
  // percent-of-max convention mc-stats.js's Volume mode already uses — a
  // single session has no meaningful "0-100 recovery" reading of its own,
  // so this reuses the volume convention, not the readiness one.
  function sessionMuscleData(sets){
    if(!window.MC_MUSCLES)return null;
    var byGroup={};
    (sets||[]).forEach(function(s){
      var g=MC_MUSCLES.classify(s.name);
      if(g.id==='other')return;
      byGroup[g.id]=(byGroup[g.id]||0)+1;
    });
    var ids=Object.keys(byGroup);
    if(!ids.length)return null;
    var max=ids.reduce(function(m,id){return Math.max(m,byGroup[id]);},1);
    var data={};
    ids.forEach(function(id){data[id]=(byGroup[id]/max)*100;});
    return data;
  }
  function renderMuscleReveal(entry){
    var wrap=document.getElementById('fwMuscleWrap');
    if(!wrap)return;
    wrap.innerHTML='';
    if(!window.MC_CHART)return;
    var data=sessionMuscleData(entry.sets);
    if(!data)return;
    wrap.innerHTML=
      '<div class="fw-muscle-figs">'+
        MC_CHART.bodyMap(data,{view:'front',width:96})+
        MC_CHART.bodyMap(data,{view:'back',width:96})+
      '</div>'+
      '<div class="fw-muscle-lbl">Today\'s work, mapped</div>'+
      '<button type="button" class="fw-muscle-save" id="fwMuscleSave">Save card</button>';
    var btn=document.getElementById('fwMuscleSave');
    if(btn)btn.addEventListener('click',function(){saveMuscleCard(entry,data);});
  }
  // Standalone export — deliberately NOT a shared pipeline with
  // mc-wrapped.js's save(): that function is one monolithic draw tied to
  // its own month/year card shape, not a separated export helper, so
  // reusing it would mean refactoring a shipped feature as a prerequisite
  // to this one. Small, real duplication of the canvas.toBlob->share/
  // download plumbing (same pattern as mc-wrapped.js's save()) accepted
  // instead — see this roadmap phase's own AskUserQuestion decision.
  function saveMuscleCard(entry,data){
    if(!window.MC_CHART)return;
    var W=1080,H=1080;
    var cv=document.createElement('canvas');cv.width=W;cv.height=H;
    var ctx=cv.getContext('2d');
    ctx.fillStyle='#0a0a0a';ctx.fillRect(0,0,W,H);
    ctx.textAlign='center';
    ctx.fillStyle='#ffffff';ctx.font='900 54px system-ui';
    ctx.fillText('Session Complete',W/2,110);
    ctx.fillStyle='#d4af37';ctx.font='700 32px system-ui';
    ctx.fillText(String(entry.split||entry.workoutName||'').slice(0,40),W/2,160);

    var figW=340,figH=figW*(330/150);
    var frontImg=new Image(),backImg=new Image(),loaded=0,failed=false;
    function draw(){
      loaded++;
      if(loaded<2)return;
      if(!failed){
        ctx.drawImage(frontImg,W/2-figW-20,220,figW,figH);
        ctx.drawImage(backImg,W/2+20,220,figW,figH);
      }
      ctx.fillStyle='#797267';ctx.font='600 26px system-ui';
      ctx.fillText('MC Training',W/2,H-50);
      cv.toBlob(function(blob){
        var file=new File([blob],'mc-session.png',{type:'image/png'});
        if(navigator.share&&navigator.canShare&&navigator.canShare({files:[file]})){
          navigator.share({files:[file],title:'MC Training — Session Complete'}).catch(function(){});
        }else{
          var a=document.createElement('a');
          a.href=URL.createObjectURL(blob);
          a.download='mc-session.png';
          a.click();
          setTimeout(function(){URL.revokeObjectURL(a.href);},5000);
        }
      },'image/png');
    }
    frontImg.onload=draw;backImg.onload=draw;
    frontImg.onerror=backImg.onerror=function(){failed=true;draw();};
    frontImg.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(MC_CHART.bodyMap(data,{view:'front',width:figW}));
    backImg.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(MC_CHART.bodyMap(data,{view:'back',width:figW}));
  }
  // "The Refuel Handoff" (Phase 3 / Initiative 03) — a one-tap deep link from
  // the Session Complete screen straight into a recipe search sized to what
  // this specific session calls for, reusing the same ?mkcal=&mp=&dt= query
  // contract mc-macros.js's "Cook to hit your remaining macros" link already
  // established (roadmap B3) so the cookbook-side consumer needs no new
  // parsing. proteinTarget() is a single-feeding number (not the day's
  // remaining macros mc-macros.js's version passes), which is exactly what a
  // post-workout refuel search should filter for.
  function renderRefuel(entry){
    var wrap=document.getElementById('fwRefuelWrap');
    if(!wrap)return;
    wrap.innerHTML='';
    if(!window.MC_STRAIN||!MC_STRAIN.proteinTarget)return;
    try{
      var protein=MC_STRAIN.proteinTarget();
      if(!protein)return;
      var kcal=MC_STRAIN.session?MC_STRAIN.session(entry).kcal:0;
      var dt=sessionDayType(entry.sets);
      var href=COOKBOOK_URL+'?mp='+protein+(kcal?'&mkcal='+kcal:'')+(dt?'&dt='+dt:'')+'#recipes';
      wrap.innerHTML=
        '<div class="fw-refuel-title">🍽️ Refuel</div>'+
        '<div class="fw-refuel-sub">'+protein+'g protein'+(kcal?' · '+kcal+' kcal':'')+' to recover from this session</div>'+
        '<a class="fw-refuel-btn" href="'+href+'" target="_blank" rel="noopener">Find a recipe →</a>';
    }catch(e){wrap.innerHTML='';}
  }
  function showDone(entry,planned){
    var sets=entry.sets||[];
    var prList=prSpotlight(sets);
    renderStrain(entry);
    renderMuscleReveal(entry);
    renderRefuel(entry);
    renderTrack(entry);
    var ring=document.getElementById('fwDoneRing');
    if(ring){
      ring.innerHTML=ringHtml(sets.length,planned||0);
      countUp(ring.querySelector('[data-fw-count]'),sets.length);
    }
    var title=document.getElementById('fwDoneTitle');
    if(title)title.textContent=entry.split?(entry.split+' done'):(entry.workoutName?entry.workoutName+' done':'Session Complete');
    var sub=document.getElementById('fwDoneSub');
    if(sub){
      var lb=sessionTonnage(sets);
      var line=[entry.duration,lb>0?fmtLb(lb)+' lb moved':''].filter(Boolean).join(' \u00b7 ');
      if(lb>0){
        sub.innerHTML='<span class="fw-vh">'+esc(line)+'</span><span aria-hidden="true">'+
          (entry.duration?esc(entry.duration)+' \u00b7 ':'')+'<span data-fw-lb></span> lb moved</span>';
        countUp(sub.querySelector('[data-fw-lb]'),lb,fmtLb);
      }else sub.textContent=line;
    }
    var prEl=document.getElementById('fwDonePRs');
    if(prEl){
      prEl.innerHTML=prList.length
        ?('<div class="fw-done-prs-title">'+(prList.length===1?'New personal record':prList.length+' new personal records')+'</div>'+
          prList.map(function(p){return '<div class="fw-pr-chip"><span class="fw-pr-medal" aria-hidden="true">PR</span>'+
            '<span class="fw-pr-name">'+esc(p.name)+'</span><span class="fw-pr-w">'+p.weight+' lb</span></div>';}).join(''))
        :'';
    }
    if(prList.length)MC_HAPTICS.pr();else MC_HAPTICS.confirm();
    offerPushAfterPR(prList);
    var ov=document.getElementById('fwDone');
    if(ov)ov.classList.add('open');
  }

  // ---- EN-3 / roadmap Phase 4 step 5: earn the permission -----------------
  // The permission was only ever asked for by a chip on the dashboard, and the
  // PR push in mc-setlog.js fires ONLY when it has already been granted — so an
  // athlete who never tapped that chip hit personal records the app then said
  // nothing about, forever.
  //
  // This is the moment worth asking at: they just finished, they just set a
  // record, the record is on screen with its name and weight, and the tap that
  // opened this recap is a real user gesture (browsers require one). It never
  // asks without a PR, never asks twice, and never asks once the answer is
  // already 'granted' or 'denied'.
  //
  // mc-push.js is loaded ON DEMAND rather than added to 78 workout pages: it is
  // precached by the service worker, so this is a cache hit offline too, and
  // nothing loads it for the athletes who never see this prompt.
  var PUSH_ASKED_KEY = 'mc_push_asked_v1';
  function pushState(){
    try{
      if(!('Notification' in window)) return 'unsupported';
      return Notification.permission;
    }catch(e){ return 'unsupported'; }
  }
  function loadPushModule(){
    return new Promise(function(res,rej){
      if(window.MC_PUSH) return res(window.MC_PUSH);
      var t=document.createElement('script');
      t.src='mc-push.js';
      t.onload=function(){ window.MC_PUSH?res(window.MC_PUSH):rej(); };
      t.onerror=rej;
      document.head.appendChild(t);
    });
  }
  function offerPushAfterPR(prList){
    var host=document.getElementById('fwDonePRs');
    if(!host||!prList||!prList.length) return;
    if(pushState()!=='default') return;
    try{ if(localStorage.getItem(PUSH_ASKED_KEY)) return; }catch(e){}
    var top=prList[0];
    var wrap=document.createElement('div');
    wrap.className='fw-push-offer';
    // Specific, not "enable notifications": name the record it would have told
    // them about. Generic permission copy is what teaches people to say no.
    wrap.innerHTML='<div class="fw-push-line">Want a nudge the next time you beat '+
      esc(top.name)+'\u2019s '+top.weight+' lb?</div>'+
      '<button type="button" class="fw-push-yes">Notify me</button>'+
      '<button type="button" class="fw-push-no">Not now</button>';
    host.appendChild(wrap);
    function done(){ try{ localStorage.setItem(PUSH_ASKED_KEY,String(Date.now())); }catch(e){}
                     if(wrap.parentNode) wrap.parentNode.removeChild(wrap); }
    wrap.querySelector('.fw-push-no').addEventListener('click',done);
    wrap.querySelector('.fw-push-yes').addEventListener('click',function(){
      // Marked asked BEFORE the permission call: whatever the athlete answers
      // in the browser's own dialog, this app has had its one turn.
      done();
      loadPushModule().then(function(P){ return P.requestAndSubscribe(); }).catch(function(){});
    });
  }

  // Inject UI
  var _injected=false;
  function inject(){
    // Idempotency: inject() had no guard at all, so anything that evaluated
    // this module twice produced two of everything.
    if(_injected)return; _injected=true;
    injectDoneCss();
    // A few pages own their own .fw-bar (the conditioning pages' round
    // counters). Injecting ours on top of theirs produced two elements sharing
    // id="fwBar" and two progress counters that disagreed -- getElementById()
    // then silently resolved to whichever came first. Take the modal and the
    // done overlay regardless; skip only the bar. (run-workout.html used to be
    // the example here; its own Finish banked zero sets and was retired in
    // flagship readiness R1 / D-02, so custom workouts finish through this.)
    // M3: the bottom Finish bar is retired. Its two jobs moved into the session
    // toolbar that mc-summary.js builds at the top of the page -- "End workout"
    // and the progress readout (which keeps id="fwProgress", so updateProgress()
    // below still drives it unchanged). The bar cost 105px of a 844px viewport
    // and, stacked with the nav and the rest float, put 470px of chrome on
    // screen during a rest period. The modal and the done overlay are still
    // injected: those are the flow "End workout" opens.
    // A page that authored its own .fw-bar keeps it.
    document.body.insertAdjacentHTML('beforeend', modalHTML+doneHTML);
    // Watch for set check changes. NOT a document click-delegation listener —
    // mc-setlog.js's checkbox handler calls stopPropagation() (so does its
    // .mcl-wrap click guard), so a click on .set-check never bubbles to
    // document and a delegated listener here would silently never fire.
    // A class-attribute MutationObserver (same pattern mc-rep-progress.js and
    // mc-live-tracker.js already use for the identical problem) sees the
    // .done toggle directly, regardless of where the click originated or
    // whether it bubbles.
    var _upDbt=null;
    function debounceUpdate(){ clearTimeout(_upDbt); _upDbt=setTimeout(updateProgress,100); }
    new MutationObserver(function(muts){
      for(var i=0;i<muts.length;i++){
        var t=muts[i].target;
        if(t.classList&&t.classList.contains('set-check')){
          debounceUpdate();
          return;
        }
        // S5c-0: the denominator is now the OPEN day, so opening or closing
        // one resizes the workout — without this the bar sits at "0 / 0" from
        // page load until the first set is checked. Day headers are tapped a
        // handful of times a session, so this adds no meaningful churn.
        if(t.classList&&t.classList.contains('day-card')){
          debounceUpdate();
          return;
        }
      }
    }).observe(document.body,{subtree:true,attributes:true,attributeFilter:['class']});
    // ...but not every page opens a day by toggling a class on the SAME node.
    // some pages re-render their day cards on open, so the card carrying
    // .open is a brand-new element and no attribute mutation is ever delivered
    // (measured: zero .day-card class records on such a page, one on
    // mm-p1.html, which toggles the class in place). Pick
    // that case up from MC_SCAN, the shared debounced body observer S5a moved
    // six modules onto — it already publishes exactly this "the cards just
    // re-rendered" signal, so this costs no new observer.
    if(window.MC_SCAN&&MC_SCAN.subscribe){
      MC_SCAN.subscribe(debounceUpdate);
      MC_SCAN.start();
    }
    updateProgress();
  }


  window._FW={
    finished:false,   // once true, updateProgress()'s auto-trigger stops firing
    // Ticked sets in the open day — what this modal's own "Total sets" shows.
    // mc-summary.js's End workout recap reads it too, so the two dialogs that
    // ask "log or discard?" cannot report different numbers.
    checkedSets:function(){return getPendingSets();},
    open:function(){
      var gs=getGroups();
      var elapsed=Date.now()-workoutStart(gs.length?gs[0].first:0);
      var checked=getPendingSets();
      var timeEl=document.getElementById('fwStatTime');
      if(timeEl)timeEl.textContent=fmtElapsed(elapsed);
      var setsEl=document.getElementById('fwStatSets');
      if(setsEl)setsEl.textContent=checked+' set'+(checked===1?'':'s');
      // Zero-set / <30s accidental-open guard: nudge the default action
      // toward discard instead of logging a blank session.
      var btns=document.getElementById('fwModalBtns');
      if(btns)btns.classList.toggle('fw-emph',checked===0&&elapsed<30000);
      var m=document.getElementById('fwModal');
      if(m)m.classList.add('open');
    },
    close:function(){
      var m=document.getElementById('fwModal');
      if(m)m.classList.remove('open');
    },
    // Fully purges this attempt's draft state (no history entry is ever
    // written — saveWorkout()/saveSessionSummary()/MC_SYNC.push() are simply
    // never called) and returns to the dashboard. Resets DOM check state
    // first so mc-live-tracker.js's pagehide-triggered logSession() (which
    // reads live .checked/.done DOM state, not localStorage) can't resurrect
    // a "Resume last workout" pointer at this now-discarded session.
    //
    // A-5: this is the single most destructive control in the app — it ran
    // with zero confirmation and no way back, next to "Log workout" in the
    // same modal (D-2). Two changes: a confirm() naming exactly what is
    // lost, matching the project's own convention for a destructive action
    // (mc-card-actions.js's doReplace() uses the same pattern before
    // navigating to the exercise library); and a snapshot written BEFORE the
    // wipe, since discard() ends by navigating to dashboard.html — there is
    // no page left afterward to hold an in-memory Undo toast the way
    // applySwap()'s recoverable-swap pattern does. The dashboard offers
    // "Restore discarded workout" from that snapshot on arrival.
    discard:function(){
      var checked=getPendingSets();
      if(checked>0){
        var noun=checked===1?'set':'sets', away=checked-getCheckedSets();
        // R5 / D-16: the in-app confirm (mc-sheet.js), not the OS dialog.
        var msg='Discard '+checked+' logged '+noun+'?'+(away>0?' '+away+(away===1?' is':' are')+' from another part of this page.':'')+' You can restore this from the dashboard right after, but it will be gone if you log a new workout first.';
        (window.MC_SHEET ? MC_SHEET.confirm(msg, {ok:'Discard', danger:true}) : Promise.resolve(window.confirm(msg))).then(function(ok){ if(ok) _FW._discardNow(); });
        return;
      }
      _FW._discardNow();
    },
    _discardNow:holdDay(function(){
      var removedSets={};
      try{
        var sessAll=JSON.parse(localStorage.getItem('mc_session_v1')||'{}');
        var slAll=JSON.parse(localStorage.getItem(SL_KEY)||'{}');
        var today=dayToday();
        var L0=_mcLog(), banked=L0&&L0.bankedTest?L0.bankedTest(pageId,today):function(){return false;};
        Object.keys(slAll).forEach(function(k){
          if(k.indexOf(pageId+'|')!==0)return;
          var top=datedSessions(slAll[k]).filter(function(s){return s&&s.d===today;})[0];
          if(!top)return;
          var mine={};
          Object.keys(top.sets||{}).forEach(function(sn){
            if(!banked(k.slice(pageId.length+1),sn,top.sets[sn]))mine[sn]=top.sets[sn];
          });
          if(Object.keys(mine).length)removedSets[k]={d:top.d,sets:mine,ts:top.ts};
        });
        var snapshot={
          pageId:pageId,
          href:location.pathname.split('/').pop()+location.search,
          workoutName:getWorkoutName(),
          ts:Date.now(),
          session:sessAll[pageId]||null,
          sets:removedSets
        };
        if(Object.keys(removedSets).length||snapshot.session){
          putStore('mc_discard_snapshot_v1',JSON.stringify(snapshot));
        }
      }catch(e){}
      var _slWritten=Promise.resolve();
      document.querySelectorAll('.ex-card.checked,.ss-ex.checked,.lift-card.checked,.ex-item.checked').forEach(function(c){c.classList.remove('checked');});
      document.querySelectorAll('.set-check.done').forEach(function(c){c.classList.remove('done');});
      try{
        var sess=JSON.parse(localStorage.getItem('mc_session_v1')||'{}');
        if(sess[pageId]){delete sess[pageId];putStore('mc_session_v1',JSON.stringify(sess));}
      }catch(e){}
      try{
        // FIX-01 (audit L-01): discard is a read-modify-write on the same
        // shared store the set logger writes, so it takes the same lock. A
        // second tab logging a set while this one discards would otherwise
        // lose one of the two writes, exactly as two loggers did.
        // The mutate below runs inside MCSetlogUtil.withStore(), which hands
        // it a store st() has already dated — so this only has to speak the
        // same language. The non-locking fallback path further down reads raw
        // localStorage, which is why datedSessions() guards that one too.
        var today2=dayToday();
        var mutate=function(sl){
          Object.keys(removedSets).forEach(function(k){
            var sess=(sl[k]||[]).filter(function(s){return s&&s.d===today2;})[0];
            if(!sess||!sess.sets)return;
            Object.keys(removedSets[k].sets).forEach(function(sn){delete sess.sets[sn];});
            if(!Object.keys(sess.sets).length)sl[k].splice(sl[k].indexOf(sess),1);
            if(!sl[k].length)delete sl[k];
          });
        };
        if(window.MCSetlogUtil&&MCSetlogUtil.withStore){
          // replay:false, and forget first — the guarded writer re-applies
          // recently committed sets to repair a stale cross-tab read, and
          // those are exactly the sets a discard is removing.
          if(MCSetlogUtil.forgetRecent)MCSetlogUtil.forgetRecent(pageId);
          if(MCSetlogUtil.recordDiscard)MCSetlogUtil.recordDiscard(removedSets);
          _slWritten=MCSetlogUtil.withStore(mutate,{replay:false});
        }
        else{
          var sl=JSON.parse(localStorage.getItem(SL_KEY)||'{}');
          // FIX-06: no st() on this path, so date the keys before mutate()
          // compares them — otherwise a discard on a store written before the
          // upgrade quietly removes nothing and reports success.
          Object.keys(sl).forEach(function(k){ sl[k]=datedSessions(sl[k]); });
          mutate(sl);
          putStore(SL_KEY,JSON.stringify(sl));
        }
      }catch(e){}
      try{
        // mc-live-tracker.js's own PAGE_ID keeps the ".html" suffix (unlike
        // this file's pageId, which strips it for the setlog/log-entry keys)
        // — match either form so a resume pointer written mid-session (e.g.
        // by a normal tab-switch triggering its visibilitychange listener)
        // still gets cleared here.
        var act=JSON.parse(localStorage.getItem('mc_activity')||'{}');
        if(act.last&&(act.last.pageId===pageId||act.last.pageId===pageId+'.html')){act.last.dismissed=true;act.last.ts=Date.now();}   // kept: the other phone's older copy would come back as something to resume
        // The day mark goes too, unless something else was trained today.
        var L=window.MC_LOG, day=dayToday();
        if(L&&L.markDay&&act.days&&act.days[day]){
          var rest=JSON.parse(localStorage.getItem(SL_KEY)||'{}');
          var other=Object.keys(rest).some(function(k){
            return k.indexOf(pageId+'|')!==0&&datedSessions(rest[k]).some(function(s){return s&&s.d===day&&Object.keys(s.sets||{}).length;});
          })||L.readAllWorkouts().some(function(e){return e&&e.date&&L.dayKey(new Date(e.date))===day;})
            ||(JSON.parse(localStorage.getItem('mc_cond_log_v1')||'[]')||[]).some(function(e){return e&&e.date&&L.dayKey(new Date(e.date))===day;});
          if(!other)L.markDay(act,day,false);
        }
        putStore('mc_activity',JSON.stringify(act));
      }catch(e){}
      clearTodaysDailyEntry();
      // Local and cloud used to diverge here: every checked set had already
      // written a row to Supabase's workout_logs via mc-setlog.js's onCheck()
      // (independent of Finish/discard), but discard() never called
      // saveWorkout()/MC_SYNC.push() so nothing ever removed them again.
      // Best-effort, scoped to this page's sets of today.
      try{
        if(window.MCSetlogUtil&&MCSetlogUtil.unlogCloud)MCSetlogUtil.unlogCloud(removedSets);
      }catch(e){}
      // R2: a rest left running would keep holding the screen after the
      // workout is over (in overtime, indefinitely). Ending the workout ends
      // the rest; then the session lock goes with it.
      try{if(typeof TMR!=='undefined'&&TMR.isRunning&&TMR.isRunning())TMR.stop();}catch(e){}
      try{if(window.MCActivity&&MCActivity.releaseSessionLock)MCActivity.releaseSessionLock();}catch(e){}
      window._FW.finished=true;
      window._FW.close();
      // The guarded set-log write waits on a cross-tab lock, so it is
      // asynchronous. Navigating first would abandon it and leave the
      // discarded sets in the store — the opposite of what discard means.
      Promise.resolve(_slWritten).catch(function(){}).then(function(){
        location.href='dashboard.html';
      });
    }),
    // Another phone may have finished this workout while this one sat open, so
    // its log is read first; no signal, or a slow one, never holds a finish up.
    confirm:function(){
      var S=window.MC_SYNC;
      if(!(S&&S.pull&&S.status&&S.status().signedIn)||navigator.onLine===false)return window._FW._askEmpty();
      if(window._FW._pulling)return;
      window._FW._pulling=true;
      var go=function(){ if(!window._FW._pulling)return; window._FW._pulling=false; window._FW._askEmpty(); };
      setTimeout(go,2500);
      Promise.resolve(S.pull()).then(go,go);
    },
    // Nothing logged on a page that has sets to log: ask first, and do not count
    // the day as trained (F-035).
    _askEmpty:function(){
      var none=!getPendingSets()&&!anyToday(), planned=0;
      try{planned=getTotalSets();}catch(e){}
      if(!none||!planned)return window._FW._confirmNow();
      var msg='No sets are logged in this workout. Save it anyway? It will show in History, but the day will not count as done.';
      (window.MC_SHEET?MC_SHEET.confirm(msg,{ok:'Save anyway',cancel:'Go back'}):Promise.resolve(window.confirm(msg))).then(function(ok){
        if(ok){emptySave=true;window._FW._confirmNow();}
      });
    },
    _confirmNow:holdDay(function(){
      window._FW.finished=true;
      if(getCheckedSets()>0&&!getPendingSets()&&anyToday()){
        window._FW.close();
        clearTodaysDailyEntry();
        try{document.dispatchEvent(new CustomEvent('mc:workout-finished',{detail:{entry:null,pageId:pageId}}));}catch(e){}
        try{if(window.MCActivity&&MCActivity.releaseSessionLock)MCActivity.releaseSessionLock();}catch(e){}
        if(window.MC_SHEET)MC_SHEET.alert('This workout is already in History, with every set you ticked. Nothing was saved twice.');
        return;
      }
      var planned=0; try{planned=getTotalSets();}catch(e){}
      var entries=saveWorkouts(), entry=entries[entries.length-1];
      entries.forEach(saveSessionSummary);
      // R2: a rest left running would keep holding the screen after the
      // workout is over (in overtime, indefinitely). Ending the workout ends
      // the rest; then the session lock goes with it.
      try{if(typeof TMR!=='undefined'&&TMR.isRunning&&TMR.isRunning())TMR.stop();}catch(e){}
      try{if(window.MCActivity&&MCActivity.releaseSessionLock)MCActivity.releaseSessionLock();}catch(e){}
      // back up the finished session right away (no-op when signed out)
      try{if(window.MC_SYNC&&MC_SYNC.push)MC_SYNC.push();}catch(e){}
      // L6 (partial): request persistent storage the first time a workout is
      // ever completed — the strongest signal most browsers accept for
      // granting persistence (Chrome bases the decision on the site's
      // engagement score, which a completed workout meaningfully raises),
      // reducing the risk of localStorage/Cache Storage/IndexedDB being
      // silently evicted under disk pressure. Asked at most once ever: in
      // Firefox this is a real permission prompt, not just a Chrome-side
      // heuristic bump, and the browser's decision doesn't change by asking
      // again on every future finish — only the annoyance would.
      try{
        if(!localStorage.getItem('mc_storage_persist_asked')&&navigator.storage&&navigator.storage.persist){
          localStorage.setItem('mc_storage_persist_asked','1');
          navigator.storage.persist().catch(function(){});
        }
      }catch(e){}
      window._FW.close();
      // program-day-view-roadmap.md D1 — the ONE completion point in this
      // module, and until now it emitted nothing. A day-by-day program view
      // that lives on the same page as its workout (cat-strength.html is a
      // three-view SPA) has no other way to learn that the session it opened
      // was just banked. Detail carries the entry so a listener can keep the
      // log id and deep-link back into history.
      // Inert on the 77 other pages that load this file and don't listen.
      try{
        entries.forEach(function(e){ document.dispatchEvent(new CustomEvent('mc:workout-finished',{detail:{entry:e,pageId:pageId}})); });
        emptySave=false;
      }catch(e){}
      // Roadmap Phase 4 step 3: "lighter session" was a decision about THIS
      // session. Clearing it on completion means the next workout in the same
      // tab is prescribed in full again, rather than inheriting a choice the
      // athlete made hours ago. The four-hour window in mc-setlog.js is the
      // backstop for a session that is never finished, not the primary rule.
      try{ sessionStorage.removeItem('mc_deload_v1'); }catch(e){}
      // Celebratory recap instead of just a button flash
      showDone(entries.length<2?entry:Object.assign({},entry,{split:entries.length+' workouts',sets:[].concat.apply([],entries.map(function(e){return e.sets;}))}),entries.length<2?planned:0);
      // Flash confirmation on the bar too
      var btn=document.querySelector('.fw-btn');
      if(btn){btn.textContent='✓ Saved!';btn.style.background='#34d399';}
      setTimeout(function(){
        if(btn){btn.textContent='Finish / Exit';btn.style.background='';}
      },2000);
    }),
    doneClose:function(){
      var ov=document.getElementById('fwDone');
      if(ov)ov.classList.remove('open');
      // The workout is saved. Staying here showed "End workout" and a stopped
      // clock, as if it were still open (owner, 2026-12-30).
      location.href='dashboard.html';
    }
  };

  // Run after DOM ready
  if(document.readyState==='loading'){
    document.addEventListener('DOMContentLoaded',inject);
  }else{
    inject();
  }
})();
