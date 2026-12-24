// Records: personal bests + best-runs leaderboard for the home screen.
// Pure DOM, no game imports; styles are injected here (scoped `.rec-*` classes)
// because style.css is owned by another agent.

import { HISTORY_LIMIT } from '../core/save.js';

let styleInjected = false;

const CSS = `
.rec-wrap{margin-top:4px}
.rec-bests{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin:8px 0 12px}
.rec-best{background:var(--panel,#111827);border:1px solid var(--line,#263044);border-radius:10px;padding:8px 6px;text-align:center;min-width:0}
.rec-best .rec-label{display:block;font-size:11px;color:var(--muted,#9ca3af);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rec-best strong{display:block;font-size:17px;color:var(--text,#f9fafb);font-variant-numeric:tabular-nums;margin-top:2px}
.rec-best.is-best strong{color:var(--ember,#f59e0b)}
.rec-best.is-win strong{color:var(--good,#22c55e)}
.rec-table{width:100%;border-collapse:collapse;font-size:13px;font-variant-numeric:tabular-nums}
.rec-table th,.rec-table td{padding:6px 4px;text-align:right;white-space:nowrap}
.rec-table th{color:var(--muted,#9ca3af);font-weight:600;font-size:11px;border-bottom:1px solid var(--line,#263044)}
.rec-table tbody tr{border-bottom:1px solid rgba(38,48,68,.55)}
.rec-table tbody tr:last-child{border-bottom:0}
.rec-table td.rec-rank{color:var(--muted,#9ca3af);width:1.6em}
.rec-table tbody tr:nth-child(1) td.rec-rank{color:var(--ember,#f59e0b)}
.rec-table tbody tr:nth-child(2) td.rec-rank{color:#cbd5e1}
.rec-table tbody tr:nth-child(3) td.rec-rank{color:#b45309}
.rec-table td.rec-score{font-weight:700;color:var(--text,#f9fafb)}
.rec-win{color:var(--good,#22c55e)}
.rec-loss{color:var(--bad,#ef4444)}
.rec-empty{color:var(--muted,#9ca3af);font-size:13px;padding:10px 0;text-align:center}
.rec-weapons{display:block;color:var(--muted,#9ca3af);font-size:11px;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;direction:rtl}
.rec-more{color:var(--muted,#9ca3af);font-size:11px;text-align:center;margin-top:6px}
@media (max-width:380px){
  .rec-bests{grid-template-columns:repeat(2,1fr);gap:6px}
  .rec-best{padding:6px 4px}
  .rec-best strong{font-size:15px}
  .rec-table{font-size:12px}
  .rec-table th,.rec-table td{padding:5px 2px}
  .rec-table th:nth-child(4),.rec-table td:nth-child(4){display:none}
  .rec-weapons{display:none}
}`;

function fa(n) {
  return Number(n || 0).toLocaleString('fa-IR');
}

function clock(t) {
  const s = Math.floor(Number(t) || 0);
  const pad = String(s % 60).padStart(2, '0');
  return `${fa(Math.floor(s / 60))}:${fa(pad)}`;
}

function ensureStyle(doc) {
  if (styleInjected || !doc?.getElementById) return;
  if (doc.getElementById('rec-style')) {
    styleInjected = true;
    return;
  }
  const tag = doc.createElement('style');
  tag.id = 'rec-style';
  tag.textContent = CSS;
  doc.head.appendChild(tag);
  styleInjected = true;
}

function bestsRow(pb) {
  const cells = [
    { label: 'بهترین امتیاز', value: fa(pb.score), cls: '' },
    { label: 'بیشترین کشتار', value: fa(pb.kills), cls: '' },
    { label: 'طولانی‌ترین بقا', value: clock(pb.time), cls: '' },
    { label: 'پیروزی', value: pb.won ? 'بله' : 'خیر', cls: pb.won ? ' is-win' : '' },
  ];
  return `<div class="rec-bests" role="group" aria-label="رکوردهای شخصی">${cells
    .map((c) => `<div class="rec-best${c.cls}"><span class="rec-label">${c.label}</span><strong>${c.value}</strong></div>`)
    .join('')}</div>`;
}

function weaponsText(run) {
  const ws = Array.isArray(run.weapons) ? run.weapons : [];
  return ws.map((w) => `${w.id} ${fa(w.level)}`).join('، ');
}

function table(history) {
  if (!history.length) {
    return '<p class="rec-empty">هنوز دستی ثبت نشده — اولین نبرد را شروع کن!</p>';
  }
  const rows = history
    .map((r, i) => {
      const result = r.won
        ? '<span class="rec-win">پیروزی</span>'
        : '<span class="rec-loss">شکست</span>';
      const ws = weaponsText(r);
      return `<tr>
        <td class="rec-rank">${fa(i + 1)}</td>
        <td class="rec-score">${fa(r.score)}</td>
        <td>${fa(r.kills)}</td>
        <td>${clock(r.time)}</td>
        <td>${result}</td>
      </tr>`;
    })
    .join('');
  const extra =
    history.length >= HISTORY_LIMIT
      ? `<p class="rec-more">${fa(HISTORY_LIMIT)} دست برتر</p>`
      : '';
  return `<table class="rec-table" dir="rtl"><thead><tr>
      <th>#</th><th>امتیاز</th><th>کشتار</th><th>زمان</th><th>نتیجه</th>
    </tr></thead><tbody>${rows}</tbody></table>${extra}`;
}

function weaponNames(data) {
  return (id) => data?.weapons?.[id]?.name || id;
}

/**
 * Render personal bests + the best-runs leaderboard into `mountEl`.
 * @param save    save object (v2) with `personalBests` and `history`
 * @param mountEl container element (or null → no-op)
 * @param data    optional game data (weapon names for tooltips)
 */
export function renderRecords(save, mountEl, data = null) {
  if (!mountEl || !mountEl.ownerDocument) return;
  const doc = mountEl.ownerDocument;
  ensureStyle(doc);
  const pb = save?.personalBests || { score: 0, kills: 0, text: 0, time: 0, won: false };
  const history = Array.isArray(save?.history) ? save.history : [];
  mountEl.innerHTML = bestsRow(pb) + table(history);
  mountEl._recName = weaponNames(data);
}

export default renderRecords;
