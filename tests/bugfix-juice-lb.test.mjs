// Regression tests for:
// 1. Shake/hitstop stutter & screenShake:false / damageNumbers:false enforcement
// 2. Capped limit-break cards offering zero stat gain + text/delta mismatch + fallback gold/heal cards
// 3. Pause juice toggle buttons missing aria-pressed CSS styling & showPause sync
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createWorld, addWeapon, spawnEnemy, damageEnemy, killEnemy, addCameraKick } from '../web/src/game/world.js';
import { rollChoices, applyChoice, stepWorld } from '../web/src/game/step.js';
import { makeRng } from '../web/src/core/engine.js';

const root = new URL('../web/data/', import.meta.url);
const j = (p) => JSON.parse(readFileSync(new URL(p, root), 'utf8'));
const data = {
  heroes: { rostam: j('heroes/rostam.json') },
  weapons: Object.fromEntries(
    ['mace', 'bow', 'dagger', 'simorgh', 'spear'].map((id) => [id, j(`weapons/${id}.json`)])
  ),
  enemies: { div_light: j('enemies/div_light.json'), div_heavy: j('enemies/div_heavy.json') },
  bosses: { div_sepid: j('bosses/div_sepid.json') },
  waves: j('waves.json'),
  upgrades: j('upgrades.json'),
  meta: j('meta.json'),
  evolutions: j('evolutions.json'),
  unions: j('unions.json'),
};

let passed = 0;
let failed = 0;
function test(name, fn) {
  try {
    fn();
    console.log(`ok  - ${name}`);
    passed++;
  } catch (err) {
    console.log(`FAIL - ${name} :: ${err.message}`);
    failed++;
  }
}

test('heavy kills do not trigger hitstop stutter, and screenShake:false suppresses shake/kick/hitstop', () => {
  const wOn = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 1, settings: { screenShake: true, damageNumbers: true, lowHpFx: true } });
  const heavy = spawnEnemy(wOn, data.enemies.div_heavy, 60, 0);
  killEnemy(wOn, heavy, data, 1, 0, 1.2);
  assert.equal(wOn.hitstop, 0, `normal heavy kill must not stall loop with hitstop (got ${wOn.hitstop})`);

  const wOff = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 2, settings: { screenShake: false, damageNumbers: false, lowHpFx: false } });
  addCameraKick(wOff, 1, 0, 10);
  assert.equal(wOff.camKickX, 0, 'camKickX suppressed when screenShake:false');
  const boss = spawnEnemy(wOff, data.bosses.div_sepid, 80, 0);
  killEnemy(wOff, boss, data, 1, 0, 1.5);
  assert.equal(wOff.hitstop, 0, 'boss kill hitstop suppressed when screenShake:false');
  assert.equal(wOff.shake, 0, 'boss kill shake suppressed when screenShake:false');

  // Existing shake/hitstop forced to zero in stepWorld when toggled off mid-run
  wOff.shake = 0.8;
  wOff.hitstop = 0.05;
  stepWorld(wOff, 0.016, data, { active: false, vx: 0, vy: 0, keys: new Set() });
  assert.equal(wOff.shake, 0, 'stepWorld clears residual shake when screenShake:false');
  assert.equal(wOff.hitstop, 0, 'stepWorld clears residual hitstop when screenShake:false');
});

test('damageNumbers:false skips allocating dmg floaters in damageEnemy', () => {
  const w = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 3, settings: { damageNumbers: false, screenShake: true, lowHpFx: true } });
  const e = spawnEnemy(w, data.enemies.div_heavy, 60, 0);
  e.hp = 9999;
  damageEnemy(w, e, 25, data, 0, 0, 0);
  assert.equal(w.floaters.filter((f) => f.dmg).length, 0, 'damageNumbers:false must not push dmg floaters');
});

test('limit-break excludes capped stats, matches real stat text, and offers real gold/heal fallbacks when fully capped', () => {
  const w = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 4 });
  for (const id of ['mace', 'bow', 'dagger', 'simorgh', 'spear']) {
    addWeapon(w, id, data.weapons[id]);
  }
  for (const wp of w.hero.weapons) {
    wp.level = data.weapons[wp.id].maxLevel;
    wp.evolved = true;
    wp.evolvedName = wp.id;
    wp.lbMods = { damageMult: 2.2, rangeMult: 1.6, cooldownMult: 0.65, extraCount: 2 };
    wp.limitBreak = 40;
  }
  for (const p of data.upgrades.passives) w.hero.passives[p.id] = p.maxLevel;

  const noUnionData = { ...data, unions: [] };
  const choices = rollChoices(w, noUnionData, makeRng(11));
  assert.ok(!choices.some((c) => c.type === 'limit-break'), `capped weapons must not offer dead limit-break cards: ${JSON.stringify(choices)}`);
  assert.ok(choices.some((c) => c.type === 'gold-bag') && choices.some((c) => c.type === 'heal-flask'), 'fully capped build offers working gold-bag and heal-flask consolation cards');

  const goldCard = choices.find((c) => c.type === 'gold-bag');
  if (goldCard) {
    const coins0 = w.coins;
    w.pendingLevelUps = 1;
    applyChoice(w, goldCard, noUnionData);
    assert.ok(w.coins > coins0, 'gold-bag grants coins');
  }
  const healCard = choices.find((c) => c.type === 'heal-flask');
  if (healCard) {
    w.hero.hp = 10;
    w.pendingLevelUps = 1;
    applyChoice(w, healCard, noUnionData);
    assert.ok(w.hero.hp > 10, 'heal-flask restores HP');
  }

  // Partially uncapped weapon offers ONLY uncapped stats with honest percentages
  const w2 = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 5 });
  for (const id of ['mace', 'bow', 'dagger', 'simorgh', 'spear']) addWeapon(w2, id, data.weapons[id]);
  for (const wp of w2.hero.weapons) {
    wp.level = data.weapons[wp.id].maxLevel;
    wp.lbMods = { damageMult: 2.2, rangeMult: 1.6, cooldownMult: 1, extraCount: 2 };
  }
  for (const p of data.upgrades.passives) w2.hero.passives[p.id] = p.maxLevel;
  const c2 = rollChoices(w2, noUnionData, makeRng(9));
  const lbs = c2.filter((c) => c.type === 'limit-break');
  assert.ok(lbs.length > 0 && lbs.every((c) => c.stat === 'cooldown'), `only uncapped cooldown should be offered, got ${JSON.stringify(lbs)}`);
  assert.ok(lbs.every((c) => c.desc.includes('۴٪')), `cooldown card text must match real 4% reduction, got ${lbs.map((x) => x.desc).join(', ')}`);
});

test('pause juice toggles have aria-pressed CSS rules and showPause refreshes them', () => {
  const css = readFileSync(new URL('../web/style.css', import.meta.url), 'utf8');
  for (const id of ['#btn-pause-dmgnums', '#btn-pause-shake', '#btn-pause-lowhp', '#btn-pause-mockads']) {
    assert.ok(css.includes(`${id}[aria-pressed="true"]`), `missing CSS true rule for ${id}`);
    assert.ok(css.includes(`${id}[aria-pressed="false"]`), `missing CSS false rule for ${id}`);
  }
  const uiSrc = readFileSync(new URL('../web/src/ui/ui.js', import.meta.url), 'utf8');
  const showPauseBlock = uiSrc.slice(uiSrc.indexOf('function showPause('), uiSrc.indexOf('const wasOpen = !el.hidden;'));
  assert.ok(showPauseBlock.includes('updateJuiceButtons();'), 'showPause(true) must call updateJuiceButtons()');
});

console.log(`${passed} bugfix checks passed, ${failed} failed`);
if (failed > 0) process.exit(1);
