/* Blue Meadow Rush — sound.
   Music: plays music/<file> from a map's "music.file". If it's missing, a synth melody from the map is used.
   Chase: when enemies start chasing, a faster synth pulse is layered in and the music is ducked.
   Sound effects: synthesized (no files needed), one distinct sound for each game event. */
(() => {
  'use strict';

  let ac = null;
  let track = null;
  let unlocked = false;
  let audioEl = null;
  let synthTimer = null;
  let chaseTimer = null;
  let chaseOn = false;
  const MUSIC_VOL = 0.45;

  const NOTE_OFFSET = { C: -9, D: -7, E: -5, F: -4, G: -2, A: 0, B: 2 };
  const CHASE_NOTES = ['A3', 'C4', 'E4', 'A4', 'E4', 'C4', 'A3', 'G3'];

  function freqOf(name) {
    const m = /^([A-G])(#?)(\d)$/.exec(name);
    if (!m) return 0;
    const semi = NOTE_OFFSET[m[1]] + (m[2] ? 1 : 0) + (parseInt(m[3], 10) - 4) * 12;
    return 440 * Math.pow(2, semi / 12);
  }

  function ctx() {
    if (!ac) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) ac = new AC();
    }
    if (ac && ac.state === 'suspended') ac.resume();
    return ac;
  }

  function at(dt) {
    const c = ctx();
    return c ? c.currentTime + dt : 0;
  }

  // One oscillator note. slideTo glides the pitch to a new value over the note.
  function tone(freq, dur, type = 'triangle', vol = 0.12, t0, slideTo) {
    const c = ctx();
    if (!c || !freq) return;
    const start = t0 === undefined ? c.currentTime : t0;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, start);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, start + dur);
    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(vol, start + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    o.connect(g);
    g.connect(c.destination);
    o.start(start);
    o.stop(start + dur + 0.02);
  }

  // A short burst of noise (wind / whoosh)
  function noise(dur, vol) {
    const c = ctx();
    if (!c) return;
    const len = Math.floor(c.sampleRate * dur);
    const buf = c.createBuffer(1, len, c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = c.createBufferSource();
    src.buffer = buf;
    const g = c.createGain();
    g.gain.value = vol;
    src.connect(g);
    g.connect(c.destination);
    src.start();
  }

  // Loop a melody (a list of note names, '-' is a rest). Returns the timer to stop it.
  function synthLoop(melody, bpm, type = 'triangle', vol = 0.07) {
    const c = ctx();
    if (!c || !melody || !melody.length) return null;
    const step = 60 / bpm / 2;
    let when = c.currentTime + 0.05;
    let i = 0;
    const schedule = () => {
      while (when < c.currentTime + 0.4) {
        const n = melody[i % melody.length];
        if (n && n !== '-') tone(freqOf(n), step * 1.6, type, vol, when);
        when += step;
        i++;
      }
    };
    schedule();
    return setInterval(schedule, 100);
  }

  function stopMusic() {
    clearInterval(synthTimer);
    synthTimer = null;
    if (audioEl) {
      audioEl.pause();
      audioEl.src = '';
      audioEl = null;
    }
  }

  function play(t) {
    track = t;
    stopMusic();
    if (!t || !unlocked) return;
    if (t.file) {
      const el = new Audio('music/' + t.file);
      el.loop = true;
      el.volume = chaseOn ? 0.2 : MUSIC_VOL;
      el.onerror = () => {
        if (audioEl === el) {
          audioEl = null;
          synthTimer = synthLoop(t.melody || [], t.bpm || 120);
        }
      };
      audioEl = el;
      const p = el.play();
      if (p && p.catch) p.catch(() => {});
    } else {
      synthTimer = synthLoop(t.melody || [], t.bpm || 120);
    }
  }

  // Chase layer: a fast pulse on top of the music, and the music goes quieter
  function chase(on) {
    chaseOn = !!on;
    if (audioEl) audioEl.volume = chaseOn ? 0.2 : MUSIC_VOL;
    clearInterval(chaseTimer);
    chaseTimer = null;
    if (chaseOn && unlocked) chaseTimer = synthLoop(CHASE_NOTES, 200, 'square', 0.035);
  }

  function unlock() {
    if (unlocked) return;
    unlocked = true;
    ctx();
    play(track);
    if (chaseOn) chase(true);
  }

  const Sfx = {
    shoot() { tone(880, 0.08, 'square', 0.04); },
    pop() {
      tone(1320, 0.1, 'sine', 0.1);
      tone(1760, 0.08, 'sine', 0.06, at(0.04));
    },
    jump() { tone(330, 0.12, 'triangle', 0.08); },
    float() { tone(520, 0.22, 'sine', 0.07, undefined, 900); },
    coin() {
      tone(1568, 0.07, 'triangle', 0.08);
      tone(2093, 0.1, 'triangle', 0.06, at(0.05));
    },
    die() { tone(520, 0.35, 'sawtooth', 0.07, undefined, 110); },
    trap() {
      tone(300, 0.25, 'sine', 0.1, undefined, 700);
      tone(700, 0.12, 'sine', 0.06, at(0.22));
    },
    warp() {
      noise(0.3, 0.05);
      tone(260, 0.35, 'sine', 0.08, undefined, 1400);
    },
    ice() { [1568, 2093, 2637].forEach((f, i) => tone(f, 0.3, 'triangle', 0.06, at(i * 0.06))); },
    clock() {
      tone(1000, 0.04, 'square', 0.05);
      tone(1000, 0.04, 'square', 0.05, at(0.12));
      tone(880, 0.5, 'triangle', 0.08, at(0.24));
    },
    heart() { [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.18, 'triangle', 0.08, at(i * 0.07))); },
    timeup() { [880, 660, 440, 220].forEach((f, i) => tone(f, 0.22, 'square', 0.06, at(i * 0.2))); },
    gameover() { [392, 349, 330, 262].forEach((f, i) => tone(f, 0.35, 'triangle', 0.1, at(i * 0.3))); },
    chase() {
      tone(300, 0.45, 'sawtooth', 0.05, undefined, 600);
      tone(600, 0.45, 'sawtooth', 0.05, at(0.5), 300);
    },
    pause() {
      tone(660, 0.08, 'square', 0.05);
      tone(440, 0.1, 'square', 0.05, at(0.1));
    },
    resume() {
      tone(440, 0.08, 'square', 0.05);
      tone(660, 0.1, 'square', 0.05, at(0.1));
    },
    win() { [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.25, 'triangle', 0.1, at(i * 0.12))); },
    none() {},
  };
  Sfx.hurt = Sfx.die;

  window.Music = { play, stop: stopMusic, unlock, chase };
  window.Sfx = Sfx;
})();
