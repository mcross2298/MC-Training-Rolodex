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
// One day as it is trained today: [{type,num,name,sets,rest,…}].
function dayOf(id,week,revised){
  const rec=MC_SPLITS[id], base=rec.data[week]||rec.data[1];
  if(!revised) return base;
  const u=(MC_SPLIT_UPDATES[id]||{})[week]||{}, swap=u.swap||{};
  const day=base.map(function(ex){
    if(ex.type==='ss') return Object.assign({},ex,{ a:swap[ex.num+'A']||ex.a, b:swap[ex.num+'B']||ex.b });
    return Object.assign({},ex,swap[ex.num]||{});
  });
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

function render(rec){
  var wm='';
  const revised=isRevised(), ex=dayOf(rec.id,activeWeek,revised);
  if(revised){
    const first=(ex[0].a||ex[0]).name;
    wm+=warmCard('🔥','Warm-up: 5 easy minutes','Then 2 or 3 '+(/^pull-ups/i.test(first)?'easy':'lighter')+' sets of '+first);
  }
  if(rec.warmup) wm+=warmCard(rec.warmup.icon,rec.warmup.text,rec.warmup.sub);
  document.getElementById('app').innerHTML=
    '<div class="header"><a href="'+withWeek(rec.backHref,activeWeek)+'" class="back-link">← Back</a>'+
    '<div class="header-inner"><div class="eyebrow">'+rec.eyebrow+'</div>'+
    '<div class="title">'+rec.pageTitle+'</div>'+
    '<div><span class="week-badge">Week '+activeWeek+(revised?'':' · Original')+'</span></div></div></div>'+

    '<div class="content"><div class="tap-hint">Tap an exercise to log its sets</div>'+wm+
    ex.map(e=>rEx(e,activeWeek)).join('')+'</div>';
  attachEv();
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
  const rows=[];
  if(rec.warmup) rows.push({ num:'•', name:rec.warmup.text+' warmup', sets:'', reps:'Max reps' });
  dayOf(rec.id,activeWeek,isRevised()).forEach(function(ex){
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
  const lifts=rows.length-(rec.warmup?1:0);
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
    const nw=rec.nextWorkout;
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
  if(rec.nextWorkout) return {t:tag+' · '+rec.nextWorkout.name, href:withWeek(rec.nextWorkout.href,activeWeek)};
  const mine=Object.keys(MC_SPLITS).filter(k=>MC_SPLITS[k].backHref===rec.backHref);
  const first=mine.filter(k=>!mine.some(j=>MC_SPLITS[j].nextWorkout&&MC_SPLITS[j].nextWorkout.href==='mc-'+k+'.html'))[0];
  if(!first||!MC_SPLITS[first].data[activeWeek+1]) return null;
  return {t:tag+' · Week '+(activeWeek+1)+' · '+MC_SPLITS[first].pageTitle, href:withWeek('mc-'+first+'.html',activeWeek+1)};
};

window.MC={ init };
