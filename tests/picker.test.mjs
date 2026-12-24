// Regression: the level-up picker must resolve with the chosen *object*,
// not its index — otherwise applyChoice() silently does nothing and the hero
// is stuck with one weapon for the whole run.
import assert from 'node:assert/strict';
import { createUI } from '../web/src/ui/ui.js';

// Minimal DOM stand-in: enough for createUI().choose() to run in Node.
function makeEl() {
  const el = {
    classList: { _s: new Set(), add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); }, contains(c) { return this._s.has(c); }, toggle(c, v) { v ? this._s.add(c) : this._s.delete(c); } },
    dataset: {},
    style: {},
    innerHTML: '',
    textContent: '',
    hidden: false,
    children: [],
    listeners: {},
    appendChild(c) { this.children.push(c); return c; },
    addEventListener(t, fn) { (this.listeners[t] ||= []).push(fn); },
    fire(t, e = {}) { for (const fn of this.listeners[t] || []) fn(e); },
    setAttribute() {},
    querySelector() { return null; },
  };
  return el;
}

const els = {};
globalThis.document = {
  getElementById: (id) => (els[id] ||= makeEl()),
  createElement: () => makeEl(),
  querySelectorAll: () => [],
  addEventListener() {},
};
globalThis.window = { addEventListener() {}, __game: null };
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };

const ui = createUI({ save: { coins: 0, meta: {}, sound: true, history: [], personalBests: {} }, data: { heroes: { rostam: { name: 'رستم' } }, weapons: {}, meta: { upgrades: [] }, upgrades: { passives: [] } }, onPlay() {} });

const choices = [
  { type: 'new-weapon', id: 'dagger', name: 'خنجر', desc: 'سلاح جدید' },
  { type: 'passive', id: 'damage', name: 'بازوی آهنین', desc: '' },
  { type: 'weapon', id: 'spear', name: 'نیزه', desc: '' },
];
const p = ui.choose(choices);

// the picker builds one <button class="choice"> per option inside #levelup-choices
const box = els['levelup-choices'];
const btn = box.children[0];
assert.ok(btn, 'first choice button exists');
btn.fire('pointerup', { preventDefault() {} });

const picked = await p;
assert.equal(typeof picked, 'object', 'choose() resolves with an object');
assert.equal(picked.type, 'new-weapon', 'resolved object is the picked choice');
assert.equal(picked.id, 'dagger', 'resolved object carries the picked id');
assert.notEqual(picked, 0, 'resolves with the choice, not its index');
console.log('ok  - level-up picker resolves with the chosen object (regression for "only one weapon")');
