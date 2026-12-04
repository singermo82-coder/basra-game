/* ع القهوة — shared online room store on Supabase (free tier).
   Replaces the Firebase Realtime Database API the games were written against.
   The public key can only call two functions per game (read/compare-and-swap by
   a 6-character room code); the tables themselves are not readable or writable
   with it. Rooms older than two days are deleted by the server. */
(function () {
  'use strict';
  var SB_URL = 'https://fmqseuzljkuzpwawmdud.supabase.co';
  var SB_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZtcXNldXpsamt1enB3YXdtZHVkIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTU2MDg0MjMsImV4cCI6MjExMTE4NDQyM30.WdBy-yc_VCteR6-qaimY9wj3aaJipNwz1hcWNj9NO_o';
  var GAMES = { snakes: 1, ludo: 1, domino: 1, skrew: 1, chess: 1, tawla: 1, uno: 1 };
  var clone = function (v) { return v === undefined || v === null ? null : JSON.parse(JSON.stringify(v)); };
  var segs = function (p) { return String(p == null ? '' : p).split('/').filter(Boolean); };
  var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };

  function rpc(fn, body) {
    return fetch(SB_URL + '/rest/v1/rpc/' + fn, {
      method: 'POST', cache: 'no-store',
      headers: { apikey: SB_KEY, Authorization: 'Bearer ' + SB_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    }).then(function (r) {
      if (!r.ok) { var e = new Error('HTTP ' + r.status); e.httpStatus = r.status; throw e; }
      return r.json();
    });
  }

  function sub(data, parts) {
    var n = data;
    for (var i = 0; i < parts.length; i++) { if (n == null || typeof n !== 'object') return null; n = n[parts[i]]; }
    return n === undefined ? null : n;
  }
  function withSub(data, parts, v) {
    if (!parts.length) return clone(v);
    var root = clone(data) || {}, n = root;
    for (var i = 0; i < parts.length - 1; i++) { if (n[parts[i]] == null || typeof n[parts[i]] !== 'object') n[parts[i]] = {}; n = n[parts[i]]; }
    if (v === null || v === undefined) delete n[parts[parts.length - 1]]; else n[parts[parts.length - 1]] = clone(v);
    return root;
  }
  function stamp(v) { /* Firebase ServerValue.TIMESTAMP sentinel -> real time */
    if (v && typeof v === 'object') {
      if (v['.sv'] === 'timestamp') return Date.now();
      if (Array.isArray(v)) return v.map(stamp);
      var out = {}; for (var k in v) if (Object.prototype.hasOwnProperty.call(v, k)) out[k] = stamp(v[k]); return out;
    }
    return v;
  }

  var cache = {};        /* key -> {v, data} */
  var listeners = [];    /* {key, parts, cb, err, sig, id} */
  var pollTimer = null;
  var connected = null;  /* null unknown, true, false */
  var infoListeners = [];

  function parse(path) {
    var parts = segs(path);
    if (parts[0] === '.info') return { info: parts.slice(1).join('/') };
    var key = parts[0] === 'games' ? parts[1] : parts[0];
    var p = parts[0] === 'games' ? parts.slice(2) : parts.slice(1);
    var game = String(key || '').split('_')[0];
    var code = String(key || '').split('_').pop().replace(/^CHS-/, '');
    return { key: key, game: GAMES[game] ? game : null, code: code, parts: p };
  }

  function snapOf(v) {
    var c = clone(v);
    return { val: function () { return clone(c); }, exists: function () { return c !== null; } };
  }

  function notifyKey(key) {
    var entry = cache[key];
    if (!entry) return;
    listeners.forEach(function (l) {
      if (l.key !== key) return;
      var val = applyQuery(sub(entry.data, l.parts), l.q);
      var sig = JSON.stringify(val);
      if (sig === l.sig) return;
      l.sig = sig;
      setTimeout(function () { try { l.cb(snapOf(val)); } catch (e) { console.error(e); } }, 0);
    });
  }

  function setConnected(ok) {
    if (connected === ok) return;
    connected = ok;
    infoListeners.forEach(function (l) { setTimeout(function () { try { l.cb(snapOf(ok)); } catch (e) {} }, 0); });
  }

  async function read(key, game, code, since) {
    var r = await rpc(game + '_get', since === undefined ? { p_code: code } : { p_code: code, p_since: since });
    if (!r || !r.ok) { setConnected(true); throw new Error((r && r.err) || 'read failed'); }
    setConnected(true);
    cache[key] = { v: r.v, data: r.data || null };
    return cache[key];
  }

  async function cas(key, game, code, data, expect) {
    var r = await rpc(game + '_put', { p_code: code, p_data: data, p_expect: expect || null });
    if (r && r.ok) { cache[key] = { v: r.v, data: clone(data) }; return true; }
    if (r && r.conflict) return false;
    throw new Error((r && r.err) || 'write failed');
  }

  function poll() {
    var keys = {};
    listeners.forEach(function (l) { if (l.key) keys[l.key] = l; });
    var list = Object.keys(keys);
    var jobs = list.map(function (key) {
      var l = keys[key];
      if (!l.game) return Promise.resolve();
      var c = cache[key];
      return rpc(l.game + '_get', { p_code: l.code, p_since: c ? c.v : null }).then(function (r) {
        if (!r || !r.ok) return;
        setConnected(true);
        if (r.same) return;
        cache[key] = { v: r.v, data: r.data || null };
        notifyKey(key);
      }).catch(function () { setConnected(false); });
    });
    Promise.all(jobs).then(function () {
      pollTimer = listeners.length ? setTimeout(poll, document.hidden ? 4000 : 1300) : null;
    });
  }
  function ensurePoll() { if (!pollTimer) pollTimer = setTimeout(poll, 1300); }

  var queue = Promise.resolve();
  function enqueue(fn) {
    var run = queue.then(fn, fn);
    queue = run.catch(function () {});
    return run;
  }

  async function modify(key, game, code, parts, fn) {
    if (!game) throw new Error('unknown room');
    for (var i = 0; i < 8; i++) {
      var cur;
      try { cur = await read(key, game, code); } catch (e) { throw e; }
      var now = sub(cur.data, parts);
      var next = fn(clone(now));
      if (next === undefined) return { committed: false, snapshot: snapOf(now) };
      if (cur.data === null && parts.length) throw new Error('room missing');
      var room = withSub(cur.data, parts, next);
      if (await cas(key, game, code, room, cur.v)) { if (cur.data === null && !parts.length && window.AQLobby && AQLobby.track) { try { AQLobby.track(game, code, function () { var c = cache[key]; return c && c.data; }); } catch (e) {} } notifyKey(key); return { committed: true, snapshot: snapOf(next) }; }
      await sleep(40 + i * 45);
    }
    throw new Error('conflict');
  }

  var pushSeq = 0;
  function pushKey() {
    pushSeq = (pushSeq + 1) % 4096;
    return '-' + Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36) + pushSeq.toString(36);
  }

  function applyQuery(data, q) {
    if (!q || (q.last == null && q.first == null)) return data;
    if (Array.isArray(data)) return q.last != null ? data.slice(-q.last) : data.slice(0, q.first);
    if (data && typeof data === 'object') {
      var keys = Object.keys(data).sort();
      var pick = q.last != null ? keys.slice(-q.last) : keys.slice(0, q.first);
      var out = {}; pick.forEach(function (k) { out[k] = data[k]; }); return out;
    }
    return data;
  }

  function makeRef(path, infoName, q) {
    var meta = infoName !== undefined ? { info: infoName } : parse(path);
    q = q || {};
    var ref = {
      key: meta.key || null,
      child: function (c) { return makeRef(String(path == null ? '' : path) + '/' + c); },
      limitToLast: function (n) { return makeRef(path, infoName, { last: n }); },
      limitToFirst: function (n) { return makeRef(path, infoName, { first: n }); },
      orderByKey: function () { return makeRef(path, infoName, q); },
      orderByChild: function () { return makeRef(path, infoName, q); },
      orderByValue: function () { return makeRef(path, infoName, q); },
      startAt: function () { return makeRef(path, infoName, q); },
      endAt: function () { return makeRef(path, infoName, q); },
      on: function (ev, cb, err) {
        if (meta.info !== undefined) { infoListeners.push({ cb: cb }); cb(snapOf(connected === true)); return cb; }
        var l = { key: meta.key, game: meta.game, code: meta.code, parts: meta.parts, cb: cb, err: err, sig: undefined, q: q };
        listeners.push(l);
        read(meta.key, meta.game, meta.code).then(function () { notifyKey(meta.key); }).catch(function (e) { setConnected(false); if (err) { try { err(e); } catch (_) {} } });
        ensurePoll();
        return cb;
      },
      off: function (ev, cb) {
        if (meta.info !== undefined) { infoListeners = infoListeners.filter(function (l) { return cb ? l.cb !== cb : false; }); return; }
        for (var i = listeners.length - 1; i >= 0; i--) {
          var l = listeners[i];
          if (l.key !== meta.key) continue;
          if (cb && l.cb !== cb) continue;
          if (ev && ev !== 'value') continue;
          listeners.splice(i, 1);
        }
      },
      once: function () {
        if (meta.info !== undefined) return Promise.resolve(snapOf(connected === true));
        return read(meta.key, meta.game, meta.code).then(function (c) { return snapOf(applyQuery(sub(c.data, meta.parts), q)); });
      },
      get: function () { return ref.once('value'); },
      set: function (v) {
        var val = stamp(v);
        return enqueue(function () {
          return modify(meta.key, meta.game, meta.code, meta.parts, function () { return val; }).then(function () {});
        });
      },
      update: function (obj) {
        return enqueue(function () {
          return modify(meta.key, meta.game, meta.code, meta.parts, function (cur) {
            var base = cur && typeof cur === 'object' ? cur : {};
            Object.keys(obj || {}).forEach(function (k) {
              var sub2 = segs(k);
              if (sub2.length === 1) { base[k] = stamp(obj[k]); }
              else {
                var n = base;
                for (var i = 0; i < sub2.length - 1; i++) { if (n[sub2[i]] == null || typeof n[sub2[i]] !== 'object') n[sub2[i]] = {}; n = n[sub2[i]]; }
                n[sub2[sub2.length - 1]] = stamp(obj[k]);
              }
            });
            return base;
          }).then(function () {});
        });
      },
      remove: function () {
        if (!meta.parts.length) return Promise.resolve();
        return enqueue(function () {
          return modify(meta.key, meta.game, meta.code, meta.parts, function () { return null; }).then(function () {});
        });
      },
      push: function (v) {
        var k = pushKey();
        var r = ref.child(k);
        r.key = k;
        if (v !== undefined) r.set(v).catch(function () {});
        return r;
      },
      transaction: function (fn, onComplete, applyLocally) {
        var p = enqueue(function () {
          return modify(meta.key, meta.game, meta.code, meta.parts, fn);
        }).then(function (res) {
          if (onComplete) { try { onComplete(null, res.committed, res.snapshot); } catch (e) { console.error(e); } }
          return res;
        }, function (err) {
          if (onComplete) { try { onComplete(err, false, null); } catch (e) { console.error(e); } }
          throw err;
        });
        return p;
      },
      onDisconnect: function () {
        return { remove: function () { return Promise.resolve(); }, cancel: function () { return Promise.resolve(); }, set: function () { return Promise.resolve(); } };
      }
    };
    return ref;
  }

  var db = {
    ref: function (p) {
      var parts = segs(p);
      if (parts[0] === '.info') return makeRef(p, parts.slice(1).join('/'));
      return makeRef(p);
    },
    goOffline: function () {}, goOnline: function () {}
  };

  var app = { database: function () { return db; }, delete: function () { return Promise.resolve(); } };
  var firebase = {
    apps: [],
    initializeApp: function (cfg) { firebase.apps.push({ options: cfg || {} }); return firebase.apps[0]; },
    app: function () { return firebase.apps[0] || { options: {} }; },
    database: function () { return db; }
  };
  firebase.database.ServerValue = { TIMESTAMP: { '.sv': 'timestamp' } };
  firebase.database.enableLogging = function () {};

  window.firebase = firebase;
  window.aqRooms = { db: db, url: SB_URL, read: read, cas: cas };
})();
