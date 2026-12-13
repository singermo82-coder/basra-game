/* عرب رش — earning layer.
   Coins and gems belong to the server. This file is the only place in the page
   that asks for a balance change: it signs the player in with a random device id
   (no login screen), keeps a local cache so the garage and the store still work
   with no network, and replays whatever happened while the network was down.

   Nothing here is trusted with a number. Every call is an intent - "claim my
   daily", "buy the neon", "I finished 2nd" - and the server decides the amount.
   The local cache is a prediction: it is overwritten by the server's answer the
   moment one arrives, so a refusal shows up as a corrected balance, not a debt.

   Load this before game.js. game.js reads ar-coins / ar-gems / ar-cos / ar-upg
   exactly as it did before; this file is what writes them now. */
(function () {
  'use strict';

  const SB = 'https://fmqseuzljkuzpwawmdud.supabase.co/rest/v1/rpc/';
  const KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZtcXNldXpsamt1enB3YXdtZHVkIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTU2MDg0MjMsImV4cCI6MjExMTE4NDQyM30.WdBy-yc_VCteR6-qaimY9wj3aaJipNwz1hcWNj9NO_o';
  const TTL = 9000;                  /* ms a call may hang before it counts as offline */
  const BOOT_TTL = 4000;             /* the boot call gets a shorter leash: the menu must never wait on it */
  const LSID = 'ar-earn-id';         /* this device's secret, never leaves the device but as a hash */
  const LSC = 'ar-earn-c';           /* last state the server gave us */
  const LSQ = 'ar-earn-q';           /* intents that have not been confirmed yet */

  /* Fill these in the day he has an account. Until then adStart() reports
     'no-network' and no ad script is loaded anywhere in the page.
     postback is the URL the network calls from its own server, with {nonce}
     and {sig} replaced by the network's macro names. */
  const AD = {
    name: null,
    url: null,                       /* e.g. 'https://.../rewarded?n={nonce}' */
    postback: 'https://fmqseuzljkuzpwawmdud.supabase.co/functions/v1/ad-postback?n={nonce}&s={sig}'
  };

  const S = {
    coins: 0, gems: 0, owned: {}, items: {}, daily: [], streak: 0,
    next: 0, bonus: [], online: false, booted: false, country: null, race_wins: 0, name: null, code: null, id: null
  };

  const listeners = {};
  function on(ev, fn) { (listeners[ev] || (listeners[ev] = [])).push(fn); return EARN; }
  function emit(ev, data) { (listeners[ev] || []).forEach((fn) => { try { fn(data); } catch (e) { } }); }

  /* ---------------------------------------------------------------- id ---- */
  function secret() {
    let s = null;
    try { s = localStorage.getItem(LSID); } catch (e) { }
    if (s && /^[A-Za-z0-9_-]{24,80}$/.test(s)) return s;
    /* the id is gone but this device still carries the marks of a player: that is a lost identity,
       not a first run, so it is recorded instead of quietly starting from zero */
    try {
      if (localStorage.getItem('aq-name') || localStorage.getItem('ar-earn-c') || localStorage.getItem('ar-cc')
        || (+localStorage.getItem('ar-coins') || 0) > 0 || localStorage.getItem('ar-cup') || localStorage.getItem('ar-best')) {
        localStorage.setItem('ar-id-lost', '1');
      }
    } catch (e) { }
    const b = new Uint8Array(24);
    if (window.crypto && crypto.getRandomValues) crypto.getRandomValues(b);
    else for (let i = 0; i < b.length; i++) b[i] = Math.floor(Math.random() * 256);
    s = Array.prototype.map.call(b, (x) => ('0' + x.toString(16)).slice(-2)).join('');
    try { localStorage.setItem(LSID, s); } catch (e) { }
    return s;
  }

  function playerName() {
    try { return (localStorage.getItem('aq-name') || '').slice(0, 16); } catch (e) { return ''; }
  }

  /* --------------------------------------------------------------- wire ---- */
  function rpc(fn, body, ms) {
    const ttl = ms || TTL;
    const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctl ? setTimeout(() => { try { ctl.abort(); } catch (e) { } }, ttl) : null;
    return fetch(SB + fn, {
      method: 'POST',
      cache: 'no-store',
      headers: { apikey: KEY, Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify(body || {}),
      signal: ctl ? ctl.signal : undefined
    }).then((r) => {
      if (timer) clearTimeout(timer);
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).catch((e) => { if (timer) clearTimeout(timer); throw e; });
  }

  /* --------------------------------------------------------------- state --- */
  function apply(st, silent) {
    if (!st) return S;
    if (typeof st.coins === 'number') S.coins = st.coins;
    if (typeof st.gems === 'number') S.gems = st.gems;
    if (st.owned) S.owned = st.owned;
    if (st.items) S.items = st.items;
    if (st.daily) S.daily = st.daily;
    if (typeof st.streak === 'number') S.streak = st.streak;
    if (st.next_claim_at !== undefined) S.next = st.next_claim_at ? Date.parse(st.next_claim_at) : 0;
    if (st.bonus) S.bonus = st.bonus;
    if (st.country !== undefined) S.country = st.country || null;
    if (typeof st.race_wins === 'number') S.race_wins = st.race_wins;
    if (typeof st.name === 'string') S.name = st.name;
    else if (st.name === null) { S.name = null; try { localStorage.removeItem('aq-name'); } catch (e) { } }   /* the profile is the authority */
    if (typeof st.code === 'string') S.code = st.code;   /* the account code: shown to its owner, never published */
    if (typeof st.id === 'string') S.id = st.id;
    mirror();
    if (!silent) {
      paint(); emit('state', S);
      window.dispatchEvent(new CustomEvent('earn:confirmed-state', { detail: {
        code: S.code, coins: S.coins, gems: S.gems, race_wins: S.race_wins
      } }));
    }
    return S;
  }

  /* the local cache, written in the shapes game.js already reads */
  function mirror() {
    try {
      localStorage.setItem('ar-coins', String(S.coins));
      if (S.name) localStorage.setItem('aq-name', S.name);
      localStorage.setItem('ar-gems', String(S.gems));
      localStorage.setItem('ar-bal-t', String(Date.now()));
      const cos = { owned: {}, worn: {} }, upg = { team: {} };
      Object.keys(S.owned).forEach((k) => {
        const it = S.items[k] || {}, o = S.owned[k] || {};
        if (it.kind === 'upgrade') upg.team[k] = o.lv || 1;
        else if (it.kind === 'cosmetic') { cos.owned[k] = true; if (o.worn) cos.worn[k] = true; }
      });
      localStorage.setItem('ar-cos', JSON.stringify(cos));
      localStorage.setItem('ar-upg', JSON.stringify(upg));
      localStorage.setItem('ar-claim', JSON.stringify(S.bonus.filter((k) => k.indexOf('ch:') === 0).map((k) => k.slice(3))));
      if (S.bonus.indexOf('champ:done') >= 0) {
        let c = {};
        try { c = JSON.parse(localStorage.getItem('ar-champ') || '{}') || {}; } catch (e) { }
        c.paid = true;
        localStorage.setItem('ar-champ', JSON.stringify(c));
      }
      localStorage.setItem(LSC, JSON.stringify({
        coins: S.coins, gems: S.gems, owned: S.owned, items: S.items, daily: S.daily,
        streak: S.streak, next: S.next, bonus: S.bonus, country: S.country, race_wins: S.race_wins,
        /* the code and the name are cached too: racing.html's recovery banner shows them when the game itself cannot start */
        code: S.code, name: S.name, t: Date.now()
      }));
    } catch (e) { }
  }

  function paint() {
    const c = document.getElementById('coinV'); if (c) c.textContent = S.coins.toLocaleString('en-US');
    const g = document.getElementById('gemV'); if (g) g.textContent = S.gems.toLocaleString('en-US');
    const gc = document.getElementById('garCoins'); if (gc) gc.textContent = S.coins.toLocaleString('en-US');
  }

  /* --------------------------------------------------------------- queue --- */
  function qRead() { try { return JSON.parse(localStorage.getItem(LSQ) || '[]') || []; } catch (e) { return []; } }
  function qWrite(q) { try { localStorage.setItem(LSQ, JSON.stringify(q.slice(-60))); } catch (e) { } }
  /* every pushed op carries its own id, and its caller can wait for the answer to that op instead of
     guessing from the length of the queue: the race row a cup round is paid against is only certain once
     that race's own call has come back */
  const qWait = {};
  let qSeq = 0;
  function qPush(op) {
    op.i = 'q' + (++qSeq) + '.' + Date.now().toString(36);
    const p = new Promise((resolve) => { qWait[op.i] = resolve; });
    const q = qRead(); q.push(op); qWrite(q); flush();
    return p;
  }
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  /* one claim at a time per cup run: a later round can never be claimed while an earlier one is still open */
  const runLock = {};
  function serial(key, fn) {
    const prev = runLock[key] || Promise.resolve();
    const p = prev.then(fn, fn);
    runLock[key] = p.then(() => { }, () => { });
    return p;
  }

  let flushing = false;
  function flush() {
    if (flushing) return Promise.resolve();
    const q = qRead();
    if (!q.length) return Promise.resolve();
    flushing = true;
    const op = q[0];
    return rpc(op.f, op.b).then((st) => {
      const rest = qRead(); rest.shift(); qWrite(rest);
      S.online = true;
      const w = qWait[op.i]; if (w) { delete qWait[op.i]; w({ ok: !!(st && st.ok), err: (st && st.err) || null, credited: (st && st.credited) || null }); }   /* the caller gets the amount the server actually credited, not the one we predicted */
      if (st && st.ok) apply(st.state || st);
      else {
        if (st && st.state) apply(st.state);
        emit('refused', { op: op, err: (st && st.err) || 'refused' });
      }
      flushing = false;
      return flush();
    }).catch(() => {
      flushing = false;
      S.online = false;
      const w = qWait[op.i]; if (w) { delete qWait[op.i]; w({ ok: false, err: 'offline' }); }   /* the op stays queued and is replayed */
      emit('offline', null);
    });
  }

  /* ---------------------------------------------------------------- boot --- */
  function legacySave() {
    try {
      const c = parseInt(localStorage.getItem('ar-coins') || '0', 10) || 0;
      const g = parseInt(localStorage.getItem('ar-gems') || '0', 10) || 0;
      return (c > 0 || g > 0) ? { coins: c, gems: g } : null;
    } catch (e) { return null; }
  }

  let bootP = null;
  function boot() {
    if (bootP) return bootP;
    bootP = new Promise((resolve) => {
      let cached = null;
      try { cached = JSON.parse(localStorage.getItem(LSC) || 'null'); } catch (e) { }
      const legacy = legacySave();     /* always offered: the server only migrates it into a brand-new account, so a repeat is a no-op and a device that lost its server id gets its coins back */
      if (cached) {
        apply({
          coins: cached.coins, gems: cached.gems, owned: cached.owned, items: cached.items,
          daily: cached.daily, streak: cached.streak, bonus: cached.bonus,
          country: cached.country === undefined ? null : cached.country,
          race_wins: cached.race_wins || 0,
          next_claim_at: cached.next ? new Date(cached.next).toISOString() : null
        }, true);
        paint();
      }
      /* no name is ever pushed on boot: the profile is the authority, the device only displays it */
      let bootDone = false;
      const offlineNow = () => { if (bootDone) return; bootDone = true; S.online = false; paint(); emit('offline', null); resolve(S); };
      /* a request that never settles, or a body that never finishes reading, cannot hold the boot: 4s and the game goes on offline */
      const guard = setTimeout(offlineNow, BOOT_TTL + 500);
      rpc('earn_boot', { p_secret: secret(), p_legacy: legacy, p_name: '' }, BOOT_TTL)
        .then((st) => {
          if (bootDone) return;
          clearTimeout(guard);
          if (st && st.ok) { bootDone = true; S.online = true; S.booted = true; apply(st); }
          else { bootDone = true; S.online = false; paint(); }
          resolve(S);
          if (qRead().length) flush();
        })
        .catch(() => { clearTimeout(guard); offlineNow(); });
    });
    return bootP;
  }

  /* ------------------------------------------------------------ mutations -- */

  /* a finished race: id keeps a repeat from paying twice, the server bounds the amount */
  function race(id, place, coins, gems, run) {
    coins = Math.max(0, Math.round(coins || 0));
    gems = Math.max(0, Math.round(gems || 0));
    S.coins += coins; S.gems += gems;
    mirror(); paint(); emit('state', S);
    const b = { p_secret: secret(), p_race: String(id), p_place: place, p_coins: coins, p_gems: gems };
    if (uuidish(run)) b.p_run = String(run);   /* a cup race names its run; the server stamps the round and pays it */
    /* the caller waits for this race's own answer so a screen can print the credited amount; offline it settles
       immediately with ok:false and the op stays queued for the replay */
    return qPush({ f: 'earn_race', b: b }).then((ans) => ({
      ok: !!(ans && ans.ok), local: true, coins: coins, gems: gems,
      credited: (ans && ans.credited) || null, err: (ans && ans.err) || null
    }));
  }

  /* daily claim: the server owns the 24 hour gap, so a second tap does nothing */
  function claim() {
    if (S.next && Date.now() < S.next) return Promise.resolve({ ok: false, err: 'too-soon', next: S.next });
    qPush({ f: 'earn_claim_daily', b: { p_secret: secret() } });
    return Promise.resolve({ ok: true, local: true });
  }

  /* challenge / championship payout from the server's whitelist, once each */
  function bonus(key) {
    if (S.bonus.indexOf(key) >= 0) return Promise.resolve({ ok: false, err: 'claimed' });
    qPush({ f: 'earn_bonus', b: { p_secret: secret(), p_key: key } });
    return Promise.resolve({ ok: true, local: true });
  }

  /* ----------------------------------------------------------------- cup --- */
  /* The Arab Cup pays from the server: a run at the start, one claim for each of
     the four elimination rounds, then the cup itself. Every call answers with the
     amount the server actually put in the account, so a screen can show that
     number instead of our own arithmetic. None of it is guessed here. */
  const uuidish = (v) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(v || ''));

  /* the round claim only pays once the race row exists, and the queue is first in
     first out, so the claim waits for the queue to drain instead of racing it */
  function drain(ms) {
    const end = Date.now() + (ms || 6000);
    return new Promise((resolve) => {
      const step = () => {
        if (!qRead().length) return resolve(true);
        if (Date.now() > end) return resolve(false);
        setTimeout(step, 200);
      };
      flush();
      step();
    });
  }

  function credited(st) {
    const c = (st && st.credited) || {};
    return { ok: true, dup: !!(st && st.dup), coins: Math.round(c.coins || 0), gems: Math.round(c.gems || 0) };
  }

  /* the strength is the payout level the server stores with the run: ordinary / strong / danger / hardcore.
     it has to go up with the start, because the run keeps the level it was created with. */
  const CUP_LEVELS = ['ordinary', 'strong', 'danger', 'hardcore'];
  function cupStart(strength) {
    const lv = CUP_LEVELS.indexOf(String(strength)) >= 0 ? String(strength) : 'ordinary';
    return rpc('earn_cup_start', { p_secret: secret(), p_strength: lv }).then((st) => {
      if (!st || !st.ok) return st || { ok: false, err: 'offline' };
      S.online = true;
      return { ok: true, run: st.run, round: st.round };
    }).catch(() => ({ ok: false, err: 'offline' }));
  }

  /* `after` is the promise of the race call that pays this round: the claim waits for that exact call to be
     answered, then keeps asking while the server answers no-race, because the row can land a moment later.
     A repeat claim cannot pay twice - the server answers dup - so asking again is always safe. */
  function cupRound(run, round, after) {
    const r = Math.round(round || 0);
    if (!uuidish(run)) return Promise.resolve({ ok: false, err: 'no-run' });
    if (!(r >= 1 && r <= 4)) return Promise.resolve({ ok: false, err: 'bad-round' });
    const claim = (left) => drain().then(() => rpc('earn_cup_round', { p_secret: secret(), p_run: String(run), p_round: r }))
      .then((st) => {
        if (st && st.ok) { S.online = true; apply(st); return credited(st); }
        if (st && st.err === 'no-race' && left > 0) return sleep(700).then(() => claim(left - 1));
        if (st && st.state) apply(st.state);
        return { ok: false, dup: !!(st && st.dup), err: (st && st.err) || 'offline' };
      }).catch(() => ({ ok: false, err: 'offline' }));
    return serial(run, () => Promise.resolve(after).then(() => claim(4)));
  }

  function cupFinish(run, after) {
    if (!uuidish(run)) return Promise.resolve({ ok: false, err: 'no-run' });
    const claim = (left) => drain().then(() => rpc('earn_cup_finish', { p_secret: secret(), p_run: String(run) }))
      .then((st) => {
        if (st && st.ok) { S.online = true; apply(st); return credited(st); }
        if (st && st.err === 'no-race' && left > 0) return sleep(700).then(() => claim(left - 1));
        if (st && st.state) apply(st.state);
        return { ok: false, dup: !!(st && st.dup), err: (st && st.err) || 'offline' };
      }).catch(() => ({ ok: false, err: 'offline' }));
    return serial(run, () => Promise.resolve(after).then(() => claim(4)));
  }

  /* one purchase: cosmetic (then a free wear toggle), upgrade level, or a pack */
  function buy(item) {
    const it = S.items[item];
    if (!it) return Promise.resolve({ ok: false, err: 'no-item' });
    const own = S.owned[item];
    const lv = own ? (own.lv || 1) : 0;

    if (it.kind === 'cosmetic' && own) {
      own.worn = !own.worn;
      mirror(); paint(); emit('state', S);
      qPush({ f: 'earn_buy', b: { p_secret: secret(), p_item: item } });
      return Promise.resolve({ ok: true, toggled: true });
    }
    if (it.kind !== 'cosmetic' && lv >= (it.max || 1)) return Promise.resolve({ ok: false, err: 'max-level' });

    const price = (it.prices || [])[lv];
    if (price == null) return Promise.resolve({ ok: false, err: 'no-price' });
    if (it.currency === 'coins' ? S.coins < price : S.gems < price) return Promise.resolve({ ok: false, err: 'poor' });

    if (it.currency === 'coins') S.coins -= price; else S.gems -= price;
    if (it.gives_coins) S.coins += it.gives_coins;
    if (it.gives_gems) S.gems += it.gives_gems;
    if (it.kind !== 'exchange') S.owned[item] = { lv: lv + 1, worn: it.kind === 'cosmetic' };

    mirror(); paint(); emit('state', S);
    qPush({ f: 'earn_buy', b: { p_secret: secret(), p_item: item } });
    return Promise.resolve({ ok: true, local: true, price: price });
  }

  /* ---------------------------------------------------------------- plate -- */

  /* the plate is the player's own choice and is never checked against where the
     device is. the server owns the three-changes-a-day rule and answers with the
     plate it actually stored, so a refusal corrects the screen instead of lying. */
  function setCountry(code) {
    const c = String(code == null ? '' : code).trim().toUpperCase();
    if (c !== 'OTHER' && !/^[A-Z]{2}$/.test(c)) return Promise.resolve({ ok: false, err: 'bad-country' });
    return rpc('earn_set_country', { p_secret: secret(), p_code: c }).then((st) => {
      if (st && st.ok) { S.online = true; apply(st); }
      else if (st && st.country !== undefined) { S.country = st.country || null; mirror(); emit('state', S); }
      return st || { ok: false, err: 'offline' };
    }).catch(() => ({ ok: false, err: 'offline' }));
  }

  /* ---------------------------------------------------------- restore --- */
  /* bind this device to the account behind a code. device-busy means this device is already
     on an account with coins: that is not a failure, it just shows the account it has. */
  function restore(code) {
    const c = String(code || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
    if (c.length < 6) return Promise.resolve({ ok: false, err: 'short' });
    return rpc('earn_restore', { p_secret: secret(), p_code: c }).then((st) => {
      if (st && st.ok) { S.online = true; S.booted = true; apply(st); paint(); return { ok: true, state: S }; }
      if (st && st.err === 'device-busy') {
        /* the server refuses to throw away an account that holds a balance. That is only
           "you are already here" when this device really is on that account; otherwise it is
           a different account, and saying nothing would leave the player thinking it worked. */
        return rpc('earn_state', { p_secret: secret() }).then((s2) => {
          if (s2 && s2.ok) { S.online = true; S.booted = true; apply(s2); paint(); }
          const mine = String(S.code || '').toUpperCase();
          if (mine && mine === c) return { ok: true, busy: true, state: S };
          return { ok: false, err: 'busy-other', mine: S.code || null, theirs: c, state: S };
        }).catch(() => ({ ok: false, err: 'busy-other', mine: S.code || null, theirs: c, state: S }));
      }
      return { ok: false, err: (st && st.err) || 'refused' };
    }).catch(() => ({ ok: false, err: 'offline' }));
  }

  /* the name on the profile: the same player row, so wins and history stay put */
  function setName(name) {
    const n = String(name == null ? '' : name).trim().replace(/\s+/g, ' ').slice(0, 16);
    if (!n) return Promise.resolve({ ok: false, err: 'bad-name' });
    try { localStorage.setItem('aq-name', n); } catch (e) { }
    return rpc('earn_boot', { p_secret: secret(), p_legacy: null, p_name: n }).then((st) => {
      if (st && st.ok) { S.online = true; S.booted = true; apply(st); }
      return st && st.ok ? st : { ok: false, err: 'offline' };
    }).catch(() => ({ ok: false, err: 'offline' }));
  }

  /* the board: [{ rank, name, country, wins }]. a dead network is an empty
     board, never an exception, so the tab always has something to draw. */
  function board(code, limit) {
    const n = Math.min(Math.max(Math.round(limit || 50), 1), 100);
    const body = { p_country: code ? String(code).trim().toUpperCase() : null, p_limit: n };
    return rpc('earn_board', body)
      .then((rows) => (Array.isArray(rows) ? rows : []))
      .catch(() => []);
  }

  /* ------------------------------------------------------------- rewarded -- */
  function adAvailable() { return !!AD.url; }

  function adStart() {
    if (!AD.url) return Promise.resolve({ ok: false, err: 'no-network' });
    return rpc('earn_ad_start', { p_secret: secret() }).then((st) => {
      if (!st || !st.ok) return st || { ok: false, err: 'offline' };
      return { ok: true, nonce: st.nonce, expires_at: st.expires_at, url: AD.url.replace('{nonce}', st.nonce) };
    }).catch(() => ({ ok: false, err: 'offline' }));
  }

  function adStatus(nonce) {
    return rpc('earn_ad_status', { p_secret: secret(), p_nonce: nonce }).then((st) => {
      if (st && st.ok && st.state) apply(st.state);
      return st;
    }).catch(() => ({ ok: false, err: 'offline' }));
  }

  /* watch a nonce until the network's callback lands, or give up quietly */
  function adPoll(nonce, tries) {
    tries = tries || 10;
    return new Promise((resolve) => {
      let n = 0;
      const step = () => {
        adStatus(nonce).then((st) => {
          if (st && st.ok && st.credited) return resolve({ ok: true, credited: true });
          if (++n >= tries) return resolve({ ok: false, err: 'timeout' });
          setTimeout(step, 3000);
        });
      };
      step();
    });
  }

  /* --------------------------------------------------------------- public -- */
  const EARN = {
    ready: null,
    on: on,
    state: () => S,
    online: () => S.online,
    refresh: () => rpc('earn_state', { p_secret: secret() }).then((st) => {
      if (st && st.ok) { S.online = true; apply(st); }
      return S;
    }).catch(() => S),
    boot: boot,
    claim: claim,
    buy: buy,
    setCountry: setCountry,
    setName: setName,
    restore: restore,
    board: board,
    race: race,
    bonus: bonus,
    cupStart: cupStart,
    cupRound: cupRound,
    cupFinish: cupFinish,
    paint: paint,
    nextClaim: () => S.next,
    adAvailable: adAvailable,
    adStart: adStart,
    adStatus: adStatus,
    adPoll: adPoll,
    pending: () => qRead().length,
    diag: () => ({ online: S.online, booted: S.booted, queued: qRead().length, id: secret().slice(0, 6) + '…', ad: AD.name })
  };

  window.EARN = EARN;
  EARN.ready = boot();
  /* a phone that comes back on the network drains the queue without a reload */
  addEventListener('online', () => { flush(); EARN.refresh(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && qRead().length) flush(); });
})();
