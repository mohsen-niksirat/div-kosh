// Pure DOM-free achievement evaluation & unlock checks (Phase D).
// Achievements unlock Mazandaran stage and alternative hero unlocks alongside coin purchases.

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function ensureMap(save) {
  if (!save.achievements || typeof save.achievements !== 'object' || Array.isArray(save.achievements)) {
    save.achievements = {};
  }
  return save.achievements;
}

function checkAchievementCondition(id, save, world) {
  const bestTime = Number(save?.bestTime) || 0;
  const runTime = Number(world?.time) || 0;
  const totalKills = Number(save?.totalKills) || 0;
  const runKills = Number(world?.kills) || 0;
  const level = Number(world?.hero?.level) || 0;
  const defeated = Array.isArray(world?.defeatedBosses) ? world.defeatedBosses : [];
  const codexEvos = Array.isArray(save?.codex?.evolutions) ? save.codex.evolutions : [];
  const weapons = Array.isArray(world?.hero?.weapons) ? world.hero.weapons : [];

  if (id === 'stage_mazandaran') return runTime >= 300 || bestTime >= 300;
  if (id === 'defeat_sepid') return defeated.includes('div_sepid');
  if (id === 'unlock_zal_ach') return level >= 10;
  if (id === 'unlock_arash_ach') {
    return (
      codexEvos.includes('kaman_arash') ||
      weapons.some((w) => w && (w.evolvedId === 'kaman_arash' || w.id === 'kaman_arash'))
    );
  }
  if (id === 'unlock_kaveh_ach') return totalKills >= 500 || runKills >= 500;
  if (id === 'stage_desert') {
    return defeated.includes('kolah_khod') || (world?.stage?.id === 'mazandaran' && runTime >= 300);
  }
  if (id === 'stage_glacier') {
    return defeated.includes('ifrit_mirage') || (world?.stage?.id === 'desert' && runTime >= 300);
  }
  if (id === 'stage_peak') {
    return defeated.includes('avalanche_maker') || (world?.stage?.id === 'glacier' && runTime >= 300);
  }
  if (id === 'defeat_zahhak') return defeated.includes('zahhak');
  if (id === 'unlock_esfandiyar_ach') return Boolean(world?.won && world?.hero?.id === 'gordafarid');
  if (id === 'unlock_tahmineh_ach') return defeated.includes('div_sepid');
  if (id === 'unlock_bijan_ach') return totalKills >= 1000 || runKills >= 1000;
  if (id === 'unlock_faramarz_ach') return Boolean(world?.won && world?.stage?.id === 'mazandaran');
  if (id === 'unlock_bahram_ach') return (Number(save?.streak?.current) || 0) >= 3 || (Number(save?.streak?.best) || 0) >= 3;
  if (id === 'ach_lv15') return level >= 15;
  if (id === 'ach_lv25') return level >= 25;
  if (id === 'ach_first_win') return Boolean(world?.won);
  return false;
}

/**
 * Evaluate all achievement conditions against save + finished world.
 * Mutates save.achievements in place (true flags only) and returns newly unlocked ids.
 */
export function evaluateAchievements(save, world, data) {
  if (!save || typeof save !== 'object') return [];
  const map = ensureMap(save);
  const defs = Array.isArray(data?.achievements) ? data.achievements : [];
  const unlockedNow = [];
  for (const ach of defs) {
    if (!ach || typeof ach.id !== 'string' || FORBIDDEN_KEYS.has(ach.id)) continue;
    if (map[ach.id]) continue;
    if (checkAchievementCondition(ach.id, save, world)) {
      map[ach.id] = true;
      unlockedNow.push(ach.id);
    }
  }
  return unlockedNow;
}

/** Return true when a hero is available via default roster, coin unlock, or achievement. */
export function isHeroUnlocked(save, heroId, data) {
  if (heroId === 'rostam') return true;
  if (!heroId || typeof heroId !== 'string' || FORBIDDEN_KEYS.has(heroId)) return false;
  if (save?.meta?.[`unlock_${heroId}`]) return true;
  const defs = Array.isArray(data?.achievements) ? data.achievements : [];
  const map = save?.achievements && typeof save.achievements === 'object' ? save.achievements : {};
  for (const ach of defs) {
    if (ach && ach.rewardHero === heroId && map[ach.id] === true) return true;
  }
  return false;
}

/** Return true when a stage is unlocked ('damavand' always open; others via achievement). */
export function isStageUnlocked(save, stageId, data) {
  if (!stageId || stageId === 'damavand') return true;
  if (typeof stageId !== 'string' || FORBIDDEN_KEYS.has(stageId)) return false;
  const defs = Array.isArray(data?.achievements) ? data.achievements : [];
  const map = save?.achievements && typeof save.achievements === 'object' ? save.achievements : {};
  for (const ach of defs) {
    if (ach && ach.rewardStage === stageId && map[ach.id] === true) return true;
  }
  return false;
}
