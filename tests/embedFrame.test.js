// Tests for js/ui/embedFrame.js: the sandboxed iframe, full-screen / overlay and "open in new window" (used by the linked-screens panel).
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { findAll, textOf, byText, fire } = require('./helpers/fakeDom.js');
const H = require('./helpers/uiHarness.js');
const { boot, flush, click } = H;

const SANDBOX = 'allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox';

const cls = (n, c) => String(n.className).split(' ').indexOf(c) !== -1;
const ofClass = (root, c) => findAll(root, (n) => n.nodeType === 1 && cls(n, c));
const iframes = (el) => findAll(el, (n) => n.tag === 'iframe');
const anchors = (el) => findAll(el, (n) => n.tag === 'a');
const fullBtn = (el) => byText(el, 'button', 'מסך מלא');

async function frameOf(opts) {
  const app = await boot();
  return { app, E: app.VT.ui.embedFrame, f: app.VT.ui.embedFrame.frame(opts) };
}

test('a web url becomes a sandboxed iframe with no referrer, lazy loading and no top navigation', async () => {
  const { f } = await frameOf({ url: 'https://a.b/app', title: 'קופה' });
  const fr = iframes(f.el);
  assert.strictEqual(fr.length, 1);
  assert.strictEqual(fr[0].attrs.sandbox, SANDBOX);
  assert.ok(fr[0].attrs.sandbox.indexOf('allow-top-navigation') === -1);
  assert.strictEqual(fr[0].attrs.referrerpolicy, 'no-referrer');
  assert.strictEqual(fr[0].attrs.loading, 'lazy');
  assert.strictEqual(fr[0].attrs.src, 'https://a.b/app');
  assert.deepStrictEqual(Object.keys(fr[0].attrs).slice(-1), ['src'], 'src is set after sandbox so the page never loads unsandboxed');
});

test('"open in a new window" is always offered for a web url, with noopener noreferrer', async () => {
  const { f } = await frameOf({ url: 'https://a.b/app', title: 't' });
  const open = anchors(f.el).filter((a) => !a.hidden);
  assert.strictEqual(open.length, 1);
  assert.strictEqual(open[0].attrs.target, '_blank');
  assert.strictEqual(open[0].attrs.rel, 'noopener noreferrer');
  assert.strictEqual(open[0].attrs.href, 'https://a.b/app');
  assert.match(textOf(open[0]), /פתיחה בחלון חדש/);
});

test('a stored javascript: or file: url never gets an iframe, a link or a full-screen button', async () => {
  for (const bad of ['javascript:alert(1)', 'file:///C:/x', 'M:\\x']) {
    const { f } = await frameOf({ url: bad, title: 't' });
    assert.strictEqual(iframes(f.el).length, 0, bad);
    assert.strictEqual(findAll(f.el, (n) => n.attrs && n.attrs.href !== undefined).length, 0, bad);
    assert.strictEqual(fullBtn(f.el).disabled, true, bad);
    assert.match(textOf(f.el), /כתובת לא חוקית/);
  }
});

test('an empty url shows the "not defined" text and nothing else', async () => {
  const { f } = await frameOf({ url: '', title: 't' });
  assert.strictEqual(iframes(f.el).length, 0);
  assert.match(textOf(f.el), /לא הוגדרה כתובת/);
});

test('setUrl swaps the iframe source and removes the iframe and link when the new url is not a web url', async () => {
  const { f } = await frameOf({ url: 'https://a.b/one', title: 't' });
  f.setUrl('https://c.d/two');
  assert.strictEqual(iframes(f.el)[0].attrs.src, 'https://c.d/two');
  assert.strictEqual(anchors(f.el).find((a) => !a.hidden).attrs.href, 'https://c.d/two');
  f.setUrl('javascript:alert(1)');
  assert.strictEqual(iframes(f.el).length, 0);
  assert.strictEqual(anchors(f.el).filter((a) => a.attrs.href !== undefined).length, 0);
});

test('the full-screen button asks the wrapper for real full screen when the browser can', async () => {
  const { f, E } = await frameOf({ url: 'https://a.b', title: 't' });
  let calls = 0;
  f.el.requestFullscreen = () => { calls++; return Promise.resolve(); };
  click(fullBtn(f.el));
  assert.strictEqual(calls, 1);
  assert.strictEqual(E.isActive(), true);
  assert.strictEqual(iframes(f.el).length, 1, 'the iframe stays in place (moving it would reload the page)');
  f.destroy();
  assert.strictEqual(E.isActive(), false);
});

test('when real full screen is refused the frame falls back to an overlay', async () => {
  const { f, app } = await frameOf({ url: 'https://a.b', title: 't' });
  const base = (app.doc.listeners.keydown || []).length; // app-wide listeners (the Ctrl+S shortcut) stay
  f.el.requestFullscreen = () => Promise.reject(new Error('denied'));
  click(fullBtn(f.el));
  await flush();
  assert.ok(cls(f.el, 'is-overlay'));
  f.destroy();
  assert.strictEqual((app.doc.listeners.keydown || []).length, base);
});

test('without the Fullscreen API the overlay opens, Escape or the close button ends it, and the key listener is removed', async () => {
  const { f, E, app } = await frameOf({ url: 'https://a.b', title: 't' });
  const keys = () => (app.doc.listeners.keydown || []).length;
  const before = keys();
  click(fullBtn(f.el));
  assert.ok(cls(f.el, 'is-overlay'));
  assert.strictEqual(E.isActive(), true);
  assert.strictEqual(keys(), before + 1);
  assert.strictEqual(byText(f.el, 'button', 'סגירה').hidden, false);
  app.doc.listeners.keydown.forEach((fn) => fn({ key: 'Escape', preventDefault() {} }));
  assert.ok(!cls(f.el, 'is-overlay'));
  assert.strictEqual(E.isActive(), false);
  assert.strictEqual(keys(), before);
  click(fullBtn(f.el));
  click(byText(f.el, 'button', 'סגירה'));
  assert.ok(!cls(f.el, 'is-overlay'));
  assert.strictEqual(keys(), before);
});

// ---------- the embed field ----------

// ---------- the real Fullscreen API path ----------

const fsListeners = (app) => (app.doc.listeners.fullscreenchange || []).length;
const keyListeners = (app) => (app.doc.listeners.keydown || []).length;
const fireChange = (app) => (app.doc.listeners.fullscreenchange || []).slice().forEach((fn) => fn({}));

test('real full screen: one fullscreenchange listener, is-fullscreen and a visible close button; leaving full screen clears all three', async () => {
  const { f, E, app } = await frameOf({ url: 'https://a.b', title: 't' });
  f.el.requestFullscreen = () => { app.doc.fullscreenElement = f.el; return Promise.resolve(); };
  click(fullBtn(f.el));
  await flush();
  assert.strictEqual(fsListeners(app), 1);
  assert.ok(cls(f.el, 'is-fullscreen'));
  assert.strictEqual(byText(f.el, 'button', 'סגירה').hidden, false);
  assert.strictEqual(E.isActive(), true);
  app.doc.fullscreenElement = null; // the user pressed Esc in the browser
  fireChange(app);
  assert.strictEqual(E.isActive(), false);
  assert.ok(!cls(f.el, 'is-fullscreen'));
  assert.strictEqual(fsListeners(app), 0);
  assert.strictEqual(byText(f.el, 'button', 'סגירה').hidden, true);
});

test('a fullscreenchange that still shows this frame in full screen changes nothing', async () => {
  const { f, E, app } = await frameOf({ url: 'https://a.b', title: 't' });
  f.el.requestFullscreen = () => { app.doc.fullscreenElement = f.el; return Promise.resolve(); };
  click(fullBtn(f.el));
  await flush();
  fireChange(app);
  assert.strictEqual(E.isActive(), true);
  assert.strictEqual(fsListeners(app), 1);
  f.destroy();
});

test('destroy while in real full screen asks the browser to exit once and leaves no listener', async () => {
  const { f, E, app } = await frameOf({ url: 'https://a.b', title: 't' });
  let exits = 0;
  app.doc.exitFullscreen = () => { exits++; app.doc.fullscreenElement = null; return Promise.resolve(); };
  f.el.requestFullscreen = () => { app.doc.fullscreenElement = f.el; return Promise.resolve(); };
  click(fullBtn(f.el));
  await flush();
  f.destroy();
  f.destroy();
  assert.strictEqual(exits, 1);
  assert.strictEqual(fsListeners(app), 0);
  assert.strictEqual(E.isActive(), false);
});

test('destroy before the browser granted full screen still exits it once it is granted (never stuck in full screen)', async () => {
  const { f, app } = await frameOf({ url: 'https://a.b', title: 't' });
  let exits = 0;
  let grant;
  app.doc.exitFullscreen = () => { exits++; app.doc.fullscreenElement = null; return Promise.resolve(); };
  f.el.requestFullscreen = () => new Promise((resolve) => { grant = () => { app.doc.fullscreenElement = f.el; resolve(); }; });
  click(fullBtn(f.el));
  f.destroy();
  grant();
  await flush();
  assert.strictEqual(exits, 1);
  assert.strictEqual(fsListeners(app), 0);
});

test('requestFullscreen throwing synchronously falls back to the overlay, with no fullscreenchange listener left', async () => {
  const { f, E, app } = await frameOf({ url: 'https://a.b', title: 't' });
  f.el.requestFullscreen = () => { throw new Error('not allowed'); };
  click(fullBtn(f.el));
  await flush();
  assert.ok(cls(f.el, 'is-overlay'));
  assert.ok(!cls(f.el, 'is-fullscreen'));
  assert.strictEqual(fsListeners(app), 0);
  assert.strictEqual(E.isActive(), true);
  f.destroy();
});

test('a rejected full-screen request ends with the overlay and zero fullscreenchange listeners', async () => {
  const { f, app } = await frameOf({ url: 'https://a.b', title: 't' });
  f.el.requestFullscreen = () => Promise.reject(new Error('denied'));
  click(fullBtn(f.el));
  await flush();
  assert.ok(cls(f.el, 'is-overlay'));
  assert.strictEqual(fsListeners(app), 0);
  f.destroy();
});

test('a late rejection after the user already closed the frame does not reopen an overlay', async () => {
  const { f, E, app } = await frameOf({ url: 'https://a.b', title: 't' });
  const baseline = keyListeners(app);
  let reject;
  f.el.requestFullscreen = () => new Promise((_, rej) => { reject = rej; });
  click(fullBtn(f.el));
  click(byText(f.el, 'button', 'סגירה'));
  reject(new Error('late'));
  await flush();
  assert.ok(!cls(f.el, 'is-overlay'));
  assert.strictEqual(E.isActive(), false);
  assert.strictEqual(keyListeners(app), baseline);
});

// ---------- urls shown in the header ----------

test('the header shows the real host and port; a url with credentials is refused rather than shown as a trusted host', async () => {
  const ok = await frameOf({ url: 'https://a.b:8443/x?y=1', title: 't' });
  assert.strictEqual(textOf(ofClass(ok.f.el, 'embed-host')[0]), 'a.b:8443');
  const sneaky = await frameOf({ url: 'https://trusted.com@evil.com/', title: 't' });
  assert.strictEqual(iframes(sneaky.f.el).length, 0);
  assert.strictEqual(textOf(ofClass(sneaky.f.el, 'embed-host')[0]), '');
});
