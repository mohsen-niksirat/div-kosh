// Pure DOM-free Shahnameh Story Campaign engine («داستان‌های شاهنامه»).
// Layered cleanly on top of the existing arena engine: free play is 100% untouched.

import { TAU } from '../core/engine.js';
import { registerMinimapPoi, removeMinimapPoi } from './world-map.js';
import { spawnEnemy, damageEnemy, emit, burst } from './world.js';
import { hurtHero } from './hero.js';
import { applyAffixesToEnemy } from './affixes.js';

export const GOAL_TYPES = Object.freeze([
  'kill_boss_timed',
  'reach_and_defend',
  'escort',
  'survive_timer',
  'kill_target',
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

const KNOWN_CAMPAIGN_ARCANA = new Set(['gorz_sam']);

/** Default clean save slice for campaign progress. */
export function defaultCampaignSave() {
  return {
    clearedKhans: {}, // storyId -> array of khan ids cleared
    completedStories: [], // story ids with all khans cleared
    freeHeroStories: [], // story ids with free-hero replay unlocked
    unlockedArcana: [], // e.g. ['gorz_sam']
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
    // Khan 3: Rakhsh companion
    rakhsh: null,
    // Khan 5: Olad escort
    escort: null,
    camp: null,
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

  if (state.goalType === 'escort') {
    const ang = rng() * TAU;
    const dist = Number(rules.campDist) || 1650;
    state.camp = { x: Math.cos(ang) * dist, y: Math.sin(ang) * dist, r: 95 };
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
    };
    state.compassTarget = { x: state.camp.x, y: state.camp.y, color: '#4ade80', label: 'اردوگاه' };
    registerMinimapPoi(world, { id: 'camp_goal', x: state.camp.x, y: state.camp.y, kind: 'relic', color: '#4ade80', icon: 'star', radius: 5.2 });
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

  // Khan 3 Rakhsh companion (fights nearby foes; retreats on 0 HP without failing Khan)
  if (cp.rakhsh && !cp.rakhsh.down) {
    const rk = cp.rakhsh;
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
    const tx = tgt ? tgt.x : h.x + Math.cos(world.time * 1.4) * 58;
    const ty = tgt ? tgt.y : h.y + Math.sin(world.time * 1.4) * 58;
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
            world.floaters?.push?.({ x: rk.x, y: rk.y - 20, text: 'رخش زخمی شد و عقب کشید!', t: 0, color: '#fb923c' });
            emit(world, 'rakhshDown', {});
            break;
          }
        }
      }
    }
  }

  // Khan 5 Olad escort NPC (walks toward camp; waits if hero is far; foes can attack him)
  if (cp.goalType === 'escort' && cp.escort && cp.camp) {
    const esc = cp.escort;
    const camp = cp.camp;
    esc.hurtCooldown = Math.max(0, esc.hurtCooldown - dt);
    const heroDist = Math.hypot(h.x - esc.x, h.y - esc.y);
    const dx = camp.x - esc.x;
    const dy = camp.y - esc.y;
    const remDist = Math.hypot(dx, dy);
    if (heroDist <= 240 && remDist > 12) {
      const step = Math.min(remDist, esc.speed * dt);
      esc.x += (dx / remDist) * step;
      esc.y += (dy / remDist) * step;
      if (Math.abs(dx) > 1) esc.facing = dx >= 0 ? 1 : -1;
    }
    registerMinimapPoi(world, { id: 'camp_escort', x: esc.x, y: esc.y, kind: 'escort', color: '#a3e635', icon: 'diamond', radius: 4.5 });
    for (let i = 0; i < world.enemies.length; i++) {
      const e = world.enemies[i];
      if (!e || e.dead) continue;
      const de = Math.hypot(e.x - esc.x, e.y - esc.y);
      // Nearby enemies pressure Olad directly
      if (de < 155 && de > esc.r + e.r) {
        const pull = Math.min(e.speed * 0.55 * dt, de - (esc.r + e.r));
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

  // Khan 6 commander/affix elite waves
  if (r.commanderWaves) {
    cp.commanderWaveTimer -= dt;
    if (cp.commanderWaveTimer <= 0) {
      cp.commanderWaveTimer = 38;
      const baseDef = data?.enemies?.div_heavy || data?.enemies?.div_light;
      if (baseDef) {
        const ang = rng() * TAU;
        const eliteDef = { ...baseDef, id: baseDef.id, name: 'سرکرده‌ی مازندران', miniboss: true, boss: false, hp: 190, radius: 22, score: 160, xp: 12 };
        const el = spawnEnemy(world, eliteDef, h.x + Math.cos(ang) * 420, h.y + Math.sin(ang) * 420, { noAffix: true });
        applyAffixesToEnemy(el, ['commander', rng() < 0.5 ? 'swift' : 'armored']);
      }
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
      bonusCoins = Math.max(0, Math.floor(Number(story.reward?.coins) || 0));
      if (bonusCoins > 0) save.coins = (Number(save.coins) || 0) + bonusCoins;
    }
  }

  return { won: true, storyCompletedNow, bonusCoins, arcanaUnlocked };
}
