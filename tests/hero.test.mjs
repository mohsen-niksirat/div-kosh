// Sohrab (hero #2) and Gordafarid (hero #3): data integrity, specials, 60s stability. DOM-free.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createWorld, addWeapon, heroMods, spawnEnemy } from '../web/src/game/world.js';
import { stepWorld, rollChoices, applyChoice } from '../web/src/game/step.js';
import { activateCharge, activateFury, activateShield, hurtHero } from '../web/src/game/hero.js';

const root = new URL('../web/data/', import.meta.url);
const j = (p) => JSON.parse(readFileSync(new URL(p, root), 'utf8'));
const ids = ['mace', 'bow', 'dagger', 'simorgh', 'spear', 'lanceshield'];
const enemyIds = ['div_light', 'div_heavy', 'div_archer', 'div_bomber', 'div_shield', 'div_stalker'];
const data = {
  heroes: { rostam: j('heroes/rostam.json'), sohrab: j('heroes/sohrab.json'), gordafarid: j('heroes/gordafarid.json') },
  weapons: Object.fromEntries(ids.map((id) => [id, j(`weapons/${id}.json`)])),
  enemies: Object.fromEntries(enemyIds.map((id) => [id, j(`enemies/${id}.json`)])),
  bosses: { div_sepid: j('bosses/div_sepid.json'), akvan: j('bosses/akvan.json') },
  waves: j('waves.json'),
  upgrades: j('upgrades.json'),
  meta: j('meta.json'),
};

let passed = 0;
function ok(cond, msg) {
  assert.ok(cond, msg);
  passed++;
  console.log('ok  -', msg);
}

const sohrab = data.heroes.sohrab;
ok(sohrab.id === 'sohrab', 'sohrab.json id');
ok(sohrab.maxHp === 145, 'sohrab maxHp is 145');
ok(sohrab.speed === 145, 'sohrab speed is 145');
ok(sohrab.radius === 13, 'sohrab radius is 13');
ok(sohrab.color === '#0ea5e9', 'sohrab color is #0ea5e9');
ok(sohrab.startWeapon === 'spear', 'sohrab starts with the spear');

const sp = sohrab.special;
ok(sp.id === 'charge', 'special id is charge');
ok(sp.charges === 3, 'special has 3 charges');
ok(sp.damage === 45, 'special damage is 45');
ok(sp.distance === 220, 'special distance is 220');
ok(sp.duration === 0.25, 'special duration is 0.25');
ok(sp.cooldown === 8, 'special cooldown is 8');

const spear = data.weapons.spear;
ok(spear.kind === 'spear-thrust', 'spear kind is spear-thrust');
ok(spear.maxLevel === 5, 'spear maxLevel is 5');
ok(spear.levels.length === 5, 'spear has 5 levels');

const unlock = data.meta.upgrades.find((u) => u.id === 'unlock_sohrab');
ok(!!unlock, 'meta.json has unlock_sohrab');
ok(unlock.maxLevel === 1, 'unlock_sohrab maxLevel is 1');
ok(unlock.baseCost === 800, 'unlock_sohrab costs 800');
ok(unlock.costGrowth === 1, 'unlock_sohrab costGrowth is 1');

// special state: Sohrab gets charge, Rostam keeps fury
const w = createWorld({ hero: sohrab, waves: data.waves, upgrades: data.upgrades, meta: {} });
ok(!!w.hero.charge, 'sohrab world has charge state');
ok(w.hero.charge.charges === 3, 'sohrab starts with 3 charges');
ok(w.hero.fury.active === false && w.hero.fury.charges === 0, 'sohrab fury stays inactive (renderer reads it)');
const r = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {} });
ok(r.hero.fury.charges === 3, 'rostam still has 3 fury charges');
ok(r.hero.charge === null, 'rostam has no charge state');
ok(activateCharge(r) === false, 'rostam cannot charge');
{
  const w3 = createWorld({ hero: sohrab, waves: data.waves, upgrades: data.upgrades, meta: {} });
  ok(activateFury(w3) === false, 'sohrab cannot use fury');
}

// dash: damages an enemy in front, moves forward, costs a charge
const enemy = spawnEnemy(w, data.enemies.div_light, 100, 0);
enemy.speed = 0;
enemy.hp = 1000;
enemy.maxHp = 1000;
w.hero.moveX = 1;
w.hero.moveY = 0;
const x0 = w.hero.x;
ok(activateCharge(w) === true, 'charge activates');
let sawActive = false;
for (let i = 0; i < 60; i++) {
  stepWorld(w, 1 / 60, data, { active: false, x: 0, y: 0, keys: null });
  if (w.hero.charge.active) sawActive = true;
}
ok(sawActive, 'charge is active during the dash');
ok(enemy.hp < 1000, 'enemy in front took dash damage');
ok(w.hero.x > x0 + 150, 'hero dashed forward about 220px');
ok(w.hero.charge.charges === 2, 'one charge was used');
ok(w.hero.charge.active === false, 'charge ends after the dash');
ok(w.hero.charge.cooldown > 0, 'cooldown starts after the dash');
ok(activateCharge(w) === false, 'cannot charge again during cooldown');

// invulnerable while dashing
const w2 = createWorld({ hero: sohrab, waves: data.waves, upgrades: data.upgrades, meta: {} });
activateCharge(w2);
const hp0 = w2.hero.hp;
hurtHero(w2, 10, data);
ok(w2.hero.hp === hp0, 'hero takes no damage while dashing');

// 60s simulation: no NaN
const sim = createWorld({ hero: sohrab, waves: data.waves, upgrades: data.upgrades, meta: {} });
sim.hero.maxHp = Math.round(sohrab.maxHp * heroMods(sim, data).maxHp);
sim.hero.hp = sim.hero.maxHp;
addWeapon(sim, sohrab.startWeapon);
const dt = 1 / 60;
const finite = (o) => Number.isFinite(o.x) && Number.isFinite(o.y);
for (let i = 0; i < 60 * 60 && !sim.over; i++) {
  let sx = 0;
  let sy = 0;
  for (const e of sim.enemies) {
    const dx = sim.hero.x - e.x;
    const dy = sim.hero.y - e.y;
    if (dx * dx + dy * dy < 220 * 220) {
      sx += dx;
      sy += dy;
    }
  }
  const len = Math.hypot(sx, sy) || 1;
  const input = { active: true, x: sim.hero.x + (sx / len) * 50, y: sim.hero.y + (sy / len) * 50, keys: null };
  stepWorld(sim, dt, data, input);
  while (sim.pendingLevelUps > 0 && !sim.over) {
    applyChoice(sim, rollChoices(sim, data)[0], data);
  }
  if (i % 600 === 300) activateCharge(sim);
}
ok(finite(sim.hero), 'hero position is finite after 60s');
ok(Number.isFinite(sim.hero.hp), 'hero hp is finite after 60s');
ok(Number.isFinite(sim.score), 'score is finite after 60s');
ok(sim.enemies.every(finite), 'enemy positions are finite after 60s');
ok(sim.bullets.every(finite), 'bullet positions are finite after 60s');
ok(sim.kills > 0, 'sohrab kills enemies with the spear');
ok(sim.stats.damageDealt > 0, 'sohrab deals damage');
ok(sim.hero.charge.charges >= 0, 'charges never go negative');

// ---------------------------------------------------------------- Gordafarid
const g = data.heroes.gordafarid;
ok(g.id === 'gordafarid', 'gordafarid.json id');
ok(g.maxHp === 190 && g.speed === 118 && g.radius === 15, 'gordafarid is a 190hp / 118 speed / r15 tank');
ok(g.color === '#ec4899', 'gordafarid color is #ec4899');
ok(g.startWeapon === 'lanceshield', 'gordafarid starts with the lance+shield');
ok(g.special.id === 'whirl', 'special id is whirl');
ok(g.special.charges === 2 && g.special.duration === 5.5, 'whirl: 2 charges, 5.5 seconds');
ok(g.special.damage === 40 && g.special.damageTaken === 0.25, 'whirl: 40 contact damage, 75% damage reduction');

const lance = data.weapons.lanceshield;
ok(lance.kind === 'lance-shield', 'lance kind is lance-shield');
ok(lance.maxLevel === 5 && lance.levels.length === 5, 'lance has 5 levels');
ok(lance.levels[0].damage === 24 && lance.levels[0].range === 110, 'lance level 1: 24 dmg, 110 reach');
ok(lance.levels[4].damage === 70 && lance.levels[4].range === 150, 'lance level 5: 70 dmg, 150 reach');
ok(lance.levels.every((l, i) => (i === 0 || l.damage > lance.levels[i - 1].damage) && Number.isFinite(l.range) && l.width > 0), 'lance levels are strictly increasing and well-formed');

const gu = data.meta.upgrades.find((u) => u.id === 'unlock_gordafarid');
ok(!!gu, 'meta.json has unlock_gordafarid');
ok(gu.maxLevel === 1 && gu.baseCost === 1400 && gu.costGrowth === 1, 'unlock_gordafarid: maxLevel 1, costs 1400');

// world state: Gordafarid gets whirl + front shield (from lanceshield.json frontReduce)
const gw = createWorld({ hero: g, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons });
ok(gw.hero.whirl && gw.hero.whirl.charges === 2, 'gordafarid world has whirl with 2 charges');
ok(gw.hero.shieldFront === 0.5, 'gordafarid gets front shield from lanceshield.json frontReduce');
const rd = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons });
ok(rd.hero.shieldFront === 0, 'rostam has no front shield initially');
addWeapon(rd, 'lanceshield', data.weapons.lanceshield);
ok(rd.hero.shieldFront === 0.5, 'drafting lanceshield grants frontReduce = 0.5');
ok(gw.hero.fury.charges === 0 && gw.hero.charge === null, 'gordafarid has no fury/charge');
ok(activateFury(gw) === false && activateCharge(gw) === false, 'gordafarid cannot use fury or charge');
ok(activateShield(r) === false && activateShield(w) === false, 'rostam/sohrab cannot use the whirling shield');

// passive shield: a blow from the front is halved, from behind it is full
{
  const t = createWorld({ hero: g, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons });
  t.hero.moveX = 1;
  t.hero.moveY = 0;
  hurtHero(t, 20, data, 30, 0); // 30px in front (hero faces +x)
  ok(Math.abs(t.hero.hp - (t.hero.maxHp - 10)) < 1e-9, 'front hit of 20 deals 10 (halved)');
  t.hero.invuln = 0;
  hurtHero(t, 20, data, -30, 0); // behind
  ok(Math.abs(t.hero.hp - (t.hero.maxHp - 30)) < 1e-9, 'rear hit of 20 deals 20 (full)');
  t.hero.invuln = 0;
  hurtHero(t, 20, data); // no source given: unchanged behaviour
  ok(Math.abs(t.hero.hp - (t.hero.maxHp - 50)) < 1e-9, 'hit without a source position deals full damage');
}

// whirling shield: touches an enemy for 30 and halves damage; no invulnerability
{
  const t = createWorld({ hero: g, waves: data.waves, upgrades: data.upgrades, meta: {} });
  const en = spawnEnemy(t, data.enemies.div_light, t.hero.x + 5, t.hero.y);
  en.speed = 0;
  en.hp = 1000;
  en.maxHp = 1000;
  ok(activateShield(t) === true, 'whirl activates');
ok(t.hero.whirl.charges === 1, 'one charge was used');
  stepWorld(t, 1 / 60, data, { active: false, x: 0, y: 0, keys: null });
  ok(en.hp < 1000, 'enemy touching her takes whirling-shield damage');
  ok(t.hero.whirl.active, 'whirl is still active after one step');
ok(activateShield(t) === false, 'cannot activate while already active');
  t.hero.invuln = 0;
  const hp0 = t.hero.hp;
  hurtHero(t, 20, data, -30, 0); // from behind: only the whirl reduction applies
  const expectedHp = hp0 - 20 * g.special.damageTaken;
  ok(Math.abs(t.hero.hp - expectedHp) < 1e-9, `whirl reduces damage (20 -> ${20 * g.special.damageTaken})`);
  ok(t.hero.hp < hp0, 'whirl grants no invulnerability');
  for (let i = 0; i < 61 * 6; i++) stepWorld(t, 1 / 60, data, { active: false, x: 0, y: 0, keys: null });
  ok(t.hero.whirl.active === false, 'whirl ends after ~5.5 seconds');
  ok(t.hero.whirl.cooldown > 0, 'cooldown starts after the whirl');
}

// 60s simulation: no NaN, kills with the lance
{
  const sim = createWorld({ hero: g, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons });
  sim.hero.maxHp = Math.round(g.maxHp * heroMods(sim, data).maxHp);
  sim.hero.hp = sim.hero.maxHp;
  addWeapon(sim, g.startWeapon, data.weapons[g.startWeapon]);
  const dt = 1 / 60;
  const finite = (o) => Number.isFinite(o.x) && Number.isFinite(o.y);
  let shieldUses = 0;
  for (let i = 0; i < 60 * 60 && !sim.over; i++) {
    let sx = 0;
    let sy = 0;
    for (const e of sim.enemies) {
      const dx = sim.hero.x - e.x;
      const dy = sim.hero.y - e.y;
      if (dx * dx + dy * dy < 220 * 220) {
        sx += dx;
        sy += dy;
      }
    }
    const len = Math.hypot(sx, sy) || 1;
    const input = { active: true, x: sim.hero.x + (sx / len) * 50, y: sim.hero.y + (sy / len) * 50, keys: null };
    stepWorld(sim, dt, data, input);
    while (sim.pendingLevelUps > 0 && !sim.over) {
      applyChoice(sim, rollChoices(sim, data)[0], data);
    }
    if (i % 600 === 300 && activateShield(sim)) shieldUses++;
  }
  ok(finite(sim.hero), 'gordafarid position is finite after 60s');
  ok(Number.isFinite(sim.hero.hp) && Number.isFinite(sim.score), 'gordafarid hp/score finite after 60s');
  ok(sim.enemies.every(finite) && sim.bullets.every(finite), 'gordafarid enemies/bullets finite after 60s');
  ok(sim.kills > 0, 'gordafarid kills enemies with the lance');
  ok(sim.stats.damageDealt > 0, 'gordafarid deals damage');
  ok(sim.hero.whirl.charges >= 0, 'whirl charges never go negative');
  ok(shieldUses >= 1 && shieldUses <= 2, 'whirl is used 1-2 times in 60s (2 charges, 6s cooldown)', shieldUses);
  ok(sim.hero.whirl.charges === Math.max(0, 2 - shieldUses), 'charges match the number of whirl uses');
}

console.log(`\n${passed} Hero checks passed`);
