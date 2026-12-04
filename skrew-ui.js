(function () {
'use strict';
var $ = function (id) { return document.getElementById(id); };
var SK = window.SK, FX = window.AQFX;
var store = { get: function (k, d) { try { return localStorage.getItem(k) || d; } catch (e) { return d; } }, set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) {} } };
var state = null, me = 'human', mode = null, roomId = '', roomRef = null, listener = null, busy = false, lv = store.get('aq-skrew-lv', 'normal');
var name = store.get('aq-skrew-name', 'أنت'), reveals = {}, peeked = {}, target = null, lastRev = -1, botT = null, bk = {}, shownEnd = '';
function pid() { var v = store.get('aq-skrew-playerid', ''); if (!v) { v = 'p_' + Math.random().toString(36).slice(2, 12) + Date.now().toString(36); store.set('aq-skrew-playerid', v); } return v; }
function esc(t) { return String(t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
function toast(t) { var e = $('toast'); e.textContent = t; e.style.display = 'block'; clearTimeout(toast.t); toast.t = setTimeout(function () { e.style.display = 'none'; }, 2200); }
function cur() { return state && state.order[state.turn]; }
function myTurn() { return !!state && state.status === 'playing' && cur() === me; }
function ended() { return state && (state.status === 'ended' || state.status === 'complete'); }

/* ---------- cards ---------- */
var ART = {
  self: '<svg viewBox="0 0 24 24"><path d="M2 12s3.8-7 10-7 10 7 10 7-3.8 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3.2"/></svg>',
  opponent: '<svg viewBox="0 0 24 24"><path d="M1.5 11s3.4-6 9-6 9 6 9 6-3.4 6-9 6-9-6-9-6z"/><circle cx="10.5" cy="11" r="2.6"/><path d="M19 4.5v11M19 4.5l3 2M19 4.5l-3 2"/></svg>',
  swap: '<svg viewBox="0 0 24 24"><path d="M3 8h14l-3.5-3.5M21 16H7l3.5 3.5"/></svg>',
  round: '<svg viewBox="0 0 24 24"><path d="M20.5 12a8.5 8.5 0 1 1-2.6-6.1"/><path d="M20.5 3.5V9H15"/></svg>',
  basra: '<svg viewBox="0 0 24 24"><path d="M12 2.5l2.6 6.9 6.9 2.6-6.9 2.6L12 21.5l-2.6-6.9L2.5 12l6.9-2.6z"/></svg>',
  red: '<svg viewBox="0 0 24 24"><path d="M12 3l7 4v6c0 4-3.2 7.2-7 8-3.8-.8-7-4-7-8V7z"/><path d="M9 12l2 2 4-4"/></svg>',
  driver: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3"/><path d="M12 3v6M4.7 15.6l5.1-2.2M19.3 15.6l-5.1-2.2"/></svg>'
};
var CAP = { self: 'كارتك', opponent: 'عند غيرك', swap: 'خد وهات', round: 'كعب داير', basra: 'البصرة', red: 'أحمر', driver: 'داريفر' };
var SYM = { swap: 1, round: 1, basra: 1, red: 1, driver: 1 };
var SCREW = '<svg viewBox="0 0 24 34"><path d="M5 3h14M12 3v6M7 11l10 2M7 16l10 2M8 21l8 2M9.5 26l5 1.5M12 29v3"/></svg>';
function cardEl(c, o) {
  o = o || {};
  var d = document.createElement(o.tap ? 'button' : 'div');
  var face = o.face && c;
  var k = (face && (c.power === 'self' || c.power === 'opponent')) ? 'k7' : '';
  d.className = 'c ' + (face ? 'face ' + k : 'back') + (o.mini ? ' mini' : '') + (o.tapping ? ' tap' : '') + (o.pop ? ' pop' : '');
  if (face) {
    var num = String(c.rank || c.value);
    if (c.power === 'swap' || c.power === 'round' || c.power === 'basra') num = '10';
    var body;
    if (o.label) body = '<div class="lb">' + esc(o.label) + '</div>';
    else if (c.power === 'red') body = '<div class="pn pr">' + SCREW + '<span>سكرو</span></div>';
    else if (c.power === 'driver') body = '<div class="pn pd">سكرو<br>درايفر</div>';
    else if (c.value >= 20) body = '<div class="pn p20">+20</div>';
    else if (c.value < 0) body = '<div class="pn pn1"><i style="left:12%;top:10%">★</i><i style="right:10%;bottom:12%">★</i><i style="right:14%;top:18%">★</i>-1</div>';
    else if (c.power === 'swap') body = '<div class="tx">خد<br>وهات</div>';
    else if (c.power === 'round') body = '<div class="tx">كعب<br>داير</div>';
    else if (c.power === 'basra') body = '<div class="tx">بصرة</div>';
    else if (c.power === 'self') body = '<div class="cv"><div class="big">' + esc(String(c.rank)) + '</div></div><div class="ico">' + ART.self + '</div>';
    else if (c.power === 'opponent') body = '<div class="cv"><div class="big">' + esc(String(c.rank)) + '</div></div><div class="ico">' + ART.opponent + '</div>';
    else body = '<div class="cv"><div class="big">' + esc(String(c.value)) + '</div></div>';
    d.innerHTML = '<b class="cn">' + esc(num) + '</b><b class="cn b">' + esc(num) + '</b>' + body;
    d.setAttribute('aria-label', SK.labelCard(c) + ' — ' + c.value);
  }
  if (o.tap) d.onclick = o.tap;
  return d;
}
function revealFor(p, i) { return reveals[p + ':' + i]; }
function render() {
  var g = state;
  $('sub').textContent = !g ? 'جاهز' : (mode === 'online' ? 'أونلاين · ' + roomId : 'ضد المعلم') + ' · جولة ' + g.round + '/' + (g.rounds || 5);
  var SLOTS = {1:[[50,16]],2:[[15,38],[85,38]],3:[[15,46],[50,15],[85,46]],4:[[15,56],[35,15],[65,15],[85,56]],5:[[15,78],[15,36],[50,15],[85,36],[85,78]]};
  var opps = $('opps'), mine = $('mine'); opps.innerHTML = ''; mine.innerHTML = '';
  if (!g || g.status === 'waiting') { $('deckN').textContent = '0'; $('disc').className = 'c empty'; $('disc').innerHTML = ''; $('drawn').className = 'c empty'; $('drawn').innerHTML = ''; $('meNm').textContent = ''; setMsg(g ? 'مستنيين اللاعبين...' : 'افتح القائمة وابدأ'); buttons(); return; }
  var showAll = ended();
  var oi = 0, others = g.order.filter(function (x) { return x !== me && g.players[x]; }), slots = SLOTS[Math.min(5, others.length)] || [];
  g.order.forEach(function (id) {
    var p = g.players[id]; if (!p) return;
    if (id === me) {
      $('meNm').innerHTML = '😎 ' + esc(p.name) + ' <small>' + (p.score || 0) + ' نقطة</small>';
      $('me').classList.toggle('turn', myTurn());
      p.hand.forEach(function (c, i) {
        var rv = revealFor(id, i), vis = showAll || rv || (peeked.show && peeked.show.indexOf(i) >= 0);
        var tapping = (myTurn() && g.phase === 'choice' && !target) || (target && targetWants(id, i));
        mine.appendChild(cardEl(c, { face: vis, label: rv && !showAll ? rv : null, tap: (myTurn() || target) && !showAll ? function () { onCard(id, i); } : null, tapping: tapping }));
      });
    } else {
      var box = document.createElement('div'); box.className = 'opp' + (id === cur() && !showAll ? ' turn' : ''); var sl = slots[oi++] || [50, 10]; box.style.left = sl[0] + '%'; box.style.top = sl[1] + '%';
      box.innerHTML = '<div class="nm"><span>🃏 ' + esc(p.name) + '</span><small>' + (p.score || 0) + ' نقطة</small></div>';
      var row = document.createElement('div'); row.className = 'row';
      p.hand.forEach(function (c, i) {
        var rv = revealFor(id, i);
        row.appendChild(cardEl(c, { face: showAll || !!rv, label: rv && !showAll ? rv : null, tap: target && targetWants(id, i) ? function () { onCard(id, i); } : null, tapping: target && targetWants(id, i) }));
      });
      box.appendChild(row); opps.appendChild(box);
    }
  });
  $('deckN').textContent = g.deck.length;
  var dk = $('deck'); dk.classList.toggle('tap', myTurn() && g.phase === 'draw' && !target);
  var top = g.discard[g.discard.length - 1], ds = $('disc');
  var nd = cardEl(top, { face: !!top }); ds.className = nd.className + (top ? '' : ' empty'); ds.innerHTML = nd.innerHTML; ds.classList.toggle('tap', myTurn() && g.phase === 'draw' && !target && !!top);
  var dr = $('drawn');
  if (g.drawn && g.phase === 'choice') { var n2 = cardEl(g.drawn, { face: myTurn(), pop: true }); dr.className = n2.className; dr.innerHTML = n2.innerHTML; }
  else { dr.className = 'c empty'; dr.innerHTML = ''; }
  messageNow(); buttons();
  if (g.powerInfo && g.powerInfo.owner === me && g.powerInfo.revision !== lastRev) {
    lastRev = g.powerInfo.revision;
    g.powerInfo.reveals.forEach(function (r) { reveals[r.player + ':' + r.slot] = r.value; });
    FX.play('check'); setTimeout(function () { reveals = {}; render(); }, 6000); render(); return;
  }
  if (ended()) showEnd();
}
function setMsg(t) { $('msg').textContent = t; }
function messageNow() {
  var g = state;
  if (ended()) return setMsg('الجولة خلصت');
  if (target) return setMsg(target.text);
  var tail = g.caller ? ' · 📣 ' + g.players[g.caller].name + ' أعلن سكرو (' + g.lastTurns + ')' : '';
  if (!myTurn()) return setMsg('دور ' + g.players[cur()].name + '...' + tail);
  setMsg((g.phase === 'draw' ? 'دورك: اسحب من الكومة أو خد الكارت المكشوف' : 'اختار كارت من إيدك للتبديل، أو ارمي المسحوب') + tail);
}
function buttons() {
  var g = state, mt = myTurn();
  var powers = ['self', 'opponent', 'swap', 'round', 'basra'];
  $('bThrow').disabled = !(mt && g.phase === 'choice' && !target);
  $('bPower').disabled = !(mt && g.phase === 'choice' && g.drawnFrom === 'deck' && g.drawn && powers.indexOf(g.drawn.power) >= 0) && !target;
  $('bPower').textContent = target ? 'إلغاء' : 'فعّل الباور';
  $('bPeek').style.display = g && g.status === 'playing' && g.round !== 5 && !peeked[roundKey()] ? '' : 'none';
  $('bScrew').disabled = !(mt && g.phase === 'draw' && !g.caller && !target);
}
function roundKey() { return state ? state.created + ':' + state.round : ''; }

/* ---------- actions ---------- */
function act(action) {
  if (!myTurn() || busy) { toast('استنى دورك يا معلم'); return; }
  busy = true;
  var done = function () { busy = false; };
  if (mode === 'online') {
    var err = '';
    roomRef.transaction(function (raw) { if (!raw) return; try { return SK.apply(raw, action, me); } catch (e) { err = e.message; return; } }, undefined, false)
      .then(function (tx) { if (!tx.committed) toast(err || 'الحركة ما اتحفظتش، جرب تاني'); done(); }).catch(function (e) { toast('تعذر حفظ الحركة'); done(); });
  } else {
    try { state = SK.apply(state, action, me); } catch (e) { toast(e.message); done(); return; }
    done(); sfx(action); render(); afterLocal();
  }
  if (mode === 'online') sfx(action);
}
function sfx(a) { FX.play(a.type === 'draw' ? 'slide' : a.type === 'screw' ? 'check' : 'place'); FX.vibrate(8); }
$('deck').onclick = function () { if (myTurn() && state.phase === 'draw' && !target) act({ type: 'draw', from: 'deck' }); };
$('disc').onclick = function () { if (myTurn() && state.phase === 'draw' && !target && state.discard.length) act({ type: 'draw', from: 'discard' }); };
$('bThrow').onclick = function () { act({ type: 'throw' }); };
$('bScrew').onclick = function () { if (confirm('تعلن سكرو؟ كل لاعب يلعب دور أخير وبعدها نحسب.')) act({ type: 'screw' }); };
$('bPeek').onclick = function () {
  if (!state || peeked[roundKey()]) return; peeked[roundKey()] = 1; peeked.show = (state.players[me].seen || []).slice(); render(); FX.play('click');
  setTimeout(function () { peeked.show = []; render(); }, 6000);
};
$('bPower').onclick = function () {
  if (target) { target = null; render(); return; }
  var g = state, pw = g.drawn.power;
  var others = g.order.filter(function (i) { return i !== me; });
  var a = { type: 'power' };
  if (pw === 'self' || pw === 'basra') target = { text: pw === 'basra' ? 'اختار كارت من عندك تتخلص منه' : 'اختار كارت من عندك تكشفه', a: a, want: function (p, i) { return p === me; }, pick: function (p, i) { a.slot = i; } };
  else if (pw === 'opponent') target = { text: 'اختار كارت من منافس', a: a, want: function (p) { return p !== me; }, pick: function (p, i) { a.target = p; a.slot = i; } };
  else if (pw === 'swap') { target = { text: 'اختار كارت من منافس', a: a, step: 0, want: function (p) { return this.step === 0 ? p !== me : p === me; }, pick: function (p, i) { if (this.step === 0) { a.target = p; a.slot = i; this.step = 1; this.text = 'دلوقتي اختار كارت من عندك للتبديل'; return 'more'; } a.mySlot = i; } }; }
  else if (pw === 'round') { var order = g.order.slice(); a.slots = {}; target = { text: '', a: a, k: 0, upd: function () { this.text = 'اختار كارت من ' + g.players[order[this.k]].name; }, want: function (p) { return p === order[this.k]; }, pick: function (p, i) { a.slots[p] = i; this.k++; if (this.k < order.length) { this.upd(); return 'more'; } } }; target.upd(); }
  render();
};
function targetWants(p, i) { return target && target.want(p, i); }
function onCard(p, i) {
  if (target) {
    if (!target.want(p, i)) return;
    var r = target.pick(p, i); FX.play('click');
    if (r === 'more') { render(); return; }
    var a = target.a; target = null; act(a); return;
  }
  if (p === me && myTurn() && state.phase === 'choice') act({ type: 'swap', slot: i });
  else if (p === me && myTurn()) toast('اسحب كارت الأول');
}

/* ---------- end of round ---------- */
function showEnd() {
  var g = state, h = g.history[g.history.length - 1]; if (!h) return;
  var key = g.created + ':' + g.round + ':' + g.status; if (shownEnd === key) return; shownEnd = key;
  var win = g.status === 'complete' ? g.winner : null;
  var low = Math.min.apply(null, g.order.map(function (id) { return h.totals[id]; }));
  var iWon = g.order.some(function (id) { return id === me && h.totals[id] === low; });
  $('endT').textContent = g.status === 'complete' ? (win === me ? 'بطل القهوة! 🏆' : 'بطل الخمس جولات: ' + g.players[win].name) : 'خلصت الجولة ' + g.round;
  $('endS').textContent = h.message.replace(/^🏆 /, '');
  $('endTbl').innerHTML = g.order.map(function (id) { return '<tr><td>' + esc(g.players[id].name) + (id === h.caller ? ' 📣' : '') + '</td><td>' + h.totals[id] + ' ← ' + g.players[id].score + '</td></tr>'; }).join('');
  $('endNext').textContent = g.status === 'complete' ? 'قعدة جديدة' : 'الجولة الجاية';
  $('endNext').disabled = mode === 'online' && g.host !== me;
  setTimeout(function () {
    $('endOv').classList.add('show');
    if (g.status === 'complete' ? win === me : iWon) { FX.play('win'); FX.confetti(); } else FX.play('lose');
  }, 900);
}
function nextRound() {
  $('endOv').classList.remove('show');
  if (!state) return;
  if (state.status === 'complete') { if (mode === 'ai') startAI(); else if (mode === 'online' && state.host === me) { var ids = state.order, names = ids.map(function (i) { return state.players[i].name; }); var g = SK.newState(names, ids, 100, state.rounds); g.host = state.host; g.max = state.max; g.opts = state.opts; g.pub = state.pub; g.auto = state.auto; roomRef.set(g); } return; }
  if (state.status !== 'ended') return;
  var ids2 = state.order, names2 = ids2.map(function (i) { return state.players[i].name; }), sc = {};
  ids2.forEach(function (i) { sc[i] = state.players[i].score; });
  var n = SK.newState(names2, ids2, state.target, state.rounds); n.opts = state.opts; n.pub = state.pub; n.auto = state.auto; n.round = state.round + 1; n.history = state.history; n.host = state.host; n.max = state.max;
  ids2.forEach(function (i) { n.players[i].score = sc[i] || 0; n.players[i].seen = n.round === 5 ? [] : [0, 1]; });
  reveals = {}; peeked = {}; bk = {}; initBk(n);
  if (mode === 'online') roomRef.set(n); else { state = n; render(); afterLocal(); }
}

/* ---------- AI ---------- */
function initBk(g) { if (mode === 'ai' && g.players.bot) { bk = {}; (g.players.bot.seen || []).forEach(function (i) { bk[i] = g.players.bot.hand[i].value; }); } }
function startAI() {
  clearTimeout(botT); stopOnline(); mode = 'ai'; me = 'human'; target = null; reveals = {}; peeked = {}; shownEnd = ''; lastRev = -1;
  state = SK.newState([name, 'المعلم زكي'], [me, 'bot'], 100); state.host = me; initBk(state);
  $('endOv').classList.remove('show'); closeAll(); render(); afterLocal();
}
function afterLocal() { clearTimeout(botT); if (mode === 'ai' && state && state.status === 'playing' && cur() === 'bot') botT = setTimeout(botStep, 900); }
function botEst() { var p = state.players.bot, t = 0; p.hand.forEach(function (c, i) { t += (i in bk) ? bk[i] : 5; }); return t; }
function botStep() {
  if (!state || state.status !== 'playing' || cur() !== 'bot') return;
  var g = state, p = g.players.bot, a;
  try {
    if (g.phase === 'draw') {
      if (!g.caller && g.round > 0 && botEst() <= (lv === 'easy' ? 5 : 9) && g.history.length + g.deck.length < 200 && Math.random() < (lv === 'easy' ? .2 : .55) && (77 - g.deck.length) > 8) a = { type: 'screw' };
      else { var top = g.discard[g.discard.length - 1]; a = { type: 'draw', from: top && top.value <= (lv === 'easy' ? 1 : 3) && !top.power ? 'discard' : 'deck' }; }
      state = SK.apply(state, a, 'bot'); FX.play(a.type === 'screw' ? 'check' : 'slide'); render();
      botT = setTimeout(botStep, 800); if (a.type === 'screw') afterLocal(); return;
    }
    if (g.phase === 'choice') {
      var d = g.drawn, known = Object.keys(bk).map(Number).filter(function (i) { return i < p.hand.length; });
      var worst = known.sort(function (x, y) { return bk[y] - bk[x]; })[0];
      if (lv !== 'easy' && g.drawnFrom === 'deck' && d.power === 'basra' && worst !== undefined && bk[worst] >= 6) { a = { type: 'power', slot: worst }; state = SK.apply(state, a, 'bot'); delete bk[worst]; var nb = {}; Object.keys(bk).forEach(function (k) { k = +k; nb[k > worst ? k - 1 : k] = bk[k]; }); bk = nb; }
      else if (lv !== 'easy' && g.drawnFrom === 'deck' && (d.power === 'self' || d.power === 'opponent' || d.power === 'round' || d.power === 'swap') && Math.random() < .5 && d.power !== 'swap' && d.power !== 'opponent') { var unk = p.hand.map(function (c, i) { return i; }).filter(function (i) { return !(i in bk); }); a = d.power === 'round' ? { type: 'power', slots: {} } : { type: 'power', slot: unk.length ? unk[0] : 0 }; state = SK.apply(state, a, 'bot'); }
      else {
        var slot = null;
        if (worst !== undefined && d.value < bk[worst] && !d.power) slot = worst;
        else if (!d.power && d.value <= (lv === 'easy' ? 6 : 4)) { var u = p.hand.map(function (c, i) { return i; }).filter(function (i) { return !(i in bk); }); slot = u.length ? u[SK.rnd(u.length)] : (worst !== undefined ? worst : 0); }
        else if (lv === 'easy' && Math.random() < .5) slot = SK.rnd(p.hand.length);
        if (slot !== null) { state = SK.apply(state, { type: 'swap', slot: slot }, 'bot'); bk[slot] = d.value; }
        else state = SK.apply(state, { type: 'throw' }, 'bot');
      }
      FX.play('place'); render(); afterLocal();
    }
  } catch (e) { console.error(e); try { state = SK.apply(state, { type: 'throw' }, 'bot'); render(); afterLocal(); } catch (e2) {} }
}

/* ---------- online ---------- */
var ALPH = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function code() { var c = ''; for (var i = 0; i < 6; i++) c += ALPH[SK.rnd(ALPH.length)]; return c; }
function db() { return window.firebase.database(); }
function stopOnline() { if (window.AQLobby) AQLobby.stop(); if (roomRef && listener) try { roomRef.off('value', listener); } catch (e) {} roomRef = null; listener = null; roomId = ''; $('lobby').classList.remove('show'); }
function info(t) { $('onInfo').textContent = t; }
function listen() {
  listener = function (snap) {
    var s = SK.clean(snap.val()); if (!s) return; state = s; me = pid();
    if (s.status === 'waiting') lobbyShow(); else { $('lobby').classList.remove('show'); if (window.AQLobby) AQLobby.stop(); }
    render();
  };
  roomRef.on('value', listener);
}
function lobbyShow() {
  var g = state, n = Object.keys(g.players || {}).length;
  $('lobCode').textContent = roomId;
  $('lobPl').textContent = 'اتصل ' + n + ' من ' + g.max + ': ' + Object.keys(g.players).map(function (k) { return g.players[k].name; }).join('، ');
  $('lobStart').disabled = !(g.host === me && n >= 2); $('lobStart').style.display = g.host === me ? '' : 'none';
  $('lobby').classList.add('show');
  if (g.host === me) {
    if (g.auto !== 0 && n >= g.max && !lobbyShow.go) { lobbyShow.go = 1; startRoom(); return; }
    if (g.pub && window.AQLobby) AQLobby.sync(roomId, { host: (g.players[me] || {}).name || name, seats: g.max, filled: n, opts: g.opts || {} });
  }
}
function mkRoom() {
  stopOnline(); mode = 'online'; me = pid(); name = $('nameIn').value.trim() || name; store.set('aq-skrew-name', name);
  var c = code(), ref = db().ref('games/skrew_' + c), max = +$('maxIn').value, lo = window.AQLobby ? AQLobby.read() : { opts: {}, pub: false }; lobbyShow.go = 0;
  ref.set({ type: 'skrew', status: 'waiting', host: me, max: max, opts: lo.opts, pub: lo.pub, auto: lo.opts.auto, players: (function () { var o = {}; o[me] = { name: name, joinedAt: Date.now() }; return o; })(), created: Date.now() })
    .then(function () { roomRef = ref; roomId = c; target = null; reveals = {}; peeked = {}; shownEnd = ''; closeAll(); listen(); })
    .catch(function () { info('تعذر إنشاء القعدة، اتأكد من النت'); });
}
function joinRoom(raw) {
  var c = String(raw || '').toUpperCase().replace(/^SKR[-_ ]?/, '').replace(/[^A-Z0-9]/g, '').slice(0, 6);
  if (c.length !== 6) return info('الكود 6 حروف وأرقام');
  me = pid(); name = $('nameIn').value.trim() || name; store.set('aq-skrew-name', name);
  var ref = db().ref('games/skrew_' + c);
  ref.once('value').then(function (s) {
    var g = s.val(); if (!g || g.type !== 'skrew') return info('القعدة مش موجودة');
    var inRoom = g.players && g.players[me];
    if (!inRoom && g.status !== 'waiting') return info('القعدة بدأت بالفعل');
    if (!inRoom && Object.keys(g.players || {}).length >= g.max) return info('القعدة اكتملت');
    var p = inRoom ? Promise.resolve() : ref.child('players').child(me).set({ name: name, joinedAt: Date.now() });
    return p.then(function () { stopOnline(); mode = 'online'; roomRef = ref; roomId = c; target = null; reveals = {}; peeked = {}; shownEnd = ''; closeAll(); listen(); });
  }).catch(function () { info('تعذر الدخول، جرب تاني'); });
}
function startRoom() {
  roomRef.once('value').then(function (s) {
    var f = s.val(); if (!f || f.status !== 'waiting') return;
    var ids = Object.keys(f.players), names = ids.map(function (k) { return f.players[k].name; });
    var g = SK.newState(names, ids, 100, (f.opts || {}).rounds); g.host = me; g.max = f.max; g.opts = f.opts; g.pub = f.pub; g.auto = f.auto; return roomRef.set(g);
  });
}
$('lobStart').onclick = startRoom;
$('lobShare').onclick = function () {
  var u = location.origin + location.pathname + '?room=' + roomId;
  if (navigator.share) navigator.share({ title: 'نيو سكرو', text: 'تعالى نلعب سكرو. الكود ' + roomId, url: u }).catch(function () {});
  else if (navigator.clipboard) navigator.clipboard.writeText(u).then(function () { toast('تم نسخ الرابط'); });
};
$('lobHide').onclick = function () { $('lobby').classList.remove('show'); };

/* ---------- menu ---------- */
function closeAll() { document.querySelectorAll('.ov').forEach(function (o) { if (o.id !== 'lobby' && o.id !== 'endOv') o.classList.remove('show'); }); }
function paintMenu() {
  document.querySelectorAll('[data-lv]').forEach(function (b) { b.classList.toggle('on', b.dataset.lv === lv); });
  $('mSnd').textContent = FX.enabled() ? '🔊 الصوت شغال' : '🔇 الصوت مقفول';
  $('nameIn').value = name;
}
$('menuBtn').onclick = function () { paintMenu(); $('menu').classList.add('show'); };
document.querySelectorAll('[data-close]').forEach(function (b) { b.onclick = function () { b.closest('.ov').classList.remove('show'); }; });
$('mAI').onclick = function () { name = $('nameIn').value.trim() || name; store.set('aq-skrew-name', name); $('aiBox').style.display = ''; $('onBox').style.display = 'none'; startAI(); };
$('mOn').onclick = function () { $('aiBox').style.display = 'none'; $('onBox').style.display = ''; };
document.querySelectorAll('[data-lv]').forEach(function (b) { b.onclick = function () { lv = b.dataset.lv; store.set('aq-skrew-lv', lv); paintMenu(); }; });
if (window.AQLobby) AQLobby.mount({ game: 'skrew', box: $('onBox'), seatsEl: $('maxIn'), onJoin: function (c) { joinRoom(c); }, options: [{ k: 'rounds', label: 'عدد الجولات', short: '% جولات', def: 5, choices: [[3, '3 جولات'], [5, '5 جولات (الأصلي)']] }] });
$('mkRoom').onclick = mkRoom; $('joinBtn').onclick = function () { joinRoom($('joinIn').value); };
$('mSnd').onclick = function () { FX.toggle(); paintMenu(); };
$('mRules').onclick = function () { $('menu').classList.remove('show'); $('rules').classList.add('show'); };
$('mNew').onclick = function () { if (mode === 'online') { toast('الجولة الجديدة تبدأ تلقائيا بعد نهاية الجولة'); return; } startAI(); };
$('endNext').onclick = nextRound; $('endHide').onclick = function () { $('endOv').classList.remove('show'); };
['menu', 'rules'].forEach(function (id) { $(id).addEventListener('pointerdown', function (e) { if (e.target === $(id)) $(id).classList.remove('show'); }); });

var q = new URLSearchParams(location.search).get('room');
paintMenu();
if (q) { $('joinIn').value = q; $('aiBox').style.display = 'none'; $('onBox').style.display = ''; $('menu').classList.add('show'); joinRoom(q); }
else startAI();
window.__sk = { get state() { return state; }, act: act, get me() { return me; } };
})();
