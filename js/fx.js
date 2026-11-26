/* Blue Meadow Rush — effects: particles, sounds on events, screen shake and vibration.
   Host and solo create the effects. Clients get the same events from the host's snapshots. */

// Changes the game mode and plays the sound for the change
function setMode(m, reason) {
  if (reason !== undefined) state.reason = reason;
  const prev = state.mode;
  if (prev === m) return;
  state.mode = m;
  if (m === 'clear') Sfx.win();
  else if (m === 'over') (state.reason === 'time' ? Sfx.timeup : Sfx.gameover)();
  else if (m === 'paused') Sfx.pause();
  else if (m === 'play' && prev === 'paused') Sfx.resume();
}

function sfx(k) {
  const f = Sfx[k];
  if (typeof f === 'function') f();
}

function buzz(pattern) {
  if (navigator.vibrate) { try { navigator.vibrate(pattern); } catch (e) { /* not allowed yet */ } }
}

// Shake the screen, strongest when the explosion is near the local player
function impact(x, y, amount) {
  const lp = role === 'client' ? me : findPlayer(localId);
  let k = 1;
  if (lp) k = clamp(1 - Math.hypot(lp.x + lp.w / 2 - x, lp.y + lp.h / 2 - y) / 240, 0, 1);
  shake = Math.max(shake, amount * k);
}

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

// Visuals, sound and shake for one game event. The host also queues it for the clients.
// jump is not sent: each device plays its own jump straight away.
function emit(k, x, y, color, n = 12, speed = 1.6) {
  burst(x, y, color, n, speed);
  sfx(k);
  if (k === 'die' || k === 'timeup') impact(x, y, 14);
  else if (k === 'pop' || k === 'trap') impact(x, y, 5);
  else if (k === 'coin' || k === 'clock' || k === 'ice' || k === 'heart') impact(x, y, 1);
  if (role === 'host' && k !== 'jump') events.push({ k, x, y, c: color, n, s: speed });
}

function updateParticles() {
  for (const p of particles) {
    p.x += p.vx; p.y += p.vy; p.vy += 0.05; p.vx *= 0.98; p.life++;
  }
  particles = particles.filter(p => p.life < p.max);
}
