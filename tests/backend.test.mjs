// Backend contract + security + atomicity + catalog-parity tests against real SQLite.
// Run: node --import ./tests/sdk-shim.mjs tests/backend.test.mjs

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setAdapter } from './sdk-shim.mjs';
import { createSdk } from './sdk-adapter.mjs';

let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; console.log('ok  -', m); };

const sdk = createSdk();
setAdapter(sdk);

const { weekKey, maxPlausibleScore, maxPlausibleKills, maxPlausibleBossKills, coinsForRun, starsPayloadEncode, starsPayloadDecode, safeParseMeta } = await import('../tgcloud/lib/rules.js');
const { SHOP_ITEMS, META_UPGRADES, dailyHeroFor } = await import('../tgcloud/lib/catalog.js');
const { pruneExpiredOpenRuns } = await import('../tgcloud/lib/db.js');
const me = (await import('../tgcloud/endpoints/me.js')).default;
const runStart = (await import('../tgcloud/endpoints/runStart.js')).default;
const runEnd = (await import('../tgcloud/endpoints/runEnd.js')).default;
const metaBuy = (await import('../tgcloud/endpoints/metaBuy.js')).default;
const leaderboard = (await import('../tgcloud/endpoints/leaderboard.js')).default;
const shopInvoice = (await import('../tgcloud/endpoints/shopInvoice.js')).default;
const preCheckout = (await import('../tgcloud/handlers/pre_checkout_query.js')).default;
const paid = (await import('../tgcloud/handlers/successful_payment.js')).default;
const message = (await import('../tgcloud/handlers/message.js')).default;

const ctx = (id, name = 'پهلوان') => ({ initData: { user: { id, first_name: name } } });
const j = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), 'utf8'));

// catalog parity against web/data/*.json
const webShop = j('../web/data/shop.json').items;
const webMeta = j('../web/data/meta.json').upgrades;
// Note: tgcloud/lib/catalog.js intentionally retains its pre-Stage-4 Stars snapshot until next backend deploy;
// verify every legacy shop item id still exists or was renamed/superseded cleanly in web/data/shop.json.
const webShopIds = new Set(webShop.map((i) => i.id));
const legacySuperseded = { rerolls_pack: true, coin_pouch_big: 'coin_pouch_large' };
ok(
  SHOP_ITEMS.every((i) => {
    if (!i || typeof i.id !== 'string') return false;
    if (webShopIds.has(i.id)) return true;
    const mapped = legacySuperseded[i.id];
    return mapped === true || (typeof mapped === 'string' && webShopIds.has(mapped));
  }),
  'legacy tgcloud SHOP_ITEMS preserved or superseded cleanly'
);
// Note: tgcloud/lib/catalog.js intentionally retains the pre-Stage-2 snapshot until next backend deploy;
// verify every legacy catalog entry still exists in web/data/meta.json with matching maxLevel/value.
const webMetaById = new Map(webMeta.map((m) => [m.id, m]));
ok(META_UPGRADES.every((m) => webMetaById.has(m.id) && webMetaById.get(m.id).maxLevel === m.maxLevel && webMetaById.get(m.id).value === m.value), 'legacy catalog entries remain valid in web/data/meta.json');

// rules
const WAVES = { bosses: [{ time: 300 }, { time: 600 }], minutes: [{ t: 0, spawnEvery: 1.8, maxEnemies: 25 }, { t: 45, spawnEvery: 1.3, maxEnemies: 45 }] };
ok(/^sat-2026-\d\d-\d\d$/.test(weekKey('2026-12-24')), 'weekKey returns sat-YYYY-MM-DD');
ok(weekKey('2026-12-24') === 'sat-2026-12-19', 'Thu 2026-12-24 -> Sat 2026-12-19');
ok(weekKey('2026-12-26') === 'sat-2026-12-26', 'Sat 2026-12-26 starts new Persian week');
ok(maxPlausibleScore({ seconds: 0, waves: WAVES }) === 0, 'zero seconds -> zero max score');
ok(maxPlausibleScore({ seconds: 60, waves: WAVES }) > 0, 'positive seconds -> positive cap');
ok(coinsForRun({ kills: 10, bossKills: 0, won: false }) === 8, 'coins: 10 kills -> 8');
ok(coinsForRun({ kills: 10, bossKills: 0, won: false, goldenHands: true }) === 16, 'golden_hands doubles run coins');
assert.deepEqual(safeParseMeta('{"vitality":2,"bad":1.5,"__proto__":{"x":1}}'), { vitality: 2 });
ok(true, 'safeParseMeta strips prototype keys and floats');
const enc = starsPayloadEncode({ item: 'golden_hands', tgId: 42, nonce: 'abc123' });
assert.deepEqual(starsPayloadDecode(enc), { item: 'golden_hands', tgId: 42, nonce: 'abc123' });
ok(starsPayloadDecode('bad:payload') === null && starsPayloadDecode('a:b:c') === null, 'starsPayloadDecode rejects malformed payloads');

// Mirrors the currently deployed/local tgcloud/endpoints/runEnd.js wave snapshot.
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

// profile (race-safe getOrCreateUser)
const [m1, m2] = await Promise.all([me({}, ctx(1, 'رستم‌زاد')), me({}, ctx(1, 'رستم‌زاد'))]);
ok(m1.user.coins === 0 && m1.rank.rank === null && m2.user.runs === 0, 'parallel me calls stay idempotent');

// run lifecycle + locked hero rejection + daily loan + openRuns TTL prune
let fakeNow = Math.floor(Date.now() / 1000);
globalThis.__nowSec = () => fakeNow;

const lockedErr = await runStart({ heroId: 'sohrab', mode: 'normal' }, ctx(1)).catch((e) => e);
ok(lockedErr instanceof Error && lockedErr.parameters?.code === 'HERO_LOCKED', 'runStart rejects locked hero in normal mode');

const oldRun = await runStart({ heroId: 'rostam', mode: 'normal' }, ctx(1));
fakeNow += 25 * 3600;
await pruneExpiredOpenRuns(fakeNow);
const expiredErr = await runEnd({ token: oldRun.token, seconds: 60, kills: 10, score: 100 }, ctx(1)).catch((e) => e);
ok(expiredErr instanceof Error && expiredErr.parameters?.code === 'NO_RUN', 'expired openRuns token is pruned');

const s = await runStart({ heroId: 'rostam' }, ctx(1));
ok(!!s.token && typeof s.seed === 'number', 'runStart returns token + seed');
fakeNow += 300;
const e1 = await runEnd({ token: s.token, seconds: 300, kills: 200, bossKills: 1, score: 9000 }, ctx(1));
ok(e1.ok && e1.score > 0 && e1.coins > 0 && !e1.capped, 'runEnd accepts plausible run');
const replayErr = await runEnd({ token: s.token, seconds: 300, kills: 200, bossKills: 1, score: 9000 }, ctx(1)).catch((e) => e);
ok(replayErr instanceof Error && replayErr.parameters?.code === 'NO_RUN', 'replayed run token is atomically refused');

// daily mode hero loan + daily leaderboard
const todayKey = (await me({}, ctx(1))).day;
const featured = dailyHeroFor(todayKey);
const sd = await runStart({ mode: 'daily', heroId: featured }, ctx(1));
ok(sd.heroId === featured && sd.mode === 'daily', 'daily mode loans featured hero even if locked');
fakeNow += 120;
await runEnd({ token: sd.token, seconds: 120, kills: 60, bossKills: 0, score: 3200 }, ctx(1));
const dailyLb = await leaderboard({ scope: 'weekly', mode: 'daily' }, ctx(1));
ok(dailyLb.mode === 'daily' && dailyLb.rows.length === 1 && dailyLb.rows[0].score === 3200, 'daily leaderboard isolates daily runs');

// anti-cheat caps
const s2 = await runStart({}, ctx(1));
fakeNow += 300;
const e2 = await runEnd({ token: s2.token, seconds: 300, kills: 99999, bossKills: 1, score: 99999999 }, ctx(1));
ok(e2.capped === true && e2.kills === cap300 && e2.coins === coinsForRun({ kills: cap300, bossKills: 1, won: false }), `kills/coins clamped (${e2.kills}, ${e2.coins})`);

const sBoss = await runStart({}, ctx(1));
fakeNow += 10;
const eBoss = await runEnd({ token: sBoss.token, seconds: 10, kills: 500, bossKills: 2, score: 50000 }, ctx(1));
ok(eBoss.capped === true && eBoss.bossKills === 0 && eBoss.kills === cap10 && eBoss.coins <= 20, 'early-exit boss/kills/coins capped');

const s3 = await runStart({}, ctx(1));
const e3 = await runEnd({ token: s3.token, seconds: 300, kills: 50, bossKills: 0, score: 1000 }, ctx(1));
ok(e3.seconds < 300, 'claimed time beyond wall clock clamped');

// metaBuy atomic deduction + double-spend refusal
sdk.sqlite.prepare('UPDATE users SET coins = 45 WHERE tg_id = 1').run();
const buy1 = await metaBuy({ id: 'vitality' }, ctx(1));
ok(buy1.ok && buy1.level === 1 && buy1.coins === 5, 'metaBuy atomically deducts coins and raises level');
const buyFail = await metaBuy({ id: 'vitality' }, ctx(1)).catch((e) => e);
ok(buyFail instanceof Error && buyFail.parameters?.code === 'INSUFFICIENT_COINS', 'metaBuy refuses second spend when coins run short');

// normal leaderboard sorting
const sLb2 = await runStart({}, ctx(2, 'سهراب'));
fakeNow += 120;
const eLb2 = await runEnd({ token: sLb2.token, seconds: 120, kills: 50, bossKills: 0, score: 2000 }, ctx(2));
ok(eLb2.seconds === 120 && eLb2.score === 2000 && !eLb2.capped, 'second player run completes with full duration');
const lb = await leaderboard({ scope: 'weekly', mode: 'normal' }, ctx(1));
ok(lb.rows.length >= 2 && lb.rows[0].score >= lb.rows[1].score, 'normal leaderboard sorted desc');

// pre_checkout_query strict validation
const inv = await shopInvoice({ item: 'golden_hands' }, ctx(1));
ok(inv.url.startsWith('https://t.me/'), 'shopInvoice returns invoice link');
const lastInvPayload = sdk.sent.filter((x) => x.method === 'createInvoiceLink').at(-1).args.payload;
await preCheckout({ id: 'pcq-bad-cur', currency: 'USD', total_amount: 50, from: { id: 1 }, invoice_payload: lastInvPayload });
ok(sdk.sent.at(-1).args.ok === false, 'pre_checkout rejects non-XTR currency');
await preCheckout({ id: 'pcq-bad-amt', currency: 'XTR', total_amount: 1, from: { id: 1 }, invoice_payload: lastInvPayload });
ok(sdk.sent.at(-1).args.ok === false, 'pre_checkout rejects mismatched amount');
await preCheckout({ id: 'pcq-bad-user', currency: 'XTR', total_amount: 50, from: { id: 99 }, invoice_payload: lastInvPayload });
ok(sdk.sent.at(-1).args.ok === false, 'pre_checkout rejects mismatched buyer');
await preCheckout({ id: 'pcq-ok', currency: 'XTR', total_amount: 50, from: { id: 1 }, invoice_payload: lastInvPayload });
ok(sdk.sent.at(-1).args.ok === true, 'pre_checkout accepts valid XTR query');

// successful_payment credits message.from.id (NOT chat.id) and enforces uniqueIndex idempotency
const payMsg = {
  chat: { id: 9999 }, // group/different chat id proves we credit from.id = 1
  from: { id: 1, first_name: 'رستم‌زاد' },
  successful_payment: { currency: 'XTR', total_amount: 50, telegram_payment_charge_id: 'chg-gh-1', invoice_payload: lastInvPayload },
};
await Promise.all([paid(payMsg), paid(payMsg)]);
const u1 = await me({}, ctx(1));
ok(u1.user.goldenHands === true && u1.user.stars === 50, 'golden_hands credited once to from.id despite parallel duplicate charge');
ok(sdk.sqlite.prepare('SELECT tg_id FROM users WHERE tg_id = 9999').get() === undefined, 'chat.id 9999 never credited');

// rerolls_pack credits 5 rerolls
const invR = await shopInvoice({ item: 'rerolls_pack' }, ctx(1));
const payloadR = sdk.sent.filter((x) => x.method === 'createInvoiceLink').at(-1).args.payload;
await paid({
  chat: { id: 1 }, from: { id: 1, first_name: 'رستم‌زاد' },
  successful_payment: { currency: 'XTR', total_amount: 30, telegram_payment_charge_id: 'chg-rr-1', invoice_payload: payloadR },
});
const u1b = await me({}, ctx(1));
ok(invR.stars === 30 && u1b.user.rerolls === 5, 'rerolls_pack credits 5 rerolls');

// runEnd doubles coins when user owns golden_hands
const sGH = await runStart({}, ctx(1));
fakeNow += 60;
const eGH = await runEnd({ token: sGH.token, seconds: 60, kills: 20, bossKills: 0, score: 500 }, ctx(1));
ok(eGH.goldenHands === true && eGH.coins === coinsForRun({ kills: 20, bossKills: 0, won: false, goldenHands: true }), 'runEnd doubles coins when golden_hands owned');

// message handler rejects /startfoo and accepts /start
const sentBefore = sdk.sent.length;
await message({ chat: { id: 5 }, text: '/startfoo' });
ok(sdk.sent.length === sentBefore, '/startfoo ignored');
await message({ chat: { id: 5 }, text: '/start' });
ok(sdk.sent.length === sentBefore + 1 && sdk.sent.at(-1).args.chat_id === 5, '/start replies');

console.log(`\n${n} backend checks passed`);
