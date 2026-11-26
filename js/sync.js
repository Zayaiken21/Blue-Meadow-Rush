/* Blue Meadow Rush — multiplayer sync.
   Host: sends a compact snapshot SNAP_HZ times a second (short arrays, rounded numbers, so it stays small).
   Clients: decode each snapshot, draw other players a little in the past (interpolation),
   and move their own bubble straight away (prediction), then correct it toward the host's position. */

function makeSnap() {
  return {
    t: 'snap',
    map: state.mapName,
    mode: state.mode,
    reason: state.reason,
    ch: chasing ? 1 : 0,
    ice: Math.round(iceLeft),
    st: Math.round(stageTimer),
    goal: goal ? [goal.tx, goal.ty] : null,
    taken: [...takenCoins],
    // players: [id, name, color, x, y, vx, vy, facing, alive, inv, lives, score, timeOut, onGround]
    p: players.map(p => [p.id, p.name, p.color, round1(p.x), round1(p.y), round2(p.vx), round2(p.vy),
      p.facing, p.alive ? 1 : 0, p.inv, p.lives, p.score, p.timeOut ? 1 : 0, p.onGround ? 1 : 0]),
    // enemies: [id, x, y, dir, trapped, chase, colour]
    e: enemies.map(e => [e.id, round1(e.x), round1(e.y), e.dir, e.state === 'trapped' ? 1 : 0,
      e.chase ? 1 : 0, e.ci]),
    // bubbles: [id, x, y, r, floating, colour]
    b: bubbles.map(b => [b.id, round1(b.x), round1(b.y), b.r, b.mode === 'float' ? 1 : 0, b.color]),
    // power-up bubbles: [id, kind, x, y, rising]
    f: floaters.map(f => [f.id, f.kind, round1(f.x), round1(f.y), f.mode === 'rise' ? 1 : 0]),
    ev: events.splice(0),
  };
}

// Turn the compact arrays back into objects the drawing code uses
function decodeSnap(s) {
  return {
    players: s.p.map(a => ({
      id: a[0], name: a[1], color: a[2], pal: PALETTE[a[2] % PALETTE.length],
      x: a[3], y: a[4], vx: a[5], vy: a[6], facing: a[7], alive: !!a[8], inv: a[9],
      lives: a[10], score: a[11], timeOut: !!a[12], onGround: !!a[13], w: 14, h: 16,
    })),
    enemies: s.e.map(a => ({
      id: a[0], x: a[1], y: a[2], w: 12, h: 12, dir: a[3],
      state: a[4] ? 'trapped' : 'walk', chase: !!a[5],
      ci: a[6], color: ENEMY_COLORS[a[6] % ENEMY_COLORS.length], hue: (a[0] * 97) % 360,
    })),
    bubbles: s.b.map(a => ({
      id: a[0], x: a[1], y: a[2], r: a[3], mode: a[4] ? 'float' : 'fly',
      pal: PALETTE[a[5] % PALETTE.length],
    })),
    floaters: s.f.map(a => ({ id: a[0], kind: a[1], x: a[2], y: a[3], mode: a[4] ? 'rise' : 'ground' })),
  };
}

function applySnap(s) {
  if (s.map && s.map !== state.mapName) {
    setMap(s.map).catch(e => setStatus(e.message));
  }
  setChaseAudio(s.ch === 1);
  setMode(s.mode, s.reason || '');
  iceLeft = s.ice || 0;
  stageTimer = s.st || 0;
  goal = s.goal ? { tx: s.goal[0], ty: s.goal[1] } : null;
  takenCoins = new Set(s.taken || []);

  const d = decodeSnap(s);
  snapBuf.push({ t: performance.now(), d });
  while (snapBuf.length > 30) snapBuf.shift();
  lastSnap = d;

  const mine = d.players.find(p => p.id === localId);
  if (mine) reconcileMe(mine);
  for (const ev of s.ev || []) {
    burst(ev.x, ev.y, ev.c, ev.n, ev.s);
    sfx(ev.k);
    if (ev.k === 'die' || ev.k === 'timeup') impact(ev.x, ev.y, 14);
    else if (ev.k === 'pop' || ev.k === 'trap') impact(ev.x, ev.y, 5);
  }
}

// Two snapshots around the moment (now - INTERP_MS): returns both and how far between them we are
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
  return { a: a.d, b: b.d, f };
}

// Client: the picture for this frame, from the interpolated snapshots
function renderFromHost() {
  const it = interpolate();
  if (!it) return;
  const { a, b, f } = it;
  const remotes = b.players.filter(p => p.id !== localId).map(pb => {
    const pa = a.players.find(q => q.id === pb.id) || pb;
    return Object.assign({}, pb, { x: lerp(pa.x, pb.x, f), y: lerp(pa.y, pb.y, f) });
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
  floaters = b.floaters;
}

// Client: move my own bubble straight away, using my controls
function clientTick() {
  frame++;
  if (me && map && state.mode === 'play') {
    const pred = { left: held.left, right: held.right, jump: held.jump, shoot: false };
    if (me.alive) updatePlayer(me, pred, true);
  }
  renderFromHost();
  updateCamera();
}

// Client: correct my own bubble toward the host's position (gentle, or a hard snap when far off)
function reconcileMe(sp) {
  if (!me) {
    me = Object.assign(makePlayer(sp.id, sp.name, 0, sp.color), sp, {
      prev: { jump: false, shoot: false }, coyote: 0, jumpBuf: 0, cool: 0,
    });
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
  Object.assign(me, {
    alive: sp.alive, inv: sp.inv, lives: sp.lives, score: sp.score, pal: sp.pal,
    name: sp.name, color: sp.color, timeOut: sp.timeOut,
  });
}
