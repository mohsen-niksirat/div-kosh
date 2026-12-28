// Daily streak + weekly reward panel for the home screen.
// Pure DOM; scoped `.st-*` styles injected once. Game logic lives in ../game/streak.js.
//
//   renderStreak(save, mountEl, { onClaim })   // onClaim(kind, reward) after a successful claim

import {
  streakKey,
  streakState,
  liveCurrent,
  shiftKey,
  weekKey,
  weekdayIndex,
  nextTier,
  STREAK_TIERS,
  WEEKLY_TIERS,
  streakClaimable,
  weeklyClaimable,
  claimStreak,
  claimWeekly,
} from '../game/streak.js';
import { coinSvg } from './icons.js';

let styleInjected = false;

const CSS = `
.st-wrap{width:100%;margin-top:6px;direction:rtl;background:var(--panel,#17131d);border:1px solid var(--line,#31293d);border-radius:12px;padding:12px}
.st-head{display:flex;align-items:baseline;justify-content:space-between;gap:8px;margin:0 0 10px}
.st-title{font-size:15px;font-weight:700;color:var(--accent-2,#f5c15d);margin:0;white-space:nowrap}
.st-sub{font-size:11.5px;color:var(--muted,#b8ad9b);margin:0;white-space:nowrap;font-variant-numeric:tabular-nums}
.st-days{display:grid;grid-template-columns:repeat(7,1fr);gap:4px;margin:0 0 10px}
.st-day{display:flex;flex-direction:column;align-items:center;gap:4px;min-width:0}
.st-dot{display:block;width:24px;height:24px;border-radius:50%;border:2px solid var(--line,#31293d);background:transparent;box-sizing:border-box}
.st-day.is-played .st-dot{border-color:#e5a43a;background:linear-gradient(180deg,#f5c15d,#e5a43a)}
.st-day.is-today .st-dot{box-shadow:0 0 0 2px rgba(239,230,213,.7)}
.st-day.is-future{opacity:.68}
.st-dname{font-size:10px;line-height:12px;color:var(--muted,#b8ad9b);white-space:nowrap;overflow:hidden;max-width:100%}
.st-day.is-today .st-dname{color:var(--text,#efe6d5);font-weight:700}
.st-week{margin:0 0 10px;font-size:12px;color:var(--muted,#b8ad9b)}
.st-week b{color:var(--text,#efe6d5);font-variant-numeric:tabular-nums}
.st-actions{display:flex;gap:8px;flex-wrap:wrap}
.st-claim{flex:1 1 160px;min-width:0;min-height:44px;display:inline-flex;align-items:center;justify-content:center;gap:5px;font:inherit;font-size:12.5px;font-weight:700;padding:10px 12px;border-radius:10px;border:1px solid #9f6712;background:linear-gradient(180deg,#f5c15d,#e5a43a);color:#1a1103;cursor:pointer;touch-action:manipulation;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-variant-numeric:tabular-nums}
.st-claim:disabled{background:#1c1723;border-color:#31293d;color:#a89d8b;cursor:not-allowed}
.st-claim.is-done{background:rgba(46,160,107,.18);border-color:rgba(46,160,107,.55);color:#b7eed1}
.st-hints{display:flex;gap:6px 14px;flex-wrap:wrap;margin:8px 0 0;padding:0;list-style:none}
.st-hints li{font-size:11px;line-height:15px;color:var(--muted,#b8ad9b);margin:0}
@media (max-width:380px){
  .st-wrap{padding:10px}
  .st-title{font-size:14px}
  .st-sub{font-size:11px}
  .st-days{gap:2px}
  .st-dot{width:20px;height:20px}
  .st-dname{font-size:9px}
  .st-claim{font-size:12px;padding:10px 8px}
}
`;

/** Saturday to Friday (Persian week order, UTC Saturday start). */
const DAY_NAMES = ['شنبه', 'یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنج‌شنبه', 'جمعه'];

function satIndexOf(key) {
  const [y, m, d] = String(key).split('-').map(Number);
  const utcDay = new Date(Date.UTC(y, (m || 1) - 1, d || 1)).getUTCDay();
  return (utcDay + 1) % 7;
}

function fa(n) {
  return Number(n || 0).toLocaleString('fa-IR');
}

function ensureStyle(doc) {
  if (!doc?.getElementById) return;
  if (styleInjected || doc.getElementById('st-style')) {
    styleInjected = true;
    return;
  }
  const tag = doc.createElement('style');
  tag.id = 'st-style';
  tag.textContent = CSS;
  doc.head.appendChild(tag);
  styleInjected = true;
}

function build(save, key) {
  const st = streakState(save, key);
  const current = liveCurrent(st, key);
  const todayIdx = satIndexOf(key);
  const satStart = shiftKey(key, -todayIdx);
  const played = new Set(Array.isArray(st.week.days) ? st.week.days : []);

  const days = DAY_NAMES.map((name, i) => {
    const dayKey = shiftKey(satStart, i);
    const cls = ['st-day'];
    if (played.has(dayKey)) cls.push('is-played');
    if (i === todayIdx) cls.push('is-today');
    else if (i > todayIdx) cls.push('is-future');
    const statusLabel = `${name}${played.has(dayKey) ? ' (بازی شده)' : ''}`;
    return `<span class="${cls.join(' ')}" role="listitem" aria-label="${statusLabel}" title="${statusLabel}"><i class="st-dot" aria-hidden="true"></i><span class="st-dname">${name}</span></span>`;
  }).join('');

  const streakCoins = streakClaimable(save, key);
  const weekCoins = weeklyClaimable(save, key);
  const streakDone = current >= 3 && st.claimedAt >= current;
  const weekDone = st.week.claimed;
  const streakHint = streakDone
    ? 'جایزه‌ی زنجیره: دریافت شد'
    : `جایزه‌ی بعدی زنجیره: ${fa(nextTier(Math.max(current - 1, 0), STREAK_TIERS) || current)} روز`;
  const weekHint = weekDone
    ? 'جایزه‌ی هفته: دریافت شد'
    : `جایزه‌ی بعدی هفته: ${fa(nextTier(st.week.daysPlayed - 1, WEEKLY_TIERS) || st.week.daysPlayed)} روز بازی`;

  return `<div class="st-wrap">
      <div class="st-head">
        <h3 class="st-title">زنجیره: ${fa(current)} روز</h3>
        <p class="st-sub">بهترین: ${fa(st.best)} روز</p>
      </div>
      <div class="st-days" role="list" aria-label="روزهای این هفته">${days}</div>
      <p class="st-week">این هفته: <b>${fa(st.week.daysPlayed)}</b> روز بازی</p>
      <div class="st-actions">
        <button type="button" class="st-claim${streakDone ? ' is-done' : ''}" data-st-claim="streak" ${streakCoins > 0 ? '' : 'disabled'}>دریافت جایزه‌ی زنجیره${streakCoins > 0 ? ` · ${fa(streakCoins)} ${coinSvg()}` : ''}</button>
        <button type="button" class="st-claim${weekDone ? ' is-done' : ''}" data-st-claim="week" ${weekCoins > 0 ? '' : 'disabled'}>دریافت جایزه‌ی هفته${weekCoins > 0 ? ` · ${fa(weekCoins)} ${coinSvg()}` : ''}</button>
      </div>
      <ul class="st-hints"><li>${streakHint}</li><li>${weekHint}</li></ul>
    </div>`;
}

/**
 * Render the streak panel into `mountEl` (no-op when null).
 * @param save     save object (save.streak is normalized for today/this week)
 * @param mountEl  container element
 * @param opts     { key?: 'YYYY-MM-DD', onClaim?: (kind, reward) => void }
 */
export function renderStreak(save, mountEl, opts = {}) {
  if (!save || !mountEl || !mountEl.ownerDocument) return;
  const doc = mountEl.ownerDocument;
  ensureStyle(doc);
  const key = opts.key || streakKey();
  mountEl.innerHTML = build(save, key);
  mountEl.querySelectorAll('[data-st-claim]').forEach((btn) => {
    const fire = (e) => {
      e.preventDefault?.();
      if (btn.disabled) return;
      const kind = btn.getAttribute('data-st-claim');
      const reward = kind === 'week' ? claimWeekly(save, key) : claimStreak(save, key);
      if (reward > 0) {
        opts.onClaim?.(kind, reward);
        renderStreak(save, mountEl, opts);
      }
    };
    btn.addEventListener('pointerup', fire);
    btn.addEventListener('click', fire);
  });
}

export default renderStreak;
