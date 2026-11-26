/* Blue Meadow Rush — maps and levels.
   Loads a map JSON, turns its tiles into the level, works out the holes that bubbles come out of,
   and moves between stages. Works the same for every map. */

function tileAt(tx, ty) {
  if (tx < 0 || tx >= W) return '#';
  if (ty < 0 || ty >= H) return '.';
  return grid[ty][tx];
}

function solidAt(tx, ty) {
  const c = tileAt(tx, ty);
  return c === '#' || c === '%';
}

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
  bubbleCfg = Object.assign({}, BUBBLE_DEFAULTS, map.bubbles || {});
  decor = map.decor || [];
  buildGrid();
  buildBg();
  Music.play(map.music);
}

// Turns the map's text tiles into the level: spawn, goal, enemies, coins and the holes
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

  // The floor bubbles travel along: the row under the spawn point
  groundRow = spawn.ty + 1;
  // Holes: gaps in the floor. Bubbles come out of them. No gaps? They come out at the spawn point.
  holes = [];
  for (let tx = 1; tx < W - 1; tx++) {
    if (solidAt(tx, groundRow)) continue;
    const last = holes[holes.length - 1];
    if (last && last.x1 === tx - 1) last.x1 = tx;
    else holes.push({ x0: tx, x1: tx, row: groundRow });
  }
  if (!holes.length) holes.push({ x0: spawn.tx, x1: spawn.tx, row: groundRow });
  floaters = [];
  holeTimer = 0;
}

// Sky stars, bubbles and parallax layers for the current map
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

// Start the stage fresh: everyone back to the spawn point with full tries and their own clock
function resetLevel() {
  enemies = enemySpawns.map((s, i) => makeEnemy(s.tx, s.ty, i));
  bubbles = []; events = []; shake = 0; cam = { x: 0, y: 0 };
  takenCoins = new Set();
  floaters = []; holeTimer = 0;
  stageTimer = STAGE_FRAMES;
  iceLeft = 0; chasing = false;
  state.reason = '';
  players = roster.map((r, i) => makePlayer(r.id, r.name, i, r.color));
  setMode('play');
}

// Next stage: keep scores and tries, reset clocks
function nextStage() {
  const keep = players.map(p => ({ id: p.id, score: p.score, lives: p.lives }));
  setMap(map.next).then(() => {
    if (!map) return;
    enemies = enemySpawns.map((s, i) => makeEnemy(s.tx, s.ty, i));
    bubbles = []; events = [];
    stageTimer = STAGE_FRAMES;
    iceLeft = 0; chasing = false; state.reason = '';
    players = roster.map((r, i) => {
      const k = keep.find(x => x.id === r.id) || { score: 0, lives: MAX_TRIES };
      const p = makePlayer(r.id, r.name, i, r.color);
      p.score = k.score; p.lives = k.lives;
      return p;
    });
    setMode('play');
  }).catch(e => returnToMenu(e.message));
}

// Start again from the first stage with fresh scores, tries and clocks
function fullRestart() {
  setMap('map1').then(() => { if (map) resetLevel(); }).catch(e => returnToMenu(e.message));
}
