// Pure DOM-free run lifecycle guards and atomic synchronous run commit.
// Keeps reward, aggregate counters, history records, daily quests, and streak
// committed together in one writeSave call before any result-screen timer runs.

import { writeSave, recordRun, makeRun } from '../core/save.js';
import { dailyScore } from './daily.js';
import { applyRun as applyQuestRun, questKey } from './quests.js';
import { applyRunToStreak, streakKey } from './streak.js';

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
    { ...rec, level: w.hero?.level, bossKills: w.bossKills },
    questDay,
    data?.quests
  );
  applyRunToStreak(save, streakDay);
  write(save);

  run.coinsEarned = coinsEarned;
  run.score = score;
  run.isBest = isBest;
  return { rawScore, score, coinsEarned, isBest, daily: run.dailyCfg };
}

export function canActivateSpecial(run) {
  return Boolean(
    run &&
      run.world &&
      !run.world.over &&
      !run.abandoned &&
      !run.ended &&
      !run.paused &&
      !run.levelingUp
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

export function applyPauseOnHide(run) {
  if (!run || run.abandoned || run.ended || !run.world || run.world.over) {
    return { action: 'none' };
  }
  run.paused = true;
  if (run.levelingUp) {
    run.pauseAfterLevelUp = true;
    return { action: 'pause-after-levelup' };
  }
  return { action: 'pause-modal' };
}
