/* ع القهوة — public lobby for online rooms (shared by every online game).
   Open rooms are listed per game; the host's page keeps its room "alive" with a
   heartbeat, and the server hides rooms that are full or silent for 75 seconds.
   Room data itself still lives in the locked per-game tables (aq-rooms.js). */
(function () {
  'use strict';
  var URL_ = 'https://fmqseuzljkuzpwawmdud.supabase.co/rest/v1/rpc/';
  var SB_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZtcXNldXpsamt1enB3YXdtZHVkIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTU2MDg0MjMsImV4cCI6MjExMTE4NDQyM30.WdBy-yc_VCteR6-qaimY9wj3aaJipNwz1hcWNj9NO_o';
  function rpc(fn, body) {
    return fetch(URL_ + fn, { method: 'POST', cache: 'no-store', headers: { apikey: SB_KEY, Authorization: 'Bearer ' + SB_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
  }
  var css = document.createElement('style');
  css.textContent = '.lbx h4{margin:12px 0 6px;color:#ffd98f;font-size:14px}.lbx .row{display:flex;gap:8px;align-items:center;margin:6px 0}.lbx label{font-size:13px;color:#e8dcc0;flex:0 0 auto;min-width:96px}.lbx select{flex:1}' +
    '.lbx .chk{display:flex;gap:8px;align-items:center;font-size:13.5px;margin:6px 0;color:#f0e2c2}.lbx .chk input{width:22px;min-height:22px;height:22px;flex:0 0 auto;padding:0;accent-color:#2e9f4a}' +
    '.lbx .rooms{display:flex;flex-direction:column;gap:6px;max-height:190px;overflow:auto}.lbx .rm{display:grid;grid-template-columns:1fr auto;gap:8px;align-items:center;padding:8px 10px;border:1px solid rgba(244,197,111,.35);border-radius:12px;background:rgba(0,0,0,.25)}' +
    '.lbx .rm b{display:block;font-size:14px;color:#fff0d2}.lbx .rm small{display:block;font-size:12px;color:#d6c9a8;margin-top:2px}.lbx .rm button{min-height:40px;background:linear-gradient(180deg,#3fbf5c,#1d7a35);border-color:#8be3a1;color:#fff;font-weight:900;padding:6px 16px}' +
    '.lbx .empty{font-size:13px;color:#d6c9a8;text-align:center;padding:10px;border:1px dashed rgba(244,197,111,.3);border-radius:12px}.lbx .hd{display:flex;justify-content:space-between;align-items:center}.lbx .hd button{min-height:32px;padding:2px 10px;font-size:12px}';
  document.head.appendChild(css);

  var A = { game: null, spec: null, onJoin: null, box: null, listEl: null, timer: null, hb: null, cur: null };
  function $(id) { return document.getElementById(id); }
  function optLabel(o) {
    var out = [];
    (A.spec.options || []).forEach(function (s) { var v = o && o[s.k]; if (v == null) return; var c = s.choices.filter(function (x) { return String(x[0]) === String(v); })[0]; if (c) out.push(s.short ? s.short.replace('%', c[1]) : c[1]); });
    if (o && o.auto === 0) out.push('بدء يدوي');
    return out.join(' · ');
  }
  function paint(rooms) {
    var el = A.listEl; if (!el) return; el.innerHTML = '';
    if (!rooms.length) { var e = document.createElement('div'); e.className = 'empty'; e.textContent = 'مفيش غرف مفتوحة دلوقتي. اعمل غرفتك واستنى اللاعبين.'; el.appendChild(e); return; }
    rooms.forEach(function (r) {
      var d = document.createElement('div'); d.className = 'rm';
      var t = document.createElement('div'); var b = document.createElement('b'); b.textContent = 'قعدة ' + (r.host || 'لاعب'); var s = document.createElement('small');
      s.textContent = r.filled + ' من ' + r.seats + ' لاعبين' + (optLabel(r.opts) ? ' · ' + optLabel(r.opts) : '');
      t.appendChild(b); t.appendChild(s);
      var bt = document.createElement('button'); bt.textContent = 'انضم'; bt.setAttribute('data-code', r.code);
      bt.onclick = function () { if (A.onJoin) A.onJoin(r.code); };
      d.appendChild(t); d.appendChild(bt); el.appendChild(d);
    });
  }
  function refresh() {
    if (!A.game) return;
    var box = A.box; if (box && box.offsetParent === null) return;
    rpc('lobby_list', { p_game: A.game }).then(function (rs) { if (Array.isArray(rs)) paint(rs); }).catch(function () {});
  }
  A.refresh = refresh;
  /* cfg: {game, box (element holding the online form), seatsEl (select), onJoin(code), options:[{k,label,short,def,choices:[[v,label]]}], autoStart:true} */
  A.mount = function (cfg) {
    A.game = cfg.game; A.spec = cfg; A.onJoin = cfg.onJoin; A.box = cfg.box;
    var wrap = document.createElement('div'); wrap.className = 'lbx';
    var h = '<div class="hd"><h4>🟢 الغرف المفتوحة</h4><button type="button" id="lbRef">تحديث</button></div><div class="rooms" id="lbList"></div><h4>➕ اعمل غرفتك</h4>';
    (cfg.options || []).forEach(function (o) {
      h += '<div class="row"><label for="lbo_' + o.k + '">' + o.label + '</label><select id="lbo_' + o.k + '">' + o.choices.map(function (c) { return '<option value="' + c[0] + '"' + (String(c[0]) === String(o.def) ? ' selected' : '') + '>' + c[1] + '</option>'; }).join('') + '</select></div>';
    });
    h += '<label class="chk"><input type="checkbox" id="lbPub" checked> غرفة عامة (تظهر للكل في القائمة)</label><label class="chk"><input type="checkbox" id="lbAuto" checked> تبدأ لوحدها لما تكتمل</label>';
    wrap.innerHTML = h;
    var first = cfg.seatsEl ? cfg.seatsEl.parentNode : cfg.box.firstChild;
    cfg.box.insertBefore(wrap, cfg.seatsEl ? cfg.seatsEl.parentNode : cfg.box.firstChild);
    var title = cfg.box.querySelector('h4'); if (title && title.textContent.indexOf('قعدة') === 0) title.textContent = '🔑 دخول بالكود';
    A.listEl = $('lbList'); $('lbRef').onclick = refresh;
    paint([]);
    clearInterval(A.timer); A.timer = setInterval(refresh, 3000);
    document.addEventListener('click', function () { setTimeout(refresh, 60); }, true);
    setTimeout(refresh, 100);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) refresh(); });
  };
  /* settings the host picked for a new room */
  A.read = function () {
    var o = {}; (A.spec.options || []).forEach(function (s) { var e = $('lbo_' + s.k); if (e) o[s.k] = isNaN(+e.value) ? e.value : +e.value; });
    var auto = $('lbAuto'); o.auto = auto && !auto.checked ? 0 : 1;
    var pub = $('lbPub'); return { opts: o, pub: !pub || pub.checked };
  };
  /* host page calls this whenever the waiting room changes */
  A.sync = function (code, info) {
    A.cur = { code: code, info: info };
    var send = function () {
      var c = A.cur; if (!c) return;
      rpc('lobby_pub', { p_game: A.game, p_code: c.code, p_host: c.info.host, p_seats: c.info.seats, p_filled: c.info.filled, p_opts: c.info.opts || {} }).catch(function () {});
    };
    clearInterval(A.hb); send(); A.hb = setInterval(send, 25000);
  };
  A.stop = function () {
    clearInterval(A.hb); A.hb = null;
    var c = A.cur; A.cur = null;
    if (c) rpc('lobby_del', { p_game: A.game, p_code: c.code }).catch(function () {});
  };
  window.AQLobby = A;
})();
