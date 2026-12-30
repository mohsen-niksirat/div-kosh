// Shahnameh verse cards: pure card-selection helpers (DOM-free) + calm
// overlay card & non-blocking boss-warning banner renderers.

import { resolveArtSrc } from './art.js';

let activeCardCleanup = null;
let bossBannerTimer = null;

/**
 * Pure: decide which pre-run verse cards to show.
 * Order: stage card (first entry only), then hero card. Empty when disabled.
 */
export function selectRunVerses({
  heroId = '',
  stageId = '',
  seenStages = [],
  settings = null,
  verses = null,
  heroName = '',
  stageName = '',
} = {}) {
  if (settings?.verseCards === false || !verses || typeof verses !== 'object') return [];
  const seen = Array.isArray(seenStages) ? seenStages : [];
  const queue = [];

  if (stageId && !seen.includes(stageId)) {
    const st = verses.stages?.[stageId];
    if (st && Array.isArray(st.verse) && st.verse.length === 2) {
      queue.push({
        kind: 'stage',
        id: stageId,
        title: stageName || stageId,
        verse: st.verse,
        intro: typeof st.intro === 'string' ? st.intro : '',
        durationMs: 3500,
      });
    }
  }

  if (heroId) {
    const hr = verses.heroes?.[heroId];
    if (hr && Array.isArray(hr.verse) && hr.verse.length === 2) {
      queue.push({
        kind: 'hero',
        id: heroId,
        title: heroName || heroId,
        verse: hr.verse,
        intro: typeof hr.intro === 'string' ? hr.intro : '',
        durationMs: 2500,
      });
    }
  }

  return queue;
}

/** Pure: boss-warning couplet when verse cards are enabled, else null. */
export function selectBossVerse(bossId, verses, settings = null) {
  if (settings?.verseCards === false || !bossId || !verses?.bosses) return null;
  const entry = verses.bosses[bossId];
  return entry && Array.isArray(entry.verse) && entry.verse.length === 2 ? entry.verse : null;
}

/** Pure: victory/defeat couplet for the result screen. */
export function selectEndingVerse(won, verses) {
  const key = won ? 'victory' : 'defeat';
  const entry = verses?.endings?.[key];
  return Array.isArray(entry) && entry.length === 2 ? entry : null;
}

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

export function cancelVerseCard() {
  if (activeCardCleanup) {
    const fn = activeCardCleanup;
    activeCardCleanup = null;
    fn();
  }
}

export function hideBossBanner() {
  if (bossBannerTimer !== null) {
    clearTimeout(bossBannerTimer);
    bossBannerTimer = null;
  }
  if (typeof document === 'undefined') return;
  const el = document.getElementById('boss-verse-banner');
  if (el) {
    el.hidden = true;
    el.classList?.remove?.('active');
    el.innerHTML = '';
  }
}

/**
 * Show a full-screen Shahnameh verse card over the scene.
 * Waits for explicit tap/click or fresh key press by default (autoDismiss: false),
 * with a short guard so the opening tap cannot dismiss the card accidentally.
 */
export function showVerseCard({ id = '', verse, title = '', intro = '', durationMs = 2500, autoDismiss = false, kind = 'hero', onShow = null } = {}) {
  cancelVerseCard();
  if (typeof document === 'undefined' || !Array.isArray(verse) || verse.length < 2) {
    return Promise.resolve();
  }
  const el = document.getElementById('modal-verse');
  if (!el) return Promise.resolve();

  const reduced =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const titleEl = document.getElementById('verse-title');
  const linesEl = document.getElementById('verse-lines');
  const introEl = document.getElementById('verse-intro');
  const bgEl = document.getElementById('verse-backdrop');
  const portraitWrap = document.getElementById('verse-portrait-wrap');
  const portraitEl = document.getElementById('verse-portrait');

  el.dataset.kind = kind;
  el.classList?.toggle?.('reduced', reduced);
  if (bgEl) {
    const bgSrc = kind === 'stage' ? resolveArtSrc({ kind: 'stages', id }) : null;
    if (bgSrc) {
      bgEl.onerror = () => { bgEl.hidden = true; bgEl.removeAttribute?.('src'); };
      bgEl.src = bgSrc;
      bgEl.hidden = false;
    } else {
      bgEl.hidden = true;
      bgEl.removeAttribute?.('src');
    }
  }
  if (portraitWrap && portraitEl) {
    const pSrc = kind === 'hero' ? resolveArtSrc({ kind: 'heroes', id }) : null;
    if (pSrc) {
      portraitEl.onerror = () => { portraitWrap.hidden = true; portraitEl.removeAttribute?.('src'); };
      portraitEl.src = pSrc;
      portraitWrap.hidden = false;
    } else {
      portraitWrap.hidden = true;
      portraitEl.removeAttribute?.('src');
    }
  }
  if (titleEl) {
    titleEl.textContent = title;
    titleEl.hidden = !title;
  }
  if (linesEl) {
    linesEl.innerHTML = `<span>${escapeHtml(verse[0])}</span><span>${escapeHtml(verse[1])}</span>`;
  }
  if (introEl) {
    introEl.textContent = intro;
    introEl.hidden = !intro;
  }

  el.hidden = false;
  el.classList?.add?.('active');
  if (typeof onShow === 'function') {
    try {
      onShow();
    } catch {
      /* audio must never block card display */
    }
  }

  return new Promise((resolve) => {
    let done = false;
    let timer = null;
    let armed = false;
    const openedAt = Date.now();
    const inGuard = () => Date.now() - openedAt < 250;

    const finish = () => {
      if (done) return;
      done = true;
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      el.removeEventListener?.('pointerdown', onPointerDown);
      el.removeEventListener?.('pointercancel', onPointerCancel);
      el.removeEventListener?.('pointerup', onPointer);
      el.removeEventListener?.('click', onClick);
      window.removeEventListener?.('keydown', onKey);
      el.classList?.remove?.('active');
      el.hidden = true;
      if (activeCardCleanup === finish) activeCardCleanup = null;
      resolve();
    };

    const onPointerDown = (e) => {
      if (inGuard() || (e?.pointerType === 'mouse' && e.button !== 0)) {
        armed = false;
        return;
      }
      armed = true;
    };
    const onPointerCancel = () => { armed = false; };
    const onPointer = (e) => {
      if (inGuard() || (e?.pointerType === 'mouse' && e.button !== 0) || !armed) {
        armed = false;
        return;
      }
      armed = false;
      e?.preventDefault?.();
      finish();
    };
    const onClick = (e) => {
      if (inGuard()) {
        e?.preventDefault?.();
        return;
      }
      // Synthetic clicks (accessibility Enter/Space or automated .click()) still dismiss cleanly.
      e?.preventDefault?.();
      finish();
    };
    const onKey = (e) => {
      if (e?.repeat || inGuard()) return;
      e?.preventDefault?.();
      finish();
    };

    activeCardCleanup = finish;
    el.addEventListener?.('pointerdown', onPointerDown);
    el.addEventListener?.('pointercancel', onPointerCancel);
    el.addEventListener?.('pointerup', onPointer);
    el.addEventListener?.('click', onClick);
    window.addEventListener?.('keydown', onKey);
    if (autoDismiss) {
      timer = setTimeout(finish, Math.max(200, Number(durationMs) || 2500));
    }
  });
}

/**
 * Show a slim non-blocking boss couplet banner at the top of the screen.
 * Gameplay and input continue uninterrupted.
 */
export function showBossBanner(verse, { title = '', bossId = '', durationMs = 2500 } = {}) {
  if (typeof document === 'undefined' || !Array.isArray(verse) || verse.length < 2) return;
  const el = document.getElementById('boss-verse-banner');
  if (!el) return;
  if (bossBannerTimer !== null) {
    clearTimeout(bossBannerTimer);
    bossBannerTimer = null;
  }
  const portraitSrc = resolveArtSrc({ kind: 'bosses', id: bossId });
  const label = title ? `<span class="boss-verse-title">${escapeHtml(title)}</span>` : '';
  const textHtml = `<div class="boss-verse-text">${label}<span class="boss-verse-line nastaliq">${escapeHtml(verse[0])}</span><span class="boss-verse-line nastaliq">${escapeHtml(verse[1])}</span></div>`;
  const imgHtml = portraitSrc
    ? `<img class="boss-verse-portrait" src="${escapeHtml(portraitSrc)}" alt="" width="512" height="512" decoding="async" />`
    : '';
  el.classList?.toggle?.('has-portrait', Boolean(portraitSrc));
  el.innerHTML = `${imgHtml}${textHtml}`;
  const img = el.querySelector?.('.boss-verse-portrait');
  if (img) {
    img.onerror = () => {
      img.remove?.();
      el.classList?.remove?.('has-portrait');
    };
  }
  el.hidden = false;
  el.classList?.add?.('active');
  bossBannerTimer = setTimeout(() => {
    bossBannerTimer = null;
    hideBossBanner();
  }, Math.max(500, Number(durationMs) || 2500));
}
