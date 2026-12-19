/* split-hub.js — week tabs for the five MC split hubs (mc-split1..5.html),
   fleet audit B-RED-001: one copy instead of five. */
(function(){
  var w=parseInt(new URLSearchParams(location.search).get('w'))||1;
  document.addEventListener('DOMContentLoaded',function(){
    // Build tab bar
    var bar=document.createElement('div');
    bar.className='week-tabs';
    [1,2,3,4].forEach(function(n){
      var b=document.createElement('button');
      b.className='week-tab'+(n===w?' active':'');
      b.textContent='Week '+n;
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

    // Patch all wcard links to pass ?w=N
    document.querySelectorAll('a.wcard').forEach(function(a){
      var href=a.getAttribute('href');
      if(href&&!href.includes('?')){
        a.setAttribute('href',href+'?w='+w);
      }
    });
  });
})();
