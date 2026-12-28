// Node test for the daily streak + weekly reward core and its save integration (DOM-free).
import assert from 'node:assert/strict';
import {
  streakKey,
  shiftKey,
  dayDiff,
  weekKey,
  weekdayIndex,
  defaultStreak,
  cleanStreak,
  streakState,
  liveCurrent,
  applyRunToStreak,
  rewardFor,
  weeklyReward,
  nextTier,
  streakClaimable,
  weeklyClaimable,
  claimStreak,
  claimWeekly,
} from '../web/src/game/streak.js';
import { migrateSave } from '../web/src/core/save.js';

let passed = 0;
function ok(cond, msg) {
  assert.ok(cond, msg);
  passed++;
  console.log('ok  -', msg);
}
function eq(actual, expected, msg) {
  assert.deepEqual(actual, expected, msg);
  passed++;
  console.log('ok  -', msg);
}

// ---- keys --------------------------------------------------------------------------------------
eq(streakKey(new Date(Date.UTC(2026, 11, 24, 23, 59))), '2026-12-24', 'key is the UTC calendar date');
eq(streakKey(new Date(Date.UTC(2026, 0, 1, 0, 0))), '2026-01-01', 'UTC year boundary');
eq(shiftKey('2026-12-24', 1), '2026-12-25', 'shiftKey +1 day');
eq(shiftKey('2026-12-24', -1), '2026-12-23', 'shiftKey −1 day');
eq(shiftKey('2026-03-01', -1), '2026-02-28', 'shiftKey across a non-leap February');
eq(dayDiff('2026-12-23', '2026-12-24'), 1, 'dayDiff is whole days (b − a)');
eq(dayDiff('2026-12-24', '2026-12-23'), -1, 'dayDiff can be negative');
eq(dayDiff('2026-12-31', '2027-01-01'), 1, 'dayDiff across a year boundary');
ok(Number.isNaN(dayDiff('nope', '2026-12-24')), 'dayDiff is NaN for an invalid key');

// ---- Persian Saturday-first week ---------------------------------------------------------------
eq(weekdayIndex('2026-12-19'), 0, '2026-12-19 is a Saturday (0)');
eq(weekdayIndex('2026-12-20'), 1, '2026-12-20 is a Sunday (1)');
eq(weekdayIndex('2026-12-21'), 2, '2026-12-21 is a Monday (2)');
eq(weekdayIndex('2026-12-24'), 5, '2026-12-24 is a Thursday (5)');
eq(weekdayIndex('2026-12-25'), 6, '2026-12-25 is a Friday (6)');
eq(weekKey('2026-12-24'), 'sat-2026-12-19', 'Thursday -> Saturday of its week');
eq(weekKey('2026-12-19'), 'sat-2026-12-19', 'Saturday is its own week key');
eq(weekKey('2026-12-25'), 'sat-2026-12-19', 'Friday still belongs to Saturday 6 days earlier');
eq(weekKey('2026-12-26'), 'sat-2026-12-26', 'next Saturday starts a new week');
eq(weekKey('2027-01-01'), 'sat-2026-12-26', 'week key spans the year boundary');
eq(weekKey('2026-01-01'), 'sat-2025-12-27', '2026-01-01 (Thursday) belongs to sat-2025-12-27');

// ---- chain: consecutive days, gaps, same day ---------------------------------------------------
const fresh = () => migrateSave({}).streak;
// a bare save whose streak is the object under test (coins: number so claims can pay)
const chainSave = (st) => ({ coins: 0, streak: st });
{
  const st = fresh();
  // Tue 15 → Thu 17 Dec 2026: three days inside the same week (Mon 14 Dec)
  applyRunToStreak(chainSave(st), '2026-12-15');
  ok(st.current === 1 && st.lastDay === '2026-12-15' && st.playedToday === true, 'first day starts the chain at 1');
  applyRunToStreak(chainSave(st), '2026-12-16');
  ok(st.current === 2, 'consecutive day increments to 2');
  applyRunToStreak(chainSave(st), '2026-12-17');
  ok(st.current === 3, 'third consecutive day increments to 3');
  eq(streakClaimable(chainSave(st), '2026-12-17'), 20, '3-day chain is claimable (20)');
  // same day again: no double increment, no double weekly count
  const before = JSON.stringify(st);
  applyRunToStreak(chainSave(st), '2026-12-17');
  ok(st.current === 3, 'same day does not increment');
  eq(st.week.daysPlayed, 3, 'same day does not count twice for the week');
  eq(st.week.days, ['2026-12-15', '2026-12-16', '2026-12-17'], 'week keeps the distinct day keys');
  assert.ok(JSON.stringify(st) === before, 'same-day re-apply leaves the state byte-identical');
  passed++;
  console.log('ok  - same-day re-apply leaves the state byte-identical');
  ok(st.best === 3, 'best tracks the chain');
}
{
  // gap of one missed day resets to 1 and forgets the paid tier
  const st = fresh();
  for (const d of ['2026-12-20', '2026-12-21', '2026-12-22']) applyRunToStreak(chainSave(st), d);
  const save = { streak: st, coins: 0 };
  ok(claimStreak(save, '2026-12-22') === 20, '3-day chain pays once (20)');
  applyRunToStreak(save, '2026-12-24'); // skipped the 23rd
  ok(st.current === 1, 'a missed day resets the chain to 1');
  ok(st.best === 3, 'best survives the reset');
  eq(st.claimedAt, 0, 'a reset chain forgets the claimed tier');
  eq(streakClaimable(save, '2026-12-24'), 0, 'a 1-day chain has no reward');
}
{
  // a gap at a tier boundary: 5-day chain, gap, then 3 days → the 3-day reward is earnable again
  const save = chainSave(fresh());
  for (let d = 20; d <= 24; d++) applyRunToStreak(save, `2026-12-${d}`);
  ok(save.streak.current === 5, 'five consecutive days');
  ok(claimStreak(save, '2026-12-24') === 40, '5-day chain pays 40');
  applyRunToStreak(save, '2026-12-26'); // missed the 25th
  for (const d of ['2026-12-27', '2026-12-28']) applyRunToStreak(save, d);
  ok(save.streak.current === 3, 'new chain reaches 3');
  eq(streakClaimable(save, '2026-12-28'), 20, 'a new chain can earn the 3-day reward again');
  ok(claimStreak(save, '2026-12-28') === 20, 'second 3-day reward pays');
  eq(save.coins, 60, 'coins add up across claims');
}

// ---- chain is live today and tomorrow, dead the day after --------------------------------------
{
  const save = chainSave(fresh());
  applyRunToStreak(save, '2026-12-21');
  applyRunToStreak(save, '2026-12-22');
  applyRunToStreak(save, '2026-12-23');
  eq(liveCurrent(save.streak, '2026-12-23'), 3, 'chain is live on its last day');
  eq(liveCurrent(save.streak, '2026-12-24'), 3, 'chain is still live the next day (can be extended)');
  eq(liveCurrent(save.streak, '2026-12-25'), 0, 'chain is dead two days after the last play');
  eq(streakClaimable(save, '2026-12-23'), 20, 'reward can be claimed on the last played day');
  eq(streakClaimable(save, '2026-12-24'), 20, 'reward can still be claimed the day after');
  eq(streakClaimable(save, '2026-12-25'), 0, 'no reward once the chain is dead');
  eq(claimStreak(save, '2026-12-25'), 0, 'claiming a dead chain pays nothing');
  eq(save.coins, 0, 'coins untouched by a rejected claim');
}

// ---- streak tier rewards: once per chain length ----------------------------------------------
{
  const save = chainSave(fresh());
  eq(claimStreak(save), 0, 'nothing to claim without a chain');
  const days = [21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31]; // Mon 21 Dec → Thu 31 Dec 2026
  const paid = [];
  for (const d of days) {
    const k = `2026-12-${d}`;
    applyRunToStreak(save, k);
    paid.push(claimStreak(save, k));
    ok(claimStreak(save, k) === 0, `no second claim at ${save.streak.current} days`);
  }
  eq(save.streak.current, 11, '11 consecutive days (Dec 21–31)');
  ok(save.streak.best === 11, 'best is 11');
  // rewards land exactly when the chain reaches 3, 5 and 7; 8–11 pay nothing
  eq(paid.filter((r) => r > 0), [20, 40, 80], 'paid 20/40/80 at 3/5/7 days and nothing in between');
  eq(save.streak.claimedAt, 7, 'remembered paid tier is 7');
  eq(save.coins, 140, '20 + 40 + 80 coins');
  // a claim at 10 days pays nothing now, and the 14-day tier is still ahead
  eq(claimStreak(save, '2026-12-31'), 0, 'no reward between tiers');
  for (let d = 1; d <= 3; d++) applyRunToStreak(save, `2027-01-0${d}`);
  ok(save.streak.current === 14, '14-day chain');
  eq(claimStreak(save, '2027-01-03'), 150, '14-day chain pays 150');
  eq(save.coins, 290, 'total 290 coins');
  eq(claimStreak(save, '2027-01-03'), 0, '14-day reward is paid once');
  eq(rewardFor(2), 0, 'rewardFor(2) = 0');
  eq(rewardFor(3), 20, 'rewardFor(3) = 20');
  eq(rewardFor(5), 40, 'rewardFor(5) = 40');
  eq(rewardFor(7), 80, 'rewardFor(7) = 80');
  eq(rewardFor(14), 150, 'rewardFor(14) = 150');
  eq(rewardFor(13), 0, 'rewardFor(13) = 0');
}

// ---- weekly: distinct days, Monday reset, one reward per week -------------------------------
{
  const save = chainSave(fresh());
  eq(weeklyReward(2), 0, 'weeklyReward(2) = 0');
  eq(weeklyReward(3), 60, 'weeklyReward(3) = 60');
  eq(weeklyReward(5), 120, 'weeklyReward(5) = 120');
  eq(weeklyReward(7), 250, 'weeklyReward(7) = 250');
  eq(weeklyReward(6), 0, 'weeklyReward(6) = 0');
  // 2026-12-24 is a Thursday: play Tue, Thu, Fri (skip Wed), twice on Friday inside sat-2026-12-19
  for (const k of ['2026-12-22', '2026-12-24', '2026-12-25', '2026-12-25']) applyRunToStreak(save, k);
  eq(save.streak.week.weekKey, 'sat-2026-12-19', 'week key is the Saturday');
  eq(save.streak.week.daysPlayed, 3, 'three distinct days, the repeat does not count');
  ok(save.streak.current === 2, 'Thu+Fri gives chain 2 after skipping Wednesday');
  eq(weeklyClaimable(save, '2026-12-25'), 60, '3 days this week -> 60');
  ok(claimWeekly(save, '2026-12-25') === 60, 'weekly reward claimed');
  eq(save.streak.week.claimed, true, 'week marked as claimed');
  ok(claimWeekly(save, '2026-12-25') === 0, 'weekly reward only once per week');
  // Saturday starts a new week
  applyRunToStreak(save, '2026-12-26');
  eq(save.streak.week.weekKey, 'sat-2026-12-26', 'a new week starts on Saturday');
  eq(save.streak.week.daysPlayed, 1, 'weekly day count resets on Saturday');
  eq(save.streak.week.claimed, false, 'weekly claim resets on Saturday');
  eq(save.streak.week.days, ['2026-12-26'], 'day list resets with the week');
  eq(claimWeekly(save, '2026-12-26'), 0, 'new week: 1 day is not enough');
  for (let d = 27; d <= 29; d++) applyRunToStreak(save, `2026-12-${d}`);
  eq(save.streak.week.daysPlayed, 4, 'Sat-Tue of the new week = 4 days');
  eq(save.streak.current, 6, 'chain continues across the Saturday week boundary');
  eq(claimWeekly(save, '2026-12-29'), 0, '4 days is still below the weekly tier');
  applyRunToStreak(save, '2027-01-01');
  eq(save.streak.week.weekKey, 'sat-2026-12-26', 'week key is stable across the year boundary');
  eq(save.streak.week.daysPlayed, 5, '5 days across the year boundary');
  ok(claimWeekly(save, '2027-01-01') === 120, '5-day weekly reward pays 120');
  eq(save.coins, 180, 'weekly coins add up (60 + 120)');
  eq(save.streak.week.claimed, true, 'claimed flag set for the new week');
}

// ---- nextTier (UI hints) ---------------------------------------------------------------------
{
  eq([0, 1, 2, 3, 4, 5, 6, 7, 14, 20].map((n) => nextTier(n)), [3, 3, 3, 5, 5, 7, 7, 14, 0, 0], 'nextTier walks 3→5→7→14');
  eq([0, 2, 3, 4, 5, 6, 7].map((n) => nextTier(n, [3, 5, 7])), [3, 3, 5, 5, 7, 7, 0], 'nextTier with the weekly tiers');
}

// ---- save integration: defaults, lossless migration, claims through migrateSave ----------------
{
  const d = defaultStreak();
  eq(d, { current: 0, best: 0, lastDay: null, playedToday: false, claimedAt: 0, week: { weekKey: null, daysPlayed: 0, claimed: false, days: [] } }, 'default streak shape');
  ok(defaultStreak() !== d && defaultStreak().week !== d.week, 'defaults are a fresh object each call');

  const m = migrateSave({ coins: 120, bestScore: 900, meta: { vitality: 2 }, sound: false });
  eq(m.streak, d, 'old save (no streak) gets streak defaults');
  ok(m.coins === 120 && m.bestScore === 900 && m.meta.vitality === 2 && m.sound === false, 'old fields preserved by migration');

  const stored = {
    coins: 5,
    streak: {
      current: 4,
      best: 6,
      lastDay: '2026-12-23',
      playedToday: true,
      claimedAt: 3,
      extra: 'keep me',
      week: { weekKey: '2026-12-21', daysPlayed: 4, claimed: false, days: ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24'] },
    },
  };
  const mm = migrateSave(JSON.parse(JSON.stringify(stored)));
  eq(mm.streak, stored.streak, 'migration keeps a stored streak exactly (incl. extra keys)');
  ok(mm.coins === 5, 'coins untouched');
  eq(migrateSave({ streak: { current: 2, best: 1, week: { daysPlayed: 99 } } }).streak, {
    current: 2,
    best: 2,
    lastDay: null,
    playedToday: false,
    claimedAt: 0,
    week: { weekKey: null, daysPlayed: 7, claimed: false, days: [] },
  }, 'partial/garbage streak values are repaired');
  ok(migrateSave(null).streak.current === 0, 'null save gets streak defaults');

  // full loop through a real save: run → migrate round-trip → claim
  const save = migrateSave({ coins: 10 });
  for (const k of ['2026-12-22', '2026-12-23', '2026-12-24']) applyRunToStreak(save, k);
  const reloaded = migrateSave(JSON.parse(JSON.stringify(save)));
  ok(reloaded.streak.current === 3 && reloaded.streak.week.daysPlayed === 3, 'streak survives a save/load round-trip');
  eq(streakClaimable(reloaded, '2026-12-24'), 20, 'claimable after reload');
  ok(claimStreak(reloaded, '2026-12-24') === 20, 'claim through a migrated save pays');
  eq(claimWeekly(reloaded, '2026-12-24'), 60, 'weekly claim through a migrated save pays');
  eq(reloaded.coins, 90, '10 + 20 + 60');

  // streakState for a later week resets the weekly counters but never the chain
  const later = migrateSave({ coins: 0, streak: { current: 3, best: 3, lastDay: '2026-12-24', claimedAt: 3, week: { weekKey: 'sat-2026-12-19', daysPlayed: 3, claimed: true, days: ['2026-12-22'] } } });
  const st2 = streakState(later, '2027-01-05');
  eq(st2.week, { weekKey: 'sat-2027-01-02', daysPlayed: 0, claimed: false, days: [] }, 'streakState rolls the week forward');
  ok(st2.current === 3 && st2.best === 3 && st2.claimedAt === 3, 'chain counters untouched by the week roll');
  eq(st2.playedToday, false, 'playedToday is false on a day without a run');
  eq(later.streak, st2, 'streakState stores the normalized state on the save');

  // Legacy Monday ISO week key migration keeps days matching the current Saturday week
  const legacySave = migrateSave({
    coins: 0,
    streak: { current: 2, best: 2, lastDay: '2026-12-24', week: { weekKey: '2026-12-21', daysPlayed: 3, claimed: false, days: ['2026-12-22', '2026-12-23', '2026-12-24'] } },
  });
  const migrated = streakState(legacySave, '2026-12-24');
  eq(migrated.week.weekKey, 'sat-2026-12-19', 'legacy weekKey migrates to sat-2026-12-19');
  eq(migrated.week.daysPlayed, 3, 'matching days preserved across legacy migration');

  // Phase 3: save.meta sanitization rejects prototype keys, floats, negatives, NaN, strings
  const dirtyMeta = JSON.parse('{"meta":{"vitality":2,"badFloat":1.5,"neg":-1,"str":"3","__proto__":{"polluted":1},"constructor":9,"prototype":9}}');
  const cleanSave = migrateSave(dirtyMeta);
  eq(cleanSave.meta, { vitality: 2 }, 'migrateSave sanitizes meta values and strips forbidden keys');
  ok(({}).polluted === undefined, 'Object.prototype not polluted');

  // cleanStreak: day list is the source of truth for the count when the stored count is lower
  eq(cleanStreak({ current: 1, week: { daysPlayed: 1, days: ['2026-12-22', '2026-12-22', 'bad'] } }).week.daysPlayed, 1, 'duplicate/invalid day keys are dropped');
}

console.log(`\n${passed} streak checks passed`);
