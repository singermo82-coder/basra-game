import { Chess } from './chess-engine.js';
const $ = (id) => document.getElementById(id);
const FX = window.AQFX;
const store = {
  get: (k, d) => { try { return localStorage.getItem(k) ?? d; } catch (e) { return d; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} }
};
const chess = new Chess();
const S = {
  mode: store.get('aq-chess-mode', 'cpu'), lvl: +store.get('aq-chess-lvl', '2'), col: store.get('aq-chess-col', 'w'),
  me: 'w', flipped: false, sel: null, legal: [], last: null, moves: [], over: null, thinking: false,
  board: store.get('aq-chess-board', 'walnut'), pieces: store.get('aq-chess-pieces', 'classic'),
  name: store.get('ahwa-name', 'أنت'),
  room: null, ref: null, host: false, guest: null, hostColor: 'w', oppName: null, gen: 0
};
const THEMES = {
  walnut: ['#ead4aa', '#8a6240', 'جوز'], marble: ['#ece7df', '#8d99a6', 'رخام'], emerald: ['#e7e0c0', '#3f7a5c', 'زمرد'],
  royal: ['#dfe3ee', '#3f5f8f', 'ملكي'], noir: ['#c9c2b4', '#3a3733', 'أسود'], rose: ['#f3dcd4', '#b9695f', 'ورد']
};

/* ---------- pieces (SVG, no external files) ---------- */
const BASE = 'M10 39h25v-3H10z';
const SHAPES = {
  p: '<circle cx="22.5" cy="12.5" r="5.4"/><path d="M17.5 20.5c2.4 1.6 7.6 1.6 10 0 1.2 3-.4 6.4-3 9.2 2.4 1.6 4.4 3.8 4.6 6.3h-13.2c.2-2.500 2.200-4.700 4.600-6.300-2.600-2.800-4.200-6.200-3-9.200z"/>',
  r: '<path d="M11 38h23v-3.500l-3-3V20l3-2.500V10h-5v3h-3.500v-3h-4v3H18v-3h-5v7.500l3 2.500v11.500l-3 3z"/>',
  n: '<path d="M12 38c-.5-8 3-11 6-14.500-2 .2-4.500 1.500-6.500 3.500l-2.500-3C12.500 18 15.500 12.500 21 9.500l.5-4.500 3.500 3c7.500 1 12 7.500 12 18v12z"/><circle cx="24.500" cy="14.500" r="1.500" fill="#000" stroke="none"/>',
  b: '<circle cx="22.500" cy="6.500" r="2.600"/><path d="M22.500 9c-3.500 3.500-6.500 6.500-6.500 10.500 0 2.500 1.300 4.200 2.500 5.200-1.500 4-4.500 5-4.500 10.500h17c0-5.500-3-6.500-4.500-10.500 1.200-1 2.500-2.700 2.500-5.200C29 15.500 26 12.500 22.500 9z"/><path d="M22.500 14v6M19.500 17h6" stroke-width="1.600"/>',
  q: '<path d="M9.500 15l5.500 18h15l5.500-18-6.500 9-2-12-4.500 11-4.500-11-2 12z"/><circle cx="9" cy="13.500" r="2.200"/><circle cx="15.500" cy="9.500" r="2.200"/><circle cx="22.500" cy="8" r="2.200"/><circle cx="29.500" cy="9.500" r="2.200"/><circle cx="36" cy="13.500" r="2.200"/><path d="M12.500 33c0 2-1 3.500-2 5h25c-1-1.500-2-3-2-5z"/>',
  k: '<path d="M21 2.500h3v3.200h3.200v3H24v3.300h-3V8.700h-3.200v-3H21z"/><path d="M12.500 21c0-5 4-8.500 10-8.500s10 3.500 10 8.500c0 3-1.500 5-3 7h-14c-1.500-2-3-4-3-7z"/><path d="M11.500 28h22l2 10h-26z"/>'
};
function pieceSVG(t, c, style) {
  style = style || S.pieces;
  const fill = style === 'gold' ? (c === 'w' ? 'url(#gg)' : 'url(#ge)') : style === 'ebony' ? (c === 'w' ? 'url(#gw)' : 'url(#ge)') : (c === 'w' ? 'url(#gw)' : 'url(#gb)');
  const stroke = c === 'w' ? '#4a3220' : (style === 'gold' ? '#f0c15c' : '#0a0705');
  return `<svg viewBox="0 0 45 45" fill="${fill}" stroke="${stroke}" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round"><path d="${BASE}"/>${SHAPES[t]}<path d="M10 39h25" stroke="${c === 'w' ? '#fff' : '#8a8178'}" stroke-opacity=".5" stroke-width=".8"/></svg>`;
}
const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9 };

/* ---------- board ---------- */
const boardEl = $('board');
const sqEls = {};
const pcEls = {};
const files = 'abcdefgh';
function sqName(i) { return files[i % 8] + (8 - Math.floor(i / 8)); }
function build() {
  boardEl.innerHTML = '';
  for (let i = 0; i < 64; i++) {
    const n = sqName(i), d = document.createElement('div');
    d.className = 'sq' + (((i % 8) + Math.floor(i / 8)) % 2 ? ' dk' : '');
    d.dataset.sq = n; sqEls[n] = d; boardEl.appendChild(d);
  }
  const layer = document.createElement('div'); layer.id = 'pieces'; boardEl.appendChild(layer);
  boardEl.addEventListener('pointerdown', onTap);
}
function pos(n) {
  let c = files.indexOf(n[0]), r = 8 - +n[1];
  if (S.flipped) { c = 7 - c; r = 7 - r; }
  return [c, r];
}
function place(el, n) { const [c, r] = pos(n); el.style.transform = `translate(${c * 100}%,${r * 100}%)`; }
function labels() {
  for (const n in sqEls) { sqEls[n].querySelectorAll('.co').forEach(x => x.remove()); }
  for (let k = 0; k < 8; k++) {
    const f = S.flipped ? files[7 - k] : files[k], r = S.flipped ? k + 1 : 8 - k;
    const bottomSq = f + (S.flipped ? 8 : 1), leftSq = (S.flipped ? 'h' : 'a') + r;
    const a = document.createElement('span'); a.className = 'co f'; a.textContent = f; sqEls[bottomSq].appendChild(a);
    const b = document.createElement('span'); b.className = 'co r'; b.textContent = r; sqEls[leftSq].appendChild(b);
  }
}
function newPiece(n, t, c) {
  const el = document.createElement('div'); el.className = 'pc'; el.dataset.t = t; el.dataset.c = c; el.innerHTML = pieceSVG(t, c);
  place(el, n); $('pieces').appendChild(el); pcEls[n] = el; return el;
}
function sync(mv) {
  const layer = $('pieces');
  if (mv) {
    const el = pcEls[mv.from];
    if (el) {
      const victimSq = mv.flags.includes('e') ? mv.to[0] + mv.from[1] : mv.to;
      const v = pcEls[victimSq];
      if (v && v !== el) { v.classList.add('gone'); setTimeout(() => v.remove(), 300); delete pcEls[victimSq]; }
      delete pcEls[mv.from]; pcEls[mv.to] = el; place(el, mv.to);
    }
    if (mv.flags.includes('k') || mv.flags.includes('q')) {
      const r = mv.color === 'w' ? '1' : '8';
      const [rf, rt] = mv.flags.includes('k') ? ['h', 'f'] : ['a', 'd'];
      const re = pcEls[rf + r]; if (re) { delete pcEls[rf + r]; pcEls[rt + r] = re; place(re, rt + r); }
    }
  }
  const b = chess.board(); const want = {};
  for (const row of b) for (const p of row) if (p) want[p.square] = p;
  for (const n in pcEls) {
    const w = want[n], el = pcEls[n];
    if (!w || w.type !== el.dataset.t || w.color !== el.dataset.c) { el.remove(); delete pcEls[n]; }
  }
  for (const n in want) if (!pcEls[n]) newPiece(n, want[n].type, want[n].color);
  for (const n in pcEls) place(pcEls[n], n);
}
function repaintPieces() { Object.values(pcEls).forEach(e => e.remove()); for (const k in pcEls) delete pcEls[k]; sync(null); }

function marks() {
  for (const n in sqEls) sqEls[n].classList.remove('sel', 'mv', 'cp', 'last', 'chk');
  if (S.last) { sqEls[S.last.from].classList.add('last'); sqEls[S.last.to].classList.add('last'); }
  if (chess.inCheck()) {
    const t = chess.turn();
    for (const row of chess.board()) for (const p of row) if (p && p.type === 'k' && p.color === t) sqEls[p.square].classList.add('chk');
  }
  if (S.sel) {
    sqEls[S.sel].classList.add('sel');
    S.legal.forEach(m => sqEls[m.to].classList.add(m.captured || m.flags.includes('e') ? 'cp' : 'mv'));
  }
}

/* ---------- side cards, captured, moves ---------- */
const START = { p: 8, n: 2, b: 2, r: 2, q: 1 };
function captured() {
  const cnt = { w: { p: 0, n: 0, b: 0, r: 0, q: 0 }, b: { p: 0, n: 0, b: 0, r: 0, q: 0 } };
  for (const row of chess.board()) for (const p of row) if (p && p.type !== 'k') cnt[p.color][p.type]++;
  const lost = { w: [], b: [] }; let sc = { w: 0, b: 0 };
  for (const c of ['w', 'b']) for (const t of 'qrbnp') { for (let i = cnt[c][t]; i < START[t]; i++) { lost[c].push(t); } sc[c == 'w' ? 'b' : 'w'] += Math.max(0, START[t] - cnt[c][t]) * VAL[t]; }
  return { lost, diff: sc };
}
function oppColor() { return S.me === 'w' ? 'b' : 'w'; }
function names() {
  if (S.mode === 'cpu') return [S.me === 'w' ? 'المعلم شلبي' : 'المعلم شلبي', S.name];
  if (S.mode === 'local') return ['اللاعب ' + (oppColor() === 'w' ? 'الأبيض' : 'الأسود'), 'اللاعب ' + (S.me === 'w' ? 'الأبيض' : 'الأسود')];
  return [S.oppName || 'في انتظار صاحبك...', S.name];
}
function cards() {
  const [a, b] = names();
  $('topName').textContent = a; $('botName').textContent = b;
  $('topAv').textContent = S.mode === 'cpu' ? '🧔🏻' : S.mode === 'online' ? '🧑🏻' : '👤';
  $('botAv').textContent = '😎';
  const { lost, diff } = captured();
  const fill = (el, color, adv) => {
    el.innerHTML = lost[color].map(t => pieceSVG(t, color)).join('') + (adv > 0 ? `<em>+${adv}</em>` : '');
  };
  const myAdv = diff[S.me] - diff[oppColor()];
  fill($('topCap'), S.me, myAdv < 0 ? -myAdv : 0);
  fill($('botCap'), oppColor(), myAdv > 0 ? myAdv : 0);
  $('topSub').textContent = S.mode === 'cpu' ? ['', 'سهل', 'متوسط', 'صعب'][S.lvl] : (oppColor() === 'w' ? 'الأبيض' : 'الأسود');
  $('botSub').textContent = S.me === 'w' ? 'الأبيض' : 'الأسود';
  const t = chess.turn();
  const topIsTurn = (S.flipped ? S.me : oppColor()) === t;
  $('topSide').classList.toggle('turn', topIsTurn && !S.over); $('botSide').classList.toggle('turn', !topIsTurn && !S.over);
}
function moveList() {
  const ol = $('moveList'); ol.innerHTML = '';
  for (let i = 0; i < S.moves.length; i += 2) {
    const li = document.createElement('li');
    li.innerHTML = `<span class="n">${i / 2 + 1}.</span><span>${S.moves[i]}</span><span>${S.moves[i + 1] || ''}</span>`; ol.appendChild(li);
  }
  ol.parentElement.scrollTop = 1e6;
}
function banner(t) { $('banner').textContent = t; }
function status() {
  if (S.over) return;
  const t = chess.turn(), mine = t === S.me || S.mode === 'local';
  let s = S.mode === 'local' ? (t === 'w' ? 'دور الأبيض' : 'دور الأسود') : (mine ? 'دورك' : (S.mode === 'cpu' ? 'المعلم بيفكر...' : 'دور صاحبك'));
  if (chess.inCheck()) s = '⚠ كش! ' + s;
  if (S.mode === 'online' && !S.guest && S.host) s = 'في انتظار صاحبك يدخل بالكود';
  banner(s);
}
function refresh() { marks(); cards(); moveList(); status(); }

/* ---------- play ---------- */
function canMove() {
  if (S.over || S.thinking) return false;
  if (S.mode === 'cpu') return chess.turn() === S.me;
  if (S.mode === 'online') return chess.turn() === S.me && (S.host ? !!S.guest : true) && !!S.room;
  return true;
}
function onTap(e) {
  const r = boardEl.getBoundingClientRect();
  let c = Math.floor((e.clientX - r.left) / r.width * 8), rw = Math.floor((e.clientY - r.top) / r.height * 8);
  if (c < 0 || c > 7 || rw < 0 || rw > 7) return;
  if (S.flipped) { c = 7 - c; rw = 7 - rw; }
  const n = files[c] + (8 - rw);
  if (!canMove()) return;
  if (S.sel) {
    const cand = S.legal.filter(m => m.to === n);
    if (cand.length) { return tryMove(cand); }
  }
  const p = chess.get(n);
  if (p && p.color === chess.turn() && (S.mode === 'local' || p.color === S.me)) {
    S.sel = n; S.legal = chess.moves({ square: n, verbose: true }); FX.play('click');
  } else { S.sel = null; S.legal = []; }
  marks();
}
function tryMove(cand) {
  if (cand[0].promotion) {
    const box = $('promoBtns'); box.innerHTML = '';
    for (const t of 'qrbn') {
      const b = document.createElement('button'); b.innerHTML = pieceSVG(t, chess.turn());
      b.onclick = () => { $('promo').classList.remove('show'); commit(cand.find(m => m.promotion === t)); };
      box.appendChild(b);
    }
    $('promo').classList.add('show'); return;
  }
  commit(cand[0]);
}
function commit(m, remote) {
  const mv = chess.move({ from: m.from, to: m.to, promotion: m.promotion });
  S.sel = null; S.legal = []; S.last = { from: mv.from, to: mv.to }; S.moves.push(mv.san);
  sync(mv);
  const el = pcEls[mv.to]; if (el && FX.motion()) { el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop'); }
  FX.play(chess.isCheckmate() ? 'capture' : mv.captured ? 'capture' : 'move');
  if (chess.inCheck() && !chess.isCheckmate()) setTimeout(() => FX.play('check'), 160);
  FX.vibrate(mv.captured ? 25 : 10);
  if (!remote && S.mode === 'online') pushGame(mv);
  checkEnd();
  refresh();
  if (!S.over && S.mode === 'cpu' && chess.turn() !== S.me) cpuTurn();
}
function checkEnd() {
  if (S.over) return;
  let r = null;
  if (chess.isCheckmate()) r = { win: chess.turn() === 'w' ? 'b' : 'w', why: 'كش مات' };
  else if (chess.isStalemate()) r = { win: null, why: 'تعادل بالجمود' };
  else if (chess.isThreefoldRepetition()) r = { win: null, why: 'تعادل بتكرار النقلات' };
  else if (chess.isInsufficientMaterial()) r = { win: null, why: 'تعادل: قطع غير كافية' };
  else if (chess.isDraw()) r = { win: null, why: 'تعادل' };
  if (r) finish(r);
}
function finish(r) {
  S.over = r; status();
  const mineWin = r.win && (S.mode === 'local' ? true : r.win === S.me);
  const t = r.win ? (S.mode === 'local' ? (r.win === 'w' ? 'فاز الأبيض 🏆' : 'فاز الأسود 🏆') : (mineWin ? 'كسبت يا معلم! 🎉' : 'المعلم كسب المرة دي')) : 'تعادل 🤝';
  $('endIcon').textContent = r.win ? (mineWin ? '🏆' : '☕') : '🤝';
  $('endTitle').textContent = t; $('endSub').textContent = r.why;
  banner(t + ' · ' + r.why);
  setTimeout(() => {
    $('end').classList.add('show');
    if (r.win && mineWin) { FX.play('win'); FX.confetti(); } else FX.play(r.win ? 'lose' : 'draw');
  }, 650);
}

/* ---------- AI ---------- */
const PST = {
  p: [0, 0, 0, 0, 0, 0, 0, 0, 50, 50, 50, 50, 50, 50, 50, 50, 10, 10, 20, 30, 30, 20, 10, 10, 5, 5, 10, 25, 25, 10, 5, 5, 0, 0, 0, 20, 20, 0, 0, 0, 5, -5, -10, 0, 0, -10, -5, 5, 5, 10, 10, -20, -20, 10, 10, 5, 0, 0, 0, 0, 0, 0, 0, 0],
  n: [-50, -40, -30, -30, -30, -30, -40, -50, -40, -20, 0, 0, 0, 0, -20, -40, -30, 0, 10, 15, 15, 10, 0, -30, -30, 5, 15, 20, 20, 15, 5, -30, -30, 0, 15, 20, 20, 15, 0, -30, -30, 5, 10, 15, 15, 10, 5, -30, -40, -20, 0, 5, 5, 0, -20, -40, -50, -40, -30, -30, -30, -30, -40, -50],
  b: [-20, -10, -10, -10, -10, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 10, 10, 5, 0, -10, -10, 5, 5, 10, 10, 5, 5, -10, -10, 0, 10, 10, 10, 10, 0, -10, -10, 10, 10, 10, 10, 10, 10, -10, -10, 5, 0, 0, 0, 0, 5, -10, -20, -10, -10, -10, -10, -10, -10, -20],
  r: [0, 0, 0, 0, 0, 0, 0, 0, 5, 10, 10, 10, 10, 10, 10, 5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, 0, 0, 0, 5, 5, 0, 0, 0],
  q: [-20, -10, -10, -5, -5, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 5, 5, 5, 0, -10, -5, 0, 5, 5, 5, 5, 0, -5, 0, 0, 5, 5, 5, 5, 0, -5, -10, 5, 5, 5, 5, 5, 0, -10, -10, 0, 5, 0, 0, 0, 0, -10, -20, -10, -10, -5, -5, -10, -10, -20],
  k: [-30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -20, -30, -30, -40, -40, -30, -30, -20, -10, -20, -20, -20, -20, -20, -20, -10, 20, 20, 0, 0, 0, 0, 20, 20, 20, 30, 10, 0, 0, 10, 30, 20]
};
const PV = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };
function evaluate() { /* white-positive */
  let s = 0; const b = chess.board();
  for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
    const p = b[r][c]; if (!p) continue;
    const i = r * 8 + c, v = PV[p.type] + (p.color === 'w' ? PST[p.type][i] : PST[p.type][(7 - r) * 8 + c]);
    s += p.color === 'w' ? v : -v;
  }
  return s;
}
function order(ms) {
  return ms.sort((a, b) => ((b.captured ? PV[b.captured] * 10 - PV[b.piece] : 0) + (b.promotion ? 800 : 0)) - ((a.captured ? PV[a.captured] * 10 - PV[a.piece] : 0) + (a.promotion ? 800 : 0)));
}
let DEADLINE = 0;
function search(d, alpha, beta, max) {
  if (d === 0) return evaluate();
  if (Date.now() > DEADLINE) throw 'time';
  const ms = order(chess.moves({ verbose: true }));
  if (!ms.length) return chess.isCheckmate() ? (max ? -99999 - d : 99999 + d) : 0;
  let best = max ? -Infinity : Infinity;
  for (const m of ms) {
    chess.move(m);
    let v;
    try { v = search(d - 1, alpha, beta, !max); } finally { chess.undo(); }
    if (max) { if (v > best) best = v; if (best > alpha) alpha = best; } else { if (v < best) best = v; if (best < beta) beta = best; }
    if (beta <= alpha) break;
  }
  return best;
}
function pickMove() {
  const ms = chess.moves({ verbose: true }); if (!ms.length) return null;
  if (S.lvl === 1 && Math.random() < 0.4) return ms[Math.floor(Math.random() * ms.length)];
  const maxD = S.lvl === 1 ? 1 : S.lvl === 2 ? 2 : 4;
  const max = chess.turn() === 'w'; let result = null;
  DEADLINE = Date.now() + (S.lvl === 3 ? 1300 : 700);
  for (let depth = 1; depth <= maxD; depth++) {
    let best = null, bv = max ? -Infinity : Infinity, ok = true;
    try {
      for (const m of order(chess.moves({ verbose: true }))) {
        chess.move(m);
        let v;
        try { v = search(depth - 1, -Infinity, Infinity, !max); } finally { chess.undo(); }
        v += Math.random() * (S.lvl === 1 ? 60 : 8);
        if (max ? v > bv : v < bv) { bv = v; best = m; }
      }
    } catch (e) { if (e !== 'time') throw e; ok = false; }
    if (!ok) break;
    result = best;
  }
  return result || ms[Math.floor(Math.random() * ms.length)];
}
function cpuTurn() {
  S.thinking = true; status();
  setTimeout(() => {
    const m = pickMove(); S.thinking = false;
    if (m && !S.over && chess.turn() !== S.me && S.mode === 'cpu') commit(m);
  }, 420);
}

/* ---------- online (Supabase rooms through aq-rooms.js) ---------- */
const db = () => window.firebase.database();
const ALPH = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function genCode() { let c = ''; for (let i = 0; i < 6; i++) c += ALPH[Math.floor(Math.random() * ALPH.length)]; return c; }
function onInfo(t) { $('onInfo').textContent = t; }
function setNet() {
  const el = $('net');
  if (S.mode === 'online') { el.textContent = S.room ? 'أونلاين · ' + S.room : 'أونلاين'; el.classList.toggle('off', !S.guest && S.host); }
  else { el.textContent = S.mode === 'cpu' ? 'ضد المعلم' : 'لاعبين'; el.classList.remove('off'); }
}
function leaveRoom() { try { if (S.ref) { S.ref.off(); S.ref.child('game').off(); S.ref.child('guest').off(); } } catch (e) {} S.ref = null; S.room = null; S.guest = null; S.host = false; S.oppName = null; }
function resetBoard(fen) {
  chess.load(fen || new Chess().fen()); S.sel = null; S.legal = []; S.last = null; S.moves = []; S.over = null; S.thinking = false;
  $('end').classList.remove('show'); repaintPieces(); labels(); refresh();
}
function pushGame(mv) {
  if (!S.ref) return;
  S.gen = S.gen || 0;
  S.ref.child('game').set({ fen: chess.fen(), from: mv.from, to: mv.to, san: mv.san, by: S.me, gen: S.gen, n: S.moves.length, t: Date.now() });
}
function applyRemote(v) {
  if (!v || !v.fen) return;
  if (v.over && !S.over) { const w = v.over.resigned ? (v.over.resigned === 'w' ? 'b' : 'w') : null; finish({ win: w, why: v.over.resigned ? 'الخصم استسلم' : 'تعادل' }); return; }
  if ((v.gen || 0) !== S.gen) { /* new round */
    S.gen = v.gen || 0;
    if (v.hostColor) S.me = S.host ? v.hostColor : (v.hostColor === 'w' ? 'b' : 'w');
    S.flipped = S.me === 'b'; resetBoard(v.fen); setNet(); return;
  }
  if (v.fen === chess.fen()) return;
  if (v.by === S.me) return;
  try {
    const m = chess.moves({ verbose: true }).find(x => x.from === v.from && x.to === v.to && (!x.promotion || v.san.includes('=' + x.promotion.toUpperCase())));
    if (m) { commit(m, true); return; }
    resetBoard(v.fen);
  } catch (e) { resetBoard(v.fen); }
}
function listen() {
  S.ref.child('game').on('value', (s) => applyRemote(s.val()));
  S.ref.child('guest').on('value', (s) => {
    const g = s.val();
    if (S.host) { const was = S.guest; S.guest = g; S.oppName = g; if (g && !was) { FX.play('click'); onInfo('صاحبك دخل: ' + g + '. ابدأوا!'); } }
    cards(); setNet(); status();
  });
}
async function mkRoom() {
  try {
    leaveRoom(); S.mode = 'online'; S.host = true;
    const code = genCode(); const hc = S.col === 'r' ? (Math.random() < .5 ? 'w' : 'b') : S.col;
    S.me = hc; S.hostColor = hc; S.flipped = hc === 'b'; S.gen = 0;
    const ref = db().ref('games/chess_' + code);
    await ref.set({ host: S.name, hostColor: hc, createdAt: Date.now(), game: { fen: new Chess().fen(), gen: 0, hostColor: hc, n: 0, by: 'x' } });
    S.ref = ref; S.room = code; $('roomCode').textContent = code; resetBoard(); listen(); setNet();
    onInfo('القعدة جاهزة. ابعت الكود أو الرابط لصاحبك. إنت ' + (hc === 'w' ? 'الأبيض' : 'الأسود'));
    store.set('aq-chess-mode', 'online');
  } catch (e) { onInfo('تعذر إنشاء القعدة. اتأكد من النت وجرب تاني.'); S.mode = 'cpu'; }
}
async function joinRoom(code) {
  code = (code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (code.length !== 6) return onInfo('الكود 6 حروف وأرقام');
  try {
    const ref = db().ref('games/chess_' + code);
    const v = (await ref.once('value')).val();
    if (!v) return onInfo('القعدة دي مش موجودة');
    if (v.guest && v.guest !== S.name && false) return;
    leaveRoom(); S.mode = 'online'; S.host = false; S.ref = ref; S.room = code;
    const hc = v.hostColor || 'w'; S.me = hc === 'w' ? 'b' : 'w'; S.flipped = S.me === 'b'; S.oppName = v.host; S.hostColor = hc;
    S.gen = (v.game && v.game.gen) || 0;
    await ref.child('guest').set(S.name);
    $('roomCode').textContent = code; resetBoard(v.game && v.game.fen);
    listen(); setNet(); onInfo('دخلت القعدة. لونك ' + (S.me === 'w' ? 'الأبيض' : 'الأسود'));
    closeMenu(); store.set('aq-chess-mode', 'online');
  } catch (e) { onInfo('تعذر الدخول للقعدة. جرب تاني.'); }
}
function newRound() {
  if (S.mode === 'online') {
    if (!S.ref) return;
    if (!S.host) { banner('صاحب القعدة هو اللي يبدأ جولة جديدة'); return; }
    S.gen = (S.gen || 0) + 1; S.hostColor = S.hostColor === 'w' ? 'b' : 'w'; S.me = S.hostColor; S.flipped = S.me === 'b';
    S.ref.child('game').set({ fen: new Chess().fen(), gen: S.gen, hostColor: S.hostColor, n: 0, by: 'x' });
    resetBoard(); setNet(); return;
  }
  S.me = S.mode === 'local' ? 'w' : (S.col === 'r' ? (Math.random() < .5 ? 'w' : 'b') : S.col);
  S.flipped = S.mode === 'local' ? false : S.me === 'b';
  resetBoard(); FX.play('click');
  if (S.mode === 'cpu' && S.me === 'b') cpuTurn();
}

/* ---------- menu ---------- */
const menu = $('menu');
function openMenu() { sync2(); menu.classList.add('show'); }
function closeMenu() { menu.classList.remove('show'); }
function sync2() {
  document.querySelectorAll('[data-mode]').forEach(b => b.classList.toggle('on', b.dataset.mode === S.mode));
  document.querySelectorAll('[data-lvl]').forEach(b => b.classList.toggle('on', +b.dataset.lvl === S.lvl));
  document.querySelectorAll('[data-col]').forEach(b => b.classList.toggle('on', b.dataset.col === S.col));
  document.querySelectorAll('[data-pc]').forEach(b => b.classList.toggle('on', b.dataset.pc === S.pieces));
  document.querySelectorAll('#boardSw .sw').forEach(b => b.classList.toggle('on', b.dataset.b === S.board));
  $('cpuBox').style.display = S.mode === 'cpu' ? '' : 'none'; $('onBox').style.display = S.mode === 'online' ? '' : 'none';
  $('soundBtn').textContent = FX.enabled() ? '🔊 الصوت شغال' : '🔇 الصوت مقفول';
  $('soundBtn').classList.toggle('on', FX.enabled());
}
function theme() {
  const t = THEMES[S.board] || THEMES.walnut; document.documentElement.style.setProperty('--l', t[0]); document.documentElement.style.setProperty('--d', t[1]);
}
function setMode(m) {
  if (m === S.mode && m !== 'online') { sync2(); return; }
  if (m !== 'online') leaveRoom();
  S.mode = m; store.set('aq-chess-mode', m);
  if (m === 'online') { sync2(); setNet(); if (!S.room) { S.me = 'w'; S.flipped = false; resetBoard(); banner('أنشئ قعدة أو ادخل بكود'); } return; }
  newRound(); setNet(); sync2();
}

function init() {
  build(); theme(); labels();
  const sw = $('boardSw');
  Object.entries(THEMES).forEach(([k, t]) => {
    const b = document.createElement('button'); b.className = 'sw'; b.dataset.b = k; b.title = t[2];
    b.style.background = `linear-gradient(135deg,${t[0]} 50%,${t[1]} 50%)`; b.onclick = () => { S.board = k; store.set('aq-chess-board', k); theme(); sync2(); FX.play('click'); };
    sw.appendChild(b);
  });
  document.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => { FX.play('click'); setMode(b.dataset.mode); });
  document.querySelectorAll('[data-lvl]').forEach(b => b.onclick = () => { S.lvl = +b.dataset.lvl; store.set('aq-chess-lvl', S.lvl); sync2(); cards(); FX.play('click'); });
  document.querySelectorAll('[data-col]').forEach(b => b.onclick = () => { S.col = b.dataset.col; store.set('aq-chess-col', S.col); sync2(); newRound(); closeMenu(); });
  document.querySelectorAll('[data-pc]').forEach(b => b.onclick = () => { S.pieces = b.dataset.pc; store.set('aq-chess-pieces', S.pieces); repaintPieces(); cards(); sync2(); FX.play('click'); });
  document.querySelectorAll('[data-close]').forEach(b => b.onclick = closeMenu);
  menu.addEventListener('pointerdown', (e) => { if (e.target === menu) closeMenu(); });
  $('menuBtn').onclick = openMenu; $('bMenu').onclick = openMenu;
  $('soundBtn').onclick = () => { FX.toggle(); sync2(); };
  $('nameBtn').onclick = () => { const n = prompt('اسمك على القهوة', S.name); if (n && n.trim()) { S.name = n.trim().slice(0, 16); store.set('ahwa-name', S.name); cards(); } };
  $('bNew').onclick = () => { if (S.mode === 'online' && !S.host) return banner('صاحب القعدة هو اللي يبدأ جولة جديدة'); newRound(); };
  $('endNew').onclick = () => { $('end').classList.remove('show'); newRound(); };
  $('endClose').onclick = () => $('end').classList.remove('show');
  $('bFlip').onclick = () => { S.flipped = !S.flipped; labels(); Object.keys(pcEls).forEach(n => place(pcEls[n], n)); cards(); FX.play('slide'); };
  $('bUndo').onclick = () => {
    if (S.over || S.mode === 'online' || S.thinking) return banner(S.mode === 'online' ? 'التراجع مش متاح أونلاين' : '');
    const n = S.mode === 'cpu' ? 2 : 1; for (let i = 0; i < n; i++) if (chess.history().length) { chess.undo(); S.moves.pop(); }
    S.last = null; S.sel = null; S.legal = []; repaintPieces(); refresh(); FX.play('slide');
  };
  $('bRes').onclick = () => {
    if (S.over) return;
    if (!confirm('تستسلم؟')) return;
    if (S.mode === 'online' && S.ref) S.ref.child('game').update({ over: { resigned: S.me } });
    finish({ win: S.mode === 'local' ? (chess.turn() === 'w' ? 'b' : 'w') : oppColor(), why: 'استسلام' });
  };
  $('mkRoom').onclick = mkRoom; $('joinBtn').onclick = () => joinRoom($('joinCode').value);
  $('shareRoom').onclick = async () => {
    if (!S.room) return onInfo('اعمل قعدة الأول');
    const url = location.origin + location.pathname + '?room=' + S.room;
    try { if (navigator.share) await navigator.share({ title: 'شطرنج ع القهوة', text: 'تعالى نلعب شطرنج. كود القعدة ' + S.room, url }); else { await navigator.clipboard.writeText(url); onInfo('تم نسخ الرابط'); } } catch (e) { onInfo(url); }
  };
  const q = new URLSearchParams(location.search).get('room');
  if (S.mode === 'online') S.mode = 'cpu';
  if (q) { S.mode = 'online'; $('joinCode').value = q.toUpperCase(); resetBoard(); setNet(); openMenu(); joinRoom(q); }
  else { newRound(); setNet(); }
  refresh();
  window.__chess = { chess, S, commit, pcEls };
}
init();
