// Tests for js/ui/dom.js: the h() element builder (text-only children, props routing, handlers) and clear/mount.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { createDom } = require('../js/ui/dom.js');
const { createFakeDocument } = require('./helpers/fakeDom.js');

const dom = createDom(createFakeDocument());
const { h } = dom;

test('string children become text nodes, so markup in user data is never parsed as HTML', () => {
  const el = h('div', null, '<img src=x onerror=alert(1)>');
  assert.strictEqual(el.children.length, 1);
  assert.strictEqual(el.children[0].nodeType, 3);
  assert.strictEqual(el.children[0].text, '<img src=x onerror=alert(1)>');
});

test('innerHTML in props is rejected instead of silently honoured', () => {
  assert.throws(() => h('div', { innerHTML: '<b>x</b>' }), /innerHTML/);
});

test('children are flattened and null/undefined/false are skipped; numbers become text', () => {
  const el = h('ul', null, [h('li', null, 'a'), null, [h('li', null, 'b')]], false, undefined, 7);
  assert.deepStrictEqual(el.children.map((c) => (c.tag ? c.tag : c.text)), ['li', 'li', '7']);
});

test('class, dataset and style props are applied; event props register listeners by lowercase name', () => {
  let clicked = 0;
  const el = h('button', { class: 'btn btn-primary', dataset: { id: 'x1' }, style: { color: 'red' }, onClick: () => { clicked++; } }, 'go');
  assert.strictEqual(el.className, 'btn btn-primary');
  assert.strictEqual(el.dataset.id, 'x1');
  assert.strictEqual(el.style.color, 'red');
  el.listeners.click[0]();
  assert.strictEqual(clicked, 1);
});

test('state props (value, checked, disabled) are set as properties; false and null props are omitted; other props are attributes', () => {
  const el = h('input', { type: 'text', value: 'abc', disabled: true, checked: false, placeholder: null, 'aria-label': 'שם', title: 'tip' });
  assert.strictEqual(el.value, 'abc');
  assert.strictEqual(el.disabled, true);
  assert.strictEqual(el.checked, undefined);
  assert.strictEqual(el.attrs.type, 'text');
  assert.strictEqual(el.attrs['aria-label'], 'שם');
  assert.strictEqual(el.attrs.placeholder, undefined);
});

test('mount replaces the previous children of a container', () => {
  const box = h('div', null, 'old', h('span', null, 'older'));
  dom.mount(box, h('p', null, 'new'));
  assert.deepStrictEqual(box.children.map((c) => c.tag), ['p']);
});

test('value is applied after the children exist, so a select shows its chosen option in a real browser', () => {
  const sel = h('select', { value: 'b' }, h('option', { value: 'a' }, 'A'), h('option', { value: 'b' }, 'B'));
  assert.strictEqual(sel.value, 'b');
  assert.strictEqual(sel.valueSetWithChildren, 2);
});

test('svg() builds SVG-namespace elements with every prop as an attribute (class too) and text children as text nodes', () => {
  const el = dom.svg('svg', { viewBox: '0 0 36 36', class: 'ring' }, dom.svg('circle', { r: 15, 'stroke-dasharray': '40 100', hidden: null }), 'label');
  assert.strictEqual(el.namespaceURI, 'http://www.w3.org/2000/svg');
  assert.strictEqual(el.attrs.viewBox, '0 0 36 36');
  assert.strictEqual(el.attrs.class, 'ring');
  assert.strictEqual(el.className, '');
  assert.strictEqual(el.children[0].namespaceURI, 'http://www.w3.org/2000/svg');
  assert.strictEqual(el.children[0].attrs.r, '15');
  assert.strictEqual('hidden' in el.children[0].attrs, false);
  assert.strictEqual(el.children[1].text, 'label');
  assert.throws(() => dom.svg('g', { innerHTML: '<x/>' }), /innerHTML/);
});
