// End-to-end (headless): level-up picker -> applyChoice -> weapons list.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createUI } from '../web/src/ui/ui.js';
import { createWorld, addWeapon } from '../web/src/game/world.js';
import { rollChoices, applyChoice } from '../web/src/game/step.js';

const j = (p) => JSON.parse(readFileSync(new URL('../web/data/' + p, import.meta.url), 'utf8'));
const data = {
  heroes: { rostam: j('heroes/rostam.json') },
  weapons: Object.fromEntries(['mace', 'bow', 'dagger', 'simorgh', 'spear'].map((id) => [id, j(`weapons/${id}.json`)])),
  meta: { upgrades: [] },
  upgrades: j('upgrades.json'),
};

function makeEl() {
  const el = {
    classList: { _s: new Set(), add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); }, contains(c) { return this._s.has(c); }, toggle(c, v) { v ? this._s.add(c) : this._s.delete(c); } },
    dataset: {}, style: {}, textContent: '', hidden: false, children: [], listeners: {},
    appendChild(c) { this.children.push(c); return c; },
    addEventListener(t, fn) { (this.listeners[t] ||= []).push(fn); },
    fire(t, e = {}) { for (const fn of this.listeners[t] || []) fn(e); },
    setAttribute() {}, querySelector() { return null; },
  };
  let html = '';
  Object.defineProperty(el, 'innerHTML', {
    get: () => html,
    set(v) { html = v; if (v === '') el.children.length = 0; },
  });
  return el;
}
const els = {};
globalThis.document = { getElementById: (id) => (els[id] ||= makeEl()), createElement: () => makeEl(), querySelectorAll: () => [], addEventListener() {} };
globalThis.window = { addEventListener() {}, __game: null };
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };

const ui = createUI({ save: { coins: 0, meta: {}, sound: true, history: [], personalBests: {} }, data, onPlay() {} });
const world = createWorld({ hero: data.heroes.rostam, waves: { minutes: [], bosses: [] }, upgrades: data.upgrades, meta: {} });
addWeapon(world, 'mace');

async function levelUp() {
  const choices = rollChoices(world, data);
  const p = ui.choose(choices);
  const btn = els['levelup-choices'].children[0];
  btn.fire('pointerup', { preventDefault() {} });
  const picked = await Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('picker did not resolve')), 500))]);
  applyChoice(world, picked, data);
}

await levelUp();
assert.equal(world.hero.weapons.length, 2, 'second weapon added after first level-up');
await levelUp();
assert.equal(world.hero.weapons.length, 3, 'third weapon added after second level-up');
console.log('ok  - weapons after two level-ups:', world.hero.weapons.map((w) => w.id).join(', '));
