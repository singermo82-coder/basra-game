(function () {
'use strict';
var $ = function (id) { return document.getElementById(id); }, T = window.TW, FX = window.AQFX;
var store = { get: function (k, d) { try { return localStorage.getItem(k) || d; } catch (e) { return d; } }, set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) {} } };
var s = T.init(), mode = store.get('aq-tawla-mode', 'cpu'), lv = store.get('aq-tawla-lv', 'normal'), me = 'w', flipped = false;
var sel = null, legal = [], busy = false, ref = null, room = null, host = false, guest = null, rolling = false, shown = false, name = store.get('ahwa-name', 'أنت');
var PIPS = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
function dieEl(v) {
  var e = document.createElement('div'); e.className = 'die';
  for (var i = 0; i < 9; i++) { var p = document.createElement('i'); if (PIPS[v].indexOf(i) >= 0) p.className = 'on'; e.appendChild(p); }
  e.setAttribute('aria-label', String(v));
  return e;
}
function opp(p) { return p === 'w' ? 'b' : 'w'; }
function myTurnNow() { return !s.over && (mode === 'local' || (s.turn === me && (mode !== 'online' || !!guest || !host))); }
function isCpuTurn() { return mode === 'cpu' && s.turn !== me && !s.over; }

/* ---------- board drawing ---------- */
function cells(row) { /* returns 13 entries: idx numbers or 'bar' */
  var top = [12, 13, 14, 15, 16, 17, 'bar', 18, 19, 20, 21, 22, 23], bot = [11, 10, 9, 8, 7, 6, 'bar', 5, 4, 3, 2, 1, 0];
  if (!flipped) return row === 'top' ? top : bot;
  return row === 'top' ? bot.slice().reverse() : top.slice().reverse();
}
function stack(host, p, n, extra) {
  var show = Math.min(n, 5);
  for (var i = 0; i < show; i++) {
    var c = document.createElement('div'); c.className = 'ck ' + p + (extra && i === show - 1 ? ' pop' : '');
    if (i === show - 1 && n > 5) c.textContent = n;
    host.appendChild(c);
  }
}
var animV = -1;
function slideLast() {
  if (!s.last || s.v === animV) return;
  animV = s.v;
  try { if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return; } catch (e) {}
  var to = s.last.to;
  if (to === 'off' || to === null || to === undefined) return;
  var destEl = document.querySelector('.pt[data-idx="' + to + '"]');
  if (!destEl) return;
  var fromEl = null;
  if (s.last.from === 'bar') {
    var bars = document.querySelectorAll('.pt[data-idx="bar"]');
    for (var i = 0; i < bars.length; i++) { if (bars[i].querySelector('.ck')) { fromEl = bars[i]; break; } }
    if (!fromEl) fromEl = bars[0];
  } else fromEl = document.querySelector('.pt[data-idx="' + s.last.from + '"]');
  if (!fromEl) return;
  var cks = destEl.querySelectorAll('.ck'), el = cks[cks.length - 1];
  if (!el) return;
  el.classList.remove('pop');
  var a = fromEl.getBoundingClientRect(), b = el.getBoundingClientRect();
  var dx = (a.left + a.width / 2) - (b.left + b.width / 2), dy = (a.top + a.height / 2) - (b.top + b.height / 2);
  if (Math.abs(dx) < 2 && Math.abs(dy) < 2) return;
  el.style.transition = 'none';
  el.style.transform = 'translate(' + dx + 'px,' + dy + 'px) scale(1.1)';
  el.style.zIndex = 6;
  void el.offsetWidth;
  el.getBoundingClientRect();
  el.style.transition = 'transform .22s cubic-bezier(.25,.9,.3,1)';
  el.style.transform = '';
  setTimeout(function () { el.style.transition = ''; el.style.zIndex = ''; }, 300);
}
function render() {
  ['top', 'bot'].forEach(function (row) {
    var el = $(row); el.innerHTML = '';
    cells(row).forEach(function (idx, k) {
      var d = document.createElement('div');
      if (idx === 'bar') {
        d.className = 'pt mid'; d.dataset.idx = 'bar';
        var barP = (row === 'top') === !flipped ? 'b' : 'w';
        stack(d, barP, s.bar[barP], false);
        d.onclick = function () { tap('bar', barP); };
      } else {
        d.className = 'pt ' + (idx % 2 ? 'a' : 'b'); d.dataset.idx = idx;
        var v = s.b[idx], p = v > 0 ? 'w' : 'b', n = Math.abs(v);
        var isLast = s.last && (s.last.to === idx);
        if (n) stack(d, p, n, isLast);
        if (sel === idx) d.classList.add('sel');
        if (legal.some(function (m) { return m.from === sel && m.to === idx; })) d.classList.add('dest');
        if (s.last && (s.last.to === idx || s.last.from === idx)) d.classList.add('last');
        d.onclick = (function (i) { return function () { tap(i); }; })(idx);
      }
      el.appendChild(d);
    });
  });
  var topP = me === 'w' ? 'b' : 'w', botP = me;
  if (flipped !== (me === 'b')) { /* local flipped by user not used */ }
  var names = pn();
  $('nTop').textContent = names[topP]; $('nBot').textContent = names[botP];
  $('dTop').className = 'dot ' + topP; $('dBot').className = 'dot ' + botP;
  $('oTop').textContent = 'خارج ' + s.off[topP] + '/15 · pip ' + T.pip(s, topP); $('oBot').textContent = 'خارج ' + s.off[botP] + '/15 · pip ' + T.pip(s, botP);
  $('plTop').classList.toggle('turn', s.turn === topP && !s.over); $('plBot').classList.toggle('turn', s.turn === botP && !s.over);
  setTimeout(slideLast, 0);
  // dice
  var dc = $('dice'); dc.innerHTML = '';
  if (s.dice) {
    var all = s.dice[0] === s.dice[1] ? [s.dice[0], s.dice[0], s.dice[0], s.dice[0]] : s.dice.slice(), left = s.left.slice();
    all.forEach(function (d) { var k = left.indexOf(d), used = k < 0; if (!used) left.splice(k, 1); var e = dieEl(d); e.className += (used ? ' used' : '') + (rolling ? ' roll' : ''); dc.appendChild(e); });
  }
  $('sub').textContent = mode === 'online' ? 'أونلاين' + (room ? ' · ' + room : '') : mode === 'cpu' ? 'ضد المعلم' : 'لاعبين';
  var canRoll = !s.over && !s.dice && myTurnNow() && !rolling && !busy;
  $('bRoll').disabled = !canRoll;
  var offs = legal.filter(function (m) { return m.to === 'off' && m.from === sel; });
  $('bOff').disabled = !offs.length; $('bOff').style.visibility = (s.over ? 'hidden' : 'visible');
  msg();
}
function pn() {
  if (mode === 'cpu') { var o = {}; o[me] = name; o[opp(me)] = 'المعلم شلبي'; return o; }
  if (mode === 'local') return { w: 'الأبيض', b: 'الأسود' };
  var r = {}; r[me] = name; r[opp(me)] = (host ? guest : hostName) || 'في الانتظار...'; return r;
}
var hostName = null;
function msg() {
  var t;
  if (s.over) t = s.over.win === me || mode === 'local' ? (mode === 'local' ? (s.over.win === 'w' ? 'فاز الأبيض' : 'فاز الأسود') : 'كسبت يا معلم! 🎉') : 'المعلم كسب المرة دي';
  else if (mode === 'online' && host && !guest) t = 'في انتظار صاحبك يدخل بالكود';
  else if (!myTurnNow()) t = mode === 'cpu' ? 'المعلم بيلعب...' : 'دور صاحبك';
  else if (!s.dice) t = 'دورك: ارمي الزهر';
  else if (!s.left.length) t = '';
  else t = sel === null ? 'اضغط على الحجر اللي عايز تحركه' : 'اختار الخانة المنورة';
  $('msg').textContent = t;
}

/* ---------- play ---------- */
function refreshLegal() { legal = (s.dice && myTurnNow() && s.left.length) ? T.legal(s, s.turn) : []; }
function tap(idx, barP) {
  if (!myTurnNow() || busy || !s.dice || !s.left.length) return;
  var p = s.turn;
  // destination?
  if (sel !== null) {
    var cand = legal.filter(function (m) { return m.from === sel && m.to === idx; });
    if (cand.length) { return doMove(cand); }
  }
  var from = idx;
  if (idx === 'bar') { if (!s.bar[p] || barP !== p) return; }
  else if (!T.owns(s, p, idx)) { sel = null; render(); return; }
  var ms = legal.filter(function (m) { return m.from === from; });
  if (!ms.length) { sel = null; render(); return; }
  sel = from; FX.play('click'); render();
}
$('bOff').onclick = function () { var c = legal.filter(function (m) { return m.from === sel && m.to === 'off'; }); if (c.length) doMove(c); };
function doMove(cand) {
  cand.sort(function (a, b) { return a.d - b.d; });
  var m = cand[0];
  step(m);
}
function step(m) {
  var p = s.turn, before = s;
  s = T.applyMove(s, p, m); sel = null;
  FX.play(m.to === 'off' ? 'win' : s.last.hit ? 'capture' : 'place'); FX.vibrate(s.last.hit ? 25 : 8);
  afterStep(p);
}
function afterStep(p) {
  if (s.over) { render(); push(); finish(); return; }
  var next = s.left.length ? T.legal(s, p) : [];
  if (!next.length) {
    var passed = s.left.length > 0;
    s.turn = opp(p); s.dice = null; s.left = []; s.v++; s.last = s.last;
    legal = []; render(); push();
    if (passed) toast('مفيش حركات تانية');
    after();
    return;
  }
  refreshLegal(); render(); push();
}
function doRoll() {
  if (rolling || s.dice || s.over) return;
  rolling = true; FX.play('dice'); s.dice = [1 + Math.floor(Math.random() * 6), 1 + Math.floor(Math.random() * 6)];
  var d = s.dice; s.dice = [1, 1]; render();
  setTimeout(function () {
    s.dice = d; s.left = d[0] === d[1] ? [d[0], d[0], d[0], d[0]] : d.slice(); s.v++; rolling = false;
    var dcx = $('dice'); if (dcx) { dcx.classList.add('land'); setTimeout(function () { dcx.classList.remove('land'); }, 340); }
    var p = s.turn, lg = T.legal(s, p);
    if (!lg.length) { render(); push(); msgTemp('مفيش حركة بالزهر ده'); setTimeout(function () { s.turn = opp(p); s.dice = null; s.left = []; s.v++; legal = []; render(); push(); after(); }, 1500); return; }
    refreshLegal();
    // auto-select when only one source
    var froms = {}; lg.forEach(function (m) { froms[m.from] = 1; });
    var keys = Object.keys(froms); if (keys.length === 1 && myTurnNow()) sel = keys[0] === 'bar' ? 'bar' : +keys[0];
    render(); push(); after();
  }, 650);
  render();
}
$('bRoll').onclick = doRoll;
function msgTemp(t) { $('msg').textContent = t; }
function toast(t) { msgTemp(t); }
function after() { if (isCpuTurn() && !s.over) setTimeout(cpuPlay, 700); }
function cpuPlay() {
  if (!isCpuTurn() || busy) return;
  if (!s.dice) { doRoll(); return; }
  var path = T.bestTurn(s, s.turn, lv === 'easy'), i = 0, p = s.turn;
  if (!path.length) { s.turn = opp(p); s.dice = null; s.left = []; s.v++; render(); push(); return; }
  busy = true;
  (function next() {
    if (i >= path.length || s.over) { busy = false; if (!s.over) { s.turn = opp(p); s.dice = null; s.left = []; s.v++; refreshLegal(); render(); push(); after(); } else { render(); finish(); } return; }
    var m = path[i++];
    s = T.applyMove(s, p, m); FX.play(m.to === 'off' ? 'win' : s.last.hit ? 'capture' : 'place'); render();
    setTimeout(next, 650);
  })();
}
function finish() {
  var w = s.over.win, mine = mode === 'local' || w === me;
  $('endI').textContent = mine ? '🏆' : '☕';
  $('endT').textContent = mode === 'local' ? (w === 'w' ? 'فاز الأبيض 🏆' : 'فاز الأسود 🏆') : (mine ? 'كسبت يا معلم! 🎉' : 'المعلم كسب المرة دي');
  setTimeout(function () { $('endOv').classList.add('show'); if (mine) { FX.play('win'); FX.confetti(); } else FX.play('lose'); }, 700);
}

/* ---------- online ---------- */
var ALPH = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
var lastRemoteV = -1;
function db() { return window.firebase.database(); }
function push() {
  if (mode !== 'online' || !ref) return;
  var o = JSON.parse(JSON.stringify(s)); o.by = me;
  ref.child('game').set(o);
}
function applyRemote(v) {
  if (!v || !v.b || v.by === me) return;
  var n = T.norm(v);
  if (n.gen !== s.gen || n.v > s.v || (n.v === 0 && s.v !== 0)) {
    var hit = n.last && n.last.hit;
    var wasOver = !!s.over; s = n; sel = null; rolling = false; refreshLegal(); render();
    if (n.last && n.v !== lastRemoteV) { FX.play(hit ? 'capture' : 'place'); }
    if (n.dice && n.left && n.left.length === (n.dice[0] === n.dice[1] ? 4 : 2)) FX.play('dice');
    lastRemoteV = n.v;
    if (s.over && !wasOver) finish();
    if (!s.over) $('endOv').classList.remove('show');
    if (isCpuTurn()) after();
  }
}
function leave() { try { if (ref) { ref.child('game').off(); ref.child('guest').off(); } } catch (e) {} ref = null; room = null; guest = null; host = false; hostName = null; }
function listen() {
  ref.child('game').on('value', function (sn) { applyRemote(sn.val()); });
  ref.child('guest').on('value', function (sn) { var g = sn.val(); if (host) { var was = guest; guest = g; if (g && !was) FX.play('click'); } render(); });
}
function mk() {
  leave(); mode = 'online'; host = true; me = 'w'; flipped = false;
  var c = ''; for (var i = 0; i < 6; i++) c += ALPH[Math.floor(Math.random() * ALPH.length)];
  var r = db().ref('games/tawla_' + c); s = T.init(); s.gen = 1;
  var o = JSON.parse(JSON.stringify(s)); o.by = 'x';
  r.set({ host: name, createdAt: Date.now(), game: o }).then(function () {
    ref = r; room = c; $('roomCode').textContent = c; store.set('aq-tawla-mode', 'online'); listen(); render(); info('القعدة جاهزة، ابعت الكود لصاحبك. إنت الأبيض.');
  }).catch(function () { info('تعذر إنشاء القعدة'); });
}
function join(code) {
  code = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (code.length !== 6) return info('الكود 6 حروف وأرقام');
  var r = db().ref('games/tawla_' + code);
  r.once('value').then(function (sn) {
    var v = sn.val(); if (!v) return info('القعدة دي مش موجودة');
    leave(); mode = 'online'; host = false; me = 'b'; flipped = true; ref = r; room = code; hostName = v.host;
    return r.child('guest').set(name).then(function () {
      s = T.norm(v.game); sel = null; $('roomCode').textContent = code; listen(); refreshLegal(); render(); closeMenu(); info('');
    });
  }).catch(function () { info('تعذر الدخول، جرب تاني'); });
}
function info(t) { $('onInfo').textContent = t; }

/* ---------- menu / modes ---------- */
function closeMenu() { $('menu').classList.remove('show'); }
function paint() {
  document.querySelectorAll('[data-mode]').forEach(function (b) { b.classList.toggle('on', b.dataset.mode === mode); });
  document.querySelectorAll('[data-lv]').forEach(function (b) { b.classList.toggle('on', b.dataset.lv === lv); });
  $('cpuBox').style.display = mode === 'cpu' ? '' : 'none'; $('onBox').style.display = mode === 'online' ? '' : 'none';
  $('mSnd').textContent = FX.enabled() ? '🔊 الصوت شغال' : '🔇 الصوت مقفول';
}
function newGame() {
  $('endOv').classList.remove('show');
  if (mode === 'online') { if (!host || !ref) { msgTemp('صاحب القعدة هو اللي يبدأ جولة جديدة'); return; } var g = (s.gen || 0) + 1; s = T.init(); s.gen = g; sel = null; legal = []; render(); push(); return; }
  s = T.init(); s.gen = (s.gen || 0); me = 'w'; flipped = false; sel = null; legal = []; busy = false; rolling = false; render(); after();
}
function setMode(m) {
  mode = m; store.set('aq-tawla-mode', m);
  if (m !== 'online') { leave(); me = 'w'; flipped = false; newGame(); }
  else if (!room) { s = T.init(); render(); }
  paint();
}
$('menuBtn').onclick = $('bMenu').onclick = function () { paint(); $('menu').classList.add('show'); };
document.querySelectorAll('[data-close]').forEach(function (b) { b.onclick = function () { b.closest('.ov').classList.remove('show'); }; });
document.querySelectorAll('[data-mode]').forEach(function (b) { b.onclick = function () { FX.play('click'); setMode(b.dataset.mode); }; });
document.querySelectorAll('[data-lv]').forEach(function (b) { b.onclick = function () { lv = b.dataset.lv; store.set('aq-tawla-lv', lv); paint(); }; });
$('mkRoom').onclick = mk; $('joinBtn').onclick = function () { join($('joinIn').value); };
$('shRoom').onclick = function () { if (!room) return info('اعمل قعدة الأول'); var u = location.origin + location.pathname + '?room=' + room; if (navigator.share) navigator.share({ title: 'طاولة ع القهوة', text: 'تعالى نلعب طاولة. الكود ' + room, url: u }).catch(function () {}); else if (navigator.clipboard) navigator.clipboard.writeText(u).then(function () { info('تم نسخ الرابط'); }); };
$('mSnd').onclick = function () { FX.toggle(); paint(); };
$('mRules').onclick = function () { closeMenu(); $('rules').classList.add('show'); };
$('mNew').onclick = function () { closeMenu(); newGame(); };
$('endNew').onclick = newGame; $('endHide').onclick = function () { $('endOv').classList.remove('show'); };
['menu', 'rules'].forEach(function (id) { $(id).addEventListener('pointerdown', function (e) { if (e.target === $(id)) $(id).classList.remove('show'); }); });

var q = new URLSearchParams(location.search).get('room');
if (mode === 'online') mode = 'cpu';
if (q) { mode = 'online'; $('joinIn').value = q.toUpperCase(); paint(); $('menu').classList.add('show'); join(q); }
else { paint(); newGame(); }
/* ---------- board themes ---------- */
var THS = ['wood', 'cafe', 'ebony', 'marble'], th = store.get('aq-tawla-theme', 'wood');
if (THS.indexOf(th) < 0) th = 'wood';
function applyTheme(id) {
  if (THS.indexOf(id) < 0) id = 'wood';
  th = id;
  document.documentElement.setAttribute('data-th', id);
  store.set('aq-tawla-theme', id);
  document.querySelectorAll('.th[data-th]').forEach(function (b) { b.classList.toggle('on', b.dataset.th === id); });
}
applyTheme(th);
document.querySelectorAll('.th[data-th]').forEach(function (b) { b.onclick = function () { FX.play('click'); applyTheme(b.dataset.th); }; });
window.__tw = { get s() { return s; }, get theme() { return th; }, setTheme: applyTheme, get me() { return me; }, roll: doRoll, tap: tap, get legal() { return legal; }, get sel() { return sel; } };
})();
