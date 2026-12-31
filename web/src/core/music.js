// Adaptive layered Persian traditional music engine (Web Audio API).
// Separate from core/audio.js SFX so music toggle/volume never affects SFX mute.
// Pure manifest, limits, config, and musicMix() exports are DOM-free for testing.
// Shared battle spec: 100 BPM, dastgah Shur, 6/8 rhythm.

export const MUSIC_LIMITS = Object.freeze({
  trackMaxBytes: 1200 * 1024,
  totalMaxBytes: 5 * 1024 * 1024,
});

export const MUSIC_CONFIG = Object.freeze({
  fadeSec: 2.0,
  duckSec: 0.25,
  duckFactor: 0.4,
  // Wave density thresholds grounded in web/data/waves.json:
  // t=0s caps at 30 enemies (calm opening); t=45s ramps to 55; t=120s+ reaches 75..100.
  // Turning intensity on at 35 and off below 25 creates a 10-enemy hysteresis band.
  intensityElapsedSec: 300,
  intensityEnemiesOn: 35,
  intensityEnemiesOff: 25,
  bossIntensityDuck: 0.25,
  bossBaseDuck: 0.65,
  defaultVolume: 0.35,
  bpm: 100,
  dastgah: 'Shur',
  meter: '6/8',
});

export const MUSIC_TRACKS = Object.freeze([
  Object.freeze({
    id: 'menu',
    file: 'menu.m4a',
    path: './audio/music/menu.m4a',
    loop: true,
    maxBytes: MUSIC_LIMITS.trackMaxBytes,
    role: 'menu',
  }),
  Object.freeze({
    id: 'battle-base',
    file: 'battle-base.m4a',
    path: './audio/music/battle-base.m4a',
    loop: true,
    maxBytes: MUSIC_LIMITS.trackMaxBytes,
    role: 'battle',
  }),
  Object.freeze({
    id: 'battle-intensity',
    file: 'battle-intensity.m4a',
    path: './audio/music/battle-intensity.m4a',
    loop: true,
    maxBytes: MUSIC_LIMITS.trackMaxBytes,
    role: 'battle',
  }),
  Object.freeze({
    id: 'boss',
    file: 'boss.m4a',
    path: './audio/music/boss.m4a',
    loop: true,
    maxBytes: MUSIC_LIMITS.trackMaxBytes,
    role: 'battle',
  }),
  Object.freeze({
    id: 'victory',
    file: 'victory.m4a',
    path: './audio/music/victory.m4a',
    loop: false,
    maxBytes: MUSIC_LIMITS.trackMaxBytes,
    role: 'stinger',
  }),
  Object.freeze({
    id: 'defeat',
    file: 'defeat.m4a',
    path: './audio/music/defeat.m4a',
    loop: false,
    maxBytes: MUSIC_LIMITS.trackMaxBytes,
    role: 'stinger',
  }),
]);

const TRACK_MAP = new Map(MUSIC_TRACKS.map((t) => [t.id, t]));
const LOOP_IDS = Object.freeze(MUSIC_TRACKS.filter((t) => t.loop).map((t) => t.id));

function clamp01(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(1, n));
}

export function sanitizeMusicVolume(raw, fallback = MUSIC_CONFIG.defaultVolume) {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return fallback;
  return Math.max(0, Math.min(1, raw));
}

/**
 * Pure: compute target gains (0..1) for the three adaptive battle layers.
 * Menu/result/home screens return zero for all battle layers.
 */
export function musicMix({
  elapsedSec = 0,
  enemiesAlive = 0,
  bossActive = false,
  screen = 'menu',
  prevIntensity = false,
  eventIntensity = false,
  breather = false,
} = {}) {
  const inBattle = screen === 'battle' || screen === 'boss' || screen === 'game';
  if (!inBattle) {
    return { base: 0, intensity: 0, boss: 0, intensityActive: false };
  }
  const t = Math.max(0, Number(elapsedSec) || 0);
  const alive = Math.max(0, Math.floor(Number(enemiesAlive) || 0));
  const wasOn = Boolean(prevIntensity);
  const forceOn = Boolean(bossActive || screen === 'boss' || eventIntensity);
  const intensityActive =
    forceOn ||
    (!breather &&
      (t >= MUSIC_CONFIG.intensityElapsedSec ||
        alive >= MUSIC_CONFIG.intensityEnemiesOn ||
        (wasOn && alive >= MUSIC_CONFIG.intensityEnemiesOff)));

  if (bossActive || screen === 'boss') {
    return {
      base: clamp01(MUSIC_CONFIG.bossBaseDuck),
      intensity: clamp01(intensityActive ? MUSIC_CONFIG.bossIntensityDuck : 0),
      boss: 1,
      intensityActive,
    };
  }
  return {
    base: 1,
    intensity: clamp01(intensityActive ? 1 : 0),
    boss: 0,
    intensityActive,
  };
}

/**
 * Create an adaptive Web Audio music engine.
 * Safe when AudioContext is unavailable or when zero music files exist on disk.
 */
export function createMusicEngine({
  available = [],
  extraBattlePath = null,
  battleTrack = 'default',
  enabled = true,
  volume = MUSIC_CONFIG.defaultVolume,
  fadeSec = MUSIC_CONFIG.fadeSec,
  duckFactor = MUSIC_CONFIG.duckFactor,
  AudioContextCtor = null,
  fetchImpl = null,
} = {}) {
  let ac = null;
  let masterGain = null;
  let unlocked = false;
  let suspended = false;
  let isEnabled = Boolean(enabled);
  let masterVolume = sanitizeMusicVolume(volume);
  let ducked = false;
  let state = 'menu';
  let battleMode = battleTrack === 'extra' && extraBattlePath ? 'extra' : 'default';
  let lastMix = { base: 0, intensity: 0, boss: 0, intensityActive: false };
  let activeStinger = null;
  let stingerFallbackTimer = null;
  let stingerToken = 0;

  const availableSet = new Set(
    (Array.isArray(available) ? available : []).filter((id) => TRACK_MAP.has(id))
  );
  if (extraBattlePath) availableSet.add('battle-extra');
  const failed = new Set();
  const buffers = new Map();
  const inflight = new Map();
  const layers = new Map();
  const ALL_LOOP_IDS = extraBattlePath ? [...LOOP_IDS, 'battle-extra'] : [...LOOP_IDS];
  for (const id of ALL_LOOP_IDS) {
    layers.set(id, { gainNode: null, source: null, target: 0 });
  }

  function getAC() {
    if (AudioContextCtor) return AudioContextCtor;
    if (typeof window === 'undefined') return null;
    return window.AudioContext || window.webkitAudioContext || null;
  }

  function getFetch() {
    if (fetchImpl) return fetchImpl;
    if (typeof fetch === 'function') return fetch;
    return null;
  }

  function clearStingerTimer() {
    if (stingerFallbackTimer !== null) {
      clearTimeout(stingerFallbackTimer);
      stingerFallbackTimer = null;
    }
  }

  function effectiveMasterTarget() {
    if (!isEnabled || suspended) return 0;
    return clamp01(masterVolume * (ducked ? clamp01(duckFactor) : 1));
  }

  function rampParam(param, target, durSec) {
    if (!ac || !param) return;
    const now = ac.currentTime;
    const safeTarget = clamp01(target);
    try {
      param.cancelScheduledValues(now);
      const cur = Number.isFinite(param.value) ? clamp01(param.value) : 0;
      param.setValueAtTime(cur, now);
      if (durSec <= 0.001) {
        param.setValueAtTime(safeTarget, now);
      } else {
        param.linearRampToValueAtTime(safeTarget, now + durSec);
      }
    } catch {
      /* ignore Web Audio scheduling edge cases */
    }
  }

  function ensureCtx() {
    if (ac) return ac;
    if (!unlocked) return null;
    const AC = getAC();
    if (!AC) return null;
    try {
      ac = new AC();
      masterGain = ac.createGain();
      masterGain.gain.setValueAtTime(effectiveMasterTarget(), ac.currentTime);
      masterGain.connect(ac.destination);
      for (const id of ALL_LOOP_IDS) {
        const g = ac.createGain();
        g.gain.setValueAtTime(0, ac.currentTime);
        g.connect(masterGain);
        layers.get(id).gainNode = g;
      }
    } catch {
      ac = null;
      masterGain = null;
    }
    return ac;
  }

  function stopStinger() {
    stingerToken++;
    clearStingerTimer();
    const src = activeStinger;
    activeStinger = null;
    if (!src) return;
    try {
      src.onended = null;
      src.stop();
      src.disconnect?.();
    } catch {
      /* already stopped */
    }
  }

  function stopLayerSource(id) {
    const layer = layers.get(id);
    if (!layer || !layer.source) return;
    const src = layer.source;
    layer.source = null;
    try {
      src.onended = null;
      src.stop();
      src.disconnect?.();
    } catch {
      /* already stopped */
    }
  }

  function desiredTargets() {
    if (state === 'menu') {
      return { menu: 1, 'battle-base': 0, 'battle-intensity': 0, boss: 0, 'battle-extra': 0 };
    }
    if (state === 'battle' || state === 'boss') {
      if (battleMode === 'extra' && extraBattlePath) {
        return { menu: 0, 'battle-base': 0, 'battle-intensity': 0, boss: 0, 'battle-extra': 1 };
      }
      return {
        menu: 0,
        'battle-base': clamp01(lastMix.base),
        'battle-intensity': clamp01(lastMix.intensity),
        boss: clamp01(lastMix.boss),
        'battle-extra': 0,
      };
    }
    return { menu: 0, 'battle-base': 0, 'battle-intensity': 0, boss: 0, 'battle-extra': 0 };
  }

  async function loadTrack(id) {
    const trackPath = id === 'battle-extra' ? extraBattlePath : TRACK_MAP.get(id)?.path;
    if (!trackPath || !unlocked || !ac) return null;
    if (!availableSet.has(id) || failed.has(id)) return null;
    if (buffers.has(id)) return buffers.get(id);
    if (inflight.has(id)) return inflight.get(id);
    const fn = getFetch();
    if (!fn) return null;
    const promise = (async () => {
      try {
        const res = await fn(trackPath);
        if (!res || !res.ok) {
          failed.add(id);
          return null;
        }
        const raw = await res.arrayBuffer();
        if (!ac) return null;
        const decoded = await ac.decodeAudioData(raw);
        if (!decoded) {
          failed.add(id);
          return null;
        }
        buffers.set(id, decoded);
        return decoded;
      } catch {
        failed.add(id);
        return null;
      } finally {
        inflight.delete(id);
      }
    })();
    inflight.set(id, promise);
    return promise;
  }

  function ensureLayerPlaying(id) {
    const layer = layers.get(id);
    if (!layer || !ac || !layer.gainNode || !unlocked || !isEnabled || suspended) return;
    if (layer.source) return; // strict single-source guard per layer
    const buf = buffers.get(id);
    if (!buf) {
      loadTrack(id).then((loaded) => {
        if (!loaded || !unlocked || !isEnabled || suspended) return;
        const targets = desiredTargets();
        if ((targets[id] || 0) <= 0) return;
        if (layer.gainNode && ac) {
          try {
            layer.gainNode.gain.cancelScheduledValues(ac.currentTime);
            layer.gainNode.gain.setValueAtTime(0, ac.currentTime);
          } catch {
            /* ignore */
          }
          layer.target = 0;
        }
        ensureLayerPlaying(id);
        applyTargets({ immediate: false });
      });
      return;
    }
    try {
      const src = ac.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      src.connect(layer.gainNode);
      src.onended = () => {
        if (layer.source === src) layer.source = null;
      };
      layer.source = src;
      src.start();
    } catch {
      layer.source = null;
    }
  }

  function applyTargets({ immediate = false } = {}) {
    if (!ac || !masterGain) return;
    const targets = desiredTargets();
    const dur = immediate ? 0 : fadeSec;
    rampParam(masterGain.gain, effectiveMasterTarget(), immediate ? 0 : 0.08);
    for (const id of ALL_LOOP_IDS) {
      const layer = layers.get(id);
      const want = isEnabled && !suspended ? clamp01(targets[id] || 0) : 0;
      if (want > 0) ensureLayerPlaying(id);
      if (immediate || Math.abs(layer.target - want) > 0.001) {
        layer.target = want;
        rampParam(layer.gainNode?.gain, want, dur);
      }
    }
  }

  function resumeCtxIfAllowed() {
    if (!ac || !unlocked || suspended || !isEnabled) return;
    if (ac.state === 'suspended' && typeof ac.resume === 'function') {
      ac.resume().catch(() => {});
    }
  }

  return {
    setAvailable(list) {
      availableSet.clear();
      for (const id of Array.isArray(list) ? list : []) {
        if (TRACK_MAP.has(id)) availableSet.add(id);
      }
    },
    unlock() {
      unlocked = true;
      const ctx = ensureCtx();
      if (!ctx) return false;
      resumeCtxIfAllowed();
      applyTargets({ immediate: false });
      return true;
    },
    setEnabled(next) {
      isEnabled = Boolean(next);
      if (!ac || !masterGain) return;
      rampParam(masterGain.gain, effectiveMasterTarget(), 0.08);
      if (!isEnabled) {
        stopStinger();
      } else {
        resumeCtxIfAllowed();
        applyTargets({ immediate: false });
      }
    },
    setVolume(next) {
      masterVolume = sanitizeMusicVolume(next, masterVolume);
      if (!ac || !masterGain) return;
      rampParam(masterGain.gain, effectiveMasterTarget(), 0.06);
    },
    setBattleTrack(mode) {
      battleMode = mode === 'extra' && extraBattlePath ? 'extra' : 'default';
      if (state === 'battle' || state === 'boss') applyTargets({ immediate: false });
      return battleMode;
    },
    setDucked(next) {
      ducked = Boolean(next);
      if (!ac || !masterGain) return;
      rampParam(masterGain.gain, effectiveMasterTarget(), MUSIC_CONFIG.duckSec);
    },
    setState(nextState) {
      const allowed = nextState === 'menu' || nextState === 'battle' || nextState === 'boss' || nextState === 'result' || nextState === 'silent';
      if (!allowed) return;
      if (state !== nextState) {
        if (nextState !== 'result') stopStinger();
        state = nextState;
        if (nextState === 'battle' && lastMix.base === 0 && lastMix.boss === 0 && lastMix.intensity === 0) {
          lastMix = musicMix({ screen: 'battle' });
        } else if (nextState === 'boss' && lastMix.boss === 0) {
          lastMix = musicMix({ screen: 'boss', bossActive: true, prevIntensity: lastMix.intensityActive });
        } else if (nextState === 'menu' || nextState === 'result' || nextState === 'silent') {
          lastMix = { base: 0, intensity: 0, boss: 0, intensityActive: false };
        }
      }
      applyTargets({ immediate: false });
    },
    updateMix(mix) {
      if (!mix || typeof mix !== 'object') return;
      lastMix = {
        base: clamp01(mix.base),
        intensity: clamp01(mix.intensity),
        boss: clamp01(mix.boss),
        intensityActive: Boolean(mix.intensityActive),
      };
      if (state === 'battle' || state === 'boss') {
        applyTargets({ immediate: false });
      }
    },
    playStinger(id, { onDone = null } = {}) {
      if (id !== 'victory' && id !== 'defeat') return false;
      stopStinger();
      const myToken = stingerToken;
      state = 'result';
      lastMix = { base: 0, intensity: 0, boss: 0, intensityActive: false };
      applyTargets({ immediate: false });
      if (!unlocked || !isEnabled || suspended || !availableSet.has(id) || failed.has(id)) {
        if (typeof onDone === 'function') {
          stingerFallbackTimer = setTimeout(() => {
            if (myToken !== stingerToken) return;
            stingerFallbackTimer = null;
            onDone();
          }, 4200);
        }
        return false;
      }
      ensureCtx();
      if (!ac || !masterGain) return false;
      resumeCtxIfAllowed();
      loadTrack(id).then((buf) => {
        if (myToken !== stingerToken || !unlocked || !isEnabled || suspended || state !== 'result') return;
        if (!buf || !ac || !masterGain) {
          if (typeof onDone === 'function') onDone();
          return;
        }
        try {
          const src = ac.createBufferSource();
          src.buffer = buf;
          src.loop = false;
          src.connect(masterGain);
          activeStinger = src;
          src.onended = () => {
            if (activeStinger === src) activeStinger = null;
            if (myToken === stingerToken && typeof onDone === 'function') onDone();
          };
          src.start();
        } catch {
          activeStinger = null;
          if (myToken === stingerToken && typeof onDone === 'function') onDone();
        }
      });
      return true;
    },
    suspend() {
      suspended = true;
      clearStingerTimer();
      if (ac && masterGain) {
        rampParam(masterGain.gain, 0, 0.04);
      }
      if (ac && ac.state === 'running' && typeof ac.suspend === 'function') {
        ac.suspend().catch(() => {});
      }
    },
    resume() {
      if (!suspended) return;
      suspended = false;
      if (!unlocked || !isEnabled) return;
      resumeCtxIfAllowed();
      applyTargets({ immediate: false });
    },
    dispose() {
      stopStinger();
      for (const id of ALL_LOOP_IDS) stopLayerSource(id);
      if (ac && typeof ac.close === 'function') {
        ac.close().catch(() => {});
      }
      ac = null;
      masterGain = null;
    },
    debugState() {
      const liveSources = [];
      for (const [id, layer] of layers.entries()) {
        if (layer.source) liveSources.push(id);
      }
      if (activeStinger) liveSources.push('stinger');
      return {
        unlocked,
        enabled: isEnabled,
        volume: masterVolume,
        ducked,
        suspended,
        state,
        targets: Object.fromEntries([...layers.entries()].map(([id, l]) => [id, l.target])),
        liveSources,
        available: [...availableSet],
      };
    },
  };
}
