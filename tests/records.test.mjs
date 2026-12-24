// Node smoke test for the local records pipeline (DOM-free parts).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { migrateSave, recordRun, makeRun, sortRuns, HISTORY_LIMIT } from '../web/src/core/save.js';

let passed = 0;
function ok(cond, msg) {
  assert.ok(cond, msg);
  passed++;
  console.log('ok  -', msg);
}

// v1 → v2 migration keeps coins/meta and creates empty history
const v1 = { coins: 120, bestScore: 900, bestTime: 95, totalKills: 42, runs: 3, meta: { vitality: 2 }, sound: false };
const m = migrateSave(v1);
ok(m.version === 2, 'migrated save is v2');
ok(m.coins === 120 && m.meta.vitality === 2, 'coins/meta preserved');
ok(Array.isArray(m.history) && m.history.length === 0, 'history starts empty');
ok(m.personalBests.score === 900, 'bestScore carried into personalBests');

// recordRun pushes, sorts, caps at HISTORY_LIMIT and updates bests
let save = migrateSave({});
const mk = (score, kills, time, won = false) => makeRun({ score, kills, time, won, coins: 5, hero: { weapons: [{ id: 'mace', level: 2 }] } });
for (let i = 1; i <= 30; i++) save = recordRun(save, mk(i * 10, i, 60 + i, i === 30));
ok(save.history.length === HISTORY_LIMIT, `history capped at ${HISTORY_LIMIT}`);
ok(sortRuns(save.history)[0].score === 300, 'best run sorted first');
ok(save.personalBests.score === 300 && save.personalBests.kills === 30 && save.personalBests.won === true, 'personal bests updated');
ok(save.bestScore === 300, 'legacy bestScore kept in sync');
ok(save.history[0].weapons[0].id === 'mace', 'weapon list stored per run');

console.log(`\n${passed} records pipeline checks passed`);
