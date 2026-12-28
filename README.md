# دیوکُش ⚔️

بازی آرکید سبک Vampire Survivors: رستم در برابر موج دیوان شاهنامه. هر دست ۱۰ دقیقه، دیو سپید در دقیقه‌ی ۵ و اکوان دیو در دقیقه‌ی ۱۰. حرکت با یک انگشت یا WASD، شلیک خودکار، هر سطح‌گیری یک ارتقا، سکه‌ی هر دست برای ارتقای دائمی.

## بازی

- وب: `https://mohsen-niksirat.github.io/div-kosh/` (بعد از فعال‌کردن Pages)
- تلگرام (به‌زودی): `@divkosh_bot`

## توسعه

```powershell
npm test                       # تست قواعد بازی
node tests/balance.mjs 300     # شبیه‌سازی تعادل با AI
node tests/serve.mjs           # سرور محلی http://localhost:5173
```

همه‌ی اعداد بازی در `web/data/*.json` هستند. نقشه‌ی کامل پروژه و وضعیت فازها در [AGENT_GUIDE.md](AGENT_GUIDE.md) و طرح کامل در [docs/DESIGN.md](docs/DESIGN.md).

## GitHub Pages و PWA

روش پیشنهادی (یک منبع قطعی): Settings → Pages → Source: **GitHub Actions**. ورک‌فلو `.github/workflows/pages.yml` پوشه‌ی `web/` را مستقیماً در ریشه منتشر می‌کند.
(روش قدیمی‌تر **Deploy from a branch** روی شاخه‌ی `main` / `/ (root)` هم با ریدایرکت `index.html` ریشه به `web/` همچنان کار می‌کند، اما این دو را همزمان به کار نبرید.)

پس از تغییر هر فایل داخل `web/`، نسخه‌ی کش آفلاین را به‌روز کنید:

```powershell
npm run sw:bump   # محاسبه‌ی هش SHA-256 و به‌روزرسانی web/sw.js
npm run sw:check  # بررسی هم‌خوانی هش کش با فایل‌های web/
```

## ساختار

```
web/           بازی (HTML + JS + data/)
tests/         تست و شبیه‌سازی تعادل
tgcloud/       بک‌اند تلگرام (فعلاً استفاده نمی‌شود)
docs/          سند طراحی
```

