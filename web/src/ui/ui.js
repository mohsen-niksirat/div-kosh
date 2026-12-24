// UI: home screen, HUD, level-up modal, result screen, meta upgrades.
// Uses DOM for menus (text-heavy) and canvas only for the game.

import { writeSave } from '../core/save.js';

export function createUI({ save, data, onPlay, onMetaBuy, onSoundToggle }) {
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

  function fmt(n) {
    return Number(n || 0).toLocaleString('fa-IR');
  }

  function renderHome() {
    $('coins').textContent = fmt(save.coins);
    $('best').textContent = fmt(save.bestScore);
    $('best-time').textContent = `${Math.floor(save.bestTime / 60)}:${String(Math.floor(save.bestTime % 60)).padStart(2, '0')}`;
    $('total-kills').textContent = fmt(save.totalKills);
    const list = $('meta-list');
    list.innerHTML = '';
    for (const u of data.meta.upgrades) {
      const lv = save.meta[u.id] || 0;
      const cost = Math.round(u.baseCost * Math.pow(u.costGrowth, lv));
      const row = document.createElement('div');
      row.className = 'meta-row' + (lv >= u.maxLevel ? ' maxed' : '');
      row.innerHTML = `
        <div class="meta-info"><strong>${u.name}</strong><span>${u.desc}</span></div>
        <div class="meta-lv">${'●'.repeat(lv)}${'○'.repeat(u.maxLevel - lv)}</div>
        <button class="btn small" ${lv >= u.maxLevel || save.coins < cost ? 'disabled' : ''}>${lv >= u.maxLevel ? 'کامل' : `${fmt(cost)} سکه`}</button>`;
      row.querySelector('button').onclick = () => {
        if (lv >= u.maxLevel || save.coins < cost) return;
        save.coins -= cost;
        save.meta[u.id] = lv + 1;
        writeSave(save);
        renderHome();
      };
      list.appendChild(row);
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
    $('hud-fury-face').textContent = f.active ? '🔥' : '⚔️';
    $('hud-fury').classList.toggle('active', f.active);
    $('hud-fury').classList.toggle('empty', f.charges <= 0 && !f.active);
    const charges = 3;
    $('hud-fury-count').textContent = '●'.repeat(f.charges) + '○'.repeat(Math.max(0, charges - f.charges));
  }

  function clock(t) {
    const s = Math.floor(t);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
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
      el.onclick = () => {
        modal.classList.remove('active');
        choiceResolve?.(i);
        choiceResolve = null;
      };
      box.appendChild(el);
    });
  }

  function choose(choices) {
    showLevelUp(choices);
    return new Promise((resolve) => {
      choiceResolve = resolve;
    });
  }

  function showResult(world, coinsEarned, isBest) {
    show('result');
    $('res-title').textContent = world.won ? 'پیروزی!' : 'رستم از پا درآمد';
    $('res-sub').textContent = world.won ? 'اکوان دیو شکست خورد' : `${clock(world.time)} دوام آوردی`;
    $('res-kills').textContent = fmt(world.kills);
    $('res-time').textContent = clock(world.time);
    $('res-score').textContent = fmt(Math.floor(world.score));
    $('res-coins').textContent = `+${fmt(coinsEarned)}`;
    $('res-best').style.display = isBest ? 'block' : 'none';
    renderHome();
  }

  function bind() {
    $('btn-play').onclick = onPlay;
    $('btn-again').onclick = onPlay;
    $('btn-home').onclick = () => {
      show('home');
      renderHome();
    };
    $('btn-sound').onclick = () => {
      save.sound = !save.sound;
      writeSave(save);
      $('btn-sound').textContent = save.sound ? '🔊 صدا' : '🔇 بی‌صدا';
      onSoundToggle?.(save.sound);
    };
    $('btn-sound').textContent = save.sound ? '🔊 صدا' : '🔇 بی‌صدا';
    $('hud-fury').onclick = () => window.__game?.activateFury();
  }

  return { show, renderHome, renderHud, choose, showResult, bind, fmt, clock };
}
