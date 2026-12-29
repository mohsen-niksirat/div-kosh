// UI: home screen, HUD, level-up modal, pause modal, result screen, meta upgrades.
// Uses DOM for menus (text-heavy) and canvas only for the game.

import { writeSave } from '../core/save.js';
import { renderRecords } from './records.js';
import { questKey, questState } from '../game/quests.js';
import { renderQuests } from './quests.js';
import { streakKey, streakClaimable, weeklyClaimable } from '../game/streak.js';
import { renderStreak } from './streak.js';
import { getDailyKey, getDailyConfig } from '../game/daily.js';
import {
  coinSvg,
  soundSvg,
  flameSvg,
  swordsSvg,
  shieldSvg,
  horseSvg,
  skullSvg,
  starSvg,
  crownSvg,
  warningSvg,
} from './icons.js';

// Persian names for weapon ids (fallback when data.weapons has no entry).
const WEAPON_NAMES = { mace: 'گرز', bow: 'کمان', dagger: 'خنجر', simorgh: 'سیمرغ', spear: 'نیزه', lanceshield: 'نیزه و سپر', firebrand: 'شعله‌ی سیاوش' };
const HERO_ORDER = ['rostam', 'sohrab', 'gordafarid', 'siavash'];
const TAB_IDS = ['play', 'meta', 'quests', 'records'];
const MAX_FURY_CHARGES = 3;

export function createUI({
  save,
  data,
  nav,
  getHeroId = () => 'rostam',
  isHeroUnlocked = () => true,
  onSelectHero,
  onPlay,
  onSoundToggle,
  onPauseToggle,
  onHome,
  renderHeroPortrait,
  tgAvailable = false,
  shop = [],
  onShopBuy = null,
  onLoadLeaderboard = null,
  postfxEnabled = true,
  onTogglePostFx = null,
}) {
  const $ = (id) => document.getElementById(id);
  const screens = {
    home: $('screen-home'),
    game: $('screen-game'),
    result: $('screen-result'),
  };
  let choiceResolve = null;
  let modalSession = 0;
  let lastMode = 'normal';
  let activeTab = 'play';
  let levelupKeyHandler = null;
  let levelupKeyupHandler = null;
  let levelupGraceTimer = null;
  let pauseKeyHandler = null;
  let prevFocusBeforeModal = null;
  let swRegistered = false;
  let waitingSw = null;
  let postfxOn = Boolean(postfxEnabled);
  let postfxSupported = typeof onTogglePostFx === 'function';
  let lastChallengeUrl = '';

  function setPostFxState(on) {
    postfxOn = Boolean(on);
    const btn = $('btn-postfx');
    if (!btn) return;
    btn.hidden = !postfxSupported;
    btn.textContent = postfxOn ? 'جلوه‌های نوری: روشن' : 'جلوه‌های نوری: خاموش';
    btn.setAttribute('aria-pressed', postfxOn ? 'true' : 'false');
  }

  function setPostFxSupported(ok) {
    postfxSupported = Boolean(ok) && typeof onTogglePostFx === 'function';
    const btn = $('btn-postfx');
    if (btn) btn.hidden = !postfxSupported;
  }

  function showSwUpdateBanner(worker) {
    const banner = $('sw-update-banner');
    const btn = $('btn-sw-update');
    if (!banner || !btn || !worker) return;
    waitingSw = worker;
    banner.hidden = false;
    btn.disabled = false;
    btn.onclick = () => {
      if (!waitingSw) return;
      btn.disabled = true;
      try {
        waitingSw.postMessage({ type: 'SKIP_WAITING' });
      } catch {
        btn.disabled = false;
      }
    };
  }

  function registerServiceWorker() {
    if (swRegistered) return;
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    if (typeof location === 'undefined') return;
    const allowed = location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1';
    if (!allowed) return;
    swRegistered = true;
    const sw = navigator.serviceWorker;
    let refreshing = false;
    let hadController = Boolean(sw.controller);
    try {
      sw.addEventListener?.('controllerchange', () => {
        if (!hadController) {
          hadController = true;
          return;
        }
        if (refreshing) return;
        refreshing = true;
        location.reload();
      });
      Promise.resolve(sw.register('./sw.js'))
        .then((reg) => {
          if (!reg) return;
          if (reg.waiting && sw.controller) {
            showSwUpdateBanner(reg.waiting);
          }
          reg.addEventListener?.('updatefound', () => {
            const newWorker = reg.installing;
            if (!newWorker) return;
            newWorker.addEventListener?.('statechange', () => {
              if (newWorker.state === 'installed' && sw.controller) {
                showSwUpdateBanner(newWorker);
              }
            });
          });
        })
        .catch(() => {
          /* offline or test server without sw.js: keep running smoothly */
        });
    } catch {
      /* ignore */
    }
  }

  function renderShop() {
    const el = $('shop-section');
    if (!el) return;
    const items = Array.isArray(shop) && shop.length ? shop : Array.isArray(data?.shop) ? data.shop : [];
    if (!tgAvailable || typeof onShopBuy !== 'function' || !items.length) {
      el.innerHTML = '<h2 class="section-title">فروشگاه ستاره</h2><p class="shop-note">فروشگاه ستاره در نسخه‌ی تلگرام فعال است.</p>';
      return;
    }
    const cards = items
      .map((item) => {
        const owned = item.id === 'golden_hands' && Boolean(save?.goldenHands);
        const desc = item.desc || '';
        const price = `${fmt(item.stars ?? 0)} ستاره`;
        return `<div class="shop-card">
          <div class="shop-info">
            <strong>${item.name || item.title || item.id}</strong>
            <span>${desc}</span>
          </div>
          <button type="button" class="btn small primary shop-buy" data-shop-id="${item.id}" ${owned ? 'disabled' : ''}>${owned ? 'فعال' : price}</button>
        </div>`;
      })
      .join('');
    el.innerHTML = `<h2 class="section-title">فروشگاه ستاره</h2><div class="shop-list">${cards}</div>`;
    el.querySelectorAll?.('[data-shop-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.disabled) return;
        const id = btn.getAttribute('data-shop-id');
        if (id) onShopBuy(id);
      });
    });
  }

  function setTab(id, { focus = false } = {}) {
    if (!TAB_IDS.includes(id)) return;
    activeTab = id;
    for (const tid of TAB_IDS) {
      const btn = $(`tab-${tid}`);
      const panel = $(`panel-${tid}`);
      const selected = tid === id;
      if (btn) {
        btn.classList?.toggle?.('active', selected);
        btn.setAttribute?.('aria-selected', selected ? 'true' : 'false');
        btn.tabIndex = selected ? 0 : -1;
        if (selected && focus) btn.focus?.();
      }
      if (panel) panel.hidden = !selected;
    }
  }

  function updateQuestsBadge(src = save) {
    const dot = $('tab-quests-dot');
    if (!dot) return;
    let claimable = false;
    try {
      const qk = questKey();
      const qState = src?.quests?.key === qk ? src.quests : questState(src, qk, data.quests);
      if (qState?.list?.some((q) => q.progress >= q.goal && !q.claimed)) claimable = true;
      if (!claimable && src?.streak) {
        const sk = streakKey();
        if (streakClaimable(src, sk) > 0 || weeklyClaimable(src, sk) > 0) claimable = true;
      }
    } catch {
      claimable = false;
    }
    dot.hidden = !claimable;
  }

  function updateDailyNote() {
    const note = $('daily-hero-note');
    if (!note || !data?.daily) return;
    try {
      const cfg = getDailyConfig(getDailyKey(), data.daily);
      const hero = data.heroes?.[cfg.hero];
      note.hidden = false;
      if (hero && !isHeroUnlocked(cfg.hero)) {
        note.textContent = `شرایط برابر · بدون ارتقای دائمی · قهرمان امروز: ${hero.name} (آزاد در چالش روزانه)`;
      } else {
        note.textContent = 'شرایط برابر · بدون ارتقای دائمی';
      }
    } catch {
      note.hidden = true;
    }
  }

  function show(name) {
    for (const [k, el] of Object.entries(screens)) el.classList.toggle('active', k === name);
  }

  function fmt(n) {
    return Number(n || 0).toLocaleString('fa-IR');
  }

  function faDigits(str) {
    return String(str).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]);
  }

  /** m:ss clock with Persian digits preserving leading zero in seconds (e.g. 7 -> ۰:۰۷). */
  function clock(t) {
    const s = Math.max(0, Math.floor(Number(t) || 0));
    const m = Math.floor(s / 60);
    const sec = String(s % 60).padStart(2, '0');
    return `${fmt(m)}:${faDigits(sec)}`;
  }

  function weaponName(id) {
    return data.weapons?.[id]?.name || WEAPON_NAMES[id] || id;
  }

  function weaponMax(id) {
    return data.weapons?.[id]?.maxLevel || 5;
  }

  /** level of a meta upgrade, clamped to its maxLevel */
  function metaLevel(u) {
    return Math.min(save.meta[u.id] || 0, u.maxLevel);
  }

  /** "۵۰٪ جان" style description of the effect at a given level */
  function metaEffect(u, lv) {
    if (u.id === 'second_weapon') return lv > 0 ? 'سلاح دوم فعال است' : 'غیرفعال';
    if (u.id.startsWith('unlock_')) return lv > 0 ? `${u.name} باز شد` : `${u.name} قفل است`;
    return `${fmt(Math.round(u.value * lv * 100))}٪ ${u.name}`;
  }

  function heroName() {
    return data.heroes?.[getHeroId()]?.name || 'رستم';
  }

  function orderedHeroes() {
    const list = Object.values(data.heroes || {}).filter((h) => h && typeof h.id === 'string');
    const rank = (id) => {
      const idx = HERO_ORDER.indexOf(id);
      return idx >= 0 ? idx : HERO_ORDER.length;
    };
    return list.sort((a, b) => rank(a.id) - rank(b.id));
  }

  function updateSoundButton() {
    const btn = $('btn-sound');
    if (!btn) return;
    btn.innerHTML = `${soundSvg(save.sound)}<span>${save.sound ? 'صدا' : 'بی‌صدا'}</span>`;
    btn.setAttribute('aria-pressed', save.sound ? 'true' : 'false');
    btn.setAttribute('aria-label', save.sound ? 'قطع صدا' : 'روشن کردن صدا');
  }

  function hideBossHud() {
    const bossHud = $('boss-hud');
    if (!bossHud) return;
    bossHud.hidden = true;
    bossHud.classList?.remove?.('enraged');
    const fill = $('boss-hud-fill');
    if (fill) fill.style.width = '0%';
    const hpText = $('boss-hud-hp-text');
    if (hpText) hpText.textContent = '';
    const bossName = $('boss-hud-name');
    if (bossName) bossName.textContent = '';
  }

  function goHome() {
    showPause(false);
    showBossWarning('', false);
    hideBossHud();
    if (onHome) {
      onHome();
    } else {
      nav?.home();
      show('home');
      renderHome();
    }
  }

  function trapFocus(e, container) {
    if (e.key !== 'Tab' || !container?.querySelectorAll) return;
    const focusables = [...container.querySelectorAll('button:not(:disabled), [href], input:not(:disabled), [tabindex]:not([tabindex="-1"])')];
    if (!focusables.length) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const active = document.activeElement;
    if (e.shiftKey && (active === first || !container.contains?.(active))) {
      e.preventDefault?.();
      last.focus?.();
    } else if (!e.shiftKey && active === last) {
      e.preventDefault?.();
      first.focus?.();
    }
  }

  function renderHome({ readOnly = false } = {}) {
    const viewSave = readOnly && save ? structuredClone(save) : save;
    const homeScreen = screens.home;
    homeScreen?.classList?.remove('is-loading');
    homeScreen?.classList?.remove('is-error');
    const loading = $('home-loading');
    if (loading) loading.hidden = true;
    const errBox = $('home-error');
    if (errBox) errBox.hidden = true;

    $('coins').textContent = fmt(save.coins);
    const ghBadge = $('golden-hands-badge');
    if (ghBadge) ghBadge.hidden = !save?.goldenHands;
    $('best').textContent = fmt(save.bestScore);
    if ($('runs')) $('runs').textContent = fmt(save.runs || 0);
    if ($('wins')) {
      const winCount = Array.isArray(save.history) ? save.history.filter((r) => r?.won).length : 0;
      $('wins').textContent = fmt(winCount);
    }
    if ($('best-time')) $('best-time').textContent = clock(save.bestTime);
    if ($('total-kills')) $('total-kills').textContent = fmt(save.totalKills);
    renderHeroPicker();
    updateDailyNote();
    const list = $('meta-list');
    list.innerHTML = '';
    for (const u of data.meta.upgrades) {
      const lv = metaLevel(u);
      const maxed = lv >= u.maxLevel;
      const cost = Math.round(u.baseCost * Math.pow(u.costGrowth, lv));
      const affordable = save.coins >= cost;
      const row = document.createElement('div');
      row.className = 'meta-row' + (maxed ? ' maxed' : '');
      const effect = lv === 0 ? 'اثر فعلی: ندارد' : `اثر فعلی: ${metaEffect(u, lv)}`;
      const next = maxed
        ? ''
        : `<span class="meta-next">سطح بعد: ${metaEffect(u, lv + 1)} · <b>${fmt(cost)} ${coinSvg()}</b></span>`;
      row.innerHTML = `
        <div class="meta-info">
          <strong>${u.name}</strong>
          <span class="meta-effect">${effect}</span>
          ${next}
        </div>
        <div class="meta-buy">
          <span class="meta-lv">${'●'.repeat(lv)}${'○'.repeat(u.maxLevel - lv)}</span>
          <button type="button" class="btn small" ${maxed || !affordable ? 'disabled' : ''}>${maxed ? 'کامل' : `${fmt(cost)} سکه`}</button>
        </div>`;
      row.querySelector('button').onclick = () => {
        if (maxed || save.coins < cost) return;
        save.coins -= cost;
        save.meta[u.id] = lv + 1;
        writeSave(save);
        renderHome();
      };
      list.appendChild(row);
    }
    // records section (personal bests + local history + optional online leaderboard)
    const records = $('records');
    if (records) renderRecords(save, records, data, { tgAvailable, onLoadLeaderboard });
    renderShop();
    // daily quests panel: persist claimed coins immediately to localStorage
    const questsEl = $('quests');
    if (questsEl) {
      renderQuests(viewSave, questsEl, {
        data: data.quests,
        onClaim: readOnly
          ? () => {}
          : () => {
              writeSave(save);
              renderHome();
            },
      });
    }
    // daily streak + weekly reward panel
    const streakEl = $('streak');
    if (streakEl) {
      renderStreak(viewSave, streakEl, {
        onClaim: readOnly
          ? () => {}
          : () => {
              writeSave(save);
              renderHome();
            },
      });
    }
    updateQuestsBadge(viewSave);
    setTab(activeTab);
  }

  function renderHeroPicker() {
    const box = $('hero-picker');
    if (!box) return;
    const current = getHeroId();
    box.innerHTML = '';
    for (const hero of orderedHeroes()) {
      const unlocked = isHeroUnlocked(hero.id);
      const selected = hero.id === current;
      const unlockDef = data.meta.upgrades.find((u) => u.id === `unlock_${hero.id}`);

      const card = document.createElement('div');
      card.className = `hero-card${selected ? ' selected' : ''}${unlocked ? '' : ' locked'}`;
      card.style.setProperty('--hero-color', hero.color);
      card.setAttribute('role', 'none');

      const selectBtn = document.createElement('button');
      selectBtn.type = 'button';
      selectBtn.className = 'hero-select';
      selectBtn.setAttribute('role', 'radio');
      selectBtn.setAttribute('aria-checked', selected ? 'true' : 'false');
      if (!unlocked) selectBtn.disabled = true;

      const usePortrait = typeof renderHeroPortrait === 'function';
      const avatarHtml = usePortrait
        ? '<span class="hero-portrait-frame" aria-hidden="true"><canvas class="hero-portrait" width="64" height="64" aria-hidden="true"></canvas></span>'
        : '<span class="hero-portrait-frame" aria-hidden="true"><span class="hero-badge" aria-hidden="true"></span></span>';

      selectBtn.innerHTML = `
        ${avatarHtml}
        <div class="hero-info">
          <strong>${hero.name}</strong>
          <span class="hero-title">${hero.title}</span>
          <span class="hero-traits">${fmt(hero.maxHp)} جان · سرعت ${fmt(hero.speed)} · ${weaponName(hero.startWeapon)}</span>
          <span class="hero-special">قوّت ویژه: ${hero.special.name}</span>
        </div>`;

      if (usePortrait) {
        const cvs = selectBtn.querySelector?.('canvas');
        if (cvs) {
          try {
            renderHeroPortrait(cvs, hero);
          } catch {
            /* graceful fallback keeps framed empty medallion */
          }
        }
      }

      if (unlocked) {
        selectBtn.onclick = () => {
          if (!selected) onSelectHero?.(hero.id);
        };
      }
      card.appendChild(selectBtn);

      if (!unlocked && unlockDef) {
        const cost = Math.round(unlockDef.baseCost * Math.pow(unlockDef.costGrowth, metaLevel(unlockDef)));
        const affordable = save.coins >= cost;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn small hero-unlock';
        btn.disabled = !affordable;
        btn.innerHTML = `بازکردن با ${fmt(cost)} ${coinSvg()}`;
        btn.setAttribute('aria-label', `بازکردن ${hero.name} با ${fmt(cost)} سکه`);
        btn.onclick = () => {
          if (save.coins < cost) return;
          save.coins -= cost;
          save.meta[unlockDef.id] = 1;
          writeSave(save);
          renderHome();
        };
        card.appendChild(btn);
      } else if (selected) {
        const tag = document.createElement('span');
        tag.className = 'hero-selected-tag';
        tag.textContent = 'انتخاب‌شده';
        card.appendChild(tag);
      }
      box.appendChild(card);
    }
  }

  function renderHud(world) {
    $('hud-time').textContent = clock(world.time);
    $('hud-kills').textContent = fmt(world.kills);
    $('hud-score').textContent = fmt(Math.floor(world.score));
    $('hud-coins').textContent = fmt(world.coins);
    const h = world.hero;
    $('hud-hp').style.width = `${Math.max(0, (h.hp / h.maxHp) * 100)}%`;
    $('hud-xp').style.width = `${Math.min(100, (h.xp / h.xpNext) * 100)}%`;
    $('hud-level').textContent = fmt(h.level);
    const f = h.fury;
    // special button adapts to Rostam (fury), Sohrab (charge), Gordafarid (whirl), and Siavash (firewalk)
    const isCharge = !!h.charge;
    const isWhirl = !!h.whirl;
    const isFirewalk = !!h.firewalk;
    const sp = isFirewalk ? h.firewalk : isWhirl ? h.whirl : isCharge ? h.charge : f;
    const charges = sp.charges;
    const active = sp.active;
    const maxCharges = isFirewalk ? 3 : isWhirl ? 2 : isCharge ? 3 : MAX_FURY_CHARGES;
    const face = $('hud-fury-face');
    if (face) {
      const iconKey = isFirewalk ? 'flame' : isWhirl ? 'shield' : isCharge ? 'horse' : active ? 'flame' : 'swords';
      if (face.dataset.iconKey !== iconKey) {
        face.dataset.iconKey = iconKey;
        face.innerHTML = iconKey === 'shield' ? shieldSvg(28) : iconKey === 'horse' ? horseSvg(28) : iconKey === 'flame' ? flameSvg(28) : swordsSvg(28);
      }
    }
    $('hud-fury').classList.toggle('active', active);
    $('hud-fury').classList.toggle('empty', charges <= 0 && !active);
    $('hud-fury').classList.toggle('cooling', (isFirewalk || isCharge || isWhirl) && !active && sp.cooldown > 0);
    $('hud-fury-count').textContent = '●'.repeat(Math.max(0, charges)) + '○'.repeat(Math.max(0, maxCharges - charges));
    const btn = $('hud-fury');
    btn.title = isFirewalk ? 'گذر از آتش سیاوش' : isWhirl ? 'سپر گردان گردآفرید' : isCharge ? 'یال‌تازان سهراب' : 'خشم رستم';
    btn.setAttribute('aria-label', btn.title);
    // weapon chips under the XP bar (rebuilt only when the set, level, or evolution changes)
    const box = $('hud-weapons');
    if (box) {
      const key = h.weapons.map((w) => `${w.id}:${w.level}:${w.evolved ? 1 : 0}`).join('|');
      if (box.dataset.key !== key) {
        box.dataset.key = key;
        box.innerHTML = h.weapons
          .map((w) => `<span class="hud-weapon${w.evolved ? ' evolved' : ''}">${w.evolvedName || weaponName(w.id)} <b>سطح ${fmt(w.level)}</b></span>`)
          .join('');
      }
    }
    // active boss health bar
    const bossHud = $('boss-hud');
    if (bossHud) {
      const boss = world.enemies?.find?.((e) => e.boss && !e.dead);
      if (boss) {
        const maxHp = Math.max(1, Number(boss.maxHp) || 1);
        const hp = Math.max(0, Math.min(maxHp, Number(boss.hp) || 0));
        const pct = (hp / maxHp) * 100;
        bossHud.hidden = false;
        bossHud.classList?.toggle?.('enraged', hp / maxHp < 0.5);
        const nameEl = $('boss-hud-name');
        if (nameEl) nameEl.textContent = boss.def?.name || boss.name || 'باس';
        const hpEl = $('boss-hud-hp-text');
        if (hpEl) hpEl.textContent = `${fmt(Math.ceil(hp))} / ${fmt(Math.ceil(maxHp))}`;
        const fillEl = $('boss-hud-fill');
        if (fillEl) fillEl.style.width = `${pct}%`;
      } else {
        hideBossHud();
      }
    }
  }

  function showBossWarning(name, active) {
    const el = $('boss-warning');
    if (!el) return;
    const showIt = Boolean(active);
    el.hidden = !showIt;
    el.classList.toggle('hidden', !showIt);
    if (showIt) {
      const label = typeof name === 'string' && name.trim() ? name.trim() : 'باس';
      el.innerHTML = `${warningSvg(18)}<span>${label} در راه است!</span>`;
    } else {
      el.innerHTML = '';
    }
  }

  function clearLevelupGrace() {
    if (levelupGraceTimer !== null) {
      clearTimeout(levelupGraceTimer);
      levelupGraceTimer = null;
    }
  }

  function clearLevelupKeys() {
    if (levelupKeyHandler) {
      window.removeEventListener?.('keydown', levelupKeyHandler);
      levelupKeyHandler = null;
    }
    if (levelupKeyupHandler) {
      window.removeEventListener?.('keyup', levelupKeyupHandler);
      levelupKeyupHandler = null;
    }
  }

  function clearLevelupQueue() {
    clearLevelupGrace();
    const queueEl = $('levelup-queue');
    if (queueEl) {
      queueEl.hidden = true;
      queueEl.textContent = '';
    }
    $('levelup-choices')?.classList?.remove?.('is-grace');
  }

  function cancelChoose() {
    modalSession++;
    clearLevelupKeys();
    clearLevelupQueue();
    const modal = $('modal-levelup');
    modal?.classList?.remove('active');
    const rerollBtn = $('btn-reroll');
    if (rerollBtn) {
      rerollBtn.hidden = true;
      rerollBtn.disabled = false;
      rerollBtn.onclick = null;
    }
    const resolve = choiceResolve;
    choiceResolve = null;
    prevFocusBeforeModal?.focus?.();
    prevFocusBeforeModal = null;
    resolve?.(null);
  }

  function showLevelUp(choices, opts = {}) {
    showPause(false);
    const sid = ++modalSession;
    prevFocusBeforeModal = document.activeElement || null;
    const modal = $('modal-levelup');
    modal.classList.add('active');
    const box = $('levelup-choices');
    const rerollBtn = $('btn-reroll');
    const queueEl = $('levelup-queue');
    const isBrowser = typeof window !== 'undefined' && typeof requestAnimationFrame === 'function';
    const graceMs = Number.isFinite(opts?.graceMs) ? Math.max(0, opts.graceMs) : (isBrowser ? 400 : 0);
    const requirePointerDown = typeof opts?.requirePointerDown === 'boolean' ? opts.requirePointerDown : (isBrowser || graceMs > 0);
    const queued = Math.max(0, Math.floor(Number(opts?.queued) || 0));
    let openedAt = Date.now();
    let currentChoices = choices;
    let rerollsLeft = Math.max(0, Math.floor(Number(opts?.rerolls) || 0));
    const onReroll = typeof opts?.onReroll === 'function' ? opts.onReroll : null;
    let pickFns = [];
    let busyReroll = false;
    let trustedKeyPick = false;

    if (queueEl) {
      if (queued > 0) {
        queueEl.hidden = false;
        queueEl.textContent = `${fmt(queued)} ارتقای دیگر در صف`;
      } else {
        queueEl.hidden = true;
        queueEl.textContent = '';
      }
    }

    const startGraceWindow = () => {
      openedAt = Date.now();
      trustedKeyPick = false;
      clearLevelupGrace();
      if (graceMs > 0) {
        box?.classList?.add?.('is-grace');
        levelupGraceTimer = setTimeout(() => {
          levelupGraceTimer = null;
          if (sid === modalSession) box?.classList?.remove?.('is-grace');
        }, graceMs);
      } else {
        box?.classList?.remove?.('is-grace');
      }
    };

    const inGrace = () => graceMs > 0 && Date.now() - openedAt < graceMs;

    const finishPick = (i) => {
      if (sid !== modalSession || !modal.classList.contains('active')) return;
      modalSession++;
      clearLevelupKeys();
      clearLevelupQueue();
      modal.classList.remove('active');
      if (rerollBtn) {
        rerollBtn.hidden = true;
        rerollBtn.disabled = false;
        rerollBtn.onclick = null;
      }
      const resolve = choiceResolve;
      choiceResolve = null;
      prevFocusBeforeModal?.focus?.();
      prevFocusBeforeModal = null;
      resolve?.(i, currentChoices);
    };

    const paintChoices = () => {
      startGraceWindow();
      box.innerHTML = '';
      pickFns = [];
      currentChoices.forEach((c, i) => {
        const el = document.createElement('button');
        el.type = 'button';
        const isEvo = c.type === 'evolution';
        el.className = isEvo ? 'choice evolution' : 'choice';
        const kindLabel = isEvo ? 'تکامل افسانه‌ای' : c.type === 'new-weapon' ? 'سلاح جدید' : c.type === 'weapon' ? 'ارتقای سلاح' : 'توانایی';
        el.innerHTML = `<span class="choice-kind">${fmt(i + 1)} · ${kindLabel}</span><strong>${c.name}</strong><span>${c.desc}</span>`;
        let picked = false;
        let armed = false;
        let lastPointerUp = 0;
        const pick = (e) => {
          if (picked || sid !== modalSession || inGrace()) return;
          picked = true;
          e?.preventDefault?.();
          finishPick(i);
        };
        pickFns.push(pick);
        el.addEventListener('pointerdown', (e) => {
          if (sid !== modalSession || inGrace()) {
            armed = false;
            return;
          }
          if (e?.pointerType === 'mouse' && e.button !== 0) {
            armed = false;
            return;
          }
          armed = true;
        });
        el.addEventListener('pointerleave', () => { armed = false; });
        el.addEventListener('pointercancel', () => { armed = false; });
        el.addEventListener('pointerup', (e) => {
          if (inGrace()) {
            armed = false;
            e?.preventDefault?.();
            return;
          }
          if (e?.pointerType === 'mouse' && e.button !== 0) {
            armed = false;
            return;
          }
          if (requirePointerDown && !armed) {
            e?.preventDefault?.();
            return;
          }
          armed = false;
          lastPointerUp = Date.now();
          pick(e);
        });
        el.addEventListener('click', (e) => {
          if (inGrace()) {
            e?.preventDefault?.();
            return;
          }
          if (lastPointerUp && Date.now() - lastPointerUp < 450) return;
          // Reject trusted pointer clicks that lacked a matching pointerdown, and
          // trusted Enter/Space clicks synthesized from a key held when modal opened.
          if (requirePointerDown && e?.isTrusted === true) {
            if (e.detail === 0 && !trustedKeyPick) {
              e?.preventDefault?.();
              return;
            }
            if (e.detail > 0) {
              e?.preventDefault?.();
              return;
            }
          }
          trustedKeyPick = false;
          pick(e);
        });
        box.appendChild(el);
      });
      box.children[0]?.focus?.();
    };

    const updateRerollBtn = () => {
      if (!rerollBtn || sid !== modalSession) return;
      if (onReroll && rerollsLeft > 0) {
        rerollBtn.hidden = false;
        rerollBtn.disabled = busyReroll;
        rerollBtn.textContent = `تعویض انتخاب‌ها (${fmt(rerollsLeft)})`;
      } else {
        rerollBtn.hidden = true;
      }
    };

    if (rerollBtn) {
      rerollBtn.onclick = async () => {
        if (sid !== modalSession || !onReroll || rerollsLeft <= 0 || busyReroll || inGrace()) return;
        busyReroll = true;
        updateRerollBtn();
        try {
          const next = await onReroll(currentChoices);
          if (sid !== modalSession || !modal.classList.contains('active')) return;
          if (Array.isArray(next) && next.length) {
            currentChoices = next;
            rerollsLeft = Math.max(0, rerollsLeft - 1);
            paintChoices();
          } else if (next && Array.isArray(next.choices) && next.choices.length) {
            currentChoices = next.choices;
            rerollsLeft = Number.isFinite(next.rerolls) ? Math.max(0, next.rerolls) : Math.max(0, rerollsLeft - 1);
            paintChoices();
          }
        } catch {
          /* keep existing choices if reroll fails */
        } finally {
          if (sid === modalSession) {
            busyReroll = false;
            updateRerollBtn();
          }
        }
      };
    }

    paintChoices();
    updateRerollBtn();

    clearLevelupKeys();
    const isMoveOrSpace = (e) => {
      const code = e.code || '';
      const key = e.key || '';
      return (
        code === 'KeyW' || code === 'KeyA' || code === 'KeyS' || code === 'KeyD' ||
        code === 'Space' || key === ' ' ||
        code.startsWith('Arrow') || key.startsWith('Arrow')
      );
    };
    levelupKeyHandler = (e) => {
      if (sid !== modalSession || !modal.classList.contains('active')) return;
      if (e.key === 'Tab') {
        trapFocus(e, modal);
        return;
      }
      if (e.key === 'Escape') {
        // Level-up requires choosing an upgrade before resuming; keep focus inside dialog.
        e.preventDefault?.();
        box.children[0]?.focus?.();
        return;
      }
      if (e.repeat) {
        if (isMoveOrSpace(e) || e.key === 'Enter' || e.key === '1' || e.key === '2' || e.key === '3') {
          e.preventDefault?.();
        }
        return;
      }
      if (inGrace()) {
        if (isMoveOrSpace(e) || e.key === 'Enter' || e.key === '1' || e.key === '2' || e.key === '3') {
          e.preventDefault?.();
        }
        return;
      }
      if (e.code === 'Space' || e.key === ' ' || e.key === 'Enter') {
        trustedKeyPick = true;
        return;
      }
      if (isMoveOrSpace(e)) {
        e.preventDefault?.();
        return;
      }
      const idx = e.key === '1' ? 0 : e.key === '2' ? 1 : e.key === '3' ? 2 : -1;
      if (idx >= 0 && pickFns[idx]) {
        e.preventDefault?.();
        pickFns[idx](e);
      }
    };
    levelupKeyupHandler = (e) => {
      if (sid !== modalSession || !modal.classList.contains('active')) return;
      if ((e.code === 'Space' || e.key === ' ') && !trustedKeyPick) {
        e.preventDefault?.();
      }
    };
    window.addEventListener?.('keydown', levelupKeyHandler);
    window.addEventListener?.('keyup', levelupKeyupHandler);
  }

  function choose(choices, opts = {}) {
    if (choiceResolve) cancelChoose();
    return new Promise((resolve) => {
      // Resolve with the chosen object (or null when cancelled via cancelChoose).
      choiceResolve = (i, latestChoices) =>
        resolve(i === null || i === undefined ? null : (latestChoices || choices)[i] ?? null);
      showLevelUp(choices, opts);
    });
  }

  function clearPauseKeys() {
    if (pauseKeyHandler) {
      window.removeEventListener?.('keydown', pauseKeyHandler);
      pauseKeyHandler = null;
    }
  }

  function showPause(paused) {
    const el = $('modal-pause');
    if (!el) return;
    const isPaused = Boolean(paused);
    if (isPaused && $('modal-levelup')?.classList?.contains('active')) return;
    const wasOpen = !el.hidden;
    el.hidden = !isPaused;
    el.classList.toggle('hidden', !isPaused);
    if (isPaused) {
      prevFocusBeforeModal = document.activeElement || $('btn-pause');
      $('btn-resume')?.focus?.();
      clearPauseKeys();
      pauseKeyHandler = (e) => {
        if (!el.hidden) trapFocus(e, el);
      };
      window.addEventListener?.('keydown', pauseKeyHandler);
    } else {
      clearPauseKeys();
      if (wasOpen) {
        prevFocusBeforeModal?.focus?.();
        prevFocusBeforeModal = null;
      }
    }
  }

  function showError(msg, onRetry) {
    const homeScreen = screens.home;
    homeScreen?.classList?.remove('is-loading');
    homeScreen?.classList?.add('is-error');
    const loading = $('home-loading');
    if (loading) loading.hidden = true;
    const errBox = $('home-error');
    if (!errBox) return;
    const text = typeof msg === 'string' && msg.trim()
      ? msg.trim()
      : 'مشکلی در بارگذاری اطلاعات بازی پیش آمد.';
    errBox.hidden = false;
    errBox.innerHTML = `<p>${text}</p><button type="button" id="btn-retry" class="btn primary">تلاش دوباره</button>`;
    const retryBtn = $('btn-retry');
    if (retryBtn) {
      retryBtn.onclick = () => {
        if (onRetry) onRetry();
        else if (typeof location !== 'undefined') location.reload();
      };
    }
  }

  function showResult(world, coinsEarned, isBest, opts = {}) {
    // Display-only: all save mutations (coins, counters, history, quests, streak)
    // happen synchronously and atomically inside commitRunResult() before any timer.
    cancelChoose();
    showPause(false);
    showBossWarning('', false);
    hideBossHud();
    nav ? nav.go('result') : show('result');
    const isDaily = !!opts.daily;
    const attacker = opts.lastAttacker || world.lastAttacker || '';
    const titleText = isDaily ? (world.won ? 'چالش روزانه: پیروزی!' : 'چالش روزانه') : world.won ? 'پیروزی!' : `${heroName()} از پا درآمد`;
    $('res-title').innerHTML = `${world.won ? crownSvg(26) : skullSvg(24)}<span>${titleText}</span>`;
    const subParts = [];
    if (isDaily && opts.daily.name) subParts.push(opts.daily.name);
    if (world.won) {
      subParts.push('اکوان دیو شکست خورد');
    } else {
      if (attacker) subParts.push(`ضربه‌ی آخر: ${attacker}`);
      subParts.push(`${clock(world.time)} دوام آوردی`);
    }
    $('res-sub').textContent = subParts.join(' · ');
    const hintEl = $('res-hint');
    if (hintEl) {
      const hint = typeof opts.hint === 'string' ? opts.hint.trim() : '';
      hintEl.hidden = !hint;
      hintEl.textContent = hint;
    }
    lastChallengeUrl = typeof opts.challengeUrl === 'string' && opts.challengeUrl.trim()
      ? opts.challengeUrl.trim()
      : (typeof location !== 'undefined' ? `${location.origin}${location.pathname}` : '');
    const shareStatus = $('res-share-status');
    if (shareStatus) {
      shareStatus.hidden = true;
      shareStatus.innerHTML = '';
    }
    const shareBtn = $('btn-share');
    if (shareBtn) shareBtn.hidden = !lastChallengeUrl;
    $('res-kills').textContent = fmt(world.kills);
    $('res-time').textContent = clock(world.time);
    $('res-score').textContent = fmt(opts.score ?? Math.floor(world.score));
    $('res-coins').textContent = `+${fmt(coinsEarned)}`;
    const bestEl = $('res-best');
    if (bestEl) {
      bestEl.style.display = isBest ? 'inline-flex' : 'none';
      if (isBest) bestEl.innerHTML = `${starSvg(16)}<span>رکورد جدید!</span>`;
    }
    // compact list of weapons acquired this run, with their levels
    const box = $('res-weapons');
    if (box) {
      const list = world.hero?.weapons || [];
      box.hidden = list.length === 0;
      box.innerHTML = list
        .map((w) => {
          const max = weaponMax(w.id);
          return `<span class="res-weapon${w.level >= max ? ' maxed' : ''}${w.evolved ? ' evolved' : ''}">${w.evolvedName || weaponName(w.id)} <span>سطح</span> <b>${fmt(w.level)}</b></span>`;
        })
        .join('');
    }
    renderHome({ readOnly: true });
  }

  function bind() {
    // pointerup fires instantly on touch (no 300ms click delay); timestamp dedupe
    // keeps keyboard Enter/Space and programmatic .click() repeatable every time.
    const onTap = (el, fn, { cooldownMs = 0 } = {}) => {
      if (!el) return;
      let lastPointerUp = 0;
      let lastFire = 0;
      const fire = (e) => {
        if (cooldownMs > 0) {
          const now = Date.now();
          if (now - lastFire < cooldownMs) return;
          lastFire = now;
        }
        fn(e);
      };
      el.addEventListener('pointerup', (e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        lastPointerUp = Date.now();
        e.preventDefault();
        fire(e);
      });
      el.addEventListener('click', (e) => {
        if (Date.now() - lastPointerUp < 450) return;
        fire(e);
      });
    };
    const startFromMenu = (mode) => {
      if (nav?.current?.() === 'game') return;
      lastMode = mode;
      onPlay?.(mode);
    };
    onTap($('btn-play'), () => startFromMenu('normal'));
    onTap($('btn-again'), () => startFromMenu(lastMode));
    const daily = $('btn-daily');
    if (daily) {
      onTap(daily, () => startFromMenu('daily'));
    }
    onTap($('btn-home'), () => goHome());
    const shareBtn = $('btn-share');
    if (shareBtn) {
      onTap(shareBtn, async () => {
        const url = lastChallengeUrl || (typeof location !== 'undefined' ? `${location.origin}${location.pathname}` : '');
        const status = $('res-share-status');
        if (!url) return;
        const showFallback = () => {
          if (!status) return;
          status.hidden = false;
          status.innerHTML = '<span>لینک نبرد را انتخاب و کپی کن:</span><input type="text" id="res-share-url" class="res-share-url" readonly dir="ltr" aria-label="لینک دعوت دوست" />';
          const inp = $('res-share-url');
          if (inp) {
            inp.value = url;
            inp.focus?.();
            inp.select?.();
          }
        };
        try {
          if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
            await navigator.share({ title: 'دیوکُش', text: 'بیا در همین نبرد دیوکُش رکورد من را بزن!', url });
            if (status) {
              status.hidden = false;
              status.textContent = 'لینک دعوت آماده ارسال شد!';
            }
            return;
          }
        } catch (err) {
          if (err && err.name === 'AbortError') return;
        }
        try {
          if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(url);
            if (status) {
              status.hidden = false;
              status.textContent = 'لینک نبرد کپی شد!';
            }
            return;
          }
        } catch {
          /* fall back to selectable input below */
        }
        showFallback();
      }, { cooldownMs: 400 });
    }
    onTap($('btn-pause'), () => onPauseToggle?.());
    onTap($('btn-resume'), () => {
      if ($('modal-pause')?.hidden) return;
      onPauseToggle?.();
    });
    onTap($('btn-pause-restart'), () => {
      const pauseModal = $('modal-pause');
      if (pauseModal?.hidden) return;
      showPause(false);
      onPlay?.(lastMode);
    });
    onTap($('btn-pause-home'), () => goHome());
    const postfxBtn = $('btn-postfx');
    if (postfxBtn) {
      setPostFxState(postfxOn);
      onTap(postfxBtn, () => {
        if (!postfxSupported || typeof onTogglePostFx !== 'function') return;
        const next = onTogglePostFx(!postfxOn);
        setPostFxState(typeof next === 'boolean' ? next : !postfxOn);
      });
    }
    const soundBtn = $('btn-sound');
    if (soundBtn) {
      soundBtn.onclick = () => {
        save.sound = !save.sound;
        writeSave(save);
        updateSoundButton();
        onSoundToggle?.(save.sound);
      };
      updateSoundButton();
    }
    onTap($('hud-fury'), () => window.__game?.activateSpecial?.(), { cooldownMs: 250 });
    // Home tablist clicks + RTL keyboard navigation (ArrowLeft moves visually left = next tab)
    TAB_IDS.forEach((tid, idx) => {
      const btn = $(`tab-${tid}`);
      if (!btn) return;
      btn.addEventListener('click', () => setTab(tid));
      btn.addEventListener('keydown', (e) => {
        let next = -1;
        if (e.key === 'ArrowLeft') next = (idx + 1) % TAB_IDS.length;
        else if (e.key === 'ArrowRight') next = (idx - 1 + TAB_IDS.length) % TAB_IDS.length;
        else if (e.key === 'Home') next = 0;
        else if (e.key === 'End') next = TAB_IDS.length - 1;
        if (next >= 0) {
          e.preventDefault?.();
          setTab(TAB_IDS[next], { focus: true });
        }
      });
    });
    setTab(activeTab);
    registerServiceWorker();
  }

  return { show, renderHome, renderHud, choose, cancelChoose, showLevelUp, showResult, showPause, showError, showBossWarning, setPostFxState, setPostFxSupported, setTab, bind, fmt, clock };
}
