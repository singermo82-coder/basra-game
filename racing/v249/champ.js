/* بطل اليوم — the champion of the day.
   The fastest lap anyone sets on a track today becomes a ghost you can race, and that player's
   car sits on the menu until somebody beats their time.

   This file owns the truth: the day, the record, the server, the menu card and the crown.
   The game owns the driving: it records the lap, plays the ghost back, and calls in here when a
   lap is done. Nothing here invents a time - every record is a lap somebody actually drove.

   No modules, no build step: a plain script, loaded before the game, so the card can be on the
   menu before three.js has arrived. */
(function () {
  'use strict';
  var SB = 'https://fmqseuzljkuzpwawmdud.supabase.co/rest/v1/rpc/';
  var KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZtcXNldXpsamt1enB3YXdtZHVkIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTU2MDg0MjMsImV4cCI6MjExMTE4NDQyM30.WdBy-yc_VCteR6-qaimY9wj3aaJipNwz1hcWNj9NO_o';
  var H = { apikey: KEY, Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json' };
  /* ?champ=local is the same kind of lever the game already carries (?autopilot, ?skipcd, ?shot):
     the whole loop runs against this device only, so a test lap never lands on the live board. */
  var TEST = /[?&]champ=local/.test(location.search);
  var LS = TEST ? 'ar-champ-test' : 'ar-champ-v1';   /* this device's copy: the day's champions and my own laps */
  var TTL = 7000;                  /* ms a server call may hang before it counts as offline */

  var CC = { egypt: 'eg', saudi: 'sa', uae: 'ae', qatar: 'qa', kuwait: 'kw', palestine: 'ps', morocco: 'ma', jordan: 'jo', lebanon: 'lb' };
  var CNAME = { egypt: 'مصر', saudi: 'السعودية', uae: 'الإمارات', qatar: 'قطر', kuwait: 'الكويت', palestine: 'فلسطين', morocco: 'المغرب', jordan: 'الأردن', lebanon: 'لبنان' };
  var DNAME = ['سهل', 'صعب', 'صعب جدا'];

  /* ---------------------------------------------------------------- day ---- */
  /* the day is Cairo's day, the same clock the rest of the game already counts on */
  function dayKey(d) {
    d = d || new Date();
    try {
      return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
    } catch (e) { }
    var t = new Date(d.getTime() + 2 * 3600e3);
    return t.getUTCFullYear() + '-' + ('0' + (t.getUTCMonth() + 1)).slice(-2) + '-' + ('0' + t.getUTCDate()).slice(-2);
  }
  var today = dayKey();
  /* the server row for a day: yymmdd. Digits 0 and 1 never appear in a room code, so this key
     can never collide with a real online room in the same table. */
  function code(day) { return day.slice(2).replace(/-/g, ''); }
  function msToMidnight() {
    var now = new Date(), cairo = new Date(now.toLocaleString('en-US', { timeZone: 'Africa/Cairo' }));
    var next = new Date(cairo.getTime()); next.setHours(24, 0, 0, 0);
    return Math.max(60000, next.getTime() - cairo.getTime());
  }
  setTimeout(function () { if (dayKey() !== today) location.reload(); }, msToMidnight() + 5000);

  /* ------------------------------------------------------------- records ---- */
  var ST = { day: today, ch: {}, mine: {} };
  function load() {
    var o = null;
    try { o = JSON.parse(localStorage.getItem(LS) || 'null'); } catch (e) { }
    if (!o || o.day !== today) { ST = { day: today, ch: {}, mine: {} }; return; }
    ST = { day: o.day, ch: o.ch || {}, mine: o.mine || {} };
  }
  function save() { try { localStorage.setItem(LS, JSON.stringify(ST)); } catch (e) { } }

  function key(env, diff) { return env + ':' + (diff | 0); }

  /* a record is only believed when it could be a real lap of this track: right day, right track,
     a time a car can actually do, and a ghost whose samples line up with that time */
  function valid(r, env, diff) {
    if (!r || typeof r !== 'object') return false;
    if (r.v !== 1 || r.day !== today) return false;
    if (r.env !== env || (r.diff | 0) !== (diff | 0)) return false;
    var t = +r.t; if (!(t > 4 && t < 900)) return false;
    if (typeof r.g !== 'string' || r.g.length < 60 || r.g.length > 90000) return false;
    if (!(+r.n > 40)) return false;
    if (+r.n > t * 22 + 90) return false;   /* no more samples than a lap can carry */
    return true;
  }

  function fmt(t) { t = +t || 0; var m = Math.floor(t / 60), s = t - m * 60; return m + ':' + (s < 10 ? '0' : '') + s.toFixed(2); }
  function arNum(s) { return String(s).replace(/[0-9]/g, function (d) { return '٠١٢٣٤٥٦٧٨٩'[+d]; }); }

  /* -------------------------------------------------------------- ghost ---- */
  var TAU = Math.PI * 2;
  function b64(buf) {
    var b = new Uint8Array(buf), s = '', i, CH = 0x8000;
    for (i = 0; i < b.length; i += CH) s += String.fromCharCode.apply(null, b.subarray(i, i + CH));
    try { return btoa(s); } catch (e) { return ''; }
  }
  function unb64(str) {
    var s = atob(str), b = new Uint8Array(s.length), i;
    for (i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
    return b;
  }
  /* 7 bytes a sample: x, z, y in centimetres, heading as a byte of the turn */
  function encode(a) {
    if (!a || !a.length) return '';
    var n = Math.min(a.length, 9000), buf = new ArrayBuffer(4 + n * 7), dv = new DataView(buf), o = 4, i, p;
    dv.setUint16(0, 1); dv.setUint16(2, n);
    for (i = 0; i < n; i++) {
      p = a[i];
      dv.setInt16(o, Math.max(-32000, Math.min(32000, Math.round(p.x * 100))), true);
      dv.setInt16(o + 2, Math.max(-32000, Math.min(32000, Math.round(p.z * 100))), true);
      dv.setInt16(o + 4, Math.max(-32000, Math.min(32000, Math.round(p.y * 100))), true);
      dv.setUint8(o + 6, Math.round(((p.h % TAU) + TAU) % TAU / TAU * 256) & 255);
      o += 7;
    }
    return b64(buf);
  }
  function decode(g) {
    if (!g) return null;
    var b;
    try { b = unb64(g); } catch (e) { return null; }
    if (!b || b.length < 12) return null;
    var dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    if (dv.getUint16(0) !== 1) return null;
    var n = dv.getUint16(2); if (!n || b.length < 4 + n * 7) return null;
    var out = new Float32Array(n * 4), o = 4, i, k = 0, lastX = 0, lastZ = 0;
    for (i = 0; i < n; i++) {
      var x = dv.getInt16(o, true) / 100, z = dv.getInt16(o + 2, true) / 100, y = dv.getInt16(o + 4, true) / 100, h = dv.getUint8(o + 6) / 256 * TAU;
      o += 7;
      /* a sample that teleports across the map is not a lap anybody drove */
      if (i && (Math.abs(x - lastX) > 60 || Math.abs(z - lastZ) > 60)) return null;
      lastX = x; lastZ = z;
      out[k++] = x; out[k++] = z; out[k++] = y; out[k++] = h;
    }
    return { n: n, a: out };
  }
  /* where the ghost is at u seconds into the lap */
  function at(G, t, rec) {
    if (!G || !G.n) return null;
    var f = Math.max(0, Math.min(G.n - 1, (t / Math.max(0.001, +rec.t)) * (G.n - 1)));
    var i = Math.floor(f), j = Math.min(G.n - 1, i + 1), u = f - i, a = G.a, k = i * 4, l = j * 4;
    var h0 = a[k + 3], h1 = a[l + 3], d = ((h1 - h0 + Math.PI) % TAU + TAU) % TAU - Math.PI;
    return {
      x: a[k] + (a[l] - a[k]) * u,
      z: a[k + 1] + (a[l + 1] - a[k + 1]) * u,
      y: a[k + 2] + (a[l + 2] - a[k + 2]) * u,
      h: h0 + d * u
    };
  }

  /* ------------------------------------------------------------- server ---- */
  function rpc(fn, body, ms) {
    var ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var tm = ctl ? setTimeout(function () { try { ctl.abort(); } catch (e) { } }, ms || TTL) : null;
    return fetch(SB + fn, { method: 'POST', cache: 'no-store', headers: H, body: JSON.stringify(body || {}), signal: ctl ? ctl.signal : undefined })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) { if (tm) clearTimeout(tm); return j; })
      .catch(function () { if (tm) clearTimeout(tm); return null; });
  }
  var net = { ok: false, at: 0, v: 0 };
  function readDay() {
    if (TEST) { net.ok = false; return Promise.resolve(null); }
    return rpc('racing_get', { p_code: code(today) }).then(function (j) {
      if (!j || !j.ok) { net.ok = false; return null; }
      net.ok = true; net.at = Date.now(); net.v = j.v || 0;
      var d = j.data && j.data.ch ? j.data.ch : {};
      var n = 0, k, r;
      for (k in d) {
        r = d[k];
        if (r && typeof r === 'object' && r.day === today) { ST.ch[k] = r; n++; }
      }
      if (n) save();
      return d;
    });
  }
  /* compare-and-set: the day's record is one row, so two people beating each other at the same
     moment cannot overwrite one another - the loser re-reads and tries again once */
  function writeDay(data, expect, tries) {
    if (TEST) return Promise.resolve(false);
    return rpc('racing_put', { p_code: code(today), p_data: { v: 1, day: today, ch: data }, p_expect: expect }).then(function (j) {
      if (j && j.ok) { net.v = j.v || 0; net.ok = true; return true; }
      if (!j || !j.conflict || tries <= 0) return false;
      return rpc('racing_get', { p_code: code(today) }).then(function (g) {
        if (!g || !g.ok) return false;
        var cur = (g.data && g.data.ch) || {}, k;
        for (k in cur) if (cur[k] && cur[k].day === today && !ST.ch[k]) ST.ch[k] = cur[k];
        /* merge: every key keeps the faster of the two */
        for (k in ST.ch) {
          var mine = ST.ch[k], theirs = cur[k];
          if (theirs && !(mine && +mine.t < +theirs.t)) continue;
          cur[k] = mine;
        }
        save();
        return writeDay(cur, g.v || 0, tries - 1);
      });
    }).catch(function () { return false; });
  }

  /* --------------------------------------------------------------- crown ---- */
  function champion(env, diff) {
    var k = key(env, diff), a = ST.ch[k], b = ST.mine[k];
    if (a && valid(a, env, diff)) return a;
    if (b && valid(b, env, diff)) return b;      /* nobody else today: the crown is on this device */
    return null;
  }
  function isMine(r) { return !!r && !!r.self; }
  function me() {
    var nm = '', cc = null;
    try { nm = (localStorage.getItem('aq-name') || '').slice(0, 14); } catch (e) { }
    try { cc = localStorage.getItem('ar-cc') || null; } catch (e) { }
    return { nm: nm || 'لاعب', cc: cc };
  }

  /* a lap just finished in the game: record it, and take the crown if it is faster */
  function onLap(o) {
    if (!o || !(o.t > 4) || o.env == null) return null;
    var env = o.env, diff = o.diff | 0, k = key(env, diff), prev = champion(env, diff);
    var who = me();
    var rec = {
      v: 1, day: today, env: env, diff: diff, t: Math.round(+o.t * 100) / 100,
      nm: who.nm, cc: CC[env] || who.cc || '', car: o.car | 0, wr: o.worn || {}, veh: (o.veh || 'kart'),
      n: o.n | 0, g: o.g || '', self: 1, ts: Date.now()
    };
    try { window.__cdbg = Object.assign(window.__cdbg || {}, { why: 'checked', t: rec.t, n: rec.n, glen: (rec.g || '').length, day: rec.day, today: today }); } catch (e) { }
    if (!valid(rec, env, diff)) return null;   /* a lap that cannot be believed is not recorded */
    var beat = !prev || rec.t < +prev.t;
    if (!beat) return { beat: false, rec: rec, prev: prev };
    ST.mine[k] = rec;
    /* my own lap becomes the ghost at once, so the game never has to wait for the server */
    if (!ST.ch[k] || rec.t < +ST.ch[k].t) ST.ch[k] = rec;
    save();
    var payload = {}; for (var kk in ST.ch) payload[kk] = ST.ch[kk];
    writeDay(payload, net.v, 2).then(function (ok) {
      if (!ok) return;
      paint(); if (window.__champShot) window.__champShot();
    });
    return { beat: true, rec: rec, prev: prev };
  }

  function refresh() {
    return readDay().then(function () { paint(); if (window.__champShot) window.__champShot(); });
  }

  /* ----------------------------------------------------------------- ui ---- */
  var CSS = ''
    + '#champCard{position:relative;overflow:hidden;isolation:isolate;border-color:rgba(255,205,110,.55)!important;background:linear-gradient(180deg,rgba(58,44,16,.96),rgba(20,15,8,.97))!important;box-shadow:0 2px 12px rgba(0,0,0,.5),inset 0 0 0 1px rgba(255,214,130,.22)!important}'
    + '#champCard.own{border-color:rgba(255,255,255,.24)!important;background:linear-gradient(180deg,rgba(44,45,53,.96),rgba(16,17,21,.97))!important}'
    + '#champCard.empty{border-color:rgba(255,255,255,.2)!important;background:linear-gradient(180deg,rgba(34,35,42,.96),rgba(14,15,19,.97))!important}'
    + '#champCard img.ccCar{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;object-position:center;opacity:.95;z-index:0;pointer-events:none;filter:saturate(1.1) drop-shadow(0 6px 10px rgba(0,0,0,.55))}'
    + '#champCard::after{content:"";position:absolute;inset:0;z-index:0;pointer-events:none;background:linear-gradient(to left,rgba(10,7,3,.92) 0%,rgba(10,7,3,.72) 42%,rgba(10,7,3,.18) 100%)}'
    + '#champCard{max-width:100%;min-width:0;box-sizing:border-box}'
    + '#champCard .ccIn{position:relative;z-index:1;min-width:0;overflow:hidden}'
    + '#champCard.empty .ccTx small{white-space:normal}'
    + '#champCard.empty .ccSep{display:none}'
    + '#champCard .ccIn{display:flex;align-items:center;flex-direction:row;gap:calc(var(--u)*.9);width:100%;min-height:calc(var(--u)*3.4)}'
    + '#champCard .ccCr{width:calc(var(--u)*2.6);height:calc(var(--u)*2.6);flex:none;display:grid;place-items:center;font-size:calc(var(--u)*2.1);line-height:1}'
    + '#champCard .ccTx{flex:1;min-width:0;display:flex;flex-direction:column;align-items:flex-start;gap:2px;text-align:right}'
    + '#champCard{min-height:calc(var(--u)*4.7)}'
    + '#champCard .ccTx b{font-size:calc(var(--u)*1.45);line-height:1.1;color:#ffe3a6;white-space:nowrap}'
    + '#champCard.own .ccTx b{color:#fff}'
    + '#champCard .ccTx small{display:flex;align-items:center;gap:calc(var(--u)*.5);font-size:calc(var(--u)*1.15);line-height:1.15;color:#e8d6ae;white-space:nowrap;overflow:hidden;max-width:100%}'
    + '#champCard .ccNm{font-style:normal;overflow:hidden;text-overflow:ellipsis;min-width:0}'
    + '#champCard .ccTm{font-style:normal;font-weight:900;color:#ffd66e;direction:ltr;flex:none}'
    + '#champCard .ccSep{opacity:.5;flex:none}'
    + '@media (max-height:560px){#champCard{min-height:calc(var(--u)*4.1)}#champCard .ccTx b{font-size:calc(var(--u)*1.3)}#champCard .ccTx small{font-size:calc(var(--u)*1.1)}#champCard .ccNm,#champCard .ccSep{display:none}}'
    /* ---- the sheet ---- */
    + '#champSheet{position:fixed;inset:0;z-index:2147483000;display:none;direction:rtl;font-family:Cairo,Tahoma,sans-serif;color:#fff}'
    + '#champSheet.on{display:block}'
    + '#champSheet .csc{position:absolute;inset:0;background:rgba(4,3,8,.9);backdrop-filter:blur(3px)}'
    + '#champSheet .csb{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:min(94vw,520px);max-height:94vh;overflow:auto;border-radius:22px;padding:18px 18px 16px;box-sizing:border-box;background:radial-gradient(120% 70% at 50% 0%,#3a2a10 0%,#14100c 55%,#0b0a0d 100%);box-shadow:0 24px 70px rgba(0,0,0,.75),inset 0 0 0 1px rgba(255,214,130,.35)}'
    + '#champSheet .csx{position:absolute;top:10px;left:10px;width:34px;height:34px;border-radius:50%;border:1px solid rgba(255,255,255,.22);background:rgba(0,0,0,.35);color:#fff;font:900 18px/1 Cairo,sans-serif;cursor:pointer}'
    + '#champSheet h3{margin:2px 0 2px;text-align:center;font:900 21px/1.3 Cairo,sans-serif;color:#ffd98a;letter-spacing:.2px}'
    + '#champSheet .csSub{text-align:center;font:700 12px/1.5 Cairo,sans-serif;color:#c9bda4}'
    + '#champSheet .csArt{position:relative;margin:10px 0 6px;border-radius:16px;overflow:hidden;padding:10px 12px 6px;box-sizing:border-box;background:radial-gradient(120% 90% at 50% 30%,#2a2114 0%,#14110c 70%,#0b0a08 100%);box-shadow:inset 0 0 0 1px rgba(255,214,130,.18)}'
    + '#champSheet .csArt img{display:block;width:100%;height:auto;object-fit:contain;filter:drop-shadow(0 10px 18px rgba(0,0,0,.6))}'
    + '#champSheet .csArt .csBadge{position:absolute;top:8px;right:8px;display:flex;align-items:center;gap:6px;padding:4px 9px;border-radius:999px;background:rgba(8,6,4,.72);font:800 12px/1 Cairo,sans-serif;color:#ffe6b0;box-shadow:inset 0 0 0 1px rgba(255,214,130,.35)}'
    + '#champSheet .csArt .csBadge img{width:18px;height:13px;object-fit:cover;border-radius:3px}'
    + '#champSheet .csWho{display:flex;align-items:center;justify-content:center;gap:8px;margin-top:4px;font:800 15px/1.4 Cairo,sans-serif;color:#fff}'
    + '#champSheet .csWho img{width:24px;height:17px;object-fit:cover;border-radius:3px;box-shadow:0 0 0 1px rgba(255,255,255,.25)}'
    + '#champSheet .csTime{text-align:center;font:900 40px/1.1 Cairo,sans-serif;color:#ffd76e;direction:ltr;margin:4px 0 0;text-shadow:0 0 24px rgba(255,170,40,.45)}'
    + '#champSheet .csNote{text-align:center;font:700 12.5px/1.6 Cairo,sans-serif;color:#d8cbb2;margin:8px 6px 0}'
    + '#champSheet .csRow{display:flex;gap:8px;margin-top:14px}'
    + '#champSheet .csRow button{flex:1;height:52px;border:0;border-radius:14px;font:900 17px/1 Cairo,sans-serif;cursor:pointer}'
    + '#champSheet .csGo{background:linear-gradient(180deg,#ffd979,#d8a02a 55%,#a9761a);color:#2a1802;box-shadow:0 8px 24px rgba(216,160,42,.4),inset 0 1px 0 rgba(255,255,255,.55)}'
    + '#champSheet .csNo{background:rgba(255,255,255,.08);color:#efe6d4;box-shadow:inset 0 0 0 1px rgba(255,255,255,.18)}'
    /* ---- the crown moment ---- */
    + '#champCrown{position:fixed;left:0;top:0;width:clamp(160px,26vw,250px);z-index:2147483200;display:none;direction:rtl;font-family:Cairo,Tahoma,sans-serif;pointer-events:none}'
    + '#champCrown.on{display:block}'
    + '#champCrown .cw{position:relative;text-align:center;padding:12px 14px;border-radius:16px;background:linear-gradient(180deg,rgba(90,62,10,.74),rgba(14,11,6,.74));box-shadow:0 10px 30px rgba(0,0,0,.45),inset 0 0 0 1px rgba(255,214,130,.45);backdrop-filter:blur(7px);-webkit-backdrop-filter:blur(7px);animation:cwIn .35s ease-out both}'
    + '#champCrown .cw .crown{line-height:0;margin-bottom:2px}'
    + '#champCrown .cw .crown svg{width:24px;height:24px;display:block;margin:0 auto;filter:drop-shadow(0 0 8px rgba(255,190,60,.75))}'
    + '#champCrown .cw h4{margin:2px 0 0;font:900 16px/1.3 Cairo,sans-serif;color:#ffe08a}'
    + '#champCrown .cw p{margin:3px 0 0;font:800 13px/1.5 Cairo,sans-serif;color:#f0e3c8}'
    + '#champCrown .cw .t{font:900 20px/1.2 Cairo,sans-serif;color:#fff;direction:ltr;margin-top:2px}'
    + '#champCrown .ray{display:none}'
    + '@keyframes cwIn{0%{opacity:0;transform:scale(.85)}100%{opacity:1;transform:scale(1)}}'
    + '@keyframes spin{to{transform:rotate(360deg)}}'
    /* ---- the race chip ---- */
    + '#champHud{position:absolute;top:calc(var(--sat) + 62px);right:calc(56px + var(--sar));left:auto;transform:none;display:none;align-items:center;gap:6px;padding:4px 9px;border-radius:999px;background:rgba(10,7,3,.62);box-shadow:inset 0 0 0 1px rgba(255,214,130,.38);font:800 11.5px/1 Cairo,sans-serif;color:#ffe6b0;z-index:6;white-space:nowrap;max-width:56vw;overflow:hidden;backdrop-filter:blur(4px);opacity:.94}   /* a corner label, never across the play area: the road and the car are his to see */'
    + '#champHud.on{display:flex}'
    + '#champHud b{font:900 15px/1 Cairo,sans-serif;color:#ffd76e;direction:ltr}'
    + '#champHud .gap{direction:ltr;font-weight:900}'
    + '#champHud .gap.ahead{color:#5ef08a}'
    + '#champHud .gap.behind{color:#ff8a7a}'
    + '@media (max-height:430px){#champHud{top:calc(var(--sat) + 48px);font-size:10.5px;padding:3px 8px}}'
    + '@media (max-width:600px){#champHud>span:first-child{display:none}#champHud{font-size:11px;gap:5px;padding:2px 8px;line-height:1}#champHud b{font-size:13px}}';
  function css() { if (document.getElementById('champCss')) return; var s = document.createElement('style'); s.id = 'champCss'; s.textContent = CSS; document.head.appendChild(s); }

  /* ------------------------------------------------------------- settings ---- */
  function gameSet() {
    var S = {};
    try { S = JSON.parse(localStorage.getItem('aq-racing') || '{}') || {}; } catch (e) { }
    if (!S.env) S.env = 'egypt';
    if (S.diff == null) S.diff = 1;
    return S;
  }
  function flag(cc) { return 'racing/flags/' + (cc || 'eg') + '.png'; }

  var elCard = null, elSheet = null, elCrown = null, elHud = null;
  var shots = {};   /* rendered cars, by config: the card never re-renders the same car twice */
  var vehWaiting = false;
  function waitVeh() {
    if (vehWaiting) return; vehWaiting = true;
    window.addEventListener('champ:veh', function () {
      vehWaiting = false; shots = {};
      try { paint(); } catch (e) { }
      try { if (elSheet && elSheet.classList.contains('on')) open(); } catch (e) { }
    });
  }

  /* the car the player actually drives: the game puts a photo of the country's car over the model,
     and hides the model, so what he sees on the road is this picture. The card shows the same picture. */
  function photo(rec) {
    var env = (rec && rec.env) || 'egypt';
    return 'racing/env/cars/' + env + '-v2.webp';
  }

  function shot(rec, w, h) {
    if (!rec || !window.__champCarShot) return '';
    var veh = 'kart';   /* fallback only: the photo above is what the player sees */
    var k = veh + '|' + (rec.car | 0) + '|' + JSON.stringify(rec.wr || {}) + '|' + w;
    if (shots[k]) return shots[k];
    try {
      var u = window.__champCarShot(rec.car | 0, rec.wr || {}, w, h, veh);
      if (u) { shots[k] = u; return u; }
      waitVeh();   /* the champion drives another family: draw it as soon as its models land */
      return '';
    } catch (e) { return ''; }
  }

  function buildCard() {
    if (elCard && elCard.isConnected) return elCard;
    var col = document.querySelector('#menu .lcol');
    if (!col) return null;
    var b = document.createElement('button');
    b.id = 'champCard'; b.type = 'button';
    b.setAttribute('aria-label', 'بطل اليوم');
    b.innerHTML = '<img class="ccCar" alt=""><span class="ccIn"><i class="ccCr">👑</i><span class="ccTx"><b></b><small><i class="ccNm"></i><i class="ccSep">·</i><i class="ccTm"></i></small></span></span>';
    b.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); open(); });
    var go = document.getElementById('go');
    if (go && go.parentNode === col) go.insertAdjacentElement('afterend', b);
    else col.appendChild(b);
    elCard = b;
    return b;
  }

  function paint() {
    css();
    var b = buildCard(); if (!b) return;
    var S = gameSet(), r = champion(S.env, S.diff);
    var car = b.querySelector('.ccCar'), tb = b.querySelector('.ccTx b'), nm = b.querySelector('.ccNm'), tm = b.querySelector('.ccTm'), cr = b.querySelector('.ccCr');
    b.classList.remove('own', 'empty');
    if (!r) {
      b.classList.add('empty');
      cr.textContent = '👑';
      tb.textContent = 'بطل اليوم';
      nm.textContent = 'التاج فاضي · خد التاج النهاردة';
      tm.textContent = '';
      car.removeAttribute('src');
      return;
    }
    var mine = !!r.self;
    b.classList.toggle('own', mine);
    cr.textContent = mine ? '👑' : (r.house ? '🏁' : '⚔️');
    tb.textContent = mine ? 'إنت بطل اليوم' : (r.house ? 'رقم اللعبة القياسي' : 'بطل اليوم');
    nm.textContent = mine ? 'محدش كسر وقتك' : (r.house ? 'مش لاعب · اكسره' : (r.nm || 'لاعب'));
    tm.textContent = fmt(r.t);
    car.onerror = function () { var u = shot(r, 340, 120); if (u) { car.onerror = null; car.src = u; } else car.removeAttribute('src'); };
    car.src = photo(r);
  }

  function open() {
    css();
    var S = gameSet(), r = champion(S.env, S.diff);
    if (!elSheet) {
      elSheet = document.createElement('div');
      elSheet.id = 'champSheet';
      elSheet.innerHTML = '<div class="csc"></div><div class="csb"><button class="csx" aria-label="إغلاق">×</button>'
        + '<h3>بطل اليوم</h3><div class="csSub">أسرع لفة في اليوم · بيتغير كل يوم</div>'
        + '<div class="csArt"><img alt=""><span class="csBadge"><span class="bdTxt"></span></span></div>'
        + '<div class="csWho"><img class="csFlag" alt=""><span class="csName"></span></div>'
        + '<div class="csTime"></div><div class="csNote"></div>'
        + '<div class="csRow"><button class="csGo"></button><button class="csNo">بعدين</button></div></div>';
      document.body.appendChild(elSheet);
      var close = function () { elSheet.classList.remove('on'); };
      elSheet.querySelector('.csc').addEventListener('click', close);
      elSheet.querySelector('.csx').addEventListener('click', close);
      elSheet.querySelector('.csNo').addEventListener('click', close);
      elSheet.querySelector('.csGo').addEventListener('click', function () { close(); startRace(); });
    }
    var q = function (s) { return elSheet.querySelector(s); };
    var art = q('.csArt img'), bd = q('.csBadge'), bdt = q('.bdTxt'), fl = q('.csFlag'), nm = q('.csName'), tm = q('.csTime'), note = q('.csNote'), gob = q('.csGo');
    fl.onerror = function () { fl.style.display = 'none'; };   /* no picture, no empty box */
    fl.onload = function () { fl.style.display = ''; };
    if (!r) {
      art.removeAttribute('src');
      bd.style.display = 'none';
      fl.style.display = 'none';
      nm.textContent = 'مفيش بطل للنهاردة لسه';
      tm.textContent = '—';
      note.textContent = 'أول واحد يجري لفة سريعة على طريق ' + (CNAME[S.env] || 'مصر') + ' مستوى ' + (DNAME[S.diff | 0] || '') + ' ياخد التاج، واسمه وبلده وعربية بلده يبقوا على المنيو لحد ما حد يكسر وقته.';
      gob.textContent = 'خد التاج';
    } else {
      art.onerror = function () { var u = shot(r, 720, 340); if (u) { art.onerror = null; art.src = u; } else art.removeAttribute('src'); };
      art.src = photo(r);
      bd.style.display = 'flex';
      bdt.textContent = r.house ? 'الرقم القياسي' : (r.self ? 'التاج معاك' : (CNAME[r.env] || ''));
      fl.style.display = (r.cc && !r.house) ? '' : 'none';
      if (r.cc && !r.house) { fl.style.display = ''; fl.src = flag(String(r.cc).toLowerCase()); }
      nm.textContent = r.house ? 'رقم اللعبة القياسي · مش لاعب' : ((r.nm || 'لاعب') + (r.self ? ' (إنت)' : ''));
      tm.textContent = fmt(r.t);
      note.textContent = r.house
        ? 'ده مش لاعب: ده أسرع لفة سجّلتها اللعبة نفسها على طريق ' + (CNAME[r.env] || '') + ' · ' + (DNAME[r.diff | 0] || '') + '. اسبقه والتاج يبقى ليك، واسمك وبلدك وعربية بلدك يطلعوا مكانه على المنيو. والعربية اللي فوق عربية اللعبة، أي لاعب يقدر يركبها.'
        : r.self
        ? 'إنت أسرع واحد النهاردة على طريق ' + (CNAME[r.env] || '') + ' · ' + (DNAME[r.diff | 0] || '') + '. جرّب تكسر وقتك إنت، ولو حد كسره التاج يروح له.'
        : 'لفة حقيقية اتسجلت النهاردة على طريق ' + (CNAME[r.env] || '') + ' · ' + (DNAME[r.diff | 0] || '') + '. البطل على المنيو باسمه وبلده وعربيته لحد ما حد يكسر وقته.';
      gob.textContent = r.house ? 'اسبق رقم اللعبة' : (r.self ? 'دافع عن التاج' : 'اسبق البطل');
    }
    elSheet.classList.add('on');
  }

  function startRace() {
    if (window.__race && window.__race.champStart) { try { window.__race.champStart(); } catch (e) { } }
  }

  /* the crown is a side strip, not a screen: it reads the live control boxes and the car, then takes the
     first free slot inside the two side zones, right edge before left */
  function placeCrown() {
    var el = elCrown; if (!el) return;
    el.style.left = '0px'; el.style.top = '0px';
    var rb = el.getBoundingClientRect();
    var cw = Math.round(rb.width) || 200, ch = Math.round(rb.height) || 110, W = window.innerWidth, H = window.innerHeight;
    var SEL = ['#hud .top', '#hud .icons', '#pur', '#pur .bar', '#bAuto', '#bBrk', '#bNit', '#bGas', '#bL', '#bR',
      '#itemBtn', '#dial', '#mmWrap', '#hud .speed', '#champHud', '#netWarn'];
    var boxes = [];
    for (var i = 0; i < SEL.length; i++) {
      var e = document.querySelector(SEL[i]); if (!e) continue;
      var r = e.getBoundingClientRect(); if (r.width < 2 || r.height < 2) continue;
      var cs = getComputedStyle(e); if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      boxes.push({ x: r.x, y: r.y, w: r.width, h: r.height });
    }
    try {
      var pl = window.__race && window.__race.player, cam = window.__cam;
      if (pl && cam && window.THREE) {
        var o = pl.root || pl; cam.updateMatrixWorld();
        var bb = new THREE.Box3().setFromObject(o), x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
        for (var k = 0; k < 8; k++) {
          var v = new THREE.Vector3(k & 1 ? bb.max.x : bb.min.x, k & 2 ? bb.max.y : bb.min.y, k & 4 ? bb.max.z : bb.min.z).project(cam);
          var sx = (v.x * .5 + .5) * W, sy = (-v.y * .5 + .5) * H;
          x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy);
        }
        if (x1 > x0 && y1 > y0) boxes.push({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
      }
    } catch (e) { }
    function hit(a, b) { return a.x < b.x + b.w + 6 && b.x < a.x + a.w + 6 && a.y < b.y + b.h + 6 && b.y < a.y + a.h + 6; }
    var pick = null;
    function scan(zoneOnly) {
      for (var y = 8; y + ch <= H - 8; y += 6) {
        for (var x = W - cw - 8; x >= 8; x -= 6) {
          if (zoneOnly && x + cw > W * 0.6 && x < W * 0.4) continue;
          var rr = { x: x, y: y, w: cw, h: ch }, bad = false;
          for (var b2 = 0; b2 < boxes.length; b2++) if (hit(rr, boxes[b2])) { bad = true; break; }
          if (!bad) return rr;
        }
      }
      return null;
    }
    pick = scan(true) || scan(false);
    if (!pick) pick = { x: W - cw - 8, y: Math.round((H - ch) / 2) };
    el.style.left = Math.round(pick.x) + 'px';
    el.style.top = Math.round(pick.y) + 'px';
  }

  function crown(rec, prev) {
    css();
    if (!elCrown) {
      elCrown = document.createElement('div');
      elCrown.id = 'champCrown';
      elCrown.innerHTML = '<div class="cw"><div class="ray"></div><div class="crown"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.6 7.4l4.6 3.2L12 4l4.8 6.6 4.6-3.2-2.1 10.1H4.7L2.6 7.4z" fill="#ffd76e" stroke="#8a5c07" stroke-width="1.1" stroke-linejoin="round"/><circle cx="12" cy="4" r="1.5" fill="#ffe9a8"/><circle cx="2.9" cy="7.2" r="1.2" fill="#ffe9a8"/><circle cx="21.1" cy="7.2" r="1.2" fill="#ffe9a8"/></svg></div><h4></h4><div class="t"></div><p></p></div>';
      document.body.appendChild(elCrown);
    }
    elCrown.querySelector('h4').textContent = prev && !prev.self ? 'خدت التاج من ' + (prev.nm || 'البطل') : 'بقيت بطل اليوم';
    elCrown.querySelector('.t').textContent = fmt(rec.t);
    elCrown.querySelector('p').textContent = prev && !prev.self
      ? 'كان ' + fmt(prev.t) + ' · دلوقتي اسمك على المنيو'
      : 'اسمك على المنيو لحد ما حد يكسر وقتك';
    elCrown.classList.add('on');
    try { placeCrown(); } catch (e) { }
    clearTimeout(crown._t);
    crown._t = setTimeout(function () { elCrown.classList.remove('on'); }, 5200);
  }

  /* the label hangs off the real HUD boxes instead of a guessed offset: it starts below the top bar and ends
     left of the icon column, in whichever orientation is on screen, so it can never slide under either. */
  function place() {
    if (!elHud) return;
    var y = 60, right = 56;
    var bar = document.querySelector('#hud .top');
    if (bar) { var r = bar.getBoundingClientRect(); if (r && r.height > 0) y = Math.ceil(r.bottom + 5); }
    var icons = document.querySelector('#hud .icons');
    if (icons) { var ir = icons.getBoundingClientRect(); if (ir && ir.width > 0) right = Math.round(window.innerWidth - ir.left + 8); }
    elHud.style.top = y + 'px';
    elHud.style.right = right + 'px';
    elHud.style.zIndex = '7';
  }
  window.addEventListener('resize', place);
  window.addEventListener('orientationchange', place);
  function hud(o) {
    css();
    if (!elHud) {
      var h = document.getElementById('hud'); if (!h) return;
      elHud = document.createElement('div');
      elHud.id = 'champHud';
      elHud.innerHTML = '<span>👑 بطل اليوم</span><b></b><span class="gap"></span>';
      h.appendChild(elHud);
    }
    if (!o) { elHud.classList.remove('on'); return; }
    if (!elHud.classList.contains('on')) place();
    elHud.classList.add('on');
    elHud.querySelector('b').textContent = fmt(o.t);
    var g = elHud.querySelector('.gap');
    if (o.gap == null) { g.textContent = ''; g.className = 'gap'; return; }
    var v = o.gap;
    g.textContent = (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(1) + ' ث';
    g.className = 'gap ' + (v >= 0 ? 'ahead' : 'behind');
  }

  /* --------------------------------------------------------------- boot ---- */
  load();
  css();
  function ready() { try { paint(); } catch (e) { } }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready);
  else ready();
  /* the menu is rebuilt by the game when the road or the level changes; the card follows whatever is
     selected now instead of the selection it was born with */
  var sig = '';
  function tick() {
    var S = gameSet(), r = champion(S.env, S.diff);
    var now = [S.env, S.diff, r ? (r.t + '|' + r.nm + '|' + (r.self ? 1 : 0) + '|' + r.n) : 'none'].join('~');
    if (now !== sig) { sig = now; ready(); }
    if (!elCard || !elCard.isConnected) { elCard = null; ready(); }
  }
  setInterval(tick, 1200);
  /* the first look at the server, once the page has painted and the game is not waiting on it */
  function firstFetch() {
    refresh().then(function () { try { if (window.__race && window.__race.refreshGhost) window.__race.refreshGhost(); } catch (e) { } });
  }
  setTimeout(firstFetch, 2500);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) setTimeout(firstFetch, 400); });

  window.__champShot = function () { sig = ''; ready(); };
  window.CHAMP = {
    day: today, code: code(today),
    current: champion, isMine: isMine,
    decode: decode, at: at, encode: encode, fmt: fmt,
    onLap: onLap, crown: crown, hud: hud, paint: paint, open: open, refresh: refresh,
    state: function () { return { day: today, net: { ok: net.ok, at: net.at, v: net.v }, ch: ST.ch, mine: ST.mine }; }
  };
})();
