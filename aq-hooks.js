/* ع القهوة — wires the shared sound/motion kit (aq-fx.js) into each game without touching game logic. */
(function () {
  'use strict';
  var FX = window.AQFX; if (!FX) return;
  var game = (location.pathname.split('/').pop() || '').replace('.html', '');
  function wrap(name, fn) {
    var o = window[name]; if (typeof o !== 'function' || o.__aqw) return;
    var w = function () { var r; try { fn.apply(this, arguments); } catch (e) {} r = o.apply(this, arguments); return r; };
    w.__aqw = 1; window[name] = w;
  }
  function onReady(f) { if (document.readyState !== 'loading') f(); else document.addEventListener('DOMContentLoaded', f); }
  function css(t) { var s = document.createElement('style'); s.textContent = t; document.head.appendChild(s); }
  css('@media (prefers-reduced-motion:no-preference){.token{transition:left .45s cubic-bezier(.3,.7,.3,1.05),top .45s cubic-bezier(.3,.7,.3,1.05)}#dice.rolling{animation:aqshake .12s linear infinite}@keyframes aqshake{0%{transform:rotate(-14deg) scale(1.1)}50%{transform:rotate(12deg) scale(.95)}100%{transform:rotate(-14deg) scale(1.1)}}}');
  onReady(function () {
    if (game === 'snakes') {
      var prev = null, prevDice = null, rolling = false;
      var d = document.getElementById('dice');
      if (d) new MutationObserver(function () {
        var r = d.classList.contains('rolling'); if (r && !rolling) FX.play('dice'); rolling = r;
      }).observe(d, { attributes: true, attributeFilter: ['class'] });
      var orig = window.render;
      if (typeof orig === 'function') window.render = function () {
        var r = orig.apply(this, arguments), s = window.state || (typeof state !== 'undefined' ? state : null);
        try {
          if (s && s.positions) {
            if (prev) {
              var moved = s.positions.some(function (p, i) { return prev[i] !== p; });
              if (moved) {
                var big = s.positions.some(function (p, i) { return Math.abs(p - (prev[i] || 0)) > 12; });
                FX.play(big ? 'capture' : 'slide');
                if (s.status === 'finished') setTimeout(function () { FX.play('win'); FX.confetti(); }, 450);
              }
            }
            prev = s.positions.slice();
          } else prev = null;
        } catch (e) {}
        return r;
      };
    }
    if (game === 'skrew') {
      ['move', 'takeFrom', 'clickOwn', 'throwDrawn'].forEach(function (n) { wrap(n, function () { FX.play('place'); }); });
      wrap('callScrew', function () { FX.play('check'); });
      wrap('finishRound', function () { FX.play('win'); FX.confetti(); });
    }
    if (game === 'ludo' && typeof audio !== 'undefined') {
      audio = FX.enabled();
      document.addEventListener('aq-sound', function (e) { audio = !!e.detail; });
    }
  });
  window.addEventListener('load', function () { /* skrew/domino sound toggles follow the master toggle where they expose one */ });
})();
