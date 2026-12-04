/* Mounts the open-rooms list into the games that keep their own create/join flow. */
(function () {
  var g = (location.pathname.split('/').pop() || '').replace('.html', '');
  function $(id) { return document.getElementById(id); }
  var C = {
    snakes: { before: function () { return $('createRoom'); }, join: function (c) { $('joinCode').value = c; $('joinRoom').click(); } },
    ludo: { before: function () { return document.querySelector('.online-capacity-label'); }, join: function (c) { $('onlineRoomCode').value = c; $('joinRoom').click(); } },
    domino: { before: function () { return document.querySelector('#onlineModal .aq-quick-options'); }, join: function (c) { $('onlineCode').value = 'DOM-' + c; window.joinOnlineRoom(); } },
    chess: { before: function () { return $('mkRoom') && $('mkRoom').parentNode; }, join: function (c) { $('joinCode').value = c; $('joinBtn').click(); } },
    tawla: { before: function () { return $('mkRoom') && $('mkRoom').parentNode; }, join: function (c) { $('joinIn').value = c; $('joinBtn').click(); } },
    basra: { before: function () { var l = document.querySelector('label[for="roomCode"]'); return l && l.parentNode; }, join: function (c) { $('roomCode').value = c; window.startGame(); } }
  }[g];
  if (!C || !window.AQLobby) return;
  function go() { var b = C.before(); if (!b || !b.parentNode) return; AQLobby.mountSimple({ game: g, before: b, onJoin: C.join }); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go); else go();
})();
