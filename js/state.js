/* Blue Meadow Rush — shared game state and small helpers.
   Every game file reads and writes these names. */

let role = 'solo';          // solo | host | client
let localId = 'local';      // this device's player id
let roster = [];            // everyone in this game: [{id, name, color}]
const state = { mode: 'loading', mapName: null, msg: '', code: '', reason: '' };
// modes: loading | play | paused | clear | over

let map = null, theme = {}, grid = [], W = 0, H = 0;
let groundRow = 1;          // the row of floor that bubbles travel along
let spawn = { tx: 1, ty: 1 }, goal = null, enemySpawns = [];
let coins = [], takenCoins = new Set(), decor = [];
let bubbleCfg = BUBBLE_DEFAULTS, holes = [], floaters = [], floaterSeq = 0, holeTimer = 0;

let players = [], enemies = [], bubbles = [], particles = [], bg = [], stars = [], events = [];
let me = null;              // client: my predicted bubble
let remoteInputs = {};      // host: {id: {input, t}}
let cam = { x: 0, y: 0 }, shake = 0, frame = 0, acc = 0, last = 0, bubbleSeq = 0;
let stageTimer = STAGE_FRAMES; // one clock for the whole stage, shared by everyone: frames left
let iceLeft = 0;            // frames of ice left
let chasing = false;        // enemies are chasing (someone is down to 30 seconds)

const snapBuf = [];         // client: recent decoded snapshots {t, d}
let lastSnap = null;
const held = { left: false, right: false, jump: false, shoot: false };
let inputChanged = false, lastInputSent = 0;
let pickedColor = 0;

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, f) => a + (b - a) * f;
const rnd = (a, b) => a + Math.random() * (b - a);
const round1 = v => Math.round(v * 10) / 10;
const round2 = v => Math.round(v * 100) / 100;
const overlap = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
const circleHitsRect = (c, e) => {
  const nx = clamp(c.x, e.x, e.x + e.w), ny = clamp(c.y, e.y, e.y + e.h);
  const dx = c.x - nx, dy = c.y - ny;
  return dx * dx + dy * dy < c.r * c.r;
};
const findPlayer = id => players.find(p => p.id === id);
const getName = () => (document.getElementById('name').value.trim() || 'Bubble').slice(0, 12);
const setStatus = t => { document.getElementById('status').textContent = t || ''; };
// 90000 frames -> "1:30"
const fmtTime = frames => {
  const s = Math.max(0, Math.ceil(frames / 60));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
