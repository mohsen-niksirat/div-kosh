// Daily streak + weekly reward panel for the home screen.
// Pure DOM; styles are injected here (scoped `.st-*` classes) because style.css is
// owned by another agent. Game logic lives in ../game/streak.js (DOM-free).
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

let styleInjected = false;

const CSS = `
.st-wrap{margin-top:10px;direction:rtl;background:var(--panel,#111827);border:1px solid var(--line,#263044);border-radius:12px;padding:10px 12px}
.st-head{display:flex;align-items:baseline;justify-content:space-between;gap:8px;margin:0 0 8px}
.st-title{font-size:15px;font-weight:700;color:var(--text,#f9fafb);margin:0;white-space:nowrap}
.st-sub{font-size:11px;color:var(--muted,#9ca3af);margin:0;white-space:nowrap;font-variant-numeric:tabular-nums}
.st-days{display:grid;grid-template-columns:repeat(7,1fr);gap:4px;margin:0 0 8px}
.st-day{display:flex;flex-direction:column;align-items:center;gap:3px;min-width:0}
.st-dot{display:block;width:22px;height:22px;border-radius:50%;border:2px solid var(--line,#374151);background:transparent;box-sizing:border-box}
.st-day.is-played .st-dot{border-color:#f59e0b;background:linear-gradient(180deg,#fbbf24,#d97706)}
.st-day.is-today .st-dot{box-shadow:0 0 0 2px rgba(249,250,251,.55)}
.st-day.is-future{opacity:.55}
.st-dname{font-size:9px;line-height:11px;color:var(--muted,#9ca3af);white-space:nowrap;overflow:hidden;max-width:100%}
.st-day.is-today .st-dname{color:var(--text,#f9fafb);font-weight:700}
.st-week{margin:0 0 8px;font-size:11px;color:var(--muted,#9ca3af)}
.st-week b{color:var(--text,#f9fafb);font-variant-numeric:tabular-nums}
.st-actions{display:flex;gap:6px;flex-wrap:wrap}
.st-claim{flex:1 1 140px;min-width:0;font:inherit;font-size:12px;font-weight:700;padding:7px 10px;border-radius:9px;border:0;background:linear-gradient(180deg,#f59e0b,#d97706);color:#1c1917;cursor:pointer;touch-action:manipulation;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-variant-numeric:tabular-nums}
.st-claim:disabled{background:#1f2937;color:#6b7280;cursor:default}
.st-claim.is-done{background:rgba(34,197,94,.18);color:var(--good,#22c55e)}
.st-hints{display:flex;gap:6px 14px;flex-wrap:wrap;margin:6px 0 0;padding:0;list-style:none}
.st-hints li{font-size:10px;line-height:14px;color:var(--muted,#9ca3af);margin:0}
@media (max-width:380px){
  .st-wrap{padding:8px}
  .st-title{font-size:14px}
  .st-sub{font-size:10px}
  .st-days{gap:2px}
  .st-dot{width:18px;height:18px}
  .st-dname{font-size:8px}
  .st-claim{font-size:11px;padding:6px 8px}
}
`;

/** Monday → Sunday, as the reward week (ISO, Monday-start) is counted. */
const DAY_NAMES = ['دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه', 'شنبه', 'یکشنبه'];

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
  const wk = weekKey(key) || key;
  const todayIdx = Math.max(0, weekdayIndex(key));
  const played = new Set(Array.isArray(st.week.days) ? st.week.days : []);

  const days = DAY_NAMES.map((name, i) => {
    const dayKey = shiftKey(wk, i);
    const cls = ['st-day'];
    if (played.has(dayKey)) cls.push('is-played');
    if (i === todayIdx) cls.push('is-today');
    else if (i > todayIdx) cls.push('is-future');
    return `<span class="${cls.join(' ')}" title="${name}${played.has(dayKey) ? ' — بازی شده' : ''}"><i class="st-dot"></i><span class="st-dname">${name}</span></span>`;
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
        <button type="button" class="st-claim${streakDone ? ' is-done' : ''}" data-st-claim="streak" ${streakCoins > 0 ? '' : 'disabled'}>دریافت جایزه‌ی زنجیره${streakCoins > 0 ? ` · ${fa(streakCoins)} 🪙` : ''}</button>
        <button type="button" class="st-claim${weekDone ? ' is-done' : ''}" data-st-claim="week" ${weekCoins > 0 ? '' : 'disabled'}>دریافت جایزه‌ی هفته${weekCoins > 0 ? ` · ${fa(weekCoins)} 🪙` : ''}</button>
      </div>
      <ul class="st-hints"><li>${streakHint}</li><li>${weekHint}</li></ul>
    </div>`;
}

/**
 * Render the streak panel into `mountEl` (no-op when null).
 * @param save     save object — save.streak is normalized for today/this week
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
