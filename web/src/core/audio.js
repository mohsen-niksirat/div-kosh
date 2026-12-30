// Synthesized Shahnameh Web Audio engine (zero external audio files).
// Lazy AudioContext creation on first gesture, routed through masterGain and
// DynamicsCompressorNode to prevent clipping, with short attack ramps,
// repeatable resume for iOS/tab switches, and a subtle ambient dhol/drone loop.

let ctx = null;
let musicBus = null;
let sfxBus = null;
let masterGain = null;
let compressor = null;
let noiseBuffer = null;
let muted = false;
let sfxVolume = 0.9;
let ambientEnabled = true;
let paused = false;
let inGame = false;
let ambientTimer = null;
let ambientNextBar = 0;
let listenersBound = false;

const throttles = Object.create(null);
let xpChain = 0;
let lastXpAt = 0;

function canPlay() {
  return !!ctx && !muted && ctx.state === 'running';
}

function shouldAmbientPlay() {
  if (typeof document !== 'undefined' && document.hidden) return false;
  return ambientEnabled && !!ctx && !muted && !paused && inGame && ctx.state === 'running';
}

function getAC() {
  if (typeof window === 'undefined') return null;
  return window.AudioContext || window.webkitAudioContext || null;
}

function createNoiseBuffer(ac) {
  const len = Math.floor(ac.sampleRate * 0.4);
  const buf = ac.createBuffer(1, len, ac.sampleRate);
  const ch = buf.getChannelData(0);
  let last = 0;
  for (let i = 0; i < len; i++) {
    // Slightly warm pink-ish tilt so hits/drums never hiss harshly.
    const white = Math.random() * 2 - 1;
    last = (last + 0.08 * white) / 1.08;
    ch[i] = white * 0.65 + last * 0.35;
  }
  return buf;
}

function ensureCtx() {
  if (ctx) return ctx;
  const AC = getAC();
  if (!AC) return null;
  try {
    ctx = new AC();
    compressor = ctx.createDynamicsCompressor();
    compressor.threshold.setValueAtTime(-18, ctx.currentTime);
    compressor.knee.setValueAtTime(18, ctx.currentTime);
    compressor.ratio.setValueAtTime(4, ctx.currentTime);
    compressor.attack.setValueAtTime(0.005, ctx.currentTime);
    compressor.release.setValueAtTime(0.15, ctx.currentTime);

    masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(muted ? 0 : 0.85, ctx.currentTime);

    musicBus = ctx.createGain();
    musicBus.gain.setValueAtTime(0.32, ctx.currentTime);

    sfxBus = ctx.createGain();
    sfxBus.gain.setValueAtTime(sfxVolume * 1.9, ctx.currentTime);

    musicBus.connect(masterGain);
    sfxBus.connect(masterGain);
    masterGain.connect(compressor);
    compressor.connect(ctx.destination);
    noiseBuffer = createNoiseBuffer(ctx);
  } catch {
    ctx = null;
  }
  return ctx;
}

function unlock() {
  const ac = ensureCtx();
  if (!ac) return;
  if (ac.state === 'suspended' && !muted) {
    ac.resume().catch(() => {});
  }
  if (shouldAmbientPlay()) startAmbient();
}

function handleVisibility() {
  if (!ctx) return;
  if (typeof document !== 'undefined' && document.hidden) {
    stopAmbient();
    if (ctx.state === 'running') ctx.suspend().catch(() => {});
  } else if (!muted && !paused && ctx.state === 'suspended') {
    ctx.resume().then(() => {
      if (shouldAmbientPlay()) startAmbient();
    }).catch(() => {});
  }
}

export function initAudio() {
  if (listenersBound || typeof document === 'undefined') return;
  listenersBound = true;
  // Repeatable gesture listeners (NOT once: true) so iOS interrupts recover cleanly.
  document.addEventListener('pointerdown', unlock, { passive: true });
  document.addEventListener('keydown', unlock, { passive: true });
  document.addEventListener('visibilitychange', handleVisibility);
}

function vary(val, pct = 0.12) {
  return val * (1 + (Math.random() * 2 - 1) * pct);
}

function allowThrottled(name, minGapSec) {
  if (!canPlay()) return false;
  const now = ctx.currentTime;
  const prev = throttles[name] ?? -10;
  if (now - prev < minGapSec) return false;
  throttles[name] = now;
  return true;
}

function tone(freq, dur, { type = 'triangle', gain = 0.06, slide = 0, delay = 0, filterFreq = 0, bus = sfxBus } = {}) {
  if (!ctx || muted || !bus) return;
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(Math.max(30, freq), t);
  if (slide) {
    o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
  }
  const atk = Math.min(0.005, dur * 0.2);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(Math.max(0.0002, gain), t + atk);
  g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(atk + 0.01, dur));

  if (filterFreq > 0) {
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(filterFreq, t);
    o.connect(f).connect(g).connect(bus);
  } else {
    o.connect(g).connect(bus);
  }
  o.start(t);
  o.stop(t + dur + 0.02);
}

function noiseBurst(dur, { gain = 0.05, filterType = 'bandpass', freq = 900, q = 1.4, delay = 0, bus = sfxBus } = {}) {
  if (!ctx || muted || !noiseBuffer || !bus) return;
  const t = ctx.currentTime + delay;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer;
  const f = ctx.createBiquadFilter();
  f.type = filterType;
  f.frequency.setValueAtTime(freq, t);
  f.Q.setValueAtTime(q, t);
  const g = ctx.createGain();
  const atk = Math.min(0.004, dur * 0.2);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(Math.max(0.0002, gain), t + atk);
  g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(atk + 0.01, dur));
  src.connect(f).connect(g).connect(bus);
  src.start(t);
  src.stop(t + Math.min(0.39, dur + 0.02));
}

function dholHit(t, strength = 1, isRim = false) {
  if (!ctx || !musicBus) return;
  if (isRim) {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.setValueAtTime(1150, t);
    f.Q.setValueAtTime(3.2, t);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.03 * strength, t + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.07);
    src.connect(f).connect(g).connect(musicBus);
    src.start(t);
    src.stop(t + 0.09);
    return;
  }
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = 'sine';
  o.frequency.setValueAtTime(98, t);
  o.frequency.exponentialRampToValueAtTime(50, t + 0.16);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(0.085 * strength, t + 0.004);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);
  o.connect(g).connect(musicBus);
  o.start(t);
  o.stop(t + 0.26);
}

function droneBar(t, dur) {
  if (!ctx || !musicBus) return;
  // Subtle D2 + A2 warm Persian modal drone under the tombak pulse.
  for (const [freq, amp] of [[73.42, 0.035], [110.0, 0.018]]) {
    const o = ctx.createOscillator();
    const f = ctx.createBiquadFilter();
    const g = ctx.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(freq, t);
    f.type = 'lowpass';
    f.frequency.setValueAtTime(210, t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(amp, t + 0.25);
    g.gain.setValueAtTime(amp, t + dur - 0.28);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(f).connect(g).connect(musicBus);
    o.start(t);
    o.stop(t + dur + 0.05);
  }
}

function scheduleAmbient() {
  if (!shouldAmbientPlay()) {
    stopAmbient();
    return;
  }
  const barDur = 1.6; // Gentle 6/8 Shahnameh march feel
  const step = barDur / 6;
  const lookahead = 0.28;
  const now = ctx.currentTime;
  if (ambientNextBar < now) ambientNextBar = now + 0.05;
  while (ambientNextBar < now + lookahead) {
    const t = ambientNextBar;
    droneBar(t, barDur);
    // 6/8 pattern: TOM . bak TOM . bak
    dholHit(t, 1.0, false);
    dholHit(t + step * 2, 0.7, true);
    dholHit(t + step * 3, 0.85, false);
    dholHit(t + step * 5, 0.55, true);
    ambientNextBar += barDur;
  }
}

function startAmbient() {
  if (ambientTimer !== null || !shouldAmbientPlay()) return;
  ambientNextBar = ctx.currentTime + 0.05;
  scheduleAmbient();
  ambientTimer = setInterval(scheduleAmbient, 120);
}

function stopAmbient() {
  if (ambientTimer !== null) {
    clearInterval(ambientTimer);
    ambientTimer = null;
  }
}

function updateMasterGain() {
  if (!ctx || !masterGain) return;
  const target = muted ? 0 : paused ? 0.2 : 0.85;
  masterGain.gain.setTargetAtTime(target, ctx.currentTime, 0.025);
}

export const sfx = {
  setMuted(m) {
    muted = !!m;
    updateMasterGain();
    if (muted) stopAmbient();
    else {
      unlock();
      if (shouldAmbientPlay()) startAmbient();
    }
  },
  setVolume(v) {
    const n = typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0.9;
    sfxVolume = n;
    if (ctx && sfxBus) {
      sfxBus.gain.setTargetAtTime(sfxVolume * 1.9, ctx.currentTime, 0.02);
    }
  },
  setAmbientEnabled(on) {
    ambientEnabled = Boolean(on);
    if (!ambientEnabled) stopAmbient();
    else if (shouldAmbientPlay()) startAmbient();
  },
  isMuted() {
    return muted;
  },
  mute() {
    this.setMuted(true);
  },
  unmute() {
    this.setMuted(false);
  },
  setPaused(p) {
    paused = !!p;
    updateMasterGain();
    if (paused) stopAmbient();
    else if (shouldAmbientPlay()) startAmbient();
  },
  setInGame(active) {
    inGame = !!active;
    if (!inGame) stopAmbient();
    else if (shouldAmbientPlay()) startAmbient();
  },
  // Channel 3: Enemy / player hit (meaty low thud + pitch-varied crunch)
  hit() {
    if (!allowThrottled('hit', 0.06)) return;
    tone(vary(115, 0.12), 0.16, { type: 'sawtooth', gain: 0.13, slide: -65, filterFreq: vary(760, 0.12) });
    noiseBurst(0.08, { gain: 0.09, filterType: 'lowpass', freq: vary(620, 0.15), q: 0.9 });
  },
  kill() {
    if (!allowThrottled('kill', 0.07)) return;
    tone(vary(130, 0.12), 0.075, { type: 'triangle', gain: 0.075, slide: -75 });
    noiseBurst(0.065, { gain: 0.06, filterType: 'bandpass', freq: vary(680, 0.15), q: 1.5 });
  },
  // Channel 1: Fire / release (mace, bow, dagger)
  mace() {
    if (!allowThrottled('mace', 0.13)) return;
    tone(vary(520, 0.1), 0.14, { type: 'triangle', gain: 0.058, slide: -95, filterFreq: vary(1900, 0.12) });
    tone(vary(795, 0.11), 0.11, { type: 'square', gain: 0.03, slide: -145, filterFreq: vary(1600, 0.12) });
    noiseBurst(0.075, { gain: 0.055, filterType: 'bandpass', freq: vary(980, 0.14), q: 1.2 });
  },
  bow() {
    if (!allowThrottled('bow', 0.11)) return;
    tone(vary(360, 0.11), 0.095, { type: 'triangle', gain: 0.065, slide: -165, filterFreq: vary(1700, 0.12) });
    noiseBurst(0.045, { gain: 0.048, filterType: 'highpass', freq: vary(1800, 0.12), q: 0.8 });
  },
  dagger() {
    if (!allowThrottled('dagger', 0.09)) return;
    tone(vary(920, 0.14), 0.055, { type: 'triangle', gain: 0.052, slide: -420, filterFreq: 2500 });
    noiseBurst(0.04, { gain: 0.042, filterType: 'highpass', freq: vary(2200, 0.12), q: 1.0 });
  },
  // Channel 2: Projectile whiz (soft throttled air swoosh)
  whiz() {
    if (!allowThrottled('whiz', 0.09)) return;
    noiseBurst(0.09, { gain: 0.035, filterType: 'bandpass', freq: vary(1450, 0.15), q: 2.4 });
  },
  // Channel 4: Wall / stone chip tick and resonant shield metallic clank
  wallHit() {
    if (!allowThrottled('wallHit', 0.07)) return;
    tone(vary(240, 0.15), 0.055, { type: 'square', gain: 0.048, slide: -120, filterFreq: vary(900, 0.15) });
    noiseBurst(0.05, { gain: 0.052, filterType: 'bandpass', freq: vary(1250, 0.15), q: 2.0 });
  },
  shieldHit() {
    if (!allowThrottled('shieldHit', 0.08)) return;
    // Resonant metallic "ding" ring for div_shield frontal blocks.
    tone(vary(1180, 0.09), 0.16, { type: 'triangle', gain: 0.068, slide: -40 });
    tone(vary(1780, 0.09), 0.12, { type: 'sine', gain: 0.045, slide: -30, delay: 0.004 });
    noiseBurst(0.035, { gain: 0.038, filterType: 'highpass', freq: 2100, q: 1.2 });
  },
  // Heavy killing-blow finisher boom (layered sub + crunch + metallic ring)
  finisher(isBoss = false) {
    if (!isBoss && !allowThrottled('finisher', 0.12)) return;
    if (isBoss && !canPlay()) return;
    const scale = isBoss ? 1.35 : 0.78;
    tone(vary(isBoss ? 68 : 92, 0.1), isBoss ? 0.45 : 0.2, { type: 'sine', gain: Math.min(0.14, 0.09 * scale), slide: -36 });
    tone(vary(isBoss ? 196 : 260, 0.1), isBoss ? 0.28 : 0.12, { type: 'triangle', gain: 0.035 * scale, slide: -110, filterFreq: 900 });
    noiseBurst(isBoss ? 0.34 : 0.13, { gain: Math.min(0.11, 0.065 * scale), filterType: 'bandpass', freq: vary(420, 0.14), q: 0.85 });
  },
  fury() {
    if (!canPlay()) return;
    tone(vary(146.83, 0.06), 0.45, { type: 'sawtooth', gain: 0.06, slide: 146, filterFreq: 950 });
    tone(vary(220.0, 0.06), 0.42, { type: 'triangle', gain: 0.05, slide: 110, delay: 0.03 });
    noiseBurst(0.26, { gain: 0.045, filterType: 'bandpass', freq: 700, q: 1.1 });
  },
  boss() {
    if (!canPlay()) return;
    tone(73.42, 0.72, { type: 'sawtooth', gain: 0.085, slide: -12, filterFreq: 420 });
    tone(110.0, 0.65, { type: 'sawtooth', gain: 0.05, slide: -16, delay: 0.04, filterFreq: 520 });
    noiseBurst(0.25, { gain: 0.05, filterType: 'lowpass', freq: 340, q: 1.0 });
  },
  bossWarn() {
    if (!canPlay()) return;
    // Low bronze war-horn warning + quick double dhol roll.
    tone(82.4, 0.55, { type: 'sawtooth', gain: 0.055, slide: 14, filterFreq: 480 });
    tone(123.5, 0.48, { type: 'triangle', gain: 0.04, slide: 18, delay: 0.08, filterFreq: 680 });
    tone(98.0, 0.55, { type: 'sawtooth', gain: 0.05, slide: -14, delay: 0.62, filterFreq: 440 });
    noiseBurst(0.08, { gain: 0.04, filterType: 'lowpass', freq: 260, q: 1.2, delay: 0.0 });
    noiseBurst(0.08, { gain: 0.045, filterType: 'lowpass', freq: 260, q: 1.2, delay: 0.16 });
  },
  explode() {
    if (!allowThrottled('explode', 0.08)) return;
    tone(vary(84, 0.1), 0.34, { type: 'sine', gain: 0.095, slide: -50 });
    noiseBurst(0.28, { gain: 0.085, filterType: 'bandpass', freq: vary(360, 0.12), q: 0.85 });
  },
  levelup() {
    if (!canPlay()) return;
    // Daf thump + short rising Persian fanfare scheduled directly on ctx.currentTime.
    tone(104, 0.24, { type: 'sine', gain: 0.065, slide: -48 });
    noiseBurst(0.065, { gain: 0.028, filterType: 'bandpass', freq: 980, q: 2.0, delay: 0.005 });
    tone(587.33, 0.14, { type: 'triangle', gain: 0.055, delay: 0.02 });
    tone(739.99, 0.15, { type: 'triangle', gain: 0.055, delay: 0.1 });
    tone(880.0, 0.28, { type: 'triangle', gain: 0.062, delay: 0.19 });
    tone(1174.66, 0.34, { type: 'sine', gain: 0.042, delay: 0.24 });
  },
  bossRoar() {
    if (!canPlay()) return;
    tone(61.7, 0.65, { type: 'sawtooth', gain: 0.08, slide: -18, filterFreq: 320 });
    tone(92.5, 0.58, { type: 'triangle', gain: 0.05, slide: -22, delay: 0.05, filterFreq: 420 });
    noiseBurst(0.45, { gain: 0.055, filterType: 'bandpass', freq: 240, q: 1.4, delay: 0.02 });
  },
  heartbeat() {
    if (!allowThrottled('heartbeat', 0.85)) return;
    tone(58, 0.11, { type: 'sine', gain: 0.052, slide: -14 });
    tone(52, 0.12, { type: 'sine', gain: 0.036, slide: -12, delay: 0.16 });
  },
  milestone() {
    if (!canPlay()) return;
    tone(523.25, 0.16, { type: 'triangle', gain: 0.05, delay: 0 });
    tone(659.25, 0.18, { type: 'triangle', gain: 0.05, delay: 0.07 });
    tone(1046.5, 0.28, { type: 'sine', gain: 0.048, delay: 0.14 });
  },
  evolution() {
    if (!canPlay()) return;
    // 3-note rising harmonic gold chord scheduled on ctx.currentTime (zero setTimeout).
    tone(440.0, 0.42, { type: 'triangle', gain: 0.065, delay: 0.0 });
    tone(554.37, 0.46, { type: 'triangle', gain: 0.06, delay: 0.09 });
    tone(659.25, 0.56, { type: 'triangle', gain: 0.07, delay: 0.18 });
    tone(880.0, 0.62, { type: 'sine', gain: 0.05, delay: 0.22 });
  },
  pickup(kind = 'coin') {
    if (!allowThrottled('pickup', kind === 'xp' ? 0.055 : 0.08)) return;
    if (kind === 'xp') {
      const now = ctx ? ctx.currentTime : 0;
      if (now - lastXpAt > 0.85) xpChain = 0;
      else xpChain = Math.min(12, xpChain + 1);
      lastXpAt = now;
      const mult = Math.pow(1.048, xpChain);
      tone(Math.min(1580, 740 * mult), 0.075, { type: 'sine', gain: 0.055, slide: 210 });
      return;
    }
    tone(vary(880, 0.08), 0.07, { type: 'sine', gain: 0.06, slide: 290 });
  },
  magnet() {
    if (!allowThrottled('magnet', 0.16)) return;
    // Gentle rising turquoise shimmer chord for map-wide vacuum.
    tone(vary(523.25, 0.05), 0.16, { type: 'sine', gain: 0.04, slide: 180 });
    tone(vary(783.99, 0.05), 0.22, { type: 'triangle', gain: 0.035, delay: 0.06, slide: 220 });
  },
  heal() {
    if (!allowThrottled('heal', 0.14)) return;
    tone(vary(440, 0.05), 0.18, { type: 'triangle', gain: 0.04, delay: 0 });
    tone(vary(659.25, 0.05), 0.22, { type: 'sine', gain: 0.045, delay: 0.08 });
  },
  purge() {
    if (!allowThrottled('purge', 0.18)) return;
    tone(vary(293.66, 0.06), 0.28, { type: 'triangle', gain: 0.05, slide: 120 });
    tone(vary(587.33, 0.06), 0.34, { type: 'sine', gain: 0.04, delay: 0.05 });
    noiseBurst(0.18, { gain: 0.032, filterType: 'bandpass', freq: vary(900, 0.12), q: 1.5 });
  },
  chestOpen(count = 1) {
    if (!canPlay()) return;
    // Warm rising santur/dhol chime scaled gently for 1 / 3 / 5 item chests.
    const tier = count >= 5 ? 5 : count >= 3 ? 3 : 1;
    const notes = tier === 5 ? [440, 554.37, 659.25, 880, 1108.73] : tier === 3 ? [440, 554.37, 659.25] : [440, 659.25];
    tone(110, 0.18, { type: 'sine', gain: 0.06, slide: -45 });
    notes.forEach((freq, idx) => {
      tone(freq, 0.26, { type: 'triangle', gain: 0.045, delay: idx * 0.08 });
    });
  },
  revive() {
    if (!canPlay()) return;
    tone(220, 0.45, { type: 'triangle', gain: 0.06, slide: 110 });
    tone(329.63, 0.5, { type: 'triangle', gain: 0.055, delay: 0.07 });
    tone(440, 0.62, { type: 'sine', gain: 0.06, delay: 0.14 });
    tone(659.25, 0.65, { type: 'sine', gain: 0.045, delay: 0.2 });
  },
  daf() {
    if (!canPlay()) return;
    // Short synthesized frame-drum (daf) sting: low membrane thump + brief rim snap (<=0.35s).
    tone(108, 0.3, { type: 'sine', gain: 0.065, slide: -50 });
    noiseBurst(0.08, { gain: 0.032, filterType: 'bandpass', freq: 950, q: 2.0, delay: 0.005 });
  },
  propBreak(kind = 'clay') {
    if (!allowThrottled('propBreak', 0.06)) return;
    if (kind === 'ice') {
      tone(vary(1680, 0.1), 0.11, { type: 'sine', gain: 0.05, slide: -280 });
      tone(vary(2240, 0.1), 0.09, { type: 'triangle', gain: 0.035, delay: 0.018, slide: -400 });
      noiseBurst(0.08, { gain: 0.032, filterType: 'highpass', freq: 2600, q: 1.5 });
    } else if (kind === 'wood') {
      tone(vary(190, 0.12), 0.1, { type: 'triangle', gain: 0.055, slide: -85 });
      noiseBurst(0.09, { gain: 0.048, filterType: 'bandpass', freq: vary(620, 0.15), q: 1.2 });
    } else if (kind === 'stone') {
      tone(vary(118, 0.1), 0.14, { type: 'sine', gain: 0.062, slide: -42 });
      noiseBurst(0.11, { gain: 0.052, filterType: 'lowpass', freq: 520, q: 1.0 });
    } else {
      // clay jar ceramic pop + short rattle
      tone(vary(520, 0.1), 0.08, { type: 'triangle', gain: 0.048, slide: -240 });
      noiseBurst(0.075, { gain: 0.045, filterType: 'bandpass', freq: vary(1350, 0.15), q: 1.8 });
    }
  },
  hazardWarn() {
    if (!allowThrottled('hazardWarn', 0.8)) return;
    tone(196, 0.34, { type: 'triangle', gain: 0.045, slide: -28, filterFreq: 540 });
    tone(146.83, 0.38, { type: 'sine', gain: 0.04, delay: 0.18, slide: -20 });
  },
};
