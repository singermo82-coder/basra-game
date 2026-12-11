/* ---------- country commentator: short spoken lines, one set per country ----------
   The game already knows the player's country: S.env, the same value the plate and the
   country leaderboard use. This file maps that code to a folder of clips and plays one when
   a race event fires. Adding a country is a folder plus a manifest entry, never code.

   Nothing here touches the open path: the script is fetched on the first race frame, the
   manifest after that, and clips only as they are needed. If anything fails to load, the
   game plays exactly as it did before, with no commentary at all. */
(function () {
  if (window.COMMENT) return;
  var DIR = '/basra-game/racing/fx/commentary/';
  var FALLBACK = 'egypt';
  /* race event -> clip folder name */
  var EV = { go: 'start', pass: 'overtake', passed: 'overtaken', near: 'nearmiss', nitro: 'nitro', last: 'lastlap', final: 'final', crash: 'crash', hurt: 'crash', hit: 'crash', win: 'win', lose: 'lose',
    'warn-rocket': 'warn-rocket', 'warn-spikes': 'warn-spikes', 'warn-shield': 'warn-shield', 'warn-oil': 'warn-oil',
    'hit-rocket': 'hit-rocket', 'hit-spikes': 'hit-spikes', 'hit-shield': 'hit-shield', 'hit-oil': 'hit-oil', 'hit-caltrops': 'hit-spikes', 'hit-mine': 'hit-spikes', crashout: 'crashout',
    'podium-2': 'podium-2', 'podium-3': 'podium-3', 'podium-close': 'podium-close', 'podium-good': 'podium-good' };
  var GAP = 1.8;        /* never two lines closer than this */
  var EVGAP = 4.0;      /* same event never repeats faster than this */
  /* a race fires far more events than it can speak: overtakes arrive in bursts, a hazard warns
     every frame it is in range, and nitro fires whenever the player holds it. A first-come gate
     let whichever event happened to land after the gap win every slot, so the loudest one took
     the race. Lines now wait in a short queue and the most telling one is spoken first. */
  var PRIO = { start: 95, win: 100, 'podium-2': 92, 'podium-3': 92, 'podium-close': 88, 'podium-good': 88, lastlap: 85, final: 82, crashout: 80,
    'hit-rocket': 70, 'hit-spikes': 66, 'hit-oil': 60, 'hit-shield': 60, 'hit-caltrops': 60, 'hit-mine': 60,
    crash: 62, 'warn-rocket': 58, nearmiss: 55, 'warn-spikes': 52, 'warn-oil': 52, 'warn-shield': 52, overtake: 50, overtaken: 44, lose: 40, nitro: 30 };
  var COOL = { nitro: 14, overtake: 8, overtaken: 8, nearmiss: 9, 'warn-rocket': 12, 'warn-spikes': 12, 'warn-oil': 12, 'warn-shield': 12,
    crash: 10, lastlap: 20, final: 25, lose: 15, start: 0, win: 0, crashout: 0, 'podium-2': 0, 'podium-3': 0, 'podium-close': 0, 'podium-good': 0 };
  var ALWAYS = { start: 1, win: 1, crashout: 1, 'podium-2': 1, 'podium-3': 1, 'podium-close': 1, 'podium-good': 1 };   /* a moment that may follow itself */
  var QMAX = 6, QLIFE = 7.0;
  var WARM = 2;         /* clips per event fetched ahead of time */

  var S = { duckUntil: 0, cc: null, dir: null, man: null, ok: false, muted: false, last: -99, lastEv: {}, lastIdx: {}, lastCat: '', q: [], pumpT: 0, warm: {}, els: [], i: 0, played: 0, failed: 0, log: [], pending: null, pendingAt: 0 };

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

  function clips(ev) {
    var set = S.man[S.dir] || {}; var n = set[ev] || 0, useDir = S.dir;
    if (!n) { var fb = S.man[FALLBACK] || {}; if (fb[ev]) { n = fb[ev]; useDir = FALLBACK; } }   /* a country with no recording yet borrows the Egyptian line */
    return { n: n, dir: useDir };
  }
  function fire(kind) {
    if (!S.ok) { S.pending = kind; S.pendingAt = now(); S.why = 'not-ready'; return; }
    if (muted() || !soundOn()) { S.why = 'muted'; return; }
    var ev = EV[kind]; if (!ev) { S.why = 'no-event:' + kind; return; }
    var c = clips(ev); if (!c.n) { S.why = 'no-clips:' + S.dir + '/' + ev; return; }
    var t = now(), pr = PRIO[kind] !== undefined ? PRIO[kind] : (PRIO[ev] !== undefined ? PRIO[ev] : 40);
    for (var i = 0; i < S.q.length; i++) {          /* a burst of one event is one line, keeping the best weight */
      if (S.q[i].ev === ev) { S.q[i].t = t; if (pr > S.q[i].prio) S.q[i].prio = pr; S.why = 'queued'; pump(); return; }
    }
    S.q.push({ kind: kind, ev: ev, dir: c.dir, n: c.n, prio: pr, t: t });
    if (S.q.length > QMAX) { S.q.sort(function (a, b) { return b.prio - a.prio; }); S.q.length = QMAX; }
    pump();
  }
  function later() { if (S.pumpT) return; S.pumpT = setTimeout(function () { S.pumpT = 0; pump(); }, 320); }
  function pump() {
    if (!S.ok || !S.q.length) return;
    var t = now();
    if (t - S.last < GAP) { S.why = 'gap'; later(); return; }
    var i, best = -1;
    for (i = 0; i < S.q.length; i++) {
      var it = S.q[i];
      if (t - it.t > QLIFE) { S.q.splice(i, 1); i--; continue; }                                   /* a line that waited too long is dropped, not read late */
      if (t - (S.lastEv[it.ev] || -99) < (COOL[it.ev] !== undefined ? COOL[it.ev] : EVGAP)) continue;
      if (it.ev === S.lastCat && !ALWAYS[it.kind]) continue;                                       /* never the same category twice in a row */
      if (best < 0 || it.prio > S.q[best].prio) best = i;
    }
    if (best < 0) { S.why = 'cooldown'; later(); return; }
    play(S.q.splice(best, 1)[0]);
  }
  function play(it) {
    var t = now(), ev = it.ev, useDir = it.dir, n = it.n;
    var idx = pick(Array.from({ length: n }, function (_, i) { return i + 1; }), ev);
    if (idx < 1) { S.why = 'pick'; return; }
    var hitLine = it.kind.indexOf('hit-') === 0;   /* a hit lands well under a second after its own warning: the reaction cuts in instead of losing the gap */
    var a = el();
    if (hitLine) for (var q = 0; q < S.els.length; q++) { var o = S.els[q]; if (o && o !== a && !o.paused) { try { o.pause(); o.currentTime = 0; } catch (e) { } } }   /* one voice: the reaction replaces the line it interrupts */
    S.why = 'ok';
    try {
      a.src = url(useDir, ev, idx); a.volume = 1.0;
      S.duckUntil = t + 2.6;
      a.onloadedmetadata = function () { S.duckUntil = Math.max(S.duckUntil, now() + (a.duration || 2.4) + 0.25); };
      a.onended = function () { S.duckUntil = Math.min(S.duckUntil, now() + 0.25); };
      var p = a.play();
      if (p && p.catch) p.catch(function () { S.failed++; });
      S.last = t; S.lastEv[ev] = t; S.lastCat = ev; S.played++;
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
