/* ع القهوة — أونو: rules engine (pure, no DOM). Window.UN
   Card: {c:'R'|'Y'|'G'|'B'|'W', v:'0'-'9'|'S'(skip)|'V'(reverse)|'D'(+2)|'W'(wild)|'F'(wild +4), i:id} */
(function (root) {
  'use strict';
  var COLORS = ['R', 'Y', 'G', 'B'];
  function rnd(n) { if (root.crypto && root.crypto.getRandomValues) { var a = new Uint32Array(1); root.crypto.getRandomValues(a); return a[0] % n; } return Math.floor(Math.random() * n); }
  function shuffle(a) { for (var i = a.length - 1; i > 0; i--) { var j = rnd(i + 1), t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function deck() {
    var d = [], id = 0;
    COLORS.forEach(function (c) {
      d.push({ c: c, v: '0', i: id++ });
      '123456789SVD'.split('').forEach(function (v) { d.push({ c: c, v: v, i: id++ }); d.push({ c: c, v: v, i: id++ }); });
    });
    for (var k = 0; k < 4; k++) { d.push({ c: 'W', v: 'W', i: id++ }); d.push({ c: 'W', v: 'F', i: id++ }); }
    return d;
  }
  function points(c) { if (c.v === 'W' || c.v === 'F') return 50; if ('SVD'.indexOf(c.v) >= 0) return 20; return +c.v; }
  function nextIdx(g, from, steps) { var n = g.order.length; return ((from + g.dir * (steps || 1)) % n + n * 4) % n; }
  function top(g) { return g.disc[g.disc.length - 1]; }
  function hasColor(g, hand) { return hand.some(function (c) { return c.c === g.color; }); }
  /* is card legal now (ignores drew-restriction) */
  function legal(g, card, hand) {
    if (card.v === 'W') return true;
    if (card.v === 'F') return !hasColor(g, hand);
    var t = top(g);
    return card.c === g.color || card.v === t.v;
  }
  function draw1(g, id) {
    if (!g.deck.length) {
      if (g.disc.length < 2) return null;
      var t = g.disc.pop(); g.deck = shuffle(g.disc.map(function (c) { return c.c === 'W' ? c : c; })); g.disc = [t];
    }
    var c = g.deck.pop(); g.hands[id].push(c); return c;
  }
  function drawN(g, id, n) { for (var k = 0; k < n; k++) if (!draw1(g, id)) break; }
  function newState(names, ids, opts) {
    var g = { type: 'uno', status: 'playing', order: ids.slice(), names: {}, hands: {}, deck: shuffle(deck()), disc: [], cur: 0, dir: 1, color: 'R', drew: null, called: {}, vuln: null, winner: null, scores: {}, seq: 0, at: Date.now(), log: '' };
    ids.forEach(function (id, k) { g.names[id] = names[k]; g.hands[id] = []; g.called[id] = false; });
    var hn = opts && +opts.hand >= 3 && +opts.hand <= 10 ? +opts.hand : 7; g.hand0 = hn;
    for (var r = 0; r < hn; r++) ids.forEach(function (id) { draw1(g, id); });
    /* first discard must be a number card */
    var c; do { c = g.deck.pop(); if (!/^[0-9]$/.test(c.v)) { g.deck.unshift(c); c = null; } } while (!c);
    g.disc.push(c); g.color = c.c; g.cur = rnd(ids.length);
    return g;
  }
  function who(g) { return g.order[g.cur]; }
  function nm(g, id) { return g.names[id]; }
  function finish(g, id) {
    g.status = 'over'; g.winner = id; var pts = 0;
    g.order.forEach(function (o) { if (o !== id) g.hands[o].forEach(function (c) { pts += points(c); }); });
    g.scores = { pts: pts };
    g.log = nm(g, id) + ' خلّص كروته وكسب! (+' + pts + ')';
  }
  /* actions: {type:'play', i:cardId, color}, {type:'draw'}, {type:'pass'}, {type:'uno'}, {type:'catch'}, {type:'skip'} (stalled player) */
  function apply(state, a, me, now) {
    var g = clone(state); now = now || Date.now();
    if (g.status !== 'playing') throw new Error('اللعبة خلصت');
    var cur = who(g);
    if (a.type === 'uno') {
      var h = g.hands[me]; if (!h || h.length > 2 || h.length < 1) throw new Error('أونو بس لما يفضل كارت أو كارتين');
      g.called[me] = true; if (g.vuln === me) g.vuln = null; g.log = nm(g, me) + ' قال أونو!'; g.seq++; return g;
    }
    if (a.type === 'catch') {
      if (!g.vuln || g.vuln === me) throw new Error('مفيش حد تمسكه');
      var v = g.vuln; drawN(g, v, 2); g.vuln = null; g.log = nm(g, me) + ' مسك ' + nm(g, v) + ' ما قالش أونو! (+2 كارت)'; g.seq++; return g;
    }
    if (a.type === 'skip') {
      if (me === cur) throw new Error('دورك انت');
      if (now - g.at < 40000) throw new Error('استنى شوية');
      g.log = nm(g, cur) + ' اتأخر وعدّى دوره'; g.drew = null; g.cur = nextIdx(g, g.cur); g.at = now; g.vuln = null; g.seq++; return g;
    }
    if (me !== cur) throw new Error('مش دورك');
    g.vuln = null; /* any move by the current player closes the catch window */
    if (a.type === 'draw') {
      if (g.drew !== null) throw new Error('سحبت بالفعل');
      var c = draw1(g, me);
      if (!c) { g.log = 'مفيش كروت للسحب'; g.cur = nextIdx(g, g.cur); g.at = now; g.seq++; return g; }
      g.called[me] = false;
      if (legal(g, c, g.hands[me].filter(function (x) { return x.i !== c.i; }))) { g.drew = c.i; g.log = nm(g, me) + ' سحب كارت'; }
      else { g.drew = null; g.log = nm(g, me) + ' سحب وعدّى'; g.cur = nextIdx(g, g.cur); }
      g.at = now; g.seq++; return g;
    }
    if (a.type === 'pass') {
      if (g.drew === null) throw new Error('اسحب الأول'); g.drew = null; g.cur = nextIdx(g, g.cur); g.log = nm(g, me) + ' عدّى'; g.at = now; g.seq++; return g;
    }
    if (a.type !== 'play') throw new Error('حركة غير معروفة');
    var hand = g.hands[me], idx = -1;
    hand.forEach(function (x, k) { if (x.i === a.i) idx = k; });
    if (idx < 0) throw new Error('الكارت مش في إيدك');
    var card = hand[idx];
    if (g.drew !== null && g.drew !== card.i) throw new Error('بعد السحب تلعب الكارت المسحوب بس');
    var others = hand.filter(function (x) { return x.i !== card.i; });
    if (card.v === 'F' && hasColor(g, hand)) throw new Error('+4 مش مسموح وانت معاك لون الكارت');
    if (!legal(g, card, others) && !(card.v === 'F')) throw new Error('الكارت ده مش بيركب');
    if (card.c === 'W' && COLORS.indexOf(a.color) < 0) throw new Error('اختار لون');
    hand.splice(idx, 1); g.disc.push(card); g.color = card.c === 'W' ? a.color : card.c; g.drew = null;
    var n = g.order.length, txt = nm(g, me) + ' لعب';
    if (!hand.length) { g.log = txt; finish(g, me); g.at = now; g.seq++; return g; }
    var step = 1;
    if (card.v === 'S') { step = 2; txt += ' تخطّي'; }
    else if (card.v === 'V') { if (n === 2) step = 2; else g.dir = -g.dir; txt += ' عكس'; }
    else if (card.v === 'D') { var t1 = g.order[nextIdx(g, g.cur)]; drawN(g, t1, 2); step = 2; txt += ' +2 على ' + nm(g, t1); }
    else if (card.v === 'F') { var t2 = g.order[nextIdx(g, g.cur)]; drawN(g, t2, 4); step = 2; txt += ' +4 على ' + nm(g, t2); }
    if (hand.length === 1) { if (g.called[me]) { g.vuln = null; } else g.vuln = me; }
    if (hand.length > 1) g.called[me] = false;
    g.cur = nextIdx(g, g.cur, step); g.at = now; g.log = txt; g.seq++;
    return g;
  }
  function playable(g, id) {
    var h = g.hands[id]; if (g.status !== 'playing') return [];
    return h.filter(function (c) { if (g.drew !== null && g.drew !== c.i) return false; return legal(g, c, h.filter(function (x) { return x.i !== c.i; })); });
  }
  /* simple bot: returns an action */
  function bot(g, id) {
    var h = g.hands[id];
    if (g.vuln && g.vuln !== id) { /* caller decides separately */ }
    var pl = playable(g, id);
    if (!pl.length) return { type: g.drew === null ? 'draw' : 'pass' };
    var cnt = { R: 0, Y: 0, G: 0, B: 0 }; h.forEach(function (c) { if (cnt[c.c] != null) cnt[c.c]++; });
    var best = COLORS.slice().sort(function (a, b) { return cnt[b] - cnt[a]; })[0];
    var nextHand = g.hands[g.order[nextIdx(g, g.cur)]].length;
    var pick = pl.slice().sort(function (a, b) {
      function s(c) { var v = 0; if (c.c === 'W') v -= 6; if (c.v === 'F') v -= 4; if (c.v === 'D' || c.v === 'S' || c.v === 'V') v += (nextHand <= 3 ? 5 : 2); v += cnt[c.c] || 0; v += points(c) / 30; return v; }
      return s(b) - s(a);
    })[0];
    if (h.length > 2 && pick.c === 'W' && pl.length > 1) { var alt = pl.filter(function (c) { return c.c !== 'W'; }); if (alt.length) pick = alt[0]; }
    return { type: 'play', i: pick.i, color: pick.c === 'W' ? best : undefined, say: h.length <= 2 };
  }
  root.UN = { apply: apply, newState: newState, playable: playable, legal: legal, bot: bot, points: points, rnd: rnd, who: who, COLORS: COLORS };
})(typeof window !== 'undefined' ? window : globalThis);
