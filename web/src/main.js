// Main entry: wires data, engine, UI and the run lifecycle together.

import { startLoop, createPointer, keyboard } from './core/engine.js';
import { loadSave, writeSave } from './core/save.js';
import { createWorld, addWeapon, heroMods } from './game/world.js';
import { stepWorld, rollChoices, applyChoice, rerollChoices } from './game/step.js';
import { activateFury, activateCharge, activateShield } from './game/hero.js';
import { createRenderer } from './render/canvas.js';
import { createPostFX } from './render/postfx.js';
import { createCamera, updateCamera } from './render/camera.js';
import { drawHeroPortrait } from './render/heroes.js';
import { createNav } from './core/nav.js';
import { initTelegram } from './core/tg.js';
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
  'shop.json',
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

const HERO_ORDER = ['rostam', 'sohrab', 'gordafarid'];

async function loadData() {
  const data = { heroes: {}, weapons: {}, enemies: {}, bosses: {} };
  const loadedHeroes = {};
  await Promise.all(
    INDEX.map(async (p) => {
      const res = await fetch(`data/${p}`);
      if (!res.ok) throw new Error(`missing data/${p}`);
      const j = await res.json();
      const [dir, file] = p.replace('.json', '').split('/');
      if (dir === 'waves' || dir === 'upgrades' || dir === 'meta' || dir === 'daily' || dir === 'shop') data[dir] = j;
      else if (dir === 'heroes') loadedHeroes[file] = j;
      else data[dir][file] = j;
    })
  );
  // Keep hero picker strictly ordered: Rostam, Sohrab, Gordafarid.
  for (const id of HERO_ORDER) if (loadedHeroes[id]) data.heroes[id] = loadedHeroes[id];
  for (const [id, def] of Object.entries(loadedHeroes)) if (!data.heroes[id]) data.heroes[id] = def;
  return data;
}

async function main(data) {
  const save = loadSave();
  const tg = await initTelegram();
  const tgAvailable = Boolean(tg?.available);
  let activeRunToken = null;
  let activeMode = 'normal';

  const canvas = document.getElementById('game');
  const postfxCanvas = document.getElementById('postfx');
  const renderer = createRenderer(canvas);
  const postfx = createPostFX(postfxCanvas);
  const motionMq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  postfx.setEnabled(save.postfx !== false);
  const camera = createCamera(0, 0);
  const pointer = createPointer(canvas);
  const keys = keyboard();
  let world = null;
  let loop = null;
  let coinsEarned = 0;
  let audioOn = save.sound;
  let dailyCfg = null; // set for the duration of a daily-challenge run
  let resultTimer = null;
  let paused = false;
  let levelingUp = false;
  let seenSwings = new WeakSet();
  let seenArrows = new WeakSet();
  let chargingBosses = new WeakSet();

  function syncPostfxSize() {
    const cw = canvas.clientWidth || window.innerWidth || 1;
    const ch = canvas.clientHeight || window.innerHeight || 1;
    postfx.resize(cw, ch, window.devicePixelRatio || 1);
  }
  window.addEventListener('resize', syncPostfxSize);

  function shockAtWorld(wx, wy, strength = 1.0) {
    if (!postfx.active) return;
    const vw = canvas.clientWidth || window.innerWidth || 1;
    const vh = canvas.clientHeight || window.innerHeight || 1;
    const zoom = camera.zoom || 1;
    const nx = 0.5 + ((wx - camera.x) * zoom) / vw;
    const ny = 0.5 + ((wy - camera.y) * zoom) / vh;
    postfx.triggerShockwave(nx, ny, strength);
  }
  const dailyOfToday = () => getDailyConfig(getDailyKey(), data.daily);

  function renderHeroPortraitCanvas(canvasEl, heroDef) {
    if (!canvasEl || !heroDef) return;
    const c = canvasEl.getContext?.('2d');
    if (!c) return;
    const cssW = Number(canvasEl.getAttribute?.('width')) || canvasEl.clientWidth || 64;
    const cssH = Number(canvasEl.getAttribute?.('height')) || canvasEl.clientHeight || 64;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvasEl.width = Math.round(cssW * dpr);
    canvasEl.height = Math.round(cssH * dpr);
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawHeroPortrait(c, cssW, cssH, heroDef, 0);
  }

  function clearResultTimer() {
    if (resultTimer !== null) {
      clearTimeout(resultTimer);
      resultTimer = null;
    }
  }

  function togglePause(force) {
    if (force === false) {
      if (!paused && !loop) {
        ui.showPause?.(false);
        return;
      }
      paused = false;
      ui.showPause?.(false);
      if (loop && !levelingUp && world && !world.over) loop.resume();
      return;
    }
    if (!world || world.over || levelingUp || !loop || nav.current() !== 'game') return;
    const modal = document.getElementById('modal-levelup');
    if (modal?.classList.contains('active')) return;
    paused = typeof force === 'boolean' ? force : !paused;
    if (paused) {
      loop.pause();
      keys.clear();
      sfx.setPaused?.(true);
      ui.showPause?.(true);
    } else {
      ui.showPause?.(false);
      sfx.setPaused?.(false);
      loop.resume();
    }
  }

  initAudio();
  sfx.setMuted?.(!audioOn);
  sfx.setInGame?.(false);
  sfx.setPaused?.(false);
  let heroId = loadHeroId();
  const heroDef = () => data.heroes[heroId] || data.heroes.rostam;
  const isUnlocked = (id) =>
    id === 'rostam' || !!save.meta[`unlock_${id}`];

  // Screen routing that also honours the phone/browser Back button.
  const nav = createNav({
    onScreen: (name) => {
      ui.show(name);
      if (name === 'home') {
        clearResultTimer();
        paused = false;
        levelingUp = false;
        ui.showPause?.(false);
        ui.showBossWarning?.('', false);
        if (postfxCanvas) postfxCanvas.hidden = true;
        sfx.setInGame?.(false);
        sfx.setPaused?.(false);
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
    onPauseToggle: () => togglePause(),
    renderHeroPortrait: renderHeroPortraitCanvas,
    postfxEnabled: save.postfx !== false,
    onTogglePostFx: (on) => {
      save.postfx = Boolean(on);
      writeSave(save);
      postfx.setEnabled(save.postfx);
      syncPostfxSize();
      ui.setPostFxState?.(postfx.active);
      return postfx.active;
    },
    tgAvailable,
    shop: data.shop?.items || [],
    onShopBuy: tgAvailable
      ? async (itemId) => {
          const inv = await tg.shopInvoice(itemId);
          const status = await tg.openInvoice(inv?.url);
          if (status === 'paid') {
            try {
              const profile = await tg.me();
              syncProfile(profile);
              ui.renderHome();
            } catch {
              /* profile refreshes next load */
            }
          }
          return status;
        }
      : null,
    onLoadLeaderboard: tgAvailable
      ? (scope = 'weekly', mode = 'normal') => tg.leaderboard({ scope, mode })
      : null,
    onHome: () => {
      clearResultTimer();
      paused = false;
      levelingUp = false;
      ui.showPause?.(false);
      ui.showBossWarning?.('', false);
      sfx.setInGame?.(false);
      sfx.setPaused?.(false);
      nav.home();
    },
    onSoundToggle: (on) => {
      audioOn = on;
      sfx.setMuted?.(!on);
    },
  });
  window.addEventListener('keydown', (e) => {
    if (e.repeat) return;
    if (e.code === 'KeyP' || e.code === 'Escape') {
      const modal = document.getElementById('modal-levelup');
      if (modal?.classList.contains('active') || levelingUp) return;
      if (!world || world.over || nav.current() !== 'game') return;
      e.preventDefault();
      togglePause();
    }
  });
  ui.bind();
  ui.setPostFxSupported?.(postfx.supported);
  ui.setPostFxState?.(postfx.active);
  ui.show('home');
  ui.renderHome();
  showTutorialOnce();

  function syncProfile(res) {
    const u = res?.user;
    if (!u) return;
    if (Number.isFinite(u.coins)) save.coins = Math.max(0, Math.floor(u.coins));
    if (u.meta && typeof u.meta === 'object') save.meta = { ...save.meta, ...u.meta };
    if (u.goldenHands || u.meta?.golden_hands) save.goldenHands = true;
    if (Number.isFinite(u.rerolls)) save.rerolls = Math.max(0, Math.floor(u.rerolls));
    if (Number.isFinite(u.bestScore)) save.bestScore = Math.max(save.bestScore, u.bestScore);
    if (Number.isFinite(u.bestTime)) save.bestTime = Math.max(save.bestTime, u.bestTime);
    writeSave(save);
  }

  if (tgAvailable) {
    tg.me()
      .then((res) => {
        syncProfile(res);
        if (nav.current() === 'home') ui.renderHome();
      })
      .catch(() => {
        /* offline or unauthorized: stay on local save seamlessly */
      });
  }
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
    const runMode = mode === 'daily' ? 'daily' : 'normal';
    clearResultTimer();
    paused = false;
    levelingUp = false;
    seenSwings = new WeakSet();
    seenArrows = new WeakSet();
    chargingBosses = new WeakSet();
    ui.showPause?.(false);
    ui.showBossWarning?.('', false);
    sfx.setInGame?.(true);
    sfx.setPaused?.(false);
    const cfg = runMode === 'daily' ? dailyOfToday() : null;
    // Daily featured hero loan: allow playing today's featured hero temporarily without unlocking permanently.
    const hero = cfg && data.heroes[cfg.hero] ? data.heroes[cfg.hero] : heroDef();
    activeMode = runMode;
    activeRunToken = null;
    const runSeed = cfg ? cfg.seed : (Date.now() >>> 0);
    world = createWorld({
      hero,
      waves: data.waves,
      upgrades: data.upgrades,
      meta: save.meta,
      weapons: data.weapons,
      goldenHands: save.goldenHands,
      rerolls: save.rerolls,
      seed: runSeed,
    });
    if (tgAvailable) {
      tg.runStart({ mode: runMode, heroId: hero.id })
        .then((res) => {
          if (res?.token) activeRunToken = res.token;
        })
        .catch(() => {
          activeRunToken = null;
        });
    }
    const mods = heroMods(world, data);
    world.hero.baseMaxHp = hero.maxHp;
    world.hero.maxHp = Math.round(hero.maxHp * mods.maxHp);
    world.hero.hp = world.hero.maxHp;
    addWeapon(world, hero.startWeapon, data.weapons?.[hero.startWeapon] || null);
    if (save.meta.second_weapon) addWeapon(world, 'bow', data.weapons?.bow || null);
    dailyCfg = cfg;
    if (cfg) applyDaily(world, cfg);
    coinsEarned = 0;
    camera.x = world.hero.x;
    camera.y = world.hero.y;
    camera.zoom = 1;
    camera.targetZoom = 1;
    nav.go('game');
    renderer.resize();
    syncPostfxSize();
    if (postfxCanvas) postfxCanvas.hidden = !postfx.active;
    if (loop) loop.stop();
    loop = startLoop({
      update(dt) {
        if (!world || world.over) return;
        stepWorld(world, dt, data, input());
    updateCamera(camera, world.hero, dt, { maxSpeed: world.hero.speed });
        if (world.pendingLevelUps > 0 && !world.over) {
          levelingUp = true;
          loop.pause();
          sfx.setPaused?.(true);
          if (audioOn) sfx.levelup();
          (async () => {
            try {
              while (world && world.pendingLevelUps > 0 && !world.over) {
                const currentChoices = rollChoices(world, data);
                const choice = await ui.choose(currentChoices, {
                  rerolls: world.rerolls,
                  onReroll: (shown) => {
                    const next = rerollChoices(world, data, shown);
                    if (!next) return null;
                    save.rerolls = world.rerolls;
                    writeSave(save);
                    return { choices: next, rerolls: world.rerolls };
                  },
                });
                if (!world || world.over) break;
                applyChoice(world, choice, data);
              }
            } finally {
              levelingUp = false;
              if (loop && world && !world.over && !paused) {
                sfx.setPaused?.(false);
                loop.resume();
              }
            }
          })();
        }
        // Subtle audio triggers for newly spawned mace swings and player arrows.
        if (audioOn) {
          for (const sw of world.swings || []) {
            if (!seenSwings.has(sw)) {
              seenSwings.add(sw);
              sfx.mace?.();
            }
          }
          for (const b of world.bullets || []) {
            if (!b.hostile && b.shape === 'arrow' && !seenArrows.has(b)) {
              seenArrows.add(b);
              sfx.bow?.();
            }
          }
        }
        for (const e of world.enemies) {
          if (e.boss && e.charge?.state === 'charge') {
            if (!chargingBosses.has(e)) {
              chargingBosses.add(e);
              shockAtWorld(e.x, e.y, 0.6);
            }
          } else if (e.boss) {
            chargingBosses.delete(e);
          }
        }
        for (const ev of world.events) {
          if (ev.type === 'bossWarning') {
            ui.showBossWarning?.(ev.name, true);
            if (audioOn) sfx.bossWarn?.();
          } else if (ev.type === 'bossSpawn') {
            ui.showBossWarning?.('', false);
            const boss = world.enemies.find((e) => e.boss && e.def?.name === ev.name);
            shockAtWorld(boss ? boss.x : world.hero.x, boss ? boss.y : world.hero.y, 1.1);
            if (audioOn) sfx.boss();
          } else if (ev.type === 'bossKill') {
            shockAtWorld(ev.x ?? world.hero.x, ev.y ?? world.hero.y, 1.4);
          } else if (ev.type === 'finisher') {
            if (ev.boss || ev.heavy) shockAtWorld(ev.x ?? world.hero.x, ev.y ?? world.hero.y, ev.boss ? 1.35 : 0.45);
            if (audioOn) sfx.finisher?.(Boolean(ev.boss));
          } else if (ev.type === 'fury' || ev.type === 'charge' || ev.type === 'shield') {
            world.hitstop = Math.max(world.hitstop || 0, 0.035);
            shockAtWorld(world.hero.x, world.hero.y, 1.0);
            if (audioOn) sfx.fury();
          } else if (audioOn) {
            if (ev.type === 'hurt') sfx.hit();
            else if (ev.type === 'kill') sfx.kill?.();
            else if (ev.type === 'dagger') sfx.dagger?.();
            else if (ev.type === 'whiz') sfx.whiz?.();
            else if (ev.type === 'wallHit') sfx.wallHit?.();
            else if (ev.type === 'shieldHit') sfx.shieldHit?.();
            else if (ev.type === 'explode') sfx.explode();
            else if (ev.type === 'pickup') sfx.pickup();
          }
          if (ev.type === 'death' || ev.type === 'victory') endRun();
        }
      },
      render(alpha) {
        if (world) {
          const clamped = Math.max(0, Math.min(1, Number.isFinite(alpha) ? alpha : 0));
          renderer.draw(world, clamped, camera, pointer);
          if (postfx.active) {
            postfx.render(canvas, {
              time: world.time,
              fury: world.hero.fury?.active ? 1 : 0,
              bossWarn: world.bossWarning ? 1 : 0,
              lowHp: world.hero.hp / Math.max(1, world.hero.maxHp) < 0.3 ? 1 : 0,
              reducedMotion: Boolean(motionMq?.matches),
            });
          } else if (postfxCanvas) {
            postfxCanvas.hidden = true;
          }
          ui.renderHud(world);
        }
      },
    });
  }

  function endRun() {
    loop?.stop();
    loop = null;
    ui.showBossWarning?.('', false);
    sfx.setInGame?.(false);
    sfx.setPaused?.(false);
    const w = world;
    const rawScore = Math.floor(w.score);
    const score = dailyCfg ? Math.floor(dailyScore(rawScore, dailyCfg)) : rawScore;
    const cfg = dailyCfg;
    dailyCfg = null;
    const mult = cfg ? cfg.modifiers.scoreMult : 1;
    const greedDef = data?.meta?.upgrades?.find((u) => u.id === 'greed');
    const greedRate = Number.isFinite(greedDef?.value) ? greedDef.value : 0.1;
    coinsEarned = Math.round(w.coins * mult * (1 + (save.meta.greed || 0) * greedRate));
    const isBest = score > save.bestScore;
    save.coins += coinsEarned;
    save.runs++;
    save.totalKills += w.kills;
    if (isBest) save.bestScore = score;
    if (w.time > save.bestTime) save.bestTime = w.time;
    const token = activeRunToken;
    activeRunToken = null;
    if (tgAvailable && token) {
      tg.runEnd({
        token,
        seconds: Math.floor(w.time),
        kills: w.kills,
        bossKills: w.bossKills,
        score,
        mode: activeMode,
      })
        .then((res) => {
          if (res?.ok && Number.isFinite(res.coins)) {
            ui.renderHome();
          }
        })
        .catch(() => {
          /* keep local result intact when offline */
        });
    }
    writeSave(save);
    clearResultTimer();
    resultTimer = setTimeout(() => {
      resultTimer = null;
      ui.showResult(w, coinsEarned, isBest, { daily: cfg, score });
    }, 900);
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
    const msg = 'خطا در بارگذاری داده‌های بازی. اتصال اینترنت را بررسی کن و دوباره تلاش کن.';
    const retry = () => location.reload();
    try {
      const fallbackUi = createUI({
        save: loadSave(),
        data: { heroes: {}, weapons: {}, meta: { upgrades: [] }, upgrades: { passives: [] } },
      });
      if (fallbackUi.showError) {
        fallbackUi.showError(msg, retry);
        return;
      }
    } catch {
      /* fall through to DOM alert */
    }
    const loading = document.getElementById('home-loading');
    if (loading) loading.hidden = true;
    const home = document.getElementById('screen-home');
    if (!home) return;
    let box = document.getElementById('home-error');
    if (!box) {
      box = document.createElement('div');
      box.id = 'home-error';
      box.className = 'home-error error';
      box.setAttribute('role', 'alert');
      const p = document.createElement('p');
      p.textContent = msg;
      const btn = document.createElement('button');
      btn.id = 'btn-retry';
      btn.type = 'button';
      btn.className = 'btn primary';
      btn.textContent = 'تلاش دوباره';
      btn.addEventListener('click', retry);
      box.append(p, btn);
      home.appendChild(box);
    }
  });
