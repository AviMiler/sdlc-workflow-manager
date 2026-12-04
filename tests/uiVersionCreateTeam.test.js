// Opening a version with a team (docs/VERSION_TEAM_DESIGN.md section 5, criteria 2 and 3): the "צוות הגירסה" table per position of the template, active holders only,
// an empty position stays unstaffed with a live count of locked fields, and a template with fields without performers cannot be opened.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { findAll, textOf, byText } = require('./helpers/fakeDom.js');
const H = require('./helpers/uiHarness.js');
const W = require('./helpers/permWorld.js');
const TEAM = require('../js/core/team.js');

const { bootAs, flush, click, typeInto, setSelect, selects, inputs, rowByLabel, checkboxOf, setChecked, hasClass: has, ofClass } = H;
const LEAD = 'usr_lead0001';
const TPL_ID = 'tpl_default_regular';

const world = (extra) => W.world({ extraUsers: Object.assign({ usr_qa000001: { name: 'בודק', positions: ['qa'] }, usr_qa000002: { name: 'בודקת', positions: ['qa'], status: 'pending' } }, extra || {}) });
async function openNew(w, mutateTemplate) {
  const app = await bootAs(LEAD, { world: w });
  if (mutateTemplate) {
    const path = H.tplPathByName(app, 'שחרור רגיל');
    const doc = app.mem.peek(path);
    mutateTemplate(doc);
    app.mem.put(path, JSON.stringify(doc));
  }
  await app.VT.ui.app.ctx.nav('versionNew');
  await flush();
  setSelect(selects(rowByLabel(app.$('view'), 'תבנית'))[0], TPL_ID);
  return app;
}
const rowOf = (app, posName) => ofClass(app.$('view'), 'team-create-row').find((r) => textOf(ofClass(r, 'team-create-pos')[0]).trim() === posName);
const created = (app, number) => { const f = Array.from(app.mem.files.keys()).find((k) => k.startsWith('versions/') && app.mem.peek(k).meta.versionNumber.value === number); return f ? app.mem.peek(f) : null; };
async function fillAndCreate(app, number) {
  const view = app.$('view');
  typeInto(inputs(rowByLabel(view, 'שם הגירסה'))[0], 'עם צוות');
  typeInto(inputs(rowByLabel(view, 'מספר גירסה'))[0], number);
  click(byText(view, 'button', 'צור גירסה'));
  await flush();
}

test('the team table lists a row per position the template uses (TEAM.positionsOfDoc) and offers only active holders of that position', async () => {
  const app = await openNew(world());
  const tpl = app.mem.peek(H.tplPathByName(app, 'שחרור רגיל'));
  const rows = ofClass(app.$('view'), 'team-create-row');
  assert.deepStrictEqual(rows.map((r) => r.dataset.position), TEAM.positionsOfDoc(tpl));
  assert.ok(textOf(app.$('view')).indexOf('צוות הגירסה') !== -1);
  const qa = rowOf(app, 'QA');
  assert.ok(checkboxOf(qa, 'בודק'), 'an active holder is offered');
  assert.ok(textOf(qa).indexOf('בודקת') === -1, 'a user who is not active is not offered');
  assert.ok(findAll(app.$('view'), (n) => textOf(n) === 'אין משתמשים בתפקיד זה').length > 0, 'a position nobody holds says so');
});

test('criterion 2: the picked holders are written to the new version team, the creator is its only manager, and there is no members list', async () => {
  const app = await openNew(world());
  setChecked(checkboxOf(rowOf(app, 'QA'), 'בודק'), true);
  await fillAndCreate(app, '9.1.0');
  const doc = created(app, '9.1.0');
  assert.deepStrictEqual(Object.keys(doc.team), ['qa:usr_qa000001']);
  assert.strictEqual(doc.team['qa:usr_qa000001'].hidden, false);
  assert.deepStrictEqual(Object.keys(doc.managers), [LEAD]);
  assert.strictEqual('members' in doc, false);
  assert.deepStrictEqual(app.errorToasts(), [], app.errorToasts().join('|'));
});

test('criterion 3: an empty position stays unstaffed, with "יישאר לא משובץ, N שדות יהיו נעולים" recomputed at every pick; the version opens with it unstaffed', async () => {
  const app = await openNew(world());
  const tpl = app.mem.peek(H.tplPathByName(app, 'שחרור רגיל'));
  const n = TEAM.lockedCount(tpl, 'qa', TEAM.teamIndex({ team: {} }));
  assert.ok(n > 0);
  const note = () => textOf(ofClass(rowOf(app, 'QA'), 'team-note')[0]);
  assert.ok(note().indexOf('יישאר לא משובץ, ' + n + ' שדות יהיו נעולים') !== -1, note());
  setChecked(checkboxOf(rowOf(app, 'QA'), 'בודק'), true);
  assert.strictEqual(note().trim(), '', 'staffed: no notice');
  setChecked(checkboxOf(rowOf(app, 'QA'), 'בודק'), false);
  assert.ok(note().indexOf('יישאר לא משובץ') !== -1, 'unchecked again: the notice returns');
  await fillAndCreate(app, '9.2.0');
  const doc = created(app, '9.2.0');
  assert.deepStrictEqual(doc.team, {});
  assert.ok(TEAM.unstaffedPositions(doc).indexOf('qa') !== -1);
  assert.deepStrictEqual(app.errorToasts(), [], app.errorToasts().join('|'));
});

test('a template with a field that has no performers shows a blocking banner and a disabled "צור גירסה"; no version is written', async () => {
  const app = await openNew(world(), (doc) => { delete doc.stages.reduce((f, s) => f || s.items.find((i) => i.def.type !== 'heading' && i.def.type !== 'info' && i.def.type !== 'embed'), null).access; });
  const view = app.$('view');
  assert.ok(findAll(view, (n) => has(n, 'banner-error') && /לא ניתן לפתוח גירסה מהתבנית/.test(textOf(n))).length === 1);
  const btn = byText(view, 'button', 'צור גירסה');
  assert.strictEqual(btn.disabled, true);
  const before = Array.from(app.mem.files.keys()).filter((k) => k.startsWith('versions/')).length;
  click(btn);
  await flush();
  assert.strictEqual(Array.from(app.mem.files.keys()).filter((k) => k.startsWith('versions/')).length, before);
  assert.strictEqual(ofClass(view, 'team-create-row').length, 0);
});
