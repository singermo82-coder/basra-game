(function () {
'use strict';
var UN = window.UN, FX = window.AQFX;
function $(id) { return document.getElementById(id); }
var store = { get: function (k, d) { try { return localStorage.getItem(k) || d; } catch (e) { return d; } }, set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) {} } };
function pid() { var v = store.get('aq-uno-playerid', ''); if (!v) { v = 'p_' + Math.random().toString(36).slice(2, 12) + Date.now().toString(36); store.set('aq-uno-playerid', v); } return v; }
function toast(t) { var e = $('toast'); e.textContent = t; e.style.display = 'block'; clearTimeout(toast.t); toast.t = setTimeout(function () { e.style.display = 'none'; }, 2200); }

var CC = { R: '#d9302c', Y: '#f4c20d', G: '#2e9f4a', B: '#1c6bc2' }, TX = { R: '#d9302c', Y: '#c99700', G: '#2e9f4a', B: '#1c6bc2' };
var CN = { R: 'أحمر', Y: 'أصفر', G: 'أخضر', B: 'أزرق' };
var BOTN = ['المعلم زكي', 'أبو العربي', 'سنوسي', 'الحاج منصور', 'ست فاطمة'];

/* ---------- card art (drawn by us) ---------- */
function sym(v, col, big) {
  var s = '';
  if (v === 'S') s = '<circle r="19" fill="none" stroke="' + col + '" stroke-width="7"/><line x1="-13" y1="13" x2="13" y2="-13" stroke="' + col + '" stroke-width="7" stroke-linecap="round"/>';
  else if (v === 'V') s = '<g fill="' + col + '" stroke="' + col + '" stroke-width="5" stroke-linecap="round"><line x1="-18" y1="-9" x2="10" y2="-9"/><path d="M8,-21 L24,-9 L8,3Z" stroke-width="1"/><line x1="18" y1="11" x2="-10" y2="11"/><path d="M-8,-1 L-24,11 L-8,23Z" stroke-width="1"/></g>';
  else if (v === 'D') s = '<rect x="-20" y="-24" width="24" height="34" rx="4" fill="' + col + '" transform="rotate(-14)"/><rect x="-4" y="-12" width="24" height="34" rx="4" fill="#fff" stroke="' + col + '" stroke-width="4" transform="rotate(14)"/><text y="9" x="0" text-anchor="middle" font-size="26" font-weight="900" fill="' + col + '" font-family="Cairo,Arial" style="paint-order:stroke" stroke="#fff" stroke-width="3">+2</text>';
  else if (v === 'W') s = quad(24);
  else if (v === 'F') s = quad(24) + '<text y="9" text-anchor="middle" font-size="25" font-weight="900" fill="#fff" stroke="#111" stroke-width="3.5" paint-order="stroke" font-family="Cairo,Arial">+4</text>';
  else s = '<text y="' + (big ? 21 : 21) + '" text-anchor="middle" font-size="' + (big ? 62 : 62) + '" font-weight="900" fill="' + col + '" font-family="Cairo,Arial,sans-serif">' + v + '</text>';
  return s;
}
function quad(r) {
  return '<g><path d="M0,0 L0,-' + r + ' A' + r + ',' + r + ' 0 0 1 ' + r + ',0Z" fill="#d9302c"/><path d="M0,0 L' + r + ',0 A' + r + ',' + r + ' 0 0 1 0,' + r + 'Z" fill="#2e9f4a"/><path d="M0,0 L0,' + r + ' A' + r + ',' + r + ' 0 0 1 -' + r + ',0Z" fill="#1c6bc2"/><path d="M0,0 L-' + r + ',0 A' + r + ',' + r + ' 0 0 1 0,-' + r + 'Z" fill="#f4c20d"/></g>';
}
function corner(card) {
  var wild = card.c === 'W', col = wild ? '#fff' : '#fff';
  var t = card.v === 'D' ? '+2' : card.v === 'F' ? '+4' : null;
  if (t) return '<text text-anchor="middle" font-size="15" font-weight="900" fill="#fff" font-family="Cairo,Arial">' + t + '</text>';
  if (card.v === 'S' || card.v === 'V') return '<g transform="scale(.42)">' + sym(card.v, '#fff') + '</g>';
  if (card.v === 'W') return '<g transform="scale(.5)">' + quad(18) + '</g>';
  return '<text y="6" text-anchor="middle" font-size="17" font-weight="900" fill="#fff" font-family="Cairo,Arial">' + card.v + '</text>';
}
function cardSvg(card) {
  var wild = card.c === 'W', bg = wild ? '#16161a' : CC[card.c], tc = wild ? '#111' : TX[card.c];
  return '<svg viewBox="0 0 100 150" xmlns="http://www.w3.org/2000/svg"><rect x="1" y="1" width="98" height="148" rx="12" fill="#fff"/><rect x="6" y="6" width="88" height="138" rx="9" fill="' + bg + '"/>' +
    '<g transform="translate(50,75) rotate(-24)"><ellipse rx="33" ry="52" fill="#fff"/></g>' +
    '<g transform="translate(50,75)">' + (card.v === 'F' || card.v === 'W' ? '<g transform="scale(1.15)">' + sym(card.v, tc, true) + '</g>' : '<g transform="scale(1.1)">' + sym(card.v, tc, true) + '</g>') + '</g>' +
    '<g transform="translate(20,23)">' + corner(card) + '</g><g transform="translate(80,127) rotate(180)">' + corner(card) + '</g></svg>';
}
function backSvg() {
  return '<svg viewBox="0 0 100 150" xmlns="http://www.w3.org/2000/svg"><rect x="1" y="1" width="98" height="148" rx="12" fill="#fff"/><rect x="6" y="6" width="88" height="138" rx="9" fill="#17171b"/><g transform="translate(50,75) rotate(-24)"><ellipse rx="34" ry="52" fill="#d9302c"/></g>' +
    '<text x="50" y="87" text-anchor="middle" font-size="31" font-weight="900" fill="#ffd23a" stroke="#17171b" stroke-width="4" paint-order="stroke" font-family="Cairo,Tahoma,Arial" transform="rotate(-24 50 75)">أونو</text></svg>';
}
function el(card, cls) { var d = document.createElement('div'); d.className = 'uc ' + (cls || ''); d.innerHTML = card ? cardSvg(card) : backSvg(); return d; }

/* ---------- state ---------- */
var mode = 'ai', state = null, me = pid(), name = store.get('aq-uno-name', 'ضيف'), nBots = +store.get('aq-uno-bots', 2);
var roomRef = null, listener = null, roomId = '', busy = false, timers = [], lastSeq = -1, shownEnd = '', pendingWild = null;
function myTurn() { return state && state.status === 'playing' && UN.who(state) === me; }
function clearT() { timers.forEach(clearTimeout); timers = []; }
function later(fn, ms) { timers.push(setTimeout(fn, ms)); }

/* ---------- render ---------- */
var SEAT = { 1: [[50, 13]], 2: [[25, 16], [75, 16]], 3: [[15, 50], [50, 11], [85, 50]], 4: [[15, 80], [30, 13], [70, 13], [85, 80]], 5: [[13, 82], [13, 38], [50, 9], [87, 38], [87, 82]] };
function render() {
  var g = state; if (!g || g.type !== 'uno' || !g.order) return;
  var ids = g.order, mi = ids.indexOf(me); if (mi < 0) { mi = 0; }
  var opp = []; for (var k = 1; k < ids.length; k++) opp.push(ids[(mi + k) % ids.length]);
  var host = $('opps'); host.innerHTML = '';
  var pos = SEAT[opp.length] || [];
  opp.forEach(function (id, k) {
    var d = document.createElement('div'); d.className = 'opp' + (UN.who(g) === id && g.status === 'playing' ? ' turn' : '');
    d.style.left = pos[k][0] + '%'; d.style.top = pos[k][1] + '%';
    var n = g.hands[id].length;
    d.innerHTML = '<div class="nm"><span></span><b>' + n + '</b>' + (n === 1 ? '<i class="tag1">أونو</i>' : '') + '</div><div class="fan"></div>';
    d.querySelector('span').textContent = g.names[id];
    var f = d.querySelector('.fan'); for (var j = 0; j < Math.min(n, 7); j++) f.appendChild(el(null));
    host.appendChild(d);
  });
  var dsc = $('disc'), t = g.disc[g.disc.length - 1];
  if (dsc.dataset.i !== String(t.i)) { dsc.innerHTML = cardSvg(t); dsc.dataset.i = t.i; if (FX.motion()) { dsc.classList.remove('pop'); void dsc.offsetWidth; dsc.classList.add('pop'); } }
  $('ring').style.setProperty('--cc', CC[g.color]);
  $('colN').textContent = 'اللون: ' + CN[g.color];
  $('deck').innerHTML = backSvg(); $('deckN').textContent = g.deck.length;
  $('dirR').className = 'dir' + (g.dir < 0 ? ' rev' : '');
  var h = g.hands[me] || [], pl = UN.playable(g, me).map(function (c) { return c.i; }), mt = myTurn();
  var mine = $('mine'); mine.innerHTML = ''; mine.className = 'hand' + (h.length > 7 ? ' many' : '');
  var sorted = h.slice().sort(function (a, b) { var o = 'RYGBW'; return o.indexOf(a.c) - o.indexOf(b.c) || (a.v > b.v ? 1 : -1); });
  sorted.forEach(function (c) {
    var d = el(c, mt ? (pl.indexOf(c.i) >= 0 ? 'ok' : 'no') : '');
    d.dataset.i = c.i; d.onclick = function () { tapCard(c); };
    mine.appendChild(d);
  });
  $('meNm').innerHTML = ''; var sp = document.createElement('span'); sp.textContent = g.names[me] || name; $('meNm').appendChild(sp); var b = document.createElement('b'); b.textContent = h.length + ' كارت'; b.style.color = '#f4c56f'; $('meNm').appendChild(b);
  $('me').className = 'me' + (mt ? ' turn' : '');
  $('sub').textContent = mode === 'online' ? 'أونلاين · ' + roomId : 'ضد المعلم';
  buttons(); message();
  if (g.status === 'over') showEnd();
}
function message() {
  var g = state; if (!g) return;
  var tail = g.log ? '  ·  ' + g.log : '';
  if (g.status === 'over') { $('msg').textContent = g.log; return; }
  if (myTurn()) {
    var pl = UN.playable(g, me);
    $('msg').textContent = (g.drew !== null ? 'العب الكارت المسحوب أو عدّي' : pl.length ? 'دورك: العب كارت بيركب' : 'ما معكش كارت بيركب، اسحب') + (g.log ? '  ·  ' + g.log : '');
  } else $('msg').textContent = 'دور ' + g.names[UN.who(g)] + '...' + tail;
}
function buttons() {
  var g = state, mt = myTurn(), h = g.hands[me] || [];
  $('bDraw').style.display = g.drew === null ? '' : 'none';
  $('bDraw').disabled = !(mt && g.drew === null);
  $('bDraw').classList.toggle('pulse', mt && g.drew === null && UN.playable(g, me).length === 0);
  $('bPass').style.display = g.drew !== null && mt ? '' : 'none';
  $('bUno').disabled = !(g.status === 'playing' && h.length >= 1 && h.length <= 2 && !g.called[me]);
  $('bUno').classList.toggle('pulse', !$('bUno').disabled);
  $('bCatch').style.display = g.status === 'playing' && g.vuln && g.vuln !== me ? '' : 'none';
  var stale = mode === 'online' && g.status === 'playing' && !mt && Date.now() - g.at > 40000;
  $('bSkip').style.display = stale ? '' : 'none'; if (stale) $('bSkip').textContent = 'تخطّي ' + g.names[UN.who(g)];
}

/* ---------- actions ---------- */
function sfx(a) { FX.play(a.type === 'draw' ? 'slide' : a.type === 'uno' || a.type === 'catch' ? 'check' : a.type === 'pass' ? 'click' : 'place'); FX.vibrate(8); }
function act(a, who) {
  who = who || me;
  if (mode === 'online') {
    if (busy) return; busy = true; var err = '';
    roomRef.transaction(function (raw) { if (!raw) return; try { return UN.apply(raw, a, who, Date.now()); } catch (e) { err = e.message; return; } }, undefined, false)
      .then(function (tx) { busy = false; if (!tx.committed) toast(err || 'الحركة ما اتحفظتش، جرب تاني'); else sfx(a); })
      .catch(function () { busy = false; toast('تعذر حفظ الحركة'); });
  } else {
    try { state = UN.apply(state, a, who, Date.now()); } catch (e) { if (who === me) toast(e.message); return false; }
    sfx(a); render(); afterLocal(); return true;
  }
}
function tapCard(c) {
  var g = state; if (!g) return;
  if (!myTurn()) return toast('استنى دورك يا معلم');
  var ok = UN.playable(g, me).some(function (x) { return x.i === c.i; });
  if (!ok) return toast(c.v === 'F' ? '+4 مش مسموح وانت معاك لون الكارت الحالي' : g.drew !== null ? 'العب الكارت المسحوب أو عدّي' : 'الكارت ده مش بيركب');
  if (c.c === 'W') { pendingWild = c; $('colOv').classList.add('show'); return; }
  act({ type: 'play', i: c.i });
}
document.querySelectorAll('[data-col]').forEach(function (b) { b.onclick = function () { $('colOv').classList.remove('show'); if (pendingWild) { var c = pendingWild; pendingWild = null; act({ type: 'play', i: c.i, color: b.dataset.col }); } }; });
$('colOv').addEventListener('pointerdown', function (e) { if (e.target === $('colOv')) { $('colOv').classList.remove('show'); pendingWild = null; } });
$('bDraw').onclick = function () { if (myTurn()) act({ type: 'draw' }); };
$('deck').onclick = function () { if (myTurn() && state.drew === null) act({ type: 'draw' }); };
$('bPass').onclick = function () { act({ type: 'pass' }); };
$('bUno').onclick = function () { act({ type: 'uno' }); };
$('bCatch').onclick = function () { act({ type: 'catch' }); };
$('bSkip').onclick = function () { act({ type: 'skip' }); };

/* ---------- local game vs bots ---------- */
function startAI() {
  stopOnline(); clearT(); mode = 'ai'; me = pid(); shownEnd = '';
  var names = [name], ids = [me];
  for (var k = 0; k < nBots; k++) { names.push(BOTN[k]); ids.push('bot' + k); }
  state = UN.newState(names, ids); closeAll(); $('endOv').classList.remove('show'); render(); afterLocal();
}
function afterLocal() {
  clearT(); var g = state; if (mode !== 'ai' || !g || g.status !== 'playing') return;
  var cur = UN.who(g);
  if (g.vuln && g.vuln === me) { var bots = g.order.filter(function (x) { return x !== me; }); if (UN.rnd(100) < 40) later(function () { if (state === g || state.vuln === me) act({ type: 'catch' }, bots[UN.rnd(bots.length)]); }, 700 + UN.rnd(500)); }
  if (cur !== me) later(function () {
    var s = state; if (!s || s.status !== 'playing' || UN.who(s) !== cur) return;
    var a = UN.bot(s, cur);
    if (a.say && UN.rnd(100) < 88) { try { state = UN.apply(state, { type: 'uno' }, cur); } catch (e) {} s = state; }
    try { state = UN.apply(s, a, cur, Date.now()); } catch (e) { console.error(e); state = UN.apply(s, { type: s.drew === null ? 'draw' : 'pass' }, cur, Date.now()); }
    sfx(a); render(); afterLocal();
  }, 900 + UN.rnd(500));
}

/* ---------- online ---------- */
var ALPH = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function code() { var c = ''; for (var i = 0; i < 6; i++) c += ALPH[UN.rnd(ALPH.length)]; return c; }
function db() { return window.firebase.database(); }
function stopOnline() { if (window.AQLobby) AQLobby.stop(); if (roomRef && listener) try { roomRef.off('value', listener); } catch (e) {} roomRef = null; listener = null; roomId = ''; $('lobby').classList.remove('show'); }
function info(t) { $('onInfo').textContent = t; }
function listen() {
  listener = function (snap) {
    var s = snap.val(); if (!s || s.type !== 'uno') return;
    var first = !state || state.type !== 'uno' || mode !== 'online' || state._r !== roomId;
    var prev = state; state = s; state._r = roomId; me = pid();
    if (s.status === 'waiting') { lobbyShow(); $('mine').innerHTML = ''; $('opps').innerHTML = ''; return; }
    $('lobby').classList.remove('show'); if (window.AQLobby) AQLobby.stop();
    if (prev && prev.seq !== s.seq && prev.status === 'playing' && prev.type === 'uno' && prev.order && s.order) { var last = s.log || ''; FX.play(s.status === 'over' ? (s.winner === me ? 'win' : 'lose') : 'place'); }
    if (prev && prev.status === 'over' && s.status === 'playing') { shownEnd = ''; $('endOv').classList.remove('show'); }
    render();
  };
  roomRef.on('value', listener);
}
function lobbyShow() {
  var g = state, n = Object.keys(g.players || {}).length;
  $('lobCode').textContent = roomId;
  $('lobPl').textContent = 'اتصل ' + n + ' من ' + g.max + ': ' + Object.keys(g.players).map(function (k) { return g.players[k].name; }).join('، ');
  $('lobStart').disabled = !(g.host === me && n >= 2); $('lobStart').style.display = g.host === me ? '' : 'none';
  if (g.host === me) {
    if (g.auto !== 0 && n >= g.max && !lobbyShow.go) { lobbyShow.go = 1; startOnline(); return; }
    if (g.pub && window.AQLobby) AQLobby.sync(roomId, { host: (g.players[me] || {}).name || name, seats: g.max, filled: n, opts: g.opts || {} });
  }
  $('lobby').classList.add('show'); $('sub').textContent = 'قعدة ' + roomId; $('msg').textContent = 'في انتظار اللاعبين...'; $('disc').innerHTML = ''; $('disc').dataset.i = ''; $('deckN').textContent = '0';
}
function mkRoom() {
  stopOnline(); clearT(); mode = 'online'; me = pid(); name = $('nameIn').value.trim() || name; store.set('aq-uno-name', name);
  var c = code(), ref = db().ref('games/uno_' + c), max = +$('maxIn').value, pl = {}, lo = window.AQLobby ? AQLobby.read() : { opts: {}, pub: false }; lobbyShow.go = 0; pl[me] = { name: name, joinedAt: Date.now() };
  ref.set({ type: 'uno', status: 'waiting', host: me, max: max, opts: lo.opts, pub: lo.pub, auto: lo.opts.auto, players: pl, created: Date.now() })
    .then(function () { roomRef = ref; roomId = c; shownEnd = ''; state = null; closeAll(); listen(); })
    .catch(function () { info('تعذر إنشاء القعدة، اتأكد من النت'); });
}
function joinRoom(raw) {
  var c = String(raw || '').toUpperCase().replace(/^UNO[-_ ]?/, '').replace(/[^A-Z0-9]/g, '').slice(0, 6);
  if (c.length !== 6) return info('الكود 6 حروف وأرقام');
  me = pid(); name = $('nameIn').value.trim() || name; store.set('aq-uno-name', name);
  var ref = db().ref('games/uno_' + c), msg = '';
  ref.transaction(function (g) {
    if (!g) { msg = 'القعدة مش موجودة'; return; }
    if (g.type !== 'uno') { msg = 'القعدة مش موجودة'; return; }
    if (g.players && g.players[me] || g.order && g.order.indexOf(me) >= 0) return g;
    if (g.status !== 'waiting') { msg = 'القعدة بدأت بالفعل'; return; }
    if (Object.keys(g.players || {}).length >= g.max) { msg = 'القعدة اكتملت'; return; }
    g.players[me] = { name: name, joinedAt: Date.now() }; return g;
  }, undefined, false).then(function (tx) {
    if (!tx.committed && msg) return info(msg);
    stopOnline(); clearT(); mode = 'online'; roomRef = ref; roomId = c; shownEnd = ''; state = null; closeAll(); listen();
  }).catch(function () { info('تعذر الدخول، جرب تاني'); });
}
function startOnline() {
  roomRef.transaction(function (f) {
    if (!f || f.status !== 'waiting' || f.host !== me) return;
    var ids = Object.keys(f.players).sort(function (a, b) { return f.players[a].joinedAt - f.players[b].joinedAt; });
    if (ids.length < 2) return;
    var g = UN.newState(ids.map(function (k) { return f.players[k].name; }), ids, f.opts); g.host = f.host; g.max = f.max; g.players = f.players; g.opts = f.opts; g.pub = f.pub; g.auto = f.auto; return g;
  }, undefined, false);
}
$('lobStart').onclick = startOnline;
$('lobShare').onclick = function () {
  var u = location.origin + location.pathname + '?room=' + roomId;
  if (navigator.share) navigator.share({ title: 'أونو', text: 'تعالى نلعب أونو. الكود ' + roomId, url: u }).catch(function () {});
  else if (navigator.clipboard) navigator.clipboard.writeText(u).then(function () { toast('تم نسخ الرابط'); });
};
$('lobHide').onclick = function () { $('lobby').classList.remove('show'); };

/* ---------- end / menu ---------- */
function showEnd() {
  var g = state, key = g.winner + ':' + g.seq; if (shownEnd === key) return; shownEnd = key;
  var win = g.winner === me; FX.play(win ? 'win' : 'lose'); if (win) FX.confetti();
  $('endT').textContent = win ? '🏆 كسبت!' : g.names[g.winner] + ' كسب';
  $('endS').textContent = (g.scores && g.scores.pts != null ? 'النقاط: ' + g.scores.pts : '');
  var canNext = mode === 'ai' || g.host === me;
  $('endNext').style.display = canNext ? '' : 'none'; if (!canNext) $('endS').textContent += ' · استنى المضيف يبدأ لعبة جديدة';
  $('endOv').classList.add('show');
}
function nextGame() {
  $('endOv').classList.remove('show');
  if (mode === 'ai') return startAI();
  roomRef.transaction(function (f) {
    if (!f || f.host !== me || f.status !== 'over') return;
    var g = UN.newState(f.order.map(function (k) { return f.names[k]; }), f.order, f.opts); g.host = f.host; g.max = f.max; g.players = f.players; g.opts = f.opts; g.pub = f.pub; g.auto = f.auto; return g;
  }, undefined, false);
}
function closeAll() { document.querySelectorAll('.ov').forEach(function (o) { if (o.id !== 'lobby' && o.id !== 'endOv') o.classList.remove('show'); }); }
function paintMenu() {
  document.querySelectorAll('[data-bots]').forEach(function (b) { b.classList.toggle('on', +b.dataset.bots === nBots); });
  $('mSnd').textContent = FX.enabled() ? '🔊 الصوت شغال' : '🔇 الصوت مقفول';
  $('nameIn').value = name;
}
$('menuBtn').onclick = function () { paintMenu(); $('menu').classList.add('show'); };
document.querySelectorAll('[data-close]').forEach(function (b) { b.onclick = function () { b.closest('.ov').classList.remove('show'); }; });
$('mAI').onclick = function () { name = $('nameIn').value.trim() || name; store.set('aq-uno-name', name); $('aiBox').style.display = ''; $('onBox').style.display = 'none'; startAI(); };
$('mOn').onclick = function () { $('aiBox').style.display = 'none'; $('onBox').style.display = ''; };
document.querySelectorAll('[data-bots]').forEach(function (b) { b.onclick = function () { nBots = +b.dataset.bots; store.set('aq-uno-bots', nBots); paintMenu(); }; });
if (window.AQLobby) AQLobby.mount({ game: 'uno', box: $('onBox'), seatsEl: $('maxIn'), onJoin: function (c) { joinRoom(c); }, options: [{ k: 'hand', label: 'كروت البداية', short: '% كروت', def: 7, choices: [[5, '5 كروت'], [7, '7 كروت (الأصلي)'], [10, '10 كروت']] }] });
$('mkRoom').onclick = mkRoom; $('joinBtn').onclick = function () { joinRoom($('joinIn').value); };
$('mSnd').onclick = function () { FX.toggle(); paintMenu(); };
$('mRules').onclick = function () { $('menu').classList.remove('show'); $('rules').classList.add('show'); };
$('mNew').onclick = function () { if (mode === 'online') { toast('اللعبة الجديدة بيبدأها المضيف بعد النهاية'); return; } startAI(); };
$('endNext').onclick = nextGame; $('endHide').onclick = function () { $('endOv').classList.remove('show'); };
['menu', 'rules'].forEach(function (id) { $(id).addEventListener('pointerdown', function (e) { if (e.target === $(id)) $(id).classList.remove('show'); }); });
setInterval(function () { if (state && mode === 'online' && state.status === 'playing') buttons(); }, 5000);

var q = new URLSearchParams(location.search).get('room');
paintMenu();
if (q) { $('joinIn').value = q; $('aiBox').style.display = 'none'; $('onBox').style.display = ''; $('menu').classList.add('show'); joinRoom(q); }
else startAI();
window.__un = { get state() { return state; }, act: act, get me() { return me; }, get mode() { return mode; } };
})();
