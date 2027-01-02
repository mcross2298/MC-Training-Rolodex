/* ==========================================================================
   mc-share.js — share custom programs & workouts as links (Horizon 3)
   --------------------------------------------------------------------------
   The whole payload travels IN the link (base64url JSON in the URL hash), so
   sharing needs no server, works offline-to-offline, and nothing is ever
   uploaded: send the link over any channel, the receiver opens import.html
   which previews and imports it on their device.

     MCShare.shareProgram(prog)   from cat-custom.html
     MCShare.shareWorkout(wk)     from build-workout.html
     MCShare.decode(hash)         used by import.html

   Uses the native share sheet when available, clipboard otherwise.
   ========================================================================== */
(function () {
  if (window.MCShare) return;

  var VERSION = 1;

  // unicode-safe base64url
  function b64e(s) {
    return btoa(unescape(encodeURIComponent(s)))
      .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function b64d(s) {
    s = s.replace(/-/g, '+').replace(/_/g, '/');
    while (s.length % 4) s += '=';
    return decodeURIComponent(escape(atob(s)));
  }

  function importUrl(type, data) {
    var payload = b64e(JSON.stringify({ t: type, v: VERSION, d: data }));
    var dir = location.href.split('#')[0].replace(/[^/]*$/, '');
    return dir + 'import.html#' + payload;
  }

  function decode(hash) {
    try {
      var o = JSON.parse(b64d(String(hash || '').replace(/^#/, '')));
      if (!o || o.v !== VERSION || (o.t !== 'program' && o.t !== 'workout') || !o.d) return null;
      return o;
    } catch (e) { return null; }
  }

  function deliver(url, title) {
    if (navigator.share) {
      navigator.share({ title: title, url: url }).catch(function () {});
      return;
    }
    var msg = '🔗 Link copied — send it to anyone with the app.\nThey open it and tap Import.';
    var done = function () { (window.MC_SHEET ? MC_SHEET.alert(msg) : Promise.resolve(window.alert(msg))); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(done, function () { prompt('Copy this link:', url); });
    } else {
      prompt('Copy this link:', url);
    }
  }

  // One lift out of a link, with everything the two builders can set (F-024). A
  // link is a stranger's text: each field is held to the shape the builders write.
  function lift(x, i) {
    x = x || {};
    var text = function (v, n) { return String(v == null ? '' : v).slice(0, n); };
    var num = function (v, lo, hi, or) { v = parseInt(v, 10); return isNaN(v) ? or : Math.min(hi, Math.max(lo, v)); };
    var fits = function (v, re) { v = text(v, 40).trim(); return re.test(v) ? v : ''; };
    var step = function (v) { return fits(v, /^(AMRAP|\d{1,3})$/); };
    var cluster = fits(x.cluster, /^\d{1,3}(\s*\+\s*\d{1,3}){1,9}$/);
    var drops = Array.isArray(x.drops) && x.drops.length ? x.drops : x.drop ? [x.drop] : [];
    var kind = fits(x.dropKind, /^(cluster|then|backoff)$/);   // what the extra rows are, when not drops
    var out = {
      name: text(x.name, 60), muscle: text(x.muscle, 20),
      sets: num(x.sets, 1, 12, 3), reps: text(x.reps || '10', 40),
      rest: num(x.rest, 0, 600, 0), tempo: fits(x.tempo, /^[\dX]{1,2}([-:][\dX]{1,2}){2,3}$/i),
      drops: drops.slice(0, 8).map(step).filter(function (d) { return d || kind; }), superset: i > 0 && !!x.superset,
      cluster: cluster, clusterRest: cluster || kind === 'cluster' ? fits(x.clusterRest, /^\d{1,3}\s?s(ec)?$/) || '15s' : ''
    };
    if (kind) out.dropKind = kind;
    return out;
  }
  // The same lift in words, for the preview and for whoever checks it.
  function words(x) {
    return x.sets + '×' + x.reps + (x.drops.length ? ' ' + (!x.dropKind ? 'drop' : x.dropKind === 'cluster' ? '+ cluster' : x.dropKind) + ' ' + x.drops.join(', ') : '') + (x.cluster ? ' cluster ' + x.cluster : '') +
      (x.tempo ? ' @ ' + x.tempo : '') + (x.superset ? ' (superset)' : '');
  }

  window.MCShare = {
    decode: decode,
    lift: lift,
    words: words,
    shareProgram: function (p) {
      // strip volatile fields — the receiver gets a fresh identity on import
      var d = { name: p.name, icon: p.icon, color: p.color, weeks: p.weeks, days: p.days };
      deliver(importUrl('program', d), 'MC Training program: ' + p.name);
    },
    shareWorkout: function (w) {
      var d = { name: w.name, exercises: w.exercises };
      deliver(importUrl('workout', d), 'MC Training workout: ' + w.name);
    }
  };
})();
