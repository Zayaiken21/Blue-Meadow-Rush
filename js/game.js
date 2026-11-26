/* Blue Meadow Rush — game engine.
   Roles:
     solo   — one player, local simulation
     host   — runs the simulation for everyone, sends snapshots (authoritative)
     client — sends inputs to the host and renders the host's snapshots
   Maps live in /maps (see README). Music lives in /music. */
(() => {
  'use strict';

  const T = 16;             // tile size (logical px)
  const VW = 480, VH = 240; // logical viewport = canvas size
  const STEP = 1000 / 60;   // fixed physics step
  const SNAP_MS = 50;       // snapshot / input rate (20 per second)

  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');

  // Pink / royal blue / green bubble characters, one per player slot
  const PALETTE = [
    { mid: '#ff6fb5', dark: '#b0186a', light: '#ffe0f2' },
    { mid: '#3d7bff', dark: '#0c2a8a', light: '#dbe7ff' },
    { mid: '#38d46b', dark: '#0f6b33', light: '#dcffe9' },
    { mid: '#ffd166', dark: '#a86b00', light: '#fff4cc' },
  ];
  const ENEMY_COLORS = ['#ff4fa3', '#33e07a', '#7aa7ff', '#ff9a3d'];

  const state = { mode: 'loading', mapName: null, msg: '', code: '' };
  let role = 'solo';          // solo | host | client
  let localId = 'local';
  let roster = [];            // [{id, name}] — who is in the game
  let map = null, theme = {}, grid = [], W = 0, H = 0;
  let spawn = { tx: 1, ty: 1 }, goal = null, enemySpawns = [];
  let players = [], enemies = [], bubbles = [], particles = [], bg = [], events = [];
  let remoteInputs = {};
  let cam = { x: 0, y: 0 }, shake = 0, frame = 0;
  let acc = 0, last = 0, snapTimer = 0, inTimer = 0;
  const held = { left: false, right: false, jump: false, shoot: false };

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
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

  // ---------- map & level ----------
  function tileAt(tx, ty) {
    if (tx < 0 || tx >= W) return '#';
    if (ty < 0 || ty >= H) return '.';
    return grid[ty][tx];
  }
  const solidAt = (tx, ty) => tileAt(tx, ty) === '#';

  async function setMap(name) {
    state.mapName = name;
    state.mode = 'loading';
    map = null;
    const res = await fetch(`maps/${name}.json`, { cache: 'no-cache' });
    if (!res.ok) throw new Error(`Map "${name}" not found (HTTP ${res.status}).`);
    const data = await res.json();
    if (state.mapName !== name) return; // a newer map was requested meanwhile
    map = data;
    theme = Object.assign({
      skyTop: '#2b3fd1', skyBottom: '#ff8fcf', tileTop: '#5be36b',
      tileFace: '#1f8a4c', tileShadow: '#0b4a2a', accent: '#ff6fb5',
    }, map.theme || {});
    buildGrid();
    buildBg();
    Music.play(map.music);
  }

  function buildGrid() {
    grid = map.tiles.map(row => row.split(''));
    W = Math.max(...grid.map(r => r.length));
    H = grid.length;
    grid = grid.map(r => { while (r.length < W) r.push('.'); return r; });
    spawn = null; goal = null; enemySpawns = [];
    for (let ty = 0; ty < H; ty++) {
      for (let tx = 0; tx < W; tx++) {
        const c = grid[ty][tx];
        if (c === 'P') { if (!spawn) spawn = { tx, ty }; grid[ty][tx] = '.'; }
        else if (c === 'E') { enemySpawns.push({ tx, ty }); grid[ty][tx] = '.'; }
        else if (c === 'G') { goal = { tx, ty }; grid[ty][tx] = '.'; }
      }
    }
    if (!spawn) spawn = { tx: 1, ty: Math.max(1, H - 2) };
  }

  function resetLevel() {
    enemies = enemySpawns.map((s, i) => makeEnemy(s.tx, s.ty, i));
    bubbles = []; events = []; shake = 0; cam = { x: 0, y: 0 };
    players = roster.map((r, i) => makePlayer(r.id, r.name, i));
    state.mode = 'play';
  }

  function nextStage() {
    // Keep players' scores and lives, reload the next map.
    const keep = players.map(p => ({ id: p.id, name: p.name, score: p.score, lives: p.lives }));
    setMap(map.next).then(() => {
      if (!map) return;
      enemies = enemySpawns.map((s, i) => makeEnemy(s.tx, s.ty, i));
      bubbles = []; events = [];
      players = roster.map((r, i) => {
        const k = keep.find(x => x.id === r.id) || { score: 0, lives: 3 };
        const p = makePlayer(r.id, r.name, i);
        p.score = k.score; p.lives = k.lives;
        return p;
      });
      state.mode = 'play';
    }).catch(e => { returnToMenu(e.message); });
  }

  function buildBg() {
    bg = [];
    const layers = [
      { n: 14, speed: 0.15, scale: 0.6, alpha: 0.22 },  // far
      { n: 9,  speed: 0.35, scale: 1.0, alpha: 0.3 },   // mid
      { n: 5,  speed: 0.7,  scale: 1.5, alpha: 0.16 },  // near
    ];
    for (const L of layers) {
      for (let i = 0; i < L.n; i++) {
        bg.push({ x: Math.random() * VW * 1.6, y: Math.random() * VH, r: rnd(5, 11),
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

  function makePlayer(id, name, slot) {
    const p = {
      id, name, pal: PALETTE[slot % PALETTE.length],
      x: 0, y: 0, dx: 0, dy: 0, w: 12, h: 14,
      vx: 0, vy: 0, onGround: false, facing: 1,
      cool: 0, inv: 120, lives: 3, score: 0,
      alive: true, respawn: 0, prev: { jump: false, shoot: false },
    };
    placeAt(p, slot);
    p.dx = p.x; p.dy = p.y;
    return p;
  }

  function respawn(p) {
    const slot = Math.max(0, roster.findIndex(r => r.id === p.id));
    placeAt(p, slot);
    p.inv = 120;
    p.prev = { jump: false, shoot: false };
  }

  function makeEnemy(tx, ty, i) {
    const hue = (i * 97) % 360;
    return {
      x: tx * T + 2, y: ty * T + T - 12, w: 12, h: 12,
      vx: 0, vy: 0, dir: i % 2 ? -1 : 1, state: 'walk', bubble: null,
      color: ENEMY_COLORS[i % ENEMY_COLORS.length], hue,
      onGround: false, hitWall: false,
    };
  }

  // Axis-separated tile collision for any entity with x, y, w, h, vx, vy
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

  function updatePlayer(p, inp) {
    if (p.inv > 0) p.inv--;
    if (p.cool > 0) p.cool--;
    const dir = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
    p.vx += (dir * 1.9 - p.vx) * (p.onGround ? 0.4 : 0.15);
    if (dir) p.facing = dir;
    if (inp.jump && !p.prev.jump && p.onGround) {
      p.vy = -5.8; p.onGround = false;
      emit('jump', p.x + p.w / 2, p.y + p.h, '#d8fbff', 6, 1);
    }
    if (!inp.jump && p.vy < 0) p.vy *= 0.55; // short hop when released early
    p.vy = Math.min(p.vy + 0.3, 6);
    moveEntity(p);
    if (inp.shoot && !p.prev.shoot && p.cool === 0) fireBubble(p);
    p.prev.jump = !!inp.jump;
    p.prev.shoot = !!inp.shoot;
    if (p.y > H * T + 16) die(p);
  }

  function fireBubble(p) {
    const cx = p.x + p.w / 2, cy = p.y + p.h / 2 - 2;
    const bx = cx + p.facing * 10;
    bubbles.push({
      x: bx, y: cy, vx: p.facing * 2.6, vy: 0, r: 9,
      mode: 'fly', t: 0, life: 0, enemy: null, owner: p.id, dead: false,
    });
    p.cool = 16;
    emit('shoot', bx, cy, '#ffd6ef', 4, 1);
  }

  function die(p) {
    if (!p.alive || p.inv > 0) return;
    p.lives--;
    p.alive = false;
    p.respawn = 90;
    emit('die', p.x + p.w / 2, p.y + p.h / 2, p.pal.mid, 24, 2.5);
    shake = Math.max(shake, 10);
  }

  function updateEnemies() {
    for (const e of enemies) {
      if (e.state === 'trapped') {
        if (e.bubble) { e.x = e.bubble.x - e.w / 2; e.y = e.bubble.y - e.h / 2; }
        continue;
      }
      if (e.state !== 'walk') continue;
      e.vx = e.dir * 0.55;
      e.vy = Math.min(e.vy + 0.3, 6);
      moveEntity(e);
      if (e.hitWall) e.dir *= -1;
      else if (e.onGround) {
        const ax = e.dir > 0 ? e.x + e.w + 2 : e.x - 2;
        if (!solidAt(Math.floor(ax / T), Math.floor((e.y + e.h + 2) / T))) e.dir *= -1;
      }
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
        if (b.t > 40 || solidAt(Math.floor(probe / T), Math.floor(b.y / T))) {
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
    // Players pop floating bubbles they touch
    for (const b of bubbles) {
      if (b.dead || b.mode !== 'float') continue;
      for (const p of players) {
        if (p.alive && Math.hypot(p.x + p.w / 2 - b.x, p.y + p.h / 2 - b.y) < b.r + 7) {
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
  }

  function checkGoal() {
    if (!goal || !enemies.every(e => e.state === 'dead')) return;
    const box = { x: goal.tx * T + 3, y: goal.ty * T, w: 10, h: T };
    if (players.some(p => p.alive && overlap(p, box))) {
      state.mode = 'clear';
      for (const p of players) if (p.alive) p.score += 500;
      Sfx.win();
    }
  }

  function checkOver() {
    if (players.length && players.every(p => !p.alive && p.lives <= 0)) state.mode = 'over';
  }

  function updateCamera() {
    if (!map) return;
    const focus = players.find(p => p.id === localId) || players[0];
    if (!focus) return;
    const fx = role === 'client' ? focus.dx : focus.x;
    const fy = role === 'client' ? focus.dy : focus.y;
    const tx = clamp(fx + focus.w / 2 - VW / 2, 0, Math.max(0, W * T - VW));
    const ty = clamp(fy + focus.h / 2 - VH / 2, 0, Math.max(0, H * T - VH));
    cam.x += (tx - cam.x) * 0.15;
    cam.y += (ty - cam.y) * 0.15;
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
    else if (k === 'win') Sfx.win();
  }

  // Everything that should look/sound the same for every player goes through emit()
  function emit(k, x, y, color, n = 12, speed = 1.6) {
    burst(x, y, color, n, speed);
    sfx(k);
    if (role === 'host') events.push({ k, x, y, c: color, n, s: speed });
  }

  function updateParticles() {
    for (const p of particles) {
      p.x += p.vx; p.y += p.vy; p.vy += 0.05; p.vx *= 0.98; p.life++;
    }
    particles = particles.filter(p => p.life < p.max);
  }

  // ---------- tick (solo + host) ----------
  function tick() {
    if (state.mode !== 'play' && state.mode !== 'clear') return;
    frame++;
    if (state.mode === 'clear') {
      if (frame % 14 === 0) {
        emit('none', rnd(20, VW - 20) + cam.x, rnd(20, VH - 40) + cam.y,
          `hsl(${rnd(0, 360)} 90% 70%)`, 14, 2.2);
      }
      updateCamera();
      return;
    }
    for (const p of players) {
      if (p.alive) {
        const inp = (role === 'solo' || p.id === localId) ? held : (remoteInputs[p.id] || {});
        updatePlayer(p, inp);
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

  // ---------- client render-side update ----------
  function clientTick() {
    frame++;
    for (const p of players) {
      p.dx += (p.x - p.dx) * 0.5;
      p.dy += (p.y - p.dy) * 0.5;
    }
    updateCamera();
  }

  // ---------- snapshots (host -> clients) ----------
  function makeSnap() {
    return {
      t: 'snap',
      map: state.mapName,
      mode: state.mode,
      goal,
      players: players.map(p => ({
        id: p.id, name: p.name, pal: p.pal, x: p.x, y: p.y, vx: p.vx, vy: p.vy,
        facing: p.facing, alive: p.alive, inv: p.inv, lives: p.lives,
        score: p.score, onGround: p.onGround,
      })),
      enemies: enemies.map(e => ({
        x: e.x, y: e.y, w: e.w, h: e.h, dir: e.dir, state: e.state,
        color: e.color, hue: e.hue,
      })),
      bubbles: bubbles.map(b => ({ x: b.x, y: b.y, r: b.r, mode: b.mode, t: b.t })),
      events: events.splice(0),
    };
  }

  function applySnap(s) {
    if (s.map && s.map !== state.mapName) {
      setMap(s.map).catch(e => setStatus(e.message));
    }
    state.mode = s.mode;
    goal = s.goal;
    const old = new Map(players.map(p => [p.id, p]));
    players = s.players.map(sp => {
      const p = old.get(sp.id) || { dx: sp.x, dy: sp.y, prev: { jump: false, shoot: false } };
      return Object.assign(p, sp);
    });
    enemies = s.enemies.map(e => Object.assign({}, e));
    bubbles = s.bubbles.map(b => Object.assign({}, b));
    for (const ev of s.events || []) {
      burst(ev.x, ev.y, ev.c, ev.n, ev.s);
      sfx(ev.k);
    }
  }

  // ---------- rendering ----------
  function drawSky() {
    const g = ctx.createLinearGradient(0, 0, 0, VH);
    g.addColorStop(0, theme.skyTop);
    g.addColorStop(1, theme.skyBottom);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, VW, VH);
    const wrapW = VW * 1.6;
    for (const b of bg) {
      const x = ((((b.x - cam.x * b.speed) % wrapW) + wrapW) % wrapW) - 20;
      const y = (((b.y - cam.y * b.speed * 0.5) % VH) + VH) % VH;
      drawBubble(x, y, b.r * b.scale, frame, b.alpha);
    }
  }

  function drawBubble(x, y, r, t, a = 1) {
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
    // rotating sheen (fake 3D highlight)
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
    ctx.fillStyle = `rgba(0,0,0,${a})`;
    ctx.beginPath(); ctx.ellipse(x, y, rx, 2, 0, 0, Math.PI * 2); ctx.fill();
  }

  function drawTiles() {
    const x0 = Math.max(0, Math.floor(cam.x / T) - 1), x1 = Math.min(W - 1, Math.floor((cam.x + VW) / T) + 1);
    const y0 = Math.max(0, Math.floor(cam.y / T) - 1), y1 = Math.min(H - 1, Math.floor((cam.y + VH) / T) + 1);
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        if (tileAt(tx, ty) !== '#') continue;
        const x = tx * T, y = ty * T;
        ctx.fillStyle = theme.tileFace;
        ctx.fillRect(x, y, T, T);
        if (tileAt(tx, ty + 1) !== '#') { // depth lip under exposed edges
          ctx.fillStyle = theme.tileShadow;
          ctx.fillRect(x, y + T, T, 3);
        }
        if (tileAt(tx, ty - 1) !== '#') { // grassy top with pink flowers
          ctx.fillStyle = theme.tileTop;
          ctx.fillRect(x, y, T, 4);
          ctx.fillStyle = 'rgba(255,255,255,0.35)';
          ctx.fillRect(x, y, T, 1);
          if ((tx * 7 + ty * 3) % 5 === 0) {
            ctx.fillStyle = theme.accent;
            ctx.beginPath(); ctx.arc(x + 4 + ((tx * 5) % 8), y - 1, 1.6, 0, Math.PI * 2); ctx.fill();
          }
        }
        if (tileAt(tx - 1, ty) !== '#') { ctx.fillStyle = 'rgba(0,0,0,0.18)'; ctx.fillRect(x, y, 2, T); }
        if (tileAt(tx + 1, ty) !== '#') { ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(x + T - 2, y, 2, T); }
        ctx.fillStyle = 'rgba(0,0,0,0.12)';
        ctx.fillRect(x + ((tx * 7 + ty * 3) % 10) + 2, y + ((tx * 5 + ty * 11) % 9) + 3, 2, 2);
      }
    }
  }

  function drawGoal() {
    if (!goal) return;
    const gx = goal.tx * T + T / 2, gy = goal.ty * T + T / 2;
    const on = enemies.every(e => e.state === 'dead');
    const pulse = 0.5 + 0.5 * Math.sin(frame * 0.12);
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = `rgba(255,111,181,${(on ? 0.4 : 0.08) * pulse})`;
    ctx.beginPath(); ctx.arc(gx, gy, 14 + pulse * 4, 0, Math.PI * 2); ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
    drawBubble(gx, gy, 8, frame, on ? 1 : 0.35);
  }

  function drawEnemy(e) {
    if (e.state === 'dead') return;
    const cx = e.x + e.w / 2, cy = e.y + e.h / 2;
    if (e.state === 'walk') shadow(cx, e.y + e.h + 1, 6, 0.3);
    const bob = e.state === 'walk' ? Math.sin(frame * 0.25 + e.hue) * 0.8 : 0;
    ctx.fillStyle = e.color;
    ctx.beginPath(); ctx.ellipse(cx, cy + bob, 6.5, 6, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.beginPath(); ctx.arc(cx - 2, cy - 2 + bob, 1.8, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#0a1030';
    const d = e.dir;
    ctx.fillRect(cx + d * 0.5 - 3, cy - 1 + bob, 1.4, 2);
    ctx.fillRect(cx + d * 0.5 + 1.5, cy - 1 + bob, 1.4, 2);
  }

  function drawPlayer(p) {
    if (!p.alive && p.lives > 0 && Math.floor(p.respawn / 6) % 2 === 0) return; // blink while waiting
    if (p.alive && p.inv > 0 && Math.floor(p.inv / 4) % 2 === 0) return;        // blink while invulnerable
    const px = role === 'client' ? p.dx : p.x;
    const py = role === 'client' ? p.dy : p.y;
    const cx = px + p.w / 2, cy = py + p.h / 2;
    const f = p.facing;
    const stretch = clamp(p.vy * 0.03, -0.15, 0.2);
    const rx = 7.5 * (1 - stretch * 0.6), ry = 7.5 * (1 + stretch);
    if (p.onGround && p.alive) shadow(cx, py + p.h + 1, 7, 0.3);

    // soft glow
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.beginPath(); ctx.arc(cx, cy, 13 + Math.sin(frame * 0.2), 0, Math.PI * 2); ctx.fill();
    ctx.globalCompositeOperation = 'source-over';

    // tuft
    ctx.fillStyle = '#ffd166';
    ctx.beginPath();
    ctx.moveTo(cx - f * 2 - 3, cy - ry + 2);
    ctx.lineTo(cx - f * 2 - 1, cy - ry - 4);
    ctx.lineTo(cx - f * 2 + 2, cy - ry + 1);
    ctx.fill();

    // body with depth shading
    const g = ctx.createRadialGradient(cx - f * 2.5, cy - 3, 1, cx, cy, rx + 2);
    g.addColorStop(0, p.pal.light);
    g.addColorStop(0.35, p.pal.mid);
    g.addColorStop(1, p.pal.dark);
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#0a1030'; ctx.lineWidth = 1; ctx.stroke();

    // belly
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    ctx.beginPath(); ctx.ellipse(cx + f, cy + 2.5, rx * 0.5, ry * 0.45, 0, 0, Math.PI * 2); ctx.fill();

    // eye
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.arc(cx + f * 2.5, cy - 1.5, 2.2, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#0a1030';
    ctx.beginPath(); ctx.arc(cx + f * 3.2, cy - 1.5, 1.1, 0, Math.PI * 2); ctx.fill();

    // rim light
    ctx.strokeStyle = 'rgba(255,255,255,0.7)';
    ctx.beginPath(); ctx.ellipse(cx, cy, rx - 1, ry - 1, 0, Math.PI * 1.1, Math.PI * 1.6); ctx.stroke();

    // name tag for multiplayer
    if (role !== 'solo') {
      ctx.font = '7px monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      ctx.fillText(p.name, cx + 0.5, py - 6.5);
      ctx.fillStyle = '#fff';
      ctx.fillText(p.name, cx, py - 7);
      ctx.textAlign = 'left';
    }
  }

  function drawBubbleFull(b) {
    drawBubble(b.x, b.y, b.r + (b.mode === 'float' ? Math.sin(frame * 0.2) * 0.5 : 0), frame, 1);
  }

  function drawParticles() {
    ctx.globalCompositeOperation = 'lighter';
    for (const p of particles) {
      const k = p.life / p.max, a = 1 - k;
      const s = p.size / (1 + p.z * 1.4);
      ctx.globalAlpha = a;
      ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.arc(p.x, p.y - p.z * 3, s, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  function drawHUD() {
    const me = players.find(p => p.id === localId);
    ctx.textBaseline = 'top';
    ctx.font = 'bold 10px monospace';
    ctx.fillStyle = 'rgba(10,16,48,0.55)';
    ctx.fillRect(4, 4, 124, 16);
    ctx.fillStyle = '#fff';
    ctx.fillText(`SCORE ${me ? me.score : 0}`, 8, 8);
    const lives = me ? me.lives : 0;
    for (let i = 0; i < 3; i++) drawBubble(VW - 12 - i * 14, 12, 4.5, frame, i < lives ? 1 : 0.15);
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.fillText(map.name, VW / 2, 8);
    if (role !== 'solo' && state.code) {
      ctx.textAlign = 'left';
      ctx.fillStyle = 'rgba(10,16,48,0.55)';
      ctx.fillRect(4, 24, 118, 14);
      ctx.fillStyle = '#ffd6ef';
      ctx.fillText(`ROOM ${state.code}`, 8, 27);
    }
    ctx.textAlign = 'left';
  }

  function drawOverlay(title, sub) {
    ctx.fillStyle = 'rgba(10,16,48,0.7)';
    ctx.fillRect(0, 0, VW, VH);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ff6fb5';
    ctx.font = 'bold 22px monospace';
    ctx.fillText(title, VW / 2, VH / 2 - 14);
    ctx.fillStyle = '#fff';
    ctx.font = '11px monospace';
    ctx.fillText(sub, VW / 2, VH / 2 + 14);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
  }

  function render() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#0a1030';
    ctx.fillRect(0, 0, VW, VH);
    if (!map) {
      drawOverlay(state.mode === 'error' ? 'ERROR' : 'LOADING', state.msg || '');
      return;
    }
    drawSky();
    const sx = shake > 0.5 ? rnd(-shake, shake) * 0.5 : 0;
    const sy = shake > 0.5 ? rnd(-shake, shake) * 0.5 : 0;
    ctx.save();
    ctx.translate(Math.round(-cam.x + sx), Math.round(-cam.y + sy));
    drawTiles();
    drawGoal();
    for (const e of enemies) drawEnemy(e);
    for (const b of bubbles) drawBubbleFull(b);
    for (const p of players) drawPlayer(p);
    drawParticles();
    ctx.restore();

    const g = ctx.createRadialGradient(VW / 2, VH / 2, VH * 0.4, VW / 2, VH / 2, VW * 0.6);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(10,16,48,0.55)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, VW, VH);

    drawHUD();
    if (state.mode === 'over') drawOverlay('GAME OVER', 'tap or press R to play again');
    else if (state.mode === 'clear') {
      drawOverlay('STAGE CLEAR!', map.next ? 'tap or press R for the next stage' : 'tap or press R to play again');
    } else if (state.mode === 'loading') drawOverlay('LOADING', '');
  }

  // ---------- restart / flow ----------
  function restart() {
    if (role === 'client') {
      Net.send({ t: 'send', to: 'host', data: { t: 'restart' } });
      return;
    }
    if (state.mode === 'clear' && map && map.next) { nextStage(); return; }
    if (state.mode === 'over' || (state.mode === 'clear' && map && !map.next)) resetLevel();
  }

  function goFullscreen() {
    const el = document.documentElement;
    const req = el.requestFullscreen || el.webkitRequestFullscreen;
    if (req) {
      try {
        const r = req.call(el);
        if (r && r.catch) r.catch(() => {});
      } catch (e) { /* ignored */ }
    }
    if (screen.orientation && screen.orientation.lock) {
      screen.orientation.lock('landscape').catch(() => {});
    }
  }
  document.getElementById('fs').addEventListener('click', goFullscreen);

  function enterGame() {
    document.body.classList.add('playing');
    setStatus('');
  }

  function returnToMenu(msg) {
    Net.close();
    Music.stop();
    role = 'solo'; localId = 'local'; roster = [];
    players = []; enemies = []; bubbles = []; particles = [];
    map = null; state.mode = 'loading'; state.code = ''; state.msg = '';
    document.body.classList.remove('playing');
    setStatus(msg || '');
  }

  async function startSolo() {
    goFullscreen();
    Music.unlock();
    role = 'solo'; localId = 'local';
    roster = [{ id: 'local', name: getName() }];
    try {
      await setMap('map1');
      resetLevel();
    } catch (e) { return setStatus(e.message); }
    enterGame();
  }

  async function connectAs(name) {
    await Net.connect();
    Net.send({ t: 'hello', name });
  }

  function syncPlayers() {
    roster.forEach((r, i) => {
      const p = findPlayer(r.id);
      if (p) p.name = r.name;
      else players.push(makePlayer(r.id, r.name, i));
    });
    players = players.filter(p => roster.some(r => r.id === p.id));
  }

  function renderLobbies(list) {
    const box = document.getElementById('lobbies');
    box.innerHTML = '';
    if (!list.length) { box.textContent = 'No public games right now.'; return; }
    for (const l of list) {
      const b = document.createElement('button');
      b.textContent = `${l.name} · ${l.players}/${l.max}`;
      b.addEventListener('click', () => joinCode(l.code));
      box.appendChild(b);
    }
  }

  async function joinCode(code) {
    goFullscreen();
    Music.unlock();
    setStatus('Joining…');
    try {
      await connectAs(getName());
      Net.send({ t: 'join', code: String(code).toUpperCase() });
    } catch (e) { setStatus(e.message); }
  }

  document.getElementById('solo').addEventListener('click', startSolo);
  document.getElementById('host').addEventListener('click', async () => {
    goFullscreen(); Music.unlock();
    setStatus('Connecting…');
    try {
      await connectAs(getName());
      Net.send({ t: 'create', public: document.getElementById('public').checked });
    } catch (e) { setStatus(e.message); }
  });
  document.getElementById('browse').addEventListener('click', async () => {
    goFullscreen(); Music.unlock();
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

  // Invite links: ?join=CODE pre-fills the code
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
      if (m.data.t === 'in') remoteInputs[m.from] = m.data.input || {};
      else if (m.data.t === 'restart') restart();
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

  window.addEventListener('keydown', e => {
    if (!document.body.classList.contains('playing')) return;
    if (e.code === 'KeyR') { restart(); return; }
    const k = KEYS[e.code];
    if (!k) return;
    e.preventDefault();
    held[k] = true;
    Music.unlock();
  });
  window.addEventListener('keyup', e => {
    const k = KEYS[e.code];
    if (k) { held[k] = false; e.preventDefault(); }
  });
  window.addEventListener('blur', () => { for (const k in held) held[k] = false; });

  document.querySelectorAll('#hud-controls [data-key]').forEach(btn => {
    const k = btn.dataset.key;
    const on = e => { e.preventDefault(); held[k] = true; btn.classList.add('on'); Music.unlock(); };
    const off = e => { e.preventDefault(); held[k] = false; btn.classList.remove('on'); };
    btn.addEventListener('pointerdown', on);
    btn.addEventListener('pointerup', off);
    btn.addEventListener('pointercancel', off);
    btn.addEventListener('pointerleave', off);
  });

  canvas.addEventListener('pointerdown', () => {
    Music.unlock();
    if (state.mode === 'over' || state.mode === 'clear') restart();
  });

  // ---------- main loop ----------
  function loop(now) {
    requestAnimationFrame(loop);
    const dt = Math.min(now - last, 100);
    last = now;
    acc += dt; snapTimer += dt; inTimer += dt;
    while (acc >= STEP) {
      acc -= STEP;
      if (role === 'client') clientTick();
      else tick();
    }
    if (role === 'host' && snapTimer >= SNAP_MS) {
      snapTimer = 0;
      Net.send({ t: 'send', to: 'all', data: makeSnap() });
    }
    if (role === 'client' && inTimer >= SNAP_MS) {
      inTimer = 0;
      Net.send({ t: 'send', to: 'host', data: { t: 'in', input: { left: held.left, right: held.right, jump: held.jump, shoot: held.shoot } } });
    }
    updateParticles();
    shake *= 0.9;
    render();
  }

  last = performance.now();
  requestAnimationFrame(loop);
})();
