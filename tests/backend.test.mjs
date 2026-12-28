// Backend contract tests against a real SQLite adapter (no network).
// Run: node --import ./tests/sdk-shim.mjs tests/backend.test.mjs

import assert from 'node:assert/strict';
import { setAdapter } from './sdk-shim.mjs';
import { createSdk } from './sdk-adapter.mjs';

let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; console.log('ok  -', m); };

const sdk = createSdk();
setAdapter(sdk);

// backend modules import `sdk` -> resolved to the stub -> adapter (dynamic import AFTER setAdapter)
const { weekKey, maxPlausibleScore, maxPlausibleKills, maxPlausibleBossKills, coinsForRun } = await import('../tgcloud/lib/rules.js');
const me = (await import('../tgcloud/endpoints/me.js')).default;
const runStart = (await import('../tgcloud/endpoints/runStart.js')).default;
const runEnd = (await import('../tgcloud/endpoints/runEnd.js')).default;
const leaderboard = (await import('../tgcloud/endpoints/leaderboard.js')).default;
const shopInvoice = (await import('../tgcloud/endpoints/shopInvoice.js')).default;
const preCheckout = (await import('../tgcloud/handlers/pre_checkout_query.js')).default;
const paid = (await import('../tgcloud/handlers/successful_payment.js')).default;
const message = (await import('../tgcloud/handlers/message.js')).default;

const ctx = (id, name = 'پهلوان') => ({ initData: { user: { id, first_name: name } } });
const WAVES = { bosses: [{ time: 300 }, { time: 600 }], minutes: [{ t: 0, spawnEvery: 1.8, maxEnemies: 25 }, { t: 45, spawnEvery: 1.3, maxEnemies: 45 }] };

// rules
ok(/^sat-2026-\d\d-\d\d$/.test(weekKey('2026-12-24')), 'weekKey returns a Saturday-anchored sat-YYYY-MM-DD key');
ok(weekKey('2026-12-24') === 'sat-2026-12-19', '2026-12-24 (Thu) belongs to Persian week starting Sat 2026-12-19');
ok(weekKey('2026-12-26') === 'sat-2026-12-26', '2026-12-26 (Sat) starts a new Persian week');
ok(maxPlausibleScore({ seconds: 0, waves: WAVES }) === 0, 'zero seconds -> zero max score');
ok(maxPlausibleScore({ seconds: 60, waves: WAVES }) > 0, 'positive seconds -> positive cap');
ok(coinsForRun({ kills: 10, bossKills: 0, won: false }) === 8, 'coins: 10 kills -> 8');
const FULL_WAVES = {
  bosses: [{ time: 300 }, { time: 600 }],
  summon: { start: 600, cooldown: 14, count: 4 },
  minutes: [
    { t: 0, spawnEvery: 1.15, maxEnemies: 30 },
    { t: 45, spawnEvery: 0.85, maxEnemies: 55 },
    { t: 120, spawnEvery: 0.74, maxEnemies: 75 },
    { t: 180, spawnEvery: 0.68, maxEnemies: 80 },
    { t: 240, spawnEvery: 0.63, maxEnemies: 90 },
    { t: 330, spawnEvery: 0.6, maxEnemies: 100 },
    { t: 420, spawnEvery: 0.57, maxEnemies: 100 },
    { t: 510, spawnEvery: 0.54, maxEnemies: 100 },
  ],
};
const cap300 = maxPlausibleKills({ seconds: 300, waves: FULL_WAVES });
const cap10 = maxPlausibleKills({ seconds: 10, waves: FULL_WAVES });
ok(maxPlausibleKills({ seconds: 600, waves: FULL_WAVES }) >= 900, '600s kill budget matches denser waves');
ok(maxPlausibleBossKills({ seconds: 10, waves: FULL_WAVES }) === 0, 'no boss kills allowed at 10s');
ok(maxPlausibleBossKills({ seconds: 300, waves: FULL_WAVES }) === 1, '1 boss kill allowed at 300s');
ok(maxPlausibleBossKills({ seconds: 600, waves: FULL_WAVES }) === 2, '2 boss kills allowed at 600s');

// profile
const m1 = await me({}, ctx(1, 'رستم‌زاد'));
ok(m1.user.coins === 0 && m1.rank.rank === null, 'new user: zero coins, no rank');
const m2 = await me({}, ctx(1, 'رستم‌زاد'));
ok(m2.user.runs === 0, 'me is idempotent (no duplicate user)');

// run lifecycle (clock is injectable so a run can be "played" for 300 s in a test)
let fakeNow = Math.floor(Date.now() / 1000);
globalThis.__nowSec = () => fakeNow;
const s = await runStart({ heroId: 'sohrab' }, ctx(1));
ok(!!s.token && typeof s.seed === 'number', 'runStart returns token + seed');
fakeNow += 300;
const e1 = await runEnd({ token: s.token, seconds: 300, kills: 200, bossKills: 1, score: 9000 }, ctx(1));
ok(e1.ok && e1.score > 0 && e1.coins > 0, 'runEnd accepts a plausible run');
ok(!(e1.capped), 'plausible score is not capped');
const s2 = await runStart({}, ctx(1));
fakeNow += 300;
const e2 = await runEnd({ token: s2.token, seconds: 300, kills: 99999, bossKills: 1, score: 99999999 }, ctx(1));
ok(e2.capped === true, 'impossible score and kills are capped');
ok(e2.kills === cap300, `kills clamped to plausible budget (got ${e2.kills}, expected ${cap300})`);
ok(e2.coins === coinsForRun({ kills: e2.kills, bossKills: e2.bossKills, won: false }) && e2.coins < 1000, `coins bounded by capped kills (got ${e2.coins})`);
const sBoss = await runStart({}, ctx(1));
fakeNow += 10;
const eBoss = await runEnd({ token: sBoss.token, seconds: 10, kills: 500, bossKills: 2, score: 50000 }, ctx(1));
ok(eBoss.capped === true && eBoss.bossKills === 0, `bossKills capped at 10s (got ${eBoss.bossKills})`);
ok(eBoss.kills === cap10 && eBoss.coins <= 20, `early-exit kills/coins capped (kills=${eBoss.kills}, coins=${eBoss.coins})`);
const s3 = await runStart({}, ctx(1));
const e3 = await runEnd({ token: s3.token, seconds: 300, kills: 50, bossKills: 0, score: 1000 }, ctx(1));
ok(e3.seconds < 300, 'claimed time beyond wall clock is clamped');
const bad = await runEnd({ token: 'nope', seconds: 10 }, ctx(1)).catch((x) => x);
ok(bad instanceof Error, 'unknown token -> error');

// leaderboards
const sLb2 = await runStart({}, ctx(2, 'سهراب'));
fakeNow += 120;
const eLb2 = await runEnd({ token: sLb2.token, seconds: 120, kills: 50, bossKills: 0, score: 2000 }, ctx(2));
ok(eLb2.seconds === 120 && eLb2.score === 2000 && !eLb2.capped, 'second player run completes with full duration');
const lb = await leaderboard({ scope: 'weekly' }, ctx(1));
console.log('   rows:', JSON.stringify(lb.rows), 'rank:', JSON.stringify(lb.rank));
ok(lb.rows.length >= 2, 'leaderboard lists both players');
ok(lb.rows[0].score >= lb.rows[1].score, 'leaderboard sorted desc');

// payments
const inv = await shopInvoice({ item: 'golden_hand' }, ctx(1));
ok(inv.url.startsWith('https://t.me/'), 'shopInvoice returns an invoice link');
await preCheckout({ id: 'pcq1' });
ok(sdk.sent.some((s) => s.method === 'answerPreCheckoutQuery'), 'pre-checkout answered');
const payMsg = { chat: { id: 1 }, from: { id: 1, first_name: 'رستم‌زاد' }, successful_payment: { telegram_payment_charge_id: 'chg-1', invoice_payload: 'golden_hand:1:1' } };
await paid(payMsg);
const m3 = await me({}, ctx(1));
ok(JSON.parse(JSON.stringify(m3.user)).user === undefined, 'shape');
ok((JSON.parse(sdk.sqlite.prepare("SELECT meta FROM users WHERE tg_id = 1").get().meta)).golden_hands === 10, 'golden hands credited');
await paid(payMsg);
const m4 = sdk.sqlite.prepare("SELECT meta FROM users WHERE tg_id = 1").get();
ok(JSON.parse(m4.meta).golden_hands === 10, 'payment credited only once (idempotent)');

// message handler
await message({ chat: { id: 5 }, text: '/start' });
ok(sdk.sent.some((s) => s.method === 'sendMessage' && s.args.chat_id === 5), '/start replies');

console.log(`\n${n} backend checks passed`);
