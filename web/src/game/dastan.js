// Pure DOM-free Shahnameh Story Campaign engine («داستان‌های شاهنامه»).
// Layered cleanly on top of the existing arena engine: free play is 100% untouched.

import { TAU } from '../core/engine.js';
import { registerMinimapPoi, removeMinimapPoi } from './world-map.js';
import { spawnEnemy, damageEnemy, emit, burst } from './world.js';
import { hurtHero } from './hero.js';
import { applyAffixesToEnemy } from './affixes.js';
import { startHazard } from './hazards.js';

export const GOAL_TYPES = Object.freeze([
  'kill_boss_timed',
  'reach_and_defend',
  'escort',
  'survive_timer',
  'kill_target',
  'protect_forge',
  'reach_point',
  'chain_boss',
  'hold_position',
  'climb_summit',
  'charge_shot',
]);

export const CAMPAIGN_META_RANK_CAP = 2;

const KNOWN_STORIES = new Set([
  'haft_khan',
  'kaveh_uprising',
  'siavash_fire',
  'rostam_sohrab',
  'bijan_manijeh',
  'arash_archer',
]);

const KNOWN_CAMPAIGN_ARCANA = new Set(['gorz_sam', 'atash_kaveh']);
const KNOWN_CAMPAIGN_REWARDS = new Set(['derafsh_home_banner', 'kaman_arash_relic']);

/** Default clean save slice for campaign progress. */
export function defaultCampaignSave() {
  return {
    clearedKhans: {}, // storyId -> array of khan ids cleared
    completedStories: [], // story ids with all khans cleared
    freeHeroStories: [], // story ids with free-hero replay unlocked
    unlockedArcana: [], // e.g. ['gorz_sam', 'atash_kaveh']
    unlockedRewards: [], // e.g. ['derafsh_home_banner', 'kaman_arash_relic']
    verses: {}, // khanId -> { title, startVerse, endVerse }
    rakhshAbsentNext: false, // Khan 3 Rakhsh KO carries into Khan 4 narrative flag
  };
}

/** Sanitize persisted campaign slice losslessly without crashing on corrupt input. */
export function sanitizeCampaignSave(raw) {
  const base = defaultCampaignSave();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base;

  if (raw.clearedKhans && typeof raw.clearedKhans === 'object' && !Array.isArray(raw.clearedKhans)) {
    for (const sid of Object.keys(raw.clearedKhans)) {
      if (!KNOWN_STORIES.has(sid)) continue;
      const arr = raw.clearedKhans[sid];
      if (!Array.isArray(arr)) continue;
      const seen = new Set();
      const clean = [];
      for (const kid of arr) {
        if (typeof kid !== 'string' || !kid.trim() || seen.has(kid)) continue;
        seen.add(kid);
        clean.push(kid.slice(0, 32));
        if (clean.length >= 20) break;
      }
      if (clean.length) base.clearedKhans[sid] = clean;
    }
  }

  const cleanStoryList = (list) => {
    if (!Array.isArray(list)) return [];
    const seen = new Set();
    const out = [];
    for (const id of list) {
      if (typeof id !== 'string' || !KNOWN_STORIES.has(id) || seen.has(id)) continue;
      seen.add(id);
      out.push(id);
    }
    return out;
  };
  base.completedStories = cleanStoryList(raw.completedStories);
  base.freeHeroStories = cleanStoryList(raw.freeHeroStories);

  if (Array.isArray(raw.unlockedArcana)) {
    const seen = new Set();
    for (const id of raw.unlockedArcana) {
      if (typeof id === 'string' && KNOWN_CAMPAIGN_ARCANA.has(id) && !seen.has(id)) {
        seen.add(id);
        base.unlockedArcana.push(id);
      }
    }
  }

  if (Array.isArray(raw.unlockedRewards)) {
    const seen = new Set();
    for (const id of raw.unlockedRewards) {
      if (typeof id === 'string' && KNOWN_CAMPAIGN_REWARDS.has(id) && !seen.has(id)) {
        seen.add(id);
        base.unlockedRewards.push(id);
      }
    }
  }

  if (raw.verses && typeof raw.verses === 'object' && !Array.isArray(raw.verses)) {
    let count = 0;
    for (const kid of Object.keys(raw.verses)) {
      if (kid === '__proto__' || kid === 'constructor' || kid === 'prototype') continue;
      const v = raw.verses[kid];
      if (!v || typeof v !== 'object') continue;
      const sv = Array.isArray(v.startVerse) && v.startVerse.length === 2 ? [String(v.startVerse[0]), String(v.startVerse[1])] : null;
      const ev = Array.isArray(v.endVerse) && v.endVerse.length === 2 ? [String(v.endVerse[0]), String(v.endVerse[1])] : null;
      if (!sv && !ev) continue;
      base.verses[kid.slice(0, 32)] = {
        title: typeof v.title === 'string' ? v.title.slice(0, 80) : kid,
        startVerse: sv,
        endVerse: ev,
      };
      if (++count >= 60) break;
    }
  }

  base.rakhshAbsentNext = Boolean(raw.rakhshAbsentNext);
  return base;
}

/** Cap meta ranks in campaign so progression helps without trivializing Khan difficulty. */
export function capCampaignMeta(meta) {
  const out = {};
  if (!meta || typeof meta !== 'object') return out;
  for (const [k, v] of Object.entries(meta)) {
    if (k === 'curse' || k.startsWith('unlock_')) continue;
    const n = Math.floor(Number(v) || 0);
    if (n <= 0) continue;
    out[k] = k === 'second_weapon' || k === 'revival' || k === 'amount'
      ? Math.min(1, n)
      : Math.min(CAMPAIGN_META_RANK_CAP, n);
  }
  return out;
}

export function getStory(dastanData, storyId) {
  const list = Array.isArray(dastanData?.stories) ? dastanData.stories : [];
  return list.find((s) => s && s.id === storyId) || null;
}

export function getKhan(dastanData, storyId, khanIndex) {
  const story = getStory(dastanData, storyId);
  if (!story || !Array.isArray(story.khans)) return null;
  return story.khans[khanIndex] || null;
}

export function clearedKhansOf(save, storyId) {
  const arr = save?.campaign?.clearedKhans?.[storyId];
  return Array.isArray(arr) ? arr : [];
}

/** Khan 0 is always open; subsequent khans unlock once the previous khan is cleared. */
export function isKhanUnlocked(save, dastanData, storyId, khanIndex) {
  const story = getStory(dastanData, storyId);
  if (!story || !story.enabled || !Array.isArray(story.khans)) return false;
  if (khanIndex < 0 || khanIndex >= story.khans.length) return false;
  if (khanIndex === 0) return true;
  const prev = story.khans[khanIndex - 1];
  return clearedKhansOf(save, storyId).includes(prev.id);
}

export function isStoryCompleted(save, dastanData, storyId) {
  const story = getStory(dastanData, storyId);
  if (!story || !Array.isArray(story.khans) || !story.khans.length) return false;
  if (Array.isArray(save?.campaign?.completedStories) && save.campaign.completedStories.includes(storyId)) return true;
  const cleared = new Set(clearedKhansOf(save, storyId));
  return story.khans.every((k) => cleared.has(k.id));
}

export function isFreeHeroUnlocked(save, dastanData, storyId) {
  return Boolean(
    isStoryCompleted(save, dastanData, storyId) ||
    (Array.isArray(save?.campaign?.freeHeroStories) && save.campaign.freeHeroStories.includes(storyId))
  );
}

export function getUnlockedCampaignArcana(save) {
  return Array.isArray(save?.campaign?.unlockedArcana) ? [...save.campaign.unlockedArcana] : [];
}

export function getUnlockedCampaignRewards(save) {
  return Array.isArray(save?.campaign?.unlockedRewards) ? [...save.campaign.unlockedRewards] : [];
}

export function hasCampaignReward(saveOrWorld, rewardId) {
  if (!rewardId || !saveOrWorld) return false;
  if (Array.isArray(saveOrWorld.campaignRelics) && saveOrWorld.campaignRelics.includes(rewardId)) return true;
  if (Array.isArray(saveOrWorld?.campaign?.unlockedRewards) && saveOrWorld.campaign.unlockedRewards.includes(rewardId)) return true;
  return false;
}

/** Build a dedicated wave table for one Khan without mutating free-play waves.json. */
export function buildCampaignWaves(khan) {
  const dur = Math.max(120, Number(khan?.durationSec) || 300);
  const floor = Math.max(6, Math.floor(Number(khan?.waveFloor) || 12));
  const cap = Math.max(floor + 6, Math.floor(Number(khan?.waveCap) || 36));
  const mix = khan?.mix && typeof khan.mix === 'object' ? khan.mix : { div_light: 6, div_heavy: 3 };
  return {
    duration: dur,
    hardCap: Math.max(40, cap),
    minutes: [
      { t: 0, minEnemies: floor, maxEnemies: Math.round(cap * 0.65), spawnEvery: 0.95, mix },
      { t: Math.round(dur * 0.35), minEnemies: Math.round(floor * 1.3), maxEnemies: Math.round(cap * 0.85), spawnEvery: 0.72, mix },
      { t: Math.round(dur * 0.7), minEnemies: Math.round(floor * 1.55), maxEnemies: cap, spawnEvery: 0.55, mix },
    ],
    bosses: [], // Campaign engine manages Khan bosses and targets directly.
    events: [],
  };
}

/** Initialize campaign runtime state on `world.campaign`. */
export function initCampaignWorld(world, story, khan, data) {
  if (!world || !story || !khan) return null;
  const rng = world.rng || Math.random;
  const rules = khan.rules && typeof khan.rules === 'object' ? khan.rules : {};
  const scale = Number(khan.difficultyScale) || 1;

  const state = {
    storyId: story.id,
    storyTitle: story.title,
    khanId: khan.id,
    khanIndex: Math.max(0, (Number(khan.index) || 1) - 1),
    khanTitle: khan.title,
    goalType: GOAL_TYPES.includes(khan.goalType) ? khan.goalType : 'survive_timer',
    goalLabel: khan.goalLabel || khan.title,
    durationSec: Math.max(60, Number(khan.durationSec) || 300),
    difficultyScale: scale,
    rules,
    bossDef: khan.boss || null,
    bossSpawned: false,
    bossEntity: null,
    bossPhase2Done: false,
    targetDefeated: false,
    dragonBreathTimer: Number(rules.dragonBreathCooldown) || 5.5,
    dragonBreathTelegraph: null,
    dragonFireTimer: 0.6,
    commanderWaveTimer: 32,
    // Khan 2: desert spring reach + defend
    spring: null,
    // Khan 3: Rakhsh companion (Haft Khan) / generic companion (Fereydun in Kaveh Khan 3)
    rakhsh: null,
    companion: null,
    // Khan 5 / Kaveh Khan 2: escort NPC + destination camp
    escort: null,
    camp: null,
    // Kaveh Khan 1: forge protection
    forge: null,
    // Kaveh Khan 4: Zahhak chaining circle
    chainPhase: null,
    // Arash Khan 1: border position defense + directional wave angle
    post: null,
    waveAngle: Number.isFinite(Number(rules.waveAngle)) ? Number(rules.waveAngle) : 0,
    waveSpread: Number.isFinite(Number(rules.waveSpread)) ? Number(rules.waveSpread) : 0.75,
    // Arash Khan 2: rest sanctuaries + mountain sandstorm cadence
    restPoints: [],
    sandstormTimer: rules.periodicSandstorm ? 18 : Infinity,
    // Arash Khan 3: summit arrow charge circle
    chargeCircle: null,
    // Live HUD summary string & minimap waypoint
    hudText: khan.goalLabel || khan.title,
    compassTarget: null,
    startVerse: khan.startVerse || null,
    endVerse: khan.endVerse || null,
  };

  if (state.goalType === 'reach_and_defend') {
    const ang = rng() * TAU;
    const dist = Number(rules.springDist) || 1450;
    state.spring = {
      x: Math.cos(ang) * dist,
      y: Math.sin(ang) * dist,
      r: Number(rules.springRadius) || 115,
      reached: false,
      defendTimer: 0,
      defendGoal: Number(rules.defendSec) || 30,
    };
    state.compassTarget = { x: state.spring.x, y: state.spring.y, color: '#22d3ee', label: 'چشمه' };
    registerMinimapPoi(world, { id: 'camp_spring', x: state.spring.x, y: state.spring.y, kind: 'spring', color: '#22d3ee', icon: 'drop', radius: 5.0 });
  }

  if (rules.rakhshCompanion) {
    state.rakhsh = {
      x: world.hero.x + 44,
      y: world.hero.y,
      r: 16,
      hp: Number(rules.rakhshHp) || 240,
      maxHp: Number(rules.rakhshHp) || 240,
      damage: Number(rules.rakhshDamage) || 28,
      hitCooldown: 0,
      hurtCooldown: 0,
      down: false,
      facing: 1,
    };
  }

  if (rules.companion && typeof rules.companion === 'object') {
    const c = rules.companion;
    state.companion = {
      id: c.id || 'companion',
      name: c.name || 'همراه',
      x: world.hero.x + 46,
      y: world.hero.y,
      r: 16,
      hp: Number(c.hp) || 280,
      maxHp: Number(c.hp) || 280,
      damage: Number(c.damage) || 32,
      color: c.color || '#38bdf8',
      hitCooldown: 0,
      hurtCooldown: 0,
      down: false,
      facing: 1,
    };
  }

  if (state.goalType === 'escort') {
    const ang = rng() * TAU;
    const dist = Number(rules.campDist) || 1650;
    const campLabel = rules.campLabel || 'اردوگاه';
    state.camp = { x: Math.cos(ang) * dist, y: Math.sin(ang) * dist, r: 95, label: campLabel };
    state.escort = {
      name: rules.escortName || 'اولاد',
      x: world.hero.x + Math.cos(ang) * 42,
      y: world.hero.y + Math.sin(ang) * 42,
      r: 15,
      hp: Number(rules.escortHp) || 320,
      maxHp: Number(rules.escortHp) || 320,
      speed: Number(rules.escortSpeed) || 94,
      hurtCooldown: 0,
      facing: Math.cos(ang) >= 0 ? 1 : -1,
      bannerAura: Boolean(rules.bannerAura),
      bannerRadius: Number(rules.bannerRadius) || 160,
      bannerSlowMult: Number(rules.bannerSlowMult) || 0.65,
    };
    state.compassTarget = { x: state.camp.x, y: state.camp.y, color: rules.bannerAura ? '#f5c15d' : '#4ade80', label: campLabel };
    registerMinimapPoi(world, { id: 'camp_goal', x: state.camp.x, y: state.camp.y, kind: 'relic', color: rules.bannerAura ? '#f5c15d' : '#4ade80', icon: 'star', radius: 5.2 });
  }

  if (state.goalType === 'protect_forge') {
    const fHp = Number(rules.forgeHp) || 440;
    state.forge = {
      name: rules.forgeName || 'کوره‌ی آهنگری',
      x: 0,
      y: -95,
      r: Number(rules.forgeRadius) || 34,
      hp: fHp,
      maxHp: fHp,
      aggroRadius: Number(rules.forgeAggroRadius) || 290,
      hurtCooldown: 0,
    };
    state.compassTarget = { x: state.forge.x, y: state.forge.y, color: '#f97316', label: state.forge.name };
    registerMinimapPoi(world, { id: 'camp_forge', x: state.forge.x, y: state.forge.y, kind: 'fire_temple', color: '#f97316', icon: 'flame', radius: 5.4 });
  }

  if (state.goalType === 'reach_point' || state.goalType === 'climb_summit') {
    const ang = rng() * TAU;
    const dist = Number(rules.campDist) || 1950;
    const label = rules.campLabel || (state.goalType === 'climb_summit' ? 'قله‌ی دماوند' : 'مقصد');
    state.camp = {
      x: Math.cos(ang) * dist,
      y: Math.sin(ang) * dist,
      r: Number(rules.campRadius) || 105,
      label,
    };
    state.compassTarget = { x: state.camp.x, y: state.camp.y, color: '#f5c15d', label };
    registerMinimapPoi(world, { id: 'camp_goal', x: state.camp.x, y: state.camp.y, kind: 'relic', color: '#f5c15d', icon: 'star', radius: 5.4 });

    const restCount = Math.max(0, Math.floor(Number(rules.restCount) || 0));
    const px = -Math.sin(ang);
    const py = Math.cos(ang);
    for (let i = 0; i < restCount; i++) {
      const frac = (i + 1) / (restCount + 1);
      const lat = (i % 2 === 0 ? 1 : -1) * 95;
      const rx = state.camp.x * frac + px * lat;
      const ry = state.camp.y * frac + py * lat;
      const rp = {
        id: `camp_rest_${i}`,
        x: rx,
        y: ry,
        r: Number(rules.restRadius) || 85,
        holdTimer: 0,
        holdGoal: Number(rules.restHoldSec) || 2.2,
        healFraction: Number(rules.restHealFraction) || 0.35,
        used: false,
      };
      state.restPoints.push(rp);
      registerMinimapPoi(world, { id: rp.id, x: rx, y: ry, kind: 'spring', color: '#22d3ee', icon: 'drop', radius: 4.4 });
    }
  }

  if (state.goalType === 'hold_position') {
    state.post = {
      name: rules.postName || 'موضع مرزی',
      x: 0,
      y: 0,
      r: Number(rules.postRadius) || 165,
      defendTimer: 0,
      defendGoal: Number(rules.defendSec) || 110,
      outTimer: 0,
      outGraceSec: Number(rules.outGraceSec) || 2.0,
      paused: false,
    };
    registerMinimapPoi(world, { id: 'camp_post', x: 0, y: 0, kind: 'spring', color: '#38bdf8', icon: 'star', radius: 5.2 });
  }

  if (state.goalType === 'charge_shot') {
    state.chargeCircle = {
      name: rules.circleName || 'دایره‌ی قله',
      x: 0,
      y: 0,
      r: Number(rules.circleRadius) || 155,
      chargeTimer: 0,
      chargeGoal: Number(rules.chargeSec) || 80,
      paused: false,
      fired: false,
    };
    registerMinimapPoi(world, { id: 'camp_charge', x: 0, y: 0, kind: 'relic', color: '#38bdf8', icon: 'star', radius: 5.4 });
  }

  if (rules.permanentFog) {
    world.hazard = { kind: 'fog', stageId: 'mazandaran', name: 'مه جادویی مازندران', phase: 'active', timer: 9999, maxTimer: 9999, dirX: 0, dirY: 0, patches: [], fissures: [] };
  }

  world.campaign = state;
  return state;
}

function spawnCampaignBoss(world, cp, data) {
  const bd = cp.bossDef;
  if (!bd) return null;
  const rng = world.rng || Math.random;
  const ang = rng() * TAU;
  const bx = world.hero.x + Math.cos(ang) * 340;
  const by = world.hero.y + Math.sin(ang) * 340;
  const baseBoss = data?.bosses?.[bd.id] || {};
  const def = {
    ...baseBoss,
    id: bd.id,
    spriteId: bd.spriteId || bd.id,
    name: bd.name || baseBoss.name || 'باس',
    hp: Number(bd.hp) || Number(baseBoss.hp) || 900,
    speed: Number(bd.speed) || Number(baseBoss.speed) || 60,
    damage: Number(bd.damage) || Number(baseBoss.damage) || 18,
    radius: Number(bd.radius) || Number(baseBoss.radius) || 34,
    score: Number(bd.score) || 900,
    xp: Number(bd.xp) || 80,
    color: bd.color || baseBoss.color || '#dc2626',
    stroke: bd.stroke || baseBoss.stroke || '#f5c15d',
    boss: true,
    miniboss: false,
  };
  const e = spawnEnemy(world, def, bx, by, { noAffix: true, finalBoss: false });
  e.spriteId = def.spriteId;
  e.campaignTarget = true;
  // Lock exact Khan HP curve instead of 10-min endless scaling so Khan 1 stays fair for 0-meta.
  e.hp = Math.round(def.hp * cp.difficultyScale);
  e.maxHp = e.hp;
  e.damage = Math.max(8, Math.round(def.damage * cp.difficultyScale));
  if (cp.goalType === 'chain_boss') {
    const ratio = Math.max(0.05, Math.min(0.5, Number(cp.rules?.chainHpRatio) || 0.2));
    e.chainable = true;
    e.chainHpFloor = Math.max(1, Math.ceil(e.maxHp * ratio));
    e.summon = {
      enemy: 'snake_mage',
      cooldown: Number(cp.rules?.summonCooldown) || 9.5,
      count: 2,
      timer: 4.5,
    };
  }
  cp.bossSpawned = true;
  cp.bossEntity = e;
  cp.compassTarget = { x: e.x, y: e.y, color: '#ef4444', label: def.name };
  emit(world, 'campaignBossSpawn', { id: def.id, name: def.name, x: e.x, y: e.y });
  return e;
}

/** Per-tick campaign goals, special Khan rules, companions, escorts, and win/loss resolution. */
export function updateCampaign(world, dt, data) {
  const cp = world?.campaign;
  if (!cp || world.over) return;
  const h = world.hero;
  const r = cp.rules || {};
  const rng = world.rng || Math.random;

  // Khan 4 permanent fog + stealth enemy visibility radius
  if (r.permanentFog) {
    world.fogEnemySlow = 0.78;
    if (!world.hazard || world.hazard.kind !== 'fog') {
      world.hazard = { kind: 'fog', stageId: 'mazandaran', name: 'مه جادویی مازندران', phase: 'active', timer: 9999, maxTimer: 9999, dirX: 0, dirY: 0, patches: [], fissures: [] };
    }
  }
  if (r.stealthEnemies) {
    const revR = Number(r.stealthRevealRadius) || 185;
    for (let i = 0; i < world.enemies.length; i++) {
      const e = world.enemies[i];
      if (!e || e.dead) continue;
      const d = Math.hypot(e.x - h.x, e.y - h.y);
      e.stealthAlpha = d <= revR ? 1 : d >= revR + 90 ? 0.08 : 0.08 + 0.92 * (1 - (d - revR) / 90);
    }
  }

  // Khan 2 thirst HP drain + spring defense
  if (Number(r.thirstDrainPerSec) > 0 && cp.spring) {
    const sp = cp.spring;
    const dist = Math.hypot(h.x - sp.x, h.y - sp.y);
    if (dist <= sp.r) {
      sp.reached = true;
      sp.defendTimer += dt;
      h.hp = Math.min(h.maxHp, h.hp + 4.5 * dt);
      const rem = Math.max(0, Math.ceil(sp.defendGoal - sp.defendTimer));
      cp.hudText = `دفاع از چشمه: ${rem.toLocaleString('fa-IR')} ثانیه`;
      if (sp.defendTimer >= sp.defendGoal) {
        world.over = true;
        world.won = true;
        emit(world, 'victory', { campaign: true, khanId: cp.khanId });
        return;
      }
    } else {
      h.hp = Math.max(0, h.hp - Number(r.thirstDrainPerSec) * dt);
      const distM = Math.max(0, Math.round(dist / 10));
      cp.hudText = sp.reached
        ? `به چشمه برگرد (${Math.ceil(sp.defendGoal - sp.defendTimer).toLocaleString('fa-IR')} ثانیه مانده)`
        : `تا چشمه‌ی آب: ${distM.toLocaleString('fa-IR')} قدم`;
      if (h.hp <= 0) {
        world.lastAttacker = 'تشنگی بیابان';
        world.over = true;
        world.won = false;
        emit(world, 'death', { attacker: world.lastAttacker });
        return;
      }
    }
  }

  // Companion helper (Rakhsh in Haft Khan 3 or Fereydun in Kaveh Khan 3)
  const companions = [];
  if (cp.rakhsh && !cp.rakhsh.down) companions.push({ ref: cp.rakhsh, isRakhsh: true, label: 'رخش' });
  if (cp.companion && !cp.companion.down) companions.push({ ref: cp.companion, isRakhsh: false, label: cp.companion.name || 'همراه' });
  for (let ci = 0; ci < companions.length; ci++) {
    const { ref: rk, isRakhsh, label } = companions[ci];
    rk.hitCooldown = Math.max(0, rk.hitCooldown - dt);
    rk.hurtCooldown = Math.max(0, rk.hurtCooldown - dt);
    let tgt = null;
    let bestD = 260;
    for (let i = 0; i < world.enemies.length; i++) {
      const e = world.enemies[i];
      if (!e || e.dead) continue;
      const d = Math.hypot(e.x - h.x, e.y - h.y);
      if (d < bestD) { bestD = d; tgt = e; }
    }
    const tx = tgt ? tgt.x : h.x + Math.cos(world.time * 1.4 + ci * 2.1) * 58;
    const ty = tgt ? tgt.y : h.y + Math.sin(world.time * 1.4 + ci * 2.1) * 58;
    const dx = tx - rk.x;
    const dy = ty - rk.y;
    const d = Math.hypot(dx, dy) || 1;
    const spd = tgt ? 165 : 135;
    if (d > 10) {
      rk.x += (dx / d) * Math.min(d, spd * dt);
      rk.y += (dy / d) * Math.min(d, spd * dt);
      if (Math.abs(dx) > 2) rk.facing = dx >= 0 ? 1 : -1;
    }
    for (let i = 0; i < world.enemies.length; i++) {
      const e = world.enemies[i];
      if (!e || e.dead) continue;
      const dd = Math.hypot(e.x - rk.x, e.y - rk.y);
      if (dd <= rk.r + e.r + 8) {
        if (rk.hitCooldown <= 0) {
          rk.hitCooldown = 0.55;
          damageEnemy(world, e, rk.damage, data, rk.x, rk.y, 95, { weight: 0.9 });
        }
        if (rk.hurtCooldown <= 0) {
          rk.hurtCooldown = 0.75;
          rk.hp = Math.max(0, rk.hp - Math.max(4, Math.round((e.damage || 10) * 0.65)));
          if (rk.hp <= 0) {
            rk.down = true;
            world.floaters?.push?.({ x: rk.x, y: rk.y - 20, text: `${label} زخمی شد و عقب کشید!`, t: 0, color: '#fb923c' });
            emit(world, isRakhsh ? 'rakhshDown' : 'companionDown', { name: label });
            break;
          }
        }
      }
    }
  }

  // Kaveh Khan 1: protect the blacksmith forge until timer ends
  if (cp.goalType === 'protect_forge' && cp.forge) {
    const fg = cp.forge;
    fg.hurtCooldown = Math.max(0, fg.hurtCooldown - dt);
    for (let i = 0; i < world.enemies.length; i++) {
      const e = world.enemies[i];
      if (!e || e.dead) continue;
      const de = Math.hypot(e.x - fg.x, e.y - fg.y);
      if (de < fg.aggroRadius && de > fg.r + e.r) {
        const pull = Math.min(e.speed * 0.42 * dt, de - (fg.r + e.r));
        e.x += ((fg.x - e.x) / de) * pull;
        e.y += ((fg.y - e.y) / de) * pull;
      }
      if (de <= fg.r + e.r + 4 && fg.hurtCooldown <= 0) {
        fg.hurtCooldown = 1.05;
        fg.hp = Math.max(0, fg.hp - Math.max(3, Math.round((e.damage || 8) * 0.55)));
        burst(world, fg.x, fg.y, '#f97316', 5, 95);
        if (fg.hp <= 0) {
          world.lastAttacker = `ویرانی ${fg.name}`;
          world.over = true;
          world.won = false;
          emit(world, 'death', { attacker: world.lastAttacker });
          return;
        }
      }
    }
    const remSec = Math.max(0, Math.ceil(cp.durationSec - world.time));
    const hpPct = Math.round((fg.hp / Math.max(1, fg.maxHp)) * 100);
    cp.hudText = `${fg.name}: جان ${hpPct.toLocaleString('fa-IR')}٪ · ${Math.floor(remSec / 60)}:${String(remSec % 60).padStart(2, '0')}`;
    if (world.time >= cp.durationSec) {
      world.over = true;
      world.won = true;
      emit(world, 'victory', { campaign: true, khanId: cp.khanId });
      return;
    }
  }

  // Escort NPC (Haft Khan 5 Olad & Kaveh Khan 2 Derafsh Kaviani banner-bearer)
  if (cp.goalType === 'escort' && cp.escort && cp.camp) {
    const esc = cp.escort;
    const camp = cp.camp;
    esc.hurtCooldown = Math.max(0, esc.hurtCooldown - dt);
    const heroDist = Math.hypot(h.x - esc.x, h.y - esc.y);
    const dx = camp.x - esc.x;
    const dy = camp.y - esc.y;
    const remDist = Math.hypot(dx, dy);
    if (heroDist <= 250 && remDist > 12) {
      const step = Math.min(remDist, esc.speed * dt);
      esc.x += (dx / remDist) * step;
      esc.y += (dy / remDist) * step;
      if (Math.abs(dx) > 1) esc.facing = dx >= 0 ? 1 : -1;
    }
    registerMinimapPoi(world, {
      id: 'camp_escort',
      x: esc.x,
      y: esc.y,
      kind: esc.bannerAura ? 'relic' : 'escort',
      color: esc.bannerAura ? '#f5c15d' : '#a3e635',
      icon: esc.bannerAura ? 'star' : 'diamond',
      radius: esc.bannerAura ? 5.2 : 4.5,
    });
    for (let i = 0; i < world.enemies.length; i++) {
      const e = world.enemies[i];
      if (!e || e.dead) continue;
      const de = Math.hypot(e.x - esc.x, e.y - esc.y);
      // Derafsh Kaviani golden aura slows nearby demons
      if (esc.bannerAura && de <= (esc.bannerRadius || 160)) {
        e.slowTimer = Math.max(e.slowTimer || 0, 0.3);
      }
      // Nearby enemies pressure escort directly
      if (de < 155 && de > esc.r + e.r) {
        const pull = Math.min(e.speed * (esc.bannerAura ? 0.42 : 0.55) * dt, de - (esc.r + e.r));
        e.x += ((esc.x - e.x) / de) * pull;
        e.y += ((esc.y - e.y) / de) * pull;
      }
      if (de <= esc.r + e.r + 4 && esc.hurtCooldown <= 0) {
        esc.hurtCooldown = 0.7;
        esc.hp = Math.max(0, esc.hp - Math.max(5, Math.round((e.damage || 10) * 0.75)));
        burst(world, esc.x, esc.y, '#ef4444', 5, 90);
        if (esc.hp <= 0) {
          world.lastAttacker = `سقوط ${esc.name}`;
          world.over = true;
          world.won = false;
          emit(world, 'death', { attacker: world.lastAttacker });
          return;
        }
      }
    }
    const hpPct = Math.round((esc.hp / Math.max(1, esc.maxHp)) * 100);
    cp.hudText = `اسکورت ${esc.name}: ${Math.round(remDist / 10).toLocaleString('fa-IR')} قدم · جان ${hpPct.toLocaleString('fa-IR')}٪`;
    if (remDist <= camp.r) {
      removeMinimapPoi(world, 'camp_escort');
      world.over = true;
      world.won = true;
      emit(world, 'victory', { campaign: true, khanId: cp.khanId });
      return;
    }
  }

  // Reach point / Climb summit (Kaveh Khan 3 & Arash Khan 2 with periodic sandstorm + rest sanctuaries)
  if ((cp.goalType === 'reach_point' || cp.goalType === 'climb_summit') && cp.camp) {
    if (r.periodicSandstorm) {
      cp.sandstormTimer -= dt;
      if (cp.sandstormTimer <= 0 && !world.hazard) {
        cp.sandstormTimer = Number(r.sandstormInterval) || 34;
        const hz = startHazard(world, 'desert', rng);
        if (hz) hz.name = 'طوفان شن دماوند';
      }
    }
    if (Array.isArray(cp.restPoints)) {
      for (let i = 0; i < cp.restPoints.length; i++) {
        const rp = cp.restPoints[i];
        if (rp.used) continue;
        if (Math.hypot(h.x - rp.x, h.y - rp.y) <= rp.r) {
          rp.holdTimer += dt;
          if (rp.holdTimer >= rp.holdGoal) {
            rp.used = true;
            const healAmt = Math.max(1, Math.round(h.maxHp * (rp.healFraction || 0.35)));
            h.hp = Math.min(h.maxHp, h.hp + healAmt);
            removeMinimapPoi(world, rp.id);
            world.floaters?.push?.({ x: h.x, y: h.y - 18, text: `پناهگاه: +${healAmt.toLocaleString('fa-IR')} جان`, t: 0, color: '#4ade80' });
            emit(world, 'heal', { amount: healAmt, restPoint: rp.id });
          }
        } else {
          rp.holdTimer = Math.max(0, rp.holdTimer - dt * 0.5);
        }
      }
    }
    const dist = Math.hypot(h.x - cp.camp.x, h.y - cp.camp.y);
    cp.hudText = `تا ${cp.camp.label || 'مقصد'}: ${Math.max(0, Math.round(dist / 10)).toLocaleString('fa-IR')} قدم`;
    if (dist <= cp.camp.r) {
      world.over = true;
      world.won = true;
      emit(world, 'victory', { campaign: true, khanId: cp.khanId });
      return;
    }
  }

  // Arash Khan 1: hold border position (leaving circle > outGraceSec pauses defense timer)
  if (cp.goalType === 'hold_position' && cp.post) {
    const post = cp.post;
    const dist = Math.hypot(h.x - post.x, h.y - post.y);
    if (dist <= post.r) {
      post.outTimer = 0;
      post.paused = false;
      post.defendTimer += dt;
      cp.compassTarget = null;
      const rem = Math.max(0, Math.ceil(post.defendGoal - post.defendTimer));
      cp.hudText = `پاسداری از ${post.name}: ${rem.toLocaleString('fa-IR')} ثانیه مانده`;
      if (post.defendTimer >= post.defendGoal) {
        world.over = true;
        world.won = true;
        emit(world, 'victory', { campaign: true, khanId: cp.khanId });
        return;
      }
    } else {
      post.outTimer += dt;
      if (post.outTimer > post.outGraceSec) {
        post.paused = true;
      } else {
        post.defendTimer += dt;
      }
      cp.compassTarget = { x: post.x, y: post.y, color: '#38bdf8', label: post.name };
      const rem = Math.max(0, Math.ceil(post.defendGoal - post.defendTimer));
      cp.hudText = post.paused
        ? `توقف دفاع! به ${post.name} برگرد (${rem.toLocaleString('fa-IR')} ثانیه)`
        : `بازگشت به ${post.name} (${rem.toLocaleString('fa-IR')} ثانیه)`;
    }
  }

  // Arash Khan 3: summit arrow charge (pauses outside circle, never resets; fires final shot at 100%)
  if (cp.goalType === 'charge_shot' && cp.chargeCircle) {
    const cc = cp.chargeCircle;
    const dist = Math.hypot(h.x - cc.x, h.y - cc.y);
    if (dist <= cc.r) {
      cc.paused = false;
      cc.chargeTimer += dt;
      cp.compassTarget = null;
    } else {
      cc.paused = true;
      cp.compassTarget = { x: cc.x, y: cc.y, color: '#38bdf8', label: cc.name };
    }
    const pct = Math.min(100, Math.round((cc.chargeTimer / Math.max(1, cc.chargeGoal)) * 100));
    cp.hudText = cc.paused
      ? `شارژ تیر متوقف شد (${pct.toLocaleString('fa-IR')}٪) · به ${cc.name} برگرد`
      : `شارژ تیر نهایی: ${pct.toLocaleString('fa-IR')}٪`;
    if (cc.chargeTimer >= cc.chargeGoal && !cc.fired) {
      cc.fired = true;
      (world.arashBeams ||= []).push({
        x1: h.x,
        y1: h.y,
        x2: h.x + 900,
        y2: h.y - 180,
        t: 0,
        dur: 1.2,
      });
      burst(world, h.x, h.y, '#38bdf8', 28, 280);
      emit(world, 'arashFinalShot', { x: h.x, y: h.y });
      world.over = true;
      world.won = true;
      emit(world, 'victory', { campaign: true, khanId: cp.khanId });
      return;
    }
  }

  // Commander / affix elite waves (Haft Khan 6, Kaveh Khan 3, Arash Khan 3)
  if (r.commanderWaves) {
    cp.commanderWaveTimer -= dt;
    if (cp.commanderWaveTimer <= 0) {
      cp.commanderWaveTimer = 38;
      const baseDef = data?.enemies?.chain_guard || data?.enemies?.div_heavy || data?.enemies?.div_light;
      if (baseDef) {
        const ang = rng() * TAU;
        const eliteDef = { ...baseDef, id: baseDef.id, name: r.commanderLabel || 'سرکرده‌ی مازندران', miniboss: true, boss: false, hp: 190, radius: 22, score: 160, xp: 12 };
        const el = spawnEnemy(world, eliteDef, h.x + Math.cos(ang) * 420, h.y + Math.sin(ang) * 420, { noAffix: true });
        applyAffixesToEnemy(el, ['commander', rng() < 0.5 ? 'swift' : 'armored']);
      }
    }
  }

  // Kaveh Khan 4: Zahhak chaining boss (reach 20% HP -> defend chain circle for 20s)
  if (cp.goalType === 'chain_boss' && cp.bossDef) {
    const spawnAt = Number(cp.bossDef.spawnAt) || 80;
    if (!cp.bossSpawned && world.time >= spawnAt) {
      spawnCampaignBoss(world, cp, data);
    }
    if (cp.bossSpawned && cp.bossEntity) {
      const b = cp.bossEntity;
      const chainFloor = b.chainHpFloor || Math.max(1, Math.ceil(b.maxHp * (Number(r.chainHpRatio) || 0.2)));
      if (!cp.chainPhase && (b.hp <= chainFloor || b.dead)) {
        b.dead = false;
        b.hp = chainFloor;
        b.stun = 9999;
        b.speed = 0;
        b.chainLocked = true;
        cp.chainPhase = {
          active: true,
          x: b.x,
          y: b.y,
          r: Number(r.chainRadius) || 150,
          timer: 0,
          goal: Number(r.chainDefendSec) || 20,
        };
        registerMinimapPoi(world, { id: 'camp_chain', x: b.x, y: b.y, kind: 'relic', color: '#f5c15d', icon: 'star', radius: 5.5 });
        cp.compassTarget = { x: b.x, y: b.y, color: '#f5c15d', label: 'بند ضحاک' };
        burst(world, b.x, b.y, '#f5c15d', 26, 230);
        emit(world, 'zahhakChainStart', { x: b.x, y: b.y });
      }
      if (cp.chainPhase && cp.chainPhase.active) {
        const ch = cp.chainPhase;
        b.stun = 9999;
        b.hp = chainFloor;
        const dist = Math.hypot(h.x - ch.x, h.y - ch.y);
        if (dist <= ch.r) {
          ch.timer += dt;
          const rem = Math.max(0, Math.ceil(ch.goal - ch.timer));
          cp.hudText = `زنجیرکردن ضحاک در دماوند: ${rem.toLocaleString('fa-IR')} ثانیه`;
          if (ch.timer >= ch.goal) {
            removeMinimapPoi(world, 'camp_chain');
            burst(world, ch.x, ch.y, '#f5c15d', 30, 260);
            emit(world, 'zahhakChained', { x: ch.x, y: ch.y });
            world.over = true;
            world.won = true;
            emit(world, 'victory', { campaign: true, khanId: cp.khanId });
            return;
          }
        } else {
          const rem = Math.max(0, Math.ceil(ch.goal - ch.timer));
          cp.hudText = `به دایره‌ی بند ضحاک برگرد! (${rem.toLocaleString('fa-IR')} ثانیه)`;
        }
      } else {
        cp.compassTarget = { x: b.x, y: b.y, color: '#ef4444', label: b.def?.name || 'ضحاک' };
        const hpPct = Math.max(20, Math.round((b.hp / Math.max(1, b.maxHp)) * 100));
        cp.hudText = `ضحاک را تا ۲۰٪ جان بزن (فعلی: ${hpPct.toLocaleString('fa-IR')}٪)`;
      }
    } else {
      const waitSec = Math.max(0, Math.ceil(spawnAt - world.time));
      cp.hudText = `ظهور ${cp.bossDef.name} تا ${waitSec.toLocaleString('fa-IR')} ثانیه`;
    }
  }

  // Boss / Target spawning & mechanics (Khans 1, 3, 4, 6, 7)
  if ((cp.goalType === 'kill_boss_timed' || cp.goalType === 'kill_target') && cp.bossDef) {
    const spawnAt = Number(cp.bossDef.spawnAt) || 80;
    if (!cp.bossSpawned && world.time >= spawnAt) {
      spawnCampaignBoss(world, cp, data);
    }
    if (cp.bossSpawned) {
      const b = cp.bossEntity;
      if (!b || b.dead || b.hp <= 0) {
        cp.targetDefeated = true;
        world.over = true;
        world.won = true;
        emit(world, 'victory', { campaign: true, khanId: cp.khanId });
        return;
      }
      cp.compassTarget = { x: b.x, y: b.y, color: '#ef4444', label: b.def?.name || 'هدف' };

      // Khan 3 dragon fire trail & telegraphed directional flame breath
      if (r.dragonFireTrail) {
        cp.dragonFireTimer -= dt;
        if (cp.dragonFireTimer <= 0) {
          cp.dragonFireTimer = 0.7;
          const pools = (world.enemyFirePools ||= []);
          if (pools.length >= 12) pools.shift();
          pools.push({ x: b.x, y: b.y, r: 26, life: 2.6, maxLife: 2.6, dmg: 7, tick: 0 });
        }
        if (cp.dragonBreathTelegraph) {
          const tg = cp.dragonBreathTelegraph;
          tg.timer -= dt;
          if (tg.timer <= 0) {
            // Fire directional flame burst along locked telegraph angle
            for (let k = -1; k <= 1; k++) {
              const a = tg.angle + k * 0.16;
              world.bullets.push({
                x: b.x, y: b.y, vx: Math.cos(a) * 280, vy: Math.sin(a) * 280,
                r: 7, dmg: 12, hostile: true, life: 1.4, pierce: 1,
                color: '#fb923c', angle: a, shape: 'fire', trail: [], attackerName: b.def?.name || 'اژدهای دشت',
              });
            }
            cp.dragonBreathTelegraph = null;
          }
        } else {
          cp.dragonBreathTimer -= dt;
          if (cp.dragonBreathTimer <= 0) {
            cp.dragonBreathTimer = Number(r.dragonBreathCooldown) || 5.5;
            cp.dragonBreathTelegraph = {
              x: b.x, y: b.y, angle: Math.atan2(h.y - b.y, h.x - b.x), timer: 1.1, maxTimer: 1.1, range: 260,
            };
          }
        }
      }

      // Khan 7 Div Sepid Phase 2 under 30% HP
      const p2Ratio = Number(r.bossPhase2HpRatio) || 0;
      if (p2Ratio > 0 && !cp.bossPhase2Done && b.hp / Math.max(1, b.maxHp) <= p2Ratio) {
        cp.bossPhase2Done = true;
        b.enraged = true;
        b.speed *= Number(r.bossPhase2SpeedMult) || 1.35;
        b.summon = {
          enemy: 'div_forest',
          cooldown: Number(r.bossPhase2SummonCooldown) || 6.5,
          count: 4,
          timer: 1.2,
        };
        emit(world, 'bossEnrage', { name: b.def?.name || 'دیو سپید' });
      }

      const remSec = Math.max(0, Math.ceil(cp.durationSec - world.time));
      cp.hudText = `${b.def?.name || 'هدف'} را شکست بده · ${Math.floor(remSec / 60)}:${String(remSec % 60).padStart(2, '0')}`;
    } else {
      const waitSec = Math.max(0, Math.ceil(spawnAt - world.time));
      cp.hudText = `ظهور ${cp.bossDef.name} تا ${waitSec.toLocaleString('fa-IR')} ثانیه`;
    }
  }

  // Timer expiration handling for all 5 goal types
  if (world.time >= cp.durationSec) {
    if (cp.goalType === 'survive_timer') {
      world.over = true;
      world.won = true;
      emit(world, 'victory', { campaign: true, khanId: cp.khanId });
    } else {
      world.lastAttacker = 'پایان زمان خوان';
      world.over = true;
      world.won = false;
      emit(world, 'death', { attacker: world.lastAttacker });
    }
  }
}

/**
 * Record campaign outcome onto save.
 * Victory unlocks next Khan + records Khan verses in Codex; completing all Khans
 * awards the story's permanent Arcana, bonus coins, and Free-Hero replay mode.
 * Defeat preserves all prior progress so player simply retries the same Khan.
 */
export function recordCampaignOutcome(save, world, dastanData) {
  if (!save || !world?.campaign) return null;
  const cp = world.campaign;
  save.campaign = sanitizeCampaignSave(save.campaign);
  if (cp.rakhsh?.down) save.campaign.rakhshAbsentNext = true;
  else if (cp.khanIndex === 3) save.campaign.rakhshAbsentNext = false;

  if (!world.won) {
    return { won: false, storyCompletedNow: false, bonusCoins: 0, arcanaUnlocked: null };
  }

  const story = getStory(dastanData, cp.storyId);
  const list = (save.campaign.clearedKhans[cp.storyId] ||= []);
  if (!list.includes(cp.khanId)) list.push(cp.khanId);

  if (cp.startVerse || cp.endVerse) {
    save.campaign.verses[cp.khanId] = {
      title: cp.khanTitle,
      startVerse: cp.startVerse,
      endVerse: cp.endVerse,
    };
  }

  let storyCompletedNow = false;
  let bonusCoins = 0;
  let arcanaUnlocked = null;
  let rewardUnlocked = null;
  if (story && Array.isArray(story.khans) && story.khans.every((k) => list.includes(k.id))) {
    if (!save.campaign.completedStories.includes(story.id)) {
      storyCompletedNow = true;
      save.campaign.completedStories.push(story.id);
      if (!save.campaign.freeHeroStories.includes(story.id)) {
        save.campaign.freeHeroStories.push(story.id);
      }
      if (story.reward?.arcanaId && !save.campaign.unlockedArcana.includes(story.reward.arcanaId)) {
        save.campaign.unlockedArcana.push(story.reward.arcanaId);
        arcanaUnlocked = story.reward.arcanaId;
      }
      if (story.reward?.rewardId && KNOWN_CAMPAIGN_REWARDS.has(story.reward.rewardId) && !save.campaign.unlockedRewards.includes(story.reward.rewardId)) {
        save.campaign.unlockedRewards.push(story.reward.rewardId);
        rewardUnlocked = story.reward.rewardId;
      }
      bonusCoins = Math.max(0, Math.floor(Number(story.reward?.coins) || 0));
      if (bonusCoins > 0) save.coins = (Number(save.coins) || 0) + bonusCoins;
    }
  }

  return { won: true, storyCompletedNow, bonusCoins, arcanaUnlocked, rewardUnlocked, rewardDesc: story?.reward?.desc || '' };
}
