// Node tests for the DOM-free daily-quest core (web/src/game/quests.js).
// Run: node tests/quests.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { questKey, pickQuests, questState, applyRun, claim, QUEST_COUNT } from '../web/src/game/quests.js';

const data = JSON.parse(readFileSync(new URL('../web/data/quests.json', import.meta.url), 'utf8'));

let passed = 0;
function ok(cond, msg) {
  assert.ok(cond, msg);
  passed++;
  console.log('ok  -', msg);
}

// ---- helpers ----
/** First date from 2026-01-01 (by 1 day) whose 3 picks include a quest with this metric. */
function findDay(metric) {
  for (let i = 0; i < 400; i++) {
    const k = questKey(new Date(Date.UTC(2026, 0, 1 + i)));
    if (pickQuests(k, data).some((q) => q.metric === metric)) return k;
  }
  return null;
}

function nextDay(key) {
  return questKey(new Date(Date.parse(`${key}T00:00:00Z`) + 86400000));
}

// ---- key format (UTC, same scheme as daily.js) ----
assert.match(questKey(), /^\d{4}-\d{2}-\d{2}$/);
ok(questKey(new Date(Date.UTC(2026, 11, 24, 23, 59))) === '2026-12-24', 'key is the UTC calendar date');
ok(questKey(new Date('2026-12-25T00:30:00Z')) === '2026-12-25', 'key from an ISO date is the UTC day');

// ---- deterministic picks ----
const a = pickQuests('2026-12-24', data).map((q) => q.id);
const b = pickQuests('2026-12-24', data).map((q) => q.id);
ok(JSON.stringify(a) === JSON.stringify(b), 'same key → same 3 ids');
ok(a.length === QUEST_COUNT && new Set(a).size === QUEST_COUNT, 'exactly 3 distinct quests per day');
const c = pickQuests('2026-12-25', data).map((q) => q.id);
ok(a.some((id) => !c.includes(id)), 'different keys → at least one different quest');

// ---- state shape ----
const DAY = findDay('kills');
ok(!!DAY, 'some day picks a kills quest');
const save = { coins: 0 };
const st = questState(save, DAY, data);
ok(st === save.quests && st.key === DAY, "questState stores today's state on save.quests");
ok(
  st.list.length === 3 && st.claimedToday === 0 && st.list.every((q) => q.progress === 0 && q.claimed === false),
  'fresh state: 3 quests, zero progress, nothing claimed'
);

// ---- applyRun: kills use the per-run max ----
const killId = st.list.find((q) => q.metric === 'kills')?.id;
ok(!!killId, 'the day used for the max test picks a kills quest');
const q1 = st.list.find((q) => q.id === killId);
applyRun(save, { kills: 60, time: 100 }, DAY, data);
ok(q1.progress === 60, 'applyRun records kills');
applyRun(save, { kills: 40 }, DAY, data);
ok(q1.progress === 60, 'kills keep the best run (max); a weaker run does not lower it');
applyRun(save, { kills: 200 }, DAY, data);
ok(q1.progress === q1.goal, 'kills are capped at the goal');

// ---- wins increment (on a day that actually picks the wins quest) ----
const WIN_DAY = findDay('wins');
ok(!!WIN_DAY, 'some day picks a wins quest');
const winId = pickQuests(WIN_DAY, data).find((q) => q.metric === 'wins')?.id;
const winSave = { coins: 0 };
const won = applyRun(winSave, { won: true }, WIN_DAY, data);
ok(won.length === 1 && won[0] === winId, 'a won run completes the wins quest');
ok(applyRun(winSave, { won: false }, WIN_DAY, data).length === 0, 'a lost run does not count as a win');
const incSave = { coins: 0 };
const incQ = questState(incSave, WIN_DAY, data).list.find((q) => q.metric === 'wins');
incQ.goal = 2; // simulate a multi-win goal: increments must add up, not max out
applyRun(incSave, { won: true }, WIN_DAY, data);
applyRun(incSave, { won: true }, WIN_DAY, data);
applyRun(incSave, { won: false }, WIN_DAY, data);
ok(incQ.progress === 2, 'wins accumulate across runs (1 + 1, a loss adds nothing)');

// ---- claim: coins once ----
const coinsBefore = save.coins;
const before = st.list.find((q) => q.id === killId);
const reward = claim(save, killId, DAY, data);
ok(reward === before.reward && save.coins === coinsBefore + reward, 'claim adds the quest reward to save.coins');
ok(before.claimed === true, 'claim marks the quest claimed');
const again = claim(save, killId, DAY, data);
ok(again === 0 && save.coins === coinsBefore + reward, 'a second claim returns 0 and adds nothing');
ok(claim(save, 'nope', DAY, data) === 0, 'unknown quest id → 0');
ok(claim(winSave, winId, WIN_DAY, data) > 0, 'completed wins quest is claimable');

// ---- state resets on a new day ----
const NEXT = nextDay(DAY);
applyRun(save, { kills: 20 }, NEXT, data);
const st2 = save.quests;
ok(st2.key === NEXT && st2.claimedToday === 0, 'new day → new state, claims forgotten');
ok(st2.list.every((q) => q.progress <= 20 || q.metric === 'level' || q.metric === 'wins'), 'new day → no progress carried over from yesterday');
ok(st2.list.every((q) => !q.claimed), 'new day → nothing marked claimed');
// the 150-kill quest that was completed and claimed yesterday starts over: 20 = this run only
const st2Kills = st2.list.find((q) => q.metric === 'kills');
ok(!!st2Kills && st2Kills.progress === 20, 'new day → yesterday\'s completed quest starts over (20 from this run)');
ok(questState(save, NEXT, data) === st2, 'same day → same object, progress kept');

// ---- incomplete quests cannot be claimed ----
const partial = { coins: 0 };
questState(partial, '2026-12-24', data);
ok(claim(partial, partial.quests.list[0].id, '2026-12-24', data) === 0, 'claiming an incomplete quest gives nothing');
ok(partial.coins === 0, 'coins unchanged');

// ---- JSON round-trip (writeSave stringifies the whole save object) ----
const round = JSON.parse(JSON.stringify({ coins: 5, quests: st }));
ok(round.quests.key === st.key && round.quests.list.length === 3, 'quests survive the save JSON round-trip');

// ---- malformed data falls back instead of crashing ----
ok(pickQuests('2026-12-24', null).length === QUEST_COUNT, 'missing quests.json → built-in fallback templates');
ok(pickQuests('2026-12-24', { templates: [{ id: 'x', metric: 'nope', goal: 1, reward: 1 }] }).length === QUEST_COUNT, 'invalid templates → built-in fallback templates');

console.log(`\n${passed} daily-quest checks passed`);
