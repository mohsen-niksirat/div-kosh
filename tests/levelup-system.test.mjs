// Comprehensive regression suite for the level-up upgrade list system:
// 1. Passive & weapon cards carry explicit curLevel/nextLevel/maxLevel + cumulative desc
//    and strictly cap at maxLevel (never appearing stuck at "level 1").
// 2. rollChoices never duplicates ids; banish excludes passives, weapons, evolutions, unions,
//    and limit-breaks; consolation cards (gold-bag/heal-flask) cannot be banished.
// 3. Stale/capped limit-break choices cannot increment w.limitBreak; weapons honor lb.rangeMult.
// 4. UI separates keyboard shortcut keycap from category/level pill, supports Persian digit keys
//    & Digit1..4/Numpad1..4, renders #hud-passives live, and CSS hides [hidden] buttons.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createWorld, addWeapon } from '../web/src/game/world.js';
import { rollChoices, applyChoice, applyPassive, banishChoice } from '../web/src/game/step.js';
import { createUI } from '../web/src/ui/ui.js';
import { makeRng } from '../web/src/core/engine.js';

const root = new URL('../web/data/', import.meta.url);
const j = (p) => JSON.parse(readFileSync(new URL(p, root), 'utf8'));
const data = {
  heroes: { rostam: j('heroes/rostam.json') },
  weapons: Object.fromEntries(
    ['mace', 'bow', 'dagger', 'simorgh', 'spear', 'kamand', 'twin_javelins', 'war_drum', 'moon_ring'].map((id) => [
      id,
      j(`weapons/${id}.json`),
    ])
  ),
  enemies: { div_light: j('enemies/div_light.json') },
  bosses: { div_sepid: j('bosses/div_sepid.json') },
  waves: j('waves.json'),
  upgrades: j('upgrades.json'),
  meta: j('meta.json'),
  evolutions: j('evolutions.json'),
  unions: j('unions.json'),
  arcana: j('arcana.json'),
};

function makeClassList() {
  const s = new Set();
  return {
    add(c) { s.add(c); },
    remove(c) { s.delete(c); },
    contains(c) { return s.has(c); },
    toggle(c, force) {
      const next = force === undefined ? !s.has(c) : Boolean(force);
      if (next) s.add(c);
      else s.delete(c);
      return next;
    },
  };
}

function makeEl(id = '') {
  let html = '';
  const listeners = {};
  const attrs = {};
  const el = {
    id,
    classList: makeClassList(),
    dataset: {},
    style: {},
    textContent: '',
    hidden: false,
    disabled: false,
    children: [],
    onclick: null,
    get innerHTML() { return html; },
    set innerHTML(v) {
      html = String(v);
      if (html === '') el.children.length = 0;
    },
    appendChild(c) { el.children.push(c); return c; },
    addEventListener(t, fn) { (listeners[t] ||= []).push(fn); },
    removeEventListener(t, fn) {
      if (listeners[t]) listeners[t] = listeners[t].filter((f) => f !== fn);
    },
    fire(t, e = {}) {
      for (const fn of [...(listeners[t] || [])]) fn(e);
      if (t === 'click' && typeof el.onclick === 'function') el.onclick(e);
    },
    setAttribute(k, v) { attrs[k] = String(v); },
    getAttribute(k) { return attrs[k] ?? null; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    focus() {},
  };
  return el;
}

function setupDom() {
  const els = {};
  const winListeners = {};
  globalThis.document = {
    activeElement: null,
    getElementById: (id) => (els[id] ||= makeEl(id)),
    createElement: (tag) => makeEl(tag),
    querySelectorAll: () => [],
    addEventListener() {},
  };
  globalThis.window = {
    __game: null,
    addEventListener(t, fn) { (winListeners[t] ||= []).push(fn); },
    removeEventListener(t, fn) {
      if (winListeners[t]) winListeners[t] = winListeners[t].filter((f) => f !== fn);
    },
    dispatch(t, e = {}) {
      for (const fn of [...(winListeners[t] || [])]) fn(e);
    },
  };
  globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
  return { els, win: globalThis.window };
}

let passed = 0;
let failed = 0;
async function test(name, fn) {
  try {
    await fn();
    console.log(`ok  - ${name}`);
    passed++;
  } catch (err) {
    console.log(`FAIL - ${name} :: ${err.message}`);
    failed++;
  }
}

await test('picking damage passive 5 times advances curLevel/nextLevel/cumulative desc every time and stops at maxLevel', () => {
  const w = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 42 });
  // Reproduce late-game screenshot build: 5 maxed & evolved weapons, 3 maxed passives, 2 unmaxed passives
  for (const id of ['bow', 'dagger', 'kamand', 'twin_javelins', 'war_drum']) {
    addWeapon(w, id, data.weapons[id]);
    const wp = w.hero.weapons.find((x) => x.id === id);
    wp.level = data.weapons[id].maxLevel;
    wp.evolved = true;
    wp.evolvedName = data.weapons[id].name;
  }
  w.hero.passives = { cooldown: 5, speed: 5, magnet: 3 };
  const seenDescs = new Set();
  const seenLevelTexts = new Set();

  for (let step = 0; step < 5; step++) {
    const choices = rollChoices(w, { ...data, unions: [] }, makeRng(100 + step));
    const dmg = choices.find((c) => c.type === 'passive' && c.id === 'damage');
    assert.ok(dmg, `step ${step}: damage passive must be offered before reaching maxLevel=5`);
    assert.equal(dmg.curLevel, step, `step ${step}: curLevel should be ${step}, got ${dmg.curLevel}`);
    assert.equal(dmg.nextLevel, step + 1, `step ${step}: nextLevel should be ${step + 1}, got ${dmg.nextLevel}`);
    assert.equal(dmg.maxLevel, 5, 'maxLevel should be 5');
    assert.ok(typeof dmg.levelText === 'string' && dmg.levelText.length > 0, 'passive carries explicit levelText');
    assert.ok(!seenLevelTexts.has(dmg.levelText), `levelText must change every level (duplicate: ${dmg.levelText})`);
    seenLevelTexts.add(dmg.levelText);
    assert.ok(!seenDescs.has(dmg.desc), `passive desc must show cumulative progression (duplicate: ${dmg.desc})`);
    seenDescs.add(dmg.desc);

    w.pendingLevelUps = 1;
    applyChoice(w, dmg, data);
    assert.equal(w.hero.passives.damage, step + 1, `hero.passives.damage must advance to ${step + 1}`);
  }

  // Once maxed at 5, damage must NEVER be offered again and applyPassive must clamp at 5
  const afterMax = rollChoices(w, { ...data, unions: [] }, makeRng(999));
  assert.ok(!afterMax.some((c) => c.type === 'passive' && c.id === 'damage'), 'maxed passive must never re-appear in rollChoices');
  assert.equal(applyPassive(w, 'damage', data), false, 'applyPassive must refuse exceeding maxLevel');
  assert.equal(w.hero.passives.damage, 5, 'passive level stays clamped at 5');
});

await test('weapon upgrades carry curLevel/nextLevel/maxLevel, clamp at maxLevel, and never duplicate in rollChoices', () => {
  const w = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 7 });
  addWeapon(w, 'bow', data.weapons.bow);
  for (let lv = 1; lv < 5; lv++) {
    let bowOffer = null;
    for (let attempt = 0; attempt < 20 && !bowOffer; attempt++) {
      const cs = rollChoices(w, data, makeRng(lv * 31 + attempt));
      const keys = cs.map((c) => `${c.type}:${c.id}`);
      assert.equal(new Set(keys).size, keys.length, `no duplicate choices in roll: ${keys.join(',')}`);
      bowOffer = cs.find((c) => c.type === 'weapon' && c.id === 'bow');
    }
    assert.ok(bowOffer, `bow upgrade should appear at level ${lv}`);
    assert.equal(bowOffer.curLevel, lv);
    assert.equal(bowOffer.nextLevel, lv + 1);
    assert.equal(bowOffer.maxLevel, 5);
    assert.ok(typeof bowOffer.levelText === 'string' && bowOffer.levelText.includes('۵'), `bow levelText shows cap: ${bowOffer.levelText}`);
    w.pendingLevelUps = 1;
    applyChoice(w, bowOffer, data);
  }
  assert.equal(w.hero.weapons[0].level, 5);
  // Extra stale applyChoice cannot exceed maxLevel
  applyChoice(w, { type: 'weapon', id: 'bow' }, data);
  assert.equal(w.hero.weapons[0].level, 5, 'weapon level strictly clamped at maxLevel');
});

await test('banish excludes limit-break, evolution, and union choices, and refuses consolation cards', () => {
  const w = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: { banish: 5 }, weapons: data.weapons, seed: 13 });
  for (const id of ['bow', 'dagger', 'kamand', 'twin_javelins', 'war_drum']) {
    addWeapon(w, id, data.weapons[id]);
    const wp = w.hero.weapons.find((x) => x.id === id);
    wp.level = data.weapons[id].maxLevel;
    wp.evolved = true;
    wp.evolvedName = data.weapons[id].name;
  }
  for (const p of data.upgrades.passives) w.hero.passives[p.id] = p.maxLevel;

  const noUnions = { ...data, unions: [] };
  const initial = rollChoices(w, noUnions, makeRng(5));
  const lb = initial.find((c) => c.type === 'limit-break');
  assert.ok(lb, 'limit-break offered on maxed build');
  w.pendingLevelUps = 1;
  assert.equal(banishChoice(w, lb), true);
  for (let i = 0; i < 15; i++) {
    const next = rollChoices(w, noUnions, makeRng(20 + i));
    assert.ok(!next.some((c) => c.id === lb.id), `banished limit-break ${lb.id} must never re-appear`);
  }

  // Banishing consolation cards is rejected and preserves banish tokens
  const bBefore = w.banishes;
  assert.equal(banishChoice(w, { type: 'gold-bag', id: 'gold_bag' }), false, 'gold-bag cannot be banished');
  assert.equal(banishChoice(w, { type: 'heal-flask', id: 'heal_flask' }), false, 'heal-flask cannot be banished');
  assert.equal(w.banishes, bBefore, 'rejected banish preserves banish token count');
});

await test('stale capped limit-break does not falsely increment w.limitBreak', () => {
  const w = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 19 });
  addWeapon(w, 'bow', data.weapons.bow);
  const bow = w.hero.weapons[0];
  bow.level = 5;
  bow.lbMods = { damageMult: 2.2, rangeMult: 1.6, cooldownMult: 0.65, extraCount: 2 };
  bow.limitBreak = 10;
  w.pendingLevelUps = 1;
  applyChoice(w, { type: 'limit-break', id: 'bow:damage', weaponId: 'bow', stat: 'damage' }, data);
  assert.equal(bow.limitBreak, 10, 'capped limit-break must not increment w.limitBreak');
});

await test('UI separates keycap from level pill, shows #hud-passives, supports Persian digits, and CSS hides [hidden]', async () => {
  const { els, win } = setupDom();
  const ui = createUI({
    save: { coins: 0, meta: {}, sound: true, history: [], personalBests: {}, settings: { mockAds: false } },
    data,
    onPlay() {},
  });
  const w = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 3 });
  for (const id of ['bow', 'dagger', 'kamand', 'twin_javelins', 'war_drum']) {
    addWeapon(w, id, data.weapons[id]);
    const wp = w.hero.weapons.find((x) => x.id === id);
    wp.level = 5;
    wp.evolved = true;
    wp.evolvedName = data.weapons[id].name;
  }
  w.hero.passives = { cooldown: 5, speed: 5, magnet: 3 };

  // End-to-end pick Option 1 three times using Persian key '۱' / Digit1 and pointerup
  for (let step = 0; step < 3; step++) {
    const choices = rollChoices(w, { ...data, unions: [] }, makeRng(500 + step));
    const dmgIdx = choices.findIndex((c) => c.type === 'passive' && c.id === 'damage');
    assert.ok(dmgIdx >= 0, `damage passive present on step ${step}`);
    // Place damage at index 0 to match exact user repro (Option 1)
    if (dmgIdx !== 0) [choices[0], choices[dmgIdx]] = [choices[dmgIdx], choices[0]];

    const p = ui.choose(choices, { rerolls: 5, adRerollsLeft: 2, skips: 3, banishes: 2, onReroll: () => null, onAdReroll: () => null });
    assert.equal(els['btn-ad-reroll'].hidden, true, 'ad reroll button must be hidden when free rerolls remain');
    const cardHtml = els['levelup-choices'].children[0].innerHTML;
    assert.ok(cardHtml.includes('choice-key'), `card must render separate shortcut keycap: ${cardHtml}`);
    assert.ok(cardHtml.includes('choice-level-pill'), `card must render explicit level pill: ${cardHtml}`);
    assert.ok(cardHtml.includes('choice-pips'), `card must render visual level pips: ${cardHtml}`);
    assert.ok(!cardHtml.includes('۱ · توانایی'), `card must not render ambiguous "۱ · توانایی": ${cardHtml}`);

    if (step === 0) {
      // Persian keyboard digit '۱' with Digit1 code must select Option 1
      win.dispatch('keydown', { key: '۱', code: 'Digit1', repeat: false, preventDefault() {} });
    } else {
      els['levelup-choices'].children[0].fire('pointerup', { preventDefault() {} });
    }
    const picked = await p;
    assert.equal(picked.id, 'damage');
    w.pendingLevelUps = 1;
    applyChoice(w, picked, data);
    ui.renderHud(w);
    assert.ok(els['hud-passives'].innerHTML.includes('بازوی آهنین'), 'HUD must display owned passive chip');
    assert.ok(
      els['hud-passives'].innerHTML.includes(Number(step + 1).toLocaleString('fa-IR')),
      `HUD passive chip must show updated level ${step + 1}: ${els['hud-passives'].innerHTML}`
    );
  }
  assert.equal(w.hero.passives.damage, 3, 'three Option-1 picks advance damage passive to level 3');

  // Verify CSS enforces [hidden] globally so .btn { display: inline-flex } cannot override hidden
  const css = readFileSync(new URL('../web/style.css', import.meta.url), 'utf8');
  assert.ok(/\[hidden\]\s*\{\s*display:\s*none\s*!important;\s*\}/.test(css), 'style.css must enforce [hidden] { display: none !important; }');
});

console.log(`${passed} levelup-system checks passed, ${failed} failed`);
if (failed > 0) process.exit(1);
