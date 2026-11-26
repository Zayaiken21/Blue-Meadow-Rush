/* Blue Meadow Rush — the boot file. Controls, pause, the main loop and the network send-outs.
   Everything else lives in its own file: config, sprites, state, world, fx, sim, sync, render, menu, audio, net, backdrop. */

// ---------- controls ----------
const KEYS = {
  ArrowLeft: 'left', KeyA: 'left',
  ArrowRight: 'right', KeyD: 'right',
  ArrowUp: 'jump', KeyW: 'jump', Space: 'jump',
  KeyX: 'shoot', KeyJ: 'shoot', KeyZ: 'shoot',
};

// Sets one control (left, right, jump, shoot) and marks that it changed, so clients send it at once
function setHeld(k, v) {
  if (held[k] !== v) { held[k] = v; inputChanged = true; }
}

window.addEventListener('keydown', e => {
  if (!document.body.classList.contains('playing')) return;
  if (e.code === 'KeyR') { restart(); return; }
  if (e.code === 'KeyP' || e.code === 'Escape') { togglePause(); return; }
  if (e.code === 'KeyQ' && state.mode === 'paused') { returnToMenu(''); return; }
  const k = KEYS[e.code];
  if (!k) return;
  e.preventDefault();
  setHeld(k, true);
  Music.unlock();
});
window.addEventListener('keyup', e => {
  const k = KEYS[e.code];
  if (k) { setHeld(k, false); e.preventDefault(); }
});
window.addEventListener('blur', () => { for (const k in held) setHeld(k, false); });

document.querySelectorAll('#controls [data-key]').forEach(btn => {
  const k = btn.dataset.key;
  const on = e => { e.preventDefault(); setHeld(k, true); btn.classList.add('on'); Music.unlock(); };
  const off = e => { e.preventDefault(); setHeld(k, false); btn.classList.remove('on'); };
  btn.addEventListener('pointerdown', on);
  btn.addEventListener('pointerup', off);
  btn.addEventListener('pointercancel', off);
  btn.addEventListener('pointerleave', off);
});

// The menu button on the pause screen
document.getElementById('quit').addEventListener('click', () => returnToMenu(''));

// Tap the game: start again after the end, or resume from pause
canvas.addEventListener('pointerdown', e => {
  Music.unlock();
  // The pause button is drawn in the top-right corner of the game
  if (state.mode === 'play' || state.mode === 'paused') {
    const r = canvas.getBoundingClientRect();
    const x = (e.clientX - r.left) * VW / r.width, y = (e.clientY - r.top) * VH / r.height;
    const pb = PAUSE_BOX;
    if (x >= pb.x && x <= pb.x + pb.w && y >= pb.y && y <= pb.y + pb.h) { togglePause(); return; }
  }
  if (state.mode === 'over' || state.mode === 'clear') restart();
  else if (state.mode === 'paused') togglePause();
});

// ---------- network send-outs ----------
// Clients: send controls the moment they change, plus a heartbeat (not tied to the frame rate)
setInterval(() => {
  if (role !== 'client') return;
  const now = performance.now();
  if (!inputChanged && now - lastInputSent < INPUT_HEARTBEAT) return;
  inputChanged = false;
  lastInputSent = now;
  Net.send({ t: 'send', to: 'host', data: { t: 'in', input: { left: held.left, right: held.right, jump: held.jump, shoot: held.shoot } } });
}, 8);

// Host: snapshots at a steady rate, independent of frame timing
setInterval(() => {
  if (role === 'host' && map) Net.send({ t: 'send', to: 'all', data: makeSnap() });
}, 1000 / SNAP_HZ);

// ---------- main loop ----------
// Fixed physics steps (60 per second), drawn every animation frame
function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min(now - last, 100);
  last = now;
  acc += dt;
  while (acc >= STEP) {
    acc -= STEP;
    if (role === 'client') clientTick();
    else tick();
  }
  updateParticles();
  shake *= 0.9;
  document.body.classList.toggle('paused', state.mode === 'paused');
  render();
}

last = performance.now();
requestAnimationFrame(loop);
