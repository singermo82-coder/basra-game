/* ع القهوة — shared app shell behaviour.
   Turns the crowded header into: sticky info bar + one bottom dock + one menu.
   Every original button keeps its own handler because the nodes are moved, not cloned. */
(function () {
  'use strict';
  if (window.__aqAppShell) return;
  window.__aqAppShell = true;

  var MQ = window.matchMedia('(max-width: 820px)');
  var moved = [];      /* {el, parent, next} */
  var dock, sheet, grid, infoHost;

  function el(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }
  function header() { return document.querySelector('header'); }

  function actionHosts() {
    var out = [];
    ['.head-actions', '.header-actions', 'nav.topnav', 'nav.nav', '.top-actions'].forEach(function (s) {
      [].slice.call(document.querySelectorAll(s)).forEach(function (n) {
        if (out.indexOf(n) < 0 && (n.closest('header') || n.closest('.premium-head') || n.closest('.header') || n.closest('.domino-header'))) out.push(n);
      });
    });
    return out;
  }

  function classify(node) {
    var id = (node.id || '').toLowerCase();
    var txt = (node.textContent || '').replace(/\s+/g, ' ');
    if (/online-indicator|status-pill/.test(node.className || '')) return 'info';
    if (/chat/.test(id) || /شات|دردشة/.test(txt)) return 'chat';
    if (/radio|shaabi/.test(id) || /راديو|شعبي/.test(txt)) return 'radio';
    if (/full/.test(id) || /ملء الشاشة/.test(txt)) return 'full';
    return 'menu';
  }

  function remember(node) {
    if (node.__aqHome) return;
    node.__aqHome = { parent: node.parentNode, next: node.nextSibling };
  }
  function restoreAll() {
    moved.forEach(function (m) {
      var home = m.el.__aqHome;
      if (!home || !home.parent) return;
      try {
        if (home.next && home.next.parentNode === home.parent) home.parent.insertBefore(m.el, home.next);
        else home.parent.appendChild(m.el);
      } catch (e) {
        try { home.parent.appendChild(m.el); } catch (_) {}
      }
    });
    moved = [];
  }

  function place(node, target) {
    remember(node);
    target.appendChild(node);
    moved.push({ el: node });
  }

  function build() {
    dock = el('div', 'aq-dock');
    dock.id = 'aqDock';
    var menuBtn = el('button', 'aq-dock-btn');
    menuBtn.type = 'button';
    menuBtn.id = 'aqMenuBtn';
    menuBtn.innerHTML = '<b>☰</b><span>القائمة</span>';
    menuBtn.onclick = function () { openMenu(); };
    dock.appendChild(menuBtn);

    sheet = el('div', 'aq-sheet');
    sheet.id = 'aqSheet';
    var card = el('div', 'aq-sheet-card');
    var top = el('div', 'aq-sheet-top');
    top.innerHTML = '<strong>قائمة اللعبة</strong>';
    var close = el('button', '', '✕');
    close.type = 'button';
    close.setAttribute('aria-label', 'إغلاق القائمة');
    close.onclick = function () { closeMenu(); };
    top.appendChild(close);
    card.appendChild(top);
    grid = el('div', 'aq-sheet-grid');
    grid.id = 'aqSheetGrid';
    card.appendChild(grid);
    sheet.appendChild(card);
    sheet.addEventListener('click', function (e) {
      if (e.target === sheet) { closeMenu(); return; }
      setTimeout(function () { if (document.body.classList.contains('aq-playing')) closeMenu(); }, 350);
    });
    document.body.appendChild(dock);
    document.body.appendChild(sheet);
    document.body.classList.add('aq-shell');
  }

  function openMenu() { sheet.classList.add('open'); }
  function closeMenu() { sheet.classList.remove('open'); }
  window.aqOpenMenu = openMenu;
  window.aqCloseMenu = closeMenu;

  function fillMenuExtras() {
    var home = el('a', '', '<b>⌂</b><span>الرئيسية</span>');
    home.href = './index.html';
    var account = el('a', '', '<b>👤</b><span>حسابي</span>');
    account.href = './profile.html';
    var hub = el('a', '', '<b>🎁</b><span>قعدتك</span>');
    hub.href = './hub.html';
    var install = el('button', '', '<b>📲</b><span>تثبيت اللعبة</span>');
    install.type = 'button';
    install.onclick = function () {
      if (window.__aqInstallPrompt) { window.__aqInstallPrompt.prompt(); }
      else if (window.aqInstallHint) window.aqInstallHint();
      else alert('من قائمة المتصفح اختار «إضافة إلى الشاشة الرئيسية» أو «تثبيت التطبيق».');
    };
    var snd = el('button', '', '<b>🔊</b><span>الصوت</span>');
    snd.type = 'button';
    var paint = function () { var on = window.AQFX ? AQFX.enabled() : true; snd.firstChild.textContent = on ? '🔊' : '🔇'; snd.lastChild.textContent = on ? 'الصوت شغال' : 'الصوت مقفول'; };
    snd.onclick = function () { if (window.AQFX) { AQFX.toggle(); paint(); } };
    paint(); document.addEventListener('aq-sound', paint);
    [home, account, hub, snd, install].forEach(function (n) { grid.appendChild(n); });
    var homes = [].slice.call(grid.children).filter(function (a) { return a.tagName === 'A' && /index\.html/i.test(a.getAttribute('href') || ''); });
    homes.slice(1).forEach(function (a) { a.remove(); });
  }

  function apply() {
    var h = header();
    if (!h || !dock) return;
    var mobile = MQ.matches;
    restoreAll();
    /* reset dock to just the menu button */
    [].slice.call(dock.querySelectorAll('.aq-dock-btn')).forEach(function (b) { if (b.id !== 'aqMenuBtn') b.remove(); });
    [].slice.call(grid.children).forEach(function (c) { if (c.__aqExtra) c.remove(); });

    if (!mobile) { moveSetup(false); return; }   /* desktop keeps the page's own header controls */
    moveSetup(true);

    /* keep connection/status pills visible in the bar */
    infoHost = infoHost || h;
    actionHosts().forEach(function (host) {
      [].slice.call(host.children).forEach(function (node) {
        var kind = classify(node);
        if (kind === 'info') { place(node, h); return; }
        if (kind === 'chat' || kind === 'radio' || kind === 'full') {
          var b = el('button', 'aq-dock-btn');
          b.type = 'button';
          var icon = (node.querySelector('span,strong,b') || {}).textContent || '';
          var label = (node.querySelector('small') || {}).textContent || node.textContent || '';
          b.innerHTML = '<b>' + (icon.trim().slice(0, 2) || '•') + '</b><span>' + label.trim().slice(0, 10) + '</span>';
          b.__aqTarget = node;
          b.onclick = function () { node.click ? node.click() : node.dispatchEvent(new MouseEvent('click', { bubbles: true })); };
          if (node.tagName === 'A' && node.getAttribute('href')) { b.onclick = function () { location.href = node.getAttribute('href'); }; }
          dock.appendChild(b);
          return;
        }
        place(node, grid);
      });
    });
    fillMenuExtras();
    [].slice.call(grid.children).forEach(function (c) { if (!c.__aqHome && !c.closest) c.__aqExtra = true; });
    /* mark our own links so they get cleaned on re-apply */
    [].slice.call(grid.children).forEach(function (c) { if (!c.__aqHome) c.__aqExtra = true; });
  }

  function addStatusSlot() {
    var h = header();
    if (!h || document.getElementById('aqStatus')) return;
    var box = el('div', 'aq-status');
    box.id = 'aqStatus';
    h.insertBefore(box, h.firstChild);
  }

  function addRulesButton() {
    var rules = [].slice.call(document.querySelectorAll('.rule'));
    if (!rules.length) return;
    var btn = el('button', '', '<b>📜</b><span>القواعد</span>');
    btn.type = 'button';
    btn.__aqExtra = true;
    var box = el('div', 'aq-rules-box');
    box.id = 'aqRulesBox';
    box.innerHTML = rules.map(function (r) { return '<p>' + r.textContent + '</p>'; }).join('');
    btn.onclick = function () {
      box.classList.toggle('open');
      if (box.classList.contains('open')) setTimeout(function () { box.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }, 60);
    };
    var card = sheet.querySelector('.aq-sheet-card');
    card.appendChild(box);
    grid.appendChild(btn);
  }

  var setupWrap = null;
  function moveSetup(on) {
    var setup = document.getElementById('setup');
    if (!setup) return;
    if (setup.classList.contains('overlay') || setup.closest('.overlay') || getComputedStyle(setup).position === 'fixed') return;
    if (on) {
      if (setup.__aqMoved) return;
      setup.__aqHome = { parent: setup.parentNode, next: setup.nextSibling };
      setupWrap = el('div', 'aq-setup-wrap');
      setupWrap.id = 'aqSetupWrap';
      setupWrap.innerHTML = '<div class="aq-sheet-title">🎮 جهز القعدة</div>';
      var card = sheet.querySelector('.aq-sheet-card');
      card.insertBefore(setupWrap, grid);
      setupWrap.appendChild(setup);
      setup.__aqMoved = 1;
    } else if (setup.__aqMoved && setup.__aqHome) {
      setup.__aqHome.parent.insertBefore(setup, setup.__aqHome.next);
      setup.__aqMoved = 0;
      if (setupWrap) { setupWrap.remove(); setupWrap = null; }
    }
  }

  function start() {
    build();
    document.body.classList.add('aq-game-' + (location.pathname.split('/').pop() || '').replace(/\.html?$/i, '').toLowerCase());
    addStatusSlot();
    addRulesButton();
    moveSetup();
    apply();
    if (MQ.addEventListener) MQ.addEventListener('change', apply);
    else if (MQ.addListener) MQ.addListener(apply);
    window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); window.__aqInstallPrompt = e; });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeMenu(); });
    if (window.innerWidth <= 520 && !document.body.classList.contains('aq-playing') && document.getElementById('aqSetupWrap')) {
      setTimeout(function () { openMenu(); }, 500);
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
