// Daily quests panel for the home screen.
// Pure DOM; scoped `.q-*` styles injected once. Game logic lives in ../game/quests.js.
//
//   renderQuests(save, mountEl, { data, key, onClaim })   // data = parsed quests.json (optional)

import { questKey, questState, claim } from '../game/quests.js';
import { coinSvg } from './icons.js';

let styleInjected = false;
// quests.json is loaded once per page; null until then (the core uses its built-in templates)
let questData = null;
let questDataPromise = null;

const CSS = `
.q-wrap{width:100%;margin-top:6px}
.q-head{display:flex;align-items:baseline;justify-content:space-between;gap:8px;flex-wrap:wrap;margin:2px 0 8px}
.q-title{font-size:15px;font-weight:700;color:var(--accent-2,#f5c15d);margin:0}
.q-sub{font-size:11.5px;color:var(--muted,#b8ad9b);margin:0}
.q-list{display:flex;flex-direction:column;gap:8px;direction:rtl}
.q-item{display:grid;grid-template-columns:1fr auto;grid-template-areas:"desc reward" "bar bar";gap:6px 10px;align-items:center;background:var(--panel,#17131d);border:1px solid var(--line,#31293d);border-radius:12px;padding:10px 12px;min-width:0}
.q-item.is-done{border-color:rgba(46,160,107,.55)}
.q-item.is-claimed{opacity:.82}
.q-desc{grid-area:desc;font-size:13.5px;color:var(--text,#efe6d5);min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.q-reward{grid-area:reward;display:inline-flex;align-items:center;gap:4px;font-size:12.5px;font-weight:700;color:var(--accent-2,#f5c15d);white-space:nowrap;font-variant-numeric:tabular-nums}
.q-bar{grid-area:bar;position:relative;height:18px;border-radius:8px;background:#0d0b10;border:1px solid var(--line,#31293d);overflow:hidden}
.q-fill{position:absolute;inset-block:0;inset-inline-start:0;width:0%;background:linear-gradient(270deg,#2a7d91,#4da6ba);transition:width .25s ease}
.q-fill.is-full{background:linear-gradient(270deg,#1f7d52,#2ea06b)}
.q-count{grid-area:bar;position:relative;z-index:1;display:block;text-align:center;font-size:11px;font-weight:600;line-height:18px;color:#efe6d5;font-variant-numeric:tabular-nums;text-shadow:0 1px 2px rgba(0,0,0,.9)}
.q-claim{grid-column:1 / -1;justify-self:start;margin-top:4px;font:inherit;font-size:13px;font-weight:700;min-height:44px;padding:10px 16px;border-radius:10px;border:1px solid #9f6712;background:linear-gradient(180deg,#f5c15d,#e5a43a);color:#1a1103;cursor:pointer;touch-action:manipulation}
.q-claim:disabled{background:#1c1723;border-color:#31293d;color:#a89d8b;cursor:not-allowed}
.q-claim.is-hidden{display:none}
.q-claim-done{grid-column:1 / -1;margin-top:4px;font-size:12px;color:#67d39c;font-weight:600}
.q-claim-done.is-hidden{display:none}
@media (max-width:380px){
  .q-item{padding:9px 10px;gap:5px 8px}
  .q-desc{font-size:13px}
  .q-reward{font-size:12px}
}
`;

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
  if (!doc?.getElementById) return;
  if (styleInjected || doc.getElementById('q-style')) {
    styleInjected = true;
    return;
  }
  const tag = doc.createElement('style');
  tag.id = 'q-style';
  tag.textContent = CSS;
  doc.head.appendChild(tag);
  styleInjected = true;
}

/** "۳۰ از ۱۵۰" or "۱:۰۰ از ۵:۰۰" (Persian prose avoids RTL slash reversal). */
function progressText(q) {
  const done = Math.min(q.progress, q.goal);
  if (q.metric === 'time') return `${clock(done)} از ${clock(q.goal)}`;
  return `${fa(done)} از ${fa(q.goal)}`;
}

/** Load web/data/quests.json once. */
export async function loadQuestData(url = 'data/quests.json') {
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(String(res.status));
    return await res.json();
  } catch {
    return null; // the core falls back to its built-in templates
  }
}

function build(state, texts, withButton) {
  const items = state.list.map((q) => {
    const complete = q.progress >= q.goal;
    const pct = Math.max(0, Math.min(100, Math.round((q.progress / q.goal) * 100)));
    const cls = `q-item${complete ? ' is-done' : ''}${q.claimed ? ' is-claimed' : ''}`;
    const showBtn = withButton && complete && !q.claimed;
    const button = showBtn
      ? `<button type="button" class="q-claim" data-quest-id="${q.id}">دریافت پاداش</button>`
      : `<span class="q-claim-done${complete && q.claimed ? '' : ' is-hidden'}">دریافت شد</span>`;
    return `<div class="${cls}" data-quest="${q.id}">
        <span class="q-desc">${q.desc}</span>
        <span class="q-reward">${coinSvg()} ${fa(q.reward)}</span>
        <span class="q-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${q.goal}" aria-valuenow="${Math.min(q.progress, q.goal)}" aria-label="${q.desc}"><span class="q-fill${pct >= 100 ? ' is-full' : ''}" style="width:${pct}%"></span></span>
        <span class="q-count">${progressText(q)}</span>
        ${button}
      </div>`;
  }).join('');
  return `<div class="q-wrap" dir="rtl">
      <div class="q-head"><h3 class="q-title">${texts.title}</h3><p class="q-sub">${texts.sub}</p></div>
      <div class="q-list">${items}</div>
    </div>`;
}

/**
 * Render today's quests into `mountEl` (no-op when null).
 * @param save     save object (save.quests is created/refreshed for today)
 * @param mountEl  container element
 * @param opts     { data?: parsed quests.json, key?: 'YYYY-MM-DD', onClaim?: (id, reward) => void }
 */
export function renderQuests(save, mountEl, opts = {}) {
  if (!mountEl || !mountEl.ownerDocument) return;
  const doc = mountEl.ownerDocument;
  ensureStyle(doc);
  const data = opts.data ?? questData;
  const key = opts.key || questKey();
  const state = questState(save, key, data);
  if (!state) return;
  const texts = {
    title: data?.label || 'مأموریت‌های امروز',
    sub: data?.sub || 'سه مأموریت؛ پیشرفت در بهترین دست امروز',
  };
  mountEl.innerHTML = build(state, texts, true);
  mountEl.querySelectorAll('[data-quest-id]').forEach((btn) => {
    const fire = (e) => {
      e.preventDefault?.();
      const id = btn.getAttribute?.('data-quest-id');
      if (!id) return;
      const reward = claim(save, id, key, data);
      if (reward > 0) {
        opts.onClaim?.(id, reward);
        renderQuests(save, mountEl, opts);
      }
    };
    btn.addEventListener('pointerup', fire);
    btn.addEventListener('click', fire);
  });
  // once quests.json arrives, repaint so its label/desc come from the data file
  if (!opts.data && !questData && typeof fetch === 'function') {
    questDataPromise ||= loadQuestData().then((d) => {
      questData = d;
      return d;
    });
    questDataPromise.then((d) => {
      if (d && mountEl.isConnected !== false) renderQuests(save, mountEl, { ...opts, data: d });
    });
  }
}

export default renderQuests;
