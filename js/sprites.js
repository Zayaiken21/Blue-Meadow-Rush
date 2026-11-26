/* Blue Meadow Rush — pixel sprites and small colour helpers.
   Each sprite is a list of rows; each character is one pixel, '.' is see-through.
   k outline · r body · d shade · l light · w white · c ice · C ice shade · y gold */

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

// A canvas with the sprite drawn in colour. `tint` replaces the body colours (enemies use their own colour).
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

// Mix two hex colours (t=0 gives a, t=1 gives b). Returns hex.
function mix(a, b, t) {
  const toRGB = h => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  const A = toRGB(a), B = toRGB(b);
  const c = A.map((v, i) => Math.round(v + (B[i] - v) * t));
  return '#' + c.map(v => v.toString(16).padStart(2, '0')).join('');
}

// A hex colour with an alpha, as an rgba() string
function hexA(h, a) {
  const n = parseInt(h.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}
