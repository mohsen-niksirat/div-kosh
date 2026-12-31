// Local persistence (offline version). The server-backed profile replaces this
// once the Mini App endpoints are wired (see docs/DESIGN.md §10).
//
// Schema v2 adds `history` (last 20 runs) and `personalBests`. Old v1 data
// under 'divkosh.save.v1' is migrated losslessly on load.

import { defaultStreak, cleanStreak, liveCurrent, dayKeyFromDate } from './time.js';
import { emptyModifiers, normalizeModifiers } from '../game/arcana.js';
import { metaUpgradeCost } from '../game/economy.js';
import { defaultCampaignSave, sanitizeCampaignSave } from '../game/dastan.js';

const FORBIDDEN_META_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function sanitizeMeta(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const key of Object.keys(raw)) {
    if (FORBIDDEN_META_KEYS.has(key)) continue;
    const v = raw[key];
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) continue;
    const intVal = Math.floor(v);
    if (intVal !== v) continue;
    out[key] = Math.min(intVal, 1000);
  }
  return out;
}

const CODEX_LIMIT = 100;
const KNOWN_STAGES = new Set(['damavand', 'mazandaran', 'desert', 'glacier', 'damavand_peak']);

function sanitizeSeenStages(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  const out = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const id = item.trim();
    if (!KNOWN_STAGES.has(id) || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
    if (out.length >= 20) break;
  }
  return out;
}

const KNOWN_WORLD_RELICS = new Set([
  'mohre_rostam',
  'tir_arash',
  'jam_jam',
  'derafsh_kaviani',
  'farr_kiani_bozorg',
]);

function sanitizeWorldRelics(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  const out = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const id = item.trim();
    if (!KNOWN_WORLD_RELICS.has(id) || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

function sanitizeFoundVerses(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const key of Object.keys(raw)) {
    if (FORBIDDEN_META_KEYS.has(key) || !KNOWN_STAGES.has(key)) continue;
    const arr = raw[key];
    if (!Array.isArray(arr)) continue;
    const seen = new Set();
    const clean = [];
    for (const v of arr) {
      const n = Math.floor(Number(v));
      if (!Number.isFinite(n) || n < 0 || n >= 10 || seen.has(n)) continue;
      seen.add(n);
      clean.push(n);
    }
    if (clean.length) out[key] = clean.sort((a, b) => a - b);
  }
  return out;
}

const KNOWN_OWNED_ITEMS = new Set([
  'remove_ads',
  'starter_pack',
  'skin_rostam_royal',
  'golden_hands',
]);

function sanitizeOwnedItems(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  const out = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const id = item.trim();
    if (!KNOWN_OWNED_ITEMS.has(id) || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

function sanitizeWeekly(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (typeof raw.weekKey !== 'string' || !raw.weekKey) return null;
  return {
    weekKey: raw.weekKey,
    bestTime: Math.max(0, Math.floor(Number(raw.bestTime) || 0)),
    bestKills: Math.max(0, Math.floor(Number(raw.bestKills) || 0)),
    cleared: Boolean(raw.cleared),
    rewardClaimed: Boolean(raw.rewardClaimed),
  };
}

function sanitizePatrol(raw) {
  const last = Number(raw?.lastClaimAt);
  return { lastClaimAt: Number.isFinite(last) && last > 0 ? Math.floor(last) : 0 };
}

function sanitizeSettings(raw) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const rawVol = src.musicVolume;
  const musicVolume =
    typeof rawVol === 'number' && Number.isFinite(rawVol)
      ? Math.max(0, Math.min(1, rawVol))
      : 0.35;
  const rawSfxVol = src.sfxVolume;
  const sfxVolume =
    typeof rawSfxVol === 'number' && Number.isFinite(rawSfxVol)
      ? Math.max(0, Math.min(1, rawSfxVol))
      : 0.9;
  return {
    verseCards: typeof src.verseCards === 'boolean' ? src.verseCards : true,
    music: typeof src.music === 'boolean' ? src.music : true,
    musicVolume,
    sfxVolume,
    damageNumbers: typeof src.damageNumbers === 'boolean' ? src.damageNumbers : true,
    screenShake: typeof src.screenShake === 'boolean' ? src.screenShake : true,
    lowHpFx: typeof src.lowHpFx === 'boolean' ? src.lowHpFx : true,
    minimap: typeof src.minimap === 'boolean' ? src.minimap : true,
    envHazards: typeof src.envHazards === 'boolean' ? src.envHazards : true,
    mockAds: typeof src.mockAds === 'boolean' ? src.mockAds : false,
    voiceStingers: typeof src.voiceStingers === 'boolean' ? src.voiceStingers : true,
    battleTrack: src.battleTrack === 'extra' ? 'extra' : 'default',
  };
}

function cleanIdList(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  const out = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const id = item.trim();
    if (!id || FORBIDDEN_META_KEYS.has(id) || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
    if (out.length >= CODEX_LIMIT) break;
  }
  return out;
}

function sanitizeRelics(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const key of Object.keys(raw)) {
    if (FORBIDDEN_META_KEYS.has(key)) continue;
    const v = Number(raw[key]);
    if (!Number.isFinite(v) || v <= 0) continue;
    out[key] = Math.min(25, Math.floor(v));
  }
  return out;
}

function sanitizeFeathers(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const key of Object.keys(raw)) {
    if (FORBIDDEN_META_KEYS.has(key)) continue;
    const f = raw[key];
    if (!f || typeof f !== 'object' || Array.isArray(f)) continue;
    const count = Math.max(0, Math.min(100000, Math.floor(Number(f.count) || 0)));
    if (count <= 0) continue;
    const cleanNum = (v, cap) => {
      const n = Number(v);
      return Number.isFinite(n) && n > 0 ? Math.min(cap, Math.round(n * 1000) / 1000) : 0;
    };
    out[key] = {
      count,
      maxHp: cleanNum(f.maxHp, 100000),
      damage: cleanNum(f.damage, 1000),
      speed: cleanNum(f.speed, 1000),
      armor: cleanNum(f.armor, 10000),
      recovery: cleanNum(f.recovery, 10000),
    };
  }
  return out;
}

function sanitizeStageClears(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const key of Object.keys(raw)) {
    if (FORBIDDEN_META_KEYS.has(key) || !KNOWN_STAGES.has(key)) continue;
    const v = Math.floor(Number(raw[key]) || 0);
    if (v > 0) out[key] = Math.min(5, v);
  }
  return out;
}

function sanitizeAchievements(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const key of Object.keys(raw)) {
    if (FORBIDDEN_META_KEYS.has(key)) continue;
    if (raw[key] === true) out[key] = true;
  }
  return out;
}

function cleanCodex(raw, history) {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    return {
      weapons: cleanIdList(raw.weapons),
      evolutions: cleanIdList(raw.evolutions),
    };
  }
  const derived = [];
  for (const run of Array.isArray(history) ? history : []) {
    for (const w of Array.isArray(run?.weapons) ? run.weapons : []) {
      if (w && typeof w.id === 'string') derived.push(w.id);
    }
  }
  return { weapons: cleanIdList(derived), evolutions: [] };
}

export const KEY = 'divkosh.save.v2';
export const LEGACY_KEY = 'divkosh.save.v1';
export const SCHEMA_VERSION = 2;
export const HISTORY_LIMIT = 20;

const DEFAULT_SAVE = {
  version: SCHEMA_VERSION,
  coins: 0,
  bestScore: 0,
  bestTime: 0,
  totalKills: 0,
  runs: 0,
  meta: {}, // id -> level
  goldenHands: false, // Star perk: 2x coins on every run
  rerolls: 0, // Star perk: consumable level-up choice rerolls
  seenIntro: false,
  sound: true,
  postfx: true,
  // best first; each run: { ts, score, kills, time, won, coins, weapons:[{id, level}] }
  history: [],
  personalBests: { score: 0, kills: 0, time: 0, won: false },
  // daily streak + weekly reward (core/time.js + game/streak.js); claims pay into `coins`
  streak: null, // filled with defaultStreak() below: a fresh object per save
  codex: { weapons: [], evolutions: [] },
  achievements: {},
  relics: {},
  feathers: {},
  chestsSeen: 0,
  bonusChests: 0,
  dailyChestDay: '',
  ownedItems: [],
  weekly: null,
  patrol: { lastClaimAt: 0 },
  stageClears: {},
  selectedDifficulty: 1,
  modifiers: emptyModifiers(),
  seenStages: [],
  worldRelics: [],
  foundVerses: {},
  campaign: null,
  settings: { verseCards: true, music: true, musicVolume: 0.35, sfxVolume: 0.9, damageNumbers: true, screenShake: true, lowHpFx: true, minimap: true, envHazards: true, mockAds: false, voiceStingers: true, battleTrack: 'default' },
};
DEFAULT_SAVE.streak = defaultStreak();
DEFAULT_SAVE.campaign = defaultCampaignSave();

/** Build a run record from a finished world (and the coins it earned). DOM-free. */
export function makeRun(world, coinsEarned = 0) {
  const weapons = (world.hero?.weapons || [])
    .filter((w) => w && typeof w.id === 'string')
    .map((w) => ({ id: w.id, level: Math.max(1, Math.floor(Number(w.level) || 1)) }));
  const rawEvo = world.firstEvoTime;
  return {
    ts: Date.now(),
    score: Math.floor(Number(world.score) || 0),
    kills: Math.floor(Number(world.kills) || 0),
    time: Math.max(0, Number(world.time) || 0),
    won: Boolean(world.won),
    coins: Math.max(0, Math.floor(Number(coinsEarned) || 0)),
    level: Math.max(1, Math.floor(Number(world.hero?.level) || 1)),
    firstEvoTime: Number.isFinite(rawEvo) && rawEvo >= 0 ? Number(rawEvo) : null,
    heroId: typeof world.hero?.id === 'string' ? world.hero.id : 'rostam',
    stageId: typeof world.stage?.id === 'string' ? world.stage.id : 'damavand',
    weapons,
  };
}

/** Best-run ordering: score desc, then kills desc, then time desc, then newest first. */
export function compareRuns(a, b) {
  return (
    b.score - a.score ||
    b.kills - a.kills ||
    b.time - a.time ||
    (b.ts || 0) - (a.ts || 0)
  );
}

/** Pure: validate + sort a run list (does not mutate its input). */
export function sortRuns(history) {
  return (Array.isArray(history) ? history : [])
    .filter((r) => r && typeof r === 'object')
    .map((r) => ({
      ts: Number(r.ts) || 0,
      score: Math.max(0, Math.floor(Number(r.score) || 0)),
      kills: Math.max(0, Math.floor(Number(r.kills) || 0)),
      time: Math.max(0, Number(r.time) || 0),
      won: Boolean(r.won),
      coins: Math.max(0, Math.floor(Number(r.coins) || 0)),
      level: Math.max(1, Math.floor(Number(r.level) || 1)),
      firstEvoTime: Number.isFinite(r.firstEvoTime) && r.firstEvoTime >= 0 ? Number(r.firstEvoTime) : null,
      heroId: typeof r.heroId === 'string' && r.heroId ? r.heroId : 'rostam',
      stageId: typeof r.stageId === 'string' && r.stageId ? r.stageId : 'damavand',
      weapons: Array.isArray(r.weapons) ? r.weapons : [],
    }))
    .sort(compareRuns);
}

function cleanHistory(history) {
  return sortRuns(history).slice(0, HISTORY_LIMIT);
}

function cleanBests(pb, save) {
  const src = pb && typeof pb === 'object' ? pb : {};
  return {
    score: Math.max(0, Math.floor(Number(src.score) || 0), Math.floor(Number(save?.bestScore) || 0)),
    kills: Math.max(0, Math.floor(Number(src.kills) || 0)),
    time: Math.max(0, Number(src.time) || 0, Number(save?.bestTime) || 0),
    won: Boolean(src.won),
  };
}

/**
 * Pure: bring any parsed save object to the current schema without losing data.
 * Accepts v1 (no `version`) and v2 shapes. Always returns a fresh object.
 */
export function migrateSave(parsed) {
  const src = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  const meta = sanitizeMeta(src.meta);
  const num = (v) => Math.max(0, Number(v) || 0);
  const out = {
    ...DEFAULT_SAVE,
    ...src,
    meta,
    goldenHands: Boolean(src.goldenHands || meta.golden_hands),
    rerolls: Math.min(1000, Math.floor(num(src.rerolls))),
    postfx: typeof src.postfx === 'boolean' ? src.postfx : true,
    version: SCHEMA_VERSION,
    coins: Math.floor(num(src.coins)),
    bestScore: Math.floor(num(src.bestScore)),
    bestTime: num(src.bestTime),
    totalKills: Math.floor(num(src.totalKills)),
    runs: Math.floor(num(src.runs)),
    history: cleanHistory(src.history),
    personalBests: cleanBests(src.personalBests, src),
    // lossless: a stored streak keeps its values (and any extra keys), old saves get defaults
    streak: cleanStreak(src.streak),
    codex: cleanCodex(src.codex, cleanHistory(src.history)),
    achievements: sanitizeAchievements(src.achievements),
    relics: sanitizeRelics(src.relics),
    feathers: sanitizeFeathers(src.feathers),
    chestsSeen: Math.min(100000, Math.floor(num(src.chestsSeen))),
    bonusChests: Math.min(100, Math.floor(num(src.bonusChests))),
    dailyChestDay: typeof src.dailyChestDay === 'string' ? src.dailyChestDay.slice(0, 16) : '',
    ownedItems: sanitizeOwnedItems(src.ownedItems),
    weekly: sanitizeWeekly(src.weekly),
    patrol: sanitizePatrol(src.patrol),
    stageClears: sanitizeStageClears(src.stageClears),
    selectedDifficulty: Math.max(1, Math.min(5, Math.floor(Number(src.selectedDifficulty) || 1))),
    modifiers: normalizeModifiers(src.modifiers),
    seenStages: sanitizeSeenStages(src.seenStages),
    worldRelics: sanitizeWorldRelics(src.worldRelics),
    foundVerses: sanitizeFoundVerses(src.foundVerses),
    campaign: sanitizeCampaignSave(src.campaign),
    settings: sanitizeSettings(src.settings),
  };
  // keep legacy aggregate fields and personalBests consistent
  out.bestScore = out.personalBests.score;
  out.bestTime = out.personalBests.time;
  return out;
}

/**
 * Pure: append a run to `save.history` (capped at HISTORY_LIMIT, best first)
 * and raise `save.personalBests`. Mutates and returns `save`; does not touch
 * storage: the caller decides when to write.
 */
export function recordRun(save, run) {
  if (!save || typeof save !== 'object') return save;
  if (save.version !== SCHEMA_VERSION || !Array.isArray(save.history) || !save.personalBests) {
    Object.assign(save, migrateSave(save));
  }
  const [entry] = sortRuns([run]);
  if (!entry) return save;
  const pb = (save.personalBests = cleanBests(save.personalBests, save));
  pb.score = Math.max(pb.score, entry.score);
  pb.kills = Math.max(pb.kills, entry.kills);
  pb.time = Math.max(pb.time, entry.time);
  pb.won = pb.won || entry.won;
  // legacy aggregate fields stay in sync (main.js / home screen read these)
  save.bestScore = Math.max(Math.floor(num0(save.bestScore)), pb.score);
  save.bestTime = Math.max(num0(save.bestTime), pb.time);
  save.history = cleanHistory([...(save.history || []), entry]);
  return save;
}

/** Pure: calculate refundable coins for non-unlock gameplay meta upgrades. */
export function computeMetaRefund(save, data) {
  const upgrades = Array.isArray(data?.meta?.upgrades) ? data.meta.upgrades : [];
  const meta = save?.meta && typeof save.meta === 'object' ? save.meta : {};
  let refunded = 0;
  const items = [];
  for (const u of upgrades) {
    if (!u || typeof u.id !== 'string' || u.id.startsWith('unlock_')) continue;
    const rawLv = Number(meta[u.id]) || 0;
    const lv = Math.max(0, Math.min(Math.floor(rawLv), Math.floor(Number(u.maxLevel) || 0)));
    if (lv <= 0) continue;
    let sum = 0;
    for (let k = 0; k < lv; k++) {
      sum += metaUpgradeCost(u, k);
    }
    refunded += sum;
    items.push(u.id);
  }
  return { refunded, items };
}

/** Reset gameplay meta upgrades to 0 and refund exact coins; preserves unlock_*, goldenHands, rerolls. */
export function refundMetaUpgrades(save, data) {
  if (!save || typeof save !== 'object') return { refunded: 0, items: [] };
  const res = computeMetaRefund(save, data);
  if (res.refunded > 0) {
    save.coins = Math.max(0, Math.floor(Number(save.coins) || 0)) + res.refunded;
    if (save.meta && typeof save.meta === 'object') {
      for (const id of res.items) delete save.meta[id];
    }
  }
  return res;
}

/** Record discovered weapons and evolved ids from a finished world into save.codex. */
export function recordCodex(save, world) {
  if (!save || typeof save !== 'object' || !world?.hero) return save;
  const cur = cleanCodex(save.codex, save.history);
  const wSet = new Set(cur.weapons);
  const eSet = new Set(cur.evolutions);
  for (const w of Array.isArray(world.hero.weapons) ? world.hero.weapons : []) {
    if (w && typeof w.id === 'string' && !FORBIDDEN_META_KEYS.has(w.id)) wSet.add(w.id);
    if (w && typeof w.evolvedId === 'string' && !FORBIDDEN_META_KEYS.has(w.evolvedId)) eSet.add(w.evolvedId);
  }
  save.codex = {
    weapons: [...wSet].slice(0, CODEX_LIMIT),
    evolutions: [...eSet].slice(0, CODEX_LIMIT),
  };
  return save;
}

function num0(v) {
  return Math.max(0, Number(v) || 0);
}

function readJson(key) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function loadSave() {
  try {
    let current = null;
    let legacy = null;
    try {
      current = readJson(KEY);
    } catch {
      current = null;
    }
    try {
      legacy = readJson(LEGACY_KEY);
    } catch {
      legacy = null;
    }
    if (!current && !legacy) return migrateSave(null);
    if (current && !legacy) return migrateSave(current);
    if (!current && legacy) return migrateSave(legacy);
    // both exist: lossless merge: higher counters win, history union
    const a = migrateSave(current);
    const b = migrateSave(legacy);
    const merged = { ...a };
    for (const k of ['coins', 'bestScore', 'bestTime', 'totalKills', 'runs']) {
      merged[k] = Math.max(a[k], b[k]);
    }
    merged.meta = { ...b.meta, ...a.meta };
    merged.goldenHands = Boolean(a.goldenHands || b.goldenHands || merged.meta.golden_hands);
    merged.rerolls = Math.min(1000, Math.max(a.rerolls || 0, b.rerolls || 0));
    merged.seenIntro = a.seenIntro || b.seenIntro;
    if (typeof a.sound !== 'boolean') merged.sound = b.sound;
    if (typeof a.postfx !== 'boolean') merged.postfx = typeof b.postfx === 'boolean' ? b.postfx : true;
    merged.history = cleanHistory([...a.history, ...b.history]);
    merged.codex = {
      weapons: cleanIdList([...(a.codex?.weapons || []), ...(b.codex?.weapons || [])]),
      evolutions: cleanIdList([...(a.codex?.evolutions || []), ...(b.codex?.evolutions || [])]),
    };
    merged.achievements = { ...b.achievements, ...a.achievements };
    const relics = { ...b.relics };
    for (const [k, v] of Object.entries(a.relics || {})) {
      relics[k] = Math.max(relics[k] || 0, v);
    }
    merged.relics = sanitizeRelics(relics);
    const feathers = { ...b.feathers };
    for (const [k, v] of Object.entries(a.feathers || {})) {
      if (!feathers[k] || (v?.count || 0) >= (feathers[k]?.count || 0)) feathers[k] = v;
    }
    merged.feathers = sanitizeFeathers(feathers);
    merged.chestsSeen = Math.min(100000, Math.max(a.chestsSeen || 0, b.chestsSeen || 0));
    merged.bonusChests = Math.min(100, Math.max(a.bonusChests || 0, b.bonusChests || 0));
    merged.dailyChestDay = (a.dailyChestDay || '') >= (b.dailyChestDay || '') ? (a.dailyChestDay || '') : (b.dailyChestDay || '');
    merged.ownedItems = sanitizeOwnedItems([...(a.ownedItems || []), ...(b.ownedItems || [])]);
    merged.weekly = a.weekly || b.weekly || null;
    merged.patrol = { lastClaimAt: Math.max(a.patrol?.lastClaimAt || 0, b.patrol?.lastClaimAt || 0) };
    const clears = { ...b.stageClears };
    for (const [k, v] of Object.entries(a.stageClears || {})) {
      clears[k] = Math.max(clears[k] || 0, v);
    }
    merged.stageClears = sanitizeStageClears(clears);
    merged.selectedDifficulty = Math.max(1, Math.min(5, Math.floor(Number(current?.selectedDifficulty ?? legacy?.selectedDifficulty) || 1)));
    merged.modifiers = normalizeModifiers(current?.modifiers ?? legacy?.modifiers);
    merged.seenStages = sanitizeSeenStages([...(a.seenStages || []), ...(b.seenStages || [])]);
    merged.worldRelics = sanitizeWorldRelics([...(a.worldRelics || []), ...(b.worldRelics || [])]);
    const fv = { ...b.foundVerses };
    for (const [k, list] of Object.entries(a.foundVerses || {})) {
      fv[k] = [...(fv[k] || []), ...(Array.isArray(list) ? list : [])];
    }
    merged.foundVerses = sanitizeFoundVerses(fv);
    merged.settings = sanitizeSettings(current?.settings ?? legacy?.settings);
    const pbA = a.personalBests;
    const pbB = b.personalBests;
    merged.personalBests = {
      score: Math.max(pbA.score, pbB.score),
      kills: Math.max(pbA.kills, pbB.kills),
      time: Math.max(pbA.time, pbB.time),
      won: pbA.won || pbB.won,
    };
    merged.bestScore = Math.max(merged.bestScore, merged.personalBests.score);
    merged.bestTime = Math.max(merged.bestTime, merged.personalBests.time);
    // streak: keep the save whose chain is still live with more days, else the more recent lastDay
    const today = dayKeyFromDate();
    const curA = liveCurrent(a.streak, today);
    const curB = liveCurrent(b.streak, today);
    if (curB > curA || (curB === curA && (b.streak.lastDay || '') > (a.streak.lastDay || ''))) {
      merged.streak = b.streak;
    }
    return merged;
  } catch {
    return migrateSave(null);
  }
}

export function writeSave(save) {
  try {
    localStorage.setItem(KEY, JSON.stringify(save));
    localStorage.removeItem(LEGACY_KEY);
  } catch {
    // storage unavailable: progress lives for this session only
  }
}
