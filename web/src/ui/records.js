// Records: personal bests + best-runs history (local + optional Telegram leaderboards).
// Pure DOM, no game imports; scoped `.rec-*` styles injected once.

import { HISTORY_LIMIT } from '../core/save.js';

let styleInjected = false;

const CSS = `
.rec-wrap{width:100%;margin-top:4px}
.rec-title{font-size:15px;font-weight:700;color:var(--accent-2,#f5c15d);margin:0 0 8px;text-align:start}
.rec-scope{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:4px;margin:0 0 10px;padding:3px;border-radius:10px;border:1px solid var(--line,#31293d);background:var(--panel,#17131d)}
.rec-scope-btn{min-height:44px;padding:6px 4px;border:0;border-radius:8px;background:transparent;color:var(--muted,#b8ad9b);font:inherit;font-size:12px;font-weight:600;cursor:pointer;white-space:nowrap}
.rec-scope-btn[aria-pressed="true"]{background:var(--panel-2,#221c29);color:var(--accent-2,#f5c15d);font-weight:800;border-bottom:2px solid var(--accent-2,#f5c15d)}
.rec-scope-btn:focus-visible{outline:2px solid var(--accent-2,#f5c15d);outline-offset:1px}
.rec-bests{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin:0 0 10px}
.rec-best{background:var(--panel,#17131d);border:1px solid var(--line,#31293d);border-radius:10px;padding:8px 6px;text-align:center;min-width:0}
.rec-best .rec-label{display:block;font-size:11px;color:var(--muted,#b8ad9b);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rec-best strong{display:block;font-size:17px;color:var(--text,#efe6d5);font-variant-numeric:tabular-nums;margin-top:2px}
.rec-best.is-best strong{color:var(--accent-2,#f5c15d)}
.rec-best.is-win strong{color:#67d39c}
.rec-table{width:100%;border-collapse:collapse;font-size:13px;font-variant-numeric:tabular-nums}
.rec-table th,.rec-table td{padding:6px 4px;text-align:start;white-space:nowrap}
.rec-table th{color:var(--muted,#b8ad9b);font-weight:600;font-size:11.5px;border-bottom:1px solid var(--line,#31293d)}
.rec-table tbody tr{border-bottom:1px solid rgba(49,41,61,.65)}
.rec-table tbody tr:last-child{border-bottom:0}
.rec-table td.rec-rank{color:var(--muted,#b8ad9b);width:1.6em}
.rec-table tbody tr:nth-child(1) td.rec-rank{color:var(--accent-2,#f5c15d)}
.rec-table tbody tr:nth-child(2) td.rec-rank{color:#dfd5c3}
.rec-table tbody tr:nth-child(3) td.rec-rank{color:#c98a2e}
.rec-table td.rec-score{font-weight:700;color:var(--text,#efe6d5)}
.rec-win{color:#67d39c}
.rec-loss{color:var(--bad-text,#f08080)}
.rec-empty{color:var(--muted,#b8ad9b);font-size:13px;padding:12px;text-align:center;background:var(--panel,#17131d);border:1px solid var(--line,#31293d);border-radius:12px}
.rec-error{color:#f6d5d5;font-size:13px;padding:12px;text-align:center;background:rgba(70,20,24,.45);border:1px solid rgba(217,72,72,.5);border-radius:12px;display:flex;flex-direction:column;gap:8px;align-items:center}
.rec-retry{min-height:44px;padding:8px 16px;border-radius:10px;border:1px solid #9f6712;background:var(--accent,#e5a43a);color:#1a1103;font:inherit;font-size:13px;font-weight:700;cursor:pointer}
.rec-more{color:var(--muted,#b8ad9b);font-size:11.5px;text-align:center;margin-top:6px}
@media (max-width:380px){
  .rec-bests{grid-template-columns:repeat(2,1fr);gap:6px}
  .rec-best{padding:7px 6px}
  .rec-best strong{font-size:15px}
  .rec-table{font-size:12px}
  .rec-table th,.rec-table td{padding:5px 3px}
  .rec-table th:nth-child(4),.rec-table td:nth-child(4){display:none}
  .rec-scope-btn{font-size:11px;padding:6px 2px}
}`;

function fa(n) {
  return Number(n || 0).toLocaleString('fa-IR');
}

function faDigits(str) {
  return String(str).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]);
}

function clock(t) {
  const s = Math.max(0, Math.floor(Number(t) || 0));
  const m = Math.floor(s / 60);
  const sec = String(s % 60).padStart(2, '0');
  return `${fa(m)}:${faDigits(sec)}`;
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

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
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

function localTable(history) {
  if (!history.length) {
    return '<p class="rec-empty">هنوز دستی ثبت نشده. اولین نبرد را شروع کن!</p>';
  }
  const rows = history
    .map((r, i) => {
      const result = r.won
        ? '<span class="rec-win">پیروزی</span>'
        : '<span class="rec-loss">شکست</span>';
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

function onlineTable(entries) {
  const list = Array.isArray(entries) ? entries : [];
  if (!list.length) {
    return '<p class="rec-empty">هنوز امتیازی در این رده‌بندی ثبت نشده است.</p>';
  }
  const rows = list
    .map((r, i) => {
      const name = escapeHtml(r.name || r.firstName || 'پهلوان');
      const rank = r.rank ?? i + 1;
      return `<tr>
        <td class="rec-rank">${fa(rank)}</td>
        <td>${name}</td>
        <td class="rec-score">${fa(r.score)}</td>
        <td>${fa(r.kills ?? 0)}</td>
      </tr>`;
    })
    .join('');
  return `<table class="rec-table" dir="rtl"><thead><tr>
      <th>#</th><th>پهلوان</th><th>امتیاز</th><th>کشتار</th>
    </tr></thead><tbody>${rows}</tbody></table>`;
}

function weaponNames(data) {
  return (id) => data?.weapons?.[id]?.name || id;
}

/**
 * Render personal bests + local history (plus optional online leaderboards when in Telegram).
 * @param save    save object (v2) with `personalBests` and `history`
 * @param mountEl container element (or null, no-op)
 * @param data    optional game data (weapon names for tooltips)
 * @param opts    { tgAvailable?: boolean, onLoadLeaderboard?: (mode) => Promise<{ rows }|Array> }
 */
export function renderRecords(save, mountEl, data = null, opts = {}) {
  if (!mountEl || !mountEl.ownerDocument) return;
  const doc = mountEl.ownerDocument;
  ensureStyle(doc);
  const pb = save?.personalBests || { score: 0, kills: 0, time: 0, won: false };
  const history = Array.isArray(save?.history) ? save.history : [];
  const hasOnline = Boolean(opts?.tgAvailable && typeof opts?.onLoadLeaderboard === 'function');

  if (!hasOnline) {
    mountEl.innerHTML = `<div class="rec-wrap"><h3 class="rec-title">تاریخچه‌ی دست‌ها (محلی)</h3>${bestsRow(pb)}${localTable(history)}</div>`;
    mountEl._recName = weaponNames(data);
    return;
  }

  const scope = mountEl._recScope || 'local';
  const scopeButtons = [
    ['local', 'محلی'],
    ['normal', 'برترین‌های عادی'],
    ['daily', 'برترین‌های روزانه'],
  ]
    .map(([id, label]) => `<button type="button" class="rec-scope-btn" data-rec-scope="${id}" aria-pressed="${scope === id ? 'true' : 'false'}">${label}</button>`)
    .join('');

  const drawScope = (activeScope, bodyHtml) => {
    mountEl._recScope = activeScope;
    mountEl.innerHTML = `<div class="rec-wrap">
      <h3 class="rec-title">تاریخچه و رده‌بندی</h3>
      <div class="rec-scope" role="group" aria-label="نوع رده‌بندی">${scopeButtons.replace(/aria-pressed="true"/g, 'aria-pressed="false"').replace(`data-rec-scope="${activeScope}" aria-pressed="false"`, `data-rec-scope="${activeScope}" aria-pressed="true"`)}</div>
      ${bodyHtml}
    </div>`;
    mountEl.querySelectorAll?.('[data-rec-scope]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.getAttribute('data-rec-scope');
        if (next === 'local') {
          drawScope('local', bestsRow(pb) + localTable(history));
        } else {
          loadOnline(next);
        }
      });
    });
    const retry = mountEl.querySelector?.('.rec-retry');
    if (retry) retry.addEventListener('click', () => loadOnline(activeScope));
  };

  const loadOnline = async (mode) => {
    drawScope(mode, '<p class="rec-empty" role="status">در حال دریافت رده‌بندی...</p>');
    try {
      const res = await opts.onLoadLeaderboard(mode);
      if (mountEl._recScope !== mode) return;
      const rows = Array.isArray(res) ? res : res?.rows || res?.top || [];
      drawScope(mode, onlineTable(rows));
    } catch {
      if (mountEl._recScope !== mode) return;
      drawScope(mode, '<div class="rec-error" role="alert"><p>دریافت رده‌بندی انجام نشد.</p><button type="button" class="rec-retry">تلاش دوباره</button></div>');
    }
  };

  if (scope === 'local') drawScope('local', bestsRow(pb) + localTable(history));
  else loadOnline(scope);
  mountEl._recName = weaponNames(data);
}

export default renderRecords;
