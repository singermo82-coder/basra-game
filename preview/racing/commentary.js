/* ---------- country commentator: short spoken lines, one set per country ----------
   The game already knows the player's country: S.env, the same value the plate and the
   country leaderboard use. This file maps that code to a folder of clips and plays one when
   a race event fires. Adding a country is a folder plus a manifest entry, never code.

   Nothing here touches the open path: the script is fetched on the first race frame, the
   manifest after that, and clips only as they are needed. If anything fails to load, the
   game plays exactly as it did before, with no commentary at all. */
(function () {
  if (window.COMMENT) return;
  var DIR = '/basra-game/preview/fx/commentary/';
  var FALLBACK = 'egypt';
  /* race event -> clip folder name */
  var EV = { go: 'start', pass: 'overtake', passed: 'overtaken', near: 'nearmiss', nitro: 'nitro', last: 'lastlap', final: 'final', crash: 'crash', hurt: 'crash', hit: 'crash', win: 'win', lose: 'lose',
    'warn-rocket': 'warn-rocket', 'warn-spikes': 'warn-spikes', 'warn-shield': 'warn-shield', 'warn-oil': 'warn-oil',
    'hit-rocket': 'hit-rocket', 'hit-spikes': 'hit-spikes', 'hit-shield': 'hit-shield', 'hit-oil': 'hit-oil', 'hit-caltrops': 'hit-spikes', 'hit-mine': 'hit-spikes', crashout: 'crashout',
    'podium-2': 'podium-2', 'podium-3': 'podium-3', 'podium-close': 'podium-close', 'podium-good': 'podium-good' };
  var GAP = 1.8;        /* never two lines closer than this */
  var EVGAP = 4.0;      /* same event never repeats faster than this */
  var WARM = 2;         /* clips per event fetched ahead of time */

  var S = { duckUntil: 0, cc: null, dir: null, man: null, ok: false, muted: false, last: -99, lastEv: {}, lastIdx: {}, warm: {}, els: [], i: 0, played: 0, failed: 0, log: [], pending: null, pendingAt: 0 };

  function now() { return (window.performance && performance.now ? performance.now() : Date.now()) / 1000; }
  function soundOn() { try { return localStorage.getItem('aq-sound') !== 'off'; } catch (e) { return true; } }
  function muted() { try { return localStorage.getItem('ar-cmt') === 'off'; } catch (e) { return false; } }
  function url(cc, ev, n) { return DIR + cc + '/' + ev + '-' + (n < 10 ? '0' : '') + n + '.m4a'; }
  function pick(arr, key) {
    if (!arr || !arr.length) return -1;
    /* the podium lines are thin (two clips each) and are heard once a race, so their last pick is
       kept on the device: the same podium line never plays in two races in a row, even after a reload */
    var pod = key.indexOf('podium') === 0, lastPod = 0;
    if (pod) { try { lastPod = +localStorage.getItem('ar-pod-' + key) || 0; } catch (e) { lastPod = 0; } }
    var i = Math.floor(Math.random() * arr.length);
    var last = pod ? lastPod : S.lastIdx[key];
    if (arr.length > 1 && (i + 1) === last) i = (i + 1) % arr.length;   /* never the same clip twice in a row */
    S.lastIdx[key] = i + 1;
    if (pod) { try { localStorage.setItem('ar-pod-' + key, String(i + 1)); } catch (e) { } }
    return i + 1;                                                   /* clip numbers start at 01, not 00 */
  }
  function el() {
    for (var k = 0; k < S.els.length; k++) { var a = S.els[k]; if (a.paused || a.ended || !a.src) return a; }
    if (S.els.length < 3) { var n = new Audio(); n.preload = 'none'; S.els.push(n); return n; }
    return S.els[S.i++ % S.els.length];
  }

  function warm() {
    if (!S.man || !S.dir) return;
    var evs = Object.keys(EV), seen = {};
    for (var i = 0; i < evs.length; i++) {
      var ev = EV[evs[i]]; if (seen[ev]) continue; seen[ev] = 1;
      var n = (S.man[S.dir] || {})[ev] || 0;
      for (var k = 1; k <= Math.min(WARM, n); k++) {
        var key = ev + k; if (S.warm[key]) continue; S.warm[key] = 1;
        var a = new Audio(); a.preload = 'auto'; a.src = url(S.dir, ev, k);   /* preload only, never played here */
        S.els.push(a); if (S.els.length >= 6) return;
      }
    }
  }

  function load() {
    if (S.man || S.loading) return;
    S.loading = true;
    fetch(DIR + 'manifest.json', { cache: 'no-cache' })   /* revalidated, not force-cached: a country added to the manifest later must reach players who already loaded the page */
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) {
        S.man = j || {};
        resolve();
        var idle = window.requestIdleCallback || function (f) { return setTimeout(f, 1200); };
        idle(warm);
        if (S.pending && now() - S.pendingAt < 5.0) { var k = S.pending; S.pending = null; fire(k); }   /* a line fired while the manifest was still loading is not lost */
      })
      .catch(function () { S.man = null; S.loading = false; });
  }

  function resolve() {   /* pick the country set, falling back to Egyptian when a country has none yet */
    if (!S.man) return;
    var cc = S.cc;
    S.dir = (S.man[cc] && Object.keys(S.man[cc]).length) ? cc : FALLBACK;
    if (!S.man[S.dir]) { S.ok = false; return; }          /* no set at all: stay silent, the game is unchanged */
    S.ok = true;
  }

  function fire(kind) {
    if (!S.ok) { S.pending = kind; S.pendingAt = now(); S.why = 'not-ready'; return; }
    if (muted() || !soundOn()) { S.why = 'muted'; return; }
    var ev = EV[kind]; if (!ev) { S.why = 'no-event:' + kind; return; }
    var set = S.man[S.dir] || {}; var n = set[ev] || 0; var useDir = S.dir;
    if (!n) { var fb = S.man[FALLBACK] || {}; if (fb[ev]) { n = fb[ev]; useDir = FALLBACK; } }   /* a country that has not recorded this event yet borrows the Egyptian line */
    if (!n) { S.why = 'no-clips:' + S.dir + '/' + ev; return; }
    var t = now();
    var hitLine = kind.indexOf('hit-') === 0;   /* a hit lands well under a second after its own warning: the reaction cuts in instead of losing the gap */
    if (!hitLine && t - S.last < GAP) { S.why = 'gap'; return; }
    if (t - (S.lastEv[ev] || -99) < EVGAP) { S.why = 'event-gap'; return; }
    var idx = pick(Array.from({ length: n }, function (_, i) { return i + 1; }), ev);
    if (idx < 1) { S.why = 'pick'; return; }
    S.why = 'ok';
    var a = el();
    if (hitLine) for (var q = 0; q < S.els.length; q++) { var o = S.els[q]; if (o && o !== a && !o.paused) { try { o.pause(); o.currentTime = 0; } catch (e) { } } }   /* one voice: the reaction replaces the line it interrupts */
    try {
      a.src = url(useDir, ev, idx); a.volume = 1.0;
      S.duckUntil = t + 2.6;                       /* the music drops under the line and comes back after it */
      a.onloadedmetadata = function () { S.duckUntil = Math.max(S.duckUntil, now() + (a.duration || 2.4) + 0.25); };
      a.onended = function () { S.duckUntil = Math.min(S.duckUntil, now() + 0.25); };
      var p = a.play();
      if (p && p.catch) p.catch(function () { S.failed++; });
      S.last = t; S.lastEv[ev] = t; S.played++;
      S.log.push({ ev: ev, src: url(useDir, ev, idx), at: +t.toFixed(2) }); if (S.log.length > 20) S.log.shift();
    } catch (e) { S.failed++; }
  }

  window.COMMENT = {
    init: function (cc) { S.cc = cc || FALLBACK; S.muted = muted(); if (S.man) resolve(); else load(); return S; },
    fire: fire,
    muted: function () { return muted(); },
    duck: function () { return now() < S.duckUntil ? 0.3 : 1; },   /* 1 = music at its normal level */
    setMuted: function (v) { try { localStorage.setItem('ar-cmt', v ? 'off' : 'on'); } catch (e) { } S.muted = !!v; },
    stats: function () { return { ok: S.ok, country: S.dir, requested: S.cc, played: S.played, failed: S.failed, clips: S.man ? Object.keys(S.man).length : 0, log: S.log.slice(-20), ducking: now() < S.duckUntil, why: S.why || null, playing: S.els.filter(function (a) { return a && !a.paused && a.currentTime > 0; }).map(function (a) { return { src: (a.src || '').split('/').slice(-2).join('/'), t: +a.currentTime.toFixed(2), dur: +(a.duration || 0).toFixed(2) }; }) }; }
  };
})();
