// Server-side catalog mirrored from web/data/shop.json and web/data/meta.json.
// No imports outside tgcloud/. Parity-tested in tests/backend.test.mjs.

export const HERO_UNLOCK_COSTS = Object.freeze({
  rostam: 0,
  sohrab: 400,
  gordafarid: 700,
  siavash: 1000,
  zal: 1100,
  arash: 1200,
  kaveh: 1300,
  esfandiyar: 1400,
  tahmineh: 1500,
  bijan: 1600,
  faramarz: 1700,
  bahram: 1800,
});

export const DAILY_HEROES = Object.freeze(['rostam', 'sohrab', 'gordafarid', 'siavash']);

export const META_UPGRADES = Object.freeze([
  { id: 'vitality', name: 'جان', maxLevel: 5, value: 0.1, baseCost: 40, costGrowth: 1.6 },
  { id: 'might', name: 'آسیب', maxLevel: 5, value: 0.05, baseCost: 50, costGrowth: 1.6 },
  { id: 'swiftness', name: 'سرعت', maxLevel: 5, value: 0.03, baseCost: 40, costGrowth: 1.6 },
  { id: 'greed', name: 'جذب گنج', maxLevel: 5, value: 0.1, baseCost: 60, costGrowth: 1.6 },
  { id: 'second_weapon', name: 'سلاح دوم', maxLevel: 1, value: 1, baseCost: 300, costGrowth: 1 },
  { id: 'unlock_sohrab', name: 'سهراب', maxLevel: 1, value: 1, baseCost: 400, costGrowth: 1 },
  { id: 'unlock_gordafarid', name: 'گردآفرید', maxLevel: 1, value: 1, baseCost: 700, costGrowth: 1 },
  { id: 'unlock_siavash', name: 'سیاوش', maxLevel: 1, value: 1, baseCost: 1000, costGrowth: 1 },
  { id: 'armor', name: 'زره رویین', maxLevel: 3, value: 1, baseCost: 80, costGrowth: 1.8 },
  { id: 'recovery', name: 'مرهم سیمرغ', maxLevel: 5, value: 0.15, baseCost: 60, costGrowth: 1.7 },
  { id: 'luck', name: 'بخت فرّخ', maxLevel: 5, value: 0.1, baseCost: 70, costGrowth: 1.7 },
  { id: 'growth', name: 'فراگیری', maxLevel: 5, value: 0.03, baseCost: 60, costGrowth: 1.65 },
  { id: 'revival', name: 'رستاخیز', maxLevel: 1, value: 1, baseCost: 500, costGrowth: 1 },
  { id: 'unlock_zal', name: 'زال', maxLevel: 1, value: 1, baseCost: 1100, costGrowth: 1 },
  { id: 'unlock_arash', name: 'آرش', maxLevel: 1, value: 1, baseCost: 1200, costGrowth: 1 },
  { id: 'unlock_kaveh', name: 'کاوه', maxLevel: 1, value: 1, baseCost: 1300, costGrowth: 1 },
  { id: 'unlock_esfandiyar', name: 'اسفندیار', maxLevel: 1, value: 1, baseCost: 1400, costGrowth: 1 },
  { id: 'unlock_tahmineh', name: 'تهمینه', maxLevel: 1, value: 1, baseCost: 1500, costGrowth: 1 },
  { id: 'unlock_bijan', name: 'بیژن', maxLevel: 1, value: 1, baseCost: 1600, costGrowth: 1 },
  { id: 'unlock_faramarz', name: 'فرامرز', maxLevel: 1, value: 1, baseCost: 1700, costGrowth: 1 },
  { id: 'unlock_bahram', name: 'بهرام گور', maxLevel: 1, value: 1, baseCost: 1800, costGrowth: 1 },
]);

export const META_BY_ID = Object.freeze(
  Object.fromEntries(META_UPGRADES.map((u) => [u.id, u])),
);

export const SHOP_ITEMS = Object.freeze([
  { id: 'golden_hands', title: 'دست طلایی', desc: '۲ برابر سکه در تمام دست‌ها', stars: 50, kind: 'golden_hands', value: 1 },
  { id: 'rerolls_pack', title: 'بسته‌ی بازچینی', desc: '۵ بار بازچینی انتخاب ارتقا', stars: 30, kind: 'rerolls', value: 5 },
  { id: 'coin_pouch_small', title: 'کیسه‌ی سکه کوچک', desc: '۲۵۰ سکه‌ی بازی برای ارتقای دائمی', stars: 20, kind: 'coins', value: 250 },
  { id: 'coin_pouch_big', title: 'کیسه‌ی سکه بزرگ', desc: '۸۰۰ سکه‌ی بازی برای ارتقای دائمی', stars: 55, kind: 'coins', value: 800 },
]);

export const SHOP_BY_ID = Object.freeze(
  Object.fromEntries(SHOP_ITEMS.map((item) => [item.id, item])),
);

export function metaCost(def, currentLevel) {
  return Math.round(def.baseCost * Math.pow(def.costGrowth, currentLevel));
}

export function dailyHeroFor(dayKey) {
  const [y, m, d] = String(dayKey).split('-').map(Number);
  const doy = Math.floor((Date.UTC(y, m - 1, d) - Date.UTC(y, 0, 1)) / 86400000) + 1;
  return DAILY_HEROES[((doy % DAILY_HEROES.length) + DAILY_HEROES.length) % DAILY_HEROES.length];
}
