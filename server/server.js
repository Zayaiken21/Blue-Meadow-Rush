// Blue Meadow Rush — game server.
// Keeps rooms (public and private), and passes messages between the host and the players.
// The host runs the game; this server only relays. Run it anywhere that supports Node.js and websockets.
'use strict';

const http = require('http');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 8080;
const MAX_PLAYERS = 6;
const CODE_ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const rooms = new Map(); // code -> { code, isPublic, hostId, hostName, members: Map<id, {ws, name, color}> }

const clean = v => String(v || '').replace(/[^A-Za-z0-9 _.\-]/g, '').replace(/\s+/g, ' ').trim().slice(0, 12) || 'Bubble';
const clampColor = v => { const n = parseInt(v, 10); return n >= 0 && n <= 3 ? n : 0; };

function newCode() {
  let c;
  do {
    c = Array.from({ length: 5 }, () => CODE_ABC[Math.floor(Math.random() * CODE_ABC.length)]).join('');
  } while (rooms.has(c));
  return c;
}

function sendTo(ws, obj) {
  if (ws.readyState === 1) ws.send(JSON.stringify(obj));
}

function roster(room) {
  return [...room.members].map(([id, m]) => ({ id, name: m.name, color: m.color }));
}

function broadcastPeers(room) {
  const players = roster(room);
  for (const m of room.members.values()) sendTo(m.ws, { t: 'peers', players });
}

function publicLobbies() {
  const list = [];
  for (const r of rooms.values()) {
    if (r.isPublic && r.members.size < MAX_PLAYERS) {
      list.push({ code: r.code, name: `${r.hostName}'s game`, players: r.members.size, max: MAX_PLAYERS });
    }
  }
  return list;
}

function pushLobbies(wss) {
  const list = publicLobbies();
  for (const ws of wss.clients) if (ws.bmr && ws.bmr.browsing) sendTo(ws, { t: 'lobbies', list });
}

// Take a player out of their room. The host leaving closes the room for everyone.
function leaveRoom(ws) {
  const info = ws.bmr;
  const room = info.room && rooms.get(info.room);
  info.room = null;
  if (!room) return false;
  if (room.hostId === info.id) {
    for (const [id, m] of room.members) if (id !== info.id) sendTo(m.ws, { t: 'hostLeft' });
    rooms.delete(room.code);
  } else {
    room.members.delete(info.id);
    broadcastPeers(room);
  }
  return true;
}

const server = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end('Blue Meadow Rush game server is running.');
});
const wss = new WebSocketServer({ server });

wss.on('connection', ws => {
  ws.bmr = { id: null, name: 'Bubble', color: 0, room: null, browsing: false };
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });

  ws.on('message', raw => {
    let m;
    try { m = JSON.parse(raw); } catch (e) { return; }
    if (!m || typeof m !== 'object') return;
    const info = ws.bmr;

    switch (m.t) {
      case 'hello':
        info.id = typeof m.id === 'string' && m.id.length > 0 && m.id.length < 40 ? m.id : Math.random().toString(36).slice(2, 10);
        info.name = clean(m.name);
        info.color = clampColor(m.color);
        return;

      case 'browse':
        info.browsing = true;
        return sendTo(ws, { t: 'lobbies', list: publicLobbies() });

      case 'create': {
        if (!info.id) return;
        leaveRoom(ws);
        const code = newCode();
        const room = { code, isPublic: !!m.public, hostId: info.id, hostName: info.name, members: new Map() };
        room.members.set(info.id, { ws, name: info.name, color: info.color });
        rooms.set(code, room);
        info.room = code;
        info.browsing = false;
        sendTo(ws, { t: 'joined', code, host: true, players: roster(room) });
        pushLobbies(wss);
        return;
      }

      case 'join': {
        if (!info.id) return;
        const code = String(m.code || '').toUpperCase();
        const room = rooms.get(code);
        if (!room) return sendTo(ws, { t: 'error', msg: 'No game found with that code, or the host is offline.' });
        if (!room.members.has(info.id) && room.members.size >= MAX_PLAYERS) {
          return sendTo(ws, { t: 'error', msg: 'That game is full.' });
        }
        leaveRoom(ws);
        room.members.set(info.id, { ws, name: info.name, color: info.color });
        info.room = code;
        info.browsing = false;
        sendTo(ws, { t: 'joined', code, host: false, players: roster(room) });
        broadcastPeers(room);
        pushLobbies(wss);
        return;
      }

      case 'send': {
        const room = info.room && rooms.get(info.room);
        if (!room) return;
        if (m.to === 'all' && room.hostId === info.id) {
          for (const [id, mem] of room.members) {
            if (id !== info.id) sendTo(mem.ws, { t: 'relay', from: info.id, data: m.data });
          }
        } else if (m.to === 'host' && room.hostId !== info.id) {
          const host = room.members.get(room.hostId);
          if (host) sendTo(host.ws, { t: 'relay', from: info.id, data: m.data });
        }
        return;
      }

      case 'bye':
        if (leaveRoom(ws)) pushLobbies(wss);
        return;

      default:
    }
  });

  ws.on('close', () => {
    if (leaveRoom(ws)) pushLobbies(wss);
  });
});

// Drop connections that stop answering, so nobody gets stuck in a dead room
setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) { ws.terminate(); continue; }
    ws.isAlive = false;
    ws.ping();
  }
}, 15000);

server.listen(PORT, () => {
  console.log(`Blue Meadow Rush server listening on port ${PORT}`);
});
