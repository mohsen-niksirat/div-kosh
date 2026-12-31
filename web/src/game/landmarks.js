// Pure DOM-free Secret Shahnameh Landmarks, Collectible Verses, and World Relics.
// Landmarks are strictly optional bonuses on the infinite map (zero mandatory objectives).

import { TAU } from '../core/engine.js';
import { registerMinimapPoi } from './world-map.js';
import { addDropPickup, emit, spawnEnemy } from './world.js';

export const LANDMARK_COUNT = 3;
export const LANDMARK_MIN_DIST = 2500;
export const LANDMARK_MAX_DIST = 6000;
export const LANDMARK_MIN_SEPARATION = 1800;
export const DISCOVER_VIEW_MULT = 1.5;
export const COMPASS_VIEW_MULT = 2.0;
export const SHRINE_HOLD_SEC = 2.5;
export const FIRE_TEMPLE_MAX_SEC = 18;
export const INTERACT_RADIUS = 60;
export const FIRE_TEMPLE_RADIUS = 96;

export const WORLD_RELIC_IDS = Object.freeze([
  'mohre_rostam',
  'tir_arash',
  'jam_jam',
  'derafsh_kaviani',
  'farr_kiani_bozorg',
]);

export const LANDMARK_META = Object.freeze({
  shrine: Object.freeze({ name: 'زیارتگاه سیمرغ', hint: '۲٫۵ ثانیه درون دایره بمان: جان کامل + پر سیمرغ', color: '#38bdf8', icon: 'feather', radius: 4.2 }),
  stele: Object.freeze({ name: 'سنگ‌نوشته‌ی بیت', hint: 'بیت شاهنامه در کدکس + ۸۰ سکه', color: '#e2d5bf', icon: 'tablet', radius: 4.0 }),
  chest: Object.freeze({ name: 'صندوق گنج پنهان', hint: 'با نزدیک‌شدن نگهبان می‌آید؛ صندوق ۳ یا ۵ آیتمه', color: '#f5c15d', icon: 'chest', radius: 4.4 }),
  spring: Object.freeze({ name: 'چشمه‌ی آب حیات', hint: '۱ احیای رایگان برای همین دست', color: '#22d3ee', icon: 'drop', radius: 4.2 }),
  fire_temple: Object.freeze({ name: 'آتشکده', hint: 'درون دایره: +۳۰٪ آسیب، +۲۲٪ سرعت و کندشدن دیوها (سقف ۱۸ ثانیه)', color: '#fb923c', icon: 'flame', radius: 4.4 }),
  relic: Object.freeze({ name: 'یادگار کهن', hint: 'یادگار دائمی در دورترین نقطه‌ی این خوان', color: '#facc15', icon: 'star', radius: 5.0 }),
});

/** Check whether a permanent world relic is owned (works on either `save` or `world`). */
export function hasWorldRelic(obj, relicId) {
  if (!obj || !relicId) return false;
  const list = obj.worldRelics;
  return Array.isArray(list) && list.includes(relicId);
}

/** Pick the next uncollected verse index (0..4) for a stage, rotating when all are found. */
export function nextStageVerseIndex(save, stageId, total = 5, rng = Math.random) {
  const found = Array.isArray(save?.foundVerses?.[stageId]) ? save.foundVerses[stageId] : [];
  const foundSet = new Set(found);
  for (let i = 0; i < total; i++) {
    if (!foundSet.has(i)) return i;
  }
  return Math.floor(rng() * Math.max(1, total));
}

function getRelicDefForStage(stageId, data) {
  const list = Array.isArray(data?.landmarks?.worldRelics) ? data.landmarks.worldRelics : [];
  return list.find((r) => r && r.stage === stageId) || null;
}

/**
 * Generate 3 secret landmarks in the 2500..6000px ring with >= 1800px spacing.
 * The farthest landmark carries the stage's permanent Relic if not yet unlocked.
 */
export function spawnLandmarks(world, stageId, data, save = null, rng = world?.rng || Math.random) {
  if (!world) return [];
  const sid = stageId || world.stage?.id || 'damavand';
  const pools = data?.landmarks?.stagePools;
  const pool = Array.isArray(pools?.[sid]) && pools[sid].length >= 2
    ? pools[sid]
    : ['shrine', 'stele', 'chest'];

  const points = [];
  for (let i = 0; i < LANDMARK_COUNT; i++) {
    let best = null;
    for (let attempt = 0; attempt < 24; attempt++) {
      const ang = rng() * TAU;
      const dist = LANDMARK_MIN_DIST + rng() * (LANDMARK_MAX_DIST - LANDMARK_MIN_DIST);
      const px = Math.cos(ang) * dist;
      const py = Math.sin(ang) * dist;
      let ok = true;
      for (const prev of points) {
        if (Math.hypot(px - prev.x, py - prev.y) < LANDMARK_MIN_SEPARATION) {
          ok = false;
          break;
        }
      }
      best = { x: px, y: py, dist };
      if (ok) break;
    }
    points.push(best);
  }

  // Sort ascending so index 2 is strictly the farthest landmark from spawn.
  points.sort((a, b) => a.dist - b.dist);
  const relicDef = getRelicDefForStage(sid, data);
  const needsRelic = Boolean(relicDef && !hasWorldRelic(save || world, relicDef.id));

  const out = [];
  for (let i = 0; i < points.length; i++) {
    const pt = points[i];
    const isRelicSlot = i === points.length - 1 && needsRelic;
    const type = isRelicSlot ? 'relic' : pool[i % pool.length];
    const meta = LANDMARK_META[type] || LANDMARK_META.stele;
    const entry = {
      id: `lm_${sid}_${i}_${type}`,
      stageId: sid,
      type,
      name: isRelicSlot ? relicDef.name : meta.name,
      x: pt.x,
      y: pt.y,
      radius: type === 'fire_temple' ? FIRE_TEMPLE_RADIUS : INTERACT_RADIUS,
      color: meta.color,
      icon: meta.icon,
      discovered: false,
      used: false,
      hold: 0,
      usedSec: 0,
      guardianSpawned: false,
      relicId: isRelicSlot ? relicDef.id : null,
      relicDesc: isRelicSlot ? relicDef.desc : '',
      relicVerse: isRelicSlot ? relicDef.verse : null,
    };
    out.push(entry);
  }

  world.landmarks = out;
  world.landmarksFound = 0;
  world.freeFeathersEarned = 0;
  world.springRevives = 0;
  world.inFireTemple = false;
  world.foundVersesRun = [];
  world.unlockedRelicsRun = [];
  return out;
}

/**
 * Pure per-tick landmark discovery & interaction update.
 * Never alters wave floors or boss timers; rewards optional exploration.
 */
export function updateLandmarks(world, dt, data, save = null) {
  const list = world?.landmarks;
  if (!Array.isArray(list) || !list.length) return;
  const h = world.hero;
  const viewDiag = Math.max(540, Number(world.viewDiag) || 735);
  const discoverR = viewDiag * DISCOVER_VIEW_MULT;
  const rng = world.rng || Math.random;
  let insideFireTemple = false;

  for (let i = 0; i < list.length; i++) {
    const lm = list[i];
    if (!lm) continue;
    const dist = Math.hypot(h.x - lm.x, h.y - lm.y);

    // Discovery reveals POI permanently on minimap for the rest of the run.
    if (!lm.discovered && dist <= discoverR) {
      lm.discovered = true;
      world.landmarksFound = (Number(world.landmarksFound) || 0) + 1;
      const meta = LANDMARK_META[lm.type] || LANDMARK_META.stele;
      registerMinimapPoi(world, {
        id: lm.id,
        x: lm.x,
        y: lm.y,
        kind: lm.type,
        color: meta.color,
        icon: meta.icon,
        radius: meta.radius,
      });
      world.floaters?.push?.({ x: lm.x, y: lm.y - 26, text: `کشف: ${lm.name}`, t: 0, color: meta.color });
      emit(world, 'landmarkDiscovered', { id: lm.id, lmType: lm.type, name: lm.name, hint: meta.hint || '', x: lm.x, y: lm.y });
    }

    if (lm.used) continue;

    // Hidden Chest guardian spawns when hero approaches within 170px.
    if (lm.type === 'chest' && !lm.guardianSpawned && dist <= 170) {
      lm.guardianSpawned = true;
      const gDef = data?.enemies?.div_heavy || data?.enemies?.div_light;
      if (gDef) {
        const mb = {
          ...gDef,
          id: gDef.id,
          name: 'نگهبان گنج',
          hp: Math.round((Number(gDef.hp) || 40) * 4),
          damage: Number(gDef.damage) || 14,
          speed: Number(gDef.speed) || 78,
          radius: 22,
          score: 140,
          xp: 10,
          color: '#b45309',
          stroke: '#f5c15d',
          boss: false,
          miniboss: true,
        };
        spawnEnemy(world, mb, lm.x + 54, lm.y);
      }
      const addDef = data?.enemies?.div_light;
      if (addDef) {
        for (let k = 0; k < 5; k++) {
          const a = (k / 5) * TAU;
          spawnEnemy(world, addDef, lm.x + Math.cos(a) * 110, lm.y + Math.sin(a) * 110);
        }
      }
      emit(world, 'chestGuardian', { id: lm.id, name: lm.name, x: lm.x, y: lm.y });
    }

    if (dist > lm.radius) {
      if (lm.type === 'shrine' && lm.hold > 0) lm.hold = Math.max(0, lm.hold - dt * 0.5);
      continue;
    }

    if (lm.type === 'shrine') {
      lm.hold += dt;
      if (lm.hold >= SHRINE_HOLD_SEC) {
        lm.used = true;
        h.hp = h.maxHp;
        world.freeFeathersEarned = (Number(world.freeFeathersEarned) || 0) + 1;
        world.floaters?.push?.({ x: lm.x, y: lm.y - 24, text: 'جان کامل + پر سیمرغ!', t: 0, color: '#38bdf8' });
        emit(world, 'shrineComplete', { id: lm.id, x: lm.x, y: lm.y });
      }
    } else if (lm.type === 'stele') {
      lm.used = true;
      const verses = data?.landmarks?.stageVerses?.[lm.stageId] || [];
      const vIdx = verses.length ? nextStageVerseIndex(save, lm.stageId, verses.length, rng) : 0;
      const couplet = verses[vIdx] || null;
      const coinBonus = 80;
      world.coins = (Number(world.coins) || 0) + coinBonus;
      (world.foundVersesRun ||= []).push({ stageId: lm.stageId, idx: vIdx });
      world.floaters?.push?.({ x: lm.x, y: lm.y - 24, text: `+${coinBonus} سکه`, t: 0, color: '#f5c15d' });
      emit(world, 'steleFound', { id: lm.id, stageId: lm.stageId, verseIdx: vIdx, verse: couplet, title: lm.name, coins: coinBonus });
    } else if (lm.type === 'chest') {
      lm.used = true;
      const tierMin = rng() < 0.35 ? 5 : 3;
      addDropPickup(world, 'chest', lm.x, lm.y, tierMin, 12);
      world.floaters?.push?.({ x: lm.x, y: lm.y - 24, text: 'صندوق پنهان!', t: 0, color: '#f5c15d' });
      emit(world, 'hiddenChestOpened', { id: lm.id, minCount: tierMin, x: lm.x, y: lm.y });
    } else if (lm.type === 'spring') {
      lm.used = true;
      world.springRevives = (Number(world.springRevives) || 0) + 1;
      world.floaters?.push?.({ x: lm.x, y: lm.y - 24, text: 'آب حیات: ۱ احیای رایگان!', t: 0, color: '#22d3ee' });
      emit(world, 'springFound', { id: lm.id, x: lm.x, y: lm.y });
    } else if (lm.type === 'fire_temple') {
      if (lm.usedSec < FIRE_TEMPLE_MAX_SEC) {
        lm.usedSec = Math.min(FIRE_TEMPLE_MAX_SEC, lm.usedSec + dt);
        if (lm.usedSec >= FIRE_TEMPLE_MAX_SEC) {
          lm.used = true;
          world.floaters?.push?.({ x: lm.x, y: lm.y - 24, text: 'شعله‌ی آتشکده فروکش کرد', t: 0, color: '#fb923c' });
        } else {
          insideFireTemple = true;
          for (const e of world.enemies) {
            if (e.dead) continue;
            if (Math.hypot(e.x - lm.x, e.y - lm.y) <= lm.radius + e.r) {
              e.slowTimer = Math.max(e.slowTimer || 0, 0.35);
            }
          }
        }
      }
    } else if (lm.type === 'relic') {
      lm.used = true;
      if (lm.relicId) {
        (world.unlockedRelicsRun ||= []).push(lm.relicId);
        world.floaters?.push?.({ x: lm.x, y: lm.y - 28, text: `یادگار: ${lm.name}`, t: 0, color: '#facc15' });
        emit(world, 'relicFound', {
          id: lm.id,
          relicId: lm.relicId,
          title: lm.name,
          desc: lm.relicDesc,
          verse: lm.relicVerse,
        });
      }
    }
  }

  world.inFireTemple = insideFireTemple;
}

/**
 * Pure: return compass target for nearest undiscovered landmark ONLY when hero is
 * moving within 2x viewport diagonal, OR always when hero owns `tir_arash`.
 */
export function nearestUndiscoveredCompass(world, viewDiag = 735) {
  const list = world?.landmarks;
  if (!Array.isArray(list) || !list.length) return null;
  const h = world.hero;
  const always = hasWorldRelic(world, 'tir_arash');
  if (!always && (Number(h.vel) || 0) <= 5) return null;
  const maxD = always ? Infinity : Math.max(540, Number(viewDiag) || 735) * COMPASS_VIEW_MULT;
  let best = null;
  let bestD = Infinity;
  for (let i = 0; i < list.length; i++) {
    const lm = list[i];
    if (!lm || lm.discovered) continue;
    const d = Math.hypot(lm.x - h.x, lm.y - h.y);
    if (d <= maxD && d < bestD) {
      bestD = d;
      best = { x: lm.x, y: lm.y, type: lm.type, dist: d, color: lm.color || '#38bdf8' };
    }
  }
  return best;
}
