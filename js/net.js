/* Blue Meadow Rush — multiplayer over free public MQTT relays (secure websockets).
   No game server to run: the game is static files on GitHub Pages, and the relays just pass messages.
   Same setup as NinjaMouse. One player hosts a room; everyone else talks to the host.

   Commands the game sends:   hello{name}  browse  create{public}  join{code}  send{to:'host'|'all', data}
   Events the game receives:  lobbies  joined  peers  relay  hostLeft  error  disconnect */
(() => {
  'use strict';

  const TOP = 'blue-meadow-rush/v1';
  const LIB = 'https://cdn.jsdelivr.net/npm/mqtt@5.16.1/dist/mqtt.min.js';
  const RELAYS = [
    { url: 'wss://broker.hivemq.com:8884/mqtt' },
    { url: 'wss://broker.emqx.io:8084/mqtt' },
    { url: 'wss://test.mosquitto.org:8081/mqtt' },
    { url: 'wss://public.cloud.shiftr.io', username: 'public', password: 'public' },
  ];
  const MAX_PLAYERS = 6;
  const CODE_ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const HOST_BEAT_MS = 2000;      // host heartbeat + room listing refresh
  const MEMBER_TIMEOUT_MS = 10000; // host drops members silent this long
  const HOST_TIMEOUT_MS = 8000;    // clients leave if the host is silent this long
  const ROOM_FRESH_MS = 15000;     // public rooms not refreshed this long are hidden

  const handlers = {};
  const emitEv = (t, m) => { const h = handlers[t]; if (h) h(m); };

  let mq = null;
  let connecting = null;
  let myId = 'p' + Math.random().toString(36).slice(2, 10);
  let myName = 'Bubble';
  let role = null;            // null | 'host' | 'client'
  let code = '';
  let isPublic = false;
  let members = new Map();    // host: id -> {name, seen}
  let lastHostSeen = 0;
  let joined = false;
  let joinTimer = 0;
  let timers = [];
  const rooms = new Map();    // public rooms seen on the relays: code -> info
  let lastLobbyJson = '';
  let lobbyTimer = 0;

  const newCode = () => Array.from({ length: 5 }, () => CODE_ABC[Math.floor(Math.random() * CODE_ABC.length)]).join('');
  const cleanName = v => String(v || '').replace(/[^A-Za-z0-9 _.\-]/g, '').replace(/\s+/g, ' ').trim().slice(0, 12) || 'Bubble';
  const roomT = c => `${TOP}/rooms/${c}`;
  const inT = c => `${TOP}/r/${c}/in`;
  const outT = c => `${TOP}/r/${c}/out`;

  function roster() {
    return [...members].map(([id, m]) => ({ id, name: m.name }));
  }

  function roomInfo() {
    return { code, name: `${(members.get(myId) || {}).name || 'Bubble'}'s game`, public: true,
      n: members.size, max: MAX_PLAYERS, at: Date.now() };
  }

  // ---------- library + connection ----------
  function loadLib() {
    return new Promise((res, rej) => {
      if (window.mqtt) return res();
      const s = document.createElement('script');
      s.src = LIB;
      s.onload = () => (window.mqtt ? res() : rej(new Error('lib')));
      s.onerror = () => rej(new Error("Couldn't load the multiplayer library. Check your connection."));
      document.head.appendChild(s);
    });
  }

  function pub(topic, obj, retain = false) {
    if (!mq || !mq.connected) return;
    const payload = typeof obj === 'string' ? obj : JSON.stringify(obj);
    mq.publish(topic, payload, { qos: 0, retain });
  }

  function onMessage(topic, buf) {
    const s = buf.toString();
    if (topic.startsWith(`${TOP}/rooms/`)) {
      const c = topic.split('/').pop();
      if (!s) { rooms.delete(c); return; }
      try { rooms.set(c, JSON.parse(s)); } catch (e) { /* ignore */ }
      return;
    }
    let m;
    try { m = JSON.parse(s); } catch (e) { return; }
    if (!m || !code) return;
    if (topic === inT(code) && role === 'host') return hostRecv(m);
    if (topic === outT(code) && role === 'client') return clientRecv(m);
  }

  function connect() {
    if (mq && mq.connected) return Promise.resolve();
    if (connecting) return connecting;
    connecting = loadLib().then(() => new Promise((resolve, reject) => {
      let i = 0;
      const tryNext = () => {
        if (i >= RELAYS.length) return reject(new Error("Couldn't reach the multiplayer relays. Check your connection and try again."));
        const R = RELAYS[i++];
        const cl = window.mqtt.connect(R.url, {
          clientId: 'bmr_' + Math.random().toString(36).slice(2, 12),
          clean: true, keepalive: 15, reconnectPeriod: 2000, connectTimeout: 7000,
          protocolVersion: 4, username: R.username, password: R.password,
        });
        const to = setTimeout(() => { cl.end(true); tryNext(); }, 8000);
        const onErr = () => { clearTimeout(to); cl.end(true); tryNext(); };
        cl.once('error', onErr);
        cl.once('connect', () => {
          clearTimeout(to);
          cl.removeListener('error', onErr);
          mq = cl;
          cl.on('message', onMessage);
          // Public rooms: always listen, so the room list works straight away (and after a reconnect)
          const listRooms = () => cl.subscribe(`${TOP}/rooms/+`, { qos: 0 });
          listRooms();
          cl.on('connect', listRooms);
          clearInterval(lobbyTimer);
          lobbyTimer = setInterval(emitLobbies, 2000);
          resolve();
        });
      };
      tryNext();
    })).finally(() => { connecting = null; });
    return connecting;
  }

  function lobbyList() {
    const now = Date.now();
    const list = [];
    for (const [c, info] of rooms) {
      if (!info || !info.public || now - info.at > ROOM_FRESH_MS) continue;
      if (info.n >= info.max) continue;
      list.push({ code: c, name: info.name, players: info.n, max: info.max });
    }
    return list;
  }

  function emitLobbies() {
    const list = lobbyList();
    const json = JSON.stringify(list);
    if (json !== lastLobbyJson) { lastLobbyJson = json; emitEv('lobbies', { list }); }
  }

  // ---------- host ----------
  function announce() {
    const players = roster();
    emitEv('peers', { players });
    pub(outT(code), { f: myId, d: { t: 'peers', players } });
    if (isPublic) pub(roomT(code), roomInfo(), true);
  }

  function hostRecv(m) {
    const d = m.d || {}, f = m.f;
    if (!f || f === myId) return;
    if (d.t === 'join') {
      if (!members.has(f) && members.size >= MAX_PLAYERS) {
        return pub(outT(code), { to: f, f: myId, d: { t: 'error', msg: 'That game is full.' } });
      }
      members.set(f, { name: cleanName(d.name), seen: Date.now() });
      pub(outT(code), { to: f, f: myId, d: { t: 'joined', code, host: false, players: roster() } });
      return announce();
    }
    const mem = members.get(f);
    if (!mem) return;
    mem.seen = Date.now();
    if (d.t === 'bye') { members.delete(f); announce(); }
    else if (d.t === 'relay') emitEv('relay', { from: f, data: d.data });
  }

  function hostBeat() {
    const now = Date.now();
    let changed = false;
    for (const [id, m] of members) {
      if (id !== myId && now - m.seen > MEMBER_TIMEOUT_MS) { members.delete(id); changed = true; }
    }
    if (changed) emitEv('peers', { players: roster() });
    pub(outT(code), { f: myId, d: { t: 'peers', players: roster() } });
    if (isPublic) pub(roomT(code), roomInfo(), true);
  }

  // ---------- client ----------
  function clientRecv(m) {
    const d = m.d || {};
    if (m.to && m.to !== myId) return;
    if (d.t === 'joined') {
      clearTimeout(joinTimer);
      joined = true;
      lastHostSeen = Date.now();
      emitEv('joined', { code, host: false, players: d.players || [] });
    } else if (d.t === 'error') {
      if (!joined) { clearTimeout(joinTimer); leaveRoom(false); }
      emitEv('error', { msg: d.msg });
    } else if (d.t === 'peers') {
      lastHostSeen = Date.now();
      emitEv('peers', { players: d.players || [] });
    } else if (d.t === 'relay') {
      lastHostSeen = Date.now();
      emitEv('relay', { from: m.f, data: d.data });
    } else if (d.t === 'hostLeft') {
      emitEv('hostLeft', {});
    }
  }

  function clientBeat() {
    pub(inT(code), { f: myId, d: { t: 'hb' } });
    if (Date.now() - lastHostSeen > HOST_TIMEOUT_MS) {
      leaveRoom(false);
      emitEv('hostLeft', {});
    }
  }

  // ---------- rooms ----------
  function startTimers() {
    stopTimers();
    if (role === 'host') timers.push(setInterval(hostBeat, HOST_BEAT_MS));
    else timers.push(setInterval(clientBeat, HOST_BEAT_MS));
  }
  function stopTimers() { timers.forEach(clearInterval); timers = []; }

  function createRoom(publicRoom) {
    if (role) leaveRoom(true);
    code = newCode();
    role = 'host';
    isPublic = !!publicRoom;
    members = new Map([[myId, { name: myName, seen: Date.now() }]]);
    mq.subscribe(inT(code), { qos: 0 }, () => {
      mq.subscribe(outT(code), { qos: 0 }, () => {
        startTimers();
        joined = true;
        emitEv('joined', { code, host: true, players: roster() });
        announce();
      });
    });
  }

  function joinRoom(c) {
    if (role) leaveRoom(true);
    code = c;
    role = 'client';
    joined = false;
    lastHostSeen = Date.now();
    mq.subscribe(outT(code), { qos: 0 }, () => {
      pub(inT(code), { f: myId, d: { t: 'join', name: myName } });
      startTimers();
    });
    joinTimer = setTimeout(() => {
      if (!joined) {
        leaveRoom(false);
        emitEv('error', { msg: 'No game found with that code, or the host is offline.' });
      }
    }, 6000);
  }

  // Leave quietly. announce=true tells the room (host ends it for everyone).
  function leaveRoom(announceLeave) {
    stopTimers();
    clearTimeout(joinTimer);
    if (mq && role && code) {
      if (role === 'host') {
        if (announceLeave) pub(outT(code), { f: myId, d: { t: 'hostLeft' } });
        pub(roomT(code), '', true); // clears the public listing
        mq.unsubscribe(inT(code));
        mq.unsubscribe(outT(code));
      } else {
        pub(inT(code), { f: myId, d: { t: 'bye' } });
        mq.unsubscribe(outT(code));
      }
    }
    role = null; code = ''; joined = false; members = new Map();
  }

  // ---------- public API ----------
  const Net = {
    get id() { return myId; },

    on(type, fn) { handlers[type] = fn; },

    connect() {
      return connect().then(() => { if (!role) emitLobbies(); });
    },

    send(m) {
      if (!m) return;
      switch (m.t) {
        case 'hello':
          myName = cleanName(m.name);
          return;
        case 'browse':
          lastLobbyJson = '';
          return emitLobbies();
        case 'create':
          return connect().then(() => createRoom(!!m.public));
        case 'join':
          return connect().then(() => joinRoom(String(m.code || '').toUpperCase()));
        case 'send':
          if (role === 'host' && m.to === 'all') {
            return pub(outT(code), { f: myId, d: { t: 'relay', data: m.data } });
          }
          if (role === 'client' && m.to === 'host') {
            return pub(inT(code), { f: myId, d: { t: 'relay', data: m.data } });
          }
          return;
        default:
      }
    },

    close() {
      leaveRoom(true);
      if (mq) {
        const c = mq;
        mq = null;
        setTimeout(() => c.end(), 150); // give the last messages a moment to go out
      }
      clearInterval(lobbyTimer);
    },
  };

  window.Net = Net;
})();
