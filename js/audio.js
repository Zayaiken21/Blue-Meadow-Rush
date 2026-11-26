/* Blue Meadow Rush — audio.
   Music: plays music/<file> from a map's "music.file". If it's missing, a synth melody from the map is used.
   Sound effects: tiny synthesized blips (no files needed). */
(() => {
  'use strict';

  let ac = null;
  let track = null;
  let unlocked = false;
  let audioEl = null;
  let synthTimer = null;

  const NOTE_OFFSET = { C: -9, D: -7, E: -5, F: -4, G: -2, A: 0, B: 2 };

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

  function tone(freq, dur, type = 'triangle', vol = 0.12, t0) {
    const c = ctx();
    if (!c || !freq) return;
    const start = t0 === undefined ? c.currentTime : t0;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, start);
    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(vol, start + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    o.connect(g);
    g.connect(c.destination);
    o.start(start);
    o.stop(start + dur + 0.02);
  }

  function synthLoop(melody, bpm) {
    const c = ctx();
    if (!c || !melody || !melody.length) return;
    const step = 60 / bpm / 2;
    let when = c.currentTime + 0.05;
    let i = 0;
    const schedule = () => {
      while (when < c.currentTime + 0.4) {
        const n = melody[i % melody.length];
        if (n && n !== '-') tone(freqOf(n), step * 1.6, 'triangle', 0.07, when);
        when += step;
        i++;
      }
    };
    schedule();
    synthTimer = setInterval(schedule, 100);
  }

  function stop() {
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
    stop();
    if (!t || !unlocked) return;
    if (t.file) {
      const el = new Audio('music/' + t.file);
      el.loop = true;
      el.volume = 0.45;
      el.onerror = () => {
        if (audioEl === el) {
          audioEl = null;
          synthLoop(t.melody || [], t.bpm || 120);
        }
      };
      audioEl = el;
      const p = el.play();
      if (p && p.catch) p.catch(() => {});
    } else {
      synthLoop(t.melody || [], t.bpm || 120);
    }
  }

  function unlock() {
    if (unlocked) return;
    unlocked = true;
    ctx();
    play(track);
  }

  const Sfx = {
    shoot() { tone(880, 0.08, 'square', 0.04); },
    pop() {
      tone(1320, 0.1, 'sine', 0.1);
      tone(1760, 0.08, 'sine', 0.06, at(0.04));
    },
    jump() { tone(330, 0.12, 'triangle', 0.08); },
    coin() {
      tone(1568, 0.07, 'triangle', 0.08);
      tone(2093, 0.1, 'triangle', 0.06, at(0.05));
    },
    hurt() { tone(180, 0.35, 'sawtooth', 0.07); },
    win() { [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.25, 'triangle', 0.1, at(i * 0.12))); },
  };

  window.Music = { play, stop, unlock };
  window.Sfx = Sfx;
})();
