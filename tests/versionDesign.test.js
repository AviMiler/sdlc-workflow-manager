// Tests for the redesigned version form: stage pipeline (js/ui/stageStepper.js), header progress ring and key meta (versionHeader.js), "not relevant" menu item (fieldRow.js).
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { findAll, textOf } = require('./helpers/fakeDom.js');
const H = require('./helpers/uiHarness.js');
const E = require('../js/core/elements.js');
const C = require('../js/model/compute.js');
const { makeVersionDoc, DANA, T0 } = require('./helpers/fixtures.js');

const VFILE = 'ver_design.json';

/** Signs in, writes the fixture version (tweaked by `edit`), opens it in the form. */
async function openVersion(edit) {
  const app = await H.bootSignedIn();
  app.win.setTimeout = () => 0;
  const doc = makeVersionDoc();
  if (edit) edit(doc);
  app.mem.put('versions/' + VFILE, JSON.stringify(doc));
  await app.VT.ui.app.ctx.nav('version', { file: VFILE });
  await H.flush();
  return app;
}
const steps = (app) => findAll(app.$('view'), (n) => n.tag === 'button' && /\bpipe-step\b/.test(n.className));
const stageCards = (app) => findAll(app.$('view'), (n) => n.tag === 'section' && /^stage\b/.test(n.className));
const rowOf = (app, label) => findAll(app.$('view'), (n) => String(n.className).indexOf('field-row') === 0 && textOf(n).indexOf(label) !== -1)[0];
const stepState = (step) => /\bst-(\w+)\b/.exec(step.parent.className)[1];

test('pipeline: one step per visible stage, in order, with its progress, colored by the stage state; the first stage is the current one', async () => {
  const app = await openVersion((doc) => {
    doc.stages.push({ id: 'stg_hidden01', origin: {}, def: E.newElement({ title: 'מוסתר', order: 30, ownerRole: null, description: '', dependsOn: [], hidden: true }, DANA, T0), items: [] });
  });
  assert.deepStrictEqual(steps(app).map((s) => textOf(s)), ['פיתוח0 מתוך 3', 'שחרור0 מתוך 2']);
  steps(app).forEach((s) => assert.strictEqual(stepState(s), 'not_started'));
  assert.deepStrictEqual(steps(app).map((s) => /\bis-current\b/.test(s.className)), [true, false]);
  assert.strictEqual(steps(app)[0].attrs['aria-current'], 'step');
});

test('pipeline: editing a field moves its step to "in progress" without rebuilding the form', async () => {
  const app = await openVersion();
  const input = H.inputs(rowOf(app, 'Branch')).find((n) => n.attrs.type === 'text');
  H.typeInto(input, 'release/4.2');
  assert.strictEqual(stepState(steps(app)[0]), 'in_progress');
  assert.strictEqual(stepState(steps(app)[1]), 'not_started');
  assert.ok(app.$('view').contains(input), 'the edited input is still in the page');
});

test('pipeline: clicking a step shows that stage and hides the others without a redraw, and writes the stage to the hash', async () => {
  const app = await openVersion();
  const [first, second] = stageCards(app);
  assert.deepStrictEqual([!!first.hidden, !!second.hidden], [false, true], 'only the current stage is visible');
  const scrolled = [];
  second.scrollIntoView = (o) => scrolled.push(o);
  H.click(steps(app)[1]);
  assert.deepStrictEqual([!!first.hidden, !!second.hidden], [true, false]);
  assert.strictEqual(stageCards(app)[1], second, 'the same node: nothing was rebuilt');
  assert.strictEqual(scrolled.length, 1);
  assert.strictEqual(steps(app)[1].attrs['aria-label'], 'שלב 2: שחרור (לא התחיל)');
  assert.match(app.win.location.hash, /stage=stg_bbbbbbbb/);
});

test('header: a progress ring shows the version progress and the key facts name the planned date and how far it is', async () => {
  // The planned date is relative to today (the app reads the real clock), so the test does not depend on the day it runs.
  const planned = C.addDays(C.todayStr(new Date()), 10);
  const plannedDmy = planned.slice(8) + '/' + planned.slice(5, 7) + '/' + planned.slice(0, 4);
  const app = await openVersion((doc) => { doc.meta.plannedRelease = E.newElement({ value: planned }, DANA, T0); });
  const ring = findAll(app.$('view'), (n) => n.attrs.role === 'progressbar')[0];
  assert.strictEqual(ring.attrs['aria-valuenow'], '0');
  const meta = findAll(app.$('view'), (n) => n.className === 'vh-meta')[0];
  assert.match(textOf(meta), new RegExp(plannedDmy));
  assert.match(textOf(meta), /בעוד \d+ (ימים|שבועות)|מחר|היום|איחור/);
});

test('field row: "not relevant" is chosen from the "⋯" menu and shows the reason box', async () => {
  const app = await openVersion((doc) => { doc.stages[0].items[1].def = E.newElement(Object.assign(E.contentOf(doc.stages[0].items[1].def), { allowNA: true }), DANA, T0); });
  const row = rowOf(app, 'Branch');
  const line = findAll(row, (n) => /(^| )na-row( |$)/.test(n.className))[0];
  assert.strictEqual(line.hidden, true);
  H.click(findAll(row, (n) => n.attrs.role === 'menuitem' && textOf(n).trim() === 'סימון כ"לא רלוונטי"')[0]);
  assert.strictEqual(line.hidden, false);
});

// ---- QA 48: compact sticky header ----
/** Opens a version with a fake IntersectionObserver so the test can say when the full header is off screen. */
async function openWithObserver() {
  const observers = [];
  const app = await H.bootSignedIn();
  app.win.setTimeout = () => 0;
  app.win.IntersectionObserver = function (cb) { const o = { cb, targets: [], observe(t) { o.targets.push(t); }, disconnect() { o.targets = []; } }; observers.push(o); return o; };
  app.mem.put('versions/' + VFILE, JSON.stringify(makeVersionDoc()));
  await app.VT.ui.app.ctx.nav('version', { file: VFILE });
  await H.flush();
  return { app, observers };
}
const sbar = (app) => findAll(app.$('view'), (n) => /\bvh-sbar\b/.test(n.className))[0];
const scrollTo = (o, off) => o.cb([{ isIntersecting: !off, boundingClientRect: { top: off ? -300 : 0, height: 120 } }]);

test('sticky header: hidden and empty while the full header is on screen, shown with name, stage %, date and tabs once it scrolls off', async () => {
  const { app, observers } = await openWithObserver();
  const live = observers.filter((o) => o.targets.length)[0];
  assert.ok(live, 'the header is observed');
  assert.ok(sbar(app).hidden, 'hidden at the top');
  assert.strictEqual(sbar(app).children.length, 0, 'no content is built while hidden');
  scrollTo(live, true);
  assert.ok(!sbar(app).hidden);
  const text = textOf(sbar(app));
  assert.match(text, /%/, 'stage with percent');
  const tabs = findAll(sbar(app), (n) => /\bvh-sbar-tab\b/.test(n.className));
  assert.deepStrictEqual(tabs.map(textOf), ['טופס', 'צוות', 'מבנה']);
  scrollTo(live, false);
  assert.ok(sbar(app).hidden, 'hidden again at the top');
});

test('sticky header: a tab in the compact bar switches the page tab', async () => {
  const { app, observers } = await openWithObserver();
  scrollTo(observers.filter((o) => o.targets.length)[0], true);
  H.click(findAll(sbar(app), (n) => /\bvh-sbar-tab\b/.test(n.className))[1]);
  assert.match(app.win.location.hash, /tab=team/);
});

test('header outside the scroll area: collapses once scrolled past the height it frees, pads the area by it, expands near that height', async () => {
  const { app } = await openWithObserver();
  const area = findAll(app.$('view'), (n) => n.className === 'vscroll')[0];
  assert.deepStrictEqual(Array.from(area.children).map((n) => n.className), ['vbody', 'structure-host', 'team-host']);
  const wrap = findAll(app.$('view'), (n) => /\bvh-sticky\b/.test(n.className))[0];
  Object.assign(area, { clientHeight: 500, style: { setProperty(k, v) { this[k] = v; } }, getBoundingClientRect: () => ({ top: 248 }) });
  wrap.getBoundingClientRect = () => ({ top: 100 }); // gain = 248 - 100 - 48
  const scroll = (top) => { area.scrollTop = top; require('./helpers/fakeDom.js').fire(area, 'scroll'); };
  scroll(123);
  assert.ok(sbar(app).hidden);
  scroll(124);
  assert.ok(!sbar(app).hidden);
  assert.strictEqual(area.style.paddingTop, '100px');
  assert.strictEqual(area.style['--vh-lift'], '100px');
  scroll(108);
  assert.ok(!sbar(app).hidden);
  scroll(107);
  assert.ok(sbar(app).hidden);
  assert.strictEqual(area.style.paddingTop, '');
  const resize = (h) => { app.win.innerHeight = h; app.handlers.resize.forEach((fn) => fn({})); };
  scroll(300);
  resize(900); // tall: the collapsed header comes back, without the padding, and stays
  assert.ok(sbar(app).hidden);
  assert.strictEqual(area.style.paddingTop, '');
  scroll(400);
  assert.ok(sbar(app).hidden);
  resize(899); // short again while scrolled: collapses without waiting for a scroll
  assert.ok(!sbar(app).hidden);
  assert.strictEqual(area.style.paddingTop, '100px');
});
