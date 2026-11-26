/* Blue Meadow Rush — the rules. Players, enemies, bubbles, power-ups, clocks and chasing.
   Runs on the solo device or on the host. Clients only show what the host sends.

   Each player has their own clock. Clock bubbles add time only to the player who grabs them.
   When any player's clock is down to 30 seconds, enemies chase the nearest player. */

function makePlayer(id, name, slot, color = 0) {
  const p = {
    id, name, color: color | 0, pal: PALETTE[(color | 0) % PALETTE.length],
    x: 0, y: 0, w: 14, h: 16, vx: 0, vy: 0,
    onGround: false, facing: 1, cool: 0, inv: 120,
    lives: MAX_TRIES, score: 0, timeOut: false,
    alive: true, respawn: 0, coyote: 0, jumpBuf: 0,
    prev: { jump: false, shoot: false },
  };
  placeAt(p, slot);
  return p;
}

function placeAt(p, slot) {
  const sx = (slot % 3 - 1) * 14;
  p.x = spawn.tx * T + 2 + sx;
  p.y = spawn.ty * T + T - p.h;
  p.vx = 0; p.vy = 0; p.alive = true;
}

function respawn(p) {
  if (p.timeOut || p.lives <= 0) return;
  const slot = Math.max(0, roster.findIndex(r => r.id === p.id));
  placeAt(p, slot);
  p.inv = 120; p.coyote = 0; p.jumpBuf = 0;
  p.prev = { jump: false, shoot: false };
}

function makeEnemy(tx, ty, i) {
  const ci = i % ENEMY_COLORS.length;
  return {
    id: i, x: tx * T + 2, y: ty * T + T - 12, w: 12, h: 12,
    vx: 0, vy: 0, dir: i % 2 ? -1 : 1, state: 'walk', bubble: null,
    ci, color: ENEMY_COLORS[ci], hue: (i * 97) % 360,
    onGround: false, hitWall: false, chase: false,
  };
}

// Moves a player or enemy one step, stopping at solid tiles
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

// One step for a player. predict = true on clients: movement and jumping only (the host decides the rest).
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

// Power-up bubbles: the player who touches one gets it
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
  if (kind === 'ice') iceLeft = ICE_FRAMES;                          // slows every enemy
  else if (kind === 'clock') stageTimer += CLOCK_FRAMES;             // adds to the shared stage clock
  else if (kind === 'heart') p.lives = Math.min(MAX_LIVES, p.lives + 1);
  emit(kind, x, y, ITEM_COLORS[kind], 12, 1.8);
  if (p.id === localId) buzz([10, 20, 10]);
}

function fireBubble(p) {
  const cx = p.x + p.w / 2, cy = p.y + p.h / 2 - 2;
  const bx = cx + p.facing * 10;
  bubbles.push({
    id: ++bubbleSeq, x: bx, y: cy, vx: p.facing * 2.8, vy: 0, r: 10,
    mode: 'fly', t: 0, life: 0, enemy: null, owner: p.id, color: p.color, dead: false,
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

// Pac-Man style: falling down a hole pops you out of the sky above the level. No life is lost.
function warp(p) {
  emit('warp', p.x + p.w / 2, H * T - 4, p.pal.mid, 18, 2);
  p.y = -40; p.vy = 0; p.inv = 60;
  p.x = clamp(p.x, 2, W * T - p.w - 2);
}

// The closest player who is still alive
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
    if (e.y > H * T + 40) { e.y = -40; e.vy = 0; } // Pac-Man style: comes back from the sky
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
            emit('trap', b.x, b.y, e.color, 10, 1.4);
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

// Holes release power-up bubbles. Each one travels along the floor, then floats up at a random spot.
function updateFloaters() {
  holeTimer++;
  if (holeTimer % Math.round(bubbleCfg.every * 60) === 0) spawnFloaters();
  for (const f of floaters) {
    f.life++;
    if (f.mode === 'ground') {
      f.t++;
      f.x += f.dir * 0.45;
      if (solidAt(Math.floor((f.x + f.dir * 10) / T), groundRow - 1)) f.dir = -f.dir;
      if (f.t > f.walk) riseFloater(f);
    } else {
      f.y -= 0.5;
      f.x += Math.sin(f.life * 0.07 + f.id) * 0.35;
    }
    if (f.life > FLOATER_LIFE || f.y < -24) f.dead = true;
  }
  floaters = floaters.filter(f => !f.dead);
}

function spawnFloaters() {
  const [lo, hi] = bubbleCfg.walk;
  for (const h of holes) {
    const kinds = bubbleCfg.kinds;
    floaters.push({
      id: ++floaterSeq, kind: kinds[floaterSeq % kinds.length],
      x: (h.x0 + h.x1 + 1) / 2 * T, y: groundRow * T - 9,
      mode: 'ground', dir: Math.random() < 0.5 ? -1 : 1,
      t: 0, walk: Math.round(rnd(lo, hi) * 60), life: 0, dead: false,
    });
    emit('float', (h.x0 + h.x1 + 1) / 2 * T, groundRow * T - 9, '#d8fbff', 6, 0.8);
  }
}

// Moves the bubble to a random spot on the map's floor, then it floats up from there
function riseFloater(f) {
  for (let tries = 0; tries < 40; tries++) {
    const tx = 4 + Math.floor(Math.random() * (W - 8));
    if (solidAt(tx, groundRow) && !solidAt(tx, groundRow - 1)) {
      f.x = tx * T + 8; f.y = groundRow * T - 9;
      break;
    }
  }
  f.mode = 'rise'; f.t = 0;
  emit('float', f.x, f.y, ITEM_COLORS[f.kind], 8, 1.2);
}

function checkGoal() {
  if (!goal || !enemies.every(e => e.state === 'dead')) return;
  const box = { x: goal.tx * T + 3, y: goal.ty * T, w: 10, h: T };
  if (players.some(p => p.alive && overlap(p, box))) {
    for (const p of players) if (p.alive) p.score += 500;
    setMode('clear');
    if (localId) buzz([30, 30, 30, 30, 80]);
  }
}

function checkOver() {
  if (players.length && players.every(p => !p.alive && (p.lives <= 0 || p.timeOut))) {
    setMode('over', players.some(p => p.timeOut) ? 'time' : 'tries');
  }
}

// Turns the chase on or off, and plays the chase music and siren
function setChaseAudio(on) {
  if (on === chasing) return;
  chasing = on;
  Music.chase(on);
  if (on) Sfx.chase();
}

function togglePause() {
  if (role === 'client') { Net.send({ t: 'send', to: 'host', data: { t: 'pause' } }); return; }
  if (state.mode === 'play') setMode('paused');
  else if (state.mode === 'paused') setMode('play');
}

function restart() {
  if (role === 'client') { Net.send({ t: 'send', to: 'host', data: { t: 'restart' } }); return; }
  if (state.mode === 'clear' && map && map.next) { nextStage(); return; }
  if (state.mode === 'over' || state.mode === 'clear') fullRestart();
}

// Host / solo: one step of the game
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
  if (iceLeft > 0) iceLeft--;
  updateFloaters();

  // One clock for the whole stage. When it runs out, everyone is out of time.
  if (stageTimer > 0) stageTimer--;
  if (stageTimer <= 0) {
    for (const p of players) {
      if (!p.alive || p.timeOut) continue;
      p.alive = false; p.timeOut = true; p.lives = 0;
      emit('timeup', p.x + p.w / 2, p.y + p.h / 2, p.pal.mid, 24, 2.5);
    }
  }
  setChaseAudio(stageTimer <= CHASE_FRAMES);

  for (const p of players) {
    if (p.alive) {
      const inp = (role === 'solo' || p.id === localId) ? held : remoteInputFor(p.id);
      updatePlayer(p, inp, false);
    } else if (!p.timeOut && p.lives > 0 && --p.respawn <= 0) {
      respawn(p);
    }
  }
  updateEnemies();
  updateBubbles();
  checkGoal();
  checkOver();
  updateCamera();
}

function remoteInputFor(id) {
  const r = remoteInputs[id];
  if (!r || performance.now() - r.t > 400) return {};
  return r.input;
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
