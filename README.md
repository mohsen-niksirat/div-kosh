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

## GitHub Pages

Settings → Pages → Source: **Deploy from a branch** → Branch `main`, Folder `/ (root)`. سپس `index.html` ریشه به `web/` هدایت می‌کند. (ワークフلو `.github/workflows/pages.yml` هم موجود است؛ اگر Pages را روی «GitHub Actions» بگذارید همان `web/` را در ریشه منتشر می‌کند.)

## ساختار

```
web/           بازی (HTML + JS + data/)
tests/         تست و شبیه‌سازی تعادل
tgcloud/       بک‌اند تلگرام (فعلاً استفاده نمی‌شود)
docs/          سند طراحی
```

