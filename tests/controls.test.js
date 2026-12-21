// Tests for the shared UI components in js/ui/controls.js (seg, switch, chip, progressRing, menu, emptyState) over the fake-DOM harness.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { findAll, textOf, fire } = require('./helpers/fakeDom.js');
const H = require('./helpers/uiHarness.js');

/** @returns {Promise<{C:Object, doc:Object}>} the real controls module running over a fake document */
async function setup() {
  const app = await H.boot();
  return { C: app.VT.ui.controls, doc: app.doc };
}
const buttons = (el) => findAll(el, (n) => n.tag === 'button');
const checked = (el) => buttons(el).map((b) => b.attrs['aria-checked']);

const THEMES = [{ id: 'light', label: 'בהיר' }, { id: 'dark', label: 'כהה' }, { id: 'system', label: 'מערכת' }];

test('seg: one radio per option, the current value is checked and is the only tab stop', async () => {
  const { C } = await setup();
  const el = C.seg(THEMES, 'dark', () => {});
  assert.strictEqual(el.attrs.role, 'radiogroup');
  assert.deepStrictEqual(buttons(el).map(textOf), ['בהיר', 'כהה', 'מערכת']);
  assert.deepStrictEqual(checked(el), ['false', 'true', 'false']);
  assert.deepStrictEqual(buttons(el).map((b) => b.tabIndex), [-1, 0, -1]);
});

test('seg: clicking another option checks it and reports its id once; clicking the current one reports nothing', async () => {
  const { C } = await setup();
  const got = [];
  const el = C.seg(THEMES, 'light', (id) => got.push(id));
  H.click(buttons(el)[2]);
  assert.deepStrictEqual(got, ['system']);
  assert.deepStrictEqual(checked(el), ['false', 'false', 'true']);
  H.click(buttons(el)[2]);
  assert.deepStrictEqual(got, ['system']);
});

test('seg: in RTL ArrowLeft selects the next option and ArrowRight the previous, wrapping around, and focus follows', async () => {
  const { C, doc } = await setup();
  const got = [];
  const el = C.seg(THEMES, 'light', (id) => got.push(id));
  fire(buttons(el)[0], 'keydown', { key: 'ArrowLeft' });
  fire(buttons(el)[1], 'keydown', { key: 'ArrowRight' });
  fire(buttons(el)[0], 'keydown', { key: 'ArrowRight' });
  assert.deepStrictEqual(got, ['dark', 'light', 'system']);
  assert.strictEqual(doc.focused, buttons(el)[2]);
});

test('switch: a role=switch checkbox inside its label, reflecting the state and reporting changes', async () => {
  const { C } = await setup();
  const got = [];
  const el = C.switch('לא רלוונטי', true, (on) => got.push(on));
  const input = findAll(el, (n) => n.tag === 'input')[0];
  assert.strictEqual(el.tag, 'label');
  assert.strictEqual(textOf(el).trim(), 'לא רלוונטי');
  assert.strictEqual(input.attrs.role, 'switch');
  assert.strictEqual(input.checked, true);
  H.setChecked(input, false);
  assert.deepStrictEqual(got, [false]);
});

test('chip: known variants add their modifier class; an unknown variant is ignored', async () => {
  const { C } = await setup();
  assert.strictEqual(C.chip('חסום', 'danger').className, 'chip chip-danger');
  assert.strictEqual(C.chip('x', 'neon').className, 'chip');
  assert.strictEqual(C.chip('x').className, 'chip');
  assert.strictEqual(textOf(C.chip('הושלם', 'ok')), 'הושלם');
});

test('progressRing: percent is rounded and clamped to 0..100, exposed as a progressbar and drawn as the arc length', async () => {
  const { C } = await setup();
  const arc = (el) => findAll(el, (n) => n.tag === 'circle' && /progress-ring-value/.test(n.attrs.class || ''))[0].attrs['stroke-dasharray'];
  const r = C.progressRing(42.6, 48);
  assert.strictEqual(r.attrs.role, 'progressbar');
  assert.strictEqual(r.attrs['aria-valuenow'], '43');
  assert.strictEqual(arc(r), '43 100');
  assert.strictEqual(textOf(r), '43%');
  assert.strictEqual(r.style.width, '48px');
  assert.strictEqual(C.progressRing(140).attrs['aria-valuenow'], '100');
  assert.match(C.progressRing(100).className, /is-complete/);
  assert.strictEqual(C.progressRing(-5).attrs['aria-valuenow'], '0');
  assert.strictEqual(C.progressRing(NaN).attrs['aria-valuenow'], '0');
  assert.strictEqual(arc(C.progressRing(0)), '0 100');
});

function menuFixture(C) {
  const got = [];
  const el = C.menu({ icon: 'more', title: 'פעולות נוספות' }, [
    { label: 'שכפול', icon: 'duplicate', onSelect: () => got.push('dup') },
    'separator',
    { label: 'נעול', disabled: true, onSelect: () => got.push('locked') },
    { label: 'הסתרה', icon: 'eye-off', danger: true, onSelect: () => got.push('hide') }
  ]);
  const trigger = buttons(el)[0];
  const list = findAll(el, (n) => n.attrs.role === 'menu')[0];
  const items = findAll(list, (n) => n.attrs.role === 'menuitem');
  return { el, got, trigger, list, items };
}

test('menu: closed at first; the trigger opens it, marks aria-expanded and focuses the first enabled item', async () => {
  const { C, doc } = await setup();
  const m = menuFixture(C);
  assert.strictEqual(m.list.hidden, true);
  assert.strictEqual(m.trigger.attrs['aria-haspopup'], 'menu');
  assert.strictEqual(m.trigger.attrs['aria-label'], 'פעולות נוספות');
  H.click(m.trigger);
  assert.strictEqual(m.list.hidden, false);
  assert.strictEqual(m.trigger.attrs['aria-expanded'], 'true');
  assert.strictEqual(doc.focused, m.items[0]);
  assert.strictEqual(m.items[1].disabled, true);
  assert.match(m.items[2].className, /menu-item-danger/);
});

test('menu: opens upward (is-up) when it would pass the viewport bottom and there is more room above; the class goes on close', async () => {
  const app = await H.boot();
  const m = menuFixture(app.VT.ui.controls);
  app.win.innerHeight = 800;
  {
    m.list.getBoundingClientRect = () => ({ height: 300 });
    m.trigger.getBoundingClientRect = () => ({ top: 700, bottom: 730 });
    H.click(m.trigger);
    assert.match(m.list.className, /is-up/);
    H.click(m.trigger);
    assert.doesNotMatch(m.list.className, /is-up/);
    m.trigger.getBoundingClientRect = () => ({ top: 100, bottom: 130 });
    H.click(m.trigger);
    assert.doesNotMatch(m.list.className, /is-up/);
  }
});

test('menu: choosing an item closes the menu and runs only that item', async () => {
  const { C } = await setup();
  const m = menuFixture(C);
  H.click(m.trigger);
  H.click(m.items[2]);
  assert.deepStrictEqual(m.got, ['hide']);
  assert.strictEqual(m.list.hidden, true);
  assert.strictEqual(m.trigger.attrs['aria-expanded'], 'false');
});

test('menu: arrow keys skip disabled items and wrap; Escape closes and returns focus to the trigger', async () => {
  const { C, doc } = await setup();
  const m = menuFixture(C);
  H.click(m.trigger);
  fire(m.list, 'keydown', { key: 'ArrowDown' });
  assert.strictEqual(doc.focused, m.items[2]);
  fire(m.list, 'keydown', { key: 'ArrowDown' });
  assert.strictEqual(doc.focused, m.items[0]);
  fire(m.list, 'keydown', { key: 'ArrowUp' });
  assert.strictEqual(doc.focused, m.items[2]);
  fire(m.list, 'keydown', { key: 'Escape' });
  assert.strictEqual(m.list.hidden, true);
  assert.strictEqual(doc.focused, m.trigger);
  assert.deepStrictEqual(m.got, []);
});

test('menu: ArrowDown on the closed trigger opens it', async () => {
  const { C } = await setup();
  const m = menuFixture(C);
  fire(m.trigger, 'keydown', { key: 'ArrowDown' });
  assert.strictEqual(m.list.hidden, false);
});

test('menu: a mousedown outside closes it, one inside does not, and the document listener is removed once closed', async () => {
  const { C, doc } = await setup();
  const m = menuFixture(C);
  const before = (doc.listeners.mousedown || []).length;
  H.click(m.trigger);
  fire(doc, 'mousedown', { target: m.items[0] });
  assert.strictEqual(m.list.hidden, false);
  fire(doc, 'mousedown', { target: doc.createElement('div') });
  assert.strictEqual(m.list.hidden, true);
  assert.strictEqual((doc.listeners.mousedown || []).length, before);
});

test('emptyState: icon, title, text and an optional action', async () => {
  const { C } = await setup();
  const action = C.chip('x');
  const el = C.emptyState({ icon: 'search', title: 'אין תוצאות', text: 'נסו סינון אחר', action });
  assert.strictEqual(el.className, 'empty-state');
  assert.strictEqual(findAll(el, (n) => /icon-search/.test(n.className)).length, 1);
  assert.match(textOf(el), /אין תוצאות/);
  assert.match(textOf(el), /נסו סינון אחר/);
  assert.ok(el.contains(action));
  assert.strictEqual(textOf(C.emptyState({ title: 'ריק' })), 'ריק');
});

test('numberInput with a max: carries the max attribute and rejects a value above it without reporting it', async () => {
  const { C } = await setup();
  const got = [];
  const el = C.numberInput(480, (n) => got.push(n), { int: true, min: 200, max: 1200 });
  assert.strictEqual(el.attrs.max, '1200');
  el.value = '1300';
  fire(el, 'input');
  assert.deepStrictEqual(got, []);
  assert.strictEqual(el.attrs['aria-invalid'], 'true');
  el.value = '1200';
  fire(el, 'input');
  assert.deepStrictEqual(got, [1200]);
  assert.strictEqual(el.attrs['aria-invalid'], 'false');
});

test('numberInput reports on every keystroke (input), blank gives null, and a partial entry is invalid', async () => {
  const { C } = await setup();
  const got = [];
  const bad = [];
  const el = C.numberInput(null, (n) => got.push(n), { int: true, min: 0, onInvalid: (raw) => bad.push(raw) });
  assert.ok(el.listeners.input && el.listeners.input.length === 1, 'listens to input');
  assert.ok(!el.listeners.change, 'no change listener: nothing waits for blur');
  el.value = '1'; fire(el, 'input');
  el.value = '12'; fire(el, 'input');
  assert.deepStrictEqual(got, [1, 12]);
  el.value = '-3'; fire(el, 'input');
  el.value = '2.5'; fire(el, 'input');
  assert.deepStrictEqual(got, [1, 12]);
  assert.deepStrictEqual(bad, ['-3', '2.5']);
  assert.strictEqual(el.attrs['aria-invalid'], 'true');
  el.value = ''; fire(el, 'input');
  assert.deepStrictEqual(got, [1, 12, null]);
  assert.strictEqual(el.attrs['aria-invalid'], 'false');
  el.value = ''; el.validity = { badInput: true }; fire(el, 'input'); // typed "-" or "1e": the browser reports value ''
  assert.deepStrictEqual(got, [1, 12, null]);
  assert.strictEqual(el.attrs['aria-invalid'], 'true');
  assert.deepStrictEqual(bad, ['-3', '2.5', '']);
});

test('menu: with layout it is placed position:fixed from the trigger rect (is-fixed + inline top/left), flips up, aligns by direction, and clears on close', async () => {
  const app = await H.boot();
  const m = menuFixture(app.VT.ui.controls);
  app.win.innerHeight = 800;
  app.win.innerWidth = 1000;
  m.list.getBoundingClientRect = () => ({ height: 300, width: 200 });
  m.trigger.getBoundingClientRect = () => ({ top: 700, bottom: 730, left: 500, right: 530 });
  H.click(m.trigger);
  assert.match(m.list.className, /is-fixed/);
  assert.match(m.list.className, /is-up/);
  assert.strictEqual(m.list.style.top, '394px'); // trigger top 700 - 6 - height 300
  assert.match(m.list.style.left, /^\d+px$/);
  H.click(m.trigger);
  assert.doesNotMatch(m.list.className, /is-fixed/);
  assert.strictEqual(m.list.style.top, '');
  m.trigger.getBoundingClientRect = () => ({ top: 100, bottom: 130, left: 500, right: 530 });
  H.click(m.trigger);
  assert.strictEqual(m.list.style.top, '136px');
});
