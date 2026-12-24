// Main entry: wires data, engine, UI and the run lifecycle together.

import { startLoop, createPointer, keyboard } from './core/engine.js';
import { loadSave, writeSave } from './core/save.js';
import { createWorld, addWeapon, heroMods } from './game/world.js';
import { stepWorld, rollChoices, applyChoice } from './game/step.js';
import { activateFury } from './game/hero.js';
import { createRenderer } from './render/canvas.js';
import { createUI } from './ui/ui.js';
import { initAudio, sfx } from './core/audio.js';

const INDEX = [
  'heroes/rostam.json',
  'weapons/mace.json',
  'weapons/bow.json',
  'weapons/dagger.json',
  'weapons/simorgh.json',
  'enemies/div_light.json',
  'enemies/div_heavy.json',
  'enemies/div_archer.json',
  'enemies/div_bomber.json',
  'bosses/div_sepid.json',
  'bosses/akvan.json',
  'waves.json',
  'upgrades.json',
  'meta.json',
];

async function loadData() {
  const data = { heroes: {}, weapons: {}, enemies: {}, bosses: {} };
  await Promise.all(
    INDEX.map(async (p) => {
      const res = await fetch(`data/${p}`);
      if (!res.ok) throw new Error(`missing data/${p}`);
      const j = await res.json();
      const [dir, file] = p.replace('.json', '').split('/');
      if (dir === 'waves' || dir === 'upgrades' || dir === 'meta') data[dir] = j;
      else data[dir][file] = j;
    })
  );
  return data;
}

function main(data) {
  const save = loadSave();
  const canvas = document.getElementById('game');
  const renderer = createRenderer(canvas);
  const pointer = createPointer(canvas);
  const keys = keyboard();
  let world = null;
  let loop = null;
  let coinsEarned = 0;
  let audioOn = save.sound;

  initAudio();
  const heroDef = data.heroes.rostam;

  const ui = createUI({
    save,
    data,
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

  function input() {
    return { active: pointer.active, x: pointer.x - canvas.clientWidth / 2 + (world?.hero.x ?? 0), y: pointer.y - canvas.clientHeight / 2 + (world?.hero.y ?? 0), keys };
  }


  function startRun() {
    const hero = heroDef;
    world = createWorld({ hero, waves: data.waves, upgrades: data.upgrades, meta: save.meta });
    const mods = heroMods(world, data);
    world.hero.maxHp = Math.round(hero.maxHp * mods.maxHp);
    world.hero.hp = world.hero.maxHp;
    addWeapon(world, hero.startWeapon);
    if (save.meta.second_weapon) addWeapon(world, 'bow');
    coinsEarned = 0;
    ui.show('game');
    renderer.resize();
    if (loop) loop.stop();
    loop = startLoop({
      update(dt) {
        if (!world || world.over) return;
        stepWorld(world, dt, data, input());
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
            else if (ev.type === 'fury') sfx.fury();
            else if (ev.type === 'explode') sfx.explode();
            else if (ev.type === 'pickup') sfx.pickup();
          }
          if (ev.type === 'death' || ev.type === 'victory') endRun();
        }
      },
      render() {
        if (world) {
          renderer.draw(world, 0, world.hero);
          ui.renderHud(world);
        }
      },
    });
  }

  function endRun() {
    loop?.stop();
    loop = null;
    const w = world;
    const score = Math.floor(w.score);
    coinsEarned = Math.round(w.coins * (1 + (save.meta.greed || 0) * 0.1));
    const isBest = score > save.bestScore;
    save.coins += coinsEarned;
    save.runs++;
    save.totalKills += w.kills;
    if (isBest) save.bestScore = score;
    if (w.time > save.bestTime) save.bestTime = w.time;
    writeSave(save);
    setTimeout(() => ui.showResult(w, coinsEarned, isBest), 900);
  }

  window.__game = { activateFury: () => world && activateFury(world) };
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
