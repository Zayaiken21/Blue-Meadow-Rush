/* Blue Meadow Rush — multiplayer over our own game server (WebSocket).
   The game (GitHub Pages) connects to SERVER_URL. The server (server/) keeps the rooms and
   passes messages between the host and the players. It does not run the game.

   Commands the game sends:   hello{name,color}  browse  create{public}  join{code}  send{to:'host'|'all', data}
   Events the game receives:  lobbies  joined  peers  relay  hostLeft  error  disconnect */
(() => {
  'use strict';

  // Address of the deployed server (see server/README.md). Use wss:// when the game runs on GitHub Pages.
  const SERVER_URL = 'wss://YOUR-SERVER-ADDRESS.example.com';
  const CONNECT_MS = 20000; // free hosting can take a moment to wake up

  const handlers = {};
  const emitEv = (t, m) => { const h = handlers[t]; if (h) h(m); };

  let ws = null;
  let connecting = null;
  let myId = 'p' + Math.random().toString(36).slice(2, 10);
  let myName = 'Bubble';
  let myColor = 0;
  let role = null;     // null | 'host' | 'client'
  let code = '';
  let joined = false;

  const clampColor = v => { const n = parseInt(v, 10); return n >= 0 && n <= 3 ? n : 0; };
  const cleanName = v => String(v || '').replace(/[^A-Za-z0-9 _.\-]/g, '').replace(/\s+/g, ' ').trim().slice(0, 12) || 'Bubble';

  function sendRaw(obj) {
    if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj));
  }

  // Messages from the server, turned into the events the game listens for
  function onServer(m) {
    switch (m.t) {
      case 'lobbies':
        return emitEv('lobbies', { list: m.list || [] });
      case 'joined':
        role = m.host ? 'host' : 'client';
        code = m.code;
        joined = true;
        return emitEv('joined', { code: m.code, host: !!m.host, players: m.players || [] });
      case 'peers':
        return emitEv('peers', { players: m.players || [] });
      case 'relay':
        return emitEv('relay', { from: m.from, data: m.data });
      case 'hostLeft':
        role = null; code = ''; joined = false;
        return emitEv('hostLeft', {});
      case 'error':
        return emitEv('error', { msg: m.msg });
      default:
    }
  }

  function connect() {
    if (ws && ws.readyState === 1) return Promise.resolve();
    if (connecting) return connecting;
    if (SERVER_URL.includes('YOUR-SERVER')) {
      return Promise.reject(new Error('The multiplayer server address is not set yet (js/net.js).'));
    }
    connecting = new Promise((resolve, reject) => {
      const sock = new WebSocket(SERVER_URL);
      let done = false;
      const to = setTimeout(() => {
        if (done) return;
        done = true;
        sock.close();
        reject(new Error('The game server is not answering. It may be waking up, so try again.'));
      }, CONNECT_MS);
      sock.onopen = () => {
        if (done) return;
        done = true;
        clearTimeout(to);
        ws = sock;
        resolve();
      };
      sock.onerror = () => {
        if (done) return;
        done = true;
        clearTimeout(to);
        reject(new Error("Couldn't reach the game server. Check your connection and try again."));
      };
      sock.onmessage = e => {
        if (ws !== sock) return;
        let m;
        try { m = JSON.parse(e.data); } catch (err) { return; }
        onServer(m);
      };
      sock.onclose = () => {
        if (ws !== sock) return;
        ws = null;
        const wasInRoom = role !== null || joined;
        role = null; code = ''; joined = false;
        if (wasInRoom) emitEv('disconnect', {});
      };
    }).finally(() => { connecting = null; });
    return connecting;
  }

  const Net = {
    get id() { return myId; },

    on(type, fn) { handlers[type] = fn; },

    connect() { return connect(); },

    send(m) {
      if (!m) return;
      switch (m.t) {
        case 'hello':
          myName = cleanName(m.name);
          myColor = clampColor(m.color);
          return sendRaw({ t: 'hello', id: myId, name: myName, color: myColor });
        case 'browse':
          return sendRaw({ t: 'browse' });
        case 'create':
          return sendRaw({ t: 'create', public: !!m.public });
        case 'join':
          return sendRaw({ t: 'join', code: String(m.code || '').toUpperCase() });
        case 'send':
          return sendRaw({ t: 'send', to: m.to, data: m.data });
        default:
      }
    },

    close() {
      if (ws) {
        sendRaw({ t: 'bye' });
        const s = ws;
        ws = null;
        setTimeout(() => s.close(), 100);
      }
      role = null; code = ''; joined = false;
    },
  };

  window.Net = Net;
})();
