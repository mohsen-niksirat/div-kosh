// New enemy types: «دیو سپردار» (frontal damage reduction) and «دیو ناشناس» (flank orbit + dash).
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { createWorld, spawnEnemy, damageEnemy, heroMods } from '../web/src/game/world.js';
import { stepWorld } from '../web/src/game/step.js';

const root = new URL('../web/data/', import.meta.url);
const j = (p) => JSON.parse(readFileSync(new URL(p, root), 'utf8'));
// load every enemy def in the folder, so new files are picked up automatically
const enemyIds = readdirSync(new URL('enemies/', root)).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5));
const data = {
  heroes: { rostam: j('heroes/rostam.json') },
  weapons: Object.fromEntries(['mace', 'bow', 'dagger', 'simorgh'].map((id) => [id, j(`weapons/${id}.json`)])),
  enemies: Object.fromEntries(enemyIds.map((id) => [id, j(`enemies/${id}.json`)])),
  bosses: {},
  waves: j('waves.json'),
  upgrades: j('upgrades.json'),
  meta: j('meta.json'),
};

function makeWorld() {
  const w = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {} });
  w.hero.maxHp = Math.round(w.hero.maxHp * heroMods(w, data).maxHp);
  w.hero.hp = w.hero.maxHp;
  w.spawnTimer = Infinity; // no wave spawns while we test hand-placed enemies
  return w;
}

function sim(w, secs, input = { active: false, keys: null }) {
  for (let i = 0; i < Math.round(secs * 60) && !w.over; i++) stepWorld(w, 1 / 60, data, input);
}

let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; console.log('ok  -', m); };

// 1. Data files exist with the required fields
for (const [id, stat] of [
  ['div_shield', { hp: 140, speed: 38, radius: 17, damage: 12, xp: 5, score: 50, color: '#0ea5e9', shape: 'hex' }],
  ['div_stalker', { hp: 45, speed: 105, radius: 12, damage: 9, xp: 4, score: 45, color: '#a78bfa', shape: 'diamond' }],
]) {
  ok(existsSync(new URL(`enemies/${id}.json`, root)), `${id}.json exists`);
  const d = j(`enemies/${id}.json`);
  for (const [k, v] of Object.entries(stat)) ok(d[k] === v, `${id}: ${k} = ${v}`);
  ok(typeof d.name === 'string' && d.name.length > 0, `${id}: has a display name`);
  ok(d.id === id, `${id}: id matches file name`);
}
ok(j('enemies/div_shield.json').frontal?.reduction === 0.7, 'div_shield: frontal.reduction = 0.7');
ok(j('enemies/div_stalker.json').flank?.orbit === 140 && j('enemies/div_stalker.json').flank?.speed === 2.2, 'div_stalker: flank orbit 140 / speed 2.2');

// 2. Frontal reduction: shield bearer at (200,0) faces the hero at (0,0)
{
  const w = makeWorld();
  const e = spawnEnemy(w, data.enemies.div_shield, 200, 0);
  const base = 20 * heroMods(w, data).damage; // same multiplier damageEnemy applies
  const front = damageEnemy(w, e, 20, data, 0, 0);
  ok(Math.abs(front - base * 0.3) < 1e-9, `hit from the front does 30% of base (${front.toFixed(2)})`);
  const back = damageEnemy(w, e, 20, data, 400, 0);
  ok(Math.abs(back - base) < 1e-9, `hit from behind does 100% of base (${back.toFixed(2)})`);
  // sources that are not finite (no position) must not reduce damage
  const noSrc = damageEnemy(w, e, 20, data);
  ok(Math.abs(noSrc - base) < 1e-9, 'hit without a source position is not reduced');
  // ordinary enemies ignore the rule
  const w2 = makeWorld();
  const plain = spawnEnemy(w2, data.enemies.div_light, 200, 0);
  const d2 = damageEnemy(w2, plain, 20, data, 0, 0);
  ok(Math.abs(d2 - base) < 1e-9, 'div_light takes full damage from the front');
}

// 3. Flanker: after 1 s it is circling at a sane distance, never NaN, and later dashes
{
  const w = makeWorld();
  const e = spawnEnemy(w, data.enemies.div_stalker, 300, 0);
  ok(e.flank && e.flank.state === 'circle', 'stalker spawns in circle state');
  const dt = 1 / 60;
  let states = new Set();
  for (let i = 0; i < 60 * 4; i++) {
    stepWorld(w, dt, data, { active: false, keys: null });
    assert.ok(Number.isFinite(e.x) && Number.isFinite(e.y), 'stalker position is finite');
    states.add(e.flank.state);
    if (i === 59) {
      const d = Math.hypot(e.x - w.hero.x, e.y - w.hero.y);
      ok(d >= 100 && d <= 220, `after 1 s the stalker circles at ${d.toFixed(0)}px (100–220)`);
    }
  }
  ok(states.has('circle') && states.has('dash'), 'stalker alternates between circle and dash');
  const w2 = makeWorld();
  const e2 = spawnEnemy(w2, data.enemies.div_stalker, 300, 0);
  for (let i = 0; i < 60 * 4; i++) stepWorld(w2, dt, data, { active: true, x: 0, y: 0, vx: 1, vy: 0, keys: null });
  ok(Number.isFinite(e2.x) && Number.isFinite(e2.y), 'stalker stays finite while the hero moves');
}

// 4. Wave mix ids all resolve to an enemy file
{
  const waves = j('waves.json');
  for (const m of waves.minutes) {
    for (const id of Object.keys(m.mix)) {
      ok(existsSync(new URL(`enemies/${id}.json`, root)), `waves minute ${m.t}: enemy ${id} exists`);
    }
  }
  const at = (t) => waves.minutes.filter((m) => m.t <= t).pop();
  ok(!at(179).mix.div_shield && at(180).mix.div_shield === 1, 'div_shield enters the mix at minute 3 (weight 1)');
  ok(at(420).mix.div_shield >= 2, 'div_shield weight rises to >=2 by minute 7');
  ok(!at(239).mix.div_stalker && at(240).mix.div_stalker === 1, 'div_stalker enters the mix at minute 4 (weight 1)');
  ok(at(480).mix.div_stalker >= 2, 'div_stalker weight rises to >=2 by minute 8');
  const stage1Caps = { 0: 40, 60: 55, 120: 70, 180: 85, 210: 120, 240: 70, 300: 100, 360: 115, 420: 135, 480: 125, 510: 140, 540: 140, 600: 140 };
  for (const m of waves.minutes) {
    ok(typeof m.minEnemies === 'number' && m.minEnemies > 0 && m.minEnemies <= m.maxEnemies, `minEnemies valid at t=${m.t} (${m.minEnemies}/${m.maxEnemies})`);
    if (stage1Caps[m.t] !== undefined) ok(m.maxEnemies === stage1Caps[m.t], `maxEnemies at t=${m.t} matches Stage 1 (${m.maxEnemies})`);
  }
}

// 5. Both enemies work through the full step pipeline for 10 s with weapons
{
  const w = makeWorld();
  w.spawnTimer = 0;
  const { addWeapon } = await import('../web/src/game/world.js');
  addWeapon(w, 'mace');
  const a = spawnEnemy(w, data.enemies.div_shield, 120, 0);
  const b = spawnEnemy(w, data.enemies.div_stalker, -300, 0);
  w.hero.hp = 1e9; w.hero.maxHp = 1e9;
  sim(w, 10, { active: true, x: 0, y: 0, vx: 0.3, vy: 1, keys: null });
  ok(Number.isFinite(a.x) && Number.isFinite(b.x), 'both enemies stay finite through 10 s of the full pipeline');
  ok(w.enemies.includes(b) || b.dead, 'stalker is still tracked (or was killed) after 10 s');
  ok(w.over === false, 'run does not end from the new enemies alone');
}

console.log(`\n${n} enemy checks passed`);
