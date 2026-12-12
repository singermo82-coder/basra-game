/* عرب رش — تحدي اليوم + سلسلة ٧ أيام.

   كل يوم بيتولّد تحدي واحد من تاريخ اليوم نفسه (بتوقيت القاهرة)، فالكل بيلعب
   نفس السباق في نفس اليوم، وبيتغيّر لوحده أول ما الساعة تعدّي ١٢ بالليل.
   المكافأة بتتّدفع من نفس طريق السيرفر اللي بيدفع السباق العادي: earn_race
   بمعرّف ثابت لليوم (dl-YYYYMMDD)، والسيرفر بيرفض يدفع نفس المعرّف مرتين،
   فأول فوز في اليوم بس هو اللي بيدفع. السلسلة بتتسجّل في racing_daily على
   السيرفر بكود الحساب، ولو الدالة لسه مش متضافة بترجع لنسخة محلية.

   الملف ده مابيلمسش أي حاجة في game.js غير اللي بيتنادى من الهوكس:
   DAILY.init / DAILY.raceStart / DAILY.bump / DAILY.finish / DAILY.raceEnd. */
(function () {
  'use strict';
  var SB = 'https://fmqseuzljkuzpwawmdud.supabase.co/rest/v1/rpc/';
  /* نفس المفتاح العام اللي الصفحة بتشيله أصلاً في earn.js، مش سر */
  var KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZtcXNldXpsamt1enB3YXdtZHVkIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTU2MDg0MjMsImV4cCI6MjExMTE4NDQyM30.WdBy-yc_VCteR6-qaimY9wj3aaJipNwz1hcWNj9NO_o';
  var LS = 'ar-daily-v1';
  var TZ = 'Africa/Cairo';
  var SERVER_MAX = { coins: 300, gems: 2 };   /* the server clamps one earn_race to this */

  /* سلّم الأيام: اليوم السابع هو أكبر مكافأة. كله جوه حدود السيرفر */
  var LADDER = [
    { c: 100, g: 1 }, { c: 130, g: 1 }, { c: 160, g: 1 }, { c: 190, g: 1 },
    { c: 220, g: 2 }, { c: 260, g: 2 }, { c: 300, g: 2 }
  ];
  var COUNTRY = [['egypt', 'مصر'], ['saudi', 'السعودية'], ['uae', 'الإمارات'], ['qatar', 'قطر'],
    ['kuwait', 'الكويت'], ['morocco', 'المغرب'], ['jordan', 'الأردن'], ['lebanon', 'لبنان'], ['palestine', 'فلسطين']];
  var CARN = ['الأحمر', 'الأصفر', 'الأخضر', 'البنفسجي', 'الأزرق', 'الأبيض'];
  var DIFFN = ['سهل', 'صعب', 'صعب جدا'];

  /* ---------------------------------------------------------------- وقت --- */
  function dayKey(d) {
    d = d || new Date();
    try {
      return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
    } catch (e) {
      var t = new Date(d.getTime() + 7200e3);   /* القاهرة +٢ لو المتصفح مالوش قاعدة منطقة */
      return t.toISOString().slice(0, 10);
    }
  }
  function shiftDay(day, k) {
    var t = new Date(day + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + k); return t.toISOString().slice(0, 10);
  }
  function untilMidnight() {
    var now = Date.now(), day = dayKey();
    /* جرّب الساعة اللي جاية كام ساعة لغاية ما اليوم يتغيّر، ساعة بساعة */
    for (var h = 1; h <= 26; h++) if (dayKey(new Date(now + h * 3600e3)) !== day) {
      var lo = now + (h - 1) * 3600e3, hi = now + h * 3600e3;
      for (var i = 0; i < 20; i++) { var m = (lo + hi) / 2; if (dayKey(new Date(m)) !== day) hi = m; else lo = m; }
      return Math.max(0, hi - now);
    }
    return 0;
  }

  /* ------------------------------------------------------------- العشوائية -- */
  function hash(s) { var h = 2166136261 >>> 0; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return h >>> 0; }
  function rng(a) {
    return function () {
      a = (a + 0x6D2B79F5) | 0; var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* خطة اليوم: كل حاجة بتتسحب من بذرة التاريخ، فالنتيجة واحدة عند كل الناس */
  function plan(day) {
    var r = rng(hash('ar-daily:' + day));
    var ci = Math.floor(r() * COUNTRY.length), diff = r() < 0.25 ? 0 : (r() < 0.72 ? 1 : 2);
    var car = Math.floor(r() * 6), laps = r() < 0.45 ? 2 : 3, cops = r() < 0.62 ? 1 + Math.floor(r() * 3) : 0, noN = r() < 0.35;
    var ctry = COUNTRY[ci];
    var conds = [];
    conds.push({ k: 'road', t: 'طريق ' + ctry[1] });
    conds.push({ k: 'diff', t: 'مستوى ' + DIFFN[diff] });
    if (cops) conds.push({ k: 'cops', t: cops >= 3 ? 'شرطة من أول لفة · مطاردة' : cops === 2 ? 'شرطة بعد شوية' : 'شرطة خفيفة' });
    if (noN) conds.push({ k: 'nonitro', t: 'ممنوع النيترو' });
    conds.push({ k: 'car', t: 'عربية واحدة للكل · ' + CARN[car] });
    conds.push({ k: 'laps', t: laps + ' لفّات' });
    return { day: day, country: ctry[0], countryName: ctry[1], diff: diff, car: car, laps: laps, cops: cops, noNitro: noN, conds: conds };
  }

  /* ------------------------------------------------------------ الحالة ---- */
  function load() {
    var o = {};
    try { o = JSON.parse(localStorage.getItem(LS) || '{}') || {}; } catch (e) { o = {}; }
    return { last: o.last || null, streak: o.streak | 0, days: o.days || {}, srv: o.srv === 1 };
  }
  function save(st) { try { localStorage.setItem(LS, JSON.stringify(st)); } catch (e) { } }
  var ST = load();
  var ACTIVE = null;      /* الخطة اللي السباق شغال عليها دلوقتي */

  function doneToday(day) { return !!ST.days[day]; }
  function streakNow(day) {
    var d = day, n = 0, guard = 0;
    if (!ST.days[d]) d = shiftDay(day, -1);       /* النهاردة لسه ما خلصش: السلسلة لسه حية من إمبارح */
    while (ST.days[d] && guard++ < 400) { n++; d = shiftDay(d, -1); }
    return n;
  }
  function ladderIndex(day) {
    var n = doneToday(day) ? streakNow(day) - 1 : streakNow(day);
    return Math.max(0, Math.min(6, n));
  }
  function bestStreak() { var n = 0, k; for (k in ST.days) { var s = streakNow(k); if (s > n) n = s; } return n; }

  /* درجات الهدف: ١ خلّص السباق · ٢ فوز · ٣ فوز من غير تصادم */
  var TIER = [{ f: 0, g: 0, t: '' }, { f: 0.4, g: 0, t: 'أكملت السباق' }, { f: 0.8, g: 1, t: 'فزت بالسباق' }, { f: 1, g: 1, t: 'فوز من غير تصادم' }];
  function tierOf(o) {
    if (o.busted || !o.finished) return 0;
    if (o.place === 1) return o.hits ? 2 : 3;
    return 1;
  }

  /* ----------------------------------------------------------- السيرفر ---- */
  function code() { try { var s = window.EARN && EARN.state ? EARN.state() : null; return s && s.code ? String(s.code).toUpperCase() : null; } catch (e) { return null; } }
  function rpc(body) {
    return fetch(SB + 'racing_daily', {
      method: 'POST', cache: 'no-store',
      headers: { apikey: KEY, Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    }).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
  }
  function sync() {          /* اقرا السلسلة من السيرفر: هو الحقيقة لو موجود */
    var c = code(); if (!c) return Promise.resolve(null);
    return rpc({ p_code: c, p_day: null }).then(function (r) {
      if (r && r.ok) {
        ST.srv = 1;
        if (r.streak > streakNow(dayKey())) ST.streak = r.streak;
        if (r.done && !ST.days[r.day]) { ST.days[r.day] = 1; ST.last = r.day; }   /* السيرفر دفع النهاردة قبل كده */
        save(ST);
      }
      return r;
    }).catch(function () { return null; });
  }
  function markDone(day) {   /* عدّي اليوم على السيرفر مرة واحدة */
    var c = code(); if (!c) return Promise.resolve(null);
    return rpc({ p_code: c, p_day: day }).then(function (r) {
      if (r && r.ok) { ST.srv = 1; if (r.streak > ST.streak) ST.streak = r.streak; save(ST); }
      return r;
    }).catch(function () { return null; });
  }

  /* ------------------------------------------------------------- الدفع ---- */
  /* كل مكافأة تحدي اليوم بتروح من earn_race بمعرّف اليوم: نفس طريق السباق
     العادي، والسيرفر بيرفض يدفع نفس المعرّف مرتين فمحاولة تانية بتدفع صفر. */
  function pay(o) {
    var day = ACTIVE ? ACTIVE.day : dayKey();
    var idx = ladderIndex(day), pot = LADDER[idx], tier = tierOf(o);
    var out = { day: day, tier: tier, pos: idx + 1, pot: pot, coins: 0, gems: 0, already: doneToday(day), streak: streakNow(day), fresh: false };
    if (!tier) return out;
    if (doneToday(day)) return out;
    var coins = Math.min(SERVER_MAX.coins, Math.round(pot.c * TIER[tier].f / 10) * 10);
    var gems = Math.min(SERVER_MAX.gems, Math.round(pot.g * TIER[tier].g));
    out.coins = coins; out.gems = gems; out.fresh = true; out.paid = null;
    /* the day is NOT marked here any more: a payout the server never confirmed used to close the day anyway, so a
       player whose connection dropped lost the reward with no way to try again. The card stays open until the answer
       comes back, and the server's own id (dl-YYYYMMDD) makes a second attempt pay once. */
    var raceP = null;
    if (o.earn && o.earn.race) { try { raceP = Promise.resolve(o.earn.race('dl-' + day.replace(/-/g, ''), o.place, coins, gems)); } catch (e) { raceP = null; } }
    out.p = Promise.resolve(raceP).catch(function () { return { ok: false, err: 'offline' }; }).then(function (ans) {
      var ok = !!(ans && (ans.ok || ans.dup));
      out.paid = ok; out.err = (ans && ans.err) || null;
      if (ok) {
        ST.days[day] = tier; ST.last = day; out.streak = streakNow(day); ST.streak = out.streak; save(ST);
        markDone(day).then(function () { paintCard(); });
      } else { out.streak = streakNow(day); paintCard(); }
      refresh(out);
      return out;
    });
    return out;
  }

  /* ---------------------------------------------------------------- شكل --- */
  var CSS = ''
    + '#menu .lcol button#dailyCard{background:linear-gradient(180deg,rgba(30,70,42,.95),rgba(12,32,20,.97));border:1px solid rgba(120,240,170,.55);box-shadow:0 0 12px rgba(60,220,120,.22)}'
    + '#menu .lcol button#dailyCard b{font-weight:900;color:#eafff0}'
    + '#menu .lcol button#dailyCard i{font-style:normal;font-weight:800;font-size:calc(var(--u)*1.2);color:#b8f5cd}'
    + '#menu .lcol button#dailyCard span{min-width:0;overflow:hidden;white-space:nowrap}'
    + '#menu .lcol button#dailyCard .dd{flex:none;display:flex;gap:2px;align-items:center;direction:ltr}'
    + '#menu .lcol button#dailyCard .dd i{width:calc(var(--u)*.4);height:calc(var(--u)*1.35);border-radius:2px;background:rgba(255,255,255,.16);box-shadow:inset 0 0 0 1px rgba(255,255,255,.12)}'
    + '#menu .lcol button#dailyCard .dd i.on{background:linear-gradient(180deg,#9dffc2,#25b862);box-shadow:0 0 6px rgba(80,255,150,.6)}'
    + '#menu .lcol button#dailyCard .dd i.now{background:linear-gradient(180deg,#ffe9a8,#ffb020);box-shadow:0 0 7px rgba(255,190,60,.7)}'
    + '#menu .lcol button#dailyCard.done{border-color:rgba(255,214,120,.5);background:linear-gradient(180deg,rgba(46,44,26,.95),rgba(20,19,12,.97));box-shadow:none}'
    + '#menu .lcol button#dailyCard.done b{color:#ffe9b8}'
    + '#dlyArt{position:absolute;left:50%;transform:translateX(-50%);top:741px;width:1000px;text-align:center;font:900 26px/1.1 Cairo,sans-serif;color:#8dffb8;direction:rtl;pointer-events:none;text-shadow:0 2px 6px rgba(0,0,0,.8)}'
    + '#dlyArt b{color:#ffd27a}'
    + '#dlyArt span{font-size:14px;color:#e6f7ea;opacity:.9}'
    + '#dly{position:fixed;inset:0;z-index:60;display:none;align-items:center;justify-content:center;background:rgba(4,3,6,.82);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);direction:rtl;font-family:Cairo,sans-serif;padding:14px}'
    + '#dly.on{display:flex}'
    + '#dly .card{position:relative;width:min(430px,94vw);max-height:90vh;overflow:auto;-webkit-overflow-scrolling:touch;border-radius:20px;padding:16px 16px 10px;background:linear-gradient(180deg,rgba(26,22,14,.98),rgba(10,9,8,.99));border:1px solid rgba(255,196,90,.45);box-shadow:0 18px 60px rgba(0,0,0,.7)}'
    + '#dly h3{margin:0 0 2px;padding:0 48px;font-size:21px;font-weight:900;color:#ffd98a;text-align:center}'
    + '#dly .sub{text-align:center;font-size:12px;color:#c8b79a;margin-bottom:12px}'
    + '#dly .chips{display:flex;flex-wrap:wrap;gap:6px;justify-content:center;margin-bottom:12px}'
    + '#dly .chips span{font-size:12px;font-weight:700;color:#f0e4cd;background:rgba(255,255,255,.07);border:1px solid rgba(255,210,130,.28);border-radius:999px;padding:5px 10px}'
    + '#dly .obj{display:flex;flex-direction:column;gap:6px;margin-bottom:12px}'
    + '#dly .obj div{display:flex;justify-content:space-between;align-items:center;gap:10px;font-size:13px;color:#efe4d0;background:rgba(255,255,255,.05);border-radius:10px;padding:7px 10px}'
    + '#dly .obj b{color:#ffd27a;font-weight:800;white-space:nowrap}'
    + '#dly .lad{display:grid;grid-template-columns:repeat(7,1fr);gap:4px;margin:2px 0 10px}'
    + '#dly .lad i{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;height:50px;border-radius:10px;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.09);font-style:normal;font-size:10px;color:#bfae92}'
    + '#dly .lad i b{font-size:12px;color:#f2e6d2}'
    + '#dly .lad i.done{background:linear-gradient(180deg,rgba(60,180,110,.35),rgba(20,60,36,.5));border-color:rgba(110,240,170,.55);color:#c9ffdd}'
    + '#dly .lad i.now{background:linear-gradient(180deg,rgba(255,196,90,.28),rgba(120,70,10,.4));border-color:rgba(255,214,120,.8);color:#ffe9b8}'
    + '#dly .st{display:flex;align-items:center;justify-content:center;gap:8px;font-size:13px;color:#ffd98a;margin-bottom:12px}'
    + '#dly button{width:100%;min-height:48px;border-radius:14px;font:900 17px/1 Cairo,sans-serif;cursor:pointer;border:0}'
    + '#dly .go2{background:linear-gradient(180deg,#ffd45a,#ff8a1a);color:#3a1200;box-shadow:0 8px 22px rgba(255,140,30,.45)}'
    + '#dly .go2[disabled]{filter:grayscale(.7) brightness(.7);box-shadow:none}'
    + '#dly .foot{display:flex;gap:8px;margin-top:8px}'
    + '#dly .foot button{flex:1 1 0;width:auto;min-width:0;min-height:44px;position:static;top:auto;right:auto;left:auto;margin:0;padding:0 8px;display:block;border-radius:14px;font:800 14px/1.2 Cairo,sans-serif;cursor:pointer;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.09);color:#f0e6d4}'
    + '#dly .foot button.chl{background:rgba(255,210,130,.13);border-color:rgba(255,210,130,.4);color:#ffd98a}'
    + '#dly .note{margin-top:8px;text-align:center;font-size:11px;color:#a99a82}'
    + '#dly .x{position:absolute;left:10px;top:10px;width:38px;height:38px;min-height:38px;border-radius:50%;background:rgba(0,0,0,.5);color:#ffd27a;font:900 18px/1 Cairo,sans-serif;border:1px solid rgba(255,210,130,.3);cursor:pointer}'
    + '#dlyChip{position:absolute;left:50%;transform:translateX(-50%);top:calc(var(--sat) + 8px);z-index:6;display:none;align-items:center;gap:7px;padding:6px 12px;border-radius:999px;'
    + 'background:rgba(8,24,14,.82);border:1px solid rgba(120,240,170,.5);box-shadow:0 0 14px rgba(40,200,110,.3);color:#d6ffe6;font:800 12px/1 Cairo,sans-serif;direction:rtl;pointer-events:none}'
    + '#dlyChip.on{display:flex}'
    + '#dlyChip b{color:#7dffb0;font-weight:900}';
  function css() { if (document.getElementById('dlyCss')) return; var s = document.createElement('style'); s.id = 'dlyCss'; s.textContent = CSS; document.head.appendChild(s); }

  function gw(n) { return n === 1 ? 'جوهرة' : 'جواهر'; }
  function arNum(n) { return String(n).replace(/[0-9]/g, function (d) { return '٠١٢٣٤٥٦٧٨٩'[+d]; }); }
  function dots(day) {
    var idx = ladderIndex(day), done = doneToday(day), n = streakNow(day), out = '';
    for (var i = 0; i < 7; i++) {
      var c = i < n ? 'on' : '';
      if (!done && i === idx) c = 'now';
      if (done && i === idx) c = 'on';
      out += '<i class="' + c + '"></i>';
    }
    return out;
  }

  function paintCard() {
    css();
    var el = document.getElementById('dailyCard'); if (!el) return;
    var day = dayKey(), done = doneToday(day), idx = ladderIndex(day), pot = LADDER[idx];
    el.classList.toggle('done', done);
    var sub = document.getElementById('dailySub');
    if (sub) sub.textContent = done ? '✓' : (arNum(idx + 1) + '/٧');
    var d = document.getElementById('dailyDots'); if (d) d.innerHTML = dots(day);
  }

  function left() {
    var ms = untilMidnight(), h = Math.floor(ms / 3600e3), m = Math.round((ms % 3600e3) / 60e3);
    if (m === 60) { h++; m = 0; }
    return arNum(h) + ' س ' + arNum(m) + ' د';
  }

  function open() {
    css();
    var day = dayKey(), p = plan(day), done = doneToday(day), idx = ladderIndex(day), n = streakNow(day), pot = LADDER[idx];
    var el = document.getElementById('dly');
    if (!el) { el = document.createElement('div'); el.id = 'dly'; document.body.appendChild(el); }
    var lad = '';
    for (var i = 0; i < 7; i++) {
      var cls = (i < n ? 'done' : '') + (i === idx ? (done ? ' done' : ' now') : '');
      lad += '<i class="' + cls + '"><b>' + arNum(i + 1) + '</b>' + arNum(LADDER[i].c) + (LADDER[i].g ? '<span>' + arNum(LADDER[i].g) + ' ج</span>' : '') + '</i>';
    }
    el.innerHTML = '<div class="card"><button class="x" id="dlyX" aria-label="رجوع">✕</button>'
      + '<h3>تحدي اليوم</h3><div class="sub">' + day + ' · ' + p.countryName + ' · بيتجدد بعد ' + left() + '</div>'
      + '<div class="chips">' + p.conds.map(function (c) { return '<span>' + c.t + '</span>'; }).join('') + '</div>'
      + '<div class="obj">'
      + '<div><span>أكمل السباق</span><b>' + arNum(Math.round(pot.c * 0.4 / 10) * 10) + ' عملة</b></div>'
      + '<div><span>افوز بالسباق</span><b>' + arNum(Math.round(pot.c * 0.8 / 10) * 10) + ' عملة' + (pot.g ? ' + ' + arNum(pot.g) + ' ' + gw(pot.g) : '') + '</b></div>'
      + '<div><span>فوز من غير تصادم</span><b>' + arNum(pot.c) + ' عملة' + (pot.g ? ' + ' + arNum(pot.g) + ' ' + gw(pot.g) : '') + '</b></div>'
      + '</div>'
      + '<div class="lad">' + lad + '</div>'
      + '<div class="st">🔥 سلسلتك: ' + arNum(n) + ' يوم · النهاردة يوم ' + arNum(idx + 1) + ' من ٧</div>'
      + '<button class="go2" id="dlyGo"' + (done ? ' disabled' : '') + '>' + (done ? 'خلصت تحدي النهاردة ✓' : 'ابدأ التحدي') + '</button>'
      + '<div class="foot"><button class="chl" id="dlyCh">التحديات العادية</button><button class="bk" id="dlyB">رجوع</button></div>'
      + '<div class="note">المكافأة بتتّدفع مرة واحدة في اليوم · أول فوز هو اللي بيدفع</div></div>';
    el.classList.add('on');
    document.getElementById('dlyX').onclick = close;
    document.getElementById('dlyB').onclick = close;
    var chb = document.getElementById('dlyCh'); if (chb) chb.onclick = function () { close(); try { if (window.__race && window.__race.openChallenges) window.__race.openChallenges(); } catch (e) { } };
    document.getElementById('dlyGo').onclick = function () { if (done) return; close(); start(); };
  }
  function close() { var el = document.getElementById('dly'); if (el) el.classList.remove('on'); }

  function start() {
    if (!window.__race || !window.__race.ready || !window.__race.dailyStart) { return false; }
    window.__race.dailyStart(plan(dayKey()));
    return true;
  }

  /* شريط صغير جوه السباق: انت في تحدي اليوم وأنهي يوم */
  function chip(on, p) {
    css();
    var el = document.getElementById('dlyChip');
    if (!el) { el = document.createElement('div'); el.id = 'dlyChip'; var h = document.getElementById('hud'); if (h) h.appendChild(el); }
    if (!el) return;
    if (!on || !p) { el.classList.remove('on'); return; }
    el.innerHTML = '<b>تحدي اليوم</b> يوم ' + arNum(Math.min(7, streakNow(p.day) + 1)) + '/٧ · ' + p.countryName + (p.noNitro ? ' · من غير نيترو' : '') + (p.cops ? ' · شرطة' : '');
    el.classList.add('on');
  }

  /* بلوك المكافأة في شاشة النتايج */
  function refresh(r) {
    if (!r || !r.p) return;
    var n = document.getElementById('dlyPayNote');
    if (n) n.textContent = r.paid === false ? 'المكافأة ماوصلتش · التحدي لسه مفتوح، تقدر تعيده' : (r.paid === null ? 'جارٍ احتساب مكافأة اليوم…' : (TIER[r.tier] ? TIER[r.tier].t : '') + ' · سلسلتك بقت ' + arNum(r.streak) + ' يوم 🔥');
    var a = document.getElementById('dlyArt');
    if (a) {
      if (r.paid === false) a.innerHTML = 'تحدي اليوم ' + arNum(r.pos) + '/٧ · <span>المكافأة ماوصلتش · التحدي لسه مفتوح</span>';
      else if (r.paid === null) a.innerHTML = 'تحدي اليوم ' + arNum(r.pos) + '/٧ · <span>جارٍ احتساب المكافأة…</span>';
      else if (r.fresh) a.innerHTML = 'تحدي اليوم ' + arNum(r.pos) + '/٧ · <b>+' + arNum(r.coins) + ' عملة</b>' + (r.gems ? ' <b>+' + arNum(r.gems) + ' ' + gw(r.gems) + '</b>' : '');
    }
    paintCard();
  }
  function block(r) {
    if (!r) return '';
    var head = '<div style="display:flex;justify-content:space-between;gap:12px;margin-top:8px;padding-top:8px;border-top:1px solid rgba(120,240,170,.3)"><span>تحدي اليوم · يوم ' + arNum(r.pos) + '/٧</span><b style="color:#8dffb8">'
      + (r.fresh ? '<span style="direction:ltr;unicode-bidi:isolate">+' + r.coins + '</span> عملة' + (r.gems ? ' · <span style="direction:ltr;unicode-bidi:isolate">+' + r.gems + '</span> ' + gw(r.gems) : '') : '—') + '</b></div>';
    var note;
    if (!r.tier) note = 'التحدي ما اتقفلش · لازم تكمّل السباق من غير ما تتقبض عليك';
    else if (r.fresh && r.paid === false) note = 'المكافأة ماوصلتش · التحدي لسه مفتوح، تقدر تعيده';
    else if (r.fresh && r.paid === null) note = 'جارٍ احتساب مكافأة اليوم…';
    else if (r.fresh) note = (TIER[r.tier].t) + ' · سلسلتك بقت ' + arNum(r.streak) + ' يوم 🔥';
    else note = 'كنت خلّصت تحدي النهاردة قبل كده · المحاولة دي مابتدفعش تاني';
    var lad = '';
    for (var i = 0; i < 7; i++) {
      var on = i < Math.min(7, r.streak) ? 1 : 0;
      lad += '<i style="width:10px;height:16px;border-radius:2px;display:inline-block;background:' + (on ? 'linear-gradient(180deg,#9dffc2,#25b862)' : 'rgba(255,255,255,.16)') + '"></i>';
    }
    return head + '<div id="dlyPayNote" style="margin-top:2px;font-size:13px;opacity:.85">' + note + '</div>'
      + '<div style="margin-top:6px;display:flex;gap:3px;direction:ltr">' + lad + '</div>';
  }

  /* سطر المكافأة على شاشة النتايج (ستيج الصورة) */
  function artLine(el, r) {
    if (!el || !r) return;
    css();
    var d = document.getElementById('dlyArt');
    if (!d) { d = document.createElement('div'); d.id = 'dlyArt'; el.appendChild(d); }
    if (r.fresh) d.innerHTML = 'تحدي اليوم ' + arNum(r.pos) + '/٧ · <b>+' + arNum(r.coins) + ' عملة</b>' + (r.gems ? ' <b>+' + arNum(r.gems) + ' ' + gw(r.gems) + '</b>' : '');
    else d.innerHTML = 'تحدي اليوم ' + arNum(r.pos) + '/٧ · <span>' + (r.tier ? 'اتدفع قبل كده النهاردة' : 'ما اتقفلش') + '</span>';
  }

  /* ------------------------------------------------------------- الهوكس ---- */
  var HITS = 0;
  function begin(p) {                    /* من game.js قبل ما السباق يبدأ */
    ACTIVE = { day: p.day, plan: p };
    HITS = 0;
  }
  function bootRestore(S) {              /* لو اللعبة اتقفلت وسط تحدي اليوم: رجّع اختياراته */
    var raw = null; try { raw = localStorage.getItem('ar-daily-saved'); } catch (e) { }
    if (!raw) return;
    try { var s = JSON.parse(raw); if (s && s.env) { S.env = s.env; S.diff = s.diff | 0; S.car = s.car | 0; S.laps = s.laps | 0; S.lapsUser = s.lapsUser | 0; } } catch (e) { }
    try { localStorage.removeItem('ar-daily-saved'); } catch (e) { }
  }
  function raceStart(pur) {              /* من startGame: شرطة من أول السباق + الشريط */
    if (!ACTIVE) return;
    if (pur && ACTIVE.plan.cops) { pur.heat = ACTIVE.plan.cops; }
    chip(true, ACTIVE.plan);
  }
  function bump() { HITS++; }
  function raceEnd() { ACTIVE = null; chip(false); }
  function noNitro() { return !!(ACTIVE && ACTIVE.plan.noNitro); }
  function active() { return !!ACTIVE; }
  function finish(o) {                   /* من showResults */
    if (!ACTIVE) return null;
    o = o || {}; o.hits = HITS;
    var r = pay(o);
    paintCard();
    return r;
  }

  function init() {
    css();
    try { ST = load(); } catch (e) { }
    paintCard();
    var card = document.getElementById('dailyCard'); if (card) card.onclick = function () { open(); };
    setTimeout(paintCard, 800);
    setTimeout(sync, 2500);
    /* الساعة اللي في شاشة التحدي بتتحرك لو الشاشة مفتوحة */
    setInterval(function () { var el = document.getElementById('dly'); if (el && el.classList.contains('on')) { var s = el.querySelector('.sub'); if (s) { var p = plan(dayKey()); s.textContent = p.day + ' · ' + p.countryName + ' · بيتجدد بعد ' + left(); } } }, 30000);
    /* تعدية نص الليل: الكارت لازم يبقى تحدي جديد */
    setInterval(function () { if (dayKey() !== LASTMENU) { LASTMENU = dayKey(); paintCard(); } }, 60000);
  }
  var LASTMENU = dayKey();

  window.DAILY = {
    init: init, begin: begin, bootRestore: bootRestore, raceStart: raceStart, bump: bump, raceEnd: raceEnd,
    finish: finish, noNitro: noNitro, active: active, paintCard: paintCard, open: open, start: start,
    plan: function () { return plan(dayKey()); }, day: function () { return dayKey(); },
    streak: function () { return streakNow(dayKey()); }, done: function () { return doneToday(dayKey()); },
    block: block, artLine: artLine, ladder: LADDER, tier: TIER, sync: sync,
    planFor: function (d) { return plan(d); },
    _t: { streak: streakNow, idx: ladderIndex, done: doneToday, mark: function (d, t) { ST.days[d] = t || 1; save(ST); }, reset: function () { ST = { last: null, streak: 0, days: {}, srv: false }; save(ST); }, st: function () { return ST; } },
    diag: function () { return { day: dayKey(), streak: streakNow(dayKey()), done: doneToday(dayKey()), srv: ST.srv, idx: ladderIndex(dayKey()), active: !!ACTIVE, hits: HITS }; }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
