// Node test for the DOM-free daily challenge module (web/src/game/daily.js).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  getDailyKey, dayOfYear, seedFor, getDailyConfig, applyDaily, dailySpawnHook, dailyScore,
} from '../web/src/game/daily.js';

const daily = JSON.parse(readFileSync(new URL('../web/data/daily.json', import.meta.url), 'utf8'));

let passed = 0;
function ok(cond, msg) {
  assert.ok(cond, msg);
  passed++;
  console.log('ok  -', msg);
}

// 1. Key format: 'YYYY-MM-DD' in UTC
ok(/^\d{4}-\d{2}-\d{2}$/.test(getDailyKey()), 'default key matches YYYY-MM-DD');
ok(getDailyKey(new Date('2026-12-24T23:30:00Z')) === '2026-12-24', 'key uses the UTC calendar date');
ok(getDailyKey(new Date('2026-12-24T23:30:00+03:30')) === '2026-12-24', 'local-time input is normalised to UTC');
ok(getDailyKey(new Date('2026-12-25T01:30:00+03:30')) === '2026-12-24', 'Tehran 01:30 on the 25th is still the 24th in UTC');
ok(dayOfYear('2026-01-01') === 1 && dayOfYear('2026-12-31') === 365, 'dayOfYear is 1-based and correct');

// 2. Seed determinism
const s1 = seedFor('2026-12-24');
ok(s1 === seedFor('2026-12-24'), 'same key -> same seed');
ok(s1 !== seedFor('2026-12-25'), 'different key -> different seed');
ok(Number.isInteger(s1) && s1 >= 0 && s1 <= 0xffffffff, 'seed is a 32-bit unsigned integer');

// 3. Config is stable for the same day and comes from the JSON templates
const a = getDailyConfig('2026-12-24', daily);
const b = getDailyConfig('2026-12-24', daily);
ok(a.key === '2026-12-24' && b.key === '2026-12-24', 'config carries the key');
ok(a.seed === s1, 'config carries the day seed');
ok(JSON.stringify(a) === JSON.stringify(b), 'config is identical for the same day');
ok(daily.heroes.includes(a.hero), 'hero comes from the rotating hero list');
ok(daily.templates.some((t) => t.name === a.name && t.enemySpeed === a.modifiers.enemySpeed), 'modifiers come from a JSON template');
ok(a.duration === 600 && a.label === 'چالش روزانه', 'duration and label are set');
for (const t of daily.templates) {
  ok(Math.abs(t.enemySpeed - 1) <= 0.15 && Math.abs(t.spawnRate - 1) <= 0.15, `template "${t.name}" stays within ±15%`);
}
// Rotation: templates cycle by dayOfYear % templates.length and heroes alternate daily
ok(daily.templates.length === 7 && daily.heroes.length === 2, 'daily.json has 7 templates and 2 heroes');
ok(a.templateIndex === dayOfYear('2026-12-24') % 7, 'template index = dayOfYear % 7');
ok(getDailyConfig('2026-12-25', daily).hero !== a.hero, 'hero alternates between consecutive days');
ok(getDailyConfig('2026-12-31', daily).templateIndex === a.templateIndex, 'template repeats after a full 7-day cycle');

// 4. applyDaily scales spawn pacing without touching the shared waves data
const sharedWaves = { duration: 600, bosses: [{ time: 300, boss: 'div_sepid' }], minutes: [{ t: 0, spawnEvery: 1.8, maxEnemies: 25, mix: { div_light: 1 } }] };
const world = { waves: sharedWaves };
applyDaily(world, a);
ok(world.daily === a, 'applyDaily stores cfg on world.daily');
const expected = 1.8 / a.modifiers.spawnRate;
ok(Math.abs(world.waves.minutes[0].spawnEvery - expected) < 1e-9, 'spawnEvery is divided by spawnRate');
ok(sharedWaves.minutes[0].spawnEvery === 1.8, 'original waves object is not mutated');
ok(world.waves.bosses[0].boss === 'div_sepid', 'bosses list is preserved on the cloned waves');

// 5. Spawn hook returns a cloned def with modified speed and never mutates the original
const def = { id: 'div_light', speed: 60, hp: 10, radius: 9, score: 5, xp: 1 };
const hooked = dailySpawnHook(world, def);
ok(hooked !== def, 'hook returns a new object');
ok(hooked.speed === 60 * a.modifiers.enemySpeed, 'speed is multiplied by enemySpeed');
ok(def.speed === 60, 'original def is not mutated');
ok(hooked.id === 'div_light' && hooked.hp === 10, 'other def fields are carried over');
ok(dailySpawnHook({}, def) === def, 'world without daily config returns the def unchanged');
ok(dailySpawnHook(world, { id: 'div_sepid', speed: 90, boss: true }).speed === 90, 'bosses are not scaled');

// 6. Score multiplier is applied
const cfg15 = getDailyConfig('2026-12-24', { templates: [{ name: 'x', desc: '', enemySpeed: 1, spawnRate: 1, scoreMult: 1.5 }], heroes: ['rostam'] });
ok(dailyScore(1000, cfg15) === 1500, 'score × 1.5');
ok(dailyScore(333, cfg15) === 500, 'score is rounded to an integer');
ok(dailyScore(1000, null) === 1000, 'no cfg -> score unchanged');
ok(dailyScore(0, cfg15) === 0, 'zero score stays zero');

console.log(`\n${passed} daily challenge checks passed`);
