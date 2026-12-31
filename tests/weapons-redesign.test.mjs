// Verification tests for Section 4 weapon mechanics overhaul (16 distinct identities).
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createWorld, addWeapon, spawnEnemy } from '../web/src/game/world.js';
import { updateWeapons } from '../web/src/game/weapons.js';
import { updateBullets, updateEffects } from '../web/src/game/effects.js';
import { hurtHero } from '../web/src/game/hero.js';

const root = new URL('../', import.meta.url);
const readJson = (rel) => JSON.parse(readFileSync(new URL(rel, root), 'utf8'));
const weapons = {};
for (const f of readdirSync(new URL('web/data/weapons', root))) {
  if (f.endsWith('.json')) {
    const d = readJson(`web/data/weapons/${f}`);
    weapons[d.id] = d;
  }
}
const data = {
  heroes: { rostam: readJson('web/data/heroes/rostam.json') },
  weapons,
  enemies: { div_light: readJson('web/data/enemies/div_light.json'), div_shield: readJson('web/data/enemies/div_shield.json') },
  waves: readJson('web/data/waves.json'),
  upgrades: readJson('web/data/upgrades.json'),
  meta: readJson('web/data/meta.json'),
  drops: readJson('web/data/drops.json'),
};

const mkWorld = (wid, lv = 1) => {
  const w = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons, seed: 42 });
  w.hero.weapons = [];
  addWeapon(w, wid, weapons[wid]);
  w.hero.weapons[0].level = lv;
  w.hero.weapons[0].timer = 0;
  return w;
};

let passed = 0;
let failed = 0;
function test(name, fn) {
  try {
    fn();
    console.log(`ok  - ${name}`);
    passed++;
  } catch (err) {
    console.error(`FAIL - ${name}\n  ${err.message}`);
    failed++;
  }
}

test('bow assigns distinct homingTarget per arrow and steers toward target', () => {
  const w = mkWorld('bow', 5);
  const e1 = spawnEnemy(w, data.enemies.div_light, 150, 0);
  const e2 = spawnEnemy(w, data.enemies.div_light, 0, 150);
  updateWeapons(w, 0.016, data);
  const arrows = w.bullets.filter((b) => b.shape === 'arrow');
  assert.ok(arrows.length >= 2, 'bow lv5 fires multiple arrows');
  assert.notEqual(arrows[0].homingTarget, arrows[1].homingTarget, 'arrows lock distinct enemies');
  // Force perpendicular velocity and confirm homing steers angle toward target
  arrows[0].homingTarget = e1;
  arrows[0].x = 0; arrows[0].y = 0; arrows[0].vx = 0; arrows[0].vy = 380; arrows[0].angle = Math.PI / 2;
  updateBullets(w, 0.1, data);
  assert.ok(arrows[0].vx > 20, `homing must steer toward e1 on +X (vx=${arrows[0].vx})`);
  assert.ok(e2);
});

test('dagger strictly follows hero facing/movement vector instead of nearest enemy', () => {
  const w = mkWorld('dagger', 1);
  w.hero.moveX = -1;
  w.hero.moveY = 0;
  spawnEnemy(w, data.enemies.div_light, 200, 0); // enemy behind hero on +X
  updateWeapons(w, 0.016, data);
  const kn = w.bullets.find((b) => b.shape === 'knife');
  assert.ok(kn, 'dagger spawned knife projectile');
  assert.ok(kn.vx < -100, `dagger must fire left along facing (-1,0), got vx=${kn.vx}`);
});

test('wind_whip alternates strictly horizontal left/right lashes', () => {
  const w = mkWorld('wind_whip', 1);
  spawnEnemy(w, data.enemies.div_light, 0, 80); // enemy directly below hero
  updateWeapons(w, 0.016, data);
  w.hero.weapons[0].timer = 0;
  updateWeapons(w, 0.016, data);
  const whips = w.swings.filter((s) => s.kind === 'whip');
  assert.equal(whips.length, 2);
  const angles = whips.map((s) => Math.abs(Math.sin(s.base)));
  assert.ok(angles.every((s) => s < 1e-6), 'whip must stay strictly horizontal');
  assert.notEqual(whips[0].base, whips[1].base, 'whip alternates left and right');
});

test('war_drum spawns expanding 360 ring entity and grants short hero buff', () => {
  const w = mkWorld('war_drum', 1);
  const e = spawnEnemy(w, data.enemies.div_light, 55, 0);
  const hp0 = e.hp;
  updateWeapons(w, 0.016, data);
  assert.equal(w.expandingRings.length, 1);
  assert.ok(w.hero.drumBuffTimer >= 1.5, 'war drum buffs hero');
  for (let i = 0; i < 15; i++) updateEffects(w, 0.05, data);
  assert.ok(e.hp < hp0, 'expanding ring damages enemy when wave crosses');
});

test('firebrand creates continuous aura ring without needing one-shot slash pulse', () => {
  const w = mkWorld('firebrand', 1);
  const e = spawnEnemy(w, data.enemies.div_light, 40, 0);
  const hp0 = e.hp;
  updateWeapons(w, 0.016, data);
  assert.ok(w.hero.weapons[0].aura.radius > 0, 'firebrand maintains active aura radius');
  assert.ok(e.hp < hp0, 'aura ticks damage onto nearby enemy');
});

test('mirror_shield orbits shards and reflects hostile bullets back', () => {
  const w = mkWorld('mirror_shield', 1);
  updateWeapons(w, 0.016, data);
  assert.ok(w.hero.weapons[0].orbit?.mirror === true, 'mirror_shield uses orbiting mirror shards');
  const r = w.hero.weapons[0].orbit.radius;
  const ang = w.hero.weapons[0].angle;
  w.bullets.push({
    x: w.hero.x + Math.cos(ang) * r,
    y: w.hero.y + Math.sin(ang) * r,
    vx: -180, vy: 0, r: 5, dmg: 12, life: 2, hostile: true,
  });
  updateWeapons(w, 0.016, data);
  assert.equal(w.bullets[0].hostile, false, 'shard reflected hostile bullet');
  assert.ok(w.mirrorBeams.length >= 1, 'reflection beam recorded');
});

test('lanceshield runs separate shield-bash counter reducing front dmg and reflecting', () => {
  const w = mkWorld('lanceshield', 1);
  w.hero.moveX = 1; w.hero.moveY = 0;
  const e = spawnEnemy(w, data.enemies.div_shield, 40, 0);
  e.hp = 200;
  updateWeapons(w, 0.016, data);
  assert.ok(w.hero.shieldCounterTimer > 0, 'shield counter window armed');
  assert.ok(w.swings.some((s) => s.kind === 'shield-bash'));
  const hp0 = w.hero.hp;
  const eHp0 = e.hp;
  hurtHero(w, 20, data, e.x, e.y);
  assert.ok(w.hero.hp > hp0 - 20, 'frontal blow mitigated by shield counter');
  assert.ok(e.hp < eHp0, 'attacker took reflected counter damage');
});

test('twin_javelins carry intrinsic bouncesLeft and bounce without band_simorgh', () => {
  const w = mkWorld('twin_javelins', 1);
  const e1 = spawnEnemy(w, data.enemies.div_light, 60, 0);
  const e2 = spawnEnemy(w, data.enemies.div_light, 110, 40);
  updateWeapons(w, 0.016, data);
  const jav = w.bullets.find((b) => b.shape === 'javelin');
  assert.ok(jav && jav.bouncesLeft >= 2, 'javelin has intrinsic bouncesLeft');
  jav.x = e1.x; jav.y = e1.y;
  updateBullets(w, 0.016, data);
  assert.ok(jav.bouncesLeft === 1 && jav.life > 0, `javelin bounced off first enemy (bouncesLeft=${jav.bouncesLeft})`);
  assert.ok(e2);
});

test('whirlpool spawns persistent vortex zone on densest cluster', () => {
  const w = mkWorld('whirlpool', 1);
  spawnEnemy(w, data.enemies.div_light, -120, 0);
  const c1 = spawnEnemy(w, data.enemies.div_light, 100, 0);
  spawnEnemy(w, data.enemies.div_light, 110, 10);
  spawnEnemy(w, data.enemies.div_light, 95, -8);
  updateWeapons(w, 0.016, data);
  assert.equal(w.vortexZones.length, 1);
  assert.ok(Math.hypot(w.vortexZones[0].x - c1.x, w.vortexZones[0].y - c1.y) < 30, 'vortex targeted densest cluster');
  const d0 = Math.hypot(c1.x - w.vortexZones[0].x, c1.y - w.vortexZones[0].y);
  for (let i = 0; i < 6; i++) updateEffects(w, 0.1, data);
  assert.ok(w.vortexZones[0].life < w.vortexZones[0].maxLife && d0 >= 0);
});

test('damavand_rain telegraphs on densest cluster then detonates and drops lava pool', () => {
  const w = mkWorld('damavand_rain', 1);
  spawnEnemy(w, data.enemies.div_light, -200, 0);
  const c1 = spawnEnemy(w, data.enemies.div_light, 140, 20);
  spawnEnemy(w, data.enemies.div_light, 150, 10);
  spawnEnemy(w, data.enemies.div_light, 145, 35);
  updateWeapons(w, 0.016, data);
  assert.equal(w.meteorTelegraphs.length, 1);
  assert.ok(Math.hypot(w.meteorTelegraphs[0].x - c1.x, w.meteorTelegraphs[0].y - c1.y) < 30, 'meteor targets densest cluster');
  const hp0 = c1.hp;
  updateEffects(w, 0.8, data);
  assert.equal(w.meteorTelegraphs.length, 0);
  assert.ok(c1.hp < hp0, 'meteor damaged cluster on impact');
  assert.ok(w.firePools.length >= 1, 'meteor left short lava pool');
});

test('kamand hooks single strongest/farthest target, pulls it inward, and stuns', () => {
  const w = mkWorld('kamand', 1);
  spawnEnemy(w, data.enemies.div_light, 50, 0);
  const heavy = spawnEnemy(w, data.enemies.div_shield, 160, 0);
  updateWeapons(w, 0.016, data);
  assert.equal(w.kamandHooks.length, 1);
  assert.equal(w.kamandHooks[0].target, heavy, 'kamand prioritizes strongest/shielded enemy');
  assert.ok(heavy.stun > 0.5, 'hooked enemy stunned');
  const d0 = Math.hypot(heavy.x - w.hero.x, heavy.y - w.hero.y);
  updateEffects(w, 0.3, data);
  const d1 = Math.hypot(heavy.x - w.hero.x, heavy.y - w.hero.y);
  assert.ok(d1 < d0, 'hook pulls target toward hero');
});

test('kaveh_axe lobs parabolically with altitude z and lands ignoring frontal shield', () => {
  const w = mkWorld('kaveh_axe', 1);
  const sh = spawnEnemy(w, data.enemies.div_shield, 120, 0);
  updateWeapons(w, 0.016, data);
  const axe = w.bullets.find((b) => b.shape === 'axe' && b.lob);
  assert.ok(axe && axe.z > 0 && axe.vz > 0, 'axe launches with altitude & upward velocity');
  const hp0 = sh.hp;
  for (let i = 0; i < 20; i++) updateBullets(w, 0.05, data);
  assert.ok(sh.hp < hp0, 'landing axe shockwave damaged shielded enemy');
});

console.log(`${passed} weapon-redesign checks passed, ${failed} failed`);
if (failed > 0) process.exit(1);
