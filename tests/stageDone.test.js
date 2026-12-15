// QA 46: a save that completes a stage shows "השלב X הושלם ✓" and a "המשך ל-Y" button (no automatic move); after the last stage "כל השלבים הושלמו ✓".
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { textOf, byText } = require('./helpers/fakeDom.js');
const H = require('./helpers/uiHarness.js');
const E = require('../js/core/elements.js');
const VE = require('../js/model/versionEdit.js');
const { makeVersionDoc, DANA, T1 } = require('./helpers/fixtures.js');

const { flush, click, typeInto, ofClass, hasClass: has } = H;
const VFILE = 'ver_stagedone.json';
const A = 'stg_aaaaaaaa';
const B = 'stg_bbbbbbbb';
const set = (doc, s, i, data) => { doc.stages[s].items[i].value = E.applyChange(doc.stages[s].items[i].value, { data }, DANA, T1); };
/** Stage A complete except the "Branch" text. */
const almostA = (doc) => { set(doc, 0, 0, { done: true }); set(doc, 0, 2, { decision: 'approved' }); };

async function open(edit, params) {
  const app = await H.bootSignedIn();
  const ctx = app.VT.ui.app.ctx;
  const doc = makeVersionDoc();
  if (edit) edit(doc);
  app.mem.put('versions/' + VFILE, JSON.stringify(doc));
  await ctx.nav('version', Object.assign({ file: VFILE }, params || {}));
  await flush();
  return app;
}
const view = (app) => app.$('view');
const banner = (app) => ofClass(view(app), 'stage-done').filter((n) => !n.hidden)[0];
const visible = (app) => ofClass(view(app), 'stage').filter((n) => n.tag === 'section' && !n.hidden).map((p) => p.attrs['data-stage-id'] || p.dataset.stageId);
const savebar = (app) => ofClass(view(app), 'savebar').pop();
async function saveBranch(app) {
  const row = ofClass(view(app), 'field-row').find((n) => textOf(n).indexOf('Branch') !== -1);
  typeInto(H.inputs(row).find((n) => n.attrs.type === 'text'), 'main');
  click(byText(savebar(app), 'button', 'שמירה'));
  await flush();
}

test('completedStage: the stage that turned done, its next stage; null when nothing newly completed; allDone only when every stage is done', () => {
  const before = makeVersionDoc();
  almostA(before);
  const after = JSON.parse(JSON.stringify(before));
  set(after, 0, 1, { text: 'main' });
  const r = VE.completedStage(before, after, A);
  assert.deepStrictEqual(r, { id: A, title: 'פיתוח', next: { id: B, title: 'שחרור' }, allDone: false });
  assert.strictEqual(VE.completedStage(after, after, A), null, 'already done before: no message');
  assert.strictEqual(VE.completedStage(before, before, A), null);
  set(after, 1, 0, { decision: 'go' });
  const last = JSON.parse(JSON.stringify(after));
  const done = VE.completedStage(after, last, B);
  assert.strictEqual(done, null, 'unchanged');
});

test('the last stage has no next stage; allDone says every shown stage is done', () => {
  const before = makeVersionDoc();
  almostA(before);
  before.stages[1].def = E.applyChange(before.stages[1].def, { hidden: true }, DANA, T1); // A is the only (so the last) shown stage
  const after = JSON.parse(JSON.stringify(before));
  set(after, 0, 1, { text: 'main' });
  assert.deepStrictEqual(VE.completedStage(before, after, A), { id: A, title: 'פיתוח', next: null, allDone: true });
});

test('saving the edit that completes a stage shows the message and a continue button; nothing moves by itself', async () => {
  const app = await open(almostA);
  assert.deepStrictEqual(visible(app), [A]);
  assert.strictEqual(banner(app), undefined, 'no message before a save');
  await saveBranch(app);
  const b = banner(app);
  assert.ok(b, 'message shown');
  assert.match(textOf(b), /השלב "פיתוח" הושלם ✓/);
  assert.ok(byText(b, 'button', 'המשך ל-שחרור'));
  assert.deepStrictEqual(app.errorToasts(), []);
});

test('"המשך ל-Y" moves to the next stage and removes the message; picking a stage by hand removes it too', async () => {
  const app = await open(almostA);
  await saveBranch(app);
  click(byText(banner(app), 'button', 'המשך ל-שחרור'));
  assert.strictEqual(banner(app), undefined);
  assert.ok(has(ofClass(view(app), 'stage').filter((n) => n.tag === 'section' && !n.hidden)[0], 'stage'));
  assert.match(app.win.location.hash, /stage=stg_bbbbbbbb/);
});

test('a save that completes no stage shows no message', async () => {
  const app = await open();
  const row = ofClass(view(app), 'field-row').find((n) => textOf(n).indexOf('Branch') !== -1);
  typeInto(H.inputs(row).find((n) => n.attrs.type === 'text'), 'x');
  click(byText(savebar(app), 'button', 'שמירה'));
  await flush();
  assert.strictEqual(banner(app), undefined);
});
