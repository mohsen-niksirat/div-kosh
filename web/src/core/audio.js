// Tiny synthesized sound effects via Web Audio (no asset files).

let ctx = null;
let muted = false;

export function initAudio() {
  if (ctx) return;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  document.addEventListener('pointerdown', () => ctx?.resume(), { once: true });
}

function tone(freq, dur, type = 'square', gain = 0.05, slide = 0) {
  if (!ctx || muted) return;
  const t = ctx.currentTime;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), t + dur);
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(ctx.destination);
  o.start(t);
  o.stop(t + dur);
}

let lastPickup = 0;

export const sfx = {
  mute() {
    muted = true;
  },
  unmute() {
    muted = false;
    ctx?.resume();
  },
  hit() {
    tone(140, 0.18, 'sawtooth', 0.06, -80);
  },
  fury() {
    tone(220, 0.4, 'square', 0.06, 440);
  },
  boss() {
    tone(80, 0.6, 'sawtooth', 0.08, -30);
  },
  explode() {
    tone(60, 0.35, 'square', 0.08, -40);
  },
  levelup() {
    tone(523, 0.12, 'square', 0.05);
    setTimeout(() => tone(784, 0.22, 'square', 0.05), 110);
  },
  pickup() {
    if (!ctx || muted) return;
    const now = ctx.currentTime;
    if (now - lastPickup < 0.08) return;
    lastPickup = now;
    tone(880, 0.07, 'sine', 0.04, 440);
  },
};
