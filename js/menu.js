/* Blue Meadow Rush — the menu: name, colour, solo, host, browse, join, and the network messages.
   The name and colour are remembered on this device (localStorage), but can always be changed. */

const NAME_KEY = 'bmr-name';
const COLOR_KEY = 'bmr-color';
const nameEl = document.getElementById('name');

// ---------- name: saved on the device, prefilled, still editable ----------
try {
  const saved = localStorage.getItem(NAME_KEY);
  if (saved) nameEl.value = saved.slice(0, 12);
} catch (e) { /* no storage (private window): just type it */ }
nameEl.addEventListener('input', () => {
  try {
    const n = nameEl.value.trim();
    if (n) localStorage.setItem(NAME_KEY, n);
    else localStorage.removeItem(NAME_KEY);
  } catch (e) { /* ignore */ }
});

// ---------- colour: saved on the device ----------
try { pickedColor = clamp(parseInt(localStorage.getItem(COLOR_KEY), 10) || 0, 0, 3); } catch (e) { /* no storage */ }
function paintPicker() {
  document.querySelectorAll('#colors button').forEach(b => b.classList.toggle('sel', +b.dataset.color === pickedColor));
}
document.querySelectorAll('#colors button').forEach(b => {
  b.addEventListener('click', () => {
    pickedColor = +b.dataset.color;
    try { localStorage.setItem(COLOR_KEY, String(pickedColor)); } catch (e) { /* ignore */ }
    paintPicker();
  });
});
paintPicker();

// ---------- flow ----------
function enterGame() {
  document.body.classList.add('playing');
  setStatus('');
}

// Back to the menu: leave any room, stop the music and clear the game
function returnToMenu(msg) {
  Net.close();
  Music.stop();
  Music.chase(false);
  role = 'solo'; localId = 'local'; roster = [];
  players = []; enemies = []; bubbles = []; particles = []; floaters = [];
  me = null; snapBuf.length = 0; lastSnap = null; remoteInputs = {};
  map = null; chasing = false; iceLeft = 0;
  state.mode = 'loading'; state.code = ''; state.msg = ''; state.reason = '';
  document.body.classList.remove('playing');
  setStatus(msg || '');
}

async function startSolo() {
  Music.unlock();
  role = 'solo'; localId = 'local';
  roster = [{ id: 'local', name: getName(), color: pickedColor }];
  try {
    await setMap('map1');
    resetLevel();
  } catch (e) { return setStatus(e.message); }
  enterGame();
}

async function connectAs(name) {
  await Net.connect();
  Net.send({ t: 'hello', name, color: pickedColor });
}

// Host: add new players to the level, and update names and colours of the ones already in it
function syncPlayers() {
  roster.forEach((r, i) => {
    const p = findPlayer(r.id);
    if (p) { p.name = r.name; p.color = r.color | 0; p.pal = PALETTE[(r.color | 0) % PALETTE.length]; }
    else players.push(makePlayer(r.id, r.name, i, r.color));
  });
  players = players.filter(p => roster.some(r => r.id === p.id));
}

function renderLobbies(list) {
  const box = document.getElementById('lobbies');
  box.innerHTML = '';
  if (!list.length) { box.textContent = 'No public games right now.'; return; }
  for (const l of list.slice(0, 3)) { // keep the list short so the menu fits without scrolling
    const b = document.createElement('button');
    b.textContent = `${l.name} · ${l.players}/${l.max}`;
    b.addEventListener('click', () => joinCode(l.code));
    box.appendChild(b);
  }
}

async function joinCode(code) {
  Music.unlock();
  setStatus('Joining…');
  try {
    await connectAs(getName());
    Net.send({ t: 'join', code: String(code).toUpperCase() });
  } catch (e) { setStatus(e.message); }
}

// ---------- buttons ----------
document.getElementById('solo').addEventListener('click', startSolo);
document.getElementById('host').addEventListener('click', async () => {
  Music.unlock();
  setStatus('Connecting…');
  try {
    await connectAs(getName());
    Net.send({ t: 'create', public: document.getElementById('public').checked });
  } catch (e) { setStatus(e.message); }
});
document.getElementById('browse').addEventListener('click', async () => {
  Music.unlock();
  setStatus('Finding games…');
  try {
    await connectAs(getName());
    Net.send({ t: 'browse' });
  } catch (e) { setStatus(e.message); }
});
document.getElementById('join').addEventListener('click', () => {
  const code = document.getElementById('code').value.trim();
  if (!code) return setStatus('Type a code first.');
  joinCode(code);
});

// Invite links (?join=CODE) fill in the code
const inviteCode = new URLSearchParams(location.search).get('join');
if (inviteCode) {
  document.getElementById('code').value = inviteCode.toUpperCase();
  setStatus('Invite found. Press Join.');
}

// ---------- network messages ----------
Net.on('lobbies', m => renderLobbies(m.list));
Net.on('error', m => setStatus(m.msg));
Net.on('peers', m => {
  roster = m.players;
  if (role === 'host' && map) syncPlayers();
});
Net.on('joined', async m => {
  state.code = m.code;
  localId = Net.id;
  roster = m.players;
  if (m.host) {
    role = 'host';
    try {
      await setMap('map1');
      resetLevel();
    } catch (e) { return returnToMenu(e.message); }
  } else {
    role = 'client';
    state.msg = 'Waiting for the host…';
    state.mode = 'loading';
  }
  enterGame();
});
Net.on('relay', m => {
  if (role === 'client' && m.data && m.data.t === 'snap') applySnap(m.data);
  else if (role === 'host' && m.data) {
    if (m.data.t === 'in') remoteInputs[m.from] = { input: m.data.input || {}, t: performance.now() };
    else if (m.data.t === 'restart') restart();
    else if (m.data.t === 'pause') togglePause();
  }
});
Net.on('hostLeft', () => returnToMenu('The host left the game.'));

// Closing the tab or app: the host tells everyone the game is over, and clears it from the public list
window.addEventListener('pagehide', () => {
  if (role === 'host' || role === 'client') Net.close();
});
Net.on('disconnect', () => { if (role !== 'solo') returnToMenu('Lost connection to the server.'); });
