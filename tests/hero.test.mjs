// Sohrab (hero #2): data integrity, dash special, 60s stability. DOM-free.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createWorld, addWeapon, heroMods, spawnEnemy } from '../web/src/game/world.js';
import { stepWorld, rollChoices, applyChoice } from '../web/src/game/step.js';
import { activateCharge, activateFury, hurtHero } from '../web/src/game/hero.js';

const root = new URL('../web/data/', import.meta.url);
const j = (p) => JSON.parse(readFileSync(new URL(p, root), 'utf8'));
const ids = ['mace', 'bow', 'dagger', 'simorgh', 'spear'];
const enemyIds = ['div_light', 'div_heavy', 'div_archer', 'div_bomber'];
const data = {
  heroes: { rostam: j('heroes/rostam.json'), sohrab: j('heroes/sohrab.json') },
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
ok(sohrab.maxHp === 110, 'sohrab maxHp is 110');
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
ok(unlock.baseCost === 400, 'unlock_sohrab costs 400');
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

console.log(`\n${passed} Sohrab checks passed`);
