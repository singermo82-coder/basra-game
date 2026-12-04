/* Tawla (backgammon) rules engine. White moves 23 -> 0 (home 0..5), black moves 0 -> 23 (home 18..23). */
(function () {
  'use strict';
  function init() {
    var b = []; for (var i = 0; i < 24; i++) b.push(0);
    b[23] = 2; b[12] = 5; b[7] = 3; b[5] = 5; b[0] = -2; b[11] = -5; b[16] = -3; b[18] = -5;
    return { b: b, bar: { w: 0, b: 0 }, off: { w: 0, b: 0 }, turn: 'w', dice: null, left: [], v: 0, over: null, last: null, gen: 0 };
  }
  function clone(s) { return { b: s.b.slice(), bar: { w: s.bar.w, b: s.bar.b }, off: { w: s.off.w, b: s.off.b }, turn: s.turn, dice: s.dice, left: s.left.slice(), v: s.v, over: s.over, last: s.last, gen: s.gen }; }
  function norm(s) { s.b = Array.prototype.slice.call(s.b); s.left = s.left ? Array.prototype.slice.call(s.left) : []; if (!s.bar) s.bar = { w: 0, b: 0 }; if (!s.off) s.off = { w: 0, b: 0 }; return s; }
  var dir = function (p) { return p === 'w' ? -1 : 1; };
  var owns = function (s, p, i) { return p === 'w' ? s.b[i] > 0 : s.b[i] < 0; };
  var blocked = function (s, p, i) { return p === 'w' ? s.b[i] < -1 : s.b[i] > 1; };
  function allHome(s, p) {
    if (s.bar[p]) return false;
    for (var i = 0; i < 24; i++) if (owns(s, p, i) && (p === 'w' ? i > 5 : i < 18)) return false;
    return true;
  }
  function movesFor(s, p, d) {
    var out = [];
    if (s.bar[p]) { var to = p === 'w' ? 24 - d : d - 1; if (!blocked(s, p, to)) out.push({ from: 'bar', to: to, d: d }); return out; }
    var home = allHome(s, p);
    for (var i = 0; i < 24; i++) {
      if (!owns(s, p, i)) continue;
      var t = i + dir(p) * d;
      if (t >= 0 && t < 24) { if (!blocked(s, p, t)) out.push({ from: i, to: t, d: d }); }
      else if (home) {
        var need = p === 'w' ? i + 1 : 24 - i;
        if (d === need) out.push({ from: i, to: 'off', d: d });
        else if (d > need) {
          var far = false;
          for (var j = 0; j < 24; j++) if (owns(s, p, j) && (p === 'w' ? j > i : j < i)) { far = true; break; }
          if (!far) out.push({ from: i, to: 'off', d: d });
        }
      }
    }
    return out;
  }
  function applyMove(s, p, m) {
    var n = clone(s), hit = false, o = p === 'w' ? 'b' : 'w';
    if (m.from === 'bar') n.bar[p]--; else n.b[m.from] += (p === 'w' ? -1 : 1);
    if (m.to === 'off') n.off[p]++;
    else {
      var v = n.b[m.to];
      if ((p === 'w' && v === -1) || (p === 'b' && v === 1)) { n.b[m.to] = 0; n.bar[o]++; hit = true; }
      n.b[m.to] += (p === 'w' ? 1 : -1);
    }
    n.left.splice(n.left.indexOf(m.d), 1);
    n.last = { from: m.from, to: m.to, hit: hit, p: p };
    n.v++;
    if (n.off[p] === 15) { n.over = { win: p }; n.left = []; }
    return n;
  }
  function key(s) { return s.b.join(',') + '|' + s.bar.w + s.bar.b + '|' + s.off.w + s.off.b + '|' + s.left.slice().sort().join(''); }
  function allMoves(s, p) {
    var out = [], ds = []; s.left.forEach(function (d) { if (ds.indexOf(d) < 0) ds.push(d); });
    ds.forEach(function (d) { movesFor(s, p, d).forEach(function (m) { out.push(m); }); });
    return out;
  }
  /* longest sequence length reachable from s (memoised) */
  function depth(s, p, memo) {
    var k = key(s); if (memo[k] !== undefined) return memo[k];
    var ms = allMoves(s, p), best = 0;
    for (var i = 0; i < ms.length; i++) { var d = 1 + depth(applyMove(s, p, ms[i]), p, memo); if (d > best) best = d; if (best === s.left.length) break; }
    memo[k] = best; return best;
  }
  /* legal single moves honouring "use as many dice as possible, and the larger die if only one can be used" */
  function legal(s, p) {
    if (!s.left || !s.left.length || s.over) return [];
    var memo = {}, ms = allMoves(s, p); if (!ms.length) return [];
    var best = 0, lens = ms.map(function (m) { var l = 1 + depth(applyMove(s, p, m), p, memo); if (l > best) best = l; return l; });
    var res = ms.filter(function (m, i) { return lens[i] === best; });
    if (best === 1 && s.dice && s.dice[0] !== s.dice[1] && s.left.length === 2) {
      var mx = Math.max(s.dice[0], s.dice[1]);
      var big = res.filter(function (m) { return m.d === mx; });
      if (big.length) res = big;
    }
    return res;
  }
  function pip(s, p) {
    var t = s.bar[p] * 25;
    for (var i = 0; i < 24; i++) if (owns(s, p, i)) t += Math.abs(s.b[i]) * (p === 'w' ? i + 1 : 24 - i);
    return t;
  }
  function evalFor(s, p) {
    var o = p === 'w' ? 'b' : 'w', sc = (pip(s, o) - pip(s, p)) * 1.0;
    sc += s.off[p] * 12 - s.off[o] * 12 + s.bar[o] * 14 - s.bar[p] * 18;
    var run = 0, bestRun = 0;
    for (var i = 0; i < 24; i++) {
      var c = owns(s, p, i) ? Math.abs(s.b[i]) : 0;
      if (c >= 2) { sc += 5; run++; if (run > bestRun) bestRun = run; } else run = 0;
      if (c === 1) { var near = false; for (var j = 0; j < 24; j++) { if (owns(s, o, j) && (p === 'w' ? j < i : j > i) && Math.abs(i - j) <= 12) { near = true; break; } } sc -= near ? 9 : 2; }
      if (c > 4) sc -= (c - 4) * 2;
    }
    return sc + bestRun * 4;
  }
  /* AI: best full-turn move sequence for player p from state s (dice already rolled) */
  function bestTurn(s, p, easy) {
    var results = {}, memo = {}, maxUsed = 0;
    function dfs(st, path) {
      var ms = allMoves(st, p);
      if (!ms.length || !st.left.length) { var k = key(st) + '#' + (path.length ? path[0].d : ''); if (path.length > maxUsed) maxUsed = path.length; if (!results[k] || results[k].path.length < path.length) results[k] = { st: st, path: path }; return; }
      var seen = {};
      ms.forEach(function (m) { var n = applyMove(st, p, m), k2 = key(n) + m.from + m.to + m.d; if (seen[k2]) return; seen[k2] = 1; dfs(n, path.concat([m])); });
    }
    dfs(s, []);
    var arr = Object.keys(results).map(function (k) { return results[k]; }).filter(function (r) { return r.path.length === maxUsed; });
    if (maxUsed === 1 && s.dice && s.dice[0] !== s.dice[1]) { var mx = Math.max(s.dice[0], s.dice[1]); var bg = arr.filter(function (r) { return r.path[0].d === mx; }); if (bg.length) arr = bg; }
    if (!arr.length) return [];
    if (easy && Math.random() < 0.45) return arr[Math.floor(Math.random() * arr.length)].path;
    var best = null, bv = -1e9;
    arr.forEach(function (r) { var v = evalFor(r.st, p) + Math.random() * (easy ? 8 : 1.5); if (v > bv) { bv = v; best = r; } });
    return best.path;
  }
  window.TW = { init: init, clone: clone, norm: norm, legal: legal, movesFor: movesFor, applyMove: applyMove, allMoves: allMoves, bestTurn: bestTurn, pip: pip, owns: owns };
})();
