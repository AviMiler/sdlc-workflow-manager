// Tests for js/ui/embedFrame.js: the sandboxed iframe, full-screen / overlay, "open in new window", and the embed field (change url, read-only, preview, print line).
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { findAll, textOf, byText, fire } = require('./helpers/fakeDom.js');
const H = require('./helpers/uiHarness.js');
const { boot, bootSignedIn, flush, click, modalBtn, modalOpen } = H;
const { makeVersionDoc, item } = require('./helpers/fixtures.js');

const PRODUCT = { id: 'prd_test0001', name: 'גבייה', hidden: false };
const VFILE = 'ver_test.json';
const ITEM = 'itm_emb00001';
const SANDBOX = 'allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox';

const plain = (x) => JSON.parse(JSON.stringify(x));
const cls = (n, c) => String(n.className).split(' ').indexOf(c) !== -1;
const ofClass = (root, c) => findAll(root, (n) => n.nodeType === 1 && cls(n, c));
const iframes = (el) => findAll(el, (n) => n.tag === 'iframe');
const anchors = (el) => findAll(el, (n) => n.tag === 'a');
const fullBtn = (el) => byText(el, 'button', 'מסך מלא');

async function frameOf(opts) {
  const app = await boot();
  return { app, E: app.VT.ui.embedFrame, f: app.VT.ui.embedFrame.frame(opts) };
}

test('a web url becomes a sandboxed iframe with no referrer, lazy loading, the configured height and no top navigation', async () => {
  const { f } = await frameOf({ url: 'https://a.b/app', title: 'קופה', height: 640 });
  const fr = iframes(f.el);
  assert.strictEqual(fr.length, 1);
  assert.strictEqual(fr[0].attrs.sandbox, SANDBOX);
  assert.ok(fr[0].attrs.sandbox.indexOf('allow-top-navigation') === -1);
  assert.strictEqual(fr[0].attrs.referrerpolicy, 'no-referrer');
  assert.strictEqual(fr[0].attrs.loading, 'lazy');
  assert.strictEqual(fr[0].attrs.src, 'https://a.b/app');
  assert.strictEqual(fr[0].style.height, '640px');
  assert.deepStrictEqual(Object.keys(fr[0].attrs).slice(-1), ['src'], 'src is set after sandbox so the page never loads unsandboxed');
});

test('the frame height is clamped to 200-1200 even when the stored value is tampered with', async () => {
  const tall = await frameOf({ url: 'https://a.b', title: 't', height: 99999 });
  assert.strictEqual(iframes(tall.f.el)[0].style.height, '1200px');
  const none = await frameOf({ url: 'https://a.b', title: 't', height: 'abc' });
  assert.strictEqual(iframes(none.f.el)[0].style.height, '480px');
});

test('"open in a new window" is always offered for a web url, with noopener noreferrer', async () => {
  const { f } = await frameOf({ url: 'https://a.b/app', title: 't', height: 480 });
  const open = anchors(f.el).filter((a) => !a.hidden);
  assert.strictEqual(open.length, 1);
  assert.strictEqual(open[0].attrs.target, '_blank');
  assert.strictEqual(open[0].attrs.rel, 'noopener noreferrer');
  assert.strictEqual(open[0].attrs.href, 'https://a.b/app');
  assert.match(textOf(open[0]), /פתח בחלון חדש/);
});

test('a stored javascript: or file: url never gets an iframe, a link or a full-screen button', async () => {
  for (const bad of ['javascript:alert(1)', 'file:///C:/x', 'M:\\x']) {
    const { f } = await frameOf({ url: bad, title: 't', height: 480 });
    assert.strictEqual(iframes(f.el).length, 0, bad);
    assert.strictEqual(findAll(f.el, (n) => n.attrs && n.attrs.href !== undefined).length, 0, bad);
    assert.strictEqual(fullBtn(f.el).disabled, true, bad);
    assert.match(textOf(f.el), /כתובת לא חוקית/);
  }
});

test('an empty url shows the "not defined" text and nothing else', async () => {
  const { f } = await frameOf({ url: '', title: 't', height: 480 });
  assert.strictEqual(iframes(f.el).length, 0);
  assert.match(textOf(f.el), /לא הוגדרה כתובת/);
});

test('setUrl swaps the iframe source and removes the iframe and link when the new url is not a web url', async () => {
  const { f } = await frameOf({ url: 'https://a.b/one', title: 't', height: 480 });
  f.setUrl('https://c.d/two');
  assert.strictEqual(iframes(f.el)[0].attrs.src, 'https://c.d/two');
  assert.strictEqual(anchors(f.el).find((a) => !a.hidden).attrs.href, 'https://c.d/two');
  f.setUrl('javascript:alert(1)');
  assert.strictEqual(iframes(f.el).length, 0);
  assert.strictEqual(anchors(f.el).filter((a) => a.attrs.href !== undefined).length, 0);
});

test('the full-screen button asks the wrapper for real full screen when the browser can', async () => {
  const { f, E } = await frameOf({ url: 'https://a.b', title: 't', height: 480 });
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
  const { f, app } = await frameOf({ url: 'https://a.b', title: 't', height: 480 });
  f.el.requestFullscreen = () => Promise.reject(new Error('denied'));
  click(fullBtn(f.el));
  await flush();
  assert.ok(cls(f.el, 'is-overlay'));
  f.destroy();
  assert.strictEqual((app.doc.listeners.keydown || []).length, 0);
});

test('without the Fullscreen API the overlay opens, Escape or the close button ends it, and the key listener is removed', async () => {
  const { f, E, app } = await frameOf({ url: 'https://a.b', title: 't', height: 480 });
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

const fieldEnv = (over) => Object.assign({ ctx: {}, item: null, readOnly: false, setEmbedUrl() {} }, over || {});
const embedItem = (url, label) => ({ id: ITEM, def: { type: 'embed', label: label || 'מסך', config: { url, height: 480 } } });

test('embed field in preview mode shows a placeholder with the url and never an iframe', async () => {
  const app = await boot();
  const it = embedItem('https://a.b/x');
  const el = app.VT.ui.embedFrame.field(it, fieldEnv({ preview: true, item: () => it }));
  assert.strictEqual(iframes(el).length, 0);
  assert.match(textOf(el), /https:\/\/a\.b\/x/);
});

test('embed field in read-only mode has no "שנה כתובת" button, and prints a one-line link text', async () => {
  const app = await boot();
  const it = embedItem('https://a.b/x', 'מסך הקופה');
  const el = app.VT.ui.embedFrame.field(it, fieldEnv({ readOnly: true, item: () => it }));
  assert.strictEqual(byText(el, 'button', 'שנה כתובת'), undefined);
  assert.strictEqual(textOf(ofClass(el, 'embed-print')[0]), 'מסך מוטמע: מסך הקופה — https://a.b/x');
  const empty = embedItem('');
  const el2 = app.VT.ui.embedFrame.field(empty, fieldEnv({ item: () => empty }));
  assert.strictEqual(textOf(ofClass(el2, 'embed-print')[0]), 'מסך מוטמע: מסך — לא הוגדרה כתובת');
});

/** Signed-in app with a version holding one embed field. */
async function openForm(url) {
  const app = await bootSignedIn();
  app.ctx = app.VT.ui.app.ctx;
  app.ctx.settings.products.list.push(PRODUCT);
  const track = app.ctx.trackSession;
  app.ctx.trackSession = (s) => { app.session = s; return track(s); };
  const doc = makeVersionDoc();
  doc.meta.productId.value = PRODUCT.id;
  doc.stages[0].items.push(item(ITEM, 'embed', 'מסך הבדיקות', { config: { url, height: 480 } }));
  app.mem.put('versions/' + VFILE, JSON.stringify(doc));
  await app.ctx.nav('version', { file: VFILE });
  await flush();
  return app;
}

const promptInput = (app) => findAll(app.$('modal-root'), (n) => n.tag === 'input')[0];

test('"שנה כתובת" in the form writes the new url into the field definition and reloads the frame', async () => {
  const app = await openForm('https://a.b/one');
  const view = app.$('view');
  assert.strictEqual(iframes(view).length, 1);
  click(byText(view, 'button', 'שנה כתובת'));
  assert.ok(modalOpen(app));
  H.typeInto(promptInput(app), 'https://c.d/two');
  click(modalBtn(app, 'אישור'));
  await flush();
  assert.deepStrictEqual(plain(app.session.dirtyPaths()), ['item:' + ITEM + '.def']);
  assert.strictEqual(app.session.get('item:' + ITEM + '.def').config.url, 'https://c.d/two');
  assert.strictEqual(app.session.get('item:' + ITEM + '.def').config.height, 480);
  assert.strictEqual(iframes(view)[0].attrs.src, 'https://c.d/two');
});

test('"שנה כתובת" with a javascript: url shows an error and changes nothing', async () => {
  const app = await openForm('https://a.b/one');
  click(byText(app.$('view'), 'button', 'שנה כתובת'));
  H.typeInto(promptInput(app), 'javascript:alert(1)');
  click(modalBtn(app, 'אישור'));
  await flush();
  assert.deepStrictEqual(plain(app.session.dirtyPaths()), []);
  assert.strictEqual(iframes(app.$('view'))[0].attrs.src, 'https://a.b/one');
  assert.strictEqual(app.errorToasts().length, 1);
});

test('an embed field in the form has no value element and shows "not defined" while its url is empty', async () => {
  const app = await openForm('');
  assert.strictEqual(app.session.get('item:' + ITEM + '.value'), undefined);
  assert.match(textOf(app.$('view')), /לא הוגדרה כתובת/);
});

// ---------- the real Fullscreen API path ----------

const fsListeners = (app) => (app.doc.listeners.fullscreenchange || []).length;
const keyListeners = (app) => (app.doc.listeners.keydown || []).length;
const fireChange = (app) => (app.doc.listeners.fullscreenchange || []).slice().forEach((fn) => fn({}));

test('real full screen: one fullscreenchange listener, is-fullscreen and a visible close button; leaving full screen clears all three', async () => {
  const { f, E, app } = await frameOf({ url: 'https://a.b', title: 't', height: 480 });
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
  const { f, E, app } = await frameOf({ url: 'https://a.b', title: 't', height: 480 });
  f.el.requestFullscreen = () => { app.doc.fullscreenElement = f.el; return Promise.resolve(); };
  click(fullBtn(f.el));
  await flush();
  fireChange(app);
  assert.strictEqual(E.isActive(), true);
  assert.strictEqual(fsListeners(app), 1);
  f.destroy();
});

test('destroy while in real full screen asks the browser to exit once and leaves no listener', async () => {
  const { f, E, app } = await frameOf({ url: 'https://a.b', title: 't', height: 480 });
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
  const { f, app } = await frameOf({ url: 'https://a.b', title: 't', height: 480 });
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
  const { f, E, app } = await frameOf({ url: 'https://a.b', title: 't', height: 480 });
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
  const { f, app } = await frameOf({ url: 'https://a.b', title: 't', height: 480 });
  f.el.requestFullscreen = () => Promise.reject(new Error('denied'));
  click(fullBtn(f.el));
  await flush();
  assert.ok(cls(f.el, 'is-overlay'));
  assert.strictEqual(fsListeners(app), 0);
  f.destroy();
});

test('a late rejection after the user already closed the frame does not reopen an overlay', async () => {
  const { f, E, app } = await frameOf({ url: 'https://a.b', title: 't', height: 480 });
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
  const ok = await frameOf({ url: 'https://a.b:8443/x?y=1', title: 't', height: 480 });
  assert.strictEqual(textOf(ofClass(ok.f.el, 'embed-host')[0]), 'a.b:8443');
  const sneaky = await frameOf({ url: 'https://trusted.com@evil.com/', title: 't', height: 480 });
  assert.strictEqual(iframes(sneaky.f.el).length, 0);
  assert.strictEqual(textOf(ofClass(sneaky.f.el, 'embed-host')[0]), '');
});

test('"שנה כתובת" hands the trimmed url to env.setEmbedUrl', async () => {
  const app = await boot();
  const it = embedItem('https://a.b/one');
  const got = [];
  const el = app.VT.ui.embedFrame.field(it, fieldEnv({ item: () => it, setEmbedUrl: (u) => got.push(u) }));
  click(byText(el, 'button', 'שנה כתובת'));
  H.typeInto(findAll(app.$('modal-root'), (n) => n.tag === 'input')[0], '  https://c.d/two  ');
  click(modalBtn(app, 'אישור'));
  await flush();
  assert.deepStrictEqual(got, ['https://c.d/two']);
});
