// Game rules shared by the backend: week keys, score/kill validation, coin rewards,
// safe metadata sanitization, and compact Telegram Stars payload encoding.
// Mirrors web/src/core/time.js and web/src/game/daily.js so client and server agree.

export const DAY_MS = 86400000;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/** 'YYYY-MM-DD' in UTC. */
export function dayKey(d = new Date()) {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

/**
 * Saturday-anchored Persian week key 'sat-YYYY-MM-DD' (matches web/src/core/time.js).
 * Rolls over every Saturday 00:00 UTC.
 */
export function weekKey(input = new Date()) {
  const raw = typeof input === 'string' && input.startsWith('sat-') ? input.slice(4) : input;
  const d = typeof raw === 'string' ? new Date(`${raw}T00:00:00Z`) : raw;
  const day = d.getUTCDay(); // 0 Sun .. 6 Sat
  const diff = (day + 1) % 7; // days since Saturday
  const saturday = new Date(d.getTime() - diff * DAY_MS);
  return `sat-${dayKey(saturday)}`;
}

/**
 * Anti-cheat: cumulative upper bound on enemies that can spawn during a run
 * from the wave schedule (NOT capped by concurrent `maxEnemies`).
 */
export function maxPlausibleKills({ seconds, waves, mode = 'normal' }) {
  if (!(seconds > 0)) return 0;
  const minutes = waves.minutes || [];
  let spawnBudget = 0;
  for (let i = 0; i < minutes.length; i++) {
    const m = minutes[i];
    const start = m.t;
    const end = i + 1 < minutes.length ? minutes[i + 1].t : Infinity;
    const span = Math.min(seconds, end) - start;
    if (span <= 0) break;
    spawnBudget += Math.floor(span / m.spawnEvery) + 1;
  }
  const spawnMult = mode === 'daily' ? 1.15 : 1;
  let total = Math.ceil(spawnBudget * spawnMult);
  if (waves.summon && seconds >= waves.summon.start) {
    const pulses = Math.floor((seconds - waves.summon.start) / waves.summon.cooldown) + 1;
    total += pulses * waves.summon.count;
  }
  total += maxPlausibleBossKills({ seconds, waves });
  return total;
}

/** Bosses eligible to have been killed by `seconds` (5s tolerance for clock skew). */
export function maxPlausibleBossKills({ seconds, waves }) {
  if (!(seconds > 0)) return 0;
  return (waves.bosses || []).filter((b) => b.time - 5 <= seconds).length;
}

/** Anti-cheat: upper bound on score from elapsed duration, wave schedule, and boss bonuses. */
export function maxPlausibleScore({ seconds, waves, mode = 'normal' }) {
  if (!(seconds > 0)) return 0;
  const bossKills = maxPlausibleBossKills({ seconds, waves });
  const regularBudget = Math.max(0, maxPlausibleKills({ seconds, waves, mode }) - bossKills);
  const scorePerKill = 50; // highest regular enemy score (div_shield.json)
  const scoreMult = mode === 'daily' ? 1.6 : 1;
  return Math.floor((regularBudget * scorePerKill + seconds * 2 + bossKills * 500) * scoreMult);
}

/**
 * Coins a run earns, recomputed on the server (never from the client).
 * When `goldenHands` is active (Star perk), total coins double.
 */
export function coinsForRun({ kills, bossKills, won, goldenHands = false }) {
  const base = Math.floor(kills * 0.8 + bossKills * 25 + (won ? 100 : 0));
  return goldenHands ? base * 2 : base;
}

/** Sanitize parsed user metadata JSON: safe plain object, finite non-negative ints only. */
export function sanitizeMeta(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const key of Object.keys(raw)) {
    if (FORBIDDEN_KEYS.has(key)) continue;
    const v = raw[key];
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) continue;
    const n = Math.floor(v);
    if (n !== v) continue;
    out[key] = Math.min(n, 100000);
  }
  return out;
}

/** Safe JSON.parse + sanitizeMeta wrapper (never throws on corrupt DB text). */
export function safeParseMeta(raw) {
  if (!raw) return {};
  if (typeof raw === 'object') return sanitizeMeta(raw);
  try {
    return sanitizeMeta(JSON.parse(raw));
  } catch {
    return {};
  }
}

/** Encode a compact Telegram Stars invoice payload (`item:tgId:nonce`, <= 128 bytes). */
export function starsPayloadEncode({ item, tgId, nonce }) {
  const id = String(item || '').trim();
  const uid = Math.floor(Number(tgId));
  const nc = String(nonce || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24);
  if (!id || !/^[a-z0-9_]+$/i.test(id) || !(uid > 0) || !nc) {
    throw new Error('invalid invoice payload fields');
  }
  const encoded = `${id}:${uid}:${nc}`;
  if (encoded.length > 128) throw new Error('invoice payload too long');
  return encoded;
}

/** Decode a Telegram Stars invoice payload (`item:tgId:nonce`); null if malformed. */
export function starsPayloadDecode(payload) {
  if (typeof payload !== 'string' || !payload || payload.length > 128) return null;
  const parts = payload.split(':');
  if (parts.length !== 3) return null;
  const [item, uidRaw, nonce] = parts;
  if (!/^[a-z0-9_]+$/i.test(item)) return null;
  if (!/^\d+$/.test(uidRaw)) return null;
  const tgId = Number(uidRaw);
  if (!Number.isSafeInteger(tgId) || tgId <= 0) return null;
  if (!nonce || !/^[a-zA-Z0-9_-]+$/.test(nonce)) return null;
  return { item, tgId, nonce };
}

/** Deterministic 32-bit seed from a string (FNV-1a), same as web/src/game/daily.js. */
export function seedFor(key) {
  let h = 0x811c9dc5;
  const s = String(key);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Cheap, dependency-free token for open runs. */
export function randomToken() {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}

export function nowSec() {
  return globalThis.__nowSec ? globalThis.__nowSec() : Math.floor(Date.now() / 1000);
}
