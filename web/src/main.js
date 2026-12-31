// Main entry: wires data, engine, UI and the run lifecycle together.

import { startLoop, createPointer, keyboard } from './core/engine.js';
import { loadSave, writeSave } from './core/save.js';
import { createWorld, addWeapon, heroMods } from './game/world.js';
import { stepWorld, rollChoices, applyChoice, rerollChoices, skipChoice, banishChoice } from './game/step.js';
import { isDifficultyUnlocked } from './game/economy.js';
import { rollChestReward, applyChestReward } from './game/chests.js';
import { activateFury, activateCharge, activateShield, activateFirewalk, activateSimorghCall, activateBorderArrow, activateKavehBanner, activateRooyinBody, activateMoonGaze, activateBattleLeap, activateDoubleVolley, activateLionRush } from './game/hero.js';
import { isHeroUnlocked as checkHeroUnlocked, isStageUnlocked as checkStageUnlocked } from './game/achievements.js';
import { rollArcanaChoices, applyArcana, arcanaChoiceCount, emptyModifiers, normalizeModifiers } from './game/arcana.js';
import { createRenderer } from './render/canvas.js';
import { createPostFX } from './render/postfx.js';
import { createCamera, updateCamera } from './render/camera.js';
import { drawHeroPortrait } from './render/heroes.js';
import { createNav } from './core/nav.js';
import { initTelegram } from './core/tg.js';
import { createUI } from './ui/ui.js';
import { selectRunVerses, selectBossVerse, showVerseCard, cancelVerseCard, showBossBanner, hideBossBanner } from './ui/verse-card.js';
import { resolveArtSrc, clampParallax } from './ui/art.js';
import { initAudio, sfx } from './core/audio.js';
import { createMusicEngine, musicMix, MUSIC_CONFIG } from './core/music.js';
import { createVoiceEngine } from './core/voices.js';
import { getDailyKey, getDailyConfig, applyDaily } from './game/daily.js';
import { getWeeklyChallenge, applyWeeklyRun } from './game/weekly.js';
import { spawnLandmarks, hasWorldRelic } from './game/landmarks.js';
import {
  getStory,
  getKhan,
  isKhanUnlocked,
  isFreeHeroUnlocked,
  capCampaignMeta,
  buildCampaignWaves,
  initCampaignWorld,
  getUnlockedCampaignArcana,
  getUnlockedCampaignRewards,
} from './game/dastan.js';
import { canShowRewardedAd, isAdsEnabled, AD_CAPS } from './core/ads.js';
import {
  createRunContext,
  commitRunResult,
  canActivateSpecial,
  canApplyRunStart,
  canRefreshHomeAfterRunEnd,
  canShowRunResult,
  applyPauseOnHide,
  buildDailyOptions,
  parseChallengeParams,
  buildChallengeUrl,
  buildImprovementHint,
} from './game/run-commit.js';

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
  'evolutions.json',
  'unions.json',
  'drops.json',
  'chests.json',
  'heroes/gordafarid.json',
  'heroes/siavash.json',
  'heroes/zal.json',
  'heroes/arash.json',
  'heroes/kaveh.json',
  'weapons/firebrand.json',
  'weapons/kamand.json',
  'weapons/kaveh_axe.json',
  'weapons/wind_whip.json',
  'enemies/div_forest.json',
  'enemies/spider_black.json',
  'bosses/kolah_khod.json',
  'bosses/arzhang_div.json',
  'stages/damavand.json',
  'stages/mazandaran.json',
  'stages/desert.json',
  'stages/glacier.json',
  'stages/damavand_peak.json',
  'heroes/esfandiyar.json',
  'heroes/tahmineh.json',
  'heroes/bijan.json',
  'heroes/faramarz.json',
  'heroes/bahram.json',
  'weapons/mirror_shield.json',
  'weapons/whirlpool.json',
  'weapons/twin_javelins.json',
  'weapons/moon_ring.json',
  'weapons/damavand_rain.json',
  'weapons/war_drum.json',
  'enemies/mirage_div.json',
  'enemies/camel_div.json',
  'enemies/ice_div.json',
  'enemies/stone_thrower.json',
  'enemies/snake_mage.json',
  'enemies/chain_guard.json',
  'bosses/ifrit_mirage.json',
  'bosses/desert_dragon.json',
  'bosses/avalanche_maker.json',
  'bosses/div_sepid_reborn.json',
  'bosses/arnavaz_guard.json',
  'bosses/zahhak.json',
  'achievements.json',
  'arcana.json',
  'verses.json',
  'music.json',
  'landmarks.json',
  'dastan.json',
];

const HERO_KEY = 'divkosh.heroId';
const STAGE_KEY = 'divkosh.stageId';
const HERO_ORDER = ['rostam', 'sohrab', 'gordafarid', 'siavash', 'zal', 'arash', 'kaveh', 'esfandiyar', 'tahmineh', 'bijan', 'faramarz', 'bahram'];
const STAGE_ORDER = ['damavand', 'mazandaran', 'desert', 'glacier', 'damavand_peak'];

/** Selected hero id from localStorage ('divkosh.heroId'); defaults to rostam. */
function loadHeroId() {
  try {
    const id = localStorage.getItem(HERO_KEY);
    return HERO_ORDER.includes(id) ? id : 'rostam';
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

function loadStageId() {
  try {
    const id = localStorage.getItem(STAGE_KEY);
    return STAGE_ORDER.includes(id) ? id : 'damavand';
  } catch {
    return 'damavand';
  }
}

function saveStageId(id) {
  try {
    localStorage.setItem(STAGE_KEY, id);
  } catch {
    /* storage unavailable: selection lasts for this session only */
  }
}

async function loadData() {
  const data = { heroes: {}, weapons: {}, enemies: {}, bosses: {}, stages: {} };
  const loadedHeroes = {};
  await Promise.all(
    INDEX.map(async (p) => {
      const res = await fetch(`data/${p}`);
      if (!res.ok) throw new Error(`missing data/${p}`);
      const j = await res.json();
      const [dir, file] = p.replace('.json', '').split('/');
      if (dir === 'waves' || dir === 'upgrades' || dir === 'meta' || dir === 'daily' || dir === 'shop' || dir === 'evolutions' || dir === 'unions' || dir === 'drops' || dir === 'chests' || dir === 'achievements' || dir === 'arcana' || dir === 'verses' || dir === 'music' || dir === 'landmarks' || dir === 'dastan') data[dir] = j;
      else if (dir === 'heroes') loadedHeroes[file] = j;
      else data[dir][file] = j;
    })
  );
  // Keep hero picker strictly ordered.
  for (const id of HERO_ORDER) if (loadedHeroes[id]) data.heroes[id] = loadedHeroes[id];
  for (const [id, def] of Object.entries(loadedHeroes)) if (!data.heroes[id]) data.heroes[id] = def;
  return data;
}

async function main(data) {
  const save = loadSave();
  const tg = await initTelegram();
  const tgAvailable = Boolean(tg?.available);
  let pendingChallenge = parseChallengeParams(window.location?.search || '');
  let runSeq = 0;
  let activeRun = null;
  let lastEndedRunId = null;

  const canvas = document.getElementById('game');
  const postfxCanvas = document.getElementById('postfx');
  const renderer = createRenderer(canvas);
  const postfx = createPostFX(postfxCanvas);
  const motionMq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  postfx.setEnabled(save.postfx !== false);
  const camera = createCamera(0, 0);
  const pointer = createPointer(canvas);
  const keys = keyboard();
  let audioOn = save.sound;
  let resultTimer = null;
  let seenSwings = new WeakSet();
  let seenArrows = new WeakSet();
  let chargingBosses = new WeakSet();
  let consecutiveLoopErrors = 0;

  const logCtx = () => {
    const st = activeRun?.world?.stage?.id || stageId || 'unknown';
    const kh = activeRun?.world?.campaign?.khanId || '';
    return kh ? `${st}/${kh}` : st;
  };
  window.addEventListener('error', (ev) => {
    console.error('[divkosh] window error', logCtx(), ev?.message || ev);
  });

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

  const backdropWrap = document.getElementById('stage-backdrop');
  const backdropImg = document.getElementById('stage-backdrop-img');

  function clearStageBackdrop(runObj = null) {
    if (runObj?.world) runObj.world._hasStageBackdrop = false;
    if (backdropWrap) backdropWrap.hidden = true;
    if (backdropImg) {
      backdropImg.hidden = true;
      backdropImg.style.transform = 'translate3d(0, 0, 0)';
      backdropImg.onload = null;
      backdropImg.onerror = null;
      backdropImg.removeAttribute?.('src');
    }
  }

  function applyStageBackdrop(runObj, stageIdToLoad) {
    clearStageBackdrop(runObj);
    if (!backdropWrap || !backdropImg || !stageIdToLoad) return;
    const src = resolveArtSrc({ kind: 'stages', id: stageIdToLoad });
    if (!src) return;
    backdropImg.onload = () => {
      if (activeRun !== runObj || runObj.abandoned) return;
      backdropImg.hidden = false;
      backdropWrap.hidden = false;
      if (runObj.world) runObj.world._hasStageBackdrop = true;
    };
    backdropImg.onerror = () => {
      if (activeRun === runObj) clearStageBackdrop(runObj);
    };
    backdropImg.src = src;
  }

  function abandonActiveRun({ hidePostfx = false, returnToMenu = false } = {}) {
    clearResultTimer();
    const run = activeRun;
    activeRun = null;
    if (run) {
      const hasProgress =
        !run.ended &&
        !run.abandoned &&
        run.world &&
        ((Number(run.world.coins) || 0) > 0 ||
          (Number(run.world.kills) || 0) > 0 ||
          (Number(run.world.score) || 0) > 0);
      run.paused = false;
      run.levelingUp = false;
      run.chestOpen = false;
      run.arcanaOpen = false;
      run.verseOpen = false;
      run.pauseAfterLevelUp = false;
      run.loop?.stop?.();
      run.loop = null;
      if (returnToMenu && hasProgress) {
        run.world.won = false;
        const summary = commitRunResult(save, run, data);
        if (summary) {
          lastEndedRunId = run.id;
          const token = run.token;
          run.token = null;
          if (tgAvailable && token) {
            tg.runEnd({
              token,
              seconds: Math.floor(run.world.time),
              kills: run.world.kills,
              bossKills: run.world.bossKills,
              score: summary.score,
              mode: run.mode,
            })
              .then((res) => {
                if (
                  res?.ok &&
                  Number.isFinite(res.coins) &&
                  canRefreshHomeAfterRunEnd(
                    { activeRun, lastEndedRunId, currentScreen: nav.current() },
                    run
                  )
                ) {
                  ui.renderHome();
                }
              })
              .catch(() => {});
          }
        }
      } else if (!run.ended) {
        run.abandoned = true;
      }
    }
    clearStageBackdrop(run);
    pointer.reset?.();
    keys.clear();
    ui.cancelChoose?.();
    ui.cancelChest?.();
    ui.cancelArcana?.();
    cancelVerseCard();
    hideBossBanner();
    ui.showPause?.(false);
    ui.showBossWarning?.('', false);
    if (hidePostfx && postfxCanvas) postfxCanvas.hidden = true;
    sfx.setInGame?.(false);
    sfx.setPaused?.(false);
    music.setDucked(false);
    if (returnToMenu) music.setState('menu');
  }

  function handleVisibilityOrBlur() {
    pointer.reset?.();
    keys.clear();
    const run = activeRun;
    if (!run || nav.current() !== 'game') return;
    const outcome = applyPauseOnHide(run);
    if (outcome.action === 'none') return;
    run.loop?.pause?.();
    sfx.setPaused?.(true);
    if (outcome.action === 'pause-modal') {
      ui.showPause?.(true);
    }
  }

  function togglePause(force) {
    const run = activeRun;
    if (force === false) {
      if (!run || (!run.paused && !run.loop)) {
        ui.showPause?.(false);
        return;
      }
      run.paused = false;
      run.pauseAfterLevelUp = false;
      ui.showPause?.(false);
      if (run.loop && !run.levelingUp && !run.chestOpen && !run.arcanaOpen && !run.ended && !run.abandoned && run.world && !run.world.over) {
        sfx.setPaused?.(false);
        run.loop.resume();
      }
      return;
    }
    if (
      !run ||
      run.abandoned ||
      run.ended ||
      !run.world ||
      run.world.over ||
      run.levelingUp ||
      run.chestOpen ||
      run.arcanaOpen ||
      (!run.loop && !run.verseOpen) ||
      nav.current() !== 'game'
    ) {
      return;
    }
    const modal = document.getElementById('modal-levelup');
    const chestModal = document.getElementById('modal-chest');
    const arcanaModal = document.getElementById('modal-arcana');
    if (
      modal?.classList.contains('active') ||
      (chestModal && !chestModal.hidden) ||
      (arcanaModal && !arcanaModal.hidden)
    ) {
      return;
    }
    run.paused = typeof force === 'boolean' ? force : !run.paused;
    if (run.paused) {
      run.loop?.pause?.();
      pointer.reset?.();
      keys.clear();
      sfx.setPaused?.(true);
      const activeArcana = (run.world.arcana || [])
        .map((id) => data.arcana?.find((a) => a.id === id))
        .filter(Boolean);
      ui.showPause?.(true, activeArcana);
    } else {
      run.pauseAfterLevelUp = false;
      ui.showPause?.(false);
      sfx.setPaused?.(false);
      run.loop?.resume?.();
    }
  }

  initAudio();
  sfx.setMuted?.(!audioOn);
  sfx.setVolume?.(save.settings?.sfxVolume ?? 0.9);
  sfx.setAmbientEnabled?.(!(Array.isArray(data.music?.available) && data.music.available.length > 0));
  sfx.setInGame?.(false);
  sfx.setPaused?.(false);
  const music = createMusicEngine({
    available: data.music?.available || [],
    extraBattlePath: data.music?.extraTracks?.[0]?.path || null,
    battleTrack: save.settings?.battleTrack === 'extra' ? 'extra' : 'default',
    enabled: save.settings?.music !== false,
    volume: save.settings?.musicVolume ?? MUSIC_CONFIG.defaultVolume,
  });
  const voices = createVoiceEngine({ music });
  const unlockMusicOnGesture = () => {
    music.unlock();
    if (!document.hidden && nav.current() === 'home' && !activeRun) {
      music.setState('menu');
    }
  };
  document.addEventListener('pointerdown', unlockMusicOnGesture, { passive: true });
  document.addEventListener('keydown', unlockMusicOnGesture, { passive: true });
  let heroId = loadHeroId();
  let stageId = loadStageId();
  const isUnlocked = (id) => checkHeroUnlocked(save, id, data);
  const isStageOpen = (id) => checkStageUnlocked(save, id, data);
  if (!isUnlocked(heroId)) heroId = 'rostam';
  if (!isStageOpen(stageId)) stageId = 'damavand';
  const heroDef = () => data.heroes[heroId] || data.heroes.rostam;

  // Screen routing that also honours the phone/browser Back button.
  const nav = createNav({
    onScreen: (name) => {
      ui.show(name);
      if (name === 'home') {
        abandonActiveRun({ hidePostfx: true, returnToMenu: true });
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
    getStageId: () => stageId,
    isStageUnlocked: isStageOpen,
    onSelectStage: (id) => {
      if (!isStageOpen(id)) return;
      stageId = id;
      saveStageId(id);
      ui.renderHome();
    },
    getModifiers: () => save.modifiers || emptyModifiers(),
    onChangeModifiers: (next) => {
      save.modifiers = normalizeModifiers(next);
      writeSave(save);
      ui.renderHome();
    },
    onSelectHero: (id) => {
      if (!isUnlocked(id)) return;
      pendingChallenge = { mode: null, seed: null, hero: null };
      heroId = id;
      saveHeroId(id);
      if (id === 'rostam') {
        voices.play('hero_select_rostam', data.verses, {
          enabled: save.sound && save.settings?.voiceStingers !== false,
          volume: save.settings?.sfxVolume ?? 0.9,
        });
      }
      ui.renderHome();
    },
    onPlay: startRun,
    onStartCampaign: (storyId, khanIndex, freeHeroId = null) => startRun('campaign', { storyId, khanIndex, freeHeroId }),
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
      abandonActiveRun({ hidePostfx: true, returnToMenu: true });
      nav.home();
    },
    onSoundToggle: (on) => {
      audioOn = on;
      sfx.setMuted?.(!on);
    },
    onSfxVolume: (vol) => {
      sfx.setVolume?.(vol);
    },
    onMusicToggle: (on) => {
      music.setEnabled(on);
    },
    onMusicVolume: (vol) => {
      music.setVolume(vol);
    },
    onBattleTrackChange: (mode) => {
      music.setBattleTrack(mode);
    },
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      music.suspend();
      handleVisibilityOrBlur();
    } else {
      music.resume();
    }
  });
  window.addEventListener('blur', handleVisibilityOrBlur);
  window.addEventListener('keydown', (e) => {
    if (e.repeat) return;
    if (e.code === 'KeyP' || e.code === 'Escape') {
      const run = activeRun;
      const modal = document.getElementById('modal-levelup');
      const chestModal = document.getElementById('modal-chest');
      const arcanaModal = document.getElementById('modal-arcana');
      if (
        modal?.classList.contains('active') ||
        (chestModal && !chestModal.hidden) ||
        (arcanaModal && !arcanaModal.hidden) ||
        run?.levelingUp ||
        run?.chestOpen ||
        run?.arcanaOpen
      ) {
        return;
      }
      if (!run || run.abandoned || run.ended || !run.world || run.world.over || nav.current() !== 'game') return;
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
    if (pendingChallenge.mode === 'daily') {
      dailyBtn.setAttribute?.('data-challenge', 'daily');
      dailyBtn.focus?.();
    }
  }

  function fmtDaily(n) {
    return Number(n).toLocaleString('fa-IR', { maximumFractionDigits: 1 });
  }
  function heroNameOf(id) {
    return data.heroes[id]?.name || 'رستم';
  }

  function input() {
    // Pure thumbstick vector mode (never pass CSS screen x/y into world simulation).
    return { mode: 'vector', active: pointer.active, vx: pointer.vx, vy: pointer.vy, keys };
  }


  let lastCampaignReq = null;

  function startRun(mode = 'normal', campOpts = null) {
    const runMode = mode === 'campaign' ? 'campaign' : mode === 'daily' ? 'daily' : mode === 'weekly' ? 'weekly' : 'normal';
    abandonActiveRun();
    seenSwings = new WeakSet();
    seenArrows = new WeakSet();
    chargingBosses = new WeakSet();
    sfx.setInGame?.(true);
    sfx.setPaused?.(false);
    const campReq = runMode === 'campaign' ? (campOpts || lastCampaignReq || { storyId: 'haft_khan', khanIndex: 0 }) : null;
    if (campReq) lastCampaignReq = { ...campReq };
    const campStory = campReq ? getStory(data.dastan, campReq.storyId) : null;
    const campKhan = campStory ? getKhan(data.dastan, campStory.id, campReq.khanIndex || 0) : null;
    const cfg = runMode === 'daily' ? dailyOfToday() : null;
    const weeklyCfg = runMode === 'weekly' ? getWeeklyChallenge() : null;
    // Daily challenge and invite URLs may loan a hero temporarily without permanently unlocking it.
    const dailyHero = cfg && data.heroes[cfg.hero] ? data.heroes[cfg.hero] : null;
    const weeklyHero = weeklyCfg && data.heroes[weeklyCfg.hero] ? data.heroes[weeklyCfg.hero] : null;
    const campHeroId = campStory
      ? (campReq?.freeHeroId && isFreeHeroUnlocked(save, data.dastan, campStory.id) && data.heroes[campReq.freeHeroId]
          ? campReq.freeHeroId
          : campStory.hero)
      : null;
    const campHero = campHeroId && data.heroes[campHeroId] ? data.heroes[campHeroId] : null;
    const challengeHero =
      pendingChallenge.hero && data.heroes[pendingChallenge.hero]
        ? data.heroes[pendingChallenge.hero]
        : null;
    const hero = (runMode === 'campaign' ? campHero : runMode === 'weekly' ? weeklyHero : runMode === 'daily' ? challengeHero || dailyHero : challengeHero) || heroDef();
    const runSeed =
      weeklyCfg
        ? weeklyCfg.seed
        : pendingChallenge.seed !== null
          ? pendingChallenge.seed
          : cfg
            ? cfg.seed
            : Date.now() >>> 0;
    const runOpts =
      runMode === 'daily'
        ? buildDailyOptions()
        : runMode === 'campaign'
          ? {
              meta: capCampaignMeta(save.meta),
              goldenHands: save.goldenHands,
              rerolls: save.rerolls,
              secondWeapon: Boolean(save.meta.second_weapon),
            }
          : {
              meta: save.meta,
              goldenHands: save.goldenHands,
              rerolls: save.rerolls,
              secondWeapon: Boolean(save.meta.second_weapon),
            };
    const selectedStage =
      runMode === 'campaign'
        ? data.stages?.[campStory?.stage || 'mazandaran'] || data.stages?.mazandaran || null
        : runMode === 'weekly'
          ? data.stages?.[weeklyCfg.stage] || data.stages?.damavand || null
          : runMode === 'daily'
            ? data.stages?.damavand || null
            : data.stages?.[stageId] || data.stages?.damavand || null;
    const chosenDiff =
      runMode === 'campaign'
        ? 1
        : runMode === 'weekly'
          ? weeklyCfg.difficulty
          : runMode === 'daily'
            ? 1
            : isDifficultyUnlocked(save, selectedStage?.id || 'damavand', save.selectedDifficulty || 1)
              ? Math.max(1, Math.min(5, Math.floor(Number(save.selectedDifficulty) || 1)))
              : 1;
    const runWaves =
      runMode === 'campaign' && campKhan
        ? buildCampaignWaves(campKhan)
        : selectedStage && Array.isArray(selectedStage.minutes)
          ? selectedStage
          : data.waves;
    const w = createWorld({
      hero,
      waves: runWaves,
      upgrades: data.upgrades,
      meta: runOpts.meta,
      weapons: data.weapons,
      goldenHands: runOpts.goldenHands,
      rerolls: runOpts.rerolls,
      seed: runSeed,
      stage: selectedStage,
      arcanaEnabled: runMode === 'campaign' ? true : runMode === 'weekly' ? weeklyCfg.rule.id !== 'no_arcana' : runMode !== 'daily',
      modifiers: runMode === 'daily' || runMode === 'campaign' ? emptyModifiers() : save.modifiers,
      relics: runMode === 'daily' || runMode === 'campaign' ? 0 : (save.relics?.[hero.id] || 0),
      difficulty: chosenDiff,
      feather: runMode === 'daily' || runMode === 'campaign' ? null : (save.feathers?.[hero.id] || null),
      settings: save.settings,
      worldRelics: runMode === 'daily' ? [] : (save.worldRelics || []),
      unlockedCampaignArcana: getUnlockedCampaignArcana(save),
      campaignRelics: runMode === 'daily' ? [] : getUnlockedCampaignRewards(save),
    });
    w._saveRef = save;
    if (runMode === 'campaign' && campStory && campKhan) {
      initCampaignWorld(w, campStory, campKhan, data);
    } else if (runMode !== 'daily' && data.landmarks) {
      spawnLandmarks(w, selectedStage?.id || 'damavand', data, save, w.rng);
    }
    if (weeklyCfg) {
      w.weeklyRule = weeklyCfg.rule.id;
      if (weeklyCfg.rule.id === 'fast_foes') w.modifiers.hyper = true;
    }
    if (runMode !== 'daily' && (Number(save.bonusChests) || 0) > 0) {
      save.bonusChests = Math.max(0, Math.floor(Number(save.bonusChests) || 0) - 1);
      writeSave(save);
      w.pendingChests = (Number(w.pendingChests) || 0) + 1;
      (w.pendingChestQueue ||= []).push({ minCount: 1 });
    }
    const run = createRunContext({ id: ++runSeq, mode: runMode, dailyCfg: cfg, world: w });
    run.seed = runSeed;
    run.heroId = hero.id;
    run.weeklyCfg = weeklyCfg;
    run.adUses = {};
    activeRun = run;

    if (tgAvailable) {
      tg.runStart({ mode: runMode, heroId: hero.id })
        .then((res) => {
          if (!canApplyRunStart(activeRun, run)) return;
          if (res?.token) run.token = res.token;
        })
        .catch(() => {
          if (canApplyRunStart(activeRun, run)) run.token = null;
        });
    }
    const mods = heroMods(w, data);
    w.hero.baseMaxHp = hero.maxHp;
    w.hero.maxHp = Math.round(hero.maxHp * mods.maxHp);
    w.hero.hp = w.hero.maxHp;
    addWeapon(w, hero.startWeapon, data.weapons?.[hero.startWeapon] || null);
    if (runOpts.secondWeapon) {
      const extraWeaponId = hero.startWeapon === 'bow' ? 'dagger' : 'bow';
      addWeapon(w, extraWeaponId, data.weapons?.[extraWeaponId] || null);
    }
    if (cfg) applyDaily(w, cfg);
    camera.x = w.hero.x;
    camera.y = w.hero.y;
    camera.zoom = 1;
    camera.targetZoom = 1;
    nav.go('game');
    renderer.resize();
    syncPostfxSize();
    if (postfxCanvas) postfxCanvas.hidden = true;
    // Load only the current stage's backdrop lazily (never blocks run start).
    applyStageBackdrop(run, selectedStage?.id || '');
    // Render one clean static frame beneath any pre-run Shahnameh verse card.
    renderer.draw(w, 1, camera, pointer);
    ui.renderHud(w);

    const startCombatLoop = () => {
      if (activeRun !== run || run.abandoned || run.ended) return;
      run.resumeCombat = startCombatLoop;
      run.verseOpen = false;
      music.setDucked(false);
      pointer.reset?.();
      keys.clear();
      consecutiveLoopErrors = 0;
      run.loop = startLoop({
      onError(err, phase) {
        consecutiveLoopErrors++;
        console.error('[divkosh] loop error', phase, logCtx(), err);
        if (consecutiveLoopErrors >= 3 && postfx.active) {
          postfx.setEnabled(false);
          if (postfxCanvas) postfxCanvas.hidden = true;
        }
      },
      update(dt) {
        if (activeRun !== run || run.abandoned || run.ended || !run.world || run.world.over) return;
        run.world.viewDiag = Math.hypot(canvas.clientWidth || 360, canvas.clientHeight || 640);
        stepWorld(run.world, dt, data, input());
        updateCamera(camera, run.world.hero, dt, { maxSpeed: run.world.hero.speed });
        const bossAlive = run.world.enemies.some((e) => e.boss);
        const eventActive = Boolean(
          Array.isArray(run.world.activeWarnings) && run.world.activeWarnings.length > 0
        ) || (run.world.time - (run._ringIntensityUntil ?? -999) < 0);
        const waveCfg = run.world.waves?.minutes?.[run.world.waveIdx || 0];
        const breatherNow = Boolean(waveCfg && Number(waveCfg.minEnemies) <= 45 && run.world.time >= 235 && run.world.time < 295);
        const mix = musicMix({
          elapsedSec: run.world.time,
          enemiesAlive: run.world.enemies.length,
          bossActive: bossAlive,
          screen: bossAlive ? 'boss' : 'battle',
          prevIntensity: Boolean(run._musicIntensity),
          eventIntensity: eventActive,
          breather: breatherNow,
        });
        run._musicIntensity = mix.intensityActive;
        music.setState(bossAlive ? 'boss' : 'battle');
        music.updateMix(mix);
        if (
          !run.levelingUp &&
          !run.chestOpen &&
          !run.arcanaOpen &&
          (run.world.pendingLevelUps > 0 || run.world.pendingChests > 0 || run.world.pendingArcana > 0) &&
          !run.world.over
        ) {
          run.arcanaOpen = run.world.pendingArcana > 0;
          run.levelingUp = !run.arcanaOpen && run.world.pendingLevelUps > 0;
          run.chestOpen = !run.arcanaOpen && !run.levelingUp && run.world.pendingChests > 0;
          pointer.reset?.();
          keys.clear();
          run.loop?.pause?.();
          sfx.setPaused?.(true);
          (async () => {
            try {
              while (
                activeRun === run &&
                !run.abandoned &&
                !run.ended &&
                run.world &&
                !run.world.over &&
                (run.world.pendingLevelUps > 0 || run.world.pendingChests > 0 || run.world.pendingArcana > 0)
              ) {
                if (run.world.pendingArcana > 0) {
                  run.arcanaOpen = true;
                  run.levelingUp = false;
                  run.chestOpen = false;
                  const arcCards = rollArcanaChoices(run.world, data, arcanaChoiceCount(run.world));
                  if (!arcCards.length || typeof ui.chooseArcana !== 'function') {
                    run.world.pendingArcana = 0;
                    continue;
                  }
                  if (audioOn) sfx.evolution?.();
                  const picked = await ui.chooseArcana(arcCards);
                  if (activeRun !== run || run.abandoned || run.ended || !run.world || run.world.over) break;
                  if (!picked) break;
                  applyArcana(run.world, picked.id);
                  ui.renderHud(run.world);
                } else if (run.world.pendingLevelUps > 0) {
                  run.arcanaOpen = false;
                  run.levelingUp = true;
                  run.chestOpen = false;
                  if (audioOn) sfx.levelup();
                  const currentChoices = rollChoices(run.world, data);
                  const adRrLeft = Math.max(0, AD_CAPS.reroll - (Number(run.adUses?.reroll) || 0));
                  const choice = await ui.choose(currentChoices, {
                    rerolls: (run.world.runRerolls || 0) + (run.world.rerolls || 0),
                    adRerollsLeft: isAdsEnabled(save) ? adRrLeft : 0,
                    skips: run.world.skips || 0,
                    banishes: run.world.banishes || 0,
                    queued: Math.max(0, run.world.pendingLevelUps - 1),
                    onReroll: (shown) => {
                      if (activeRun !== run || run.abandoned || run.ended) return null;
                      const prevPack = run.world.rerolls;
                      const next = rerollChoices(run.world, data, shown);
                      if (!next) return null;
                      if (run.world.rerolls !== prevPack) {
                        save.rerolls = run.world.rerolls;
                        writeSave(save);
                      }
                      return { choices: next, rerolls: (run.world.runRerolls || 0) + (run.world.rerolls || 0) };
                    },
                    onAdReroll: isAdsEnabled(save)
                      ? async (shown) => {
                          if (!canShowRewardedAd('reroll', { save, run })) return null;
                          const adRes = await ui.showAdWithUi?.('reroll', { save, run });
                          if (!adRes?.rewarded || activeRun !== run || run.abandoned || run.ended) return null;
                          run.world.runRerolls = (run.world.runRerolls || 0) + 1;
                          const next = rerollChoices(run.world, data, shown);
                          const rem = Math.max(0, AD_CAPS.reroll - (Number(run.adUses?.reroll) || 0));
                          return next ? { choices: next, adRerollsLeft: rem } : null;
                        }
                      : null,
                  });
                  if (activeRun !== run || run.abandoned || run.ended || !run.world || run.world.over) break;
                  if (!choice) break;
                  if (choice.action === 'skip') skipChoice(run.world);
                  else if (choice.action === 'banish') banishChoice(run.world, choice.choice);
                  else applyChoice(run.world, choice, data);
                  ui.renderHud(run.world);
                } else if (run.world.pendingChests > 0) {
                  run.arcanaOpen = false;
                  run.levelingUp = false;
                  run.chestOpen = true;
                  const metaEntry = run.world.pendingChestQueue?.[0] || {};
                  const reward = rollChestReward(run.world, data, { minCount: metaEntry.minCount || 0 });
                  const canSkipChest = (Number(save.chestsSeen) || 0) >= 5;
                  save.chestsSeen = Math.min(100000, Math.floor(Number(save.chestsSeen) || 0) + 1);
                  writeSave(save);
                  if (audioOn) sfx.chestOpen?.(reward.count);
                  await ui.showChest?.(reward, { reducedMotion: Boolean(motionMq?.matches), canSkip: canSkipChest });
                  if (activeRun !== run || run.abandoned || run.ended || !run.world || run.world.over) break;
                  applyChestReward(run.world, reward, data);
                  ui.renderHud(run.world);
                }
              }
            } finally {
              pointer.reset?.();
              keys.clear();
              run.arcanaOpen = false;
              run.levelingUp = false;
              run.chestOpen = false;
              if (activeRun === run && !run.abandoned && !run.ended && run.world && !run.world.over) {
                if (run.pauseAfterLevelUp || run.paused) {
                  run.pauseAfterLevelUp = false;
                  run.paused = true;
                  run.loop?.pause?.();
                  sfx.setPaused?.(true);
                  const activeArcana = (run.world.arcana || [])
                    .map((id) => data.arcana?.find((a) => a.id === id))
                    .filter(Boolean);
                  ui.showPause?.(true, activeArcana);
                } else if (run.loop) {
                  sfx.setPaused?.(false);
                  run.loop.resume();
                }
              }
            }
          })();
        }
        // Subtle audio triggers for newly spawned mace swings and player arrows.
        if (audioOn) {
          for (const sw of run.world.swings || []) {
            if (!seenSwings.has(sw)) {
              seenSwings.add(sw);
              sfx.mace?.();
            }
          }
          for (const b of run.world.bullets || []) {
            if (!b.hostile && b.shape === 'arrow' && !seenArrows.has(b)) {
              seenArrows.add(b);
              sfx.bow?.();
            }
          }
        }
        for (const e of run.world.enemies) {
          if (e.boss && e.charge?.state === 'charge') {
            if (!chargingBosses.has(e)) {
              chargingBosses.add(e);
              shockAtWorld(e.x, e.y, 0.4);
            }
          } else if (e.boss) {
            chargingBosses.delete(e);
          }
        }
        // Kill milestones: 100 / 500 / 1000 / 5000
        run.world.milestonesSeen ||= new Set();
        for (const ms of [100, 500, 1000, 5000]) {
          if (run.world.kills >= ms && !run.world.milestonesSeen.has(ms)) {
            run.world.milestonesSeen.add(ms);
            ui.showMilestone?.(`${ms.toLocaleString('fa-IR')} کشته!`);
            if (audioOn) sfx.milestone?.();
          }
        }
        // Subtle danger heartbeat below 30% HP
        if (audioOn && save.settings?.lowHpFx !== false && run.world.hero.hp > 0 && run.world.hero.hp / Math.max(1, run.world.hero.maxHp) < 0.3) {
          sfx.heartbeat?.();
        }
        for (const ev of run.world.events) {
          if (ev.type === 'bossWarning') {
            ui.showBossWarning?.(ev.name, true);
            const bossId = run.world.bossWarning?.id;
            const bossVerse = selectBossVerse(bossId, data.verses, save.settings);
            if (bossVerse) showBossBanner(bossVerse, { title: ev.name, bossId, durationMs: 2500 });
            if (bossId === 'div_sepid') {
              voices.play('boss_div_sepid', data.verses, {
                enabled: save.sound && save.settings?.voiceStingers !== false,
                volume: save.settings?.sfxVolume ?? 0.9,
              });
            }
            if (audioOn) sfx.bossWarn?.();
          } else if (ev.type === 'ringWarning' || ev.type === 'swarmWarning') {
            run._ringIntensityUntil = run.world.time + 18;
            ui.showBossWarning?.(ev.type === 'ringWarning' ? 'حلقه‌ی محاصره‌ی دیوها!' : 'موج خطی دیوها!', true);
            if (audioOn) sfx.bossWarn?.();
          } else if (ev.type === 'ringSpawn' || ev.type === 'swarmSpawn') {
            run._ringIntensityUntil = run.world.time + 16;
            ui.showBossWarning?.('', false);
            shockAtWorld(run.world.hero.x, run.world.hero.y, 0.5);
          } else if (ev.type === 'bossEnrage') {
            ui.showBossWarning?.(`${ev.name || 'باس'} به خشم آمد!`, true);
            if (audioOn) sfx.boss?.();
          } else if (ev.type === 'bossSpawn') {
            ui.showBossWarning?.('', false);
            const boss = run.world.enemies.find((e) => e.boss && e.def?.name === ev.name);
            shockAtWorld(boss ? boss.x : run.world.hero.x, boss ? boss.y : run.world.hero.y, 0.7);
            if (audioOn) {
              sfx.boss();
              sfx.bossRoar?.();
            }
          } else if (ev.type === 'bossKill') {
            if (save.settings?.screenShake !== false) run.world.shake = Math.max(run.world.shake || 0, 0.9);
            shockAtWorld(ev.x ?? run.world.hero.x, ev.y ?? run.world.hero.y, 0.9);
          } else if (ev.type === 'minibossSpawn') {
            shockAtWorld(ev.x ?? run.world.hero.x, ev.y ?? run.world.hero.y, 0.45);
          } else if (ev.type === 'revive') {
            shockAtWorld(run.world.hero.x, run.world.hero.y, 0.8);
            if (audioOn) sfx.revive?.();
          } else if (ev.type === 'finisher') {
            if (ev.boss) shockAtWorld(ev.x ?? run.world.hero.x, ev.y ?? run.world.hero.y, 0.9);
            if (audioOn) sfx.finisher?.(Boolean(ev.boss));
          } else if (ev.type === 'evolution') {
            if (save.settings?.screenShake !== false) {
              run.world.shake = Math.max(run.world.shake || 0, 0.25);
              shockAtWorld(run.world.hero.x, run.world.hero.y, 0.6);
            }
            if (audioOn) sfx.evolution?.();
          } else if (ev.type === 'campaignBossSpawn') {
            ui.showBossWarning?.(`${ev.name} پدیدار شد!`, true);
            if (audioOn) {
              sfx.boss?.();
              sfx.bossRoar?.();
            }
          } else if (ev.type === 'rakhshDown') {
            ui.showMilestone?.('رخش زخمی شد و عقب کشید!');
            if (audioOn) sfx.hit?.();
          } else if (ev.type === 'companionDown') {
            ui.showMilestone?.(`${ev.name || 'همراه'} زخمی شد و عقب کشید!`);
            if (audioOn) sfx.hit?.();
          } else if (ev.type === 'zahhakChainStart') {
            ui.showBossWarning?.('ضحاک آماده زنجیرشدن است! ۲۰ ثانیه در دایره بمان', true);
            shockAtWorld(ev.x ?? run.world.hero.x, ev.y ?? run.world.hero.y, 0.7);
            if (audioOn) sfx.evolution?.();
          } else if (ev.type === 'zahhakChained') {
            ui.showBossWarning?.('', false);
            ui.showMilestone?.('ضحاک در دماوند به بند کشیده شد!');
            shockAtWorld(ev.x ?? run.world.hero.x, ev.y ?? run.world.hero.y, 0.9);
            if (audioOn) sfx.evolution?.();
          } else if (ev.type === 'arashFinalShot') {
            ui.showMilestone?.('تیر مرزگشای آرش رها شد!');
            shockAtWorld(ev.x ?? run.world.hero.x, ev.y ?? run.world.hero.y, 0.9);
            if (audioOn) sfx.evolution?.();
          } else if (ev.type === 'arashFinisher') {
            shockAtWorld(ev.x ?? run.world.hero.x, ev.y ?? run.world.hero.y, 0.65);
          } else if (ev.type === 'propBreak') {
            if (audioOn) sfx.propBreak?.(ev.sfx || 'clay');
          } else if (ev.type === 'hazardWarning') {
            ui.showBossWarning?.(ev.hint || `هشدار: ${ev.name}`, true);
            if (audioOn) sfx.hazardWarn?.();
          } else if (ev.type === 'hazardStart') {
            ui.showBossWarning?.(ev.name, true);
          } else if (ev.type === 'hazardEnd') {
            ui.showBossWarning?.('', false);
          } else if (ev.type === 'affixKill') {
            if (audioOn) sfx.milestone?.();
          } else if (ev.type === 'landmarkDiscovered') {
            ui.showMilestone?.(ev.hint ? `${ev.name}: ${ev.hint}` : `کشف: ${ev.name}`);
            if (audioOn) sfx.milestone?.();
          } else if (ev.type === 'shrineComplete') {
            ui.showMilestone?.('زیارتگاه سیمرغ: جان کامل + پر سیمرغ!');
            if (audioOn) sfx.heal?.();
          } else if (ev.type === 'springFound') {
            ui.showMilestone?.('چشمه‌ی آب حیات: ۱ احیای رایگان!');
            if (audioOn) sfx.revive?.();
          } else if (ev.type === 'chestGuardian') {
            ui.showMilestone?.('نگهبانان صندوق گنج پدیدار شدند!');
            if (audioOn) sfx.bossWarn?.();
          } else if (ev.type === 'steleFound' || ev.type === 'relicFound') {
            const isRelic = ev.type === 'relicFound';
            if (isRelic && ev.relicId) {
              if (!Array.isArray(save.worldRelics)) save.worldRelics = [];
              if (!save.worldRelics.includes(ev.relicId)) save.worldRelics = [...save.worldRelics, ev.relicId];
              if (!run.world.worldRelics.includes(ev.relicId)) run.world.worldRelics.push(ev.relicId);
              writeSave(save);
            } else if (ev.stageId !== undefined && Number.isFinite(ev.verseIdx)) {
              save.foundVerses = save.foundVerses && typeof save.foundVerses === 'object' ? save.foundVerses : {};
              const cur = new Set(Array.isArray(save.foundVerses[ev.stageId]) ? save.foundVerses[ev.stageId] : []);
              cur.add(ev.verseIdx);
              save.foundVerses[ev.stageId] = [...cur].sort((a, b) => a - b);
              writeSave(save);
            }
            const showCard = isRelic || save.settings?.verseCards !== false;
            if (showCard && Array.isArray(ev.verse) && ev.verse.length === 2) {
              run.verseOpen = true;
              pointer.reset?.();
              keys.clear();
              run.loop?.pause?.();
              sfx.setPaused?.(true);
              music.setDucked(true);
              showVerseCard({
                kind: isRelic ? 'relic' : 'stele',
                id: isRelic ? ev.relicId : ev.stageId,
                title: isRelic ? `یادگار آزاد شد: ${ev.title}` : ev.title,
                verse: ev.verse,
                intro: isRelic ? ev.desc : 'این بیت در کدکس ثبت شد · +۸۰ سکه',
                onShow: () => { if (audioOn) sfx.daf?.(); },
              }).finally(() => {
                run.verseOpen = false;
                music.setDucked(false);
                if (activeRun === run && !run.abandoned && !run.ended && !run.paused && !run.levelingUp && !run.chestOpen && !run.arcanaOpen) {
                  sfx.setPaused?.(false);
                  run.loop?.resume?.();
                }
              });
            } else if (audioOn) {
              sfx.pickup('gold');
            }
          } else if (ev.type === 'fury' || ev.type === 'charge' || ev.type === 'shield' || ev.type === 'firewalk' || ev.type === 'simorghCall' || ev.type === 'borderArrow' || ev.type === 'kavehBanner' || ev.type === 'rooyinBody' || ev.type === 'moonGaze' || ev.type === 'battleLeap' || ev.type === 'doubleVolley' || ev.type === 'lionRush') {
            if (save.settings?.screenShake !== false) {
              run.world.hitstop = Math.max(run.world.hitstop || 0, 0.025);
              shockAtWorld(run.world.hero.x, run.world.hero.y, 0.55);
            }
            if (audioOn) {
              if (ev.type === 'simorghCall') sfx.heal?.();
              else sfx.fury();
            }
          } else if (audioOn) {
            if (ev.type === 'hurt') sfx.hit();
            else if (ev.type === 'kill') sfx.kill?.();
            else if (ev.type === 'dagger') sfx.dagger?.();
            else if (ev.type === 'whiz') sfx.whiz?.();
            else if (ev.type === 'wallHit') sfx.wallHit?.();
            else if (ev.type === 'shieldHit') sfx.shieldHit?.();
            else if (ev.type === 'explode') sfx.explode();
            else if (ev.type === 'magnet') sfx.magnet?.();
            else if (ev.type === 'heal') sfx.heal?.();
            else if (ev.type === 'purge') sfx.purge?.();
            else if (ev.type === 'chest') sfx.pickup('chest');
            else if (ev.type === 'gold') sfx.pickup('gold');
            else if (ev.type === 'pickup') sfx.pickup(ev.kind || 'xp');
          }
          if (ev.type === 'death' || ev.type === 'victory') {
            endRun(run);
            break;
          }
        }
      },
      render(alpha) {
        if (run.abandoned || !run.world) return;
        const clamped = Math.max(0, Math.min(1, Number.isFinite(alpha) ? alpha : 0));
        if (backdropImg && run.world._hasStageBackdrop && !motionMq?.matches) {
          const shift = clampParallax(camera.x, camera.y, { factor: 0.12, maxShift: 48 });
          backdropImg.style.transform = `translate3d(${shift.x}px, ${shift.y}px, 0)`;
        } else if (backdropImg && run.world._hasStageBackdrop) {
          backdropImg.style.transform = 'translate3d(0, 0, 0)';
        }
        renderer.draw(run.world, clamped, camera, pointer);
        if (postfx.active) {
          postfx.render(canvas, {
            time: run.world.time,
            fury: run.world.hero.fury?.active ? 1 : 0,
            bossWarn: run.world.bossWarning ? 1 : 0,
            lowHp: run.world.settings?.lowHpFx !== false && run.world.hero.hp / Math.max(1, run.world.hero.maxHp) < 0.3 ? 1 : 0,
            reducedMotion: Boolean(motionMq?.matches),
          });
        } else if (postfxCanvas) {
          postfxCanvas.hidden = true;
        }
        consecutiveLoopErrors = 0;
        ui.renderHud(run.world);
      },
    });
    };

    const verseQueue =
      runMode === 'campaign' && campKhan && Array.isArray(campKhan.startVerse)
        ? [{
            kind: 'dastan',
            id: campKhan.id,
            title: campKhan.title,
            verse: campKhan.startVerse,
            intro: campKhan.goalLabel,
            durationMs: 3500,
          }]
        : selectRunVerses({
            heroId: hero.id,
            stageId: selectedStage?.id || '',
            seenStages: save.seenStages,
            settings: save.settings,
            verses: data.verses,
            heroName: hero.name,
            stageName: selectedStage?.name || '',
          });
    music.setState('battle');
    if (verseQueue.length > 0) {
      run.verseOpen = true;
      music.setDucked(true);
      (async () => {
        try {
          for (const card of verseQueue) {
            if (activeRun !== run || run.abandoned || run.ended) return;
            if (card.kind === 'stage' && Array.isArray(save.seenStages) && !save.seenStages.includes(card.id)) {
              save.seenStages = [...save.seenStages, card.id];
              writeSave(save);
            }
            await showVerseCard({
              ...card,
              onShow: () => {
                if (audioOn) sfx.daf?.();
              },
            });
          }
        } catch {
          /* verse cards must never block starting combat */
        } finally {
          music.setDucked(false);
        }
        startCombatLoop();
      })();
    } else {
      music.setDucked(false);
      startCombatLoop();
    }
  }

  async function endRun(run) {
    if (!run || run.ended || run.abandoned || activeRun !== run) return;
    run.loop?.stop?.();
    run.loop = null;
    ui.cancelChoose?.();
    ui.cancelChest?.();
    ui.cancelArcana?.();
    cancelVerseCard();
    hideBossBanner();
    ui.showBossWarning?.('', false);

    // Optional 1x rewarded revive AFTER meta revival AND free Spring of Life are consumed.
    if (!run.world.won && (run.world.springRevives || 0) <= 0 && canShowRewardedAd('revive', { save, run })) {
      const want = await ui.showRevivePrompt?.();
      if (activeRun !== run || run.abandoned || run.ended) return;
      if (want) {
        const adRes = await ui.showAdWithUi?.('revive', { save, run });
        if (activeRun !== run || run.abandoned || run.ended) return;
        if (adRes?.rewarded) {
          const w = run.world;
          w.over = false;
          w.hero.hp = Math.max(1, Math.round(w.hero.maxHp * 0.5));
          w.hero.invuln = 2.0;
          for (const e of w.enemies) {
            if (e.dead) continue;
            const dx = e.x - w.hero.x;
            const dy = e.y - w.hero.y;
            const d = Math.hypot(dx, dy) || 1;
            if (d < 260) {
              e.kbx = (dx / d) * 260;
              e.kby = (dy / d) * 260;
            }
          }
          if (audioOn) sfx.revive?.();
          run.resumeCombat?.();
          return;
        }
      }
    }

    sfx.setInGame?.(false);
    sfx.setPaused?.(false);
    music.setDucked(false);
    music.playStinger(run.world.won ? 'victory' : 'defeat', {
      onDone: () => {
        if (!activeRun && nav.current() === 'result') music.setState('menu');
      },
    });
    voices.play(run.world.won ? 'victory' : 'defeat', data.verses, {
      enabled: save.sound && save.settings?.voiceStingers !== false,
      volume: save.settings?.sfxVolume ?? 0.9,
    });

    // Atomic synchronous commit BEFORE the 900ms result delay so Back/Home never drops data.
    const summary = commitRunResult(save, run, data);
    if (!summary) return;
    if (run.mode === 'weekly' && run.weeklyCfg) {
      applyWeeklyRun(save, run.weeklyCfg, run.world);
      writeSave(save);
    }
    activeRun = null;
    lastEndedRunId = run.id;

    const w = run.world;
    const token = run.token;
    run.token = null;
    if (tgAvailable && token) {
      tg.runEnd({
        token,
        seconds: Math.floor(w.time),
        kills: w.kills,
        bossKills: w.bossKills,
        score: summary.score,
        mode: run.mode,
      })
        .then((res) => {
          if (
            res?.ok &&
            Number.isFinite(res.coins) &&
            canRefreshHomeAfterRunEnd(
              { activeRun, lastEndedRunId, currentScreen: nav.current() },
              run
            )
          ) {
            ui.renderHome();
          }
        })
        .catch(() => {
          /* keep local result intact when offline */
        });
    }

    clearResultTimer();
    resultTimer = setTimeout(async () => {
      resultTimer = null;
      if (!canShowRunResult(run, lastEndedRunId)) return;
      run.resultShown = true;
      if (w.campaign && w.won && Array.isArray(w.campaign.endVerse) && w.campaign.endVerse.length === 2) {
        try {
          await showVerseCard({
            kind: 'dastan',
            id: w.campaign.khanId,
            title: `${w.campaign.khanTitle} (پیروزی)`,
            verse: w.campaign.endVerse,
            intro: summary.campaignOutcome?.storyCompletedNow
              ? `داستان به پایان رسید! پاداش: ${summary.campaignOutcome.rewardDesc || 'حالت آزاد باز شد.'}`
              : 'خوان با پیروزی پشت سر گذاشته شد.',
            onShow: () => { if (audioOn) sfx.daf?.(); },
          });
        } catch {
          /* never block result display */
        }
      }
      const baseUrl =
        typeof location !== 'undefined' && location.origin && location.pathname
          ? location.origin + location.pathname
          : '';
      const canDouble = canShowRewardedAd('double_coins', { save, run }) && summary.coinsEarned > 0;
      const cp = w.campaign;
      const nextIdx = cp ? cp.khanIndex + 1 : -1;
      const hasNextKhan = Boolean(cp && w.won && isKhanUnlocked(save, data.dastan, cp.storyId, nextIdx));
      ui.showResult(w, summary.coinsEarned, summary.isBest, {
        daily: summary.daily,
        score: summary.score,
        lastAttacker: w.lastAttacker,
        hint: buildImprovementHint(save, run, data),
        challengeUrl: buildChallengeUrl(baseUrl, run),
        relicAwarded: Boolean(summary.relicAwarded),
        landmarksFound: w.landmarksFound || 0,
        affixKills: w.affixKills || 0,
        propBreaks: w.propBreaks || 0,
        weaponDamage: hasWorldRelic(save, 'jam_jam') || hasWorldRelic(w, 'jam_jam') ? (w.weaponDamage || {}) : null,
        campaign: cp
          ? {
              storyId: cp.storyId,
              storyTitle: cp.storyTitle,
              khanTitle: cp.khanTitle,
              khanIndex: cp.khanIndex,
              hasNextKhan,
              storyCompletedNow: Boolean(summary.campaignOutcome?.storyCompletedNow),
              onNextKhan: hasNextKhan
                ? () => startRun('campaign', { storyId: cp.storyId, khanIndex: nextIdx, freeHeroId: lastCampaignReq?.freeHeroId || null })
                : null,
              onRepeatKhan: () => startRun('campaign', { storyId: cp.storyId, khanIndex: cp.khanIndex, freeHeroId: lastCampaignReq?.freeHeroId || null }),
              onBackDastan: () => {
                ui.setTab?.('dastan');
                nav.home();
              },
            }
          : null,
        onDoubleCoins: canDouble
          ? async () => {
              const adRes = await ui.showAdWithUi?.('double_coins', { save, run });
              if (!adRes?.rewarded) return 0;
              save.coins = (Number(save.coins) || 0) + summary.coinsEarned;
              writeSave(save);
              return summary.coinsEarned;
            }
          : null,
      });
    }, 900);
  }

  window.__game = {
    camera, // exposed for debugging/tests
    startWeekly: () => startRun('weekly'),
    startCampaign: (storyId = 'haft_khan', khanIndex = 0, freeHeroId = null) => startRun('campaign', { storyId, khanIndex, freeHeroId }),
    syncSettings: (next) => {
      if (activeRun?.world && next && typeof next === 'object') {
        activeRun.world.settings = { ...next };
        if (next.screenShake === false) {
          activeRun.world.shake = 0;
          activeRun.world.hitstop = 0;
          activeRun.world.camKickX = 0;
          activeRun.world.camKickY = 0;
        }
        if (next.damageNumbers === false && Array.isArray(activeRun.world.floaters)) {
          activeRun.world.floaters = activeRun.world.floaters.filter((f) => !f.dmg);
        }
        if (next.lowHpFx === false) {
          const dv = document.getElementById('danger-vignette');
          if (dv) dv.hidden = true;
        }
      }
    },
    activateFury: () => (canActivateSpecial(activeRun) ? activateFury(activeRun.world) : false),
    // used by the HUD special button: runs whichever special the active hero has
    activateSpecial: () => {
      if (!canActivateSpecial(activeRun)) return false;
      const w = activeRun.world;
      return w.hero.lionRush
        ? activateLionRush(w)
        : w.hero.doubleVolley
          ? activateDoubleVolley(w)
          : w.hero.battleLeap
            ? activateBattleLeap(w, data)
            : w.hero.moonGaze
              ? activateMoonGaze(w, data)
              : w.hero.rooyinBody
                ? activateRooyinBody(w, data)
                : w.hero.kavehBanner
                  ? activateKavehBanner(w)
                  : w.hero.borderArrow
                    ? activateBorderArrow(w)
                    : w.hero.simorghCall
                      ? activateSimorghCall(w, data)
                      : w.hero.firewalk
                        ? activateFirewalk(w)
                        : w.hero.whirl
                          ? activateShield(w)
                          : w.hero.charge
                            ? activateCharge(w)
                            : activateFury(w);
    },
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
