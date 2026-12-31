// Lazy-loaded Shahnameh voice stinger player (MP3 narration with music ducking & subtitle).
// Strictly additive: never replaces existing synth daf stings or music tracks.
// Safe no-op in Node or when audio is disabled, missing, or blocked by autoplay policy.

export function createVoiceEngine({ music = null, AudioCtor = null } = {}) {
  let active = null;
  let activeSubTimer = null;
  let activeToken = 0;

  function clearSubtitle() {
    if (activeSubTimer !== null) {
      clearTimeout(activeSubTimer);
      activeSubTimer = null;
    }
    if (typeof document === 'undefined') return;
    const el = document.getElementById('voice-subtitle');
    if (el) {
      el.hidden = true;
      el.innerHTML = '';
    }
  }

  function showSubtitle(lines) {
    if (typeof document === 'undefined' || !Array.isArray(lines) || !lines.length) return;
    const el = document.getElementById('voice-subtitle');
    if (!el) return;
    el.innerHTML = lines.map((l) => `<span>${String(l || '').replace(/[<>&]/g, '')}</span>`).join('');
    el.hidden = false;
  }

  function stop() {
    activeToken++;
    clearSubtitle();
    if (active) {
      const a = active;
      active = null;
      try {
        a.onended = null;
        a.onerror = null;
        a.pause?.();
        a.currentTime = 0;
      } catch {
        /* ignore stop errors */
      }
      music?.setDucked?.(false);
    }
  }

  function play(eventId, versesData, { enabled = true, volume = 0.9 } = {}) {
    if (!enabled) return false;
    const entry = versesData?.voices?.[eventId];
    if (!entry || typeof entry.file !== 'string' || !entry.file) return false;
    const Ctor = AudioCtor || (typeof Audio === 'function' ? Audio : null);
    if (!Ctor) return false;

    stop();
    const token = ++activeToken;
    let audio;
    try {
      audio = new Ctor(entry.file);
    } catch {
      return false;
    }
    audio.preload = 'none';
    audio.volume = Math.max(0, Math.min(1, Number.isFinite(Number(volume)) ? Number(volume) : 0.9));
    active = audio;

    const cleanup = () => {
      if (token !== activeToken) return;
      active = null;
      clearSubtitle();
      music?.setDucked?.(false);
    };

    audio.onended = cleanup;
    audio.onerror = cleanup;

    try {
      const res = audio.play?.();
      showSubtitle(entry.subtitle);
      music?.setDucked?.(true);
      activeSubTimer = setTimeout(cleanup, 12500);
      if (res && typeof res.catch === 'function') {
        res.catch(() => cleanup());
      }
      return true;
    } catch {
      cleanup();
      return false;
    }
  }

  return { play, stop };
}
