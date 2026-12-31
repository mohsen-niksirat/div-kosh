// Weapons must not fire when no enemy is within reach.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createWorld, addWeapon, spawnEnemy } from '../web/src/game/world.js';
import { stepWorld } from '../web/src/game/step.js';

const j = (p) => JSON.parse(readFileSync(new URL('../web/data/' + p, import.meta.url), 'utf8'));
const data = {
  heroes: { rostam: j('heroes/rostam.json') },
  weapons: Object.fromEntries(['mace', 'bow', 'dagger', 'spear', 'simorgh'].map((id) => [id, j(`weapons/${id}.json`)])),
  enemies: { div_light: j('enemies/div_light.json') },
  bosses: {},
  waves: { minutes: [{ t: 0, spawnEvery: 999, maxEnemies: 0, mix: {} }], bosses: [] },
  upgrades: j('upgrades.json'),
  meta: { upgrades: [] },
};

function makeWorld(weaponId) {
  const w = createWorld({ hero: data.heroes.rostam, waves: data.waves, upgrades: data.upgrades, meta: {} });
  addWeapon(w, weaponId);
  return w;
}

function run(w, secs, moving = false) {
  const input = moving ? { active: true, vx: 1, vy: 0, keys: null } : { active: false, keys: null };
  for (let i = 0; i < 60 * secs; i++) stepWorld(w, 1 / 60, data, input);
}

let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; console.log('ok  -', m); };

// No enemies at all -> nothing is fired (no bullets, no swings)
for (const id of ['mace', 'bow', 'dagger', 'spear']) {
  const w = makeWorld(id);
  run(w, 3, id === 'dagger');
  ok(w.bullets.length === 0, `${id}: fires no bullets with no enemies`);
  ok((w.swings || []).length === 0, `${id}: no swing animation with no enemies`);
}

// Enemy far away (stationary beyond bow reach 380*1.6=608px, inside arena wall 720px) -> still nothing
{
  const w = makeWorld('bow');
  const far = spawnEnemy(w, data.enemies.div_light, 700, 0);
  far.speed = 0;
  run(w, 3);
  ok(w.bullets.length === 0, 'bow: does not fire at a stationary enemy 700px away');
}

// Enemy in range -> the weapon fires
for (const id of ['mace', 'bow', 'spear']) {
  const w = makeWorld(id);
  spawnEnemy(w, data.enemies.div_light, 60, 0);
  const before = w.stats.damageDealt;
  run(w, 2);
  ok(w.stats.damageDealt > before, `${id}: damages an enemy in reach`);
  if (id === 'spear') {
    const w2 = makeWorld('spear');
    spawnEnemy(w2, data.enemies.div_light, 60, 0);
    stepWorld(w2, 1 / 60, data, { active: false, keys: null });
    ok(w2.bullets.some((b) => b.shape === 'spear' && b.len >= 24), 'spear emits elongated spear shape metadata');
  }
}

// Dagger strictly follows hero facing / movement direction (no auto-turn behind).
{
  const w = makeWorld('dagger');
  spawnEnemy(w, data.enemies.div_light, -120, 0); // behind the hero (moving +x)
  run(w, 2, true);
  ok(w.stats.damageDealt === 0, 'dagger: fires forward along movement vector, never auto-turns behind');
  const w2 = makeWorld('dagger');
  spawnEnemy(w2, data.enemies.div_light, 120, 0); // ahead
  run(w2, 2, true);
  ok(w2.stats.damageDealt > 0, 'dagger: hits an enemy ahead');
}

console.log(`\n${n} weapon-range checks passed`);
