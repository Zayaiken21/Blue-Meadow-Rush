/* Blue Meadow Rush — drawing. Only reads the game state; never changes it.
   Bubbles are drawn here: they inflate when they appear, their colours drift through
   pink, royal blue and green, and the rim shimmers. */

const canvas = document.getElementById('game');
// Arcade pixel font for the game screen (falls back to monospace until it loads)
if (document.fonts) document.fonts.load('8px "Press Start 2P"').catch(() => {});
const ctx = canvas.getContext('2d');

// ---------- bubble colour and life ----------
const BUBBLE_CYCLE = ['#ff6fb5', '#3d7bff', '#38d46b'];   // pink, royal blue, green

// A colour that slides smoothly through pink -> blue -> green and back. t is in "steps" (one step per colour).
function cycleColor(t) {
  const u = ((t % 3) + 3) % 3;
  const i = Math.floor(u), f = u - i;
  const s = f * f * (3 - 2 * f);
  return mix(BUBBLE_CYCLE[i], BUBBLE_CYCLE[(i + 1) % 3], s);
}

// Bounce-out curve: a bubble overshoots a little as it inflates
function easeOutBack(x) {
  const c1 = 1.70158, c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}

// How many frames a bubble has been on screen (it inflates over the first 36 frames)
const bubbleBirth = new Map();
const liveKeys = new Set();
function ageOf(key) {
  liveKeys.add(key);
  if (!bubbleBirth.has(key)) bubbleBirth.set(key, frame);
  return frame - bubbleBirth.get(key);
}
// Forget bubbles that have popped, so the map never grows
function pruneBirths() {
  for (const k of bubbleBirth.keys()) if (!liveKeys.has(k)) bubbleBirth.delete(k);
}

// ---------- shapes ----------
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

function shadow(x, y, rx, a) {
  ctx.fillStyle = `rgba(10,16,48,${a})`;
  ctx.beginPath(); ctx.ellipse(x, y, rx, 2, 0, 0, Math.PI * 2); ctx.fill();
}

function cloudPath(x, y, s) {
  ctx.beginPath();
  ctx.arc(x, y, 12 * s, 0, Math.PI * 2);
  ctx.arc(x + 14 * s, y - 6 * s, 15 * s, 0, Math.PI * 2);
  ctx.arc(x + 30 * s, y, 11 * s, 0, Math.PI * 2);
  ctx.rect(x - 8 * s, y, 46 * s, 8 * s);
}

// ---------- bubbles ----------
// One bubble. tint = {light, mid, dark} in a player's colour (or null for a plain bubble).
// seed keeps neighbouring bubbles out of step. age (frames on screen) makes it inflate in.
function drawBubble(x, y, r0, t, a = 1, tint = null, seed = 0, age = null) {
  let r = r0, al = a;
  if (age !== null) {
    r *= Math.max(0.04, age < 36 ? easeOutBack(Math.max(0, age) / 36) : 1);
    al *= Math.min(1, age / 10);
  }
  if (r < 0.5 || al <= 0) return;
  r *= 1 + Math.sin(t * 0.12 + seed) * 0.035;      // a gentle wobble

  // Blended colours that slide over time
  const cA = cycleColor(t * 0.01 + seed);
  const cB = cycleColor(t * 0.01 + seed + 1.5);
  const light = tint ? tint.light : '#ffffff';
  const mid = tint ? mix(tint.mid, cA, 0.45) : cA;
  const dark = tint ? mix(tint.dark, cB, 0.35) : mix(cB, '#0a1030', 0.3);

  // Body: glossy light centre blending into the colour and a dark rim
  const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.08, x, y, r);
  g.addColorStop(0, `rgba(255,255,255,${0.95 * al})`);
  g.addColorStop(0.3, hexA(light, 0.75 * al));
  g.addColorStop(0.7, hexA(mid, 0.5 * al));
  g.addColorStop(1, hexA(dark, 0.9 * al));
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();

  // A second colour drifting inside, so the bubble keeps changing
  const sx = x + Math.cos(t * 0.03 + seed) * r * 0.3, sy = y + Math.sin(t * 0.04 + seed) * r * 0.3;
  const g2 = ctx.createRadialGradient(sx, sy, 0, sx, sy, r * 0.6);
  g2.addColorStop(0, hexA(cB, 0.35 * al));
  g2.addColorStop(1, hexA(cB, 0));
  ctx.fillStyle = g2;
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();

  // Iridescent rim: the colours slide round the edge
  const ang = t * 0.02 + seed;
  const rim = ctx.createLinearGradient(x + Math.cos(ang) * r, y + Math.sin(ang) * r,
    x - Math.cos(ang) * r, y - Math.sin(ang) * r);
  rim.addColorStop(0, hexA(cA, 0.95 * al));
  rim.addColorStop(0.5, hexA(light, 0.9 * al));
  rim.addColorStop(1, hexA(cB, 0.95 * al));
  ctx.strokeStyle = rim;
  ctx.lineWidth = 1.4;
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();

  // Shine: a bright arc that turns slowly
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(t * 0.03 + seed);
  ctx.scale(1, 0.45);
  ctx.strokeStyle = `rgba(255,255,255,${0.85 * al})`;
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(0, 0, r * 0.7, -2.4, -1.2); ctx.stroke();
  ctx.restore();

  ctx.fillStyle = `rgba(255,255,255,${0.95 * al})`;
  ctx.beginPath(); ctx.arc(x - r * 0.4, y - r * 0.45, r * 0.14, 0, Math.PI * 2); ctx.fill();
}

// ---------- world ----------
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
    drawBubble(x, y, b.r * b.scale, frame, b.alpha, null, b.r * 3);
  }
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

// Power-up bubbles: a blended glass bubble with the item inside
function drawFloaters() {
  for (const f of floaters) {
    const cx = f.x, cy = f.y;
    if (cx < cam.x - 24 || cx > cam.x + VW + 24 || cy < cam.y - 24 || cy > cam.y + VH + 24) continue;
    const col = ITEM_COLORS[f.kind] || '#ffffff';
    const tint = { light: '#ffffff', mid: col, dark: mix(col, '#0a1030', 0.4) };
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = col;
    ctx.globalAlpha = 0.25;
    ctx.beginPath(); ctx.arc(cx, cy, 13 + Math.sin(frame * 0.1 + f.id) * 1.5, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    drawBubble(cx, cy, 10, frame, 0.95, tint, f.id, ageOf('f' + f.id));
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

// Player bubbles: each one takes its owner's colour (a host's bubble uses the owner's palette index)
function drawBubbles() {
  for (const b of bubbles) {
    const pal = b.pal || PALETTE[(b.color | 0) % PALETTE.length];
    const floating = b.mode === 'float';
    drawBubble(b.x, b.y, b.r + (floating ? Math.sin(frame * 0.2) * 0.5 : 0), frame, 1, pal,
      b.id, ageOf('b' + b.id));
  }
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

// ---------- HUD ----------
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
  const myTimer = me2 ? me2.timer : STAGE_FRAMES;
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

  // my own clock (top right): pulses red once I'm down to the last 30 seconds
  const tlabel = fmtTime(myTimer);
  ctx.font = 'bold 12px "Press Start 2P", monospace';
  const tw = ctx.measureText(tlabel).width + 34;
  const urgent = myTimer <= CHASE_FRAMES;
  const pulse = 0.5 + 0.5 * Math.sin(frame * 0.2);
  pill(VW - 6 - tw, 6, tw, 22, urgent ? `rgba(255,79,109,${0.5 + 0.5 * pulse})` : 'rgba(255,111,181,0.75)');
  ctx.drawImage(sprite('clock'), VW - 6 - tw + 7, 11);
  ctx.fillStyle = urgent ? `rgb(255,${Math.round(120 + 100 * pulse)},${Math.round(140 + 60 * pulse)})` : '#fff';
  ctx.fillText(tlabel, VW - 6 - tw + 24, 17.5);

  // map name (top centre)
  const label = ((map && map.name) || '').toUpperCase();
  ctx.font = 'bold 10px "Press Start 2P", monospace';
  const w = ctx.measureText(label).width + 26;
  pill(VW / 2 - w / 2, 6, w, 22);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd6ef';
  ctx.fillText(label, VW / 2, 17.5);

  // "they're chasing" banner: blinks while the enemies are after someone
  if (state.mode === 'play' && chasing && frame % 180 < 120) {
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

// Multiplayer: everyone's own clock, bottom left
function drawRoster() {
  if (role === 'solo' || !players.length) return;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  const rows = players.slice(0, 4);
  rows.forEach((p, i) => {
    const y = VH - 8 - (rows.length - i) * 18;
    const value = p.timeOut ? 'OUT' : (!p.alive && p.lives <= 0 ? 'X' : fmtTime(p.timer));
    const text = `${p.name.slice(0, 8)} ${value}`;
    ctx.font = 'bold 8px "Press Start 2P", monospace';
    const w = ctx.measureText(text).width + 30;
    pill(6, y, w, 16, p.pal.mid);
    ctx.fillStyle = p.pal.mid;
    ctx.beginPath(); ctx.arc(15, y + 8, 4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.fillText(text, 24, y + 9);
  });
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

// ---------- the whole picture ----------
function render() {
  liveKeys.clear();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, VW, VH);
  if (!map) {
    ctx.fillStyle = '#0a1030';
    ctx.fillRect(0, 0, VW, VH);
    drawOverlay('LOADING', state.msg || '');
    pruneBirths();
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
  drawFloaters();
  drawGoal();
  for (const e of enemies) drawEnemy(e);
  drawBubbles();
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
  drawRoster();
  if (state.mode === 'over') {
    drawOverlay(state.reason === 'time' ? "TIME'S UP" : 'OUT OF TRIES', 'tap or press R to start again');
  } else if (state.mode === 'clear') {
    drawOverlay('STAGE CLEAR!', map.next ? 'tap or press R for the next stage' : 'tap or press R to play again');
  } else if (state.mode === 'paused') {
    drawOverlay('PAUSED', 'press P or tap to resume');
  } else if (state.mode === 'loading') {
    drawOverlay('LOADING', state.msg || '');
  }

  // arcade finish: scanlines and a neon frame
  ctx.fillStyle = 'rgba(0,0,0,0.13)';
  for (let y = 0; y < VH; y += 3) ctx.fillRect(0, y, VW, 1);
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#ff6fb5';
  ctx.strokeRect(1.5, 1.5, VW - 3, VH - 3);
  ctx.lineWidth = 1;
  ctx.strokeStyle = '#3d7bff';
  ctx.strokeRect(5.5, 5.5, VW - 11, VH - 11);

  pruneBirths();
}
