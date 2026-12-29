// Hero balance simulator: runs one hero (rostam | sohrab | gordafarid) with the
// same medium kite/approach AI as tests/balance.mjs and the hero's own start weapon.
// Special fires when hp < 35% of max. `Math.random` cannot be seeded, so repeat
// runs and read the median.
//
//   node tests/balance-heroes.mjs <heroId> [seconds=720] [runs=1]
//
// With runs=1 it prints hp/kills/level every 15s plus an END line; with runs>1
// it prints one SUMMARY line (median/min kills, boss and win counts).

import { readFileSync } from 'node:fs';
import { createWorld, addWeapon } from '../web/src/game/world.js';
import { stepWorld, rollChoices, applyChoice } from '../web/src/game/step.js';
import { activateFury, activateCharge, activateShield, activateFirewalk, activateSimorghCall, activateBorderArrow, activateKavehBanner, activateRooyinBody, activateMoonGaze, activateBattleLeap, activateDoubleVolley, activateLionRush } from '../web/src/game/hero.js';

const root = new URL('../web/data/', import.meta.url);
const j = (p) => JSON.parse(readFileSync(new URL(p, root), 'utf8'));

const HEROES = ['rostam', 'sohrab', 'gordafarid', 'siavash', 'zal', 'arash', 'kaveh', 'esfandiyar', 'tahmineh', 'bijan', 'faramarz', 'bahram'];
const WEAPONS = ['mace', 'bow', 'dagger', 'simorgh', 'spear', 'lanceshield', 'firebrand', 'kamand', 'kaveh_axe', 'wind_whip', 'mirror_shield', 'whirlpool', 'twin_javelins', 'moon_ring', 'damavand_rain', 'war_drum'];
const ENEMIES = ['div_light', 'div_heavy', 'div_archer', 'div_bomber', 'div_shield', 'div_stalker'];

const heroId = process.argv[2];
const SECS = Number(process.argv[3] || 720);
const RUNS = Number(process.argv[4] || 1);
if (!HEROES.includes(heroId)) {
  console.error(`usage: node tests/balance-heroes.mjs <${HEROES.join('|')}> [seconds=720] [runs=1]`);
  process.exit(2);
}

const data = {
  heroes: { [heroId]: j(`heroes/${heroId}.json`) },
  weapons: Object.fromEntries(WEAPONS.map((id) => [id, j(`weapons/${id}.json`)])),
  enemies: Object.fromEntries(ENEMIES.map((id) => [id, j(`enemies/${id}.json`)])),
  bosses: { div_sepid: j('bosses/div_sepid.json'), akvan: j('bosses/akvan.json') },
  waves: j('waves.json'),
  upgrades: j('upgrades.json'),
  meta: j('meta.json'),
};

const SPECIAL = {
  fury: activateFury,
  charge: activateCharge, // dashes in the current movement direction (set by moveHero)
  whirl: activateShield,
  firewalk: activateFirewalk,
  simorgh_call: activateSimorghCall,
  border_arrow: activateBorderArrow,
  kaveh_banner: activateKavehBanner,
  rooyin_body: activateRooyinBody,
  moon_gaze: activateMoonGaze,
  battle_leap: activateBattleLeap,
  double_volley: activateDoubleVolley,
  lion_rush: activateLionRush,
};

const hero = data.heroes[heroId];
const firstBossTime = data.waves.bosses[0]?.time ?? Infinity;
const akvanTime = data.waves.bosses[1]?.time ?? Infinity;
const dt = 1 / 60;
const fmt = (t) => (t === null || t === undefined ? '-' : t.toFixed(0) + 's');

function simulate(verbose) {
  const world = createWorld({ hero, waves: data.waves, upgrades: data.upgrades, meta: {}, weapons: data.weapons, seed: 1000 + Math.floor(Math.random() * 1e6) });
  addWeapon(world, hero.startWeapon, data.weapons[hero.startWeapon]);
  const h = world.hero;
  const special = SPECIAL[hero.special.id];
  let boss1At = null;
  let boss1KilledAt = null;
  let akvanAt = null;
  let specialUses = 0;

  for (let i = 0; i < 60 * SECS && !world.over; i++) {
    if (boss1At === null && world.time >= firstBossTime) boss1At = world.time;
    if (boss1KilledAt === null && world.bossKills >= 1) boss1KilledAt = world.time;
    if (akvanAt === null && world.time >= akvanTime) akvanAt = world.time;

    // --- medium AI (copied from tests/balance.mjs) ---
    let best = null, bd = Infinity;
    let sx = 0, sy = 0, n = 0;
    for (const e of world.enemies) {
      const dx = h.x - e.x, dy = h.y - e.y, d2 = dx * dx + dy * dy;
      if (d2 < bd) { bd = d2; best = e; }
      if (d2 < 90 * 90) { const w = 1 / (Math.sqrt(d2) + 1); sx += dx * w; sy += dy * w; n++; }
    }
    let nx = 0, ny = 0;
    if (n >= 4) {
      const l = Math.hypot(sx, sy) || 1; nx = sx / l; ny = sy / l;
    } else if (best) {
      const l = Math.sqrt(bd) || 1;
      const tx = (best.x - h.x) / l, ty = (best.y - h.y) / l;
      const ideal = 50; // same standoff for all heroes (copied from tests/balance.mjs)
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
    if (h.hp < h.maxHp * 0.35 && special && special(world, data)) specialUses++;

    if (verbose && i % (60 * 15) === 0) {
      console.log(`t=${world.time.toFixed(0).padStart(3)}s hp=${h.hp.toFixed(0).padStart(3)} en=${world.enemies.length} kills=${world.kills} lvl=${h.level} w=${h.weapons.map((w) => w.id + w.level).join(',')}`);
    }
  }

  const res = {
    won: world.won,
    over: world.over,
    time: world.time,
    hp: h.hp,
    kills: world.kills,
    level: h.level,
    score: Math.floor(world.score),
    bossKills: world.bossKills,
    boss1At,
    boss1KilledAt,
    akvanAt,
    specialUses,
    weapons: h.weapons.map((w) => w.id + w.level).join(','),
  };
  if (verbose) {
    console.log(
      `END hero=${heroId} over=${world.over} won=${world.won} time=${world.time.toFixed(0)}s hp=${h.hp.toFixed(0)} kills=${world.kills} ` +
        `lvl=${h.level} score=${Math.floor(world.score)} bossKills=${world.bossKills} boss1At=${fmt(boss1At)} boss1KilledAt=${fmt(boss1KilledAt)} ` +
        `akvanAt=${fmt(akvanAt)} specialUses=${specialUses} weapons=${res.weapons}`,
    );
  }
  return res;
}

const results = [];
for (let run = 1; run <= RUNS; run++) results.push(simulate(RUNS === 1));

if (RUNS > 1) {
  const med = (xs) => xs.slice().sort((a, b) => a - b)[Math.floor(xs.length / 2)];
  const times = results.map((r) => r.time);
  const kills = results.map((r) => r.kills);
  console.log(
    `SUMMARY hero=${heroId} runs=${RUNS} secs=${SECS} medianTime=${med(times).toFixed(0)}s minTime=${Math.min(...times).toFixed(0)}s ` +
      `medianKills=${med(kills)} minKills=${Math.min(...kills)} maxKills=${Math.max(...kills)} ` +
      `reachedBoss=${results.filter((r) => r.boss1At !== null).length} bossKilled=${results.filter((r) => r.boss1KilledAt !== null).length} ` +
      `akvanKilled=${results.filter((r) => r.won).length} deaths=${results.filter((r) => r.over && !r.won).length} ` +
      `times=${times.map((t) => t.toFixed(0)).join('/')}`,
  );
}
