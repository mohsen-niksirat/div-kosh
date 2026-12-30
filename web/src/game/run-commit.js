// Pure DOM-free run lifecycle guards and atomic synchronous run commit.
// Keeps reward, aggregate counters, history records, daily quests, and streak
// committed together in one writeSave call before any result-screen timer runs.

import { writeSave, recordRun, makeRun, recordCodex } from '../core/save.js';
import { dailyScore } from './daily.js';
import { applyRun as applyQuestRun, questKey } from './quests.js';
import { applyRunToStreak, streakKey } from './streak.js';
import { evaluateAchievements } from './achievements.js';
import { emptyModifiers } from './arcana.js';
import { metaUpgradeCost, isMetaUnlocked, difficultyDef } from './economy.js';
import { recordCampaignOutcome } from './dastan.js';

export function createRunContext({ id, mode = 'normal', dailyCfg = null, world = null } = {}) {
  return {
    id,
    mode: mode === 'daily' ? 'daily' : 'normal',
    token: null,
    ended: false,
    abandoned: false,
    resultShown: false,
    world,
    loop: null,
    dailyCfg,
    paused: false,
    levelingUp: false,
    chestOpen: false,
    arcanaOpen: false,
    verseOpen: false,
    pauseAfterLevelUp: false,
    coinsEarned: 0,
    score: 0,
    isBest: false,
  };
}

export function computeRunReward(world, save, data, dailyCfg = null) {
  const rawScore = Math.floor(Number(world?.score) || 0);
  const score = dailyCfg ? Math.floor(dailyScore(rawScore, dailyCfg)) : rawScore;
  const mult = dailyCfg?.modifiers?.scoreMult ?? 1;
  const greedDef = data?.meta?.upgrades?.find((u) => u.id === 'greed');
  const greedRate = Number.isFinite(greedDef?.value) ? greedDef.value : 0.1;
  const coinsEarned = Math.round(
    (Number(world?.coins) || 0) * mult * (1 + (save?.meta?.greed || 0) * greedRate)
  );
  return { rawScore, score, coinsEarned, mult };
}

/**
 * Atomically commit a finished run once synchronously.
 * Returns summary object on first commit, or null when already ended/abandoned/invalid.
 */
export function commitRunResult(
  save,
  run,
  data,
  { write = writeSave, questDay = questKey(), streakDay = streakKey() } = {}
) {
  if (!save || !run || !run.world || run.ended || run.abandoned) return null;
  run.ended = true;

  const w = run.world;
  const { rawScore, score, coinsEarned } = computeRunReward(w, save, data, run.dailyCfg);
  const isBest = score > (Number(save.bestScore) || 0);

  save.coins = (Number(save.coins) || 0) + coinsEarned;
  save.runs = (Number(save.runs) || 0) + 1;
  save.totalKills = (Number(save.totalKills) || 0) + Math.floor(Number(w.kills) || 0);
  if (isBest) save.bestScore = score;
  if ((Number(w.time) || 0) > (Number(save.bestTime) || 0)) save.bestTime = Number(w.time) || 0;

  // Use the exact computed daily-multiplied score for both history and personalBests.
  const rec = makeRun({ ...w, score }, coinsEarned);
  recordRun(save, rec);
  applyQuestRun(
    save,
    { ...rec, level: w.hero?.level, bossKills: w.bossKills, landmarksFound: w.landmarksFound || 0 },
    questDay,
    data?.quests
  );
  // Persist discovered stage verses, permanent world relics, and free Simorgh feathers earned at shrines.
  if (Array.isArray(w.unlockedRelicsRun) && w.unlockedRelicsRun.length) {
    const set = new Set(Array.isArray(save.worldRelics) ? save.worldRelics : []);
    for (const rid of w.unlockedRelicsRun) set.add(rid);
    save.worldRelics = [...set];
  }
  if (Array.isArray(w.foundVersesRun) && w.foundVersesRun.length) {
    save.foundVerses = save.foundVerses && typeof save.foundVerses === 'object' ? save.foundVerses : {};
    for (const item of w.foundVersesRun) {
      if (!item?.stageId) continue;
      const cur = new Set(Array.isArray(save.foundVerses[item.stageId]) ? save.foundVerses[item.stageId] : []);
      cur.add(item.idx);
      save.foundVerses[item.stageId] = [...cur].sort((a, b) => a - b);
    }
  }
  if ((w.freeFeathersEarned || 0) > 0 && w.hero?.id) {
    save.feathers = save.feathers && typeof save.feathers === 'object' ? save.feathers : {};
    const f = save.feathers[w.hero.id] && typeof save.feathers[w.hero.id] === 'object'
      ? save.feathers[w.hero.id]
      : { count: 0, maxHp: 0, damage: 0, speed: 0, armor: 0, recovery: 0 };
    const n = Math.floor(w.freeFeathersEarned);
    save.feathers[w.hero.id] = {
      ...f,
      count: (Number(f.count) || 0) + n,
      damage: Math.round(((Number(f.damage) || 0) + 0.01 * n) * 1000) / 1000,
    };
  }
  applyRunToStreak(save, streakDay);
  recordCodex(save, w);
  let relicAwarded = false;
  if (w.won && run.mode !== 'daily' && w.hero?.id) {
    save.relics = save.relics && typeof save.relics === 'object' ? save.relics : {};
    const cur = Math.max(0, Math.floor(Number(save.relics[w.hero.id]) || 0));
    if (cur < 25) {
      save.relics[w.hero.id] = cur + 1;
      relicAwarded = true;
    }
    const sid = w.stage?.id || 'damavand';
    const dLv = difficultyDef(w.difficulty?.level ?? w.difficulty).level;
    save.stageClears = save.stageClears && typeof save.stageClears === 'object' ? save.stageClears : {};
    const prevClear = Math.max(0, Math.floor(Number(save.stageClears[sid]) || 0));
    if (dLv > prevClear) save.stageClears[sid] = Math.min(5, dLv);
  }
  let campaignOutcome = null;
  if (w.campaign) {
    campaignOutcome = recordCampaignOutcome(save, w, data?.dastan);
  }
  evaluateAchievements(save, w, data);
  write(save);

  run.coinsEarned = coinsEarned + (campaignOutcome?.bonusCoins || 0);
  run.score = score;
  run.isBest = isBest;
  run.relicAwarded = relicAwarded;
  run.campaignOutcome = campaignOutcome;
  return { rawScore, score, coinsEarned: run.coinsEarned, isBest, relicAwarded, campaignOutcome, daily: run.dailyCfg };
}

export function canActivateSpecial(run) {
  return Boolean(
    run &&
      run.world &&
      !run.world.over &&
      !run.abandoned &&
      !run.ended &&
      !run.paused &&
      !run.levelingUp &&
      !run.chestOpen &&
      !run.arcanaOpen &&
      !run.verseOpen
  );
}

export function canApplyRunStart(activeRun, run) {
  return Boolean(run && activeRun === run && !run.ended && !run.abandoned);
}

export function canRefreshHomeAfterRunEnd({ activeRun, lastEndedRunId, currentScreen }, run) {
  return Boolean(
    run &&
      !run.abandoned &&
      activeRun === null &&
      lastEndedRunId === run.id &&
      currentScreen === 'home'
  );
}

export function canShowRunResult(run, lastEndedRunId) {
  return Boolean(run && !run.abandoned && run.ended && !run.resultShown && lastEndedRunId === run.id);
}

const VALID_HEROES = new Set(['rostam', 'sohrab', 'gordafarid', 'siavash', 'zal', 'arash', 'kaveh', 'esfandiyar', 'tahmineh', 'bijan', 'faramarz', 'bahram']);
const MAX_UINT32 = 0xffffffff;

function fmtFa(n) {
  return Number(n || 0).toLocaleString('fa-IR');
}

/** Equal-conditions configuration for daily challenge runs. */
export function buildDailyOptions() {
  return { meta: {}, goldenHands: false, rerolls: 0, secondWeapon: false, relics: 0, feather: null, difficulty: 1, modifiers: emptyModifiers(), arcanaEnabled: false };
}

/** Safely parse invite/challenge query params, rejecting invalid or hostile values. */
export function parseChallengeParams(search = '') {
  const out = { mode: null, seed: null, hero: null };
  if (typeof search !== 'string' || !search) return out;
  let params;
  try {
    params = new URLSearchParams(search);
  } catch {
    return out;
  }
  const mode = params.get('mode');
  if (mode === 'daily') out.mode = 'daily';
  const rawSeed = params.get('seed');
  if (typeof rawSeed === 'string' && /^\d+$/.test(rawSeed)) {
    const n = Number(rawSeed);
    if (Number.isSafeInteger(n) && n >= 0 && n <= MAX_UINT32) out.seed = n;
  }
  const rawHero = params.get('hero');
  if (typeof rawHero === 'string' && VALID_HEROES.has(rawHero)) out.hero = rawHero;
  return out;
}

/** Build a deterministic shareable challenge URL from a finished or active run context. */
export function buildChallengeUrl(baseUrl, run) {
  let url;
  try {
    url = new URL(String(baseUrl || 'http://localhost/'));
  } catch {
    return '';
  }
  url.search = '';
  url.hash = '';
  if (run?.mode === 'daily') url.searchParams.set('mode', 'daily');
  const seed = Number(run?.seed);
  if (Number.isFinite(seed) && seed >= 0) url.searchParams.set('seed', String(seed >>> 0));
  const heroId = run?.heroId || run?.world?.hero?.id;
  if (typeof heroId === 'string' && VALID_HEROES.has(heroId)) url.searchParams.set('hero', heroId);
  return url.toString();
}

/** Grounded 1-line Persian improvement tip tied to affordable upgrades or the last threat. */
export function buildImprovementHint(save, run, data) {
  const w = run?.world;
  if (w?.won) return 'پیروزی کامل! چالش روزانه یا قهرمان بعدی را امتحان کن.';

  const coins = Math.max(0, Math.floor(Number(save?.coins) || 0));
  const upgrades = Array.isArray(data?.meta?.upgrades) ? data.meta.upgrades : [];
  let cheapest = null;
  for (const u of upgrades) {
    if (!u || typeof u.id !== 'string' || !isMetaUnlocked(save, u)) continue;
    const lv = Math.max(0, Math.floor(Number(save?.meta?.[u.id]) || 0));
    const maxLv = Math.max(0, Math.floor(Number(u.maxLevel) || 0));
    if (lv >= maxLv) continue;
    const cost = metaUpgradeCost(u, lv);
    if (cost > 0 && cost <= coins && (!cheapest || cost < cheapest.cost)) {
      cheapest = { name: u.name, nextLv: lv + 1, cost };
    }
  }
  if (cheapest) {
    return `با ${fmtFa(coins)} سکه می‌توانی «${cheapest.name}» را به سطح ${fmtFa(cheapest.nextLv)} برسانی (${fmtFa(cheapest.cost)} سکه).`;
  }

  const last = typeof w?.lastAttacker === 'string' ? w.lastAttacker.trim() : '';
  if (last.includes('کمان')) return 'تیر دیو کمان‌دار را با پناه گرفتن پشت ستون‌های سنگی بشکن.';
  if (last.includes('انتحار') || last.includes('انفجار')) return 'پیش از انفجار دیو انتحاری فاصله بگیر تا موج ضربه به تو نرسد.';
  if (last.includes('سپر')) return 'دیو سپردار از روبه‌رو کمتر آسیب می‌بیند؛ از پهلو یا پشت حمله کن.';
  if (last.includes('سپید') || last.includes('اکوان')) return 'پیش از یورش یا موج باس از دایره‌ی هشدار خارج شو و خشم را نگه دار.';
  if (last) return `در برابر «${last}» دور ستون‌ها حرکت کن و سلاح دوم را زودتر ارتقا بده.`;
  return 'سکه‌های بیشتری جمع کن تا ارتقای دائمی جان یا آسیب را فعال کنی.';
}

export function applyPauseOnHide(run) {
  if (!run || run.abandoned || run.ended || !run.world || run.world.over) {
    return { action: 'none' };
  }
  run.paused = true;
  if (run.levelingUp || run.chestOpen || run.arcanaOpen) {
    run.pauseAfterLevelUp = true;
    return { action: 'pause-after-levelup' };
  }
  return { action: 'pause-modal' };
}
