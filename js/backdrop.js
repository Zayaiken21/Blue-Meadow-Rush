/* Blue Meadow Rush — arcade backdrop.
   A retro synthwave scene (suns, neon grid, stars, rising bubbles, blinking marquee lights) drawn
   behind the game, so the empty space on the sides of the play area is filled with style. */
(() => {
  'use strict';

  const cv = document.getElementById('backdrop');
  if (!cv) return;
  const g = cv.getContext('2d');
  const NEON = ['#ff6fb5', '#3d7bff', '#38d46b', '#ffd166', '#9fe8ff'];
  let W = 0, H = 0, stars = [], bubbles = [], lights = [];

  function newBubble(anywhere) {
    return {
      x: Math.random() * W,
      y: anywhere ? Math.random() * H : H + 24,
      r: 4 + Math.random() * 12,
      s: 0.25 + Math.random() * 0.55,
      c: NEON[(Math.random() * 4) | 0],
      w: Math.random() * 6,
    };
  }

  function size() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth;
    H = window.innerHeight;
    cv.width = Math.round(W * dpr);
    cv.height = Math.round(H * dpr);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    stars = Array.from({ length: 110 }, () => ({
      x: Math.random() * W, y: Math.random() * H * 0.62, r: 0.5 + Math.random() * 1.4, p: Math.random() * 6,
    }));
    bubbles = Array.from({ length: 30 }, () => newBubble(true));
    lights = Array.from({ length: Math.ceil(W / 20) }, (_, i) => ({ x: i * 20 + 10, p: i % 4 }));
  }

  // Retro sun with horizontal slices cut out of its lower half
  function sun(x, y, r) {
    const sg = g.createLinearGradient(0, y - r, 0, y + r);
    sg.addColorStop(0, '#ffe066');
    sg.addColorStop(0.5, '#ff9fd6');
    sg.addColorStop(1, '#ff6fb5');
    g.fillStyle = sg;
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#0a0c3a';
    for (let i = 0; i < 6; i++) {
      const sy = y + r * (0.1 + i * 0.16);
      g.fillRect(x - r - 2, sy, r * 2 + 4, 2 + i * 0.6);
    }
  }

  function draw(t) {
    requestAnimationFrame(draw);
    const time = t / 1000;
    const horizon = H * 0.6;

    // sky: deep indigo to a hot pink glow at the horizon
    const sky = g.createLinearGradient(0, 0, 0, horizon);
    sky.addColorStop(0, '#060726');
    sky.addColorStop(0.6, '#2a1466');
    sky.addColorStop(1, '#ff6fb5');
    g.fillStyle = sky;
    g.fillRect(0, 0, W, horizon + 1);

    // stars
    for (const s of stars) {
      const tw = 0.4 + 0.6 * Math.abs(Math.sin(time * 1.3 + s.p));
      g.fillStyle = `rgba(255,255,255,${tw})`;
      g.fillRect(Math.round(s.x), Math.round(s.y), s.r > 1.2 ? 2 : 1, s.r > 1.2 ? 2 : 1);
    }

    // suns on both sides (the middle is covered by the game)
    const sr = Math.min(W, H) * 0.2;
    sun(W * 0.12, horizon - sr * 0.35, sr);
    sun(W * 0.88, horizon - sr * 0.35, sr);

    // ground: dark floor with a neon grid in perspective
    g.fillStyle = '#0a0c3a';
    g.fillRect(0, horizon, W, H - horizon);
    const vx = W / 2;
    g.strokeStyle = 'rgba(61,123,255,0.55)';
    g.lineWidth = 1;
    for (let j = -24; j <= 24; j++) {
      g.beginPath();
      g.moveTo(vx, horizon);
      g.lineTo(vx + j * W * 0.09, H);
      g.stroke();
    }
    const rows = 14;
    for (let i = 0; i < rows; i++) {
      const z = ((i + time * 0.7) % rows) / rows;
      const y = horizon + (H - horizon) * z * z;
      g.strokeStyle = `rgba(255,111,181,${0.2 + z * 0.6})`;
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(W, y);
      g.stroke();
    }

    // rising bubbles
    for (const b of bubbles) {
      b.y -= b.s;
      b.w += 0.05;
      if (b.y < -b.r * 2) Object.assign(b, newBubble(false));
      const bx = b.x + Math.sin(b.w) * 4;
      g.strokeStyle = b.c;
      g.lineWidth = 2;
      g.beginPath(); g.arc(bx, b.y, b.r, 0, Math.PI * 2); g.stroke();
      g.fillStyle = 'rgba(255,255,255,0.8)';
      g.fillRect(bx - b.r * 0.5, b.y - b.r * 0.55, 2, 2);
    }

    // marquee lights along the top and bottom edges
    const on = Math.floor(time * 6);
    for (const l of lights) {
      const c = NEON[(l.p + on) % NEON.length];
      g.fillStyle = c;
      g.fillRect(l.x - 2, 4, 4, 4);
      g.fillRect(l.x - 2, H - 8, 4, 4);
    }

    // soft scanlines over the whole scene
    g.fillStyle = 'rgba(0,0,0,0.12)';
    for (let y = 0; y < H; y += 3) g.fillRect(0, y, W, 1);
  }

  window.addEventListener('resize', size);
  size();
  requestAnimationFrame(draw);
})();
