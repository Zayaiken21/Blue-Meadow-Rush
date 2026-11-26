/* Blue Meadow Rush — game engine.
   Roles:
     solo   — one player, local simulation
     host   — runs the simulation for everyone and sends snapshots (authoritative)
     client — predicts its own bubble locally, interpolates everyone else from host snapshots
   Maps live in /maps (see maps/README.md). Music lives in /music. */
(() => {
  'use strict';

  const T = 16;             // tile size (logical px)
  const VW = 480, VH = 240; // logical viewport = canvas size
  const STEP = 1000 / 60;   // fixed physics step (60 per second)
  const SNAP_HZ = 20;       // host snapshots per second (relays are shared, keep it modest)
  const INTERP_MS = 100;    // clients draw other players this far in the past (smooth)
  const INPUT_HEARTBEAT = 50;

  const MAX_TRIES = 3;            // each player starts a stage with 3 tries (bubbles)
  const MAX_LIVES = 5;            // hearts can add tries, up to this many
  const STAGE_FRAMES = 90 * 60;   // 90 seconds per stage
  const CHASE_FRAMES = 30 * 60;   // with 30 seconds left, every enemy starts chasing
  const CHASE_SPEED = 0.9;        // quick, but still dodgeable (walking 0.5, running 1.9)
  const ICE_FRAMES = 6 * 60;      // ice bubble: enemies slowed for 6 seconds
  const ICE_SLOW = 0.35;
  const CLOCK_FRAMES = 10 * 60;   // clock bubble: +10 seconds
  const ITEM_KINDS = ['ice', 'clock', 'heart'];
  const ITEM_COLORS = { ice: '#9fe8ff', clock: '#ffd166', heart: '#ff6fb5' };
  const HOLE_SPAWN_FRAMES = 4 * 60; // a power-up bubble floats out of each hole every 4 seconds
  const FLOATER_LIFE = 15 * 60;     // ...and drifts away after 15 seconds if nobody grabs it

  const canvas = document.getElementById('game');
  // Arcade pixel font for the game screen (falls back to monospace until it loads)
  if (document.fonts) document.fonts.load('8px "Press Start 2P"').catch(() => {});
  const ctx = canvas.getContext('2d');

  // Bubble characters the players can pick: pink, royal blue, green, gold
  const PALETTE = [
    { mid: '#ff6fb5', dark: '#b0186a', light: '#ffe0f2' },
    { mid: '#3d7bff', dark: '#0c2a8a', light: '#dbe7ff' },
    { mid: '#38d46b', dark: '#0f6b33', light: '#dcffe9' },
    { mid: '#ffd166', dark: '#a86b00', light: '#fff4cc' },
  ];

  // ---------- pixel sprites ----------
  // Each character is one pixel. '.' is transparent.
  // k outline · r body · d shade · l light · w white · c ice · C ice shade · y gold
  const SPRITES = {
    mon: [
      '....kkkk....',
      '..kkllllkk..',
      '.kllllllllk.',
      '.klwwllwwlk.',
      '.klwkllkwlk.',
      'kkrrrrrrrrkk',
      'krrrrrrrrrrk',
      'krrrrrrrrrrk',
      'krrdrrrrdrrk',
      '.krrrrrrrrk.',
      '..kkddddkk..',
      '....kkkk....',
    ],
    angry: [
      '....kkkk....',
      '..kkllllkk..',
      '.kkllllllkk.',
      '.kkwkllkwkk.',
      '.kllkkkkllk.',
      'kkrrrrrrrrkk',
      'krwrrwwrrwrk',
      'krrrrrrrrrrk',
      'krddrrrrddrk',
      '.krrrrrrrrk.',
      '..kkddddkk..',
      '....kkkk....',
    ],
    ice: [
      '....kkkk....',
      '..kkwwwwkk..',
      '.kwccccccck.',
      'kcwcccccccCk',
      'kccccccccCCk',
      'kccccwccccCk',
      'kcCcccccccCk',
      '.kCCcccCCk..',
      '..kCCCCCCk..',
      '...kkkkkk...',
      '............',
      '............',
    ],
    clock: [
      '....kkkk....',
      '..kkyyyykk..',
      '.kyyyyyyyyk.',
      'kyyyyyyyyyyk',
      'kyyyyykyyyyk',
      'kyyyyykyyyyk',
      'kyyyyykkkyyk',
      'kyyyyyyyyyyk',
      '.kyyyyyyyyk.',
      '..kyyyyyyk..',
      '...kkkkkk...',
      '............',
    ],
    heart: [
      '.kkk.kkk.',
      'kwrrkwrrk',
      'krrrrrrrk',
      'krrrrrrrk',
      '.krrrrrk.',
      '..krrrk..',
      '...krk...',
      '....k....',
    ],
  };
  const spriteCache = new Map();
  // Returns a canvas with the sprite drawn in colours. `tint` replaces the body colours (enemies use their own colour).
  function sprite(name, tint) {
    const key = name + (tint ? tint.r : '');
    if (spriteCache.has(key)) return spriteCache.get(key);
    const rows = SPRITES[name];
    const cv = document.createElement('canvas');
    cv.width = rows[0].length;
    cv.height = rows.length;
    const g = cv.getContext('2d');
    const pal = Object.assign({
      k: '#0a1030', r: '#ff6fb5', d: '#b0186a', l: '#ffe0f2',
      w: '#ffffff', c: '#dff7ff', C: '#3d9bff', y: '#ffd166',
    }, tint || {});
    rows.forEach((row, y) => {
      [...row].forEach((ch, x) => {
        if (ch !== '.' && pal[ch]) { g.fillStyle = pal[ch]; g.fillRect(x, y, 1, 1); }
      });
    });
    spriteCache.set(key, cv);
    return cv;
  }

  const ENEMY_COLORS = ['#ff4fa3', '#33e07a', '#7aa7ff', '#ff9a3d'];

  const state = { mode: 'loading', mapName: null, msg: '', code: '', reason: '' };
  let role = 'solo';          // solo | host | client
  let localId = 'local';
  let roster = [];            // [{id, name, color}]
  let map = null, theme = {}, grid = [], W = 0, H = 0;
  let spawn = { tx: 1, ty: 1 }, goal = null, enemySpawns = [];
  let coins = [], takenCoins = new Set(), decor = [];
  let items = [], takenItems = new Set();
  let floaters = [], floaterSeq = 0, holes = [], holeTimer = 0; // power-up bubbles rising out of the holes
  let timer = STAGE_FRAMES;   // frames left in this stage (host decides, clients follow snapshots)
  let iceLeft = 0;            // frames of ice left (slows enemies)
  let players = [], enemies = [], bubbles = [], particles = [], bg = [], stars = [], events = [];
  let me = null;              // client: my predicted bubble
  let remoteInputs = {};      // host: {id: {input, t}}
  let cam = { x: 0, y: 0 }, shake = 0, frame = 0;
  let acc = 0, last = 0;
  let bubbleSeq = 0;
  const snapBuf = [];         // client: recent host snapshots, {t, s}
  let lastSnap = null;
  const held = { left: false, right: false, jump: false, shoot: false };

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, f) => a + (b - a) * f;
  const rnd = (a, b) => a + Math.random() * (b - a);
  const overlap = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  const circleHitsRect = (c, e) => {
    const nx = clamp(c.x, e.x, e.x + e.w), ny = clamp(c.y, e.y, e.y + e.h);
    const dx = c.x - nx, dy = c.y - ny;
    return dx * dx + dy * dy < c.r * c.r;
  };
  const findPlayer = id => players.find(p => p.id === id);
  const getName = () => (document.getElementById('name').value.trim() || 'Bubble').slice(0, 12);
  const setStatus = t => { document.getElementById('status').textContent = t || ''; };
  // Mix two hex colours (t=0 is a, t=1 is b)
  function mix(a, b, t) {
    const toRGB = h => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
    const A = toRGB(a), B = toRGB(b);
    const c = A.map((v, i) => Math.round(v + (B[i] - v) * t));
    return '#' + c.map(v => v.toString(16).padStart(2, '0')).join('');
  }

  // ---------- colour picker (saved on this device) ----------
  let pickedColor = 0;
  try { pickedColor = clamp(parseInt(localStorage.getItem('bmr-color'), 10) || 0, 0, 3); } catch (e) { /* no storage */ }
  function paintPicker() {
    document.querySelectorAll('#colors button').forEach(b => b.classList.toggle('sel', +b.dataset.color === pickedColor));
  }
  document.querySelectorAll('#colors button').forEach(b => {
    b.addEventListener('click', () => {
      pickedColor = +b.dataset.color;
      try { localStorage.setItem('bmr-color', String(pickedColor)); } catch (e) { /* ignore */ }
      paintPicker();
    });
  });
  paintPicker();

  // ---------- feel: shake, vibration ----------
  function buzz(pattern) {
    if (navigator.vibrate) { try { navigator.vibrate(pattern); } catch (e) { /* not allowed yet */ } }
  }
  function localPos() {
    const p = role === 'client' ? me : findPlayer(localId);
    return p ? { x: p.x + p.w / 2, y: p.y + p.h / 2 } : null;
  }
  // Shake strongest near the local player
  function impact(x, y, amount) {
    const lp = localPos();
    let k = 1;
    if (lp) k = clamp(1 - Math.hypot(lp.x - x, lp.y - y) / 240, 0, 1);
    shake = Math.max(shake, amount * k);
  }

  // ---------- map & level ----------
  function tileAt(tx, ty) {
    if (tx < 0 || tx >= W) return '#';
    if (ty < 0 || ty >= H) return '.';
    return grid[ty][tx];
  }
  const solidAt = (tx, ty) => { const c = tileAt(tx, ty); return c === '#' || c === '%'; };

  async function setMap(name) {
    state.mapName = name;
    state.mode = 'loading';
    map = null;
    const res = await fetch(`maps/${name}.json`, { cache: 'no-cache' });
    if (!res.ok) throw new Error(`Map "${name}" not found (HTTP ${res.status}).`);
    const data = await res.json();
    if (state.mapName !== name) return;
    map = data;
    theme = Object.assign({
      skyTop: '#1d2a9e', skyMid: '#7d6cf0', skyBottom: '#ffb3dc', tileTop: '#6af08a', tileFace: '#1f8a4c',
      tileShadow: '#0b4a2a', stone: '#4a5be0', stoneDark: '#222f9e', accent: '#ff6fb5',
      hillA: '#ff9fd6', hillB: '#3ddc84', hillC: '#1f9f6a', sun: '#ffe066',
    }, map.theme || {});
    decor = map.decor || [];
    buildGrid();
    buildBg();
    Music.play(map.music);
  }

  function buildGrid() {
    grid = map.tiles.map(row => row.split(''));
    W = Math.max(...grid.map(r => r.length));
    H = grid.length;
    grid = grid.map(r => { while (r.length < W) r.push('.'); return r; });
    spawn = null; goal = null; enemySpawns = []; coins = []; takenCoins = new Set();
    for (let ty = 0; ty < H; ty++) {
      for (let tx = 0; tx < W; tx++) {
        const c = grid[ty][tx];
        if (c === 'P') { if (!spawn) spawn = { tx, ty }; grid[ty][tx] = '.'; }
        else if (c === 'E') { enemySpawns.push({ tx, ty }); grid[ty][tx] = '.'; }
        else if (c === 'G') { goal = { tx, ty }; grid[ty][tx] = '.'; }
        else if (c === 'c') { coins.push({ tx, ty, k: `${tx},${ty}` }); grid[ty][tx] = '.'; }
      }
    }
    if (!spawn) spawn = { tx: 1, ty: Math.max(1, H - 2) };
    // Holes: gaps in the ground row. Power-up bubbles float out of them (see updateHoles).
    items = [];
    takenItems = new Set();
    holes = [];
    floaters = []; holeTimer = 0;
    const G = spawn.ty + 1;
    for (let tx = 1; tx < W - 1; tx++) {
      if (solidAt(tx, G)) continue;
      const last = holes[holes.length - 1];
      if (last && last.x1 === tx - 1) last.x1 = tx;
      else holes.push({ x0: tx, x1: tx, row: G });
    }
  }

  function resetLevel() {
    enemies = enemySpawns.map((s, i) => makeEnemy(s.tx, s.ty, i));
    bubbles = []; events = []; shake = 0; cam = { x: 0, y: 0 };
    takenCoins = new Set();
    takenItems = new Set();
    floaters = []; holeTimer = 0;
    timer = STAGE_FRAMES; iceLeft = 0;
    state.reason = '';
    players = roster.map((r, i) => makePlayer(r.id, r.name, i, r.color));
    state.mode = 'play';
  }

  function nextStage() {
    const keep = players.map(p => ({ id: p.id, score: p.score, lives: p.lives }));
    setMap(map.next).then(() => {
      if (!map) return;
      enemies = enemySpawns.map((s, i) => makeEnemy(s.tx, s.ty, i));
      bubbles = []; events = [];
      timer = STAGE_FRAMES; iceLeft = 0; state.reason = '';
      players = roster.map((r, i) => {
        const k = keep.find(x => x.id === r.id) || { score: 0, lives: MAX_TRIES };
        const p = makePlayer(r.id, r.name, i, r.color);
        p.score = k.score; p.lives = k.lives;
        return p;
      });
      state.mode = 'play';
    }).catch(e => returnToMenu(e.message));
  }

  // Start again from the first stage with fresh scores and tries
  function fullRestart() {
    setMap('map1').then(() => { if (map) resetLevel(); }).catch(e => returnToMenu(e.message));
  }

  function buildBg() {
    bg = [];
    stars = Array.from({ length: 30 }, () => ({
      x: Math.random() * VW, y: Math.random() * VH * 0.7, r: rnd(2.5, 4.5), p: Math.random() * 6,
    }));
    const layers = [
      { n: 12, speed: 0.15, scale: 0.6, alpha: 0.22 },
      { n: 8,  speed: 0.35, scale: 1.0, alpha: 0.3 },
      { n: 4,  speed: 0.7,  scale: 1.5, alpha: 0.16 },
    ];
    for (const L of layers) {
      for (let i = 0; i < L.n; i++) {
        bg.push({ x: Math.random() * VW * 3, y: Math.random() * VH, r: rnd(5, 11),
          speed: L.speed, scale: L.scale, alpha: L.alpha });
      }
    }
  }

  // ---------- entities ----------
  function placeAt(p, slot) {
    const sx = (slot % 3 - 1) * 14;
    p.x = spawn.tx * T + 2 + sx;
    p.y = spawn.ty * T + T - p.h;
    p.vx = 0; p.vy = 0; p.alive = true;
  }

  function makePlayer(id, name, slot, color = 0) {
    const p = {
      id, name, pal: PALETTE[(color | 0) % PALETTE.length],
      x: 0, y: 0, w: 14, h: 16, vx: 0, vy: 0,
      onGround: false, facing: 1, cool: 0, inv: 120, lives: MAX_TRIES, score: 0,
      alive: true, respawn: 0, coyote: 0, jumpBuf: 0,
      prev: { jump: false, shoot: false },
    };
    placeAt(p, slot);
    return p;
  }

  function respawn(p) {
    const slot = Math.max(0, roster.findIndex(r => r.id === p.id));
    placeAt(p, slot);
    p.inv = 120; p.coyote = 0; p.jumpBuf = 0;
    p.prev = { jump: false, shoot: false };
  }

  function makeEnemy(tx, ty, i) {
    const hue = (i * 97) % 360;
    return {
      id: i, x: tx * T + 2, y: ty * T + T - 12, w: 12, h: 12,
      vx: 0, vy: 0, dir: i % 2 ? -1 : 1, state: 'walk', bubble: null,
      color: ENEMY_COLORS[i % ENEMY_COLORS.length], hue,
      onGround: false, hitWall: false, chase: false,
    };
  }

  function moveEntity(e) {
    e.hitWall = false;
    e.x += e.vx;
    if (e.vx !== 0) {
      const top = Math.floor(e.y / T), bot = Math.floor((e.y + e.h - 0.01) / T);
      if (e.vx > 0) {
        const tx = Math.floor((e.x + e.w - 0.01) / T);
        for (let ty = top; ty <= bot; ty++) {
          if (solidAt(tx, ty)) { e.x = tx * T - e.w; e.vx = 0; e.hitWall = true; break; }
        }
      } else {
        const tx = Math.floor(e.x / T);
        for (let ty = top; ty <= bot; ty++) {
          if (solidAt(tx, ty)) { e.x = (tx + 1) * T; e.vx = 0; e.hitWall = true; break; }
        }
      }
    }
    e.y += e.vy;
    e.onGround = false;
    const left = Math.floor(e.x / T), right = Math.floor((e.x + e.w - 0.01) / T);
    if (e.vy > 0) {
      const ty = Math.floor((e.y + e.h - 0.01) / T);
      for (let tx = left; tx <= right; tx++) {
        if (solidAt(tx, ty)) { e.y = ty * T - e.h; e.vy = 0; e.onGround = true; break; }
      }
    } else if (e.vy < 0) {
      const ty = Math.floor(e.y / T);
      for (let tx = left; tx <= right; tx++) {
        if (solidAt(tx, ty)) { e.y = (ty + 1) * T; e.vy = 0; break; }
      }
    }
  }

  // Player physics. `predict` = true on clients: only movement and jumping, no shots/pickups/damage.
  function updatePlayer(p, inp, predict) {
    if (p.inv > 0) p.inv--;
    if (p.cool > 0) p.cool--;
    const dir = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
    p.vx += (dir * 1.9 - p.vx) * (p.onGround ? 0.4 : 0.2);
    if (dir) p.facing = dir;

    const jumpPressed = inp.jump && !p.prev.jump;
    if (p.onGround) p.coyote = 7; else if (p.coyote > 0) p.coyote--;
    if (jumpPressed) p.jumpBuf = 8; else if (p.jumpBuf > 0) p.jumpBuf--;
    if (p.jumpBuf > 0 && p.coyote > 0) {
      p.vy = -6.8; p.onGround = false; p.jumpBuf = 0; p.coyote = 0;
      emit('jump', p.x + p.w / 2, p.y + p.h, '#d8fbff', 6, 1);
    }
    if (!inp.jump && p.vy < 0) p.vy *= 0.6;
    p.vy = Math.min(p.vy + 0.27, 7);
    const wasAir = !p.onGround;
    const landing = p.vy;
    moveEntity(p);
    if (wasAir && p.onGround && landing > 3.5) {
      impact(p.x + p.w / 2, p.y + p.h, 2 + landing * 0.6);
      if (p.id === localId) buzz(10);
    }
    if (!predict) {
      if (inp.shoot && !p.prev.shoot && p.cool === 0) fireBubble(p);
      collectCoins(p);
      collectItems(p);
      if (p.y > H * T + 16) warp(p);
    }
    p.prev.jump = !!inp.jump;
    p.prev.shoot = !!inp.shoot;
  }

  function collectCoins(p) {
    for (const c of coins) {
      if (takenCoins.has(c.k)) continue;
      if (Math.abs(c.tx * T + 8 - (p.x + p.w / 2)) > 16 || Math.abs(c.ty * T + 8 - (p.y + p.h / 2)) > 16) continue;
      if (overlap(p, { x: c.tx * T + 4, y: c.ty * T + 4, w: 8, h: 8 })) {
        takenCoins.add(c.k);
        p.score += 10;
        emit('coin', c.tx * T + 8, c.ty * T + 8, '#ffe066', 8, 1.2);
        if (p.id === localId) buzz(8);
      }
    }
  }

  // Pac-Man style: falling down a hole pops you out of the sky above the level. No life is lost.
  function warp(p) {
    emit('none', p.x + p.w / 2, H * T - 4, p.pal.mid, 18, 2);
    p.y = -40; p.vy = 0; p.inv = 60;
    p.x = clamp(p.x, 2, W * T - p.w - 2);
  }

  // Bubbles float out of the holes, one power-up inside each. They drift up and pop away.
  function updateHoles() {
    holeTimer++;
    if (holeTimer % HOLE_SPAWN_FRAMES === 0) {
      for (const h of holes) {
        floaters.push({
          id: ++floaterSeq, kind: ITEM_KINDS[floaterSeq % ITEM_KINDS.length],
          x: (h.x0 + h.x1 + 1) / 2 * T, y: h.row * T - 6, life: 0, dead: false,
        });
      }
    }
    for (const f of floaters) {
      f.life++;
      f.y -= 0.45;
      f.x += Math.sin(f.life * 0.06 + f.id) * 0.3;
      if (f.life > FLOATER_LIFE || f.y < -24) f.dead = true;
    }
    floaters = floaters.filter(f => !f.dead);
  }

  // Power-up bubbles: ice slows enemies, clock adds time, heart adds a try
  function collectItems(p) {
    for (const f of floaters) {
      if (f.dead) continue;
      if (Math.hypot(f.x - (p.x + p.w / 2), f.y - (p.y + p.h / 2)) > 14) continue;
      f.dead = true;
      applyItem(f.kind, p, f.x, f.y);
    }
    floaters = floaters.filter(f => !f.dead);
  }

  function applyItem(kind, p, x, y) {
    if (kind === 'ice') iceLeft = ICE_FRAMES;
    else if (kind === 'clock') timer += CLOCK_FRAMES;
    else if (kind === 'heart') p.lives = Math.min(MAX_LIVES, p.lives + 1);
    emit('coin', x, y, ITEM_COLORS[kind], 12, 1.8);
    if (p.id === localId) buzz([10, 20, 10]);
  }

  // Pause: solo pauses on the spot. In a room the host pauses for everyone (anyone can ask).
  function togglePause() {
    if (role === 'client') { Net.send({ t: 'send', to: 'host', data: { t: 'pause' } }); return; }
    if (state.mode === 'play') state.mode = 'paused';
    else if (state.mode === 'paused') state.mode = 'play';
  }

  function fireBubble(p) {
    const cx = p.x + p.w / 2, cy = p.y + p.h / 2 - 2;
    const bx = cx + p.facing * 10;
    bubbles.push({
      id: ++bubbleSeq, x: bx, y: cy, vx: p.facing * 2.8, vy: 0, r: 10,
      mode: 'fly', t: 0, life: 0, enemy: null, owner: p.id, dead: false, pal: p.pal,
    });
    p.cool = 14;
    emit('shoot', bx, cy, '#ffd6ef', 4, 1);
  }

  function die(p) {
    if (!p.alive || p.inv > 0) return;
    p.lives--;
    p.alive = false;
    p.respawn = 90;
    emit('die', p.x + p.w / 2, p.y + p.h / 2, p.pal.mid, 24, 2.5);
    if (p.id === localId) buzz([60, 40, 60]);
  }

  // Closest player still alive (chasers go for them)
  function nearestPlayer(e) {
    let best = null, bd = Infinity;
    for (const p of players) {
      if (!p.alive) continue;
      const d = Math.abs(p.x - e.x) + Math.abs(p.y - e.y) * 0.5;
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  }

  function updateEnemies() {
    const chasing = timer <= CHASE_FRAMES;
    const slow = iceLeft > 0 ? ICE_SLOW : 1;
    for (const e of enemies) {
      if (e.state === 'trapped') {
        if (e.bubble) { e.x = e.bubble.x - e.w / 2; e.y = e.bubble.y - e.h / 2; }
        continue;
      }
      if (e.state !== 'walk') continue;
      e.chase = chasing;
      if (chasing) {
        // Run at the nearest player, across any platform. Jump walls and ledges that lead up to them.
        const t = nearestPlayer(e);
        if (t && Math.abs(t.x - e.x) > 3) e.dir = t.x > e.x ? 1 : -1;
        e.vx = e.dir * CHASE_SPEED * slow;
        const footY = Math.floor((e.y + e.h - 2) / T);
        const aheadX = Math.floor((e.dir > 0 ? e.x + e.w + 1 : e.x - 1) / T);
        const wall = solidAt(aheadX, footY - 1);
        const above = t && t.y + t.h < e.y - 8 && Math.abs(t.x - e.x) < 40;
        if (e.onGround && (wall || above)) e.vy = -6.6;
      } else {
        e.vx = e.dir * 0.5 * slow;
      }
      e.vy = Math.min(e.vy + 0.27, 7);
      moveEntity(e);
      if (!chasing) {
        if (e.hitWall) e.dir *= -1;
        else if (e.onGround) {
          const ax = e.dir > 0 ? e.x + e.w + 2 : e.x - 2;
          if (!solidAt(Math.floor(ax / T), Math.floor((e.y + e.h + 2) / T))) e.dir *= -1;
        }
      }
      if (e.y > H * T + 40) { e.y = -40; e.vy = 0; } // Pac-Man style: falls out of a hole, comes back from the sky
      for (const p of players) {
        if (p.alive && p.inv === 0 && overlap(e, p)) die(p);
      }
    }
    enemies = enemies.filter(e => e.state !== 'dead');
  }

  function updateBubbles() {
    for (const b of bubbles) {
      if (b.dead) continue;
      b.t++;
      if (b.mode === 'fly') {
        b.x += b.vx;
        const probe = b.x + Math.sign(b.vx) * (b.r + 1);
        if (b.t > 42 || solidAt(Math.floor(probe / T), Math.floor(b.y / T))) {
          b.mode = 'float'; b.vx = 0;
        }
        if (!b.enemy) {
          for (const e of enemies) {
            if (e.state === 'walk' && circleHitsRect(b, e)) {
              e.state = 'trapped'; e.bubble = b; b.enemy = e;
              b.mode = 'float'; b.vx = 0;
              break;
            }
          }
        }
      } else {
        b.life++;
        b.x += Math.sin(b.life * 0.07) * 0.25;
        b.y -= 0.45;
        if (b.life > 360 || b.y < -12) popBubble(b, null);
      }
    }
    for (const b of bubbles) {
      if (b.dead || b.mode !== 'float') continue;
      for (const p of players) {
        if (p.alive && Math.hypot(p.x + p.w / 2 - b.x, p.y + p.h / 2 - b.y) < b.r + 8) {
          popBubble(b, p.id);
          break;
        }
      }
    }
    bubbles = bubbles.filter(b => !b.dead);
  }

  function popBubble(b, byId) {
    if (b.dead) return;
    b.dead = true;
    emit('pop', b.x, b.y, '#ffd6ef', 18, 1.6);
    if (b.enemy) {
      const e = b.enemy;
      e.state = 'dead'; e.bubble = null;
      emit('pop', b.x, b.y, e.color, 14, 2);
      if (byId) { const p = findPlayer(byId); if (p) p.score += 100; }
    } else if (byId) {
      const p = findPlayer(byId); if (p) p.score += 10;
    }
    if (byId === localId) buzz(25);
  }

  function checkGoal() {
    if (!goal || !enemies.every(e => e.state === 'dead')) return;
    const box = { x: goal.tx * T + 3, y: goal.ty * T, w: 10, h: T };
    if (players.some(p => p.alive && overlap(p, box))) {
      state.mode = 'clear';
      for (const p of players) if (p.alive) p.score += 500;
      Sfx.win();
      if (localId) buzz([30, 30, 30, 30, 80]);
    }
  }

  function checkOver() {
    if (players.length && players.every(p => !p.alive && p.lives <= 0)) {
      state.mode = 'over';
      state.reason = 'tries';
    }
  }

  function updateCamera(instant) {
    if (!map) return;
    const f = role === 'client' ? me : findPlayer(localId);
    if (!f) return;
    const look = f.facing * 36;
    const tx = clamp(f.x + f.w / 2 + look - VW / 2, 0, Math.max(0, W * T - VW));
    const ty = clamp(f.y + f.h / 2 - VH * 0.45, 0, Math.max(0, H * T - VH));
    const k = instant ? 1 : 0.14;
    cam.x += (tx - cam.x) * k;
    cam.y += (ty - cam.y) * k;
  }

  // ---------- particles & effects ----------
  function burst(x, y, color, n = 12, speed = 1.6) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = Math.random() * speed;
      particles.push({
        x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 0.6,
        z: Math.random(), life: 0, max: 28 + Math.random() * 26,
        color, size: 1.2 + Math.random() * 2.4,
      });
    }
  }

  function sfx(k) {
    if (k === 'shoot') Sfx.shoot();
    else if (k === 'pop') Sfx.pop();
    else if (k === 'jump') Sfx.jump();
    else if (k === 'die') Sfx.hurt();
    else if (k === 'coin') Sfx.coin();
    else if (k === 'win') Sfx.win();
  }

  // Visuals and sounds for every game event. Host queues them for clients; jump is predicted locally.
  function emit(k, x, y, color, n = 12, speed = 1.6) {
    burst(x, y, color, n, speed);
    sfx(k);
    if (k === 'die') impact(x, y, 14);
    else if (k === 'pop') impact(x, y, 5);
    else if (k === 'coin') impact(x, y, 1);
    else if (k === 'jump') impact(x, y, 0);
    if (role === 'host' && k !== 'jump') events.push({ k, x, y, c: color, n, s: speed });
  }

  function updateParticles() {
    for (const p of particles) {
      p.x += p.vx; p.y += p.vy; p.vy += 0.05; p.vx *= 0.98; p.life++;
    }
    particles = particles.filter(p => p.life < p.max);
  }

  // ---------- host / solo simulation ----------
  function remoteInputFor(id) {
    const r = remoteInputs[id];
    if (!r || performance.now() - r.t > 400) return {};
    return r.input;
  }

  function tick() {
    if (state.mode !== 'play' && state.mode !== 'clear') return;
    frame++;
    if (state.mode === 'clear') {
      if (frame % 14 === 0) {
        emit('none', rnd(20, VW - 20) + cam.x, rnd(20, VH - 40) + cam.y, `hsl(${rnd(0, 360)} 90% 70%)`, 14, 2.2);
      }
      updateCamera();
      return;
    }
    timer--;
    if (iceLeft > 0) iceLeft--;
    updateHoles();
    if (timer <= 0) {
      timer = 0;
      state.mode = 'over';
      state.reason = 'time';
      return;
    }
    for (const p of players) {
      if (p.alive) {
        const inp = (role === 'solo' || p.id === localId) ? held : remoteInputFor(p.id);
        updatePlayer(p, inp, false);
      } else if (p.lives > 0 && --p.respawn <= 0) {
        respawn(p);
      }
    }
    updateEnemies();
    updateBubbles();
    checkGoal();
    checkOver();
    updateCamera();
  }

  // ---------- client: prediction + interpolation ----------
  function snapshotNow(s) {
    snapBuf.push({ t: performance.now(), s });
    while (snapBuf.length > 30) snapBuf.shift();
  }

  // Build the interpolated picture for remote players, enemies and bubbles
  function interpolate() {
    if (!snapBuf.length) return null;
    const rt = performance.now() - INTERP_MS;
    let a = snapBuf[0], b = snapBuf[0], f = 0;
    if (rt >= snapBuf[snapBuf.length - 1].t) {
      a = b = snapBuf[snapBuf.length - 1];
    } else {
      for (let i = 0; i < snapBuf.length - 1; i++) {
        if (snapBuf[i].t <= rt && snapBuf[i + 1].t >= rt) {
          a = snapBuf[i]; b = snapBuf[i + 1];
          f = (rt - a.t) / Math.max(1, b.t - a.t);
          break;
        }
      }
    }
    return { a: a.s, b: b.s, f };
  }

  function renderFromHost() {
    const it = interpolate();
    if (!it) return;
    const { a, b, f } = it;
    const remotes = b.players.filter(p => p.id !== localId).map(pb => {
      const pa = a.players.find(q => q.id === pb.id) || pb;
      return Object.assign({}, pb, { x: lerp(pa.x, pb.x, f), y: lerp(pa.y, pb.y, f), w: 14, h: 16 });
    });
    players = me ? [me, ...remotes] : remotes;
    enemies = b.enemies.map(eb => {
      const ea = a.enemies.find(q => q.id === eb.id) || eb;
      return Object.assign({}, eb, { x: lerp(ea.x, eb.x, f), y: lerp(ea.y, eb.y, f) });
    });
    bubbles = b.bubbles.map(bb => {
      const ba = a.bubbles.find(q => q.id === bb.id) || bb;
      return Object.assign({}, bb, { x: lerp(ba.x, bb.x, f), y: lerp(ba.y, bb.y, f) });
    });
  }

  function clientTick() {
    frame++;
    if (me && map && state.mode === 'play') {
      const pred = { left: held.left, right: held.right, jump: held.jump, shoot: false };
      if (me.alive) updatePlayer(me, pred, true);
    }
    renderFromHost();
    updateCamera();
  }

  // Host state -> my predicted bubble: gentle correction, hard snap when far or dead/alive changed
  function reconcileMe(sp) {
    if (!me) {
      me = Object.assign(makePlayer(sp.id, sp.name, 0), sp, { prev: { jump: false, shoot: false }, coyote: 0, jumpBuf: 0, cool: 0 });
      return;
    }
    const wasAlive = me.alive;
    const dx = sp.x - me.x, dy = sp.y - me.y;
    if (!sp.alive || !wasAlive || Math.hypot(dx, dy) > 40) {
      me.x = sp.x; me.y = sp.y; me.vx = sp.vx; me.vy = sp.vy;
    } else {
      me.x += dx * 0.25; me.y += dy * 0.25;
    }
    if (wasAlive && !sp.alive) impact(sp.x + sp.w / 2, sp.y + sp.h / 2, 14);
    Object.assign(me, { alive: sp.alive, inv: sp.inv, lives: sp.lives, score: sp.score, pal: sp.pal, name: sp.name });
  }

  // ---------- snapshots (host -> clients) ----------
  function makeSnap() {
    return {
      t: 'snap',
      map: state.mapName,
      mode: state.mode,
      reason: state.reason,
      timer,
      iceLeft,
      goal,
      taken: [...takenCoins],
      titems: [...takenItems],
      fl: floaters.map(f => ({ id: f.id, kind: f.kind, x: f.x, y: f.y })),
      players: players.map(p => ({
        id: p.id, name: p.name, pal: p.pal, x: p.x, y: p.y, vx: p.vx, vy: p.vy,
        facing: p.facing, alive: p.alive, inv: p.inv, lives: p.lives,
        score: p.score, onGround: p.onGround, w: p.w, h: p.h,
      })),
      enemies: enemies.map(e => ({
        id: e.id, x: e.x, y: e.y, w: e.w, h: e.h, dir: e.dir, state: e.state,
        color: e.color, hue: e.hue, chase: e.chase,
      })),
      bubbles: bubbles.map(b => ({ id: b.id, x: b.x, y: b.y, r: b.r, mode: b.mode, t: b.t, pal: b.pal })),
      events: events.splice(0),
    };
  }

  function applySnap(s) {
    if (s.map && s.map !== state.mapName) {
      setMap(s.map).catch(e => setStatus(e.message));
    }
    state.mode = s.mode;
    state.reason = s.reason || '';
    timer = s.timer;
    iceLeft = s.iceLeft || 0;
    goal = s.goal;
    takenCoins = new Set(s.taken || []);
    takenItems = new Set(s.titems || []);
    floaters = s.fl || [];
    snapshotNow(s);
    lastSnap = s;
    const mine = s.players.find(p => p.id === localId);
    if (mine) reconcileMe(mine);
    for (const ev of s.events || []) {
      burst(ev.x, ev.y, ev.c, ev.n, ev.s);
      sfx(ev.k);
      if (ev.k === 'die') impact(ev.x, ev.y, 14);
      else if (ev.k === 'pop') impact(ev.x, ev.y, 5);
    }
  }

  // ---------- rendering ----------
  // Rounded-rectangle path (works on every browser)
  function rrect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  // Four-point sparkle
  function drawSparkle(x, y, r, a) {
    ctx.fillStyle = `rgba(255,255,255,${a})`;
    ctx.beginPath();
    ctx.moveTo(x, y - r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.quadraticCurveTo(x, y, x, y + r);
    ctx.quadraticCurveTo(x, y, x - r, y);
    ctx.quadraticCurveTo(x, y, x, y - r);
    ctx.fill();
  }

  function drawSky() {
    // retro banded sky: hard colour steps instead of a smooth gradient
    const BANDS = 16;
    for (let i = 0; i < BANDS; i++) {
      const t = i / (BANDS - 1);
      ctx.fillStyle = t < 0.55 ? mix(theme.skyTop, theme.skyMid, t / 0.55) : mix(theme.skyMid, theme.skyBottom, (t - 0.55) / 0.45);
      ctx.fillRect(0, Math.floor(i * VH / BANDS), VW, Math.ceil(VH / BANDS) + 1);
    }
    // sun: soft halo rings and a bright disc
    const sx = VW - 84, sy = 56;
    for (let i = 3; i >= 1; i--) {
      ctx.fillStyle = `rgba(255,236,160,${0.06 * i})`;
      ctx.beginPath(); ctx.arc(sx, sy, 14 + i * 14, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = theme.sun;
    ctx.beginPath(); ctx.arc(sx, sy, 17, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.beginPath(); ctx.arc(sx - 5, sy - 5, 6, 0, Math.PI * 2); ctx.fill();
    // twinkling stars (slow parallax)
    for (const s of stars) {
      const x = (((s.x - cam.x * 0.05) % VW) + VW) % VW;
      const y = s.y - cam.y * 0.03;
      const tw = 0.5 + 0.5 * Math.sin(frame * 0.05 + s.p);
      drawSparkle(x, y, s.r * (0.6 + tw * 0.6), 0.3 + tw * 0.5);
    }
    // ambient bubbles (parallax)
    const wrapW = VW * 3;
    for (const b of bg) {
      const x = ((((b.x - cam.x * b.speed) % wrapW) + wrapW) % wrapW) - 40;
      const y = (((b.y - cam.y * b.speed * 0.5) % VH) + VH) % VH;
      drawBubble(x, y, b.r * b.scale, frame, b.alpha);
    }
  }

  function cloudPath(x, y, s) {
    ctx.beginPath();
    ctx.arc(x, y, 12 * s, 0, Math.PI * 2);
    ctx.arc(x + 14 * s, y - 6 * s, 15 * s, 0, Math.PI * 2);
    ctx.arc(x + 30 * s, y, 11 * s, 0, Math.PI * 2);
    ctx.rect(x - 8 * s, y, 46 * s, 8 * s);
  }

  function drawClouds() {
    for (const d of decor) {
      if (d.type !== 'cloud') continue;
      const x = d.x * T - cam.x * 0.4, y = d.y * T - cam.y * 0.2;
      if (x < -120 || x > VW + 120) continue;
      const s = d.s || 1;
      // soft shadow underneath, white body, then a bright top highlight
      ctx.fillStyle = 'rgba(255,160,215,0.45)';
      cloudPath(x, y + 3 * s, s); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.94)';
      cloudPath(x, y, s); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,1)';
      ctx.beginPath(); ctx.arc(x + 12 * s, y - 6 * s, 5 * s, 0, Math.PI * 2); ctx.fill();
    }
  }

  function drawHills() {
    const layers = [
      { speed: 0.12, base: 186, amp: 46, color: theme.hillA, k: 0.016, a: 0.8 },
      { speed: 0.22, base: 204, amp: 34, color: theme.hillB, k: 0.021, a: 0.92 },
      { speed: 0.36, base: 222, amp: 20, color: theme.hillC, k: 0.03, a: 1 },
    ];
    layers.forEach((L, li) => {
      const g = ctx.createLinearGradient(0, L.base - L.amp * 1.4, 0, VH);
      g.addColorStop(0, L.color);
      g.addColorStop(1, 'rgba(10,16,48,0.9)');
      const pts = [];
      for (let x = 0; x <= VW; x += 6) {
        const wx = x + cam.x * L.speed;
        const y = L.base - L.amp * (0.5 + 0.5 * Math.sin(wx * L.k)) - L.amp * 0.35 * Math.sin(wx * L.k * 2.3 + li);
        pts.push([x, y]);
      }
      ctx.globalAlpha = L.a;
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(0, VH);
      for (const [x, y] of pts) ctx.lineTo(x, y);
      ctx.lineTo(VW, VH);
      ctx.closePath();
      ctx.fill();
      // soft highlight along the ridge
      ctx.strokeStyle = 'rgba(255,255,255,0.3)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y + 1) : ctx.moveTo(x, y + 1)));
      ctx.stroke();
      ctx.globalAlpha = 1;
    });
  }

  function drawDecorWorld() {
    for (const d of decor) {
      if (d.type === 'cloud') continue;
      const x = d.x * T, y = d.y * T;
      if (x < cam.x - 40 || x > cam.x + VW + 40) continue;
      if (d.type === 'tree') {
        // trunk with a shaded side
        ctx.fillStyle = '#7a3f6e';
        ctx.fillRect(x + 6, y - 22, 4, 22);
        ctx.fillStyle = '#5a2b52';
        ctx.fillRect(x + 9, y - 22, 1, 22);
        // canopy: shadow layer, then lit layer, then highlight
        ctx.fillStyle = '#2fae5c';
        ctx.beginPath(); ctx.arc(x + 8, y - 28, 12, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(x + 3, y - 33, 7, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(x + 13, y - 34, 7, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#5be36b';
        ctx.beginPath(); ctx.arc(x + 7, y - 31, 9, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.35)';
        ctx.beginPath(); ctx.arc(x + 4, y - 35, 2.6, 0, Math.PI * 2); ctx.fill();
        // pink blossoms
        ctx.fillStyle = '#ff8fcf';
        ctx.beginPath(); ctx.arc(x + 4, y - 34, 2, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(x + 12, y - 30, 2.2, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(x + 9, y - 40, 1.8, 0, Math.PI * 2); ctx.fill();
      } else if (d.type === 'flower') {
        ctx.strokeStyle = '#3ddc84';
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(x + 8, y); ctx.lineTo(x + 8, y - 6); ctx.stroke();
        ctx.fillStyle = d.c || '#ff8fcf';
        for (let i = 0; i < 5; i++) {
          const a = i * Math.PI * 2 / 5 - Math.PI / 2;
          ctx.beginPath(); ctx.arc(x + 8 + Math.cos(a) * 2.2, y - 7 + Math.sin(a) * 2.2, 1.6, 0, Math.PI * 2); ctx.fill();
        }
        ctx.fillStyle = '#fff6b0';
        ctx.beginPath(); ctx.arc(x + 8, y - 7, 1.3, 0, Math.PI * 2); ctx.fill();
      }
    }
  }

  const hexA = (h, a) => {
    const n = parseInt(h.slice(1), 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
  };

  // A bubble in a player's colour: light centre, mid body, dark rim, with a glossy highlight
  function drawTintedBubble(x, y, r, t, a, tint) {
    const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
    g.addColorStop(0, `rgba(255,255,255,${0.95 * a})`);
    g.addColorStop(0.3, hexA(tint.light, 0.85 * a));
    g.addColorStop(0.7, hexA(tint.mid, 0.7 * a));
    g.addColorStop(1, hexA(tint.dark, 0.95 * a));
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = hexA(tint.light, 0.95 * a);
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(t * 0.03);
    ctx.scale(1, 0.45);
    ctx.strokeStyle = `rgba(255,255,255,${0.85 * a})`;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(0, 0, r * 0.7, -2.4, -1.2); ctx.stroke();
    ctx.restore();
    ctx.fillStyle = `rgba(255,255,255,${0.95 * a})`;
    ctx.beginPath(); ctx.arc(x - r * 0.4, y - r * 0.45, r * 0.14, 0, Math.PI * 2); ctx.fill();
  }

  function drawBubble(x, y, r, t, a = 1, tint = null) {
    if (tint) return drawTintedBubble(x, y, r, t, a, tint);
    const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
    g.addColorStop(0, `rgba(255,255,255,${0.95 * a})`);
    g.addColorStop(0.4, `rgba(255,190,230,${0.3 * a})`);
    g.addColorStop(0.8, `rgba(110,170,255,${0.28 * a})`);
    g.addColorStop(1, `rgba(40,80,220,${0.75 * a})`);
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = `rgba(255,220,245,${0.85 * a})`;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(t * 0.03);
    ctx.scale(1, 0.45);
    ctx.strokeStyle = `rgba(255,255,255,${0.75 * a})`;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(0, 0, r * 0.7, -2.4, -1.2); ctx.stroke();
    ctx.restore();
    ctx.fillStyle = `rgba(255,255,255,${0.95 * a})`;
    ctx.beginPath(); ctx.arc(x - r * 0.4, y - r * 0.45, r * 0.14, 0, Math.PI * 2); ctx.fill();
  }

  function shadow(x, y, rx, a) {
    ctx.fillStyle = `rgba(10,16,48,${a})`;
    ctx.beginPath(); ctx.ellipse(x, y, rx, 2, 0, 0, Math.PI * 2); ctx.fill();
  }

  function drawTiles() {
    const x0 = Math.max(0, Math.floor(cam.x / T) - 1), x1 = Math.min(W - 1, Math.floor((cam.x + VW) / T) + 1);
    const y0 = Math.max(0, Math.floor(cam.y / T) - 1), y1 = Math.min(H - 1, Math.floor((cam.y + VH) / T) + 1);
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        const c = tileAt(tx, ty);
        if (c !== '#' && c !== '%') continue;
        const x = tx * T, y = ty * T;
        const stone = c === '%';
        const above = solidAt(tx, ty - 1);
        if (stone) {
          // stone block: brick seams, light top edge, soft bottom shade
          ctx.fillStyle = theme.stone;
          ctx.fillRect(x, y, T, T);
          ctx.fillStyle = theme.stoneDark;
          ctx.fillRect(x, y + 7, T, 1);
          ctx.fillRect(x + ((ty % 2) ? 4 : 10), y, 1, 7);
          ctx.fillRect(x + ((ty % 2) ? 12 : 6), y + 8, 1, 8);
          ctx.fillStyle = 'rgba(255,255,255,0.14)';
          ctx.fillRect(x + 1, y + 1, T - 2, 1);
          ctx.fillStyle = 'rgba(10,16,48,0.28)';
          ctx.fillRect(x, y + T - 2, T, 2);
          if (!above) { ctx.fillStyle = 'rgba(255,255,255,0.4)'; ctx.fillRect(x, y, T, 1); }
        } else {
          // dirt face with speckles and a shaded bottom
          ctx.fillStyle = theme.tileFace;
          ctx.fillRect(x, y, T, T);
          ctx.fillStyle = 'rgba(0,0,0,0.14)';
          ctx.fillRect(x + ((tx * 7 + ty * 3) % 10) + 2, y + ((tx * 5 + ty * 11) % 9) + 5, 2, 2);
          ctx.fillStyle = 'rgba(255,255,255,0.07)';
          ctx.fillRect(x + ((tx * 3 + ty) % 9) + 1, y + ((tx * 11 + ty * 5) % 8) + 3, 3, 1);
          ctx.fillStyle = 'rgba(10,16,48,0.22)';
          ctx.fillRect(x, y + T - 3, T, 3);
          if (!above) {
            // grass cap with a light edge and little tufts
            ctx.fillStyle = theme.tileTop;
            ctx.fillRect(x, y, T, 5);
            ctx.fillStyle = 'rgba(255,255,255,0.5)';
            ctx.fillRect(x, y, T, 1);
            if ((tx * 5) % 3 === 0) {
              const ox = x + 2 + (tx % 4) * 3;
              ctx.fillStyle = theme.tileTop;
              ctx.beginPath(); ctx.moveTo(ox, y + 5); ctx.lineTo(ox + 1.5, y + 8); ctx.lineTo(ox + 3, y + 5); ctx.fill();
            }
            if ((tx * 7 + ty * 3) % 5 === 0) {
              ctx.fillStyle = theme.accent;
              ctx.beginPath(); ctx.arc(x + 4 + ((tx * 5) % 8), y - 1, 1.6, 0, Math.PI * 2); ctx.fill();
            }
          }
        }
        if (!solidAt(tx, ty + 1)) { // depth lip under exposed edges
          ctx.fillStyle = stone ? theme.stoneDark : theme.tileShadow;
          ctx.fillRect(x, y + T, T, 3);
        }
        if (!solidAt(tx - 1, ty)) { ctx.fillStyle = 'rgba(0,0,0,0.2)'; ctx.fillRect(x, y, 2, T); }
        if (!solidAt(tx + 1, ty)) { ctx.fillStyle = 'rgba(0,0,0,0.28)'; ctx.fillRect(x + T - 2, y, 2, T); }
      }
    }
  }

  function drawCoins() {
    for (const c of coins) {
      if (takenCoins.has(c.k)) continue;
      const x = c.tx * T + 8, y = c.ty * T + 8;
      if (x < cam.x - 20 || x > cam.x + VW + 20) continue;
      const bob = Math.sin(frame * 0.1 + c.tx) * 1.2;
      const w = Math.max(1.5, 5 * Math.abs(Math.cos(frame * 0.08 + c.tx)));
      ctx.fillStyle = 'rgba(255,111,181,0.5)';
      ctx.beginPath(); ctx.ellipse(x, y + bob, w + 1.5, 6.5, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffe066';
      ctx.beginPath(); ctx.ellipse(x, y + bob, w, 5, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.fillRect(x - w * 0.4, y + bob - 3, 1, 1.5);
    }
  }

  // Power-up bubbles floating out of the holes: a glass bubble with the item inside
  function drawItems() {
    for (const f of floaters) {
      const cx = f.x, cy = f.y;
      if (cx < cam.x - 24 || cx > cam.x + VW + 24 || cy < cam.y - 24 || cy > cam.y + VH + 24) continue;
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = ITEM_COLORS[f.kind];
      ctx.globalAlpha = 0.25;
      ctx.beginPath(); ctx.arc(cx, cy, 13 + Math.sin(frame * 0.1 + f.id) * 1.5, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      drawBubble(cx, cy, 10, frame, 0.9);
      const img = sprite(f.kind);
      ctx.drawImage(img, Math.round(cx - img.width / 2), Math.round(cy - img.height / 2));
    }
  }

  function drawGoal() {
    if (!goal) return;
    const gx = goal.tx * T + 8, gy = goal.ty * T;
    const on = enemies.every(e => e.state === 'dead');
    const pulse = 0.5 + 0.5 * Math.sin(frame * 0.12);
    ctx.fillStyle = '#e6edff';
    ctx.fillRect(gx - 1, gy - 36, 2, 36);
    ctx.fillStyle = on ? '#ff6fb5' : '#8a4f7a';
    ctx.beginPath();
    ctx.moveTo(gx + 1, gy - 36);
    ctx.lineTo(gx + 16 + Math.sin(frame * 0.2) * 2, gy - 31);
    ctx.lineTo(gx + 1, gy - 26);
    ctx.fill();
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = `rgba(255,111,181,${(on ? 0.4 : 0.1) * pulse})`;
    ctx.beginPath(); ctx.arc(gx, gy - 8, 14 + pulse * 4, 0, Math.PI * 2); ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
    if (on) drawSparkle(gx, gy - 44 + Math.sin(frame * 0.1) * 1.5, 3 + pulse * 1.5, 0.9);
  }

  function drawEnemy(e) {
    if (e.state === 'dead') return;
    const cx = e.x + e.w / 2, cy = e.y + e.h / 2;
    if (e.state === 'walk') shadow(cx, e.y + e.h + 1, 6, 0.3);
    const bob = e.state === 'walk' ? Math.sin(frame * 0.25 + e.hue) * 0.6 : 0;
    const tint = { r: e.color, d: mix(e.color, '#0a1030', 0.45), l: mix(e.color, '#ffffff', 0.6) };
    ctx.drawImage(sprite(e.chase ? 'angry' : 'mon', tint), Math.round(e.x), Math.round(e.y + bob));
    if (iceLeft > 0 && e.state === 'walk') {
      ctx.fillStyle = 'rgba(159,232,255,0.35)';
      ctx.beginPath(); ctx.arc(cx, cy + bob, 9, 0, Math.PI * 2); ctx.fill();
    }
  }

  function drawPlayer(p) {
    if (!p.alive && p.lives > 0 && Math.floor(p.respawn / 6) % 2 === 0) return;
    if (p.alive && p.inv > 0 && Math.floor(p.inv / 4) % 2 === 0) return;
    const cx = p.x + p.w / 2, cy = p.y + p.h / 2;
    const f = p.facing || 1;
    const stretch = clamp((p.vy || 0) * 0.03, -0.15, 0.2);
    const rx = 8 * (1 - stretch * 0.6), ry = 8 * (1 + stretch);
    if (p.onGround && p.alive) shadow(cx, p.y + p.h + 1, 8, 0.35);

    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.35;
    ctx.fillStyle = p.pal.mid;
    ctx.beginPath(); ctx.arc(cx, cy, 14 + Math.sin(frame * 0.2), 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';

    ctx.fillStyle = '#ffd166';
    ctx.beginPath();
    ctx.moveTo(cx - f * 2 - 3, cy - ry + 2);
    ctx.lineTo(cx - f * 2 - 1, cy - ry - 4);
    ctx.lineTo(cx - f * 2 + 2, cy - ry + 1);
    ctx.fill();

    const g = ctx.createRadialGradient(cx - f * 2.5, cy - 3, 1, cx, cy, rx + 2);
    g.addColorStop(0, p.pal.light);
    g.addColorStop(0.35, p.pal.mid);
    g.addColorStop(1, p.pal.dark);
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#0a1030'; ctx.lineWidth = 1; ctx.stroke();

    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    ctx.beginPath(); ctx.ellipse(cx + f, cy + 2.5, rx * 0.5, ry * 0.45, 0, 0, Math.PI * 2); ctx.fill();

    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.arc(cx + f * 2.5, cy - 1.5, 2.3, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#0a1030';
    ctx.beginPath(); ctx.arc(cx + f * 3.2, cy - 1.5, 1.2, 0, Math.PI * 2); ctx.fill();

    ctx.strokeStyle = 'rgba(255,255,255,0.7)';
    ctx.beginPath(); ctx.ellipse(cx, cy, rx - 1, ry - 1, 0, Math.PI * 1.1, Math.PI * 1.6); ctx.stroke();

    if (role !== 'solo') {
      ctx.font = 'bold 7px "Press Start 2P", monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(10,16,48,0.7)';
      ctx.fillText(p.name, cx + 0.5, p.y - 5.5);
      ctx.fillStyle = '#fff';
      ctx.fillText(p.name, cx, p.y - 6);
      ctx.textAlign = 'left';
    }
  }

  function drawBubbleFull(b) {
    drawBubble(b.x, b.y, b.r + (b.mode === 'float' ? Math.sin(frame * 0.2) * 0.5 : 0), frame, 1, b.pal || null);
  }

  function drawParticles() {
    ctx.globalCompositeOperation = 'lighter';
    for (const p of particles) {
      const k = p.life / p.max;
      const s = p.size / (1 + p.z * 1.4);
      ctx.globalAlpha = 1 - k;
      ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.arc(p.x, p.y - p.z * 3, s, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  // Small glass pill used by the HUD
  function pill(x, y, w, h, stroke = 'rgba(255,111,181,0.75)') {
    rrect(x, y, w, h, h / 2);
    ctx.fillStyle = 'rgba(10,16,48,0.55)';
    ctx.fill();
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  function drawHUD() {
    const me2 = role === 'client' ? me : findPlayer(localId);
    const lives = me2 ? me2.lives : 0;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';

    // score
    pill(6, 6, 124, 22);
    ctx.font = 'bold 11px "Press Start 2P", monospace';
    ctx.fillStyle = '#fff';
    ctx.fillText(`SCORE ${me2 ? me2.score : 0}`, 16, 17.5);

    // tries as hearts (dimmed when used up)
    const slots = Math.max(MAX_TRIES, lives);
    pill(6, 32, 60 + slots * 19, 22);
    ctx.font = 'bold 9px "Press Start 2P", monospace';
    ctx.fillStyle = '#ffd6ef';
    ctx.fillText('TRIES', 14, 43.5);
    const heart = sprite('heart');
    for (let i = 0; i < slots; i++) {
      ctx.globalAlpha = i < lives ? 1 : 0.22;
      ctx.drawImage(heart, 58 + i * 19, 35, 18, 16);
    }
    ctx.globalAlpha = 1;

    // ice indicator
    if (iceLeft > 0) {
      pill(6, 58, 88, 20, 'rgba(159,232,255,0.9)');
      ctx.font = 'bold 9px "Press Start 2P", monospace';
      ctx.fillStyle = '#9fe8ff';
      ctx.fillText(`ICE ${Math.ceil(iceLeft / 60)}s`, 16, 68);
    }

    // timer (top right): pulses red once they are chasing
    const secs = Math.ceil(timer / 60);
    const tlabel = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
    ctx.font = 'bold 12px "Press Start 2P", monospace';
    const tw = ctx.measureText(tlabel).width + 34;
    const urgent = timer <= CHASE_FRAMES;
    const pulse = 0.5 + 0.5 * Math.sin(frame * 0.2);
    pill(VW - 6 - tw, 6, tw, 22, urgent ? `rgba(255,79,109,${0.5 + 0.5 * pulse})` : 'rgba(255,111,181,0.75)');
    const clk = sprite('clock');
    ctx.drawImage(clk, VW - 6 - tw + 7, 11);
    ctx.fillStyle = urgent ? `rgb(255,${Math.round(120 + 100 * pulse)},${Math.round(140 + 60 * pulse)})` : '#fff';
    ctx.fillText(tlabel, VW - 6 - tw + 24, 17.5);

    // map name (top centre)
    const label = (map && map.name || '').toUpperCase();
    ctx.font = 'bold 10px "Press Start 2P", monospace';
    const w = ctx.measureText(label).width + 26;
    pill(VW / 2 - w / 2, 6, w, 22);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffd6ef';
    ctx.fillText(label, VW / 2, 17.5);

    // "they're chasing" banner for the first few seconds of the chase
    if (state.mode === 'play' && timer <= CHASE_FRAMES && timer > CHASE_FRAMES - 240) {
      ctx.font = 'bold 12px "Press Start 2P", monospace';
      const bw = ctx.measureText("THEY'RE CHASING!").width + 30;
      pill(VW / 2 - bw / 2, 34, bw, 22, 'rgba(255,79,109,0.9)');
      ctx.fillStyle = '#fff';
      ctx.fillText("THEY'RE CHASING!", VW / 2, 45);
    }

    // room code (multiplayer only)
    if (role !== 'solo' && state.code) {
      ctx.font = 'bold 10px "Press Start 2P", monospace';
      const cw = ctx.measureText(`ROOM ${state.code}`).width + 20;
      pill(VW - 6 - cw, 34, cw, 20);
      ctx.fillStyle = '#fff';
      ctx.fillText(`ROOM ${state.code}`, VW - 6 - cw / 2, 44);
    }
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
  }

  function drawOverlay(title, sub) {
    ctx.fillStyle = 'rgba(10,16,48,0.55)';
    ctx.fillRect(0, 0, VW, VH);
    rrect(VW / 2 - 170, VH / 2 - 54, 340, 108, 20);
    ctx.fillStyle = 'rgba(10,16,48,0.85)';
    ctx.fill();
    ctx.strokeStyle = '#ff6fb5';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 22px "Press Start 2P", monospace';
    ctx.fillStyle = '#3d7bff';
    ctx.fillText(title, VW / 2 + 2, VH / 2 - 12 + 2);
    ctx.fillStyle = '#ff6fb5';
    ctx.fillText(title, VW / 2, VH / 2 - 12);
    ctx.fillStyle = '#fff';
    ctx.font = '8px "Press Start 2P", monospace';
    ctx.fillText(sub, VW / 2, VH / 2 + 18);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
  }

  function render() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#0a1030';
    ctx.fillRect(0, 0, VW, VH);
    if (!map) {
      drawOverlay(state.mode === 'error' ? 'ERROR' : 'LOADING', state.msg || '');
      return;
    }
    drawSky();
    drawClouds();
    drawHills();
    const sx = shake > 0.5 ? rnd(-shake, shake) * 0.6 : 0;
    const sy = shake > 0.5 ? rnd(-shake, shake) * 0.6 : 0;
    ctx.save();
    ctx.translate(Math.round(-cam.x + sx), Math.round(-cam.y + sy));
    drawDecorWorld();
    drawTiles();
    drawCoins();
    drawItems();
    drawGoal();
    for (const e of enemies) drawEnemy(e);
    for (const b of bubbles) drawBubbleFull(b);
    for (const p of players) drawPlayer(p);
    drawParticles();
    ctx.restore();

    // soft vignette to frame the screen
    const g = ctx.createRadialGradient(VW / 2, VH / 2, VH * 0.42, VW / 2, VH / 2, VW * 0.62);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(10,16,48,0.55)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, VW, VH);

    drawHUD();
    if (state.mode === 'over') {
      drawOverlay(state.reason === 'time' ? "TIME'S UP" : 'OUT OF TRIES', 'tap or press R to start again');
    } else if (state.mode === 'clear') {
      drawOverlay('STAGE CLEAR!', map.next ? 'tap or press R for the next stage' : 'tap or press R to play again');
    } else if (state.mode === 'paused') {
      drawOverlay('PAUSED', 'press P or tap to resume');
    } else if (state.mode === 'loading') drawOverlay('LOADING', '');

    // arcade finish: scanlines and a neon frame
    ctx.fillStyle = 'rgba(0,0,0,0.13)';
    for (let y = 0; y < VH; y += 3) ctx.fillRect(0, y, VW, 1);
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#ff6fb5';
    ctx.strokeRect(1.5, 1.5, VW - 3, VH - 3);
    ctx.lineWidth = 1;
    ctx.strokeStyle = '#3d7bff';
    ctx.strokeRect(5.5, 5.5, VW - 11, VH - 11);
  }

  // ---------- restart / flow ----------
  function restart() {
    if (role === 'client') {
      Net.send({ t: 'send', to: 'host', data: { t: 'restart' } });
      return;
    }
    if (state.mode === 'clear' && map && map.next) { nextStage(); return; }
    if (state.mode === 'over' || state.mode === 'clear') fullRestart();
  }

  function enterGame() {
    document.body.classList.add('playing');
    setStatus('');
  }

  function returnToMenu(msg) {
    Net.close();
    Music.stop();
    role = 'solo'; localId = 'local'; roster = [];
    players = []; enemies = []; bubbles = []; particles = [];
    me = null; snapBuf.length = 0; lastSnap = null; remoteInputs = {};
    map = null; state.mode = 'loading'; state.code = ''; state.msg = ''; state.reason = '';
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

  function syncPlayers() {
    roster.forEach((r, i) => {
      const p = findPlayer(r.id);
      if (p) { p.name = r.name; p.pal = PALETTE[(r.color | 0) % PALETTE.length]; }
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

  const inviteCode = new URLSearchParams(location.search).get('join');
  if (inviteCode) {
    document.getElementById('code').value = inviteCode.toUpperCase();
    setStatus('Invite found. Enter your name and press Join.');
  }

  // ---------- network events ----------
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
  Net.on('disconnect', () => { if (role !== 'solo') returnToMenu('Lost connection to the server.'); });

  // ---------- input ----------
  const KEYS = {
    ArrowLeft: 'left', KeyA: 'left',
    ArrowRight: 'right', KeyD: 'right',
    ArrowUp: 'jump', KeyW: 'jump', Space: 'jump',
    KeyX: 'shoot', KeyJ: 'shoot', KeyZ: 'shoot',
  };
  let inputChanged = false;
  const setHeld = (k, v) => {
    if (held[k] !== v) { held[k] = v; inputChanged = true; }
  };

  window.addEventListener('keydown', e => {
    if (!document.body.classList.contains('playing')) return;
    if (e.code === 'KeyR') { restart(); return; }
    if (e.code === 'KeyP' || e.code === 'Escape') { togglePause(); return; }
    if (e.code === 'KeyQ' && state.mode === 'paused') { returnToMenu(''); return; }
    const k = KEYS[e.code];
    if (!k) return;
    e.preventDefault();
    setHeld(k, true);
    Music.unlock();
  });
  window.addEventListener('keyup', e => {
    const k = KEYS[e.code];
    if (k) { setHeld(k, false); e.preventDefault(); }
  });
  window.addEventListener('blur', () => { for (const k in held) setHeld(k, false); });

  document.querySelectorAll('#controls [data-key]').forEach(btn => {
    const k = btn.dataset.key;
    const on = e => { e.preventDefault(); setHeld(k, true); btn.classList.add('on'); Music.unlock(); };
    const off = e => { e.preventDefault(); setHeld(k, false); btn.classList.remove('on'); };
    btn.addEventListener('pointerdown', on);
    btn.addEventListener('pointerup', off);
    btn.addEventListener('pointercancel', off);
    btn.addEventListener('pointerleave', off);
  });

  // Pause buttons (touch bar and desktop corner) and the menu button on the pause screen
  document.querySelectorAll('.pause-btn').forEach(b => {
    b.addEventListener('pointerdown', e => { e.preventDefault(); togglePause(); });
  });
  document.getElementById('quit').addEventListener('click', () => returnToMenu(''));

  canvas.addEventListener('pointerdown', () => {
    Music.unlock();
    if (state.mode === 'over' || state.mode === 'clear') restart();
    else if (state.mode === 'paused') togglePause();
  });

  // Clients: send input the moment it changes, plus a heartbeat (not tied to frame rate)
  let lastInputSent = 0;
  setInterval(() => {
    if (role !== 'client') return;
    const now = performance.now();
    if (!inputChanged && now - lastInputSent < INPUT_HEARTBEAT) return;
    inputChanged = false;
    lastInputSent = now;
    Net.send({ t: 'send', to: 'host', data: { t: 'in', input: { left: held.left, right: held.right, jump: held.jump, shoot: held.shoot } } });
  }, 8);

  // Host: snapshots at a steady rate, independent of frame timing
  setInterval(() => {
    if (role === 'host' && map) Net.send({ t: 'send', to: 'all', data: makeSnap() });
  }, 1000 / SNAP_HZ);

  // ---------- main loop ----------
  function loop(now) {
    requestAnimationFrame(loop);
    const dt = Math.min(now - last, 100);
    last = now;
    acc += dt;
    while (acc >= STEP) {
      acc -= STEP;
      if (role === 'client') clientTick();
      else tick();
    }
    updateParticles();
    shake *= 0.9;
    document.body.classList.toggle('paused', state.mode === 'paused');
    render();
  }

  last = performance.now();
  requestAnimationFrame(loop);
})();
