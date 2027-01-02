/* split-hub.js — week tabs for the five MC split hubs (mc-split1..5.html),
   fleet audit B-RED-001: one copy instead of five. */
(function(){
  var NOVICE={
    's5-push':'Chest press, shoulder press, incline press, lateral raises × pushdowns, push-ups on a bench',
    's5-pull':'Lat pulldown, supported row, cable row, straight arm pulldowns × face pulls, curls',
    's5-legs':'Goblet squat, leg press, dumbbell RDLs, hamstring curls × calf raises, glute bridge'
  };
  var w=parseInt(new URLSearchParams(location.search).get('w'))||1;
  document.addEventListener('DOMContentLoaded',function(){
    // A novice's three workouts run eight weeks; Advanced is a 4x5 where Expert is a 5x5.
    var lv=window.MC_LEVEL&&/^\/?(.*\/)?mc-split/.test(location.pathname)?MC_LEVEL.get('mc'):'expert', novice=lv==='novice'&&/mc-split5/.test(location.pathname);
    // Build tab bar
    var bar=document.createElement('div');
    bar.className='week-tabs'+(novice?' week-tabs-8':'');
    (novice?[1,2,3,4,5,6,7,8]:[1,2,3,4]).forEach(function(n){
      var b=document.createElement('button');
      b.className='week-tab'+(n===w?' active':'');
      b.textContent=novice?'Wk '+n:'Week '+n;
      if(novice)b.setAttribute('aria-label','Week '+n);
      b.onclick=function(){
        var u=new URL(location.href);
        u.searchParams.set('w',n);
        location.href=u.toString();
      };
      bar.appendChild(b);
    });
    // Insert after first .header or at top of body
    var h=document.querySelector('.header')||document.querySelector('.split-header')||document.querySelector('.hero');
    if(h)h.after(bar);else document.body.prepend(bar);

    // A workout only the Revised split has (cross-program-roadmap.md, XP-07).
    if(window.MC_PROGRAM_VERSION&&!MC_PROGRAM_VERSION.isRevised('mc'))
      document.querySelectorAll('[data-revised-only]').forEach(function(a){a.remove();});

    if(window.MC_LEVEL&&/mc-split\d/.test(location.pathname)){
      MC_LEVEL.mount('mc',bar);
      var split=/mc-split(\d)/.exec(location.pathname)[1], S=window.MC_STYLE;
      if(S)S.mount('mc',document.getElementById('mcLevel'),split);
      // The cards name the program's own sets; a style changes some of them.
      if(S&&lv!=='novice'&&S.get('mc',split)!=='written'&&(!window.MC_PROGRAM_VERSION||MC_PROGRAM_VERSION.isRevised('mc')))document.querySelectorAll('a.wcard .wcard-meta').forEach(function(m){
        m.textContent=m.textContent.replace(/ then (lighter sets|a pyramid)| 5×5| (high sets|pyramid(?!\/)|15|20)(?=[,\s]|$)/g,'').replace('high-rep ','');
      });
      if(lv!=='expert')document.querySelectorAll('a.wcard .wcard-meta').forEach(function(m){
        var page=(m.closest('a').getAttribute('href')||'').replace(/^mc-|\.html.*$/g,'');
        m.textContent=novice&&NOVICE[page]||m.textContent.replace(/5×5/g,'4×5');
      });
      if(novice){var pills=document.querySelector('.pills');if(pills)pills.innerHTML=['3 days a week','8 weeks','2–3 sets'].map(function(t){return '<span class="pill">'+t+'</span>';}).join('');}
    }

    // Patch all wcard links to pass ?w=N
    document.querySelectorAll('a.wcard').forEach(function(a){
      var href=a.getAttribute('href');
      if(href&&!href.includes('?')){
        a.setAttribute('href',href+'?w='+w);
      }
    });
  });
})();
