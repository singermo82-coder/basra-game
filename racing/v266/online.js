/* Real online play: rooms of 2 to 9 racers, the host is the hub.
   Signalling rides Supabase Realtime broadcast channels on the project this game
   already points at, so there is nothing to deploy and no database: the room code
   is the channel name. Race data goes peer to peer over WebRTC data channels when
   the network lets a direct path open, and over the same WebSocket channel when it
   does not, so a mobile or CGNAT network still connects instead of failing.
   State is packed binary, 24 bytes a racer, and the host sends one batched packet
   per tick to each peer, so nine racers cost about 26 KB/s of host upload. */
const SB = 'https://fmqseuzljkuzpwawmdud.supabase.co';
const KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZtcXNldXpsamt1enB3YXdtZHVkIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTU2MDg0MjMsImV4cCI6MjExMTE4NDQyM30.WdBy-yc_VCteR6-qaimY9wj3aaJipNwz1hcWNj9NO_o';
const WSU = 'wss://fmqseuzljkuzpwawmdud.supabase.co/realtime/v1/websocket?apikey=' + KEY + '&vsn=1.0.0';
const ICE = { iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }] };
const CH = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const SEATS_MAX = 9, SEATS_MIN = 2;
const P2P_WAIT = 4000;   /* ms a direct path gets before that peer moves to the relay */
const TICK = 66;         /* host broadcast period, ms */
const START_LEAD = 4000;  /* ms from the host's start message to the green light */
const RELAY_TICK = 125;  /* older fixed relay period, kept for the readout */
/* Supabase counts an event twice over: once when a client sends it and again for every copy it delivers,
   and the Free tier allows 100 a second. A full nine-seat room on the relay has to live inside that, so
   the room spends at most RELAY_BUDGET events a second on race state and picks its rates from the seat count. */
const RELAY_BUDGET = 76;
const REC = 24;          /* bytes per racer in a batch */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const mkCode = () => Array.from({ length: 6 }, () => CH[Math.floor(Math.random() * 32)]).join('');
const mkId = () => Array.from({ length: 8 }, () => CH[Math.floor(Math.random() * 32)]).join('');
const jparse = (s) => { try { return JSON.parse(s); } catch (e) { return null; } };
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
/* n = the other players in the room. A guest's own upload costs two events (sent, delivered to the host);
   the host's batch costs one plus a copy for every member. Uplink is the knob that decides how smoothly the
   other cars move, so it gets the larger share and the broadcast rate is whatever is left. */
function ratePlan(n) {
  n = Math.max(1, n | 0);
  /* a car's new position reaches the others only when the host rebroadcasts, so the room runs both directions
     at one interval: the slower of the two would be the one players feel. Three events a tick per other player
     (their upload costs two, its copy in the broadcast costs one), so the interval falls out of the budget. */
  const ms = clamp(Math.round(3000 * n / RELAY_BUDGET), TICK, 1000);
  return { ms, hz: Math.round((1000 / ms) * 10) / 10 };
}

/* ---- packed state: 24 bytes a racer ---- */
const Q = 0.1, IQ = 1 / Q;
const qz = (v) => clamp(Math.round((v || 0) * IQ), -32767, 32767);
function packOne(dv, off, slot, m) {
  dv.setUint8(off, slot & 15);
  dv.setInt16(off + 1, qz(m.x), true);
  dv.setInt16(off + 3, qz(m.z), true);
  dv.setInt16(off + 5, qz(m.y), true);
  dv.setUint16(off + 7, ((m.h || 0) * 10430.378) & 0xffff, true);
  dv.setInt16(off + 9, qz(m.vx), true);
  dv.setInt16(off + 11, qz(m.vz), true);
  dv.setUint8(off + 13, clamp(Math.round(m.sp || 0), 0, 255));
  dv.setUint16(off + 14, clamp(Math.round(m.idx || 0), 0, 65535), true);
  dv.setUint16(off + 16, clamp(Math.round(m.pr || 0), 0, 65535), true);
  dv.setUint8(off + 18, clamp(m.lap | 0, -8, 100) & 255);
  dv.setUint8(off + 19, (m.b ? 1 : 0) | (m.sh ? 2 : 0) | (m.sn ? 4 : 0));
  dv.setInt8(off + 20, clamp(Math.round((m.st || 0) * 127), -127, 127));
  dv.setInt8(off + 21, clamp(Math.round(m.lat || 0), -100, 100));
  dv.setUint16(off + 22, clamp(Math.round((m.fin || 0) * 10), 0, 65535), true);
}
function unpackOne(dv, off) {
  const f = dv.getUint8(off + 19), lap = dv.getUint8(off + 18);
  return {
    slot: dv.getUint8(off),
    x: dv.getInt16(off + 1, true) * Q, z: dv.getInt16(off + 3, true) * Q, y: dv.getInt16(off + 5, true) * Q,
    h: dv.getUint16(off + 7, true) / 10430.378,
    vx: dv.getInt16(off + 9, true) * Q, vz: dv.getInt16(off + 11, true) * Q,
    sp: dv.getUint8(off + 13), idx: dv.getUint16(off + 14, true), pr: dv.getUint16(off + 16, true),
    lap: lap > 127 ? lap - 256 : lap,
    b: !!(f & 1), sh: !!(f & 2), sn: !!(f & 4),
    st: dv.getInt8(off + 20) / 127, lat: dv.getInt8(off + 21), fin: dv.getUint16(off + 22, true) / 10,
  };
}
function packBatch(list) {
  const buf = new ArrayBuffer(2 + list.length * REC); const dv = new DataView(buf);
  dv.setUint8(0, 1); dv.setUint8(1, list.length);
  list.forEach((e, i) => packOne(dv, 2 + i * REC, e.slot, e.m));
  return buf;
}
function unpackBatch(buf) {
  const dv = new DataView(buf); if (dv.getUint8(0) !== 1) return [];
  const n = dv.getUint8(1), out = [];
  for (let i = 0; i < n && 2 + (i + 1) * REC <= buf.byteLength; i++) out.push(unpackOne(dv, 2 + i * REC));
  return out;
}
const b64 = (buf) => { const b = new Uint8Array(buf); let s = ''; for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]); return btoa(s); };
const unb64 = (s) => { const bin = atob(s); const b = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i); return b.buffer; };
/* a data channel hands over an ArrayBuffer, or a Blob on a browser that defaults to one */
const toBuf = (d) => (d instanceof ArrayBuffer ? d : d && d.buffer instanceof ArrayBuffer ? d.buffer : null);

/* One Supabase Realtime broadcast channel: joins, keeps itself alive, reconnects,
   and queues anything written before the join lands. */
class Bus {
  constructor(topic, me, onMsg) {
    this.topic = 'realtime:' + topic; this.me = me; this.onMsg = onMsg || (() => {});
    this.ws = null; this.ref = 0; this.joined = false; this.closed = false;
    this.q = []; this.hb = null; this.back = 400; this.waiters = [];
  }
  connect() { return new Promise((res) => { this.waiters.push(res); this.open(); }); }
  open() {
    if (this.closed) return;
    let ws; try { ws = new WebSocket(WSU); } catch (e) { this.retry(); return; }
    this.ws = ws;
    ws.onopen = () => {
      this.sendRaw({ topic: this.topic, event: 'phx_join', payload: { config: { broadcast: { ack: false, self: false }, presence: { key: this.me }, postgres_changes: [] } }, ref: String(++this.ref) });
      clearInterval(this.hb);
      this.hb = setInterval(() => { try { ws.send(JSON.stringify({ topic: 'phoenix', event: 'heartbeat', payload: {}, ref: String(++this.ref) })); } catch (e) { /* onclose will retry */ } }, 25000);
    };
    ws.onmessage = (e) => {
      const m = jparse(e.data); if (!m) return;
      if (m.event === 'phx_reply') {
        if (m.payload && m.payload.status === 'ok' && !this.joined) {
          this.joined = true; this.back = 400;
          const q = this.q; this.q = []; for (const msg of q) this.sendRaw(msg);
          const w = this.waiters; this.waiters = []; for (const r of w) r(true);
        }
        return;
      }
      if (m.event === 'broadcast' && m.payload && m.payload.payload) this.onMsg(m.payload.payload);
    };
    ws.onclose = () => { this.joined = false; clearInterval(this.hb); this.retry(); };
    ws.onerror = () => { /* onclose follows */ };
  }
  retry() { if (this.closed) return; const d = this.back; this.back = Math.min(4000, this.back * 2); setTimeout(() => { if (!this.closed) this.open(); }, d); }
  sendRaw(msg) { try { if (this.ws && this.ws.readyState === 1) { this.ws.send(JSON.stringify(msg)); return; } } catch (e) { /* queue below */ } this.q.push(msg); if (this.q.length > 240) this.q.shift(); }
  send(obj) {
    const msg = { topic: this.topic, event: 'broadcast', payload: { type: 'm', payload: obj }, ref: String(++this.ref) };
    if (this.joined && this.ws && this.ws.readyState === 1) this.sendRaw(msg); else { this.q.push(msg); if (this.q.length > 240) this.q.shift(); }
  }
  close() { this.closed = true; clearInterval(this.hb); try { if (this.ws) this.ws.close(); } catch (e) { /* gone */ } }
}

function gather(pc, ms) {
  return new Promise((res) => {
    if (pc.iceGatheringState === 'complete') return res();
    const t = setTimeout(res, ms);
    pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') { clearTimeout(t); res(); } });
  });
}

export function createOnline(cb) {
  const O = {
    me: mkId(), role: null, code: null, mode: null, name: '', car: 0, cc: '', hostId: null, seats: SEATS_MAX,
    peers: new Map(), players: [], started: false, closed: false, timers: [],
    left: null, connected: false, bus: null, lob: null, peer: null,
    net: { rtt: 0, worst: 0, transport: '-', peers: 0, up: 0 },
    states: new Map(), seen: new Set(), lastBin: {},
  };
  const timer = (fn, ms) => { const t = setInterval(fn, ms); O.timers.push(t); return t; };
  const stopTimers = () => { O.timers.forEach(clearInterval); O.timers = []; };
  const roster = () => O.players.map((p) => ({ id: p.id, name: p.name, car: p.car, cc: p.cc || '', slot: p.slot }));
  const lobbyInfo = () => ({ players: roster(), code: O.code, mode: O.mode, role: O.role, left: O.left, me: O.me, seats: O.seats, net: O.net });
  const pushLobby = () => cb.onLobby(lobbyInfo());
  const netUpd = () => { if (cb.onNet) cb.onNet(O.net); };
  const slotOf = (id) => { const p = O.players.find((x) => x.id === id); return p ? p.slot : -1; };
  const uniq = (id) => { if (!id) return true; if (O.seen.has(id)) return false; O.seen.add(id); if (O.seen.size > 500) { const it = O.seen.values(); for (let k = 0; k < 150; k++) O.seen.delete(it.next().value); } return true; };

  /* one place that turns a batch into car state, whichever wire it arrived on */
  function applyStates(list) {
    for (const s of list) {
      O.states.set(s.slot, s);
      O.lastBin[s.slot] = Date.now();
      if (s.slot !== 0) cb.onState(pidOf(s.slot), s);
    }
  }
  /* every third batch also goes out as a string, so a client that cannot take binary still sees the other
     cars move instead of a parked one. Same unreliable channel: a dropped copy costs nothing. */
  let strN = 0;

  /* ---------------- host ---------------- */
  function sendTo(pid, d) {
    const p = O.peers.get(pid); if (!p) return;
    if (p.transport === 'p2p') { try { if (p.r && p.r.readyState === 'open') { p.r.send(JSON.stringify(d)); return; } } catch (e) { /* relay copy */ } }
    O.bus.send({ k: 'down', f: O.me, to: '*', d });
  }
  function cast(d) {
    for (const p of O.peers.values()) if (p.transport === 'p2p') { try { if (p.r && p.r.readyState === 'open') p.r.send(JSON.stringify(d)); } catch (e) { /* relay copy */ } }
    O.bus.send({ k: 'down', f: O.me, to: '*', d });
  }
  function sendBatch(buf) {
    const enc = b64(buf);
    const withStr = (++strN % 3) === 0;
    let relayed = 0, direct = 0;
    for (const p of O.peers.values()) {
      if (p.transport === 'p2p') { try { if (p.u && p.u.readyState === 'open') { p.u.send(buf); if (withStr) p.u.send(JSON.stringify({ t: 'b', n: ++seq, b64: enc })); direct++; continue; } } catch (e) { /* relay below */ } }
      if (p.ch) relayed++;
    }
    if (!relayed) return;
    /* a copy per relayed peer costs two events each, one room broadcast costs one plus a copy for every member;
       a small relayed minority is cheaper one by one, a relayed majority is cheaper as one broadcast */
    if (2 * relayed <= 1 + relayed + direct) {
      for (const p of O.peers.values()) if (p.transport !== 'p2p' && p.ch) p.ch.send({ t: 'b', n: ++seq, b64: enc });
    } else {
      O.bus.send({ k: 'down', f: O.me, to: '*', d: { t: 'b', n: ++seq, b64: enc } });
    }
  }

  async function host(mode, name, car, seats, cc) {
    O.role = 'host'; O.mode = mode; O.name = name; O.car = car; O.cc = cc || '';
    O.seats = clamp(seats | 0 || SEATS_MAX, SEATS_MIN, SEATS_MAX);
    O.code = mkCode(); O.hostId = O.me;
    O.bus = new Bus('racing:r:' + O.code, O.me, onBusHost);
    await O.bus.connect();
    O.players = [{ id: O.me, name, car, cc: O.cc, slot: 0, host: true }];
    O.left = mode === 'pub' ? 25 : null;
    O.connected = true;
    pushLobby();
    /* the roster doubles as the "this room exists" signal for anyone typing the code */
    timer(() => { if (!O.started && !O.closed) O.bus.send({ k: 'down', f: O.me, to: '*', d: { t: 'lobby', players: roster(), left: O.left, mode: O.mode, code: O.code, seats: O.seats } }); }, 2000);
    timer(() => { if (O.started && !O.closed) tick(); }, TICK);
    timer(() => { if (O.started && !O.closed) { const anyRelay = [...O.peers.values()].some((p) => p.transport !== 'p2p'); if (anyRelay) tick(); } }, RELAY_TICK);
    if (mode === 'pub') {
      O.lob = new Bus('racing:lobby', O.me, () => {});
      await O.lob.connect();
      timer(() => { if (!O.started && !O.closed) O.lob.send({ k: 'adv', f: O.me, code: O.code, host: O.name, filled: O.players.length, seats: O.seats }); }, 2000);
      let t0 = Date.now();
      timer(() => {
        if (O.started || O.closed) return;
        O.left = Math.max(0, Math.ceil(25 - (Date.now() - t0) / 1000));
        if (O.players.length >= O.seats) return start();
        if (O.left <= 0) { if (O.players.length >= 2) return start(); t0 = Date.now(); O.left = 25; }
        pushLobby();
      }, 1000);
    }
    timer(() => { for (const p of O.peers.values()) if (p.transport === 'p2p') sendTo(p.id, { t: 'ping', t: Date.now() }); }, 2000);
    return O.code;
  }

  let seq = 0, lastTick = 0;
  function tickGap() {
    let relayed = 0, direct = 0;
    for (const p of O.peers.values()) { if (p.transport === 'p2p') direct++; else relayed++; }
    if (!relayed) return TICK;
    const plan = ratePlan(Math.max(1, O.players.length - 1));
    const perTick = Math.min(2 * relayed, 1 + relayed + direct);      /* the cheaper of the two downlink paths */
    const upCost = 2 * (1000 / plan.ms) * relayed;                     /* what the relayed guests' uploads spend */
    const left = Math.max(12, RELAY_BUDGET - upCost);
    /* a mostly direct room pays little for its few relayed peers and keeps ticking at full speed */
    return clamp(Math.round((1000 * perTick) / left), TICK, plan.ms);
  }
  function tick() {
    if (!O.peers.size) return;
    const now = Date.now();
    if (now - lastTick < tickGap() - 5) return;   /* a relayed room pays per message, so it ticks slower */
    lastTick = now;
    const list = [];
    for (const [slot, m] of O.states) list.push({ slot, m });
    if (list.length) sendBatch(packBatch(list));
    /* what the host is pushing out, in bytes a second, for the net readout */
    let n = 0; for (const p of O.peers.values()) if (p.transport === 'p2p') n++;
    O.net.up = Math.round(((2 + list.length * REC) * (n + 1)) / (TICK / 1000));
  }

  function onBusHost(m) {
    if (O.closed || !m) return;
    if (m.f === O.me) return;
    if (m.k !== 'up' || m.to !== 'host') return;
    const d = m.d; if (!d) return;
    if (d.t === 'hi') { acceptPeer(m.f, d.name, d.car, d.cc); return; }
    if (d.t === 'peek') { O.bus.send({ k: 'down', f: O.me, to: '*', d: { t: 'info', to: m.f, seats: O.seats, filled: O.players.length, mode: O.mode } }); return; }
    const p = O.peers.get(m.f); if (!p) return;
    if (p.transport === 'p2p' && d.t !== 'sdp') return;  /* that peer already has a live channel */
    onPeerMsg(m.f, d);
  }

  async function acceptPeer(pid, name, car, cc) {
    if (O.peers.has(pid)) return;
    if (O.started || O.peers.size + 1 >= O.seats) { O.bus.send({ k: 'down', f: O.me, to: '*', d: { t: 'full', to: pid } }); return; }
    const peer = { id: pid, name: String(name || 'لاعب').slice(0, 14), car: car | 0, cc: cc || '', pc: null, r: null, u: null, transport: 'wait', rtt: 0, t0: Date.now() };
    O.peers.set(pid, peer);
    if (window.__forceRelay) { markRelay(pid); return; }
    /* a guest sends its car as binary on the unreliable channel, so this handler has to take binary too:
       dropping everything that is not a string is what left every rival parked on the other screen */
    const onCh = (ch) => { if (ch) { ch.binaryType = 'arraybuffer'; ch.onmessage = (e) => {
      if (typeof e.data !== 'string') { const buf = toBuf(e.data); if (buf) applyStates(unpackBatch(buf)); return; }
      const d = jparse(e.data); if (d && (!d.n || uniq(pid + ':' + d.n))) onPeerMsg(pid, d); }; } };
    try {
      peer.pc = new RTCPeerConnection(ICE);
      peer.r = peer.pc.createDataChannel('r');
      peer.u = peer.pc.createDataChannel('u', { ordered: false, maxRetransmits: 0 });
      onCh(peer.r); onCh(peer.u);
      peer.r.onopen = () => { peer.transport = 'p2p'; O.bus.send({ k: 'down', f: O.me, to: '*', d: { t: 'ready', to: pid, host: O.me, relay: false, players: roster(), mode: O.mode, code: O.code, seats: O.seats } }); };
      peer.pc.onconnectionstatechange = () => { const st = peer.pc.connectionState; if ((st === 'failed' || st === 'closed') && peer.transport === 'p2p') dropPeer(pid); };
      await peer.pc.setLocalDescription(await peer.pc.createOffer());
      await gather(peer.pc, 3000);
      O.bus.send({ k: 'down', f: O.me, to: '*', d: { t: 'sdp', to: pid, host: O.me, sdp: peer.pc.localDescription.sdp } });
    } catch (e) { /* the relay below carries this peer */ }
    setTimeout(() => markRelay(pid), P2P_WAIT);
  }
  /* the direct path never opened: carry this peer over the channel instead */
  async function markRelay(pid) {
    const p = O.peers.get(pid); if (!p || p.transport === 'p2p' || O.closed) return;
    p.transport = 'relay'; try { if (p.pc) p.pc.close(); } catch (e) { /* gone */ }
    const ch = 'racing:r:' + O.code + ':p:' + pid;
    p.ch = new Bus(ch, O.me, (m) => {
      if (!m) return;
      if (m.t === 'b' && m.b64) { const list = unpackBatch(unb64(m.b64)); for (const s of list) { O.states.set(s.slot, s); if (s.slot !== 0) cb.onState(O.players[s.slot] ? O.players[s.slot].id : null, s); } return; }
      if (m.t === 'ping') { try { p.ch.send({ t: 'pong', t: m.t }); } catch (e) { /* next time */ } }
    });
    if (!O.players.find((x) => x.id === pid)) O.players.push({ id: pid, name: p.name, car: p.car, cc: p.cc || '', slot: O.players.length });
    /* answer first: the channel queues anything sent before its join lands */
    O.bus.send({ k: 'down', f: O.me, to: '*', d: { t: 'ready', to: pid, host: O.me, relay: true, ch, players: roster(), mode: O.mode, code: O.code, seats: O.seats } });
    pushLobby();
    p.ch.connect();
  }

  function onPeerMsg(pid, d) {
    const p = O.peers.get(pid);
    if (d.t === 'sdp') { if (p && p.pc && p.pc.signalingState === 'have-local-offer') p.pc.setRemoteDescription({ type: 'answer', sdp: d.sdp }).catch(() => {}); return; }
    if (!p) return;
    if (d.t === 'ping') { sendTo(pid, { t: 'pong', t: d.t }); return; }
    if (d.t === 'pong') { p.rtt = Date.now() - d.t; const all = [...O.peers.values()].map((x) => x.rtt).filter((x) => x > 0); O.net.rtt = all.length ? Math.round(all.reduce((a, b) => a + b, 0) / all.length) : 0; O.net.worst = all.length ? Math.max(...all) : 0; O.net.transport = [...O.peers.values()].every((x) => x.transport === 'p2p') ? 'p2p' : 'relay'; O.net.peers = O.peers.size; netUpd(); return; }
    /* the string copy of a batch: the same state in the envelope the relay uses, for a client whose binary
       frames never arrive. The guard keeps it from dragging a car back behind a newer binary frame. */
    if (d.t === 'b') { if (typeof d.b64 === 'string') { for (const s of unpackBatch(unb64(d.b64))) { if (Date.now() - (O.lastBin[s.slot] || 0) < 250) continue; O.states.set(s.slot, s); if (s.slot !== 0) cb.onState(pidOf(s.slot), s); } } return; }
    if (!O.players.find((x) => x.id === pid)) { O.players.push({ id: pid, name: p.name, car: p.car, cc: p.cc || '', slot: O.players.length }); pushLobby(); }
    if (d.t === 'e') { cast(Object.assign({}, d, { from: pid })); cb.onEvent(Object.assign({}, d, { from: pid })); return; }
  }

  function dropPeer(pid) {
    const p = O.peers.get(pid); if (!p) return;
    O.peers.delete(pid); try { if (p.pc) p.pc.close(); } catch (e) { /* gone */ }
    const at = O.players.findIndex((x) => x.id === pid);
    if (at >= 0) { const slot = O.players[at].slot; O.states.delete(slot); O.players.splice(at, 1); if (O.started) cb.onPeerLeft(pid); else pushLobby(); }
  }

  function start() {
    if (O.role !== 'host' || O.started || O.players.length < 2) return false;
    O.started = true; stopTimers();
    const pl = O.players.map((p, i) => ({ id: p.id, name: p.name, car: p.car, cc: p.cc || '', slot: i }));
    O.players = pl;
    const at = Date.now() + START_LEAD;
    cast({ t: 'start', players: pl, laps: cb.laps(), seats: O.seats, at });
    timer(() => { if (!O.closed) tick(); }, TICK);
    setTimeout(() => { if (!O.closed) cb.onStart({ players: pl, laps: cb.laps(), me: O.me, at }); }, 500);
    return true;
  }

  /* ---------------- guest ---------------- */
  let joinDone = null;
  const finishJoin = (what) => { if (joinDone) { const f = joinDone; joinDone = null; f(what); } };

  function onBusGuest(m) {
    if (O.closed || !m || m.k !== 'down') return;
    if (O.hostId && m.f !== O.hostId) return;
    const d = m.d; if (!d) return;
    if (d.to && d.to !== O.me) return;
    if (d.host) O.hostId = d.host;
    if (d.t === 'sdp') { answer(d.sdp); return; }
    if (d.t === 'full') { finishJoin('full'); return; }
    if (d.t === 'ready') {
      if (d.seats) O.seats = d.seats;
      if (d.relay) {
        if (O.peer && O.peer.transport === 'p2p') return;
        O.peer = { transport: 'relay' };
        O.players = d.players || O.players; O.mode = d.mode || O.mode; O.code = d.code || O.code;
        O.connected = true; O.net.transport = 'relay'; netUpd(); pushLobby(); finishJoin('relay');
        if (d.ch && !O.rbus) {
          O.rbus = new Bus(d.ch, O.me, (m) => {
            if (!m) return;
            if (m.t === 'b' && m.b64) { const list = unpackBatch(unb64(m.b64)); for (const s of list) if (s.slot !== mySlot()) cb.onState(pidOf(s.slot), s); return; }
            if (m.t === 'pong') { O.net.rtt = Date.now() - m.t; O.net.worst = O.net.rtt; O.net.transport = 'relay'; netUpd(); }
          });
          O.rbus.connect();
        }
      }
      return;
    }
    if (O.peer && O.peer.transport === 'p2p') return;  /* the data channel already carries this */
    if (!d.n || uniq('h:' + d.n)) handleHostMsg(d);
  }

  function handleHostMsg(d) {
    if (d.t === 'b') { const list = typeof d.b64 === 'string' ? unpackBatch(unb64(d.b64)) : []; for (const s of list) if (s.slot !== mySlot() && Date.now() - (O.lastBin[s.slot] || 0) >= 250) cb.onState(pidOf(s.slot), s); return; }
    if (d.t === 'e') { if (d.from !== O.me) cb.onEvent(d); return; }
    if (d.t === 'lobby') { O.players = d.players || O.players; O.left = d.left; O.mode = d.mode || O.mode; O.code = d.code || O.code; if (d.seats) O.seats = d.seats; pushLobby(); return; }
    if (d.t === 'start') { if (O.started) return; O.started = true; O.players = d.players; if (d.seats) O.seats = d.seats; stopTimers(); cb.onStart({ players: d.players, laps: d.laps, me: O.me, at: typeof d.at === 'number' ? d.at : null }); return; }
    if (d.t === 'ping') { O.bus.send({ k: 'up', f: O.me, to: 'host', d: { t: 'pong', t: d.t } }); return; }
    if (d.t === 'pong') { O.net.rtt = Date.now() - d.t; O.net.worst = O.net.rtt; O.net.transport = O.peer && O.peer.transport === 'p2p' ? 'p2p' : 'relay'; netUpd(); return; }
  }
  const mySlot = () => { const p = O.players.find((x) => x.id === O.me); return p ? p.slot : -1; };
  const pidOf = (slot) => { const p = O.players.find((x) => x.slot === slot); return p ? p.id : null; };

  async function answer(sdp) {
    if (window.__forceRelay) return;
    if (O.peer && O.peer.pc) return;
    const peer = { transport: 'wait', pc: new RTCPeerConnection(ICE), r: null, u: null };
    O.peer = peer;
    peer.pc.ondatachannel = (e) => {
      const ch = e.channel; if (ch.label === 'u') peer.u = ch; else peer.r = ch;
      /* the host's car state is binary on the unreliable channel; the string copy follows every third frame.
         Both land in the same place, and this is the handler that used to throw every rival's position away */
      ch.binaryType = 'arraybuffer';
      ch.onmessage = (ev) => {
        if (typeof ev.data !== 'string') { const buf = toBuf(ev.data); if (buf) { for (const s of unpackBatch(buf)) if (s.slot !== mySlot()) { O.lastBin[s.slot] = Date.now(); cb.onState(pidOf(s.slot), s); } } return; }
        const d = jparse(ev.data); if (d && (!d.n || uniq('d:' + d.n))) handleHostMsg(d);
      };
      if (ch.label === 'r') ch.onopen = () => { peer.transport = 'p2p'; O.connected = true; O.net.transport = 'p2p'; netUpd(); pushLobby(); finishJoin('p2p'); };
    };
    peer.pc.onconnectionstatechange = () => { const st = peer.pc.connectionState; if ((st === 'failed' || st === 'closed') && O.connected && !O.closed && O.started) cb.onHostLeft(); };
    try {
      await peer.pc.setRemoteDescription({ type: 'offer', sdp });
      await peer.pc.setLocalDescription(await peer.pc.createAnswer());
      await gather(peer.pc, 3000);
      O.bus.send({ k: 'up', f: O.me, to: 'host', d: { t: 'sdp', sdp: peer.pc.localDescription.sdp } });
    } catch (e) { /* the relay still carries this guest */ }
  }

  async function join(code, name, car, waitMs, cc) {
    waitMs = waitMs || 20000;
    O.role = 'guest'; O.name = name; O.car = car; O.cc = cc || ''; O.code = String(code || '').toUpperCase(); O.mode = 'priv';
    O.bus = new Bus('racing:r:' + O.code, O.me, onBusGuest);
    await O.bus.connect();
    const alive = await new Promise((res) => {
      const to = setTimeout(() => res(false), 2500);
      const prev = O.bus.onMsg;
      O.bus.onMsg = (m) => { prev(m); if (m && m.k === 'down') { clearTimeout(to); res(true); } };
      O.bus.send({ k: 'up', f: O.me, to: 'host', d: { t: 'hi', name, car, cc: O.cc } });
    });
    if (!alive) { try { O.bus.close(); } catch (e) { /* gone */ } throw new Error('nocode'); }
    const hiAgain = setInterval(() => { if (!joinDone) { clearInterval(hiAgain); return; } O.bus.send({ k: 'up', f: O.me, to: 'host', d: { t: 'hi', name, car, cc: O.cc } }); }, 3000);
    const what = await new Promise((res) => { joinDone = res; setTimeout(() => { if (joinDone) { const f = joinDone; joinDone = null; f('timeout'); } }, waitMs); });
    clearInterval(hiAgain);
    if (what === 'full') { try { O.bus.close(); } catch (e) { /* gone */ } throw new Error('full'); }
    if (what === 'timeout') { try { O.bus.close(); } catch (e) { /* gone */ } throw new Error('timeout'); }
    O.connected = true; O.net.transport = what === 'relay' ? 'relay' : 'p2p';
    pushLobby();
    /* its own timer, so the race start clearing the room timers does not stop pings */
    /* the round trip is a readout, not gameplay: five seconds apart, and on the per-peer channel when there is
       one, because a ping on the room channel is delivered to every member and the Free tier counts each copy */
    setInterval(() => {
      if (O.closed) return;
      if (O.peer && O.peer.transport === 'p2p') sendPingDC();
      else if (O.rbus) O.rbus.send({ t: 'ping', t: Date.now() });
      else O.bus.send({ k: 'up', f: O.me, to: 'host', d: { t: 'ping', t: Date.now() } });
    }, 5000);
    return true;
  }

  /* how big is that room, before anyone commits to entering it */
  async function peek(code) {
    const id = mkId();
    const bus = new Bus('racing:r:' + String(code || '').toUpperCase(), id, null);
    let got = null;
    bus.onMsg = (m) => { if (m && m.k === 'down' && m.d && m.d.t === 'info' && (!m.d.to || m.d.to === id)) got = m.d; };
    await bus.connect();
    bus.send({ k: 'up', f: id, to: 'host', d: { t: 'peek' } });
    for (let i = 0; i < 20 && !got; i++) await sleep(100);
    bus.close();
    if (!got) throw new Error('nocode');
    return { seats: got.seats, filled: got.filled, mode: got.mode };
  }

  async function publicSearch(name, car, seats, cc) {
    O.mode = 'pub'; cb.onStatus('بندوّر على غرفة…');
    const rooms = new Map();
    const lob = new Bus('racing:lobby', O.me, (m) => { if (m && m.k === 'adv' && m.f !== O.me && m.code) rooms.set(m.code, m); });
    await lob.connect();
    await sleep(2300);
    lob.close();
    const list = [...rooms.values()].filter((r) => r.filled > 0 && r.filled < (r.seats || SEATS_MAX)).sort((a, b) => b.filled - a.filled).slice(0, 3);
    for (const r of list) {
      if (O.closed) return;
      try { cb.onStatus('لقينا غرفة، بندخل…'); await join(r.code, name, car, 14000); return 'joined'; } catch (e) { O.role = null; O.hostId = null; O.peer = null; }
    }
    if (O.closed) return;
    cb.onStatus('مفيش غرفة فاضية، بنفتح غرفة جديدة…');
    await host('pub', name, car, seats || SEATS_MAX, cc); return 'hosting';
  }

  function sendPingDC() { try { if (O.peer && O.peer.r && O.peer.r.readyState === 'open') O.peer.r.send(JSON.stringify({ t: 'ping', t: Date.now(), n: ++seq })); } catch (e) { /* next tick */ } }
  /* ---------------- data out ---------------- */
  let lastState = 0;
  function sendState(m) {
    if (!O.connected) return;
    const relay = O.role === 'host' ? [...O.peers.values()].some((p) => p.transport !== 'p2p') : !(O.peer && O.peer.transport === 'p2p');
    const gap = relay ? ratePlan(Math.max(1, O.players.length - 1)).ms : TICK;
    const now = Date.now(); if (now - lastState < gap) return; lastState = now;
    const slot = O.role === 'host' ? 0 : mySlot();
    if (slot < 0) return;
    const buf = packBatch([{ slot, m }]);
    if (O.role === 'host') { O.states.set(0, m); if (!O.peers.size) return; }
    else if (O.peer && O.peer.transport === 'p2p') { try { if (O.peer.u && O.peer.u.readyState === 'open') { O.peer.u.send(buf); if ((++strN % 3) === 0) O.peer.u.send(JSON.stringify({ t: 'b', n: ++seq, b64: b64(buf) })); return; } if (O.peer.r && O.peer.r.readyState === 'open') { O.peer.r.send(buf); return; } } catch (e) { /* relay below */ } O.bus.send({ k: 'up', f: O.me, to: 'host', d: { t: 'b', b64: b64(buf) } }); }
    else if (O.rbus) O.rbus.send({ t: 'b', n: ++seq, b64: b64(buf) });
    else O.bus.send({ k: 'up', f: O.me, to: 'host', d: { t: 'b', n: ++seq, b64: b64(buf) } });
  }
  function sendEvent(m) {
    if (!O.connected) return;
    m.t = 'e'; m.n = ++seq;
    if (O.role === 'host') { m.from = O.me; cast(m); return; }
    if (O.peer && O.peer.transport === 'p2p') { try { if (O.peer.r && O.peer.r.readyState === 'open') { O.peer.r.send(JSON.stringify(m)); return; } } catch (e) { /* relay below */ } }
    O.bus.send({ k: 'up', f: O.me, to: 'host', d: m });
  }

  function leave() {
    O.closed = true; stopTimers();
    try { if (O.bus) O.bus.close(); } catch (e) { /* gone */ }
    try { if (O.rbus) O.rbus.close(); } catch (e) { /* gone */ }
    for (const p of O.peers.values()) { try { if (p.ch) p.ch.close(); } catch (e) { /* gone */ } }
    try { if (O.lob) O.lob.close(); } catch (e) { /* gone */ }
    for (const p of O.peers.values()) { try { if (p.pc) p.pc.close(); } catch (e) { /* gone */ } }
    if (O.peer && O.peer.pc) { try { O.peer.pc.close(); } catch (e) { /* gone */ } }
    O.peers.clear();
  }

  return { host, join, peek, publicSearch, start, leave, sendState, sendEvent, info: () => O, lobbyInfo };
}
