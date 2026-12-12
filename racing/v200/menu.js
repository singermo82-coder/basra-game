/* The menu without the game.
   Everything the start screen shows and answers lives here, so the first screen is real before
   three.js has arrived: the country grid, the level, the car swatches, the hero car photograph,
   and a play button that says what it is doing instead of doing nothing. The game repaints the
   same things from the same settings the moment it loads, so there is one set of state, not two.
   Nothing in this file touches three.js or the world. */
(function () {
  var SKEY = 'aq-racing';
  var S;
  try { S = Object.assign({ env: 'forest', veh: 'kart', car: 0, diff: 1, quality: 'auto', fpscap: 'auto', laps: 3, best: 0, autogas: false }, JSON.parse(localStorage.getItem(SKEY) || '{}')); }
  catch (e) { S = { env: 'forest', veh: 'kart', car: 0, diff: 1, quality: 'auto', fpscap: 'auto', laps: 3, best: 0, autogas: false }; }
  var saveS = function () { try { localStorage.setItem(SKEY, JSON.stringify(S)); } catch (e) { } };

  var CAR_FILES = ['red', 'yellow', 'green', 'purple', 'blue', 'white'];
  var CAR_NAMES = ['الأحمر', 'الأصفر', 'الأخضر', 'البنفسجي', 'الأزرق', 'الأبيض'];
  var CAR_HEX = ['#c8101a', '#f2b705', '#1f8f4a', '#6a2fb0', '#1565d8', '#eceff3'];
  var MENU_CTRY = ['egypt', 'saudi', 'uae', 'qatar', 'kuwait', 'palestine', 'morocco', 'jordan', 'lebanon'];
  var FLAG = { egypt: 'eg', saudi: 'sa', uae: 'ae', qatar: 'qa', kuwait: 'kw', palestine: 'ps', morocco: 'ma', jordan: 'jo', lebanon: 'lb' };
  var LBL = { egypt: 'مصر', saudi: 'السعودية', uae: 'الإمارات', qatar: 'قطر', kuwait: 'الكويت', palestine: 'فلسطين', morocco: 'المغرب', jordan: 'الأردن', lebanon: 'لبنان' };
  var PLATE = { egypt: 'racing/env/src/eg-track-v2.webp', saudi: 'racing/env/src/sa-track.jpg', uae: 'racing/env/src/ae-src.jpg', qatar: 'racing/env/src/qa-src.jpg', kuwait: 'racing/env/src/kw-src.jpg', palestine: 'racing/env/src/ps-src.jpg', morocco: 'racing/env/src/ma-src.jpg', jordan: 'racing/env/src/jo-src.jpg', lebanon: 'racing/env/src/lb-src.jpg' };
  var GY = { egypt: 84.5, saudi: 84.5, uae: 86, qatar: 86, kuwait: 86, palestine: 86, morocco: 86, jordan: 86, lebanon: 85 };
  var DESC = ['منافسون أبطأ منك · طريق أوسع · لفّتان', 'منافسون بسرعتك · يدافعون عن مكانهم · ٣ لفّات', 'أسرع منك في المنعطفات · طريق أضيق · ٤ لفّات'];
  var CK = '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7"/></svg>';
  var $ = function (s) { return document.querySelector(s); };

  /* the game owns the menu as soon as it is on the page; this only fills the gap before it */
  var gameHere = function () { return !!(window.__race && window.__race.ready); };

  function paintCountry() {
    if (MENU_CTRY.indexOf(S.env) < 0) S.env = 'egypt';
    var es = $('#eSel'); if (!es) return;
    es.innerHTML = '';
    MENU_CTRY.forEach(function (k) {
      var b = document.createElement('button');
      b.className = 'fc' + (k === S.env ? ' on' : '');
      b.setAttribute('aria-label', LBL[k]);
      var fi = document.createElement('img'); fi.className = 'fi'; fi.src = 'racing/flags/' + FLAG[k] + '.png'; fi.alt = ''; b.appendChild(fi);
      var nm = document.createElement('span'); nm.className = 'fn'; nm.textContent = LBL[k]; b.appendChild(nm);
      var ck = document.createElement('span'); ck.className = 'ck'; ck.innerHTML = CK; b.appendChild(ck);
      b.onclick = function () { if (window.__race) return; S.env = k; saveS(); paint(); };
      es.appendChild(b);
    });
  }

  function paintHero() {
    var url = 'racing/env/cars/' + S.env + '-v2.webp';
    var hero = $('#heroCar'), refl = $('#heroRefl'), wrap = $('#heroWrap');
    if (hero) {
      hero.onerror = function () { hero.style.visibility = 'hidden'; if (refl) refl.style.visibility = 'hidden'; };
      hero.onload = function () { hero.style.visibility = ''; if (refl) { refl.style.visibility = ''; refl.src = url; } };
      hero.src = url;
    }
    if (wrap) { wrap.style.setProperty('--gy', String(GY[S.env] || 85)); wrap.style.setProperty('--carMask', 'url(' + url + ')'); }
    var m = $('#menu'); if (m) m.dataset.env = S.env;
  }

  function paintPlate() {
    var m = $('#menu'); if (!m) return;
    var A = $('#bgA'), B = $('#bgB'); if (!A || !B) return;
    var top = m.dataset.top === 'B' ? B : A, back = top === A ? B : A;
    if (!m.dataset.bg) { top.style.backgroundImage = PLATE[S.env] ? 'url(' + PLATE[S.env] + ')' : 'none'; top.style.opacity = 1; m.dataset.top = top === B ? 'B' : 'A'; m.dataset.bg = S.env; }
    else if (m.dataset.bg !== S.env) { back.style.backgroundImage = PLATE[S.env] ? 'url(' + PLATE[S.env] + ')' : 'none'; back.style.opacity = 1; top.style.opacity = 0; m.dataset.top = back === B ? 'B' : 'A'; m.dataset.bg = S.env; }
  }

  function paintLevel() {
    var ld = $('#lvlDesc'); if (ld) ld.textContent = DESC[S.diff | 0] || DESC[1];
    var ls = $('#lvlSel'); if (!ls) return;
    ls.innerHTML = '';
    [[0, 'سهل'], [1, 'صعب'], [2, 'صعب جدا']].forEach(function (p) {
      var b = document.createElement('button');
      b.className = p[0] === S.diff ? 'on' : '';
      b.textContent = p[1];
      b.onclick = function () { if (window.__race) return; if (p[0] === S.diff) return; S.diff = p[0]; saveS(); paint(); };
      ls.appendChild(b);
    });
  }

  function paintCars() {
    var cs = $('#carSel'); if (!cs) return;
    cs.innerHTML = '';
    CAR_FILES.forEach(function (f, k) {
      var b = document.createElement('button');
      b.className = 'sw' + (S.car === k ? ' on' : '');
      b.style.setProperty('--c', CAR_HEX[k]);
      b.setAttribute('aria-label', CAR_NAMES[k]);
      b.onclick = function () { if (window.__race) return; S.car = k; saveS(); paint(); };
      cs.appendChild(b);
    });
  }

  function paintChips() {
    var cv = $('#coinV'), gv = $('#gemV');
    if (cv) cv.textContent = (+localStorage.getItem('ar-coins') || 0).toLocaleString('en-US');
    if (gv) gv.textContent = (+localStorage.getItem('ar-gems') || 0).toLocaleString('en-US');
  }

  function paint() { paintCountry(); paintHero(); paintPlate(); paintLevel(); paintCars(); paintChips(); }

  /* the play button answers on the first tap. Before the world exists it says so, and it starts the
     race itself the moment the world is ready - one tap, no dead button, nothing invented. */
  function armPlay() {
    var go = $('#go'); if (!go) return;
    go.addEventListener('click', function () {
      if (window.__race) return;                       /* the game's own handler owns it from here */
      if (window.__menuArmed) return;
      window.__menuArmed = 1;
      var b = $('#busy'), m = $('#busyMsg');
      if (m) m.textContent = 'بنجهّز السباق… هيبدأ لوحده';
      if (b) b.classList.add('on');
      var t = setInterval(function () {
        if (window.__race && window.__race.ready) {
          clearInterval(t); window.__menuArmed = 0;
          try { document.getElementById('go').click(); } catch (e) { }
        }
      }, 250);
      setTimeout(function () { if (m && !(window.__race && window.__race.ready)) m.textContent = 'النت بطيء… لسه بيحمّل'; }, 25000);
    });
  }

  /* the splash button belongs to the shell; it was only ever enabled by the game, so enable it here
     once the start screen itself is usable. Tapping it opens the menu above, which is already real. */
  function openSplash() {
    if (window.__race && window.__race.ready) return;
    try { if (window.__splashReady) window.__splashReady(); } catch (e) { }
  }

  function start() {
    if (gameHere()) return;
    paint(); armPlay();
    var art = document.getElementById('splashArt');
    if (art && !art.complete) { art.addEventListener('load', function () { setTimeout(openSplash, 150); }); art.addEventListener('error', function () { setTimeout(openSplash, 150); }); setTimeout(openSplash, 1400); }
    else setTimeout(openSplash, 300);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
