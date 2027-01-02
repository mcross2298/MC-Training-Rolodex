/* ==========================================================================
   mc-summary.js  —  live Workout Summary + session timer + stat bar
   --------------------------------------------------------------------------
   Adds three capabilities on top of the existing summary card:

   1. STAT BAR — expands the existing .prog-bar-wrap into a 46px sticky strip
      showing workout duration (MM:SS) on the left and total sets done on the
      right. The 3px progress fill runs along the bottom of the strip.
      Timer starts on the first exercise check-off (not page load).

   2. SUMMARY TOGGLE — the existing Summary button now shows/hides the summary
      card instead of scrolling to it. Card is hidden by default.

   3. LIVE SUMMARY CARD — unchanged PATH A / PATH B logic below.

   Self-contained IIFE. Pure DOM, no framework dependencies.
   ========================================================================== */
(function () {
  if (window.__mcSummary) return;
  window.__mcSummary = true;

  var CARD_SEL  = '.ex-card, .ss-ex, .ex-item, .lift-card';
  var NAME_SEL  = '.ex-name, .ss-name, .lift-name';
  var SETS_SEL  = '.ex-sets, .lift-meta, [data-field="sets"]';
  var SUMSEC_SEL = '.sum-section, .summary-section';
  var DAILY_KEY  = 'mc_daily_v1';
  var PID = (window.MC_PID_OVERRIDE || location.pathname.split('/').pop().replace('.html','') || 'workout');
  var GOLD = { r:245, g:200, b:66 };

  /* ── timer state ─────────────────────────────────────────────────── */
  var _timerStarted  = false;
  var _timerInterval = null;
  var _elapsedSecs   = 0;

  function fmtTime(secs) {
    var h = Math.floor(secs / 3600);
    var m = Math.floor((secs % 3600) / 60);
    var s = secs % 60;
    if (h > 0) {
      return h + ':' + String(m).padStart(2,'0') + ':' + String(s).padStart(2,'0');
    }
    return String(m).padStart(2,'0') + ':' + String(s).padStart(2,'0');
  }

  function startTimer() {
    if (_timerStarted) return;
    _timerStarted = true;
    // survive reloads (incl. the SW deploy force-reload): seed the elapsed
    // clock from the persisted session start (mc-session.js)
    try {
      if (window.MCSession && MCSession.startedTs)
        _elapsedSecs = Math.max(_elapsedSecs,
          Math.floor((Date.now() - MCSession.startedTs) / 1000));
    } catch (e) {}
    try { if (window.MCActivity && MCActivity.enableSessionLock) MCActivity.enableSessionLock(); } catch (e) {}
    // Derive from wall time, never by counting ticks. A backgrounded tab is
    // throttled to roughly one setInterval callback per minute, so `_elapsedSecs++`
    // silently under-counted every pocket break — and this number feeds
    // mc-strain.js's session-kcal and daily-strain maths, so the error
    // propagated into the training log. TMR already recomputes from Date.now()
    // every tick for exactly this reason; this now matches it.
    var _clockBase = Date.now() - _elapsedSecs * 1000;
    _timerInterval = setInterval(function () {
      _elapsedSecs = Math.floor((Date.now() - _clockBase) / 1000);
      var el = document.getElementById('mcsTimerVal');
      if (el) {
        var t = fmtTime(_elapsedSecs);
        if (el.textContent !== t) el.textContent = t;
      }
    }, 1000);
  }

  // Flagship readiness R2 / D-06: the session starts at the FIRST LOGGED SET.
  // It used to start at exDone > 0 — a whole exercise .checked — so the
  // session clock and the whole-session wake lock both waited for the end of
  // the first exercise, and the screen could sleep through all of it.
  function sessionStarted(t){
    // Ticks still on screen from a workout just finished are not a new one.
    if(banked!==null)return !!(window._FW&&_FW.checkedSets&&_FW.checkedSets()>0);
    return t.exDone>0||!!document.querySelector('.mcl-ck.done, .set-check.done');
  }

  /* ── small utils ─────────────────────────────────────────────────── */
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  }
  function isVisible(el) {
    return !!(el && (el.offsetWidth || el.offsetHeight || el.getClientRects().length));
  }
  function programName() {
    var h = document.querySelector('.workout-title,.wk-title,.topbar-title,h1');
    var t = (h && h.textContent || document.title || '').trim();
    return t.replace(/\s*[—-]\s*MC Training.*$/i,'').slice(0,60) || PID;
  }
  function todayKey() {
    if (window.MC_LOG && MC_LOG.sessionDay) return MC_LOG.sessionDay(PID);
    var d = new Date();
    return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
  }

  /* ── visible exercise cards (current day / week only) ──────────── */
  function cards() {
    return Array.prototype.filter.call(document.querySelectorAll(CARD_SEL), isVisible);
  }

  /* ── parse sets string → {sets, reps} ───────────────────────────── */
  function parseSetsReps(txt) {
    txt = (txt||'').replace(/⏱️[^]*/,'').trim();
    if (!txt) return {sets:0,reps:0};
    var mx = txt.match(/(\d+)\s*[×x]\s*(\d+)/);
    if (mx) { var s=+mx[1]; return {sets:s,reps:s*(+mx[2])}; }
    var tokens = txt.split(/[,/]/).map(function(t){return t.trim();}).filter(Boolean);
    var setTokens = tokens.filter(function(t){return /\d/.test(t)||/amrap|max|failure/i.test(t);});
    var reps=0;
    setTokens.forEach(function(t){
      if(/amrap|max|failure/i.test(t))return;
      var n=t.match(/\d+/);if(n)reps+=+n[0];
    });
    return {sets:setTokens.length||1,reps:reps};
  }
  function cardSetsText(card) {
    var els = card.querySelectorAll(SETS_SEL);
    for (var i=0;i<els.length;i++){
      var el=els[i];
      if(el.classList&&el.classList.contains('rest-timer'))continue;
      var txt=(el.textContent||'').trim();
      if(txt&&/\d/.test(txt)&&!/^⏱️/.test(txt))return txt;
    }
    return els.length?(els[0].textContent||'').trim():'';
  }
  function cardSetsReps(card){return parseSetsReps(cardSetsText(card));}
  function cardName(card){
    var el=card.querySelector(NAME_SEL);
    return (el?el.textContent:'').trim();
  }
  function cleanScheme(txt){
    return (txt||'').replace(/⏱️[^]*/,'').replace(/\s+/g,' ').trim().slice(0,42);
  }

  /* ── icon for exercise ───────────────────────────────────────────── */
  function iconFor(name,scheme){
    var n=((name||'')+' '+(scheme||'')).toLowerCase();
    if(/amrap|to failure|\bfailure\b/.test(n))return'💀';
    if(/calf|calves/.test(n))return'🦶';
    if(/shoulder|delt|lateral raise|overhead press|military|arnold|upright row|face pull/.test(n))return'🏔️';
    if(/squat|leg press|lunge|hack|leg extension|hip thrust|leg curl|hamstring|\bham\b|rdl|romanian|deadlift|good morning|glute|step.?up/.test(n))return'🦵';
    if(/tricep|pushdown|skull|kickback|overhead extension|\bdip\b/.test(n))return'💪';
    if(/back|\brow\b|pull-?up|pull-?down|chin|\blat\b|shrug|\btrap/.test(n))return'🪝';
    if(/bench|chest|\bfly\b|flye|incline|decline|\bpec\b|push-?up|press/.test(n))return'🫷';
    if(/\babs?\b|core|crunch|plank|knee raise|sit-?up|leg raise|hollow/.test(n))return'🔥';
    if(/bicep|curl|preacher|hammer/.test(n))return'💪';
    return'🏋️';
  }

  /* ── accent colour ───────────────────────────────────────────────── */
  function parseRgb(s){
    var m=/rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(s||'');
    return m?{r:+m[1],g:+m[2],b:+m[3]}:null;
  }
  function isGray(c){return Math.max(c.r,c.g,c.b)-Math.min(c.r,c.g,c.b)<20;}
  function rgb(c){return'rgb('+c.r+','+c.g+','+c.b+')';}
  function rgba(c,a){return'rgba('+c.r+','+c.g+','+c.b+','+a+')';}
  function accentOf(){
    var probe=document.createElement('div');
    probe.className='sum-hd';
    probe.style.cssText='position:absolute;left:-99999px;top:0;height:0;overflow:hidden;';
    document.body.appendChild(probe);
    var c=parseRgb(getComputedStyle(probe).color);
    if(probe.parentNode)probe.parentNode.removeChild(probe);
    if(!c||isGray(c))return GOLD;
    return c;
  }

  /* ── live session totals ─────────────────────────────────────────── */
  function totals(){
    var t={doneSets:0,doneReps:0,totalSets:0,exTotal:0,exDone:0,doneNames:{}};
    cards().forEach(function(c){
      var sr=cardSetsReps(c);
      t.exTotal++;
      t.totalSets+=sr.sets;
      if(c.classList.contains('checked')){
        t.doneSets+=sr.sets;t.doneReps+=sr.reps;t.exDone++;
        var nm=cardName(c);if(nm)t.doneNames[nm]=true;
      }
    });
    return t;
  }

  /* ── daily session persistence ───────────────────────────────────── */
  // After Finish the banked cards still read as done on screen. Only something
  // done since is a session in progress; the rest left a ghost on the calendar.
  var banked=null;
  document.addEventListener('mc:workout-finished',function(){
    banked=totals().exDone;
    // The next workout on this page has its own clock.
    clearInterval(_timerInterval);_timerInterval=null;_timerStarted=false;_elapsedSecs=0;
  });
  function saveDaily(t,pct){
    if(!t.doneSets&&!t.exDone)return;
    if(banked!==null&&t.exDone<=banked)return;
    var store;
    try{store=JSON.parse(localStorage.getItem(DAILY_KEY)||'{}');}catch(e){store={};}
    var k=todayKey()+'|'+PID;
    store[k]={
      date:todayKey(),pid:PID,program:programName(),
      doneSets:t.doneSets,doneReps:t.doneReps,
      exTotal:t.exTotal,exDone:t.exDone,pct:pct,ts:Date.now()
    };
    // History redesign H1: the split, so mc-auto.js's automatic finish banks
    // it as mc-finish.js does, and History can title a live session.
    try{var sp=window.MC_LOG&&MC_LOG.splitOf&&MC_LOG.splitOf();if(sp&&sp.split)store[k].split=sp.split;if(sp&&sp.prog){store[k].prog=sp.prog;store[k].week=sp.week;store[k].day=sp.day;}}catch(e){}
    try{((window.MC_LOG&&MC_LOG.writeStore)?MC_LOG.writeStore(DAILY_KEY,JSON.stringify(store)):localStorage.setItem(DAILY_KEY,JSON.stringify(store)));}catch(e){}
  }
  function todayEntry(){
    var store;
    try{store=JSON.parse(localStorage.getItem(DAILY_KEY)||'{}');}catch(e){return null;}
    return store[todayKey()+'|'+PID]||null;
  }
  function todayLineText(){
    var e=todayEntry();
    return e?'✅ Saved today · '+e.doneSets+' sets · '+e.doneReps+' reps logged':'';
  }
  function subtitle(){
    var el=document.querySelector('.sum-subtitle,.title,.workout-title,.day-session');
    var s=el?(el.textContent||'').trim():'';
    s=s.replace(/\s*[—-]\s*MC Training.*$/i,'').trim();
    return s.slice(0,60);
  }

  /* ── STAT BAR ────────────────────────────────────────────────────── */
  function buildStatBar(){
    if(!cards().length)return;  // only activate on actual workout pages
    var wrap=document.getElementById('progBarWrap')||document.querySelector('.prog-bar-wrap');
    // 10 of the 77 pages that load mc-finish.js never authored a .prog-bar-wrap
    // Before M3 that only cost them the stat bar; now the toolbar
    // carries End workout, so a missing host would leave those pages with no way
    // to finish a session at all. Create it -- base.css styles it as the 3px
    // progress strip, and .mcs-stat upgrades it to the toolbar.
    if(!wrap){
      wrap=document.createElement('div');
      wrap.className='prog-bar-wrap';
      wrap.id='progBarWrap';
      wrap.innerHTML='<div class="prog-bar-fill" id="progFill" style="width:0%"></div>';
      document.body.appendChild(wrap);
    }
    if(wrap.classList.contains('mcs-stat'))return;

    var acc=accentOf();
    wrap.classList.add('mcs-stat');
    document.body.classList.add('mcs-stat-active');

    var row=document.createElement('div');
    row.className='mcs-stat-row';
    // One timer slot, shared: .mcs-timer-wrap is session-elapsed at rest and the
    // rest countdown while resting (mc-timer.js toggles body.mcs-resting and
    // writes #mcsRestVal from its own tick). #fwProgress is mc-finish.js's own
    // readout, relocated here rather than duplicated -- mc-finish.js keeps
    // writing it, write-on-change guard and all, with no change to that file.
    row.innerHTML=
      '<div class="mcs-timer-wrap">'+
        '<span class="mcs-timer" id="mcsTimerVal">00:00</span>'+
        '<span class="mcs-timer-label">elapsed</span>'+
        '<span class="mcs-rest" id="mcsRest">'+
          '<span class="mcs-rest-val" id="mcsRestVal">0:00</span>'+
          '<span class="mcs-rest-label">rest</span>'+
        '</span>'+
      '</div>'+
      '<span class="mcs-div" aria-hidden="true"></span>'+
      '<button type="button" class="fw-progress mcs-setbtn" id="fwProgress" '+
        'aria-label="Session progress, sets completed — open workout summary">0/0</button>'+
      '<span class="mcs-spacer"></span>'+
      '<button type="button" class="mcs-endbtn" id="mcsEnd">End workout</button>';
    wrap.insertBefore(row, wrap.firstChild);

    // The sets readout doubles as the summary toggle. The in-page summary is a
    // MID-session progress view (distinct from the finish recap), so it needs to
    // stay reachable during a session -- and the toolbar has no width left for a
    // separate control: elapsed + sets + End workout already measures 344px of
    // 390. Giving the readout the job costs nothing and puts it where the number
    // it summarises already is.
    var setsBtn=row.querySelector('#fwProgress');
    if(setsBtn) setsBtn.addEventListener('click',function(e){
      e.preventDefault();e.stopPropagation();
      var host=document.querySelector(SUMSEC_SEL);
      if(!host)return;
      var isOpen=host.classList.toggle('mcs-open');
      setsBtn.classList.toggle('mcs-btn-open',isOpen);
      if(isOpen) host.scrollIntoView({behavior:'smooth',block:'start'});
    });

    var endBtn=row.querySelector('#mcsEnd');
    if(endBtn) endBtn.addEventListener('click',function(e){
      e.preventDefault();e.stopPropagation();
      if(window._FW&&_FW.open)_FW.open();
    });
  }

  function updateStatBar(t){
    // No #mcsSetsLive read here: this module authors no such element and no
    // page in the tree does either, so it only ever wrote into null. The live
    // set count is rendered by render() into .sum-total-val, from the same t.
    var fill=document.getElementById('progFill');
    if(fill&&t.exTotal) fill.style.width=Math.round((t.exDone/t.exTotal)*100)+'%';
  }

  /* ── SUMMARY TOGGLE ──────────────────────────────────────────────── */
  // Appended (not inserted first) so it lands as the secondary row UNDER
  // the primary Finish Workout button in the bar's stacked layout — see
  // base.css's .fw-bar (flex-direction:column) and mc-finish.js's barHTML.
  function injectSummaryButton(){
    // M3: the summary toggle moved onto the toolbar's sets readout (see
    // buildStatBar). This mounted into .fw-bar, which no longer exists. Kept as
    // a no-op for the one page that still owns its own bar, so nothing here
    // re-introduces a second control.
    return;
  }

  /* =========================================================================
     PATH A — MC gold `.summary-section`: keep static breakdown,
               overlay live progress bar + rewrite three totals.
     ========================================================================= */
  function renderMC(host){
    var card=host.querySelector('.sum-card')||host;
    if(!host.querySelector('.mcs-progress')){
      var wrap=document.createElement('div');
      wrap.className='mcs-progress';
      wrap.innerHTML=
        '<div class="mcs-progress-top"><span class="mcs-progress-label">Live progress</span>'+
        '<span class="mcs-progress-pct" id="mcsPct">0%</span></div>'+
        '<div class="mcs-progress-track"><div class="mcs-progress-fill" id="mcsFill"></div></div>';
      card.insertBefore(wrap,card.firstChild);
    }
    var t=totals();
    var pct=t.exTotal?Math.round((t.exDone/t.exTotal)*100):0;
    var fill=host.querySelector('#mcsFill'),label=host.querySelector('#mcsPct');
    if(fill)fill.style.width=pct+'%';
    if(label)label.textContent=pct+'%';
    host.classList.toggle('mcs-complete',pct===100&&t.exTotal>0);

    var tvs=host.querySelectorAll('.sum-total-val');
    var tls=host.querySelectorAll('.sum-total-label');
    if(tvs.length>=3){
      tvs[0].textContent=t.exDone+' / '+t.exTotal;
      // The sets ticked, as the recap counts them: t.doneSets adds a lift only
      // once it is finished, and reads "3xfailure" as one set (CI-MC-005).
      tvs[1].textContent=String((window._FW&&_FW.checkedSets&&document.querySelector('.set-check'))?_FW.checkedSets():t.doneSets);
      tvs[2].textContent=String(t.doneReps);
    }
    if(tls.length>=3){
      tls[0].textContent='Exercises';tls[1].textContent='Sets Done';tls[2].textContent='Reps Done';
    }

    saveDaily(t,pct);
    var tl=host.querySelector('.mcs-today');
    if(!tl){tl=document.createElement('div');tl.className='mcs-today';card.appendChild(tl);}
    tl.textContent=todayLineText();
    tl.style.display=tl.textContent?'':'none';

    Array.prototype.forEach.call(host.querySelectorAll('.sum-row'),function(row){
      var nm=row.querySelector('.sum-name,.sum-nm');
      var done=nm&&t.doneNames[nm.textContent.trim()];
      row.classList.toggle('mcs-row-done',!!done);
    });

    updateStatBar(t);
    if(sessionStarted(t)) startTimer();
  }

  /* =========================================================================
     PATH B — every other program: rebuild card from visible exercise cards.
     ========================================================================= */
  function totCard(val,lbl,acc){
    return '<div class="sum-tot" style="background:'+rgba(acc,0.08)+';border:1px solid '+rgba(acc,0.16)+';">'+
             '<div class="sum-tv" style="color:'+rgb(acc)+';">'+esc(val)+'</div>'+
             '<div class="sum-tl" style="color:'+rgb(acc)+';">'+esc(lbl)+'</div>'+
           '</div>';
  }
  function rowsHTML(acc){
    var html='';
    cards().forEach(function(c){
      var nm=cardName(c);if(!nm)return;
      var setsTxt=cardSetsText(c);
      var sr=parseSetsReps(setsTxt);
      var done=c.classList.contains('checked');
      var setLabel=sr.sets?(sr.sets+' set'+(sr.sets>1?'s':'')):'—';
      var repLabel=cleanScheme(setsTxt);
      html+='<div class="sum-row'+(done?' mcs-row-done':'')+'" style="border-bottom-color:'+rgba(acc,0.13)+';">'+
              '<span class="sum-ico">'+iconFor(nm,setsTxt)+'</span>'+
              '<span class="sum-nm">'+esc(nm)+'</span>'+
              '<div class="sum-dt">'+
                '<span class="sum-st" style="color:'+rgb(acc)+';">'+setLabel+'</span>'+
                (repLabel?'<span class="sum-rp" style="color:'+rgb(acc)+';">'+esc(repLabel)+'</span>':'')+
              '</div>'+
            '</div>';
    });
    return html;
  }
  function buildGenerated(host){
    var acc=accentOf();
    var t=totals();
    var pct=t.exTotal?Math.round((t.exDone/t.exTotal)*100):0;
    var sig=pct+'|'+cards().map(function(c){
      return cardName(c)+(c.classList.contains('checked')?'1':'0');
    }).join('~')+'|'+todayLineText();
    // R2: ahead of the unchanged-signature return. The signature tracks whole
    // exercises, so the FIRST SET of a session never changes it and the
    // session clock and lock never started on an auto-built summary.
    if(sessionStarted(t)) startTimer();
    if(host.__mcsSig===sig)return;
    host.__mcsSig=sig;

    var sub=subtitle();
    var today=todayLineText();
    host.innerHTML=
      '<div class="sum-hd" style="color:'+rgb(acc)+';">📊 Workout Summary'+
        '<span style="flex:1;height:1px;background:linear-gradient(90deg,'+rgba(acc,0.3)+',transparent);display:block;margin-left:8px;"></span>'+
      '</div>'+
      '<div class="sum-card" style="background:rgba(15,14,13,0.92);border:1px solid '+rgba(acc,0.28)+';">'+
        '<div class="mcs-progress">'+
          '<div class="mcs-progress-top"><span class="mcs-progress-label">Live progress</span>'+
          '<span class="mcs-progress-pct" style="color:'+rgb(acc)+';">'+pct+'%</span></div>'+
          '<div class="mcs-progress-track"><div class="mcs-progress-fill" style="width:'+pct+'%;background:'+rgb(acc)+';"></div></div>'+
        '</div>'+
        (sub?'<div class="sum-sub" style="color:'+rgb(acc)+';">'+esc(sub)+'</div>':'')+
        '<div class="mcs-rows">'+rowsHTML(acc)+'</div>'+
        '<div class="sum-div" style="background:'+rgba(acc,0.18)+';"></div>'+
        '<div class="sum-grid">'+
          totCard(t.exDone+' / '+t.exTotal,'Exercises',acc)+
          totCard(String(t.doneSets),'Sets Done',acc)+
          totCard(String(t.doneReps),'Reps Done',acc)+
        '</div>'+
        (today?'<div class="mcs-today">'+esc(today)+'</div>':'')+
      '</div>';
    host.classList.toggle('mcs-complete',pct===100&&t.exTotal>0);
    saveDaily(t,pct);
    updateStatBar(t);
  }

  /* ── auto-build empty host when page ships no summary ──────────── */
  function autoBuild(){
    if(document.querySelector(SUMSEC_SEL))return;
    if(!cards().length)return;
    var sec=document.createElement('section');
    sec.className='sum-section mcs-auto';
    var fw=document.querySelector('.fw-bar');
    var main=document.querySelector('main,.content,.workout-wrap,#app')||document.body;
    if(fw&&fw.parentNode)fw.parentNode.insertBefore(sec,fw);
    else main.appendChild(sec);
  }

  /* ── FINISH WORKOUT RECAP ────────────────────────────────────────── */
  // Dynamic "1 sec" / "45 sec" / "1h 12m" text — mirrors mc-finish.js's
  // fmtElapsed(ms), just fed from this file's own whole-seconds _elapsedSecs
  // instead of a millisecond Date.now() delta.
  function fmtElapsedWords(s){
    if(s<60)return s+' sec';
    var m=Math.floor(s/60);
    if(m<60)return m+' min';
    var h=Math.floor(m/60);
    return h+'h '+(m%60)+'m';
  }

  // Pre-save exit-confirmation sheet — this OVERRIDES mc-finish.js's own
  // #fwModal on every page that loads this file (patchFWOpen() below), so it
  // renders the identical title/subtitle/stats-row/buttons design (same
  // .fw-modal-title/.fw-modal-sub/.fw-stats-row/.fw-cancel/.fw-confirm
  // classes, base.css) rather than a second, diverging implementation. The
  // per-exercise breakdown this sheet used to show pre-save is gone — the
  // exit dialog's job is just "log or discard," not a workout review.
  function showRecap(){
    var existing=document.getElementById('fwRecap');
    if(existing)existing.parentNode.removeChild(existing);

    var t=totals();
    var timeStr=fmtElapsedWords(_elapsedSecs);
    // Sets the athlete actually TICKED. totals().doneSets adds the prescribed
    // sets of fully finished exercises only, so with three sets logged across
    // a half-done exercise this read "0 sets" — and then emphasised Exit &
    // discard, the one control here that throws those sets away (QA collision
    // audit). A page with no set rows keeps the exercise-based count.
    var logged=(window._FW&&_FW.checkedSets&&document.querySelector('.set-check'))
      ?_FW.checkedSets():t.doneSets;
    var emphasizeDiscard=logged===0&&_elapsedSecs<30;

    var el=document.createElement('div');
    el.className='fw-recap-overlay';
    el.id='fwRecap';
    el.innerHTML=
      '<div class="fw-recap-sheet">'+
        '<div class="fw-recap-handle"></div>'+
        '<div class="fw-modal-title">Finish and log workout?</div>'+
        "<div class=\"fw-modal-sub\">Log your workout to complete it and track your progress. If you exit, your workout won't be recorded.</div>"+
        '<div class="fw-stats-row">'+
          '<div class="fw-stat-cell"><div class="fw-stat-val">'+esc(timeStr)+'</div><div class="fw-stat-lbl">Total time</div></div>'+
          '<div class="fw-stat-cell"><div class="fw-stat-val">'+logged+' set'+(logged===1?'':'s')+'</div><div class="fw-stat-lbl">Total sets</div></div>'+
        '</div>'+
        '<div class="fw-modal-btns'+(emphasizeDiscard?' fw-emph':'')+'" id="fwRecapBtns">'+
          '<button class="fw-cancel" id="fwRecapCancel">Exit &amp; discard</button>'+
          '<button class="fw-confirm" id="fwRecapSave">Log workout</button>'+
        '</div>'+
      '</div>';

    document.body.appendChild(el);

    // Animate open next frame
    requestAnimationFrame(function(){el.classList.add('open');});

    function closeSheet(){
      el.classList.remove('open');
      setTimeout(function(){if(el.parentNode)el.parentNode.removeChild(el);},350);
    }

    // A tap on the backdrop closes the sheet and keeps the session. mc-sheet.js
    // closes a sheet with exactly this click when Escape or Back is pressed,
    // and before this the next thing it tried was the cancel control, which
    // here is Exit & discard (fleet audit B-TAP-005).
    el.addEventListener('click',function(e){
      if(e.target!==el)return;
      closeSheet();                       // the session clock keeps running
    });

    // Exit & discard — mc-finish.js's _FW.discard() owns the real purge
    // (session state, today's setlog draft, activity resume pointer); this
    // sheet only stops its own timer and gets out of the way.
    document.getElementById('fwRecapCancel').addEventListener('click',function(){
      if(_timerInterval){clearInterval(_timerInterval);_timerInterval=null;}
      closeSheet();
      if(window._FW&&window._FW.discard) window._FW.discard();
    });

    // Log Workout — actually finalize and save. Was calling window._FW._save /
    // window.saveWorkout, neither of which was EVER defined anywhere in the
    // codebase (verified by search) — so on every page where this recap sheet
    // is the active flow (patchFWOpen() below makes it so on 70 of 74 workout
    // pages), tapping this button never wrote the real mc_workout_log_v1 entry
    // (sets/weights/PRs/volume); it only bumped the lightweight daily-progress
    // tracker and navigated away, silently discarding the session's actual
    // logged data. _FW.confirm() is mc-finish.js's real, already-correct save
    // path (writes the log entry, releases the session lock, backs up via
    // sync, shows the Session Complete recap) — call that instead of
    // duplicating/re-guessing save logic here.
    document.getElementById('fwRecapSave').addEventListener('click',function(){
      closeSheet();
      if(_timerInterval){clearInterval(_timerInterval);_timerInterval=null;}
      if(window._FW&&window._FW.confirm) window._FW.confirm();
    });
  }

  function patchFWOpen(){
    if(!window._FW){setTimeout(patchFWOpen,100);return;}
    // Store original for fallback
    window._FW._origOpen=window._FW.open;
    // Replace open with recap
    window._FW.open=function(){ showRecap(); };
  }

  /* ── main recompute ──────────────────────────────────────────────── */
  var writing=false;
  function recompute(){
    // Only activate on actual workout session pages. This used to test for a
    // .fw-bar in the DOM -- but M3 retires that bar, and the top toolbar was
    // therefore gated on the very element it replaces. window._FW is the same
    // signal expressed as "this page loaded the finish-workout module": set
    // unconditionally at mc-finish.js's top level, so it survives the bar's
    // removal. Behaviourally identical -- the same two pages that load
    // mc-summary.js without mc-finish.js are still
    // excluded (verified by comparing the two script-tag sets), and no page
    // loads mc-finish.js without mc-summary.js.
    if(!window._FW)return;
    writing=true;
    try{
      autoBuild();
      injectSummaryButton();
      buildStatBar();
      var host=document.querySelector(SUMSEC_SEL);
      if(!host)return;

      // A page with NO exercise cards is a day picker, not a session (roadmap
      // F3 turns every multi-day workout page into one). The summary is a
      // session surface: mc-summary.css hides .sum-section behind
      // `body.mcs-stat-active`, which buildStatBar() only sets once it finds
      // cards -- so on a picker that rule never applies and a PRE-AUTHORED
      // .sum-section renders FULLY EXPANDED, a block readout nobody asked for.
      // It cost 631px of page height on a Kitchen Sink day list, and on the
      // Modality Matrix trio it also overflowed the viewport sideways.
      //
      // Fixed here rather than in each engine because the rule belongs to the
      // module that owns the summary, and because F3 creates this condition on
      // 23 pages across five engine families. Toggled, not one-way: opening a
      // day brings the cards back and this restores the element to whatever
      // mcs-stat-active says, so the summary control still governs it.
      if(!cards().length){ host.style.display='none'; ensureToTop([]); return; }
      ensureToTop(cards());
      if(host.style.display==='none') host.style.display='';
      if(host.classList.contains('summary-section')){
        renderMC(host);
      }else if(host.classList.contains('mcs-auto')&&cards().length){
        buildGenerated(host);
      }else if(cards().length){
        renderMC(host);  // pre-authored .sum-section: overlay progress, don't rewrite
      }
    }finally{
      setTimeout(function(){writing=false;},0);
    }
  }

  /* Back to top (flagship readiness R6): a 10-exercise day is several
     screens long, and the way back up was a long swipe. Inline after the last
     exercise rather than floating, so it can never sit over a control, and
     only on a day long enough to need it. Written only on change -- this runs
     inside recompute(), which the body observer re-triggers. */
  var TO_TOP_AT=10;
  function ensureToTop(list){
    var btn=document.getElementById('mcsToTop');
    if(list.length<TO_TOP_AT){ if(btn&&btn.parentNode)btn.parentNode.removeChild(btn); return; }
    var last=list[list.length-1];
    var unit=(last.closest&&last.closest('.ss-card'))||last;
    if(!btn){
      btn=document.createElement('button');
      btn.type='button';btn.id='mcsToTop';btn.className='mcs-totop';
      btn.textContent='\u2191 Back to top';
      btn.addEventListener('click',function(){
        var smooth=!(document.documentElement.getAttribute('data-motion')==='off'||(window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches));
        window.scrollTo({top:0,behavior:smooth?'smooth':'auto'});
      });
    }
    if(unit.nextElementSibling!==btn) unit.insertAdjacentElement('afterend',btn);
  }

  var tId=null;
  function schedule(){if(writing)return;clearTimeout(tId);tId=setTimeout(recompute,150);}

  function init(){
    recompute();
    patchFWOpen();
    var mo=new MutationObserver(schedule);
    mo.observe(document.body,{attributes:true,attributeFilter:['class'],subtree:true,childList:true});
    setTimeout(recompute,400);
    setTimeout(recompute,1000);
    setTimeout(recompute,2200);
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);
  else init();

  // expose daily store for workout-logs.html
  window.mcDailySessions=function(){
    try{return JSON.parse(localStorage.getItem(DAILY_KEY)||'{}');}catch(e){return {};}
  };
})();
