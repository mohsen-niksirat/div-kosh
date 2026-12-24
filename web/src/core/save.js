// Local persistence (offline version). The server-backed profile replaces this
// once the Mini App endpoints are wired (see docs/DESIGN.md §10).

const KEY = 'divkosh.save.v1';

const DEFAULT_SAVE = {
  coins: 0,
  bestScore: 0,
  bestTime: 0,
  totalKills: 0,
  runs: 0,
  meta: {}, // id -> level
  seenIntro: false,
  sound: true,
};

export function loadSave() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...DEFAULT_SAVE, meta: {} };
    const parsed = JSON.parse(raw);
    return { ...DEFAULT_SAVE, ...parsed, meta: { ...(parsed.meta || {}) } };
  } catch {
    return { ...DEFAULT_SAVE, meta: {} };
  }
}

export function writeSave(save) {
  try {
    localStorage.setItem(KEY, JSON.stringify(save));
  } catch {
    // storage unavailable — progress lives for this session only
  }
}
