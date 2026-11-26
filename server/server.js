/* Blue Meadow Rush — lobby + relay server.
   Creates public/private rooms, lists public games, and relays messages between a room's host and its players.
   The server never runs game logic; the host's browser does.
   Run:  npm install  then  npm start   (default port 8787, or set PORT). */
const { WebSocketServer, WebSocket } = require('ws');

const PORT = process.env.PORT || 8787;
const MAX_PLAYERS = 6;
const CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

const wss = new WebSocketServer({ port: PORT });
const clients = new Map(); // id -> { ws, name, room }
const rooms = new Map();   // code -> { code, name, public, hostId, members: Map(id -> name) }
let nextId = 1;

const send = (ws, m) => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m)); };

function newCode() {
  let c;
  do {
    c = '';
    for (let i = 0; i < 6; i++) c += CHARS[Math.floor(Math.random() * CHARS.length)];
  } while (rooms.has(c));
  return c;
}

const roster = room => [...room.members].map(([id, name]) => ({ id, name }));

function toMembers(room, m) {
  for (const id of room.members.keys()) {
    const c = clients.get(id);
    if (c) send(c.ws, m);
  }
}

const lobbies = () => [...rooms.values()]
  .filter(r => r.public)
  .map(r => ({ code: r.code, name: r.name, players: r.members.size, max: MAX_PLAYERS }));

function broadcastLobbies() {
  for (const c of clients.values()) if (!c.room) send(c.ws, { t: 'lobbies', list: lobbies() });
}

function leaveRoom(id) {
  const c = clients.get(id);
  if (!c || !c.room) return;
  const room = rooms.get(c.room);
  c.room = null;
  if (!room) return;

  if (room.hostId === id) {
    // Host leaving closes the room for everyone.
    toMembers(room, { t: 'hostLeft' });
    for (const mid of room.members.keys()) {
      const mc = clients.get(mid);
      if (mc) mc.room = null;
    }
    rooms.delete(room.code);
  } else {
    room.members.delete(id);
    toMembers(room, { t: 'peers', players: roster(room), host: room.hostId });
  }
  broadcastLobbies();
}

wss.on('connection', ws => {
  const id = 'p' + nextId++;
  clients.set(id, { ws, name: 'Bubble', room: null });

  ws.on('message', raw => {
    let m;
    try { m = JSON.parse(raw); } catch (e) { return; }
    const c = clients.get(id);
    if (!c) return;

    switch (m.t) {
      case 'hello':
        c.name = String(m.name || 'Bubble').trim().slice(0, 12) || 'Bubble';
        send(ws, { t: 'welcome', id });
        send(ws, { t: 'lobbies', list: lobbies() });
        break;

      case 'browse':
        send(ws, { t: 'lobbies', list: lobbies() });
        break;

      case 'create': {
        if (c.room) leaveRoom(id);
        const code = newCode();
        const room = {
          code,
          name: `${c.name}'s game`,
          public: !!m.public,
          hostId: id,
          members: new Map([[id, c.name]]),
        };
        rooms.set(code, room);
        c.room = code;
        send(ws, { t: 'joined', code, host: true, players: roster(room) });
        broadcastLobbies();
        break;
      }

      case 'join': {
        const room = rooms.get(String(m.code || '').toUpperCase());
        if (!room) return send(ws, { t: 'error', msg: 'No game with that code.' });
        if (room.members.has(id)) return;
        if (room.members.size >= MAX_PLAYERS) return send(ws, { t: 'error', msg: 'That game is full.' });
        if (c.room) leaveRoom(id);
        room.members.set(id, c.name);
        c.room = room.code;
        send(ws, { t: 'joined', code: room.code, host: false, players: roster(room) });
        toMembers(room, { t: 'peers', players: roster(room), host: room.hostId });
        broadcastLobbies();
        break;
      }

      case 'send': {
        const room = c.room && rooms.get(c.room);
        if (!room) return;
        const pkt = { t: 'relay', from: id, data: m.data };
        if (m.to === 'host') {
          const h = clients.get(room.hostId);
          if (h) send(h.ws, pkt);
        } else {
          for (const mid of room.members.keys()) {
            if (mid === id) continue;
            const mc = clients.get(mid);
            if (mc) send(mc.ws, pkt);
          }
        }
        break;
      }
    }
  });

  ws.on('close', () => {
    leaveRoom(id);
    clients.delete(id);
  });
});

console.log(`Blue Meadow Rush server listening on port ${PORT}`);
