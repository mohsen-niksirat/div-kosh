// Records: personal bests + best-runs history (local + optional Telegram leaderboards).
// Pure DOM, no game imports; scoped `.rec-*` styles injected once.

import { HISTORY_LIMIT } from '../core/save.js';
import { bookSvg } from './icons.js';

let styleInjected = false;
let codexStyleInjected = false;

const CODEX_CSS = `
.codex{width:100%;margin-top:8px}
.codex:empty{display:none}
.codex-details{border:1px solid var(--line,#31293d);border-radius:12px;background:var(--panel,#17131d);overflow:hidden}
.codex-summary{min-height:44px;padding:10px 12px;display:flex;align-items:center;gap:8px;cursor:pointer;list-style:none;color:var(--accent-2,#f5c15d);font-size:14.5px;font-weight:700;user-select:none}
.codex-summary::-webkit-details-marker{display:none}
.codex-summary:focus-visible{outline:2px solid var(--accent-2,#f5c15d);outline-offset:-2px}
.codex-count{margin-inline-start:auto;font-size:12px;font-weight:600;color:var(--muted,#b8ad9b);white-space:nowrap}
.codex-body{padding:0 12px 12px;display:flex;flex-direction:column;gap:10px;border-top:1px solid rgba(49,41,61,.7)}
.codex-subhead{font-size:12.5px;font-weight:700;color:var(--accent-2,#f5c15d);margin:10px 0 0;text-align:start}
.codex-note{font-size:11.5px;color:var(--muted,#b8ad9b);line-height:1.5;margin:0;text-align:start}
.codex-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px}
.codex-card{display:flex;flex-direction:column;gap:3px;padding:9px 10px;border-radius:10px;border:1px solid var(--line,#31293d);background:rgba(13,11,16,.55);text-align:start;min-width:0}
.codex-card strong{font-size:13.5px;color:var(--text,#efe6d5);line-height:1.3}
.codex-card span{font-size:11.5px;color:var(--muted,#b8ad9b);line-height:1.45}
.codex-card.is-hidden strong{color:var(--muted,#b8ad9b);letter-spacing:1px}
.codex-card.is-found{border-color:rgba(245,193,93,.35);background:rgba(34,28,41,.92)}
.codex-card.is-evo.is-found{border-color:var(--accent-2,#f5c15d);background:linear-gradient(180deg,rgba(229,164,58,.18),rgba(34,28,41,.95))}
.codex-card.is-evo.is-found strong{color:#ffe09a}
.codex-card.is-evo.is-found span{color:#e2d5bf}
.codex-card.is-union.is-found{border-color:var(--lapis-2,#4da6ba);background:linear-gradient(135deg,rgba(42,125,145,.24),rgba(229,164,58,.14) 58%,rgba(34,28,41,.96));box-shadow:inset 0 0 0 1px rgba(245,193,93,.32)}
.codex-card.is-union.is-found strong{color:#fff3d6}
.codex-card.is-union.is-found span{color:#d7e8ec}
@media (max-width:380px){
  .codex-grid{grid-template-columns:minmax(0,1fr)}
  .codex-summary{flex-wrap:wrap;gap:4px 8px;font-size:13.5px}
}`;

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

function localTable(history, data = null) {
  if (!history.length) {
    return '<p class="rec-empty">هنوز دستی ثبت نشده. اولین نبرد را شروع کن!</p>';
  }
  const heroLabel = (id) => data?.heroes?.[id]?.name || id || 'رستم';
  const stageLabel = (id) => (data?.stages?.[id]?.name || id || 'دژ سپید').replace(/^خوان\s*[۰-۹\d]+:\s*/, '');
  const rows = history
    .map((r, i) => {
      const result = r.won
        ? '<span class="rec-win">پیروزی</span>'
        : '<span class="rec-loss">شکست</span>';
      const evo = Number.isFinite(r.firstEvoTime) ? clock(r.firstEvoTime) : '-';
      const meta = `${escapeHtml(heroLabel(r.heroId))} · ${escapeHtml(stageLabel(r.stageId))} · س${fa(r.level || 1)} · طلا ${fa(r.coins || 0)} · تکامل ${evo}`;
      return `<tr>
        <td class="rec-rank">${fa(i + 1)}</td>
        <td class="rec-score">${fa(r.score)}<small style="display:block;font-size:10px;font-weight:400;white-space:normal;line-height:1.35;color:var(--muted,#b8ad9b)">${meta}</small></td>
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
      <th>#</th><th>امتیاز و جزئیات</th><th>کشتار</th><th>زمان</th><th>نتیجه</th>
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
    mountEl.innerHTML = `<div class="rec-wrap"><h3 class="rec-title">تاریخچه‌ی دست‌ها (محلی)</h3>${bestsRow(pb)}${localTable(history, data)}</div>`;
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
          drawScope('local', bestsRow(pb) + localTable(history, data));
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

  if (scope === 'local') drawScope('local', bestsRow(pb) + localTable(history, data));
  else loadOnline(scope);
  mountEl._recName = weaponNames(data);
}

function ensureCodexStyle(doc) {
  if (codexStyleInjected || !doc?.getElementById) return;
  if (doc.getElementById('codex-style')) {
    codexStyleInjected = true;
    return;
  }
  const tag = doc.createElement('style');
  tag.id = 'codex-style';
  tag.textContent = CODEX_CSS;
  doc.head.appendChild(tag);
  codexStyleInjected = true;
}

/**
 * Render weapon & evolution discovery codex (read-only view of save.codex).
 */
export function renderCodex(save, mountEl, data = null) {
  if (!mountEl || !mountEl.ownerDocument) return;
  ensureCodexStyle(mountEl.ownerDocument);
  const weapons = Object.values(data?.weapons || {}).filter((w) => w && typeof w.id === 'string');
  const rawEvos = data?.evolutions;
  const evos = (Array.isArray(rawEvos) ? rawEvos : Object.values(rawEvos || {})).filter((e) => e && typeof e.id === 'string');
  const unions = Array.isArray(data?.unions) ? data.unions.filter((u) => u && typeof u.id === 'string') : [];
  if (!weapons.length && !evos.length && !unions.length) {
    mountEl.innerHTML = '';
    return;
  }
  const discW = new Set(Array.isArray(save?.codex?.weapons) ? save.codex.weapons : []);
  const discE = new Set(Array.isArray(save?.codex?.evolutions) ? save.codex.evolutions : []);
  const discU = new Set([...discE, ...(Array.isArray(save?.codex?.unions) ? save.codex.unions : [])]);
  const hasMohre = Array.isArray(save?.worldRelics) && save.worldRelics.includes('mohre_rostam');
  const passiveList = Array.isArray(data?.upgrades?.passives) ? data.upgrades.passives : [];
  const passiveName = (id) => passiveList.find((p) => p?.id === id)?.name || id;
  const wName = (id) => data?.weapons?.[id]?.name || unions.find((u) => u.id === id)?.name || id;
  const stageVerses = data?.landmarks?.stageVerses && typeof data.landmarks.stageVerses === 'object'
    ? data.landmarks.stageVerses
    : {};
  const stageVerseIds = Object.keys(stageVerses);
  const foundVersesMap = save?.foundVerses && typeof save.foundVerses === 'object' ? save.foundVerses : {};
  let versesFound = 0;
  let versesTotal = 0;
  const verseCardsHtml = stageVerseIds
    .map((sid) => {
      const list = Array.isArray(stageVerses[sid]) ? stageVerses[sid] : [];
      versesTotal += list.length;
      const foundSet = new Set(Array.isArray(foundVersesMap[sid]) ? foundVersesMap[sid] : []);
      const sName = (data?.stages?.[sid]?.name || sid).replace(/^خوان\s*[۰-۹\d]+:\s*/, '');
      const items = list
        .map((couplet, idx) => {
          if (foundSet.has(idx)) {
            versesFound++;
            const lineA = escapeHtml(couplet?.[0] || '');
            const lineB = escapeHtml(couplet?.[1] || '');
            return `<div class="codex-card is-found"><strong>${escapeHtml(sName)} · بیت ${fa(idx + 1)}</strong><span class="nastaliq" style="font-size:15px;line-height:1.7;color:var(--text,#efe6d5)">${lineA}<br>${lineB}</span></div>`;
          }
          return `<div class="codex-card is-hidden"><strong>${escapeHtml(sName)} · بیت ${fa(idx + 1)}</strong><span>در سنگ‌نوشته‌های خوان کشف کن</span></div>`;
        })
        .join('');
      return items;
    })
    .join('');

  const campVersesMap = save?.campaign?.verses && typeof save.campaign.verses === 'object' ? save.campaign.verses : {};
  const campStories = Array.isArray(data?.dastan?.stories) ? data.dastan.stories.filter((s) => s && s.enabled && Array.isArray(s.khans)) : [];
  let campVersesFound = 0;
  let campVersesTotal = 0;
  const campVerseCardsHtml = campStories
    .flatMap((st) =>
      st.khans.map((k) => {
        campVersesTotal++;
        const saved = campVersesMap[k.id];
        if (saved && (Array.isArray(saved.endVerse) || Array.isArray(saved.startVerse))) {
          campVersesFound++;
          const c = saved.endVerse || saved.startVerse;
          return `<div class="codex-card is-found"><strong>${escapeHtml(k.title)}</strong><span class="nastaliq" style="font-size:15px;line-height:1.7;color:var(--text,#efe6d5)">${escapeHtml(c[0] || '')}<br>${escapeHtml(c[1] || '')}</span></div>`;
        }
        return `<div class="codex-card is-hidden"><strong>${escapeHtml(k.title)}</strong><span>با پایان این خوان در کدکس ثبت می‌شود</span></div>`;
      })
    )
    .join('');

  const foundCount =
    weapons.filter((w) => discW.has(w.id)).length +
    evos.filter((e) => discE.has(e.id)).length +
    unions.filter((u) => discU.has(u.id)).length +
    versesFound +
    campVersesFound;
  const totalCount = weapons.length + evos.length + unions.length + versesTotal + campVersesTotal;

  const weaponCards = weapons
    .map((w) => {
      const found = discW.has(w.id);
      const evo = evos.find((e) => e.weapon === w.id);
      const evoHint = evo
        ? discE.has(evo.id)
          ? `تکامل: ${escapeHtml(evo.name)} (${escapeHtml(passiveName(evo.passive))})`
          : hasMohre || found
            ? `جفت تکامل: ${escapeHtml(passiveName(evo.passive))}`
            : 'جفت تکامل: پس از کشف یا با مهره‌ی رستم'
        : '';
      if (!found) {
        return `<div class="codex-card is-hidden"><strong>???</strong><span>${evoHint || 'در نبرد کشف کن'}</span></div>`;
      }
      const desc = escapeHtml(w.summary || 'سلاح پهلوانی');
      return `<div class="codex-card is-found"><strong>${escapeHtml(w.name || w.id)}</strong><span>${desc}</span>${evoHint ? `<small style="display:block;color:var(--accent-2,#f5c15d);margin-top:3px">${evoHint}</small>` : ''}</div>`;
    })
    .join('');

  const evoCards = evos
    .map((e) => {
      const found = discE.has(e.id);
      const pair = `${wName(e.weapon)} + ${passiveName(e.passive)}`;
      if (!found) {
        const hint = hasMohre || discW.has(e.weapon) ? `دستور: ${escapeHtml(pair)}` : 'با مهره‌ی رستم آشکار می‌شود';
        return `<div class="codex-card is-evo is-hidden"><strong>???</strong><span>${hint}</span></div>`;
      }
      return `<div class="codex-card is-evo is-found"><strong>${escapeHtml(e.name || e.id)}</strong><span>${escapeHtml(pair)}</span></div>`;
    })
    .join('');

  const unionCards = unions
    .map((u) => {
      const found = discU.has(u.id);
      const pair = Array.isArray(u.sources) ? u.sources.map(wName).join(' + ') : '';
      if (!found) {
        return `<div class="codex-card is-union is-hidden"><strong>???</strong><span>دستور: ${escapeHtml(pair || 'دو سلاح هم‌جفت در سطح ۵')}</span></div>`;
      }
      return `<div class="codex-card is-union is-found"><strong>${escapeHtml(u.name || u.id)}</strong><span>${escapeHtml(pair)}</span></div>`;
    })
    .join('');

  const arcanaList = Array.isArray(data?.arcana) ? data.arcana.filter((a) => a && a.id) : [];
  const campCleared = new Set(Object.keys(save?.campaign?.completed || {}).filter((k) => save.campaign.completed[k]));
  const storyTitleOf = (sid) => campStories.find((s) => s.id === sid)?.title || sid;
  const arcanaCards = arcanaList
    .map((a) => {
      const req = a.unlockCampaign || '';
      const locked = Boolean(req && !campCleared.has(req));
      const lockNote = req ? ` · بازگشایی: پایان ${escapeHtml(storyTitleOf(req))}` : '';
      return `<div class="codex-card ${locked ? 'is-hidden' : 'is-found'}"><strong>${escapeHtml(a.name || a.id)}</strong><span>${escapeHtml(a.desc || '')}${lockNote ? `<br>${lockNote}` : ''}</span></div>`;
    })
    .join('');

  mountEl.innerHTML = `<details class="codex-details" open>
    <summary class="codex-summary">${bookSvg(16)}<span>کتابچه‌ی سلاح‌ها و تکامل‌ها</span><span class="codex-count">کشف‌شده: ${fa(foundCount)} از ${fa(totalCount)}</span></summary>
    <div class="codex-body">
      ${weapons.length ? `<h4 class="codex-subhead">سلاح‌ها</h4><div class="codex-grid">${weaponCards}</div>` : ''}
      ${evos.length ? `<h4 class="codex-subhead">تکامل‌های افسانه‌ای${hasMohre ? ' (مهره‌ی رستم فعال)' : ''}</h4><p class="codex-note">سلاح سطح ۵ + پسیو جفت؛ فقط از صندوقچه‌های پس از ثانیه‌ی ۲۰۰.</p><div class="codex-grid">${evoCards}</div>` : ''}
      ${unions.length ? `<h4 class="codex-subhead">ترکیب‌های دو سلاحی (Union)</h4><p class="codex-note">هر دو سلاح هم‌جفت در سطح ۵ ادغام و حذف می‌شوند و در یک اسلات یکی می‌شوند.</p><div class="codex-grid">${unionCards}</div>` : ''}
      ${arcanaList.length ? `<h4 class="codex-subhead">آرکانا (متون شاهنامه)</h4><p class="codex-note">در ثانیه‌های ۰، ۲۲۰ و ۴۲۰ ارائه می‌شود (سقف ۳ برگ فعال).</p><div class="codex-grid">${arcanaCards}</div>` : ''}
      ${versesTotal > 0 ? `<h4 class="codex-subhead">بیت‌های یافته‌شده (${fa(versesFound)} از ${fa(versesTotal)})</h4><div class="codex-grid">${verseCardsHtml}</div>` : ''}
      ${campVersesTotal > 0 ? `<h4 class="codex-subhead">بیت‌های داستان‌ها (${fa(campVersesFound)} از ${fa(campVersesTotal)})</h4><div class="codex-grid">${campVerseCardsHtml}</div>` : ''}
    </div>
  </details>`;
}

export default renderRecords;
