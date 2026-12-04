/* Real online play: lobby + WebRTC (star topology, host is the hub).
   Signaling goes through the Supabase functions racing_get / racing_put (offer/answer exchange)
   and racing_pub / lobby_list / lobby_del (public room list). Race data flows peer to peer. */
const SB = 'https://fmqseuzljkuzpwawmdud.supabase.co';
const KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZtcXNldXpsamt1enB3YXdtZHVkIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTU2MDg0MjMsImV4cCI6MjExMTE4NDQyM30.WdBy-yc_VCteR6-qaimY9wj3aaJipNwz1hcWNj9NO_o';
const ICE = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }] };
const CH = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const SEATS = 6;
const rpc = (fn, args) => fetch(SB + '/rest/v1/rpc/' + fn, { method: 'POST', headers: { apikey: KEY, Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(args) }).then((r) => r.json());
const mkCode = () => Array.from({ length: 6 }, () => CH[Math.floor(Math.random() * 32)]).join('');
const mkId = () => Array.from({ length: 8 }, () => CH[Math.floor(Math.random() * 32)]).join('');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function gather(pc, ms = 3500) {
  return new Promise((res) => {
    if (pc.iceGatheringState === 'complete') return res();
    const t = setTimeout(res, ms);
    pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') { clearTimeout(t); res(); } });
  });
}

// read-modify-write on the room row with version check
async function update(code, fn) {
  for (let k = 0; k < 8; k++) {
    const r = await rpc('racing_get', { p_code: code });
    if (!r || !r.ok || !r.data) return null;
    const d = r.data; if (fn(d) === false) return d;
    const w = await rpc('racing_put', { p_code: code, p_data: d, p_expect: r.v });
    if (w && w.ok) return d;
    await sleep(80 + Math.random() * 160);
  }
  return null;
}

export function createOnline(cb) {
  const O = { me: mkId(), role: null, code: null, mode: null, name: '', peers: new Map(), players: [], started: false, closed: false, timers: [], hostPeer: null, left: null };
  const timer = (fn, ms) => { const t = setInterval(fn, ms); O.timers.push(t); return t; };
  const stopTimers = () => { O.timers.forEach(clearInterval); O.timers = []; };
  const sendCh = (ch, msg) => { try { if (ch && ch.readyState === 'open') ch.send(JSON.stringify(msg)); } catch (e) { /* ignore */ } };

  function lobbyInfo() { return { players: O.players.map((p) => ({ id: p.id, name: p.name, car: p.car })), code: O.code, mode: O.mode, role: O.role, left: O.left, me: O.me }; }
  function pushLobby() {
    cb.onLobby(lobbyInfo());
    if (O.role === 'host') { const m = { t: 'lobby', players: lobbyInfo().players, left: O.left, mode: O.mode, code: O.code }; for (const p of O.peers.values()) sendCh(p.r, m); if (O.mode === 'pub') heartbeat(); }
  }
  function heartbeat() { if (O.role === 'host' && O.mode === 'pub' && !O.started) rpc('racing_pub', { p_code: O.code, p_host: O.name, p_seats: SEATS, p_filled: O.players.length, p_opts: {} }).catch(() => {}); }

  function wire(peer, isHostSide) {
    const onMsg = (e) => {
      let m; try { m = JSON.parse(e.data); } catch (x) { return; }
      if (m.t === 'e') { if (isHostSide) { m.from = peer.id; for (const q of O.peers.values()) if (q !== peer) sendCh(q.r, m); } cb.onEvent(m); }
      else if (m.t === 's') {
        if (isHostSide) { m.id = peer.id; for (const q of O.peers.values()) if (q !== peer) sendCh(q.u, m); }
        if (m.id !== O.me) cb.onState(m.id, m);
      } else if (m.t === 'lobby' && !isHostSide) { O.players = m.players; O.left = m.left; O.mode = m.mode; O.code = m.code; cb.onLobby(lobbyInfo()); }
      else if (m.t === 'start' && !isHostSide) { O.started = true; O.players = m.players; stopTimers(); cb.onStart({ players: m.players, laps: m.laps, me: O.me }); }
      else if (m.t === 'hi' && isHostSide) { peer.name = String(m.name || 'لاعب').slice(0, 14); peer.car = m.car | 0; if (!O.players.find((p) => p.id === peer.id)) O.players.push({ id: peer.id, name: peer.name, car: peer.car }); pushLobby(); }
    };
    return onMsg;
  }

  /* ---------------- host ---------------- */
  async function host(mode, name, car) {
    O.role = 'host'; O.mode = mode; O.name = name; O.car = car;
    for (let k = 0; k < 6; k++) {
      const c = mkCode();
      const w = await rpc('racing_put', { p_code: c, p_data: { host: { id: O.me, name }, mode, joins: {}, ans: {} }, p_expect: 0 });
      if (w && w.ok) { O.code = c; break; }
    }
    if (!O.code) throw new Error('create');
    O.players = [{ id: O.me, name, car, host: true }];
    pushLobby();
    let t0 = Date.now(), busy = false, ver = 0;
    O.left = mode === 'pub' ? 25 : null;
    timer(async () => {
      if (O.closed || O.started || busy) return; busy = true;
      try {
        const r = await rpc('racing_get', { p_code: O.code, p_since: ver });
        if (r && r.ok && r.data) {
          ver = r.v; const joins = r.data.joins || {};
          for (const pid of Object.keys(joins)) {
            if (O.peers.has(pid)) continue;
            if (O.peers.size + 1 >= SEATS || O.started) { await update(O.code, (d) => { d.ans[pid] = 'FULL'; delete d.joins[pid]; }); continue; }
            await accept(pid, joins[pid]);
          }
        }
      } catch (e) { /* retry next tick */ }
      busy = false;
    }, 1200);
    if (mode === 'pub') timer(() => {
      if (O.started) return; const s = (Date.now() - t0) / 1000; O.left = Math.max(0, Math.ceil(25 - s));
      if (O.players.length >= SEATS) return start();
      if (O.left <= 0) { if (O.players.length >= 2) return start(); t0 = Date.now(); O.left = 25; }
      pushLobby();
    }, 1000);
    return O.code;
  }
  async function accept(pid, j) {
    const pc = new RTCPeerConnection(ICE); const peer = { id: pid, pc, r: null, u: null, name: j.name || 'لاعب', car: j.car | 0 }; O.peers.set(pid, peer);
    const onMsg = wire(peer, true);
    pc.ondatachannel = (e) => { const ch = e.channel; if (ch.label === 'r') peer.r = ch; else peer.u = ch; ch.onmessage = onMsg; if (ch.label === 'r') ch.onopen = () => { /* waits for 'hi' */ }; };
    pc.onconnectionstatechange = () => { if (['failed', 'closed', 'disconnected'].includes(pc.connectionState)) dropPeer(pid); };
    try {
      await pc.setRemoteDescription({ type: 'offer', sdp: j.offer }); await pc.setLocalDescription(await pc.createAnswer()); await gather(pc);
      await update(O.code, (d) => { d.ans[pid] = pc.localDescription.sdp; delete d.joins[pid]; });
    } catch (e) { dropPeer(pid); }
    setTimeout(() => { const p = O.peers.get(pid); if (p && !O.players.find((x) => x.id === pid)) dropPeer(pid); }, 20000); // never connected
  }
  function dropPeer(pid) {
    const p = O.peers.get(pid); if (!p) return; O.peers.delete(pid); try { p.pc.close(); } catch (e) { /* ignore */ }
    const had = O.players.findIndex((x) => x.id === pid); if (had >= 0) { O.players.splice(had, 1); if (O.started) cb.onPeerLeft(pid); else pushLobby(); }
  }
  function start() {
    if (O.role !== 'host' || O.started || O.players.length < 2) return false;
    O.started = true; stopTimers();
    const pl = O.players.map((p, i) => ({ id: p.id, name: p.name, car: p.car, slot: i })); O.players = pl;
    const m = { t: 'start', players: pl, laps: cb.laps() }; for (const p of O.peers.values()) sendCh(p.r, m);
    rpc('lobby_del', { p_game: 'racing', p_code: O.code }).catch(() => {});
    setTimeout(() => cb.onStart({ players: pl, laps: m.laps, me: O.me }), 700); // joiners get the message ~latency later
    return true;
  }

  /* ---------------- joiner ---------------- */
  async function join(code, name, car, waitMs = 20000) {
    O.role = 'guest'; O.name = name; O.car = car; O.code = code;
    const r0 = await rpc('racing_get', { p_code: code });
    if (!r0 || !r0.ok || !r0.data || !r0.data.host) throw new Error('nocode');
    O.mode = r0.data.mode;
    const pc = new RTCPeerConnection(ICE); const peer = { id: 'host', pc, r: null, u: null }; O.hostPeer = peer;
    const onMsg = wire(peer, false);
    peer.r = pc.createDataChannel('r'); peer.u = pc.createDataChannel('u', { ordered: false, maxRetransmits: 0 });
    peer.r.onmessage = onMsg; peer.u.onmessage = onMsg;
    const opened = new Promise((res) => { peer.r.onopen = () => { sendCh(peer.r, { t: 'hi', name, car }); res(true); }; });
    pc.onconnectionstatechange = () => { if (['failed', 'closed'].includes(pc.connectionState) && !O.closed) { if (O.started || O.connected) cb.onHostLeft(); } };
    peer.r.onclose = () => { if (!O.closed && O.connected) cb.onHostLeft(); };
    await pc.setLocalDescription(await pc.createOffer()); await gather(pc);
    const ok = await update(code, (d) => { d.joins[O.me] = { name, car, offer: pc.localDescription.sdp, t: Date.now() }; });
    if (!ok) throw new Error('nocode');
    const t0 = Date.now(); let ver = 0;
    while (Date.now() - t0 < waitMs && !O.closed) {
      await sleep(900);
      const r = await rpc('racing_get', { p_code: code, p_since: ver }); if (!r || !r.ok || !r.data) continue; ver = r.v;
      const a = r.data.ans && r.data.ans[O.me];
      if (a === 'FULL') { pc.close(); throw new Error('full'); }
      if (a) { await pc.setRemoteDescription({ type: 'answer', sdp: a }); break; }
    }
    if (!pc.remoteDescription) { pc.close(); throw new Error('timeout'); }
    const op = await Promise.race([opened, sleep(12000).then(() => false)]);
    if (!op) { pc.close(); throw new Error('timeout'); }
    O.connected = true; O.players = [{ id: O.me, name }]; cb.onLobby(lobbyInfo());
    return true;
  }

  async function publicSearch(name, car) {
    O.mode = 'pub'; cb.onStatus('بندوّر على غرفة…');
    let rooms = []; try { rooms = await rpc('lobby_list', { p_game: 'racing' }); } catch (e) { /* none */ }
    if (!Array.isArray(rooms)) rooms = [];
    rooms = rooms.filter((r) => r && r.code && r.filled < r.seats).sort((a, b) => b.filled - a.filled).slice(0, 3);
    for (const r of rooms) {
      if (O.closed) return;
      try { cb.onStatus('لقينا غرفة، بندخل…'); await join(r.code, name, car, 14000); return 'joined'; } catch (e) { O.role = null; O.hostPeer = null; }
    }
    if (O.closed) return;
    cb.onStatus('مفيش غرفة فاضية، بنفتح غرفة جديدة…'); await host('pub', name, car); return 'hosting';
  }

  function sendState(m) {
    m.t = 's';
    if (O.role === 'host') { m.id = O.me; for (const p of O.peers.values()) sendCh(p.u, m); } else if (O.hostPeer) sendCh(O.hostPeer.u, m);
  }
  function sendEvent(m) {
    m.t = 'e'; m.from = O.me;
    if (O.role === 'host') { for (const p of O.peers.values()) sendCh(p.r, m); } else if (O.hostPeer) sendCh(O.hostPeer.r, m);
  }
  function leave() {
    O.closed = true; stopTimers();
    if (O.role === 'host' && O.code && !O.started) rpc('lobby_del', { p_game: 'racing', p_code: O.code }).catch(() => {});
    for (const p of O.peers.values()) try { p.pc.close(); } catch (e) { /* ignore */ }
    if (O.hostPeer) try { O.hostPeer.pc.close(); } catch (e) { /* ignore */ }
    O.peers.clear();
  }
  return { host, join, publicSearch, start, leave, sendState, sendEvent, info: () => O, lobbyInfo };
}
