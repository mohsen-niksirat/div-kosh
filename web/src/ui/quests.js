// Daily quests panel for the home screen.
// Pure DOM; styles are injected here (scoped `.q-*` classes) because style.css is
// owned by another agent. Game logic lives in ../game/quests.js (DOM-free).
//
//   renderQuests(save, mountEl, { data, key, onClaim })   // data = parsed quests.json (optional)

import { questKey, questState, claim } from '../game/quests.js';

let styleInjected = false;
// quests.json is loaded once per page; null until then (the core uses its built-in templates)
let questData = null;
let questDataPromise = null;

const CSS = `
.q-wrap{margin-top:10px}
.q-head{display:flex;align-items:baseline;justify-content:space-between;gap:8px;margin:2px 0 8px}
.q-title{font-size:15px;font-weight:700;color:var(--text,#f9fafb);margin:0}
.q-sub{font-size:11px;color:var(--muted,#9ca3af);margin:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.q-list{display:flex;flex-direction:column;gap:6px;direction:rtl}
.q-item{display:grid;grid-template-columns:1fr auto;grid-template-areas:"desc reward" "bar bar";gap:4px 10px;align-items:center;background:var(--panel,#111827);border:1px solid var(--line,#263044);border-radius:10px;padding:8px 10px;min-width:0}
.q-item.is-done{border-color:rgba(34,197,94,.45)}
.q-item.is-claimed{opacity:.62}
.q-desc{grid-area:desc;font-size:13px;color:var(--text,#f9fafb);min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.q-reward{grid-area:reward;font-size:12px;font-weight:700;color:var(--ember,#f59e0b);white-space:nowrap;font-variant-numeric:tabular-nums}
.q-bar{grid-area:bar;position:relative;height:10px;border-radius:6px;background:#0b1020;border:1px solid var(--line,#263044);overflow:hidden}
.q-fill{position:absolute;inset:0 auto 0 0;width:0%;background:linear-gradient(90deg,#b45309,#fbbf24);transition:width .25s ease}
.q-fill.is-full{background:linear-gradient(90deg,#15803d,#22c55e)}
.q-count{grid-area:bar;position:relative;z-index:1;display:block;text-align:center;font-size:9px;line-height:10px;color:#f9fafb;font-variant-numeric:tabular-nums;text-shadow:0 1px 1px #000}
.q-claim{grid-column:1 / -1;justify-self:start;margin-top:6px;font-size:12px;font-weight:700;padding:5px 14px;border-radius:8px;border:0;background:linear-gradient(180deg,#f59e0b,#d97706);color:#1c1917;cursor:pointer;touch-action:manipulation}
.q-claim:disabled{background:#1f2937;color:#6b7280;cursor:default}
.q-claim.is-hidden{display:none}
.q-claim-done{grid-column:1 / -1;margin-top:6px;font-size:11px;color:var(--good,#22c55e);font-weight:600}
.q-claim-done.is-hidden{display:none}
@media (max-width:380px){
  .q-item{padding:6px 8px;gap:3px 8px}
  .q-desc{font-size:12px}
  .q-reward{font-size:11px}
  .q-claim{padding:4px 12px;font-size:11px}
}
`;

function fa(n) {
  return Number(n || 0).toLocaleString('fa-IR');
}

function clock(t) {
  const s = Math.floor(Number(t) || 0);
  return `${fa(Math.floor(s / 60))}:${fa(String(s % 60).padStart(2, '0'))}`;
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

/** "۳۰ / ۱۵۰" or "۱:۰۰ / ۵:۰۰" for time quests */
function progressText(q) {
  const done = Math.min(q.progress, q.goal);
  if (q.metric === 'time') return `${clock(done)} / ${clock(q.goal)}`;
  return `${fa(done)} / ${fa(q.goal)}`;
}

/** Load web/data/quests.json (main.js's data index is owned by another agent, so the panel loads its own). */
export async function loadQuestData(url = 'data/quests.json') {
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(String(res.status));
    return await res.json();
  } catch {
    return null; // the core falls back to its built-in templates
  }
}

/** Human labels for the built-in templates (quests.json may override with a `labels` map). */
const METRIC_LABELS = { kills: 'کشتار', time: 'بقا', level: 'سطح', wins: 'پیروزی', bossKills: 'باس', coins: 'سکه' };

function build(state, texts, withButton) {
  const items = state.list.map((q) => {
    const complete = q.progress >= q.goal;
    const pct = Math.max(0, Math.min(100, Math.round((q.progress / q.goal) * 100)));
    const cls = `q-item${complete ? ' is-done' : ''}${q.claimed ? ' is-claimed' : ''}`;
    const showBtn = withButton && complete && !q.claimed;
    const button = showBtn
      ? `<button type="button" class="q-claim" data-quest-id="${q.id}">دریافت</button>`
      : `<span class="q-claim-done${complete && q.claimed ? '' : ' is-hidden'}">✓ دریافت شد</span>`;
    return `<div class="${cls}" data-quest="${q.id}">
        <span class="q-desc">${q.desc}</span>
        <span class="q-reward">🪙 ${fa(q.reward)}</span>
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
 * @param save     save object — save.quests is created/refreshed for today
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
