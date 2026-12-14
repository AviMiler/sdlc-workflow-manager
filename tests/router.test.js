// Tests for js/ui/router.js: view registry (last registration wins) and tracking of sessions with unsaved edits.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { createRouter, formatHash, parseHash } = require('../js/ui/router.js');

test('formatHash writes #/<view>?k=v with URL-encoded values; false/undefined params are left out, true becomes 1', () => {
  assert.strictEqual(formatHash('dashboard'), '#/dashboard');
  assert.strictEqual(formatHash('dashboard', {}), '#/dashboard');
  assert.strictEqual(formatHash('version', { file: 'a b.json', archived: false, x: undefined }), '#/version?file=a%20b.json');
  assert.strictEqual(formatHash('version', { file: 'x.json', archived: true }), '#/version?file=x.json&archived=1');
  assert.throws(() => formatHash('bad name'), /view name/);
});

test('parseHash round-trips Hebrew, spaces, slashes, & = ? # and + in values; archived comes back as boolean true', () => {
  const cases = [
    ['dashboard', {}],
    ['templates', { templateId: 'tpl_abc123' }],
    ['version', { file: 'גבייה 1.2 & שלום=כן?#+.json' }],
    ['version', { file: 'archive/2026/גירסה א.json', archived: true }]
  ];
  cases.forEach(([name, params]) => assert.deepStrictEqual(parseHash(formatHash(name, params)), { name, params }));
  assert.deepStrictEqual(parseHash('#/version?file=a%2Fb.json'), { name: 'version', params: { file: 'a/b.json' } });
});

test('parseHash returns null for an empty or malformed hash', () => {
  ['', '#', '#/', '#dashboard', '/dashboard', null, undefined, 5, '#/1bad', '#/da shboard', '#/version?file', '#/version?=x', '#/version?file=%E0%A4%A',
    '#/version?archived=0', '#/version?archived=yes', '#/version?__proto__=x'].forEach((h) => assert.strictEqual(parseHash(h), null, String(h)));
});

test('parseHash accepts a view with a trailing "?" and no params', () => {
  assert.deepStrictEqual(parseHash('#/settings?'), { name: 'settings', params: {} });
});

const fakeSession = (dirty) => ({ isDirty: () => dirty.value });

test('a registered view is returned by name; an unknown name gives null', () => {
  const r = createRouter();
  const fn = () => 'x';
  r.registerView('dashboard', fn);
  assert.strictEqual(r.getView('dashboard'), fn);
  assert.strictEqual(r.getView('nope'), null);
});

test('registering the same name again replaces the earlier view, so a later wave overrides a placeholder', () => {
  const r = createRouter();
  const placeholder = () => 'בבנייה';
  const real = () => 'real';
  r.registerView('dashboard', placeholder);
  r.registerView('dashboard', real);
  assert.strictEqual(r.getView('dashboard'), real);
});

test('registerView rejects a missing name or a non-function renderer', () => {
  const r = createRouter();
  assert.throws(() => r.registerView('', () => {}), /name/);
  assert.throws(() => r.registerView('x', 'not a function'), /function/);
});

test('hasUnsaved is true only while a tracked session is dirty', () => {
  const r = createRouter();
  const dirty = { value: false };
  const s = fakeSession(dirty);
  r.trackSession(s);
  assert.strictEqual(r.hasUnsaved(), false);
  dirty.value = true;
  assert.strictEqual(r.hasUnsaved(), true);
  assert.deepStrictEqual(r.unsavedSessions(), [s]);
  dirty.value = false;
  assert.strictEqual(r.hasUnsaved(), false);
});

test('an untracked session no longer counts, and tracking the same session twice does not duplicate it', () => {
  const r = createRouter();
  const dirty = { value: true };
  const s = fakeSession(dirty);
  r.trackSession(s);
  r.trackSession(s);
  assert.strictEqual(r.unsavedSessions().length, 1);
  r.untrackSession(s);
  assert.strictEqual(r.hasUnsaved(), false);
});

test('trackSession rejects an object that cannot report unsaved edits', () => {
  assert.throws(() => createRouter().trackSession({}), /isDirty/);
});

test('saveUnsaved runs each dirty session\'s save in order; a session still dirty afterwards stops the run (QA 38)', async () => {
  const r = createRouter();
  const a = { value: true }; const b = { value: true };
  const order = [];
  r.trackSession(fakeSession(a), async () => { order.push('a'); a.value = false; });
  r.trackSession(fakeSession(b), async () => { order.push('b'); });
  assert.strictEqual(r.canSaveUnsaved(), true);
  assert.strictEqual(await r.saveUnsaved(), false, 'b stayed dirty (e.g. a conflict)');
  assert.deepStrictEqual(order, ['a', 'b']);
});

test('canSaveUnsaved is false when a dirty session has no save, and when nothing is dirty; trackSession rejects a non-function save', () => {
  const r = createRouter();
  const d = { value: true };
  r.trackSession(fakeSession(d));
  assert.strictEqual(r.canSaveUnsaved(), false);
  d.value = false;
  assert.strictEqual(r.canSaveUnsaved(), false);
  assert.throws(() => r.trackSession(fakeSession({ value: false }), 'x'), /save/);
});
