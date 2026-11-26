/* Blue Meadow Rush — settings. Change the numbers here, not in the game code.
   Loaded first; every other game file can read these names. */

const T = 16;                  // tile size (logical px)
const VW = 480, VH = 240;      // logical screen size (the canvas is this many pixels)
const STEP = 1000 / 60;        // physics step: 60 per second
const SNAP_HZ = 15;            // host sends a game snapshot this many times a second
const INTERP_MS = 110;         // other players are drawn this far in the past, so their motion is smooth
const INPUT_HEARTBEAT = 50;    // clients resend their controls at least this often (ms)

const MAX_TRIES = 3;           // tries (hearts) at the start of a stage
const MAX_LIVES = 5;           // a heart adds a try, up to this
const STAGE_FRAMES = 90 * 60;  // each player has their own 90-second clock per stage
const CHASE_FRAMES = 30 * 60;  // when a player's clock is down to 30 seconds, enemies chase
const CHASE_SPEED = 0.9;       // chase speed (walking is 0.5, running is 1.9)
const ICE_FRAMES = 6 * 60;     // ice bubble: enemies slowed for 6 seconds
const ICE_SLOW = 0.35;         // how slow the enemies go under ice
const CLOCK_FRAMES = 10 * 60;  // clock bubble: +10 seconds on the collector's own clock
const FLOATER_LIFE = 20 * 60;  // a power-up bubble pops away after 20 seconds if nobody grabs it

// Power-up bubbles. A map can change any of these with a "bubbles" block in its JSON.
//   every: seconds between releases from each hole
//   walk:  [min, max] seconds a bubble travels along the floor before floating up
//   kinds: which power-ups can come out
const BUBBLE_DEFAULTS = { every: 4, walk: [2, 4], kinds: ['ice', 'clock', 'heart'] };

// Player colours (the menu picks one of these 4)
const PALETTE = [
  { mid: '#ff6fb5', dark: '#b0186a', light: '#ffe0f2' },  // pink
  { mid: '#3d7bff', dark: '#0c2a8a', light: '#dbe7ff' },  // royal blue
  { mid: '#38d46b', dark: '#0f6b33', light: '#dcffe9' },  // green
  { mid: '#ffd166', dark: '#a86b00', light: '#fff4cc' },  // gold
];
const ENEMY_COLORS = ['#ff4fa3', '#33e07a', '#7aa7ff', '#ff9a3d'];
const ITEM_COLORS = { ice: '#9fe8ff', clock: '#ffd166', heart: '#ff6fb5' };
