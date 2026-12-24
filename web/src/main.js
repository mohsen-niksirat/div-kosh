// Main entry: wires data, engine, UI and the run lifecycle together.

import { startLoop, createPointer, keyboard } from './core/engine.js';
import { loadSave, writeSave } from './core/save.js';
import { createWorld, addWeapon, heroMods } from './game/world.js';
import { stepWorld, rollChoices, applyChoice } from './game/step.js';
import { activateFury, activateCharge, activateShield } from './game/hero.js';
import { createRenderer } from './render/canvas.js';
import { createCamera, updateCamera } from './render/camera.js';
import { createNav } from './core/nav.js';
import { createUI } from './ui/ui.js';
import { initAudio, sfx } from './core/audio.js';
import { getDailyKey, getDailyConfig, applyDaily, dailyScore } from './game/daily.js';

const INDEX = [
  'heroes/rostam.json',
  'heroes/sohrab.json',
  'weapons/mace.json',
  'weapons/bow.json',
  'weapons/dagger.json',
  'weapons/simorgh.json',
  'weapons/spear.json',
  'weapons/lanceshield.json',
  'enemies/div_light.json',
  'enemies/div_heavy.json',
  'enemies/div_archer.json',
  'enemies/div_bomber.json',
  'enemies/div_shield.json',
  'enemies/div_stalker.json',
  'bosses/div_sepid.json',
  'bosses/akvan.json',
  'waves.json',
  'upgrades.json',
  'meta.json',
  'daily.json',
  'heroes/gordafarid.json',
];

const HERO_KEY = 'divkosh.heroId';

/** Selected hero id from localStorage ('divkosh.heroId'); defaults to rostam. */
function loadHeroId() {
  try {
    const id = localStorage.getItem(HERO_KEY);
    return id === 'gordafarid' || id === 'sohrab' || id === 'rostam' ? id : 'rostam';
  } catch {
    return 'rostam';
  }
}

function saveHeroId(id) {
  try {
    localStorage.setItem(HERO_KEY, id);
  } catch {
    /* storage unavailable: selection lasts for this session only */
  }
}

async function loadData() {
  const data = { heroes: {}, weapons: {}, enemies: {}, bosses: {} };
  await Promise.all(
    INDEX.map(async (p) => {
      const res = await fetch(`data/${p}`);
      if (!res.ok) throw new Error(`missing data/${p}`);
      const j = await res.json();
      const [dir, file] = p.replace('.json', '').split('/');
      if (dir === 'waves' || dir === 'upgrades' || dir === 'meta' || dir === 'daily') data[dir] = j;
      else data[dir][file] = j;
    })
  );
  return data;
}

function main(data) {
  const save = loadSave();
  const canvas = document.getElementById('game');
  const renderer = createRenderer(canvas);
  const camera = createCamera(0, 0);
  const pointer = createPointer(canvas);
  const keys = keyboard();
  let world = null;
  let loop = null;
  let coinsEarned = 0;
  let audioOn = save.sound;
  let dailyCfg = null; // set for the duration of a daily-challenge run
  const dailyOfToday = () => getDailyConfig(getDailyKey(), data.daily);

  initAudio();
  let heroId = loadHeroId();
  const heroDef = () => data.heroes[heroId] || data.heroes.rostam;
  const isUnlocked = (id) =>
    id === 'rostam' || !!save.meta[`unlock_${id}`];

  // Screen routing that also honours the phone/browser Back button.
  const nav = createNav({
    onScreen: (name) => {
      ui.show(name);
      if (name === 'home') {
        if (loop) loop.stop();
        loop = null;
        world = null;
        ui.renderHome();
      }
    },
  });
  const ui = createUI({
    nav,
    save,
    data,
    getHeroId: () => heroId,
    isHeroUnlocked: isUnlocked,
    onSelectHero: (id) => {
      if (!isUnlocked(id)) return;
      heroId = id;
      saveHeroId(id);
      ui.renderHome();
    },
    onPlay: startRun,
    onSoundToggle: (on) => {
      audioOn = on;
      if (on) sfx.unmute();
      else sfx.mute();
    },
  });
  ui.bind();
  ui.show('home');
  ui.renderHome();
  showTutorialOnce();
  const dailyBtn = document.getElementById('btn-daily');
  if (dailyBtn) {
    const d = dailyOfToday();
    const mult = d.modifiers?.scoreMult ?? 1;
    dailyBtn.innerHTML = `<span class="daily-title">${d.label}</span><span class="daily-desc">${d.name} · امتیاز ×${fmtDaily(mult)} · ${heroNameOf(d.hero)}</span>`;
  }

  function fmtDaily(n) {
    return Number(n).toLocaleString('fa-IR', { maximumFractionDigits: 1 });
  }
  function heroNameOf(id) {
    return data.heroes[id]?.name || 'رستم';
  }

  function input() {
    // Touch: thumbstick vector. Keys: physical key codes (layout-independent).
    return { active: pointer.active, vx: pointer.vx, vy: pointer.vy, x: pointer.x, y: pointer.y, keys };
  }


  function startRun(mode = 'normal') {
    const cfg = mode === 'daily' ? dailyOfToday() : null;
    const hero = cfg && data.heroes[cfg.hero] && isUnlocked(cfg.hero) ? data.heroes[cfg.hero] : heroDef();
    world = createWorld({ hero, waves: data.waves, upgrades: data.upgrades, meta: save.meta });
    const mods = heroMods(world, data);
    world.hero.maxHp = Math.round(hero.maxHp * mods.maxHp);
    world.hero.hp = world.hero.maxHp;
    addWeapon(world, hero.startWeapon);
    if (save.meta.second_weapon) addWeapon(world, 'bow');
    dailyCfg = cfg;
    if (cfg) applyDaily(world, cfg);
    coinsEarned = 0;
    camera.x = world.hero.x;
    camera.y = world.hero.y;
    camera.zoom = 1;
    camera.targetZoom = 1;
    nav.go('game');
    renderer.resize();
    if (loop) loop.stop();
    loop = startLoop({
      update(dt) {
        if (!world || world.over) return;
        stepWorld(world, dt, data, input());
    updateCamera(camera, world.hero, dt, { maxSpeed: world.hero.speed });
        if (world.pendingLevelUps > 0 && !world.over) {
          loop.pause();
          if (audioOn) sfx.levelup();
          (async () => {
            while (world.pendingLevelUps > 0 && !world.over) {
              const choice = await ui.choose(rollChoices(world, data));
              applyChoice(world, choice, data);
            }
            loop.resume();
          })();
        }
        for (const ev of world.events) {
          if (audioOn) {
            if (ev.type === 'hurt') sfx.hit();
            else if (ev.type === 'bossSpawn') sfx.boss();
            else if (ev.type === 'fury' || ev.type === 'charge' || ev.type === 'shield') sfx.fury();
            else if (ev.type === 'explode') sfx.explode();
            else if (ev.type === 'pickup') sfx.pickup();
          }
          if (ev.type === 'death' || ev.type === 'victory') endRun();
        }
      },
      render() {
        if (world) {
          renderer.draw(world, 0, camera, pointer);
          ui.renderHud(world);
        }
      },
    });
  }

  function endRun() {
    loop?.stop();
    loop = null;
    const w = world;
    const rawScore = Math.floor(w.score);
    const score = dailyCfg ? Math.floor(dailyScore(rawScore, dailyCfg)) : rawScore;
    const cfg = dailyCfg;
    dailyCfg = null;
    const mult = cfg ? cfg.modifiers.scoreMult : 1;
    coinsEarned = Math.round(w.coins * mult * (1 + (save.meta.greed || 0) * 0.1));
    const isBest = score > save.bestScore;
    save.coins += coinsEarned;
    save.runs++;
    save.totalKills += w.kills;
    if (isBest) save.bestScore = score;
    if (w.time > save.bestTime) save.bestTime = w.time;
    writeSave(save);
    setTimeout(() => ui.showResult(w, coinsEarned, isBest, { daily: cfg, score }), 900);
  }

  window.__game = {
    camera, // exposed for debugging/tests
    activateFury: () => world && activateFury(world),
    // used by the HUD special button: runs whichever special the active hero has
    activateSpecial: () =>
      world &&
      (world.hero.whirl
        ? activateShield(world)
        : world.hero.charge
          ? activateCharge(world)
          : activateFury(world)),
  };
}

// One-time first-run hint. Hidden until dismissed; never blocks the home screen afterwards.
const TUTORIAL_KEY = 'divkosh.tutorialSeen';
function showTutorialOnce() {
  const el = document.getElementById('tutorial');
  if (!el) return;
  let seen = false;
  try {
    seen = localStorage.getItem(TUTORIAL_KEY) === '1';
  } catch {
    seen = false; // storage blocked: show the hint, just skip remembering it
  }
  if (seen) return;
  el.hidden = false;
  const ok = document.getElementById('tutorial-ok');
  const dismiss = () => {
    try {
      localStorage.setItem(TUTORIAL_KEY, '1');
    } catch {
      /* ignore: storage unavailable */
    }
    el.hidden = true;
    ok.removeEventListener('click', dismiss);
  };
  ok.addEventListener('click', dismiss);
}

loadData()
  .then(main)
  .catch((err) => {
    console.error(err);
    document.getElementById('screen-home').innerHTML = `<div class="error">خطا در بارگذاری بازی: ${err.message}</div>`;
  });
