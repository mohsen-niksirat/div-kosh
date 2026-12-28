import { readFileSync } from 'node:fs';
import { createWorld, addWeapon } from '../web/src/game/world.js';
import { stepWorld, rollChoices, applyChoice } from '../web/src/game/step.js';
import { activateFury } from '../web/src/game/hero.js';
const root = new URL('../web/data/', import.meta.url);
const j = (p) => JSON.parse(readFileSync(new URL(p, root), 'utf8'));
const data = {
  heroes: { rostam: j('heroes/rostam.json') },
  weapons: Object.fromEntries(['mace', 'bow', 'dagger', 'simorgh'].map((id) => [id, j(`weapons/${id}.json`)])),
  enemies: Object.fromEntries(['div_light', 'div_heavy', 'div_archer', 'div_bomber', 'div_shield', 'div_stalker'].map((id) => [id, j(`enemies/${id}.json`)])),
  bosses: { div_sepid: j('bosses/div_sepid.json'), akvan: j('bosses/akvan.json') },
  waves: j('waves.json'), upgrades: j('upgrades.json'), meta: j('meta.json'),
};
const hero = data.heroes.rostam;
const world = createWorld({ hero, waves: data.waves, upgrades: data.upgrades, meta: {} });
addWeapon(world, 'mace');
const dt = 1 / 60;
const SECS = Number(process.argv[2] || 90);
let i = 0;
while (world.time < SECS && !world.over && i < 60 * SECS * 2) {
  const h = world.hero;
  // nearest enemy
  let best = null, bd = Infinity;
  let sx = 0, sy = 0, n = 0;
  for (const e of world.enemies) {
    const dx = h.x - e.x, dy = h.y - e.y, d2 = dx * dx + dy * dy;
    if (d2 < bd) { bd = d2; best = e; }
    if (d2 < 90 * 90) { const w = 1 / (Math.sqrt(d2) + 1); sx += dx * w; sy += dy * w; n++; }
  }
  let nx = 0, ny = 0;
  if (n >= 4) {
    // crowded: push out of the mob
    const l = Math.hypot(sx, sy) || 1; nx = sx / l; ny = sy / l;
  } else if (best) {
    const l = Math.sqrt(bd) || 1;
    const tx = (best.x - h.x) / l, ty = (best.y - h.y) / l;
    // approach to mace range, strafe sideways a bit
    const ideal = 50;
    const toward = l > ideal ? 1 : -0.6;
    nx = tx * toward - ty * 0.3;
    ny = ty * toward + tx * 0.3;
  }
  const r = Math.hypot(h.x, h.y);
  if (r > 600) { nx -= (h.x / r) * 1.5; ny -= (h.y / r) * 1.5; }
  const il = Math.hypot(nx, ny) || 1;
  const input = { active: true, x: h.x + (nx / il) * 40, y: h.y + (ny / il) * 40, keys: null };
  stepWorld(world, dt, data, input);
  while (world.pendingLevelUps > 0 && !world.over) {
    const c = rollChoices(world, data);
    const pick = c.find((x) => x.type === 'new-weapon') || c.find((x) => x.type === 'weapon') || c[0];
    applyChoice(world, pick, data);
  }
  if (h.hp < h.maxHp * 0.3 && h.fury.charges > 0) activateFury(world);
  if (i % (60 * 15) === 0) console.log(`t=${world.time.toFixed(0).padStart(3)}s hp=${h.hp.toFixed(0).padStart(3)} en=${world.enemies.length} kills=${world.kills} lvl=${h.level} w=${h.weapons.map((w) => w.id + w.level).join(',')}`);
  i++;
}
console.log(`END over=${world.over} won=${world.won} time=${world.time.toFixed(0)}s kills=${world.kills} score=${Math.floor(world.score)} coins=${world.coins} bossKills=${world.bossKills}`);
