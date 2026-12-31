// UI: home screen, HUD, level-up modal, pause modal, result screen, meta upgrades.
// Uses DOM for menus (text-heavy) and canvas only for the game.

import { writeSave, computeMetaRefund, refundMetaUpgrades } from '../core/save.js';
import {
  FEATHER_COST,
  STAGE_DIFFICULTIES,
  metaUpgradeCost,
  isMetaUnlocked,
  isDifficultyUnlocked,
  simorghFeatherCost,
  buySimorghFeather,
} from '../game/economy.js';
import { renderRecords, renderCodex } from './records.js';
import { questKey, questState } from '../game/quests.js';
import { renderQuests } from './quests.js';
import { streakKey, streakClaimable, weeklyClaimable } from '../game/streak.js';
import { renderStreak } from './streak.js';
import { getDailyKey, getDailyConfig } from '../game/daily.js';
import { getWeeklyChallenge, ensureWeeklyState } from '../game/weekly.js';
import { computePatrol, initPatrolIfMissing, claimPatrol } from '../game/patrol.js';
import { isAdsEnabled, canShowRewardedAd, showRewardedAd } from '../core/ads.js';
import { selectEndingVerse, cancelVerseCard, hideBossBanner } from './verse-card.js';
import { resolveArtSrc } from './art.js';
import { clearedKhansOf, isKhanUnlocked, isFreeHeroUnlocked, hasCampaignReward } from '../game/dastan.js';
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
  chestSvg,
  refundSvg,
  treeSvg,
  trophySvg,
  scrollSvg,
  mountainSvg,
} from './icons.js';

// Persian names for weapon ids (fallback when data.weapons has no entry).
const WEAPON_NAMES = {
  mace: 'گرز',
  bow: 'کمان',
  dagger: 'خنجر',
  simorgh: 'سیمرغ',
  spear: 'نیزه',
  lanceshield: 'نیزه و سپر',
  firebrand: 'شعله‌ی سیاوش',
  kamand: 'کمند رستم',
  kaveh_axe: 'تبر کاوه',
  wind_whip: 'شلاق باد',
  mirror_shield: 'سپر آینه‌ای',
  whirlpool: 'گرداب دیوبند',
  twin_javelins: 'زوبین دوقلو',
  moon_ring: 'حلقه‌ی ماه',
  damavand_rain: 'باران شهاب دماوند',
  war_drum: 'نوای رزم',
  kamand_ezhdahaband: 'کمند اژدهابند',
  derafsh_atashin: 'درفش آتشین',
  tondbad_shomal: 'تندباد شمال',
  ayeneh_eskandar: 'آینه‌ی اسکندر',
  chah_bijan: 'چاه بیژن',
  dopeykan_tahamtan: 'دوپیکان تهمتن',
  helal_jamshid: 'هلال جمشید',
  atashfeshan_sepand: 'آتشفشان سپند',
  koos_shahi: 'کوس شاهی',
  tir_arash_kamangir: 'تیر آرش کمانگیر',
  dezh_rooyin: 'دژ رویین',
  angha_atashin: 'عنقای آتشین',
  turan_rain: 'باران تیرهای توران',
  peyk_farrokh: 'پیکان فرّخ',
};
const HERO_ORDER = [
  'rostam',
  'sohrab',
  'gordafarid',
  'siavash',
  'zal',
  'arash',
  'kaveh',
  'esfandiyar',
  'tahmineh',
  'bijan',
  'faramarz',
  'bahram',
];
const STAGE_ORDER = ['damavand', 'mazandaran', 'desert', 'glacier', 'damavand_peak'];
const SPECIAL_SPECS = [
  ['rooyinBody', 'تن رویین', 2, 'shield'],
  ['moonGaze', 'نگاه ماه', 3, 'star'],
  ['battleLeap', 'خیز رزم', 3, 'horse'],
  ['doubleVolley', 'طوفان دوجانبه', 3, 'swords'],
  ['lionRush', 'شتاب شیر', 3, 'flame'],
  ['simorghCall', 'ندای سیمرغ', 3, 'star'],
  ['borderArrow', 'تیر مرزگشا', 3, 'arrow'],
  ['kavehBanner', 'درفش کاویانی', 2, 'crown'],
  ['firewalk', 'گذر از آتش سیاوش', 3, 'flame'],
  ['whirl', 'سپر گردان گردآفرید', 2, 'shield'],
  ['charge', 'یال‌تازان سهراب', 3, 'horse'],
];
const TAB_IDS = ['play', 'dastan', 'meta', 'quests', 'records'];
const MAX_FURY_CHARGES = 3;

export function createUI({
  save,
  data,
  nav,
  getHeroId = () => 'rostam',
  isHeroUnlocked = () => true,
  onSelectHero,
  getStageId = () => 'damavand',
  isStageUnlocked = () => true,
  onSelectStage = () => {},
  getModifiers = null,
  onChangeModifiers = null,
  onPlay,
  onStartCampaign = null,
  onSoundToggle,
  onSfxVolume = null,
  onMusicToggle = null,
  onMusicVolume = null,
  onBattleTrackChange = null,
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
  let chestResolve = null;
  let arcanaResolve = null;
  let modalSession = 0;
  let chestSession = 0;
  let arcanaSession = 0;
  let activeArcana = [];
  let lastMode = 'normal';
  let activeTab = 'play';
  let refundConfirmOpen = false;
  let levelupKeyHandler = null;
  let levelupKeyupHandler = null;
  let levelupGraceTimer = null;
  let chestKeyHandler = null;
  let chestKeyupHandler = null;
  let chestRevealTimer = null;
  let chestGraceTimer = null;
  let arcanaKeyHandler = null;
  let arcanaKeyupHandler = null;
  let arcanaGraceTimer = null;
  let pauseKeyHandler = null;
  let prevFocusBeforeModal = null;
  let swRegistered = false;
  let waitingSw = null;
  let postfxOn = Boolean(postfxEnabled);
  let postfxSupported = typeof onTogglePostFx === 'function';
  let lastChallengeUrl = '';
  let resultGraceUntil = 0;
  let resultRepeatHandler = null;
  const inResultGrace = () => resultGraceUntil > Date.now();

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
    const rawShop = data?.shop;
    const items = Array.isArray(shop) && shop.length
      ? shop
      : Array.isArray(rawShop)
        ? rawShop
        : Array.isArray(rawShop?.items)
          ? rawShop.items
          : [];
    if (!items.length) {
      el.innerHTML = '<h2 class="section-title">فروشگاه</h2><p class="shop-note">فهرست اقلام هنوز بارگذاری نشده است.</p>';
      return;
    }
    const ownedSet = new Set(Array.isArray(save?.ownedItems) ? save.ownedItems : []);
    if (save?.goldenHands) ownedSet.add('golden_hands');
    const cards = items
      .map((item) => {
        const owned = ownedSet.has(item.id);
        const desc = item.desc || '';
        const priceToman = Number(item.priceToman) || 0;
        const priceLabel = priceToman > 0 ? `${fmt(priceToman)} تومان` : `${fmt(item.stars ?? 0)} ستاره`;
        const canBuyTg = tgAvailable && typeof onShopBuy === 'function' && (Number(item.stars) || 0) > 0 && !item.apkOnly;
        const actionHtml = owned
          ? '<span class="shop-price-tag">فعال</span>'
          : canBuyTg
            ? `<button type="button" class="btn small primary shop-buy" data-shop-id="${item.id}">${priceLabel}</button>`
            : `<button type="button" class="btn small" disabled>${priceLabel}</button>`;
        const badge = !owned && !canBuyTg
          ? '<span class="shop-badge-soon">به‌زودی در نسخه‌ی اندروید</span>'
          : '';
        return `<div class="shop-card${!owned && !canBuyTg ? ' is-coming-soon' : ''}">
          <div class="shop-info">
            <strong>${item.name || item.title || item.id}</strong>
            <span>${desc}</span>
            ${badge}
          </div>
          ${actionHtml}
        </div>`;
      })
      .join('');
    el.innerHTML = `<h2 class="section-title">فروشگاه (آماده‌ی اندروید)</h2><p class="shop-note">هیچ قدرت انحصاری پولی وجود ندارد؛ همه‌ی قهرمانان و ارتقاها با سکه‌ی بازی باز می‌شوند.</p><div class="shop-list">${cards}</div>`;
    el.querySelectorAll?.('[data-shop-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.disabled) return;
        const id = btn.getAttribute('data-shop-id');
        if (id) onShopBuy?.(id);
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
    return (
      data.weapons?.[id]?.name ||
      (Array.isArray(data.unions) ? data.unions.find((u) => u?.id === id)?.name : null) ||
      WEAPON_NAMES[id] ||
      id
    );
  }

  function weaponMax(id) {
    return data.weapons?.[id]?.maxLevel || 5;
  }

  /** level of a meta upgrade, clamped to its maxLevel */
  function metaLevel(u) {
    return Math.min(save.meta[u.id] || 0, u.maxLevel);
  }

  function fmtDecimal(n) {
    const rounded = Math.round(Number(n || 0) * 100) / 100;
    return String(rounded).replace('.', '٫').replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]);
  }

  /** "۵۰٪ جان" style description of the effect at a given level */
  function metaEffect(u, lv) {
    if (u.id === 'second_weapon') return lv > 0 ? 'سلاح دوم فعال است' : 'غیرفعال';
    if (u.id === 'revival') return lv > 0 ? '۱ بازگشت با ۵۰٪ جان' : 'غیرفعال';
    if (u.id === 'amount') return lv > 0 ? '+۱ پرتابه برای همه‌ی سلاح‌ها' : 'غیرفعال';
    if (u.id === 'armor') return `کاهش ${fmt(lv * (u.value || 1))} آسیب`;
    if (u.id === 'recovery') return `بازیابی ${fmtDecimal(lv * (u.value || 0.15))} جان/ثانیه`;
    if (u.id === 'luck') return `${fmt(Math.round(u.value * lv * 100))}٪ بخت بیشتر`;
    if (u.id === 'growth') return `${fmt(Math.round(u.value * lv * 100))}٪ تجربه‌ی بیشتر`;
    if (u.id === 'greed') return `${fmt(Math.round(u.value * lv * 100))}٪ سکه‌ی بیشتر`;
    if (u.id === 'magnet') return `${fmt(Math.round(u.value * lv * 100))}٪ شعاع جذب گوهر`;
    if (u.id === 'cooldown') return `${fmt(Math.round(u.value * lv * 100))}٪ کاهش خنک‌سازی`;
    if (u.id === 'area') return `${fmt(Math.round(u.value * lv * 100))}٪ گستره‌ی بیشتر`;
    if (u.id === 'duration') return `${fmt(Math.round(u.value * lv * 100))}٪ ماندگاری بیشتر`;
    if (u.id === 'proj_speed') return `${fmt(Math.round(u.value * lv * 100))}٪ شتاب تیر بیشتر`;
    if (u.id === 'reroll') return `${fmt(lv)} بازچینی رایگان/دست`;
    if (u.id === 'skip') return `${fmt(lv)} گذر رایگان/دست`;
    if (u.id === 'banish') return `${fmt(lv)} تبعید رایگان/دست`;
    if (u.id === 'curse') return `+${fmt(lv * 10)}٪ سختی و سکه/تجربه`;
    if (u.id === 'farr_kiani') return `${fmt(Math.round(u.value * lv * 100))}٪ شانس صندوقچه/آرکانای شروع`;
    if (u.id === 'hero_blood') return `+${fmt(Math.round(u.value * lv * 100))}٪ آسیب زیر ۳۰٪ جان`;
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
    const html = `${soundSvg(save.sound)}<span>${save.sound ? 'صدا' : 'بی‌صدا'}</span>`;
    for (const id of ['btn-sound', 'btn-pause-sfx']) {
      const btn = $(id);
      if (!btn) continue;
      btn.innerHTML = html;
      btn.setAttribute('aria-pressed', save.sound ? 'true' : 'false');
      btn.setAttribute('aria-label', save.sound ? 'قطع صدا' : 'روشن کردن صدا');
    }
  }

  function updateVerseCardsButton() {
    const on = save?.settings?.verseCards !== false;
    for (const id of ['btn-verse-cards', 'btn-pause-verse']) {
      const btn = $(id);
      if (!btn) continue;
      btn.textContent = 'کارت شعر';
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      btn.setAttribute('aria-label', on ? 'خاموش کردن کارت شعر' : 'روشن کردن کارت شعر');
    }
  }

  function ensureSettings() {
    if (!save.settings || typeof save.settings !== 'object' || Array.isArray(save.settings)) {
      save.settings = { verseCards: true, music: true, musicVolume: 0.35, sfxVolume: 0.9, damageNumbers: true, screenShake: true, lowHpFx: true, minimap: true, envHazards: true, mockAds: false };
    }
    return save.settings;
  }

  function updateJuiceButtons() {
    const s = ensureSettings();
    const specs = [
      ['btn-pause-dmgnums', 'damageNumbers', 'عدد آسیب'],
      ['btn-pause-shake', 'screenShake', 'لرزش صفحه'],
      ['btn-pause-lowhp', 'lowHpFx', 'هشدار خطر'],
      ['btn-pause-minimap', 'minimap', 'مینی‌مپ'],
      ['btn-pause-hazards', 'envHazards', 'خطر محیطی'],
      ['btn-pause-mockads', 'mockAds', 'تبلیغ آزمایشی'],
    ];
    for (const [id, key, label] of specs) {
      const btn = $(id);
      if (!btn) continue;
      const on = key === 'mockAds' ? s[key] === true : s[key] !== false;
      btn.textContent = `${label}: ${on ? 'روشن' : 'خاموش'}`;
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
  }

  function updateMusicControls() {
    const s = ensureSettings();
    const on = s.music !== false;
    const vol = typeof s.musicVolume === 'number' && Number.isFinite(s.musicVolume)
      ? Math.max(0, Math.min(1, s.musicVolume))
      : 0.35;
    const pct = Math.round(vol * 100);
    for (const id of ['btn-music', 'btn-pause-music']) {
      const btn = $(id);
      if (!btn) continue;
      btn.textContent = 'موسیقی';
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      btn.setAttribute('aria-label', on ? 'خاموش کردن موسیقی' : 'روشن کردن موسیقی');
    }
    for (const id of ['music-volume', 'pause-music-volume']) {
      const slider = $(id);
      if (slider) slider.value = String(pct);
    }
    for (const id of ['music-volume-val', 'pause-music-volume-val']) {
      const valEl = $(id);
      if (valEl) valEl.textContent = `${fmt(pct)}٪`;
    }
    const sfxVol = typeof s.sfxVolume === 'number' && Number.isFinite(s.sfxVolume)
      ? Math.max(0, Math.min(1, s.sfxVolume))
      : 0.9;
    const sfxPct = Math.round(sfxVol * 100);
    for (const id of ['sfx-volume', 'pause-sfx-volume']) {
      const slider = $(id);
      if (slider) slider.value = String(sfxPct);
    }
    for (const id of ['sfx-volume-val', 'pause-sfx-volume-val']) {
      const valEl = $(id);
      if (valEl) valEl.textContent = `${fmt(sfxPct)}٪`;
    }
    const voiceOn = s.voiceStingers !== false;
    for (const id of ['btn-voice', 'btn-pause-voice']) {
      const btn = $(id);
      if (!btn) continue;
      btn.textContent = voiceOn ? 'نقالی: روشن' : 'نقالی: خاموش';
      btn.setAttribute('aria-pressed', voiceOn ? 'true' : 'false');
    }
    const isExtra = s.battleTrack === 'extra';
    for (const id of ['btn-battle-track', 'btn-pause-battle-track']) {
      const btn = $(id);
      if (!btn) continue;
      btn.textContent = isExtra ? 'آهنگ نبرد: حماسی ۲' : 'آهنگ نبرد: اصلی';
      btn.setAttribute('aria-pressed', isExtra ? 'true' : 'false');
    }
  }

  const POSTER_LABELS = [
    ['rostam-card', 'رستم دستان'],
    ['gordafarid-card', 'گردآفرید'],
    ['div-sepid-card', 'دیو سپید'],
    ['akvan-card', 'اکوان دیو'],
  ];

  function renderPosters() {
    const box = $('posters-gallery');
    if (!box) return;
    const items = POSTER_LABELS.map(([id, title]) => ({
      id,
      title,
      src: resolveArtSrc({ kind: 'posters', id }),
    })).filter((it) => Boolean(it.src));
    if (!items.length) {
      box.innerHTML = '';
      return;
    }
    box.innerHTML = `<h3 class="section-title">نگارخانه‌ی پوسترها</h3><div class="posters-grid">${items
      .map(
        (it) => `<button type="button" class="poster-card" data-poster-src="${it.src}" data-poster-title="${it.title}">
          <img src="${it.src}" alt="${it.title}" width="896" height="1200" loading="lazy" decoding="async" />
          <span>${it.title}</span>
        </button>`
      )
      .join('')}</div>`;
    box.querySelectorAll?.('.poster-card')?.forEach?.((btn) => {
      const img = btn.querySelector?.('img');
      if (img) img.onerror = () => btn.remove?.();
      btn.addEventListener('click', () => {
        const modal = $('modal-poster');
        const mImg = $('modal-poster-img');
        const mTitle = $('modal-poster-title');
        if (!modal || !mImg) return;
        mImg.src = btn.getAttribute('data-poster-src') || '';
        mImg.alt = btn.getAttribute('data-poster-title') || '';
        if (mTitle) mTitle.textContent = btn.getAttribute('data-poster-title') || '';
        modal.hidden = false;
      });
    });
  }

  function hideBossHud() {
    const campHud = $('hud-campaign');
    if (campHud) {
      campHud.hidden = true;
      campHud.textContent = '';
    }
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
    cancelChest();
    cancelArcana();
    cancelVerseCard();
    showPause(false);
    showBossWarning('', false);
    hideBossBanner();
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
    const derafshBanner = $('home-derafsh-banner');
    if (derafshBanner) derafshBanner.hidden = !hasCampaignReward(viewSave, 'derafsh_home_banner');
    $('best').textContent = fmt(save.bestScore);
    if ($('runs')) $('runs').textContent = fmt(save.runs || 0);
    if ($('wins')) {
      const winCount = Array.isArray(save.history) ? save.history.filter((r) => r?.won).length : 0;
      $('wins').textContent = fmt(winCount);
    }
    if ($('best-time')) $('best-time').textContent = clock(save.bestTime);
    if ($('total-kills')) $('total-kills').textContent = fmt(save.totalKills);
    renderHeroPicker();
    renderStagePicker();
    renderModifiers();
    updateDailyNote();
    updateMusicControls();
    renderPosters();
    // Weekly Challenge panel
    const weeklyBox = $('weekly-box');
    if (weeklyBox) {
      const wk = getWeeklyChallenge();
      const ws = ensureWeeklyState(viewSave, wk.weekKey);
      const hName = data.heroes?.[wk.hero]?.name || wk.hero;
      const sName = data.stages?.[wk.stage]?.name || wk.stage;
      const rewardText = ws?.rewardClaimed
        ? 'جایزه‌ی هفتگی دریافت شد'
        : `${fmt(wk.rewardCoins)} سکه + ۱ پر سیمرغ`;
      weeklyBox.innerHTML = `<div class="retention-head"><strong>چالش هفتگی</strong><span class="retention-reward">${rewardText}</span></div>
        <div class="retention-meta">${hName} · ${sName} · درجه‌ی ${fmt(wk.difficulty)} · قانون: ${wk.rule.name}</div>
        <div class="retention-meta">رکورد هفته: <bdi dir="ltr">${clock(ws?.bestTime || 0)}</bdi> · ${fmt(ws?.bestKills || 0)} کشته</div>
        <div class="retention-actions"><button type="button" id="btn-weekly-play" class="btn small primary" ${readOnly ? 'disabled' : ''}>شروع چالش هفتگی</button></div>`;
      const wb = $('btn-weekly-play');
      if (wb && !readOnly) {
        wb.onclick = () => window.__game?.startWeekly?.();
      }
    }
    // Offline Patrol panel (8h hard cap, clock-safe)
    const patrolBox = $('patrol-box');
    if (patrolBox) {
      initPatrolIfMissing(viewSave);
      const pt = computePatrol(viewSave);
      const adsOn = isAdsEnabled(viewSave);
      const hrs = Math.floor(pt.cappedSec / 3600);
      const mins = Math.floor((pt.cappedSec % 3600) / 60);
      patrolBox.innerHTML = `<div class="retention-head"><strong>گشت آفلاین</strong><span class="retention-reward"><bdi dir="ltr">+${fmt(pt.coins)}</bdi> سکه</span></div>
        <div class="retention-meta">مدت محاسبه‌شده: ${fmt(hrs)} ساعت و ${fmt(mins)} دقیقه${pt.capped ? ' (سقف ۸ ساعت)' : ''}</div>
        <div class="retention-actions">
          <button type="button" id="btn-patrol-claim" class="btn small primary" ${!readOnly && pt.ready ? '' : 'disabled'}>دریافت</button>
          ${adsOn && pt.ready ? `<button type="button" id="btn-patrol-double" class="btn small" ${readOnly ? 'disabled' : ''}>دوبرابر با تبلیغ</button>` : ''}
        </div>`;
      const pcb = $('btn-patrol-claim');
      if (pcb && !readOnly && pt.ready) {
        pcb.onclick = () => {
          claimPatrol(save, Date.now(), { doubled: false });
          writeSave(save);
          renderHome();
        };
      }
      const pdb = $('btn-patrol-double');
      if (pdb && !readOnly && pt.ready) {
        pdb.onclick = async () => {
          const res = await showAdWithUi('patrol_double', { save });
          if (res?.rewarded) {
            claimPatrol(save, Date.now(), { doubled: true });
            writeSave(save);
            renderHome();
          }
        };
      }
    }
    // Optional Daily Ad Chest button (1/day, hidden on web unless mockAds or APK provider)
    const dcBtn = $('btn-daily-chest');
    if (dcBtn) {
      const canDc = !readOnly && canShowRewardedAd('daily_chest', { save, dayKey: questKey() });
      dcBtn.hidden = !canDc;
      dcBtn.onclick = canDc
        ? async () => {
            const res = await showAdWithUi('daily_chest', { save, dayKey: questKey() });
            if (res?.rewarded) {
              save.coins = (Number(save.coins) || 0) + 400;
              save.bonusChests = Math.min(100, Math.floor(Number(save.bonusChests) || 0) + 1);
              writeSave(save);
              renderHome();
            }
          }
        : null;
    }
    const list = $('meta-list');
    list.innerHTML = '';
    let lastFeatherMsg = '';
    const appendMetaRow = (u) => {
      const lv = metaLevel(u);
      const unlocked = u.id.startsWith('unlock_') || isMetaUnlocked(save, u);
      const maxed = lv >= u.maxLevel;
      const cost = metaUpgradeCost(u, lv);
      const affordable = unlocked && save.coins >= cost;
      const row = document.createElement('div');
      row.className = 'meta-row' + (maxed ? ' maxed' : '') + (!unlocked ? ' is-locked' : '');
      const effect = !unlocked
        ? `اثر: ${metaEffect(u, 1)}`
        : lv === 0
          ? 'اثر فعلی: ندارد'
          : `اثر فعلی: ${metaEffect(u, lv)}`;
      const next = !unlocked
        ? `<span class="meta-lock">شرط بازگشایی: ${u.unlockDesc || 'دستاورد نبرد'} · <b>${fmt(cost)} ${coinSvg()}</b></span>`
        : maxed
          ? ''
          : `<span class="meta-next">سطح بعد: ${metaEffect(u, lv + 1)} · <b>${fmt(cost)} ${coinSvg()}</b></span>`;
      row.innerHTML = `
        <div class="meta-info">
          <strong>${u.name}</strong>
          <span class="meta-effect">${effect}</span>
          ${next}
        </div>
        <div class="meta-buy">
          <span class="meta-lv">${'●'.repeat(lv)}${'○'.repeat(Math.max(0, u.maxLevel - lv))}</span>
          <button type="button" class="btn small" ${!unlocked || maxed || !affordable ? 'disabled' : ''}>${!unlocked ? 'قفل' : maxed ? 'کامل' : `${fmt(cost)} سکه`}</button>
        </div>`;
      row.querySelector('button').onclick = () => {
        if (!unlocked || maxed || save.coins < cost) return;
        save.coins -= cost;
        save.meta[u.id] = lv + 1;
        refundConfirmOpen = false;
        writeSave(save);
        renderHome();
      };
      list.appendChild(row);
    };
    const allMeta = Array.isArray(data.meta?.upgrades) ? data.meta.upgrades : [];
    const gameplayMeta = allMeta.filter((u) => !u.id.startsWith('unlock_'));
    const unlockMeta = allMeta.filter((u) => u.id.startsWith('unlock_'));
    for (const u of gameplayMeta) appendMetaRow(u);
    if (unlockMeta.length) {
      const sub = document.createElement('h3');
      sub.className = 'meta-subhead';
      sub.textContent = 'بازگشایی پهلوانان';
      list.appendChild(sub);
      for (const u of unlockMeta) appendMetaRow(u);
    }
    const featherWrap = $('meta-feather-wrap');
    if (featherWrap) {
      const hid = getHeroId();
      const hName = data.heroes?.[hid]?.name || 'رستم';
      const f = save.feathers?.[hid] || { count: 0, maxHp: 0, damage: 0, speed: 0, armor: 0, recovery: 0 };
      const parts = [];
      if (f.maxHp > 0) parts.push(`+${fmt(f.maxHp)} جان`);
      if (f.damage > 0) parts.push(`+${fmt(Math.round(f.damage * 100))}٪ آسیب`);
      if (f.speed > 0) parts.push(`+${fmt(Math.round(f.speed * 100))}٪ سرعت`);
      if (f.armor > 0) parts.push(`+${fmtDecimal(f.armor)} زره`);
      if (f.recovery > 0) parts.push(`+${fmtDecimal(f.recovery)} بازیابی`);
      const summary = parts.length ? parts.join(' · ') : 'هنوز پری برای این قهرمان ثبت نشده است.';
      const fCost = simorghFeatherCost(save, hid);
      const canBuy = !readOnly && save.coins >= fCost;
      featherWrap.innerHTML = `<div class="meta-feather-card">
        <div class="meta-feather-info">
          <strong>پر سیمرغ (${hName} · مجموع: ${fmt(f.count || 0)})</strong>
          <span class="meta-feather-stats">${summary}</span>
          ${lastFeatherMsg ? `<span class="meta-feather-note">${lastFeatherMsg}</span>` : ''}
        </div>
        <div class="meta-feather-buy">
          <button type="button" id="btn-buy-feather" class="btn small primary" ${canBuy ? '' : 'disabled'}>${fmt(fCost)} سکه</button>
        </div>
      </div>`;
      const fb = $('btn-buy-feather');
      if (fb && canBuy) {
        fb.onclick = () => {
          const res = buySimorghFeather(save, hid);
          if (!res) return;
          const msg = `ثبت شد: ${res.boost.label} برای ${hName}`;
          writeSave(save);
          renderHome();
          const info = $('meta-feather-wrap')?.querySelector?.('.meta-feather-info');
          if (info) {
            const note = document.createElement('span');
            note.className = 'meta-feather-note';
            note.textContent = msg;
            info.appendChild(note);
          }
        };
      }
    }
    const renderMetaRefund = () => {
      const wrap = $('meta-refund-wrap');
      if (!wrap) return;
      const info = computeMetaRefund(save, data);
      const refunded = Math.max(0, Math.floor(Number(info?.refunded) || 0));
      if (refunded === 0) {
        refundConfirmOpen = false;
        wrap.innerHTML = `<button type="button" class="btn small meta-refund-btn" disabled>${refundSvg(15)}<span>بازنشانی ارتقاها (۰ سکه)</span></button><span class="meta-refund-note">هنوز ارتقای قابل بازپرداختی خریداری نشده است.</span>`;
        return;
      }
      if (!refundConfirmOpen) {
        wrap.innerHTML = `<button type="button" id="btn-meta-refund" class="btn small meta-refund-btn" ${readOnly ? 'disabled' : ''}>${refundSvg(15)}<span>بازنشانی ارتقاها (+${fmt(refunded)} سکه)</span></button>`;
        const btn = $('btn-meta-refund');
        if (btn && !readOnly) {
          btn.onclick = () => {
            refundConfirmOpen = true;
            renderMetaRefund();
            $('btn-meta-refund-no')?.focus?.();
          };
        }
        return;
      }
      wrap.innerHTML = `<div class="meta-refund-confirm" role="group" aria-label="تأیید بازپرداخت">
        <p class="meta-refund-confirm-text">قهرمانان بازشده حفظ می‌شوند. ${fmt(refunded)} سکه برگردد؟</p>
        <div class="meta-refund-actions">
          <button type="button" id="btn-meta-refund-yes" class="btn small primary">تأیید بازپرداخت</button>
          <button type="button" id="btn-meta-refund-no" class="btn small">انصراف</button>
        </div>
      </div>`;
      const yesBtn = $('btn-meta-refund-yes');
      const noBtn = $('btn-meta-refund-no');
      const closeConfirm = () => {
        refundConfirmOpen = false;
        renderMetaRefund();
        $('btn-meta-refund')?.focus?.();
      };
      if (yesBtn) {
        yesBtn.onclick = () => {
          if (readOnly) return;
          refundMetaUpgrades(save, data);
          refundConfirmOpen = false;
          writeSave(save);
          renderHome();
        };
      }
      if (noBtn) noBtn.onclick = closeConfirm;
      const box = wrap.querySelector?.('.meta-refund-confirm');
      box?.addEventListener?.('keydown', (e) => {
        if (e.key === 'Escape') {
          e.preventDefault?.();
          closeConfirm();
        }
      });
    };
    renderMetaRefund();
    // records section (personal bests + local history + optional online leaderboard)
    const records = $('records');
    if (records) renderRecords(save, records, data, { tgAvailable, onLoadLeaderboard });
    const codexEl = $('codex');
    if (codexEl) renderCodex(viewSave, codexEl, data);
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
    renderAchievements(viewSave);
    renderWorldRelics(viewSave);
    renderDastan(viewSave, { readOnly });
    updateQuestsBadge(viewSave);
    setTab(activeTab);
  }

  const dastanFreeHeroByStory = {};

  function renderDastan(src = save, { readOnly = false } = {}) {
    const box = $('dastan-list');
    if (!box) return;
    const stories = Array.isArray(data?.dastan?.stories) ? data.dastan.stories : [];
    if (!stories.length) {
      box.innerHTML = '';
      return;
    }
    const unlockedHeroes = orderedHeroes().filter((h) => isHeroUnlocked(h.id));
    box.innerHTML = stories
      .map((st) => {
        const portraitSrc = resolveArtSrc({ kind: 'heroes', id: st.hero });
        const imgHtml = portraitSrc
          ? `<img class="dastan-portrait" src="${portraitSrc}" alt="" width="512" height="512" loading="lazy" decoding="async" />`
          : '';
        if (!st.enabled) {
          return `<article class="dastan-card is-soon">
            <div class="dastan-head">
              ${imgHtml}
              <div class="dastan-meta"><strong>${st.title}</strong><span>${st.subtitle || ''}</span></div>
              <span class="dastan-soon-badge">به‌زودی</span>
            </div>
          </article>`;
        }
        const khans = Array.isArray(st.khans) ? st.khans : [];
        const cleared = new Set(clearedKhansOf(src, st.id));
        const freeOpen = isFreeHeroUnlocked(src, data.dastan, st.id);
        const curFree = dastanFreeHeroByStory[st.id] || '';
        const freeBar = freeOpen
          ? `<div class="dastan-free-bar">
              <span>حالت آزاد باز است · قهرمان:</span>
              <select id="dastan-free-hero-${st.id}" data-story-id="${st.id}" class="dastan-free-select" aria-label="انتخاب قهرمان حالت آزاد">
                <option value="">قهرمان اصلی (${data.heroes?.[st.hero]?.name || st.hero})</option>
                ${unlockedHeroes.map((h) => `<option value="${h.id}"${curFree === h.id ? ' selected' : ''}>${h.name}</option>`).join('')}
              </select>
            </div>`
          : '';
        const rows = khans
          .map((k, idx) => {
            const open = isKhanUnlocked(src, data.dastan, st.id, idx);
            const done = cleared.has(k.id);
            const btnTxt = !open ? 'قفل' : done ? 'تکرار' : 'شروع';
            return `<div class="khan-row${done ? ' is-cleared' : ''}${open ? '' : ' is-locked'}">
              <div class="khan-info">
                <strong>${done ? '✓ ' : ''}${k.title}</strong>
                <span>${k.goalLabel || ''}</span>
              </div>
              <button type="button" class="btn small${open && !done ? ' primary' : ''} khan-btn" data-story-id="${st.id}" data-khan-idx="${idx}" ${!open || readOnly ? 'disabled' : ''}>${btnTxt}</button>
            </div>`;
          })
          .join('');
        const rewardHtml = st.reward?.desc ? `<div class="dastan-reward-line">پاداش پایان داستان: ${st.reward.desc}</div>` : '';
        return `<article class="dastan-card">
          <div class="dastan-head">
            ${imgHtml}
            <div class="dastan-meta"><strong>${st.title}</strong><span>${st.subtitle || ''}</span></div>
            <span class="dastan-prog">${fmt(cleared.size)} از ${fmt(khans.length)}</span>
          </div>
          ${rewardHtml}
          ${freeBar}
          <div class="khan-list">${rows}</div>
        </article>`;
      })
      .join('');
    box.querySelectorAll?.('.dastan-portrait').forEach((img) => {
      img.onerror = () => img.remove?.();
    });
    box.querySelectorAll?.('.dastan-free-select').forEach((sel) => {
      sel.addEventListener('change', () => {
        const sid = sel.getAttribute('data-story-id') || '';
        if (sid) dastanFreeHeroByStory[sid] = sel.value || '';
      });
    });
    if (!readOnly && typeof onStartCampaign === 'function') {
      box.querySelectorAll?.('.khan-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          if (btn.disabled || nav?.current?.() === 'game') return;
          const sid = btn.getAttribute('data-story-id');
          const kIdx = Number(btn.getAttribute('data-khan-idx'));
          if (!sid || !Number.isFinite(kIdx)) return;
          lastMode = 'campaign';
          onStartCampaign(sid, kIdx, dastanFreeHeroByStory[sid] || null);
        });
      });
    }
  }

  function renderWorldRelics(src = save) {
    const box = $('world-relics');
    if (!box) return;
    const list = Array.isArray(data?.landmarks?.worldRelics) ? data.landmarks.worldRelics : [];
    if (!list.length) {
      box.innerHTML = '';
      return;
    }
    const owned = new Set(Array.isArray(src?.worldRelics) ? src.worldRelics : []);
    const stageName = (id) => (data?.stages?.[id]?.name || id).replace(/^خوان\s*[۰-۹\d]+:\s*/, '');
    const cards = list
      .map((r) => {
        const has = owned.has(r.id);
        return `<div class="relic-card${has ? ' is-unlocked' : ' is-locked'}">
          <div class="relic-card-head">
            <strong>${r.name || r.id}</strong>
            <span class="relic-badge">${has ? 'یافته‌شده' : 'قفل'}</span>
          </div>
          <span class="relic-stage">خوان: ${stageName(r.stage)}</span>
          <span class="relic-desc">${r.desc || ''}</span>
        </div>`;
      })
      .join('');
    const hasArashBow = hasCampaignReward(src, 'kaman_arash_relic');
    const hasDerafsh = hasCampaignReward(src, 'derafsh_home_banner');
    const campRelicCards = [
      `<div class="relic-card${hasDerafsh ? ' is-unlocked' : ' is-locked'}">
        <div class="relic-card-head">
          <strong>درفش کاویانی (داستانی)</strong>
          <span class="relic-badge">${hasDerafsh ? 'یافته‌شده' : 'قفل'}</span>
        </div>
        <span class="relic-stage">داستان: قیام کاوه</span>
        <span class="relic-desc">برافراشته‌شدن نشان درفش کاویانی در منوی اصلی</span>
      </div>`,
      `<div class="relic-card${hasArashBow ? ' is-unlocked' : ' is-locked'}">
        <div class="relic-card-head">
          <strong>کمان آرش</strong>
          <span class="relic-badge">${hasArashBow ? 'یافته‌شده' : 'قفل'}</span>
        </div>
        <span class="relic-stage">داستان: آرش کمانگیر</span>
        <span class="relic-desc">جلوه‌ی تیر نهایی هنگام شکست باس‌ها در بازی آزاد</span>
      </div>`,
    ].join('');
    const totalOwned = owned.size + (hasDerafsh ? 1 : 0) + (hasArashBow ? 1 : 0);
    const lmGuide = `<p class="codex-note relic-guide">در هر خوان ۳ نقطه‌ی مخفی هست و یادگار دائمی همان خوان در دورترین نقطه قرار دارد: زیارتگاه سیمرغ (۲٫۵ ثانیه توقف: جان کامل + پر سیمرغ)، آتشکده (+۳۰٪ آسیب، +۲۲٪ سرعت و کندی دیوها تا ۱۸ ثانیه)، سنگ‌نوشته‌ی بیت (+۸۰ سکه + بیت کدکس)، صندوق گنج پنهان (همراه نگهبان)، چشمه‌ی آب حیات (۱ احیای رایگان).</p>`;
    box.innerHTML = `<h2 class="section-title">یادگارهای شاهنامه (${fmt(totalOwned)} از ${fmt(list.length + 2)})</h2>${lmGuide}<div class="relic-grid">${cards}${campRelicCards}</div>`;
  }

  function orderedStages() {
    const raw = data?.stages;
    const list = (Array.isArray(raw) ? raw : Object.values(raw || {})).filter((s) => s && typeof s.id === 'string');
    const rank = (id) => {
      const idx = STAGE_ORDER.indexOf(id);
      return idx >= 0 ? idx : STAGE_ORDER.length;
    };
    return list.sort((a, b) => rank(a.id) - rank(b.id));
  }

  function renderStagePicker() {
    const box = $('stage-picker');
    if (!box) return;
    const list = orderedStages();
    if (!list.length) {
      box.innerHTML = '';
      box.hidden = true;
      return;
    }
    box.hidden = false;
    const current = getStageId();
    box.innerHTML = '';
    for (const stage of list) {
      const unlocked = isStageUnlocked(stage.id);
      const selected = stage.id === current;
      const btn = document.createElement('button');
      btn.type = 'button';
      const stageCls = `stage-${stage.id.replace(/[^a-z0-9_-]/gi, '')}`;
      btn.className = `stage-card ${stageCls}${selected ? ' selected' : ''}${unlocked ? '' : ' locked'}${stage.obstacleKind === 'tree' ? ' is-forest' : ''}`;
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', selected ? 'true' : 'false');
      if (!unlocked) btn.disabled = true;
      const icon =
        stage.obstacleKind === 'tree'
          ? treeSvg(18)
          : stage.id === 'desert' || stage.obstacleKind === 'arch'
            ? flameSvg(16)
            : stage.id === 'glacier' || stage.id === 'damavand_peak' || stage.obstacleKind === 'crystal' || stage.obstacleKind === 'spire'
              ? mountainSvg(16)
              : starSvg(16);
      const tail = !unlocked
        ? `<span class="stage-lock">بازگشایی: ${stage.unlockDesc || 'در نبرد'}</span>`
        : selected
          ? '<span class="stage-selected-tag">انتخاب‌شده</span>'
          : '';
      const stageArt = resolveArtSrc({ kind: 'stages', id: stage.id });
      const bgHtml = stageArt
        ? `<img class="stage-art-bg" src="${stageArt}" alt="" width="1280" height="720" loading="lazy" decoding="async" /><span class="stage-art-scrim" aria-hidden="true"></span>`
        : '';
      btn.innerHTML = `${bgHtml}<span class="stage-icon" aria-hidden="true">${icon}</span><span class="stage-info"><strong>${stage.name || stage.id}</strong><span>${stage.desc || ''}</span>${tail}</span>`;
      const bgImg = btn.querySelector?.('.stage-art-bg');
      if (bgImg) {
        bgImg.onerror = () => {
          bgImg.remove?.();
          btn.querySelector?.('.stage-art-scrim')?.remove?.();
        };
      }
      if (unlocked) {
        btn.onclick = () => {
          if (!selected) onSelectStage?.(stage.id);
        };
      }
      box.appendChild(btn);
    }
    // Stage difficulties 1..5 for currently selected stage (unlock sequentially on victory).
    const activeDiff = isDifficultyUnlocked(save, current, save.selectedDifficulty || 1)
      ? Math.max(1, Math.min(5, Math.floor(Number(save.selectedDifficulty) || 1)))
      : 1;
    const diffBar = document.createElement('div');
    diffBar.className = 'stage-diff-bar';
    diffBar.setAttribute('role', 'radiogroup');
    diffBar.setAttribute('aria-label', 'درجه‌ی سختی مرحله');
    for (const d of STAGE_DIFFICULTIES) {
      const open = isDifficultyUnlocked(save, current, d.level);
      const sel = d.level === activeDiff;
      const db = document.createElement('button');
      db.type = 'button';
      db.className = `stage-diff-btn${sel ? ' selected' : ''}${open ? '' : ' locked'}`;
      db.setAttribute('role', 'radio');
      db.setAttribute('aria-checked', sel ? 'true' : 'false');
      if (!open) db.disabled = true;
      const subText = !open
        ? 'قفل'
        : d.bonusPct > 0
          ? `+${fmt(d.bonusPct)}٪ جایزه`
          : 'عادی';
      db.innerHTML = `<strong>${d.label}</strong><span class="stage-diff-reward">${subText}</span>`;
      if (open) {
        db.onclick = () => {
          save.selectedDifficulty = d.level;
          writeSave(save);
          renderStagePicker();
        };
      }
      diffBar.appendChild(db);
    }
    box.appendChild(diffBar);
  }

  function renderAchievements(src = save) {
    const box = $('achievements');
    if (!box) return;
    const list = Array.isArray(data?.achievements) ? data.achievements.filter((a) => a && typeof a.id === 'string') : [];
    if (!list.length) {
      box.innerHTML = '';
      return;
    }
    const unlockedMap = src?.achievements && typeof src.achievements === 'object' ? src.achievements : {};
    const rows = list
      .map((a) => {
        const done = Boolean(unlockedMap[a.id]);
        const badge = done ? '<span class="ach-badge is-done">بازشده</span>' : '<span class="ach-badge">قفل</span>';
        const reward = a.rewardLabel ? `<span class="ach-reward">پاداش: ${a.rewardLabel}</span>` : '';
        return `<div class="ach-row${done ? ' is-done' : ''}"><span class="ach-icon" aria-hidden="true">${trophySvg(18)}</span><div class="ach-info"><strong>${a.title || a.name || a.id}</strong><span>${a.desc || ''}</span>${reward}</div>${badge}</div>`;
      })
      .join('');
    box.innerHTML = `<h2 class="section-title">دستاوردها</h2><div class="ach-list">${rows}</div>`;
  }

  function readModifiers() {
    const raw = typeof getModifiers === 'function' ? getModifiers() : save?.modifiers;
    return {
      hyper: Boolean(raw?.hyper),
      hurry: Boolean(raw?.hurry),
      endless: Boolean(raw?.endless),
      curse: Math.max(0, Math.min(5, Math.floor(Number(raw?.curse) || 0))),
    };
  }

  function writeModifiers(next) {
    const clean = {
      hyper: Boolean(next?.hyper),
      hurry: Boolean(next?.hurry),
      endless: Boolean(next?.endless),
      curse: Math.max(0, Math.min(5, Math.floor(Number(next?.curse) || 0))),
    };
    if (typeof onChangeModifiers === 'function') {
      onChangeModifiers(clean);
    } else if (save) {
      save.modifiers = clean;
      writeSave(save);
    }
    renderModifiers();
  }

  function renderModifiers() {
    const summaryEl = $('mods-summary');
    const bodyEl = $('mods-body');
    if (!summaryEl && !bodyEl) return;
    const m = readModifiers();
    const activeCount = (m.hyper ? 1 : 0) + (m.hurry ? 1 : 0) + (m.endless ? 1 : 0) + (m.curse > 0 ? 1 : 0);
    if (summaryEl) {
      summaryEl.textContent = activeCount > 0 ? `تغییر‌دهنده‌های دست (${fmt(activeCount)} فعال)` : 'تغییر‌دهنده‌های دست (اختیاری)';
      summaryEl.classList?.toggle?.('has-active', activeCount > 0);
    }
    if (!bodyEl) return;
    const toggles = [
      ['hyper', 'تندرو', 'سرعت ×۱٫۲۵ و ۵۰٪ سکه‌ی بیشتر'],
      ['hurry', 'شتاب‌زده', 'دست ۵ دقیقه‌ای با سرعت ۲×'],
      ['endless', 'بی‌پایان', 'ادامه پس از باس دقیقه‌ی ۱۰'],
    ];
    bodyEl.innerHTML = `${toggles
      .map(
        ([id, name, desc]) =>
          `<button type="button" class="mod-toggle" role="switch" data-mod-toggle="${id}" aria-checked="${m[id] ? 'true' : 'false'}"><span class="mod-toggle-info"><strong>${name}</strong><span>${desc}</span></span><span class="mod-pill">${m[id] ? 'روشن' : 'خاموش'}</span></button>`
      )
      .join('')}
      <div class="mod-curse-row">
        <div class="mod-toggle-info">
          <strong>نفرین اهریمنی</strong>
          <span>+۱۰٪ سختی / +۱۲٪ امتیاز و سکه به ازای هر سطح</span>
        </div>
        <div class="mod-stepper" role="group" aria-label="سطح نفرین اهریمنی">
          <button type="button" id="btn-curse-dec" class="btn small mod-step-btn" aria-label="کاهش نفرین" ${m.curse <= 0 ? 'disabled' : ''}>-</button>
          <strong id="mods-curse-val" class="mod-curse-val">${fmt(m.curse)}</strong>
          <button type="button" id="btn-curse-inc" class="btn small mod-step-btn" aria-label="افزایش نفرین" ${m.curse >= 5 ? 'disabled' : ''}>+</button>
        </div>
      </div>
      <p class="mod-note">این تغییرات در چالش روزانه اعمال نمی‌شوند.</p>`;
    bodyEl.querySelectorAll?.('[data-mod-toggle]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.getAttribute('data-mod-toggle');
        if (!key) return;
        const cur = readModifiers();
        writeModifiers({ ...cur, [key]: !cur[key] });
      });
    });
    const decBtn = $('btn-curse-dec');
    if (decBtn) {
      decBtn.onclick = () => {
        const cur = readModifiers();
        if (cur.curse > 0) writeModifiers({ ...cur, curse: cur.curse - 1 });
      };
    }
    const incBtn = $('btn-curse-inc');
    if (incBtn) {
      incBtn.onclick = () => {
        const cur = readModifiers();
        if (cur.curse < 5) writeModifiers({ ...cur, curse: cur.curse + 1 });
      };
    }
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

      const relicCount = Math.max(0, Math.floor(Number(save?.relics?.[hero.id]) || 0));
      const relicHtml = relicCount > 0 ? `<span class="hero-relic">یادگار: ${fmt(relicCount)}</span>` : '';

      selectBtn.innerHTML = `
        ${avatarHtml}
        <div class="hero-info">
          <strong>${hero.name}</strong>
          <span class="hero-title">${hero.title}</span>
          <span class="hero-traits">${fmt(hero.maxHp)} جان · سرعت ${fmt(hero.speed)} · ${weaponName(hero.startWeapon)}</span>
          <span class="hero-special">قوّت ویژه: ${hero.special.name}</span>
          ${relicHtml}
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
      const portraitFrame = selectBtn.querySelector?.('.hero-portrait-frame');
      const heroArt = resolveArtSrc({ kind: 'heroes', id: hero.id });
      if (portraitFrame && heroArt && typeof document !== 'undefined' && typeof document.createElement === 'function') {
        const img = document.createElement('img');
        img.className = 'hero-art-img';
        img.alt = '';
        img.width = 512;
        img.height = 512;
        img.loading = 'lazy';
        img.decoding = 'async';
        img.onerror = () => img.remove?.();
        img.src = heroArt;
        portraitFrame.appendChild?.(img);
      }

      if (unlocked) {
        selectBtn.onclick = () => {
          if (!selected) onSelectHero?.(hero.id);
        };
      }
      card.appendChild(selectBtn);

      if (!unlocked) {
        const achHint = Array.isArray(data?.achievements) ? data.achievements.find((a) => a?.rewardHero === hero.id) : null;
        if (unlockDef) {
          const wrap = document.createElement('div');
          wrap.className = 'hero-unlock-col';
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
          wrap.appendChild(btn);
          if (achHint?.desc) {
            const hint = document.createElement('span');
            hint.className = 'hero-ach-hint';
            hint.textContent = `یا دستاورد: ${achHint.desc}`;
            wrap.appendChild(hint);
          }
          card.appendChild(wrap);
        } else if (achHint?.desc) {
          const hint = document.createElement('span');
          hint.className = 'hero-ach-hint';
          hint.textContent = `دستاورد: ${achHint.desc}`;
          card.appendChild(hint);
        }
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
    const hpRatio = h.hp / Math.max(1, h.maxHp);
    $('hud-hp').style.width = `${Math.max(0, hpRatio * 100)}%`;
    $('hud-xp').style.width = `${Math.min(100, (h.xp / h.xpNext) * 100)}%`;
    $('hud-level').textContent = fmt(h.level);
    const dv = $('danger-vignette');
    if (dv) {
      const showDanger = hpRatio > 0 && hpRatio < 0.3 && !world.over && ensureSettings().lowHpFx !== false;
      dv.hidden = !showDanger;
    }
    const f = h.fury;
    // special button adapts to all 12 Shahnameh heroes
    const match = SPECIAL_SPECS.find(([key]) => Boolean(h[key]));
    const sp = match ? h[match[0]] : f;
    const charges = sp?.charges ?? 0;
    const active = Boolean(sp?.active);
    const maxCharges = match ? match[2] : MAX_FURY_CHARGES;
    const iconKey = match ? match[3] : active ? 'flame' : 'swords';
    const face = $('hud-fury-face');
    if (face && face.dataset.iconKey !== iconKey) {
      face.dataset.iconKey = iconKey;
      face.innerHTML =
        iconKey === 'star'
          ? starSvg(28)
          : iconKey === 'arrow'
            ? '<svg class="ico ico-arrow" viewBox="0 0 16 16" width="28" height="28" aria-hidden="true" focusable="false"><path d="M2 14L13 3M8.2 3H13v4.8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><path d="M4.2 9.4l2.4 2.4" stroke="#f5c15d" stroke-width="1.3" stroke-linecap="round"/></svg>'
            : iconKey === 'crown'
              ? crownSvg(28)
              : iconKey === 'shield'
                ? shieldSvg(28)
                : iconKey === 'horse'
                  ? horseSvg(28)
                  : iconKey === 'flame'
                    ? flameSvg(28)
                    : swordsSvg(28);
    }
    $('hud-fury').classList.toggle('active', active);
    $('hud-fury').classList.toggle('empty', charges <= 0 && !active);
    $('hud-fury').classList.toggle('cooling', Boolean(match) && !active && (sp?.cooldown || 0) > 0);
    $('hud-fury-count').textContent = '●'.repeat(Math.max(0, charges)) + '○'.repeat(Math.max(0, maxCharges - charges));
    const btn = $('hud-fury');
    btn.title = match ? match[1] : 'خشم رستم';
    btn.setAttribute('aria-label', btn.title);
    // weapon chips under the XP bar (rebuilt only when the set, level, evolution, union, or limit-break changes)
    const box = $('hud-weapons');
    if (box) {
      const key = h.weapons
        .map((w) => `${w.id}:${w.level}:${w.evolved ? 1 : 0}:${w.union ? 1 : 0}:${w.limitBreak || 0}`)
        .join('|');
      if (box.dataset.key !== key) {
        box.dataset.key = key;
        box.innerHTML = h.weapons
          .map((w) => {
            const cls = w.union ? ' union' : w.evolved ? ' evolved' : '';
            const lb = (w.limitBreak || 0) > 0 ? ` <span class="hud-lb">(+${fmt(w.limitBreak)})</span>` : '';
            return `<span class="hud-weapon${cls}">${w.evolvedName || weaponName(w.id)} <b>سطح ${fmt(w.level)}${lb}</b></span>`;
          })
          .join('');
      }
    }
    // passive chips under the weapon chips (rebuilt only when passive levels change)
    const pBox = $('hud-passives');
    if (pBox) {
      const pDefs = Array.isArray(data?.upgrades?.passives) ? data.upgrades.passives : [];
      const ownedPassives = [];
      for (const p of pDefs) {
        const lv = Math.max(0, Math.floor(Number(h.passives?.[p.id]) || 0));
        if (lv > 0) ownedPassives.push({ id: p.id, name: p.name || p.id, lv, max: Math.max(1, Math.floor(Number(p.maxLevel) || 5)) });
      }
      const pKey = ownedPassives.map((p) => `${p.id}:${p.lv}`).join('|');
      if (pBox.dataset.key !== pKey) {
        pBox.dataset.key = pKey;
        pBox.innerHTML = ownedPassives
          .map((p) => `<span class="hud-passive${p.lv >= p.max ? ' maxed' : ''}">${p.name} <b>${fmt(p.lv)}/${fmt(p.max)}</b></span>`)
          .join('');
      }
    }
    // campaign objective bar above boss HUD
    const campEl = $('hud-campaign');
    if (campEl) {
      if (world.campaign) {
        campEl.hidden = false;
        campEl.textContent = `${world.campaign.khanTitle} · ${world.campaign.hudText || world.campaign.goalLabel || ''}`;
      } else {
        campEl.hidden = true;
        campEl.textContent = '';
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
    const skipBtn = $('btn-skip');
    if (skipBtn) {
      skipBtn.hidden = true;
      skipBtn.onclick = null;
    }
    const banishBtn = $('btn-banish');
    if (banishBtn) {
      banishBtn.hidden = true;
      banishBtn.classList?.remove?.('is-active');
      banishBtn.onclick = null;
    }
    const adRerollBtn = $('btn-ad-reroll');
    if (adRerollBtn) {
      adRerollBtn.hidden = true;
      adRerollBtn.disabled = false;
      adRerollBtn.onclick = null;
    }
    modal?.classList?.remove?.('is-banish-mode');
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
    const skipBtn = $('btn-skip');
    const banishBtn = $('btn-banish');
    const queueEl = $('levelup-queue');
    const adRerollBtn = $('btn-ad-reroll');
    const isBrowser = typeof window !== 'undefined' && typeof requestAnimationFrame === 'function';
    const graceMs = Number.isFinite(opts?.graceMs) ? Math.max(0, opts.graceMs) : (isBrowser ? 400 : 0);
    const requirePointerDown = typeof opts?.requirePointerDown === 'boolean' ? opts.requirePointerDown : (isBrowser || graceMs > 0);
    const queued = Math.max(0, Math.floor(Number(opts?.queued) || 0));
    let openedAt = Date.now();
    let currentChoices = choices;
    let rerollsLeft = Math.max(0, Math.floor(Number(opts?.rerolls) || 0));
    let adRerollsLeft = Math.max(0, Math.floor(Number(opts?.adRerollsLeft) || 0));
    let skipsLeft = Math.max(0, Math.floor(Number(opts?.skips) || 0));
    let banishesLeft = Math.max(0, Math.floor(Number(opts?.banishes) || 0));
    let banishMode = false;
    const onReroll = typeof opts?.onReroll === 'function' ? opts.onReroll : null;
    const onAdReroll = typeof opts?.onAdReroll === 'function' ? opts.onAdReroll : null;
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

    const cleanupLevelupBtns = () => {
      modal.classList?.remove?.('is-banish-mode');
      if (rerollBtn) {
        rerollBtn.hidden = true;
        rerollBtn.disabled = false;
        rerollBtn.onclick = null;
      }
      if (skipBtn) {
        skipBtn.hidden = true;
        skipBtn.onclick = null;
      }
      if (banishBtn) {
        banishBtn.hidden = true;
        banishBtn.classList?.remove?.('is-active');
        banishBtn.onclick = null;
      }
      if (adRerollBtn) {
        adRerollBtn.hidden = true;
        adRerollBtn.onclick = null;
      }
    };

    const finishAction = (payload) => {
      if (sid !== modalSession || !modal.classList.contains('active')) return;
      modalSession++;
      clearLevelupKeys();
      clearLevelupQueue();
      modal.classList.remove('active');
      cleanupLevelupBtns();
      const resolve = choiceResolve;
      choiceResolve = null;
      prevFocusBeforeModal?.focus?.();
      prevFocusBeforeModal = null;
      resolve?.(payload, currentChoices);
    };

    const keyIndexForEvent = (e, maxCount) => {
      const k = e?.key || '';
      const code = e?.code || '';
      let idx = -1;
      if (k === '1' || k === '۱' || code === 'Digit1' || code === 'Numpad1') idx = 0;
      else if (k === '2' || k === '۲' || code === 'Digit2' || code === 'Numpad2') idx = 1;
      else if (k === '3' || k === '۳' || code === 'Digit3' || code === 'Numpad3') idx = 2;
      else if (k === '4' || k === '۴' || code === 'Digit4' || code === 'Numpad4') idx = 3;
      return idx >= 0 && idx < maxCount ? idx : -1;
    };

    const isBanishableChoice = (c) => Boolean(c && c.type !== 'gold-bag' && c.type !== 'heal-flask');

    const updateLevelupSub = () => {
      const subEl = $('levelup-sub');
      if (!subEl) return;
      if (banishMode) {
        subEl.textContent = 'گزینه‌ای را برای تبعید دائمی در این دست انتخاب کن';
        return;
      }
      subEl.textContent = currentChoices.length >= 4
        ? 'یکی را انتخاب کن (کلیدهای ۱ تا ۴)'
        : 'یکی را انتخاب کن (کلیدهای ۱، ۲ یا ۳)';
    };

    const buildPipsHtml = (c) => {
      const maxLv = Math.floor(Number(c?.maxLevel) || 0);
      if (maxLv <= 1 || (c.type !== 'passive' && c.type !== 'weapon' && c.type !== 'new-weapon')) return '';
      const curLv = Math.max(0, Math.min(maxLv, Math.floor(Number(c?.curLevel) || 0)));
      const nextLv = Math.max(curLv + 1, Math.min(maxLv, Math.floor(Number(c?.nextLevel) || curLv + 1)));
      let dots = '';
      for (let step = 1; step <= maxLv; step++) {
        const cls = step <= curLv ? 'choice-pip is-filled' : step === nextLv ? 'choice-pip is-next' : 'choice-pip';
        dots += `<i class="${cls}"></i>`;
      }
      return `<span class="choice-pips" aria-hidden="true">${dots}</span>`;
    };

    const finishPick = (i) => {
      if (banishMode && banishesLeft > 0) {
        const target = currentChoices[i];
        if (!isBanishableChoice(target)) return;
        finishAction({ action: 'banish', choice: target });
        return;
      }
      finishAction(i);
    };

    const paintChoices = () => {
      startGraceWindow();
      updateLevelupSub();
      box.classList?.toggle?.('is-four', currentChoices.length >= 4);
      box.innerHTML = '';
      pickFns = [];
      currentChoices.forEach((c, i) => {
        const el = document.createElement('button');
        el.type = 'button';
        const isUnion = c.type === 'union';
        const isLb = c.type === 'limit-break';
        const isEvo = c.type === 'evolution';
        const nonBanishable = banishMode && !isBanishableChoice(c);
        el.className =
          (isUnion ? 'choice union' : isLb ? 'choice limit-break' : isEvo ? 'choice evolution' : 'choice') +
          (nonBanishable ? ' is-no-banish' : '');
        el.disabled = nonBanishable;
        const kindLabel = isUnion
          ? 'ترکیب افسانه‌ای'
          : isLb
            ? 'فرّ بی‌پایان'
            : isEvo
              ? 'تکامل افسانه‌ای'
              : c.type === 'new-weapon'
                ? 'سلاح جدید'
                : c.type === 'weapon'
                  ? 'ارتقای سلاح'
                  : c.type === 'gold-bag'
                    ? 'گنجینه'
                    : c.type === 'heal-flask'
                      ? 'مرهم'
                      : 'توانایی';
        const fallbackLevelText =
          c.type === 'new-weapon'
            ? `جدید · سطح ${fmt(1)} از ${fmt(c.maxLevel || 5)}`
            : c.type === 'weapon' || c.type === 'passive'
              ? Number(c.curLevel) > 0
                ? `سطح ${fmt(c.curLevel)} به ${fmt(c.nextLevel || Number(c.curLevel) + 1)} از ${fmt(c.maxLevel || 5)}`
                : `جدید · سطح ${fmt(1)} از ${fmt(c.maxLevel || 5)}`
              : '';
        const levelBadgeText = typeof c.levelText === 'string' && c.levelText.trim() ? c.levelText.trim() : fallbackLevelText;
        const showLevelPill = Boolean(levelBadgeText && levelBadgeText !== kindLabel);
        const isNewPill = c.type === 'new-weapon' || (c.type === 'passive' && Number(c.curLevel || 0) === 0);
        const isMaxPill = Number(c.maxLevel) > 0 && Number(c.nextLevel) >= Number(c.maxLevel);
        const pillCls = isMaxPill ? 'choice-level-pill is-max' : isNewPill ? 'choice-level-pill is-new' : 'choice-level-pill';
        const levelPillHtml = showLevelPill ? `<span class="${pillCls}">${levelBadgeText}</span>` : '';
        const pipsHtml = buildPipsHtml(c);
        const pairLabel = c.evoPair?.label || 'جفت تکامل';
        const pairHtml = c.evoPair?.name ? `<span class="choice-evo-pair">${pairLabel}: ${c.evoPair.name}</span>` : '';
        const readyHtml = c.readyEvo ? '<span class="choice-evo-ready">آماده‌ی تکامل · فقط از صندوقچه پس از ۲۰۰ ثانیه</span>' : '';
        const cardIconId = c.type === 'limit-break' ? (c.weaponId || String(c.id || '').split(':')[0]) : c.id;
        const cardArtSrc = resolveArtSrc({ kind: 'cards', id: cardIconId });
        const cardImgHtml = cardArtSrc
          ? `<img class="choice-icon" src="${cardArtSrc}" alt="" width="256" height="256" decoding="async" />`
          : '';
        el.innerHTML = `${cardImgHtml}<div class="choice-body"><div class="choice-head"><div class="choice-head-main"><span class="choice-kind">${kindLabel}</span>${levelPillHtml}</div><kbd class="choice-key" aria-hidden="true">کلید ${fmt(i + 1)}</kbd></div><div class="choice-title-row"><strong>${c.name}</strong>${pipsHtml}</div><span class="choice-desc">${c.desc || ''}</span>${pairHtml}${readyHtml}</div>`;
        const iconImg = el.querySelector?.('.choice-icon');
        if (iconImg) iconImg.onerror = () => iconImg.remove?.();
        let picked = false;
        let armed = false;
        let lastPointerUp = 0;
        const pick = (e) => {
          if (picked || sid !== modalSession || inGrace()) return;
          if (banishMode && !isBanishableChoice(c)) return;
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
      if (sid !== modalSession) return;
      if (rerollBtn) {
        if (onReroll && rerollsLeft > 0) {
          rerollBtn.hidden = false;
          rerollBtn.disabled = busyReroll;
          rerollBtn.textContent = `تعویض انتخاب‌ها (${fmt(rerollsLeft)})`;
        } else {
          rerollBtn.hidden = true;
        }
      }
      if (skipBtn) {
        if (skipsLeft > 0) {
          skipBtn.hidden = false;
          skipBtn.textContent = `گذر +۲۰ سکه (${fmt(skipsLeft)})`;
          skipBtn.onclick = () => {
            if (sid !== modalSession || inGrace() || skipsLeft <= 0) return;
            finishAction({ action: 'skip' });
          };
        } else {
          skipBtn.hidden = true;
          skipBtn.onclick = null;
        }
      }
      if (banishBtn) {
        const hasBanishable = currentChoices.some((c) => isBanishableChoice(c));
        if (banishesLeft > 0 && hasBanishable) {
          banishBtn.hidden = false;
          banishBtn.textContent = banishMode ? `لغو تبعید (${fmt(banishesLeft)})` : `تبعید (${fmt(banishesLeft)})`;
          banishBtn.classList?.toggle?.('is-active', banishMode);
          banishBtn.onclick = () => {
            if (sid !== modalSession || inGrace() || banishesLeft <= 0) return;
            banishMode = !banishMode;
            modal.classList?.toggle?.('is-banish-mode', banishMode);
            updateLevelupSub();
            currentChoices.forEach((c, idx) => {
              const btn = box.children?.[idx];
              if (!btn) return;
              const blocked = banishMode && !isBanishableChoice(c);
              btn.disabled = blocked;
              btn.classList?.toggle?.('is-no-banish', blocked);
            });
            updateRerollBtn();
          };
        } else {
          banishMode = false;
          modal.classList?.remove?.('is-banish-mode');
          banishBtn.hidden = true;
          banishBtn.onclick = null;
        }
      }
      if (adRerollBtn) {
        const showAdRr = Boolean(onAdReroll && rerollsLeft <= 0 && adRerollsLeft > 0);
        adRerollBtn.hidden = !showAdRr;
        adRerollBtn.disabled = busyReroll;
        if (showAdRr) {
          adRerollBtn.textContent = `بازچینی با تبلیغ (${fmt(adRerollsLeft)})`;
          adRerollBtn.onclick = async () => {
            if (sid !== modalSession || busyReroll || inGrace() || adRerollsLeft <= 0) return;
            busyReroll = true;
            updateRerollBtn();
            try {
              const next = await onAdReroll(currentChoices);
              if (sid !== modalSession || !modal.classList.contains('active')) return;
              if (next && Array.isArray(next.choices) && next.choices.length) {
                banishMode = false;
                modal.classList?.remove?.('is-banish-mode');
                currentChoices = next.choices;
                adRerollsLeft = Number.isFinite(next.adRerollsLeft) ? Math.max(0, next.adRerollsLeft) : Math.max(0, adRerollsLeft - 1);
                paintChoices();
              }
            } finally {
              if (sid === modalSession) {
                busyReroll = false;
                updateRerollBtn();
              }
            }
          };
        } else {
          adRerollBtn.onclick = null;
        }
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
            banishMode = false;
            modal.classList?.remove?.('is-banish-mode');
            currentChoices = next;
            rerollsLeft = Math.max(0, rerollsLeft - 1);
            paintChoices();
          } else if (next && Array.isArray(next.choices) && next.choices.length) {
            banishMode = false;
            modal.classList?.remove?.('is-banish-mode');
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
        if (isMoveOrSpace(e) || e.key === 'Enter' || keyIndexForEvent(e, 4) >= 0) {
          e.preventDefault?.();
        }
        return;
      }
      if (inGrace()) {
        if (isMoveOrSpace(e) || e.key === 'Enter' || keyIndexForEvent(e, 4) >= 0) {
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
      const idx = keyIndexForEvent(e, pickFns.length);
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
      // Resolve with the chosen object, action object (skip/banish), or null when cancelled.
      choiceResolve = (i, latestChoices) => {
        if (i && typeof i === 'object') return resolve(i);
        return resolve(i === null || i === undefined ? null : (latestChoices || choices)[i] ?? null);
      };
      showLevelUp(choices, opts);
    });
  }

  function clearPauseKeys() {
    if (pauseKeyHandler) {
      window.removeEventListener?.('keydown', pauseKeyHandler);
      pauseKeyHandler = null;
    }
  }

  function clearChestTimers() {
    if (chestRevealTimer !== null) {
      clearTimeout(chestRevealTimer);
      chestRevealTimer = null;
    }
    if (chestGraceTimer !== null) {
      clearTimeout(chestGraceTimer);
      chestGraceTimer = null;
    }
  }

  function clearChestKeys() {
    if (chestKeyHandler) {
      window.removeEventListener?.('keydown', chestKeyHandler);
      chestKeyHandler = null;
    }
    if (chestKeyupHandler) {
      window.removeEventListener?.('keyup', chestKeyupHandler);
      chestKeyupHandler = null;
    }
  }

  function cancelChest() {
    chestSession++;
    clearChestTimers();
    clearChestKeys();
    const modal = $('modal-chest');
    if (modal) {
      modal.hidden = true;
      modal.classList?.remove?.('active');
    }
    const skipBtn = $('btn-chest-skip');
    if (skipBtn) {
      skipBtn.hidden = true;
      skipBtn.onclick = null;
    }
    const okBtn = $('btn-chest-ok');
    if (okBtn) {
      okBtn.disabled = true;
      okBtn.onpointerdown = null;
      okBtn.onpointerleave = null;
      okBtn.onpointercancel = null;
      okBtn.onpointerup = null;
      okBtn.onclick = null;
    }
    const resolve = chestResolve;
    chestResolve = null;
    prevFocusBeforeModal?.focus?.();
    prevFocusBeforeModal = null;
    resolve?.();
  }

  function showChest(reward, opts = {}) {
    if (chestResolve) cancelChest();
    showPause(false);
    const sid = ++chestSession;
    prevFocusBeforeModal = document.activeElement || null;
    const modal = $('modal-chest');
    if (!modal) return Promise.resolve();
    modal.hidden = false;
    modal.classList?.add?.('active');

    const iconEl = $('chest-icon');
    if (iconEl) iconEl.innerHTML = chestSvg(24);
    const titleEl = $('chest-title');
    if (titleEl) titleEl.textContent = reward?.tierLabel || reward?.label || 'صندوقچه‌ی گنج';
    const coins = Math.max(0, Math.floor(Number(reward?.coins) || 0));
    const coinsEl = $('chest-coins');
    if (coinsEl) {
      coinsEl.hidden = coins <= 0;
      coinsEl.innerHTML = coins > 0 ? `<bdi dir="ltr">+${fmt(coins)}</bdi> سکه` : '';
    }

    const items = Array.isArray(reward?.items) ? reward.items : [];
    const itemsBox = $('chest-items');
    if (itemsBox) itemsBox.innerHTML = '';
    const skipBtn = $('btn-chest-skip');
    const okBtn = $('btn-chest-ok');
    const fwEl = modal.querySelector?.('.chest-fireworks');
    const canSkipCeremony = opts?.canSkip === true;
    const isBrowser = typeof window !== 'undefined' && typeof requestAnimationFrame === 'function';
    const reduced =
      opts?.reducedMotion === true ||
      !isBrowser ||
      (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    if (fwEl) fwEl.hidden = !(items.length >= 3 && !reduced);
    const stepDelayMs = items.length >= 5 ? 440 : items.length >= 3 ? 600 : 400;
    const graceMs = Number.isFinite(opts?.graceMs) ? Math.max(0, opts.graceMs) : (isBrowser ? 400 : 0);
    const requirePointerDown = typeof opts?.requirePointerDown === 'boolean' ? opts.requirePointerDown : (isBrowser || graceMs > 0);

    let revealed = 0;
    let revealDone = false;
    let graceOpenedAt = 0;
    let armedOk = false;
    let trustedKeyDismiss = false;
    let lastOkPointerUp = 0;

    const inGrace = () => !revealDone || (graceMs > 0 && Date.now() - graceOpenedAt < graceMs);

    const kindLabelOf = (item) => {
      if (item?.type === 'union') return 'ترکیب افسانه‌ای';
      if (item?.type === 'limit-break') return 'فرّ بی‌پایان';
      if (item?.type === 'evolution') return 'تکامل افسانه‌ای';
      if (item?.type === 'new-weapon') return 'سلاح جدید';
      if (item?.type === 'weapon') return 'ارتقای سلاح';
      if (item?.type === 'coin') return 'سکه';
      return 'توانایی';
    };

    const appendItem = (item) => {
      if (!itemsBox) return;
      const card = document.createElement('div');
      const extra =
        item?.type === 'union'
          ? ' union'
          : item?.type === 'limit-break'
            ? ' limit-break'
            : item?.type === 'evolution'
              ? ' evolution'
              : '';
      card.className = `chest-item${extra}`;
      const chestIconId = item?.type === 'coin'
        ? 'gold_bag'
        : item?.type === 'limit-break'
          ? (item?.weaponId || String(item?.id || '').split(':')[0])
          : item?.id;
      const chestArtSrc = resolveArtSrc({ kind: 'cards', id: chestIconId });
      const chestImgHtml = chestArtSrc
        ? `<img class="chest-item-icon" src="${chestArtSrc}" alt="" width="256" height="256" decoding="async" />`
        : '';
      const descHtml = item?.desc ? `<span class="chest-item-desc">${item.desc}</span>` : '';
      card.innerHTML = `${chestImgHtml}<div class="chest-item-body"><span class="chest-item-kind">${kindLabelOf(item)}</span><strong>${item?.name || ''}</strong>${descHtml}</div>`;
      const chestImg = card.querySelector?.('.chest-item-icon');
      if (chestImg) chestImg.onerror = () => chestImg.remove?.();
      itemsBox.appendChild(card);
    };

    const enableOk = () => {
      if (sid !== chestSession) return;
      if (okBtn) {
        okBtn.disabled = false;
        okBtn.focus?.();
      }
    };

    const finishReveal = () => {
      if (sid !== chestSession || revealDone) return;
      revealDone = true;
      if (chestRevealTimer !== null) {
        clearTimeout(chestRevealTimer);
        chestRevealTimer = null;
      }
      if (skipBtn) skipBtn.hidden = true;
      graceOpenedAt = Date.now();
      trustedKeyDismiss = false;
      if (graceMs > 0) {
        if (okBtn) okBtn.disabled = true;
        chestGraceTimer = setTimeout(() => {
          chestGraceTimer = null;
          enableOk();
        }, graceMs);
      } else {
        enableOk();
      }
    };

    const revealAllNow = () => {
      while (revealed < items.length) {
        appendItem(items[revealed++]);
      }
      finishReveal();
    };

    const scheduleNext = () => {
      if (sid !== chestSession || revealDone) return;
      if (revealed >= items.length) {
        finishReveal();
        return;
      }
      chestRevealTimer = setTimeout(() => {
        chestRevealTimer = null;
        if (sid !== chestSession || revealDone) return;
        appendItem(items[revealed++]);
        if (revealed >= items.length) finishReveal();
        else scheduleNext();
      }, stepDelayMs);
    };

    return new Promise((resolve) => {
      chestResolve = resolve;
      const dismiss = () => {
        if (sid !== chestSession || inGrace()) return;
        cancelChest();
      };

      if (okBtn) {
        okBtn.disabled = true;
        okBtn.onpointerdown = (e) => {
          if (sid !== chestSession || inGrace() || (e?.pointerType === 'mouse' && e.button !== 0)) {
            armedOk = false;
            return;
          }
          armedOk = true;
        };
        okBtn.onpointerleave = () => { armedOk = false; };
        okBtn.onpointercancel = () => { armedOk = false; };
        okBtn.onpointerup = (e) => {
          if (inGrace() || (e?.pointerType === 'mouse' && e.button !== 0)) {
            armedOk = false;
            e?.preventDefault?.();
            return;
          }
          if (requirePointerDown && !armedOk) {
            e?.preventDefault?.();
            return;
          }
          armedOk = false;
          lastOkPointerUp = Date.now();
          e?.preventDefault?.();
          dismiss();
        };
        okBtn.onclick = (e) => {
          if (inGrace()) {
            e?.preventDefault?.();
            return;
          }
          if (lastOkPointerUp && Date.now() - lastOkPointerUp < 450) return;
          if (requirePointerDown && e?.isTrusted === true) {
            if (e.detail === 0 && !trustedKeyDismiss) {
              e?.preventDefault?.();
              return;
            }
            if (e.detail > 0) {
              e?.preventDefault?.();
              return;
            }
          }
          trustedKeyDismiss = false;
          dismiss();
        };
      }

      if (skipBtn) {
        skipBtn.onclick = () => {
          if (sid !== chestSession || revealDone) return;
          revealAllNow();
        };
      }

      if (reduced || items.length <= 1) {
        if (skipBtn) skipBtn.hidden = true;
        revealAllNow();
      } else {
        appendItem(items[revealed++]);
        if (skipBtn) skipBtn.hidden = !canSkipCeremony;
        scheduleNext();
      }

      const isMoveOrSpace = (e) => {
        const code = e.code || '';
        const key = e.key || '';
        return (
          code === 'KeyW' || code === 'KeyA' || code === 'KeyS' || code === 'KeyD' ||
          code === 'Space' || key === ' ' ||
          code.startsWith('Arrow') || key.startsWith('Arrow')
        );
      };
      clearChestKeys();
      chestKeyHandler = (e) => {
        if (sid !== chestSession || modal.hidden) return;
        if (e.key === 'Tab') {
          trapFocus(e, modal);
          return;
        }
        if (e.repeat) {
          if (isMoveOrSpace(e) || e.key === 'Enter' || e.key === 'Escape') e.preventDefault?.();
          return;
        }
        if (!revealDone) {
          if (isMoveOrSpace(e) || e.key === 'Enter' || e.key === 'Escape') e.preventDefault?.();
          return;
        }
        if (inGrace()) {
          if (isMoveOrSpace(e) || e.key === 'Enter' || e.key === 'Escape') e.preventDefault?.();
          return;
        }
        if (e.key === 'Escape' || e.key === 'Enter' || e.code === 'Space' || e.key === ' ') {
          e.preventDefault?.();
          trustedKeyDismiss = true;
          dismiss();
          return;
        }
        if (isMoveOrSpace(e)) e.preventDefault?.();
      };
      chestKeyupHandler = (e) => {
        if (sid !== chestSession || modal.hidden) return;
        if ((e.code === 'Space' || e.key === ' ') && !trustedKeyDismiss) e.preventDefault?.();
      };
      window.addEventListener?.('keydown', chestKeyHandler);
      window.addEventListener?.('keyup', chestKeyupHandler);
    });
  }

  function clearArcanaGrace() {
    if (arcanaGraceTimer !== null) {
      clearTimeout(arcanaGraceTimer);
      arcanaGraceTimer = null;
    }
  }

  function clearArcanaKeys() {
    if (arcanaKeyHandler) {
      window.removeEventListener?.('keydown', arcanaKeyHandler);
      arcanaKeyHandler = null;
    }
    if (arcanaKeyupHandler) {
      window.removeEventListener?.('keyup', arcanaKeyupHandler);
      arcanaKeyupHandler = null;
    }
  }

  function cancelArcana() {
    arcanaSession++;
    clearArcanaGrace();
    clearArcanaKeys();
    const modal = $('modal-arcana');
    if (modal) {
      modal.hidden = true;
      modal.classList?.remove?.('active');
    }
    $('arcana-choices')?.classList?.remove?.('is-grace');
    const resolve = arcanaResolve;
    arcanaResolve = null;
    prevFocusBeforeModal?.focus?.();
    prevFocusBeforeModal = null;
    resolve?.(null);
  }

  function chooseArcana(cards, opts = {}) {
    if (arcanaResolve) cancelArcana();
    showPause(false);
    const list = Array.isArray(cards) ? cards : [];
    const modal = $('modal-arcana');
    const box = $('arcana-choices');
    if (!modal || !box || !list.length) return Promise.resolve(null);

    const sid = ++arcanaSession;
    prevFocusBeforeModal = document.activeElement || null;
    modal.hidden = false;
    modal.classList?.add?.('active');
    const iconEl = $('arcana-icon');
    if (iconEl) iconEl.innerHTML = scrollSvg(20);
    const subEl = $('arcana-sub');
    if (subEl) subEl.textContent = `یکی از ${fmt(list.length)} برگ کهن را برگزین · زمان‌های دریافت: ۰ / ۲۲۰ / ۴۲۰ ثانیه (سقف ۳ برگ)`;

    const isBrowser = typeof window !== 'undefined' && typeof requestAnimationFrame === 'function';
    const graceMs = Number.isFinite(opts?.graceMs) ? Math.max(0, opts.graceMs) : (isBrowser ? 400 : 0);
    const requirePointerDown = typeof opts?.requirePointerDown === 'boolean' ? opts.requirePointerDown : (isBrowser || graceMs > 0);
    const openedAt = Date.now();
    let trustedKeyPick = false;
    const pickFns = [];

    clearArcanaGrace();
    if (graceMs > 0) {
      box.classList?.add?.('is-grace');
      arcanaGraceTimer = setTimeout(() => {
        arcanaGraceTimer = null;
        if (sid === arcanaSession) box.classList?.remove?.('is-grace');
      }, graceMs);
    } else {
      box.classList?.remove?.('is-grace');
    }

    const inGrace = () => graceMs > 0 && Date.now() - openedAt < graceMs;

    return new Promise((resolve) => {
      arcanaResolve = resolve;
      const finishPick = (i) => {
        if (sid !== arcanaSession || modal.hidden) return;
        const chosen = list[i] ?? null;
        arcanaSession++;
        clearArcanaGrace();
        clearArcanaKeys();
        modal.hidden = true;
        modal.classList?.remove?.('active');
        box.classList?.remove?.('is-grace');
        const done = arcanaResolve;
        arcanaResolve = null;
        prevFocusBeforeModal?.focus?.();
        prevFocusBeforeModal = null;
        done?.(chosen);
      };

      box.innerHTML = '';
      list.forEach((c, i) => {
        const el = document.createElement('button');
        el.type = 'button';
        el.className = 'choice arcana';
        const arcArtSrc = resolveArtSrc({ kind: 'cards', id: c.id });
        const arcImgHtml = arcArtSrc
          ? `<img class="choice-icon" src="${arcArtSrc}" alt="" width="256" height="256" decoding="async" />`
          : '';
        el.innerHTML = `${arcImgHtml}<div class="choice-body"><span class="choice-kind">${fmt(i + 1)} · برگ کهن</span><strong>${c.name || c.id}</strong><span class="choice-desc">${c.desc || ''}</span></div>`;
        const arcImg = el.querySelector?.('.choice-icon');
        if (arcImg) arcImg.onerror = () => arcImg.remove?.();
        let picked = false;
        let armed = false;
        let lastPointerUp = 0;
        const pick = (e) => {
          if (picked || sid !== arcanaSession || inGrace()) return;
          picked = true;
          e?.preventDefault?.();
          finishPick(i);
        };
        pickFns.push(pick);
        el.addEventListener('pointerdown', (e) => {
          if (sid !== arcanaSession || inGrace() || (e?.pointerType === 'mouse' && e.button !== 0)) {
            armed = false;
            return;
          }
          armed = true;
        });
        el.addEventListener('pointerleave', () => { armed = false; });
        el.addEventListener('pointercancel', () => { armed = false; });
        el.addEventListener('pointerup', (e) => {
          if (inGrace() || (e?.pointerType === 'mouse' && e.button !== 0)) {
            armed = false;
            e?.preventDefault?.();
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

      const isMoveOrSpace = (e) => {
        const code = e.code || '';
        const key = e.key || '';
        return (
          code === 'KeyW' || code === 'KeyA' || code === 'KeyS' || code === 'KeyD' ||
          code === 'Space' || key === ' ' ||
          code.startsWith('Arrow') || key.startsWith('Arrow')
        );
      };
      clearArcanaKeys();
      arcanaKeyHandler = (e) => {
        if (sid !== arcanaSession || modal.hidden) return;
        if (e.key === 'Tab') {
          trapFocus(e, modal);
          return;
        }
        if (e.key === 'Escape') {
          e.preventDefault?.();
          box.children[0]?.focus?.();
          return;
        }
        if (e.repeat || inGrace()) {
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
        const idx =
          e.key === '1' || e.key === '۱' || e.code === 'Digit1' || e.code === 'Numpad1'
            ? 0
            : e.key === '2' || e.key === '۲' || e.code === 'Digit2' || e.code === 'Numpad2'
              ? 1
              : e.key === '3' || e.key === '۳' || e.code === 'Digit3' || e.code === 'Numpad3'
                ? 2
                : e.key === '4' || e.key === '۴' || e.code === 'Digit4' || e.code === 'Numpad4'
                  ? 3
                  : -1;
        if (idx >= 0 && pickFns[idx]) {
          e.preventDefault?.();
          pickFns[idx](e);
        }
      };
      arcanaKeyupHandler = (e) => {
        if (sid !== arcanaSession || modal.hidden) return;
        if ((e.code === 'Space' || e.key === ' ') && !trustedKeyPick) e.preventDefault?.();
      };
      window.addEventListener?.('keydown', arcanaKeyHandler);
      window.addEventListener?.('keyup', arcanaKeyupHandler);
    });
  }

  function renderPauseArcana(list = activeArcana) {
    const box = $('pause-arcana');
    if (!box) return;
    const items = Array.isArray(list) ? list.filter((a) => a && (a.name || a.id)) : [];
    if (!items.length) {
      box.hidden = true;
      box.innerHTML = '';
      return;
    }
    box.hidden = false;
    box.innerHTML = `<div class="pause-arcana-title">${scrollSvg(14)}<span>متون شاهنامه فعال</span></div><div class="pause-arcana-list">${items
      .map((a) => `<span class="pause-arcana-chip"><strong>${a.name || a.id}</strong>${a.desc ? `<span>${a.desc}</span>` : ''}</span>`)
      .join('')}</div>`;
  }

  function setActiveArcana(list) {
    activeArcana = Array.isArray(list) ? list : [];
    renderPauseArcana(activeArcana);
  }

  function showPause(paused, arcanaList) {
    if (Array.isArray(arcanaList)) activeArcana = arcanaList;
    const el = $('modal-pause');
    if (!el) return;
    const isPaused = Boolean(paused);
    if (
      isPaused &&
      ($('modal-levelup')?.classList?.contains('active') ||
        $('modal-chest')?.classList?.contains('active') ||
        $('modal-arcana')?.classList?.contains('active'))
    ) return;
    if (isPaused) {
      updateSoundButton();
      updateVerseCardsButton();
      updateMusicControls();
      updateJuiceButtons();
      renderPauseArcana(activeArcana);
    }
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
    cancelChest();
    cancelArcana();
    showPause(false);
    showBossWarning('', false);
    hideBossBanner();
    hideBossHud();
    nav ? nav.go('result') : show('result');
    const isBrowser = typeof window !== 'undefined' && typeof requestAnimationFrame === 'function';
    const graceMs = Number.isFinite(opts?.graceMs) ? Math.max(0, opts.graceMs) : (isBrowser ? 500 : 0);
    resultGraceUntil = graceMs > 0 ? Date.now() + graceMs : 0;
    resultRepeatHandler = typeof opts.campaign?.onRepeatKhan === 'function' ? opts.campaign.onRepeatKhan : null;
    const isDaily = !!opts.daily;
    const attacker = opts.lastAttacker || world.lastAttacker || '';
    const titleText = isDaily ? (world.won ? 'چالش روزانه: پیروزی!' : 'چالش روزانه') : world.won ? 'پیروزی!' : `${heroName()} از پا درآمد`;
    $('res-title').innerHTML = `${world.won ? crownSvg(26) : skullSvg(24)}<span>${titleText}</span>`;
    const resVerse = $('res-verse');
    if (resVerse) {
      const couplet = opts.endingVerse || selectEndingVerse(world.won, data?.verses);
      if (Array.isArray(couplet) && couplet.length === 2) {
        resVerse.hidden = false;
        resVerse.innerHTML = `<span>${couplet[0]}</span><span>${couplet[1]}</span>`;
      } else {
        resVerse.hidden = true;
        resVerse.innerHTML = '';
      }
    }
    const subParts = [];
    if (isDaily && opts.daily.name) subParts.push(opts.daily.name);
    if (world.won) {
      subParts.push('اکوان دیو شکست خورد');
    } else {
      if (attacker) subParts.push(`ضربه‌ی آخر: ${attacker}`);
      subParts.push(`${clock(world.time)} دوام آوردی`);
    }
    const resSub = $('res-sub');
    if (resSub) {
      const stageLabel = world.stage?.name || data?.stages?.[world.stage?.id]?.name || 'دژ سپید';
      const evoText = Number.isFinite(world.firstEvoTime) ? `نخستین تکامل: ${clock(world.firstEvoTime)}` : 'بدون تکامل';
      subParts.push(`${heroName()} · ${stageLabel}`);
      subParts.push(`سطح ${fmt(world.hero?.level || 1)} · ${evoText}`);
      resSub.textContent = subParts.join(' · ');
      if (opts.relicAwarded) {
        resSub.innerHTML = `${resSub.textContent}<span class="res-relic">یادگار پهلوان <bdi dir="ltr">+۱</bdi> دریافت شد</span>`;
      }
    }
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
    const dblBtn = $('btn-double-coins');
    if (dblBtn) {
      if (typeof opts.onDoubleCoins === 'function') {
        dblBtn.hidden = false;
        dblBtn.disabled = false;
        dblBtn.textContent = 'دوبرابر کردن سکه (تبلیغ اختیاری)';
        dblBtn.onclick = async () => {
          if (inResultGrace()) return;
          dblBtn.disabled = true;
          const added = await opts.onDoubleCoins();
          if (added > 0) {
            $('res-coins').textContent = `+${fmt(coinsEarned + added)}`;
            dblBtn.textContent = 'دوبرابر شد!';
            renderHome({ readOnly: true });
          } else {
            dblBtn.disabled = false;
          }
        };
      } else {
        dblBtn.hidden = true;
        dblBtn.onclick = null;
      }
    }
    const nextKhanBtn = $('btn-next-khan');
    const againBtn = $('btn-again');
    const hasNextKhan = Boolean(opts.campaign?.hasNextKhan && typeof opts.campaign.onNextKhan === 'function');
    if (nextKhanBtn) {
      if (hasNextKhan) {
        nextKhanBtn.hidden = false;
        nextKhanBtn.classList?.add?.('primary');
        nextKhanBtn.classList?.remove?.('secondary');
        nextKhanBtn.onclick = () => {
          if (inResultGrace()) return;
          lastMode = 'campaign';
          opts.campaign.onNextKhan();
        };
      } else {
        nextKhanBtn.hidden = true;
        nextKhanBtn.onclick = null;
      }
    }
    if (againBtn) {
      if (hasNextKhan) {
        againBtn.classList?.remove?.('primary');
        againBtn.classList?.add?.('secondary');
        againBtn.textContent = 'تکرار همین خوان';
      } else {
        againBtn.classList?.add?.('primary');
        againBtn.classList?.remove?.('secondary');
        againBtn.textContent = 'دوباره';
      }
    }
    const backDastanBtn = $('btn-back-dastan');
    if (backDastanBtn) {
      if (opts.campaign && typeof opts.campaign.onBackDastan === 'function') {
        backDastanBtn.hidden = false;
        backDastanBtn.onclick = () => {
          if (inResultGrace()) return;
          opts.campaign.onBackDastan();
        };
      } else {
        backDastanBtn.hidden = true;
        backDastanBtn.onclick = null;
      }
    }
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
          const tierCls = w.union ? ' union' : w.evolved ? ' evolved' : '';
          const lb = (w.limitBreak || 0) > 0 ? ` <bdi dir="ltr">+${fmt(w.limitBreak)}</bdi>` : '';
          return `<span class="res-weapon${w.level >= max ? ' maxed' : ''}${tierCls}">${w.evolvedName || weaponName(w.id)} <span>سطح</span> <b>${fmt(w.level)}${lb}</b></span>`;
        })
        .join('');
    }
    const lmEl = $('res-landmarks');
    if (lmEl) {
      const foundLm = Math.max(0, Math.floor(Number(opts.landmarksFound ?? world.landmarksFound) || 0));
      const affixKills = Math.max(0, Math.floor(Number(opts.affixKills ?? world.affixKills) || 0));
      const propBreaks = Math.max(0, Math.floor(Number(opts.propBreaks ?? world.propBreaks) || 0));
      lmEl.hidden = !opts.landmarksFound && foundLm === 0 && affixKills === 0 && propBreaks === 0 && !opts.showLandmarks;
      if (!lmEl.hidden || !isDaily) {
        lmEl.hidden = false;
        const parts = [`نقاط مخفی کشف‌شده: ${fmt(foundLm)}`];
        if (affixKills > 0) parts.push(`الیت پیشونددار: ${fmt(affixKills)}`);
        if (propBreaks > 0) parts.push(`اشیای شکسته: ${fmt(propBreaks)}`);
        lmEl.textContent = parts.join(' · ');
      }
    }
    const dmgBox = $('res-weapon-dmg');
    if (dmgBox) {
      const dmgMap = opts.weaponDamage && typeof opts.weaponDamage === 'object' ? opts.weaponDamage : null;
      const entries = dmgMap
        ? Object.entries(dmgMap)
            .filter(([, v]) => Number(v) > 0)
            .sort((a, b) => Number(b[1]) - Number(a[1]))
        : [];
      if (!entries.length) {
        dmgBox.hidden = true;
        dmgBox.innerHTML = '';
      } else {
        const maxD = Math.max(1, Number(entries[0][1]) || 1);
        dmgBox.hidden = false;
        dmgBox.innerHTML = `<div class="res-dmg-title">جام جم: آسیب هر سلاح</div>${entries
          .map(([wid, val]) => {
            const pct = Math.max(4, Math.min(100, Math.round((Number(val) / maxD) * 100)));
            return `<div class="res-dmg-row"><div class="res-dmg-head"><span>${weaponName(wid)}</span><strong>${fmt(Math.round(Number(val)))}</strong></div><div class="res-dmg-bar"><div class="res-dmg-fill" style="width:${pct}%"></div></div></div>`;
          })
          .join('')}`;
      }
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
    onTap($('btn-again'), () => {
      if (inResultGrace()) return;
      if (typeof resultRepeatHandler === 'function') {
        lastMode = 'campaign';
        resultRepeatHandler();
        return;
      }
      startFromMenu(lastMode);
    });
    const daily = $('btn-daily');
    if (daily) {
      onTap(daily, () => startFromMenu('daily'));
    }
    onTap($('btn-home'), () => {
      if (nav?.current?.() === 'result' && inResultGrace()) return;
      goHome();
    });
    const shareBtn = $('btn-share');
    if (shareBtn) {
      onTap(shareBtn, async () => {
        if (inResultGrace()) return;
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
    const toggleSound = () => {
      save.sound = !save.sound;
      writeSave(save);
      updateSoundButton();
      onSoundToggle?.(save.sound);
    };
    const toggleVerse = () => {
      const s = ensureSettings();
      s.verseCards = !(s.verseCards !== false);
      writeSave(save);
      updateVerseCardsButton();
    };
    const toggleMusic = () => {
      const s = ensureSettings();
      s.music = !(s.music !== false);
      writeSave(save);
      updateMusicControls();
      onMusicToggle?.(s.music);
    };
    const bindRange = (id, key, fallback, cb) => {
      const slider = $(id);
      if (!slider) return;
      const apply = () => {
        const s = ensureSettings();
        const raw = Number(slider.value);
        const vol = Number.isFinite(raw) ? Math.max(0, Math.min(1, raw / 100)) : fallback;
        s[key] = vol;
        writeSave(save);
        updateMusicControls();
        cb?.(vol);
      };
      slider.addEventListener('input', apply);
      slider.addEventListener('change', apply);
    };
    for (const id of ['btn-sound', 'btn-pause-sfx']) {
      const el = $(id);
      if (el) el.onclick = toggleSound;
    }
    for (const id of ['btn-verse-cards', 'btn-pause-verse']) {
      const el = $(id);
      if (el) el.onclick = toggleVerse;
    }
    for (const id of ['btn-music', 'btn-pause-music']) {
      const el = $(id);
      if (el) el.onclick = toggleMusic;
    }
    const toggleVoice = () => {
      const s = ensureSettings();
      s.voiceStingers = s.voiceStingers === false;
      writeSave(save);
      updateMusicControls();
    };
    for (const id of ['btn-voice', 'btn-pause-voice']) {
      const el = $(id);
      if (el) el.onclick = toggleVoice;
    }
    const toggleBattleTrack = () => {
      const s = ensureSettings();
      s.battleTrack = s.battleTrack === 'extra' ? 'default' : 'extra';
      writeSave(save);
      updateMusicControls();
      onBattleTrackChange?.(s.battleTrack);
    };
    for (const id of ['btn-battle-track', 'btn-pause-battle-track']) {
      const el = $(id);
      if (el) el.onclick = toggleBattleTrack;
    }
    const posterClose = $('btn-poster-close');
    const posterModal = $('modal-poster');
    if (posterClose && posterModal) {
      posterClose.onclick = () => { posterModal.hidden = true; };
      posterModal.addEventListener?.('click', (e) => {
        if (e?.target === posterModal) posterModal.hidden = true;
      });
    }
    bindRange('music-volume', 'musicVolume', 0.35, onMusicVolume);
    bindRange('pause-music-volume', 'musicVolume', 0.35, onMusicVolume);
    bindRange('sfx-volume', 'sfxVolume', 0.9, onSfxVolume);
    bindRange('pause-sfx-volume', 'sfxVolume', 0.9, onSfxVolume);
    for (const [id, key] of [['btn-pause-dmgnums', 'damageNumbers'], ['btn-pause-shake', 'screenShake'], ['btn-pause-lowhp', 'lowHpFx'], ['btn-pause-minimap', 'minimap'], ['btn-pause-hazards', 'envHazards'], ['btn-pause-mockads', 'mockAds']]) {
      const el = $(id);
      if (!el) continue;
      el.onclick = () => {
        const s = ensureSettings();
        s[key] = key === 'mockAds' ? s[key] !== true : s[key] === false;
        writeSave(save);
        updateJuiceButtons();
        window.__game?.syncSettings?.(s);
        renderHome({ readOnly: true });
      };
    }
    updateSoundButton();
    updateVerseCardsButton();
    updateMusicControls();
    updateJuiceButtons();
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

  let milestoneTimer = null;
  function showMilestone(text) {
    const el = $('milestone-badge');
    if (!el) return;
    if (milestoneTimer !== null) {
      clearTimeout(milestoneTimer);
      milestoneTimer = null;
    }
    el.textContent = text;
    el.hidden = false;
    milestoneTimer = setTimeout(() => {
      milestoneTimer = null;
      el.hidden = true;
    }, 1800);
  }

  async function showAdWithUi(placement, ctx = {}) {
    const modal = $('modal-ad-countdown');
    const txt = $('ad-countdown-text');
    const cancelBtn = $('btn-ad-cancel');
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    if (modal && ctx?.save?.settings?.mockAds === true) {
      modal.hidden = false;
      modal.classList.remove('hidden');
    }
    if (cancelBtn) {
      cancelBtn.onclick = () => ctrl?.abort();
    }
    try {
      const res = await showRewardedAd(placement, {
        ...ctx,
        signal: ctrl?.signal,
        onCountdown: (sec) => {
          if (txt) txt.textContent = sec > 0 ? `دریافت جایزه تا ${fmt(sec)} ثانیه دیگر...` : 'انجام شد!';
        },
      });
      return res;
    } finally {
      if (modal) {
        modal.hidden = true;
        modal.classList.add('hidden');
      }
      if (cancelBtn) cancelBtn.onclick = null;
    }
  }

  function showRevivePrompt() {
    const modal = $('modal-revive');
    const okBtn = $('btn-revive-ad');
    const skipBtn = $('btn-revive-skip');
    if (!modal || !okBtn || !skipBtn) return Promise.resolve(false);
    modal.hidden = false;
    modal.classList.remove('hidden');
    return new Promise((resolve) => {
      const done = (val) => {
        modal.hidden = true;
        modal.classList.add('hidden');
        okBtn.onclick = null;
        skipBtn.onclick = null;
        resolve(val);
      };
      okBtn.onclick = () => done(true);
      skipBtn.onclick = () => done(false);
    });
  }

  return { show, renderHome, renderHud, choose, cancelChoose, showLevelUp, showChest, cancelChest, chooseArcana, cancelArcana, setActiveArcana, showResult, showPause, showError, showBossWarning, showMilestone, showRevivePrompt, showAdWithUi, setPostFxState, setPostFxSupported, setTab, bind, fmt, clock };
}
