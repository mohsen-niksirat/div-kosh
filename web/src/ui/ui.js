// UI: home screen, HUD, level-up modal, result screen, meta upgrades.
// Uses DOM for menus (text-heavy) and canvas only for the game.

import { writeSave, recordRun, makeRun } from '../core/save.js';
import { renderRecords } from './records.js';
import { applyRun as applyQuestRun, questKey } from '../game/quests.js';
import { renderQuests } from './quests.js';
import { applyRunToStreak } from '../game/streak.js';
import { renderStreak } from './streak.js';

// Persian names for weapon ids (fallback when data.weapons has no entry).
const WEAPON_NAMES = { mace: 'گرز', bow: 'کمان', dagger: 'خنجر', simorgh: 'سیمرغ', spear: 'نیزه', lanceshield: 'نیزه و سپر' };
const MAX_FURY_CHARGES = 3;

export function createUI({ save, data, nav, getHeroId = () => 'rostam', isHeroUnlocked = () => true, onSelectHero, onPlay, onMetaBuy, onSoundToggle }) {
  const $ = (id) => document.getElementById(id);
  const screens = {
    home: $('screen-home'),
    game: $('screen-game'),
    result: $('screen-result'),
  };
  let currentChoices = null;
  let choiceResolve = null;

  function show(name) {
    for (const [k, el] of Object.entries(screens)) el.classList.toggle('active', k === name);
  }

  /** Screen change that also keeps the browser history in sync (see core/nav.js). */
  function goTo(name) {
    nav?.go(name);
    if (!nav) show(name);
  }

  function fmt(n) {
    return Number(n || 0).toLocaleString('fa-IR');
  }

  /** m:ss clock with Persian digits */
  function clock(t) {
    const s = Math.floor(t);
    return `${fmt(Math.floor(s / 60))}:${fmt(String(s % 60).padStart(2, '0'))}`;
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

  function renderHome() {
    $('coins').textContent = fmt(save.coins);
    $('best').textContent = fmt(save.bestScore);
    $('best-time').textContent = clock(save.bestTime);
    $('total-kills').textContent = fmt(save.totalKills);
    renderHeroPicker();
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
        : `<span class="meta-next">سطح بعد: ${metaEffect(u, lv + 1)} — <b>${fmt(cost)} سکه</b></span>`;
      row.innerHTML = `
        <div class="meta-info">
          <strong>${u.name}</strong>
          <span class="meta-effect">${effect}</span>
          ${next}
        </div>
        <div class="meta-buy">
          <span class="meta-lv">${'●'.repeat(lv)}${'○'.repeat(u.maxLevel - lv)}</span>
          <button class="btn small" ${maxed || !affordable ? 'disabled' : ''}>${maxed ? 'کامل' : `${fmt(cost)} سکه`}</button>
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
    // records section (personal bests + best runs); guarded until index.html adds it
    const records = $('records');
    if (records) renderRecords(save, records, data);
    // daily quests panel (guarded; the renderer loads web/data/quests.json itself)
    const questsEl = $('quests');
    if (questsEl) renderQuests(save, questsEl, { onClaim: () => renderHome() });
    // daily streak + weekly reward panel (guarded; renderer injects its own scoped styles)
    const streakEl = $('streak');
    if (streakEl) renderStreak(save, streakEl, { onClaim: () => { writeSave(save); renderHome(); } });
  }

  function renderHeroPicker() {
    const box = $('hero-picker');
    if (!box) return;
    const current = getHeroId();
    box.innerHTML = '';
    for (const hero of Object.values(data.heroes || {})) {
      const unlocked = isHeroUnlocked(hero.id);
      const selected = hero.id === current;
      const unlockDef = data.meta.upgrades.find((u) => u.id === `unlock_${hero.id}`);
      const card = document.createElement('div');
      card.className = `hero-card${selected ? ' selected' : ''}${unlocked ? '' : ' locked'}`;
      card.style.setProperty('--hero-color', hero.color);
      if (selected) card.setAttribute('aria-checked', 'true');
      else card.setAttribute('aria-checked', 'false');
      card.innerHTML = `
        <div class="hero-badge" aria-hidden="true"></div>
        <div class="hero-info">
          <strong>${hero.name}</strong>
          <span class="hero-title">${hero.title}</span>
          <span class="hero-traits">${fmt(hero.maxHp)} جان · سرعت ${fmt(hero.speed)} · ${weaponName(hero.startWeapon)}</span>
          <span class="hero-special">قوّت ویژه: ${hero.special.name}</span>
        </div>`;
      if (!unlocked && unlockDef) {
        const cost = Math.round(unlockDef.baseCost * Math.pow(unlockDef.costGrowth, metaLevel(unlockDef)));
        const affordable = save.coins >= cost;
        const btn = document.createElement('button');
        btn.className = 'btn small';
        btn.disabled = !affordable;
        btn.textContent = `بازکردن با ${fmt(cost)} سکه`;
        btn.onclick = () => {
          if (save.coins < cost) return;
          save.coins -= cost;
          save.meta[unlockDef.id] = 1;
          writeSave(save);
          renderHome();
        };
        card.appendChild(btn);
      } else if (!selected) {
        card.tabIndex = 0;
        card.setAttribute('role', 'button');
        card.onclick = () => onSelectHero?.(hero.id);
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
    // the special button shows fury for Rostam, the charge dash for Sohrab,
    // and the whirling shield for Gordafarid
    const isCharge = !!h.charge;
    const isWhirl = !!h.whirl;
    const sp = isWhirl ? h.whirl : isCharge ? h.charge : f;
    const charges = sp.charges;
    const active = sp.active;
    const maxCharges = isWhirl ? 2 : isCharge ? 3 : MAX_FURY_CHARGES;
    $('hud-fury-face').textContent = isWhirl ? '🛡' : isCharge ? '🐎' : active ? '🔥' : '⚔️';
    $('hud-fury').classList.toggle('active', active);
    $('hud-fury').classList.toggle('empty', charges <= 0 && !active);
    $('hud-fury').classList.toggle('cooling', (isCharge || isWhirl) && !active && sp.cooldown > 0);
    $('hud-fury-count').textContent = '●'.repeat(Math.max(0, charges)) + '○'.repeat(Math.max(0, maxCharges - charges));
    const btn = $('hud-fury');
    btn.title = isWhirl ? 'سپر گردان گردآفرید' : isCharge ? 'یال‌تازان سهراب' : 'خشم رستم';
    btn.setAttribute('aria-label', btn.title);
    // weapon chips under the XP bar (rebuilt only when the set or a level changes)
    const box = $('hud-weapons');
    if (box) {
      const key = h.weapons.map((w) => `${w.id}:${w.level}`).join('|');
      if (box.dataset.key !== key) {
        box.dataset.key = key;
        box.innerHTML = h.weapons
          .map((w) => `<span class="hud-weapon">${weaponName(w.id)} <b>سطح ${fmt(w.level)}</b></span>`)
          .join('');
      }
    }
  }

  function showLevelUp(choices) {
    currentChoices = choices;
    const modal = $('modal-levelup');
    modal.classList.add('active');
    const box = $('levelup-choices');
    box.innerHTML = '';
    choices.forEach((c, i) => {
      const el = document.createElement('button');
      el.className = 'choice';
      el.innerHTML = `<span class="choice-kind">${c.type === 'new-weapon' ? 'سلاح جدید' : c.type === 'weapon' ? 'ارتقای سلاح' : 'توانایی'}</span><strong>${c.name}</strong><span>${c.desc}</span>`;
      let picked = false;
      const pick = (e) => {
        if (picked) return;
        picked = true;
        e.preventDefault();
        modal.classList.remove('active');
        choiceResolve?.(i);
        choiceResolve = null;
      };
      el.addEventListener('pointerup', pick);
      el.addEventListener('click', pick);
      box.appendChild(el);
    });
  }

  function choose(choices) {
    showLevelUp(choices);
    return new Promise((resolve) => {
      // resolve with the chosen object (not its index) — main.js passes it to applyChoice
      choiceResolve = (i) => resolve(choices[i]);
    });
  }

  function showResult(world, coinsEarned, isBest, opts = {}) {
    // history push happens here (main.js is frozen): pure record + one write
    recordRun(save, makeRun(world, coinsEarned));
    // daily quests: progress from this run (level/bossKills live on the world, not on the run record)
    applyQuestRun(save, { ...makeRun(world, coinsEarned), level: world.hero?.level, bossKills: world.bossKills }, questKey());
    applyRunToStreak(save); // daily streak: this run counts as today's play
    writeSave(save);
    nav ? nav.go('result') : show('result');
    const isDaily = !!opts.daily;
    $('res-title').textContent = isDaily ? (world.won ? 'چالش روزانه: پیروزی!' : 'چالش روزانه') : world.won ? 'پیروزی!' : `${heroName()} از پا درآمد`;
    $('res-sub').textContent = (isDaily ? `${opts.daily.name} · ` : '') + (world.won ? 'اکوان دیو شکست خورد' : `${clock(world.time)} دوام آوردی`);
    $('res-kills').textContent = fmt(world.kills);
    $('res-time').textContent = clock(world.time);
    $('res-score').textContent = fmt(opts.score ?? Math.floor(world.score));
    $('res-coins').textContent = `+${fmt(coinsEarned)}`;
    $('res-best').style.display = isBest ? 'block' : 'none';
    // compact list of weapons acquired this run, with their levels
    const box = $('res-weapons');
    if (box) {
      const list = world.hero?.weapons || [];
      box.hidden = list.length === 0;
      box.innerHTML = list
        .map((w) => {
          const max = weaponMax(w.id);
          return `<span class="res-weapon${w.level >= max ? ' maxed' : ''}">${weaponName(w.id)} <span>سطح</span> <b>${fmt(w.level)}</b></span>`;
        })
        .join('');
    }
    renderHome();
  }

  function bind() {
    // pointerup fires instantly on touch (no 300ms click delay); click stays for keyboard/mouse
    const onTap = (el, fn) => {
      if (!el) return;
      let fired = false;
      el.addEventListener('pointerdown', () => { fired = false; });
      el.addEventListener('pointerup', (e) => {
        if (fired) return;
        fired = true;
        e.preventDefault();
        fn(e);
      });
      el.addEventListener('click', (e) => {
        if (fired) return;
        fired = true;
        fn(e);
      });
    };
    onTap($('btn-play'), onPlay);
    onTap($('btn-again'), onPlay);
    const daily = $('btn-daily');
    if (daily) onTap(daily, () => onPlay('daily'));
    onTap($('btn-home'), () => {
      nav?.home();
      show('home');
      renderHome();
    });
    $('btn-sound').onclick = () => {
      save.sound = !save.sound;
      writeSave(save);
      $('btn-sound').textContent = save.sound ? '🔊 صدا' : '🔇 بی‌صدا';
      onSoundToggle?.(save.sound);
    };
    $('btn-sound').textContent = save.sound ? '🔊 صدا' : '🔇 بی‌صدا';
    onTap($('hud-fury'), () => window.__game?.activateSpecial?.());
  }

  return { show, renderHome, renderHud, choose, showResult, bind, fmt, clock };
}
