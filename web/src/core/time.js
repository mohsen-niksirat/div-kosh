// Pure UTC calendar and Saturday-first Persian week helpers.
// Zero imports from game/ so core/save.js stays strictly layered below game/.

export const DAY_MS = 86400000;
const KEY_RE = /^\d{4}-\d{2}-\d{2}$/;
const SAT_PREFIX = 'sat-';

/** 'YYYY-MM-DD' in UTC for the given date (default: now). */
export function dayKeyFromDate(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Strip optional 'sat-' week-key prefix so date helpers accept both forms. */
export function stripSatPrefix(key) {
  return typeof key === 'string' && key.startsWith(SAT_PREFIX) ? key.slice(SAT_PREFIX.length) : key;
}

/** Validate a bare 'YYYY-MM-DD' day key (returns key or null). */
export function validDayKey(key) {
  return typeof key === 'string' && KEY_RE.test(key) ? key : null;
}

/** Validate a week key ('sat-YYYY-MM-DD' or legacy bare 'YYYY-MM-DD'). */
export function validWeekKey(key) {
  if (typeof key !== 'string') return null;
  if (key.startsWith(SAT_PREFIX)) return KEY_RE.test(key.slice(SAT_PREFIX.length)) ? key : null;
  return KEY_RE.test(key) ? key : null;
}

/** UTC midnight (ms) of a 'YYYY-MM-DD' or 'sat-YYYY-MM-DD' key; NaN if invalid. */
export function parseUtcDayMs(key) {
  const raw = stripSatPrefix(key);
  if (typeof raw !== 'string' || !KEY_RE.test(raw)) return NaN;
  const [y, m, d] = raw.split('-').map(Number);
  const t = Date.UTC(y, m - 1, d);
  return Number.isFinite(t) ? t : NaN;
}

/** Shift a 'YYYY-MM-DD' (or 'sat-YYYY-MM-DD') key by whole days (returns bare 'YYYY-MM-DD'). */
export function shiftDayKey(key, days) {
  const t = parseUtcDayMs(key);
  if (!Number.isFinite(t)) return String(key);
  return dayKeyFromDate(new Date(t + Math.trunc(Number(days) || 0) * DAY_MS));
}

/** Whole days from aKey to bKey (b - a). NaN when either key is invalid. */
export function dayDiff(aKey, bKey) {
  const a = parseUtcDayMs(aKey);
  const b = parseUtcDayMs(bKey);
  return Number.isFinite(a) && Number.isFinite(b) ? Math.round((b - a) / DAY_MS) : NaN;
}

/**
 * Persian Saturday-first weekday index in UTC:
 * 0=Shanbeh (Sat), 1=Yekshanbeh (Sun), 2=Doshanbeh (Mon), 3=Seshanbeh (Tue),
 * 4=Chaharshanbeh (Wed), 5=Panjshanbeh (Thu), 6=Jomeh (Fri). Returns -1 if invalid.
 */
export function satDayIndex(key) {
  const t = parseUtcDayMs(key);
  if (!Number.isFinite(t)) return -1;
  return (new Date(t).getUTCDay() + 1) % 7;
}

/**
 * Saturday-anchored weekly reset key: 'sat-YYYY-MM-DD' of the Saturday starting
 * the UTC week containing `key` (null when invalid).
 */
export function weekKeyFor(key) {
  const t = parseUtcDayMs(key);
  if (!Number.isFinite(t)) return null;
  const satStart = dayKeyFromDate(new Date(t - satDayIndex(key) * DAY_MS));
  return `${SAT_PREFIX}${satStart}`;
}

function num(v) {
  return Math.max(0, Number(v) || 0);
}

/** Fresh streak state with defaults (new object per call). */
export function defaultStreak() {
  return {
    current: 0,
    best: 0,
    lastDay: null,
    playedToday: false,
    claimedAt: 0,
    week: { weekKey: null, daysPlayed: 0, claimed: false, days: [] },
  };
}

/** Normalize a streak object in place, keeping unknown keys intact. */
export function normalizeStreak(st) {
  const s = st && typeof st === 'object' ? st : {};
  const current = Math.floor(num(s.current));
  s.current = current;
  s.best = Math.max(current, Math.floor(num(s.best)));
  s.lastDay = validDayKey(s.lastDay);
  s.playedToday = Boolean(s.playedToday);
  s.claimedAt = Math.floor(num(s.claimedAt));
  const w = s.week && typeof s.week === 'object' ? s.week : {};
  const days = [...new Set((Array.isArray(w.days) ? w.days : []).filter(validDayKey))];
  w.weekKey = validWeekKey(w.weekKey);
  w.daysPlayed = Math.min(7, Math.max(Math.floor(num(w.daysPlayed)), days.length));
  w.claimed = Boolean(w.claimed);
  w.days = days;
  s.week = w;
  return s;
}

/** Pure: validated copy of stored streak data without losing fields. */
export function cleanStreak(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  return normalizeStreak({ ...s, week: { ...(s.week && typeof s.week === 'object' ? s.week : {}) } });
}

/** Chain length as of `key` (live if lastDay is today or yesterday, else 0). */
export function liveCurrent(streak, key = dayKeyFromDate()) {
  const st = streak && typeof streak === 'object' ? streak : {};
  const d = dayDiff(st.lastDay, key);
  return d === 0 || d === 1 ? Math.floor(num(st.current)) : 0;
}
