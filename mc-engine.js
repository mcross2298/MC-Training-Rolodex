/**
 * mc-engine.js — Shared renderer for the MC split fleet (roadmap 3.5).
 * Reads a page record from MC_SPLITS (mc-data.js) and renders the day page:
 * header, optional warmup card, exercise list, workout summary, next-workout
 * link. Ported verbatim from the 23 previously hand-cloned mc-s*.html pages
 * (their render/badge/superset logic was byte-identical). The summary is
 * built from the open week's own cards (CI-MC-004): it was hand-typed per page
 * from week 1, so weeks 2-4 listed lifts the day does not have.
 *
 *   MC.init(pageId)  -> renders everything for that page
 */
'use strict';

buildTimerFloat();

let activeWeek=parseInt(new URLSearchParams(location.search).get('w'))||1;

// Every link stays in the week being trained.
function withWeek(href,w){ return href+(href.indexOf('?')<0?'?w='+w:''); }

const checkState={};
function B(arr){
  const L={'tb-pyramid':'📈 Pyramid','tb-lowrep':'🏋️ Low Rep','tb-tempo':'⏱️ Tempo',
    'tb-highrep':'🔥 High Rep','tb-midset':'💪 Mid Set','tb-drop':'↘️ Drop Set',
    'tb-amrap':'💀 AMRAP','tb-highset':'⚡ High Set','tb-superset':'⚡ Superset'};
  return arr.map(b=>'<span class="type-badge '+b+'">'+L[b]+'</span>').join('');
}
// ---- Original / Revised (mike-cross-revision-roadmap.md) ------------------
// Original is the authored program with its errors fixed. Revised, the default,
// lays MC_SPLIT_UPDATES over it and sets rest by the lift. Only the owner can
// train the Original (PM Mode > Program Versions); see mc-program-version.js.
function isRevised(){
  try{ return localStorage.getItem('mc_pm_owner_seen')!=='1'||(JSON.parse(localStorage.getItem('mc_program_version_v1')||'{}')||{}).mc!=='original'; }
  catch(e){ return true; }
}
// The owner's rest rule for one lift on its own: 5x5 two minutes, a pyramid on
// a big lift 90 seconds, small lifts 60, everything else 75.
function restFor(name,sets){
  const n=name.toLowerCase(), pyramid=/^\d+,/.test(sets);
  if(/^5x5\b/.test(sets)) return 120;
  if(/curl|raise|wrist|pinwheel|shrug|calf|face pull/.test(n)&&!/hamstring/.test(n)) return 60;
  if(/fl(y|ies)\b|skull/.test(n)&&!/cable|pec deck/.test(n)) return 60;
  if(pyramid&&!/extension|tricep pulldown/.test(n)) return 90;
  return 75;
}
// ---- the level (levels-roadmap.md) ----------------------------------------
// Expert is the program as written. mc-level.js asks, on the program's pages.
function levelNow(){
  if(!isRevised()) return 'expert';
  try{ const v=(JSON.parse(localStorage.getItem('mc_program_level_v1')||'{}')||{}).mc; return v==='novice'||v==='advanced'?v:'expert'; }
  catch(e){ return 'expert'; }
}
function lastWeek(){ return levelNow()==='novice'?8:4; }
const FAILS=/failure|AMRAP/i;
// Advanced: one fewer set on a lift. "5x5" is 4x5, "12,10,8,8" is 12,10,8.
function oneFewer(sets){
  const p=/^\d+(?:,\d+)+/.exec(sets);
  if(p) return p[0].replace(/,\d+$/,'')+sets.slice(p[0].length);
  return sets.replace(/(\d+)x(?=\d|f)/g,function(m,n){ return Math.max(1,n-1)+'x'; });
}
// What to stop at when a set is no longer taken to failure.
function shortReps(name){
  const n=name.toLowerCase();
  return /pull-up/.test(n)?'8':/lunge/.test(n)?'10 each':/extension|sissy|rear delt/.test(n)?'15':/single arm/.test(n)?'12 each':/diamond/.test(n)?'10':'12';
}
// Only the workout's last failure set stays, as its own row ("12, 12, failure").
function advancedLift(l,keep){
  let sets=oneFewer(l.sets), note=(l.note||'').replace(/2 sets each grip/,'Change grip each set').replace(/2 sets out front · 2 sets to the side/,'Alternate out front and to the side')
    .replace(/2 sets each angle · (.*) · change angle every 2/,'$1 · change angle every 2 sets'), b=l.b;
  if(FAILS.test(l.sets)){
    const only=/^(\d+)xfailure/.exec(sets), rep=shortReps(l.name);
    let calm=only?only[1]+'x'+rep:sets.replace(/\s*then AMRAP/i,'');
    if(keep){
      const m=/^(\d+)x(.+)$/.exec(calm), list=m?Array(+m[1]-(only?1:0)).fill(m[2]):calm.split(',');
      calm=list.concat('failure').join(', ');
    }else b=(b||[]).map(x=>x==='tb-amrap'?'tb-midset':x).filter((x,i,a)=>a.indexOf(x)===i);
    sets=calm;
    note=note.split(' · ').filter(t=>!FAILS.test(t)&&!/beat week/i.test(t)).concat(keep?'Only the last set goes to failure':'Stop 2 reps short of failure').join(' · ');
  }
  return Object.assign({},l,{ sets:sets, note:note, b:b, name:l.name.replace(/ \(6 sets.*\)$/,'') });
}
function advancedDay(day){
  const all=day.reduce((a,e)=>a.concat(e.type==='ss'?[e.a,e.b]:[e]),[]), last=all.filter(l=>FAILS.test(l.sets)).pop();
  return day.map(e=>e.type==='ss'?Object.assign({},e,{ a:advancedLift(e.a,e.a===last), b:advancedLift(e.b,e.b===last) }):advancedLift(e,e===last));
}
// The day this athlete trains. A novice trains Split 5 only, so any other
// workout reached by an old link opens at Advanced.
function trainedDay(rec){
  const lv=levelNow();
  if(lv==='novice'&&MC_SPLIT_NOVICE[rec.id]) return MC_SPLIT_NOVICE[rec.id];   // never in a style
  const day=dayOf(rec.id,activeWeek,isRevised(),lv==='expert');
  return styledDay(rec,lv==='expert'?day:advancedDay(day)).map(e=>e.type==='ss'?Object.assign({},e,{a:setBadge(e.a),b:setBadge(e.b)}):setBadge(e));
}
// Mid Set is up to 4 sets and High Set is 5 or more (owner, 2026-12-30). A level
// or a style changes how many sets there are, so the badge is settled last.
function setBadge(l){
  if(!(l.b||[]).some(x=>x==='tb-midset'||x==='tb-highset')) return l;
  const sets=String(l.sets).replace(/ @.*$/,''), n=(/^\s*(\d+)\s*x/i.exec(sets)||[])[1]||sets.split(',').length;
  return Object.assign({},l,{ b:l.b.map(x=>/^tb-(mid|high)set$/.test(x)?(+n>=5?'tb-highset':'tb-midset'):x).filter((x,i,a)=>a.indexOf(x)===i) });
}
// ---- the training style (training-styles-roadmap.md) ------------------------
// Anything but "As written" is laid over the day by mc-style.js. If that file is
// missing or fails, the athlete gets the day as written.
function styledDay(rec,day){
  const S=window.MC_STYLE;
  if(!S) return day;
  try{
    const style=!isRevised()||levelNow()==='novice'?(S.on='written'):S.use('mc',(/^s(\d)/.exec(rec.id)||[])[1],'mc-'+rec.id,activeWeek);
    if(style==='written') return day;
    return S.day(day.map(e=>({rest:e.rest,lifts:e.type==='ss'?[e.a,e.b]:[e]})),style).map(function(g,i){
      return day[i].type==='ss'?Object.assign({},day[i],{rest:g.rest,a:g.lifts[0],b:g.lifts[1]}):Object.assign({},g.lifts[0],{rest:g.rest});
    });
  }catch(e){ S.on='written'; return day; }
}
// The max-rep pull-up warm-up is a set to failure: Expert only.
function warmupOf(rec){
  const lv=levelNow();
  if(!rec.warmup||lv==='expert') return rec.warmup;
  return lv==='novice'&&MC_SPLIT_NOVICE[rec.id]?null:{ icon:rec.warmup.icon, text:'Pull-Ups, easy', sub:'Warmup: stop 3 short of your most · full hang', reps:'Easy' };
}
// The Original skips a workout only the Revised split has.
function nextOf(rec){ return isRevised()&&rec.nextRevised||rec.nextWorkout; }
// A lift out of its superset keeps its note, less the words about sharing a station.
function standAlone(l){
  return Object.assign({type:'single'},l,{ note:(l.note||'').split(' · ').filter(t=>!/^(same |seated at same|DBs pre-staged)/i.test(t)).join(' · ') });
}
// One day as it is trained today: [{type,num,name,sets,rest,…}]. `expert`
// adds MC_SPLIT_HEAVY; Advanced is built from the day without them.
function dayOf(id,week,revised,expert){
  const rec=MC_SPLITS[id], base=rec.data[week]||rec.data[1];
  if(!revised) return base;
  const u=(MC_SPLIT_UPDATES[id]||{})[week]||{}, swap=u.swap||{};
  const on=k=>!!expert&&(MC_SPLIT_HEAVY[k][id]||[]).indexOf(week)>=0;
  let day=base.map(function(ex){
    if(ex.type==='ss') return Object.assign({},ex,{ a:swap[ex.num+'A']||ex.a, b:swap[ex.num+'B']||ex.b });
    return Object.assign({},ex,swap[ex.num]||{});
  });
  if(on('squat')) Object.assign(day[0],{sets:'5x5',b:['tb-lowrep'],note:'Low rep · heavy · full depth'});
  // The first 5x5 done on its own is followed by one lighter set of 12, weeks 2 to 4
  // (ironclad-roadmap.md). Week 1 has its own back-off cards, written in the program.
  const heavy=week>1?day.findIndex(ex=>ex.type==='single'&&/^5x5$/.test(ex.sets)):-1;
  if(heavy>=0){
    day.splice(heavy+1,0,{type:'single',name:day[heavy].name+' (back-off)',sets:'1x12',b:['tb-midset'],note:'One lighter set · full range · every rep clean'});
    day.forEach(function(ex,i){ ex.num=i+1; });
  }
  // After the back-off rule: a 5x5 taken out of a superset gets no extra set.
  if(on('alone')){
    day=day.reduce(function(a,ex){
      const h=ex.type==='ss'&&['a','b'].find(s=>/^5x5$/.test(ex[s].sets));
      return a.concat(h?[standAlone(ex[h]),standAlone(ex[h==='a'?'b':'a'])]:[ex]);
    },[]);
    day.forEach(function(ex,i){ ex.num=i+1; });
  }
  (u.add||[]).forEach(function(x){ day.push(Object.assign({type:'single',num:day.length+1},x)); });
  day.forEach(function(ex){
    const five=l=>/^5x5\b/.test(l.sets);
    ex.rest=(ex.type==='ss'?(five(ex.a)||five(ex.b)?120:90):restFor(ex.name,ex.sets))+' sec';
  });
  return day;
}
function warmCard(icon,text,sub){
  return '<div class="warmup-card"><div style="font-size:20px;margin-top:1px;flex-shrink:0;">'+icon+'</div><div><div class="wu-text">'+text+'</div>'+
    '<div class="wu-sub" style="color:var(--muted);font-size:var(--fs-sm);margin-top:3px;">'+sub+'</div></div></div>';
}

function rS(ex,wk){
  const id=wk+'-s-'+ex.num,ck=checkState[id]?'checked':'';
  var rest=ex.rest||'60 sec';
  var bh=B(ex.b||[]);
  return '<div class="ex-card a-card a-hdr-card '+ck+'" data-id="'+id+'" data-type="single">'+
    '<div class="ex-body">'+
    '<div class="a-hdr"><div class="a-idx">'+ex.num+'</div>'+
    '<div class="a-head"><div class="ex-name a-name">'+ex.name+'</div></div>'+
    (ex.note?'<button type="button" class="a-info" aria-expanded="false" aria-label="Show coaching note">ⓘ</button>':'')+
    '<div class="a-hdr-meta">'+(bh?'<div class="a-badges">'+bh+'</div>':'')+
      '<div class="a-reps">'+aReps(ex.sets)+'</div></div>'+'</div>'+
    '<div class="a-strip"><div class="a-cell"><span class="k">Sets</span><span class="v"><span data-field="sets">'+ex.sets+'</span></span></div>'+
    '<div class="a-cell"><span class="k">Rest</span><span class="v">'+rest+'</span></div></div>'+
    '<div class="a-timerbar">'+makeRestTimer(rest,ex.name)+'</div>'+
    (ex.note?'<div class="a-notes">📝 '+ex.note+'</div>':'')+
    '</div></div>';
}
function rSS(ex,wk){
  const ia=wk+'-ss-'+ex.num+'a',ib=wk+'-ss-'+ex.num+'b';
  const ca=checkState[ia]?'checked':'',cb=checkState[ib]?'checked':'';
  function leg(side,who,idv,ckv){
    var note=who.note?'<div class="ex-note">'+who.note+'</div>':'';
    var rest=side==='B'?'<div class="ex-rest">'+makeRestTimer(ex.rest||'120 sec',who.name)+'</div>':'';
    var bh=B(who.b||[]);
    return '<div class="ss-ex '+ckv+'" data-id="'+idv+'" data-type="ssex">'+
      '<div class="ss-num">'+side+'</div><div class="ss-content">'+
      '<div class="ss-name">'+who.name+'</div>'+
      '<div class="a-ss-reps">'+aReps(who.sets)+'</div>'+
      '<span class="ex-sets a-ss-sets-hidden">'+who.sets+'</span>'+
      (bh?'<div class="a-badges">'+bh+'</div>':'')+
      note+rest+'</div></div>';
  }
  return '<div class="ss-card a-ss">'+
    '<div class="ss-header"><span class="ss-label">⚡ Superset #'+ex.num+'</span></div>'+
    leg('A',ex.a,ia,ca)+
    '<div class="ss-divider"><span class="ss-x">× SUPERSET ×</span></div>'+
    leg('B',ex.b,ib,cb)+
    '</div>';
}
function rEx(ex,wk){return ex.type==='ss'?rSS(ex,wk):rS(ex,wk);}
function attachEv(){
  document.querySelectorAll('[data-type="single"]').forEach(c=>
    c.addEventListener('click',e=>{if(e.target.closest(window.MC_CARD_TAP_IGNORE||'button,a,input,select,textarea'))return;const id=c.dataset.id;checkState[id]=!checkState[id];c.classList.toggle('checked');}));
  document.querySelectorAll('[data-type="ssex"]').forEach(c=>
    c.addEventListener('click',e=>{if(e.target.closest(window.MC_CARD_TAP_IGNORE||'button,a,input,select,textarea'))return;e.stopPropagation();const id=c.dataset.id;checkState[id]=!checkState[id];c.classList.toggle('checked');}));
}

// With no argument it redraws the open workout: Resume, a reload and a saved
// edit all ask for that after changing the week or a lift.
let openRec=null;
function render(rec){
  const again=!rec;
  rec=openRec=rec||openRec;
  var wm='';
  const revised=isRevised(), ex=trainedDay(rec), lv=levelNow(), wu=warmupOf(rec);
  if(revised){
    const first=(ex[0].a||ex[0]).name;
    wm+=warmCard('🔥','Warm-up: 5 easy minutes','Then 2 or 3 '+(/^pull-ups/i.test(first)?'easy':'lighter')+' sets of '+first);
  }
  if(wu) wm+=warmCard(wu.icon,wu.text,wu.sub);
  document.getElementById('app').innerHTML=
    '<div class="header"><a href="'+withWeek(rec.backHref,activeWeek)+'" class="back-link">← Back</a>'+
    '<div class="header-inner"><div class="eyebrow">'+rec.eyebrow+'</div>'+
    '<div class="title">'+rec.pageTitle+'</div>'+
    '<div><span class="week-badge">Week '+activeWeek+(revised?{novice:' · Novice',advanced:' · Advanced'}[lv]||'':' · Original')+(window.MC_STYLE&&window.MC_STYLE.on!=='written'?' · '+window.MC_STYLE.NAME[window.MC_STYLE.on].replace('&','&amp;'):'')+'</span></div></div></div>'+

    '<div class="content"><div class="tap-hint">Tap an exercise to log its sets</div>'+wm+
    ex.map(e=>rEx(e,activeWeek)).join('')+'</div>';
  attachEv();
  if(again) renderSummary(rec);
}

// Sets a prescription asks for, a second block included: "5x5 then 5x10" is 10,
// "12,10,8,8 then AMRAP" is 5. Drops ride on the set they follow.
function setCount(sets){
  return String(sets).split(/\bthen\b/i).reduce(function(n,part){
    const t=part.replace(/\bdrop\b.*$/i,'').trim(), m=/^(\d+)\s*x/i.exec(t);
    return n+(m?+m[1]:t.split(',').length);
  },0);
}

// One row per lift, supersets included, named exactly as its card is:
// mc-summary.js ticks a row off by that name. It also rewrites the three
// totals live; what is written here is only their first paint.
function summaryRows(rec){
  const rows=[], wu=warmupOf(rec);
  if(wu) rows.push({ num:'•', name:wu.text+' warmup', sets:'', reps:wu.reps||'Max reps' });
  trainedDay(rec).forEach(function(ex){
    (ex.type==='ss'?[['A',ex.a],['B',ex.b]]:[['',ex]]).forEach(function(l){
      rows.push({ num:ex.num+l[0], name:l[1].name, sets:setCount(l[1].sets)+' sets', reps:l[1].sets.replace(/(\d)x(?=\d|f)/g,'$1×').replace('×failure',' × failure') });
    });
  });
  return rows;
}

function renderSummary(rec){
  const s=rec.summary, rows=summaryRows(rec);
  const accent=rec.accent, rgb=rec.accentRgb;
  const rowsHtml=rows.map(r=>
    '<div class="sum-row" style="border-bottom-color:rgba('+rgb+',0.08);">'+
      '<span class="sum-ico">'+r.num+'</span>'+
      '<span class="sum-nm">'+r.name+'</span>'+
      '<div class="sum-dt">'+
        '<span class="sum-st" style="color:'+accent+';">'+r.sets+'</span>'+
        '<span class="sum-rp" style="color:'+accent+';">'+r.reps+'</span>'+
      '</div>'+
    '</div>'
  ).join('');
  const lifts=rows.length-(warmupOf(rec)?1:0);
  const totalsHtml=[['0 / '+lifts,'Exercises'],['0','Sets Done'],['0','Reps Done']].map(t=>
    '<div class="sum-tot" style="background:rgba('+rgb+',0.08);border:1px solid rgba('+rgb+',0.15);">'+
      '<div class="sum-tv sum-total-val" style="color:'+accent+';">'+t[0]+'</div>'+
      '<div class="sum-tl sum-total-label" style="color:'+accent+';">'+t[1]+'</div>'+
    '</div>'
  ).join('');
  var html='<div style="max-width:680px;margin:0 auto;padding:0 16px;">'+
    '<div class="summary-section sum-section">'+
      '<div class="sum-hd" style="color:'+accent+';">📊 Workout Summary '+
        '<span style="flex:1;height:1px;background:linear-gradient(90deg,rgba('+rgb+',0.3),transparent);display:block;"></span>'+
      '</div>'+
      '<div class="sum-card" style="background:#0f0f0f;border:1px solid rgba('+rgb+',0.2);">'+
        '<div class="sum-sub sum-subtitle" style="color:'+accent+';">'+s.subtitle+'</div>'+
        rowsHtml+
        '<div class="sum-div" style="background:rgba('+rgb+',0.15);"></div>'+
        '<div class="sum-grid">'+totalsHtml+'</div>'+
      '</div>'+
    '</div></div>';
  if(rec.nextWorkout){
    const nw=nextOf(rec);
    html+='<a href="'+withWeek(nw.href,activeWeek)+'" class="next-workout"><div class="next-workout-label">'+nw.label+'</div>'+
      '<div class="next-workout-row"><div class="next-workout-dot" style="background:'+nw.dotColor+';box-shadow:0 0 6px '+nw.dotColor+'66;"></div>'+
      '<div class="next-workout-name">'+nw.name+'</div><div class="next-workout-arrow">→</div></div></a>';
  }
  document.getElementById('mcSummary').innerHTML=html;
}

function init(pageId){
  const rec=MC_SPLITS[pageId];
  if(!rec){ console.error('MC.init: unknown pageId', pageId); return; }
  rec.id=pageId;
  document.title=rec.titleTag;
  render(rec);
  if(typeof updateProgress!=="undefined")updateProgress();
  renderSummary(rec);
}

// The next workout of this split (mc-finish.js nextUp()): the one after this in
// the week, or the first of the next week. Nothing after the last week.
window.MC_NEXT_WORKOUT=function(){
  const id=location.pathname.split('/').pop().replace('.html','').replace(/^mc-/,''), rec=MC_SPLITS[id];
  if(!rec) return null;
  const tag='Split '+(/^s(\d)/.exec(id)||[])[1];
  const nw=nextOf(rec);
  if(nw) return {t:tag+' · '+nw.name, href:withWeek(nw.href,activeWeek)};
  const mine=Object.keys(MC_SPLITS).filter(k=>MC_SPLITS[k].backHref===rec.backHref&&!MC_SPLITS[k].revisedOnly);
  const first=mine.filter(k=>!mine.some(j=>MC_SPLITS[j].nextWorkout&&MC_SPLITS[j].nextWorkout.href==='mc-'+k+'.html'))[0];
  if(first&&activeWeek===lastWeek()&&isRevised()) return {t:tag+' done · what’s next', href:rec.backHref+'?w='+activeWeek};
  if(!first||activeWeek>=lastWeek()) return null;
  return {t:tag+' · Week '+(activeWeek+1)+' · '+MC_SPLITS[first].pageTitle, href:withWeek('mc-'+first+'.html',activeWeek+1)};
};

window.MC={ init };
