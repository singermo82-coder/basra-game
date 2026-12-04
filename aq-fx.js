/* ع القهوة — shared sound + motion kit. WebAudio synthesized sounds only (no files, no cost).
   AQFX.play('dice'|'slide'|'place'|'move'|'capture'|'check'|'win'|'lose'|'click'|'draw')
   AQFX.enabled() / AQFX.setEnabled(bool) / AQFX.toggle()  (saved in localStorage 'aq-sound')
   AQFX.motion()  -> false when the user prefers reduced motion
   AQFX.confetti(el?) -> light canvas-free confetti made of a few DOM nodes */
(function () {
  'use strict';
  var KEY = 'aq-sound';
  var ctx = null, master = null, on = localStorage.getItem(KEY) !== 'off';
  var mq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };

  function ac() {
    if (!ctx) {
      var C = window.AudioContext || window.webkitAudioContext;
      if (!C) return null;
      ctx = new C();
      master = ctx.createGain(); master.gain.value = 0.55; master.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }
  function tone(f, d, type, vol, to, when) {
    var c = ac(); if (!c) return;
    var t = c.currentTime + (when || 0);
    var o = c.createOscillator(), g = c.createGain();
    o.type = type || 'sine'; o.frequency.setValueAtTime(f, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + d);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol || 0.3, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    o.connect(g); g.connect(master); o.start(t); o.stop(t + d + 0.02);
  }
  function noise(d, vol, lo, hi, when) {
    var c = ac(); if (!c) return;
    var t = c.currentTime + (when || 0), n = Math.max(1, Math.floor(c.sampleRate * d));
    var b = c.createBuffer(1, n, c.sampleRate), a = b.getChannelData(0);
    for (var i = 0; i < n; i++) a[i] = (Math.random() * 2 - 1) * (1 - i / n);
    var s = c.createBufferSource(); s.buffer = b;
    var f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = lo || 1200; f.Q.value = hi || 1;
    var g = c.createGain(); g.gain.value = vol || 0.3;
    s.connect(f); f.connect(g); g.connect(master); s.start(t);
  }
  var S = {
    click: function () { tone(880, 0.05, 'triangle', 0.12); },
    place: function () { tone(190, 0.12, 'sine', 0.5, 85); noise(0.04, 0.35, 2200, 1.2); },
    move: function () { tone(220, 0.1, 'sine', 0.45, 110); noise(0.03, 0.25, 1800, 1.2); },
    slide: function () { noise(0.16, 0.22, 700, 0.8); tone(300, 0.14, 'sine', 0.08, 180); },
    capture: function () { tone(150, 0.16, 'sine', 0.6, 70); noise(0.09, 0.55, 1500, 0.9); tone(420, 0.07, 'square', 0.08, 200, 0.02); },
    dice: function () { for (var i = 0; i < 7; i++) noise(0.035, 0.28, 1400 + Math.random() * 1800, 2, i * 0.06 + Math.random() * 0.02); tone(240, 0.08, 'sine', 0.3, 120, 0.44); },
    check: function () { tone(740, 0.1, 'square', 0.12); tone(554, 0.16, 'square', 0.12, null, 0.11); },
    win: function () { [523, 659, 784, 1047, 1319].forEach(function (f, i) { tone(f, 0.28, 'triangle', 0.28, null, i * 0.11); }); tone(1568, 0.6, 'sine', 0.18, null, 0.6); },
    lose: function () { [392, 330, 262, 196].forEach(function (f, i) { tone(f, 0.3, 'sawtooth', 0.12, null, i * 0.16); }); },
    draw: function () { tone(440, 0.2, 'triangle', 0.2); tone(440, 0.3, 'triangle', 0.2, null, 0.22); }
  };
  var AQFX = {
    enabled: function () { return on; },
    setEnabled: function (v) { on = !!v; localStorage.setItem(KEY, on ? 'on' : 'off'); document.dispatchEvent(new CustomEvent('aq-sound', { detail: on })); },
    toggle: function () { AQFX.setEnabled(!on); if (on) S.click(); return on; },
    play: function (n) { if (!on || !S[n]) return; try { S[n](); } catch (e) {} },
    motion: function () { return !mq.matches; },
    vibrate: function (ms) { try { if (on && navigator.vibrate && (!navigator.userActivation || navigator.userActivation.hasBeenActive)) navigator.vibrate(ms || 15); } catch (e) {} },
    confetti: function (host) {
      if (!AQFX.motion()) return;
      host = host || document.body;
      var wrap = document.createElement('div');
      wrap.style.cssText = 'position:fixed;inset:0;pointer-events:none;overflow:hidden;z-index:99999';
      var cols = ['#f4c56f', '#e4ad4b', '#ff6b5e', '#58d68d', '#5dade2', '#f8e9c7'];
      for (var i = 0; i < 46; i++) {
        var p = document.createElement('i');
        var x = Math.random() * 100, dur = 1.8 + Math.random() * 1.6, dl = Math.random() * 0.5, sz = 6 + Math.random() * 7;
        p.style.cssText = 'position:absolute;top:-20px;left:' + x + '%;width:' + sz + 'px;height:' + (sz * 0.5) + 'px;background:' + cols[i % cols.length] +
          ';border-radius:2px;opacity:.95;transform:rotate(' + Math.random() * 360 + 'deg);transition:transform ' + dur + 's cubic-bezier(.2,.6,.4,1) ' + dl + 's,top ' + dur + 's ease-in ' + dl + 's,opacity .6s ease ' + (dur + dl - 0.5) + 's';
        wrap.appendChild(p);
        (function (el) { requestAnimationFrame(function () { requestAnimationFrame(function () {
          el.style.top = '105%'; el.style.transform = 'translateX(' + (Math.random() * 120 - 60) + 'px) rotate(' + (Math.random() * 900) + 'deg)'; el.style.opacity = '0'; }); }); })(p);
      }
      host.appendChild(wrap); setTimeout(function () { wrap.remove(); }, 4200);
    }
  };
  /* unlock audio on the first touch so the first move already has sound */
  ['pointerdown', 'keydown'].forEach(function (ev) { window.addEventListener(ev, function () { if (on) ac(); }, { once: true, passive: true }); });
  window.AQFX = AQFX;
})();
