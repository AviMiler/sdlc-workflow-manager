// "גירסה חדשה" form comfort (UX review 4): required marks, each validation error next to its own field (aria-invalid, aria-describedby, focus on the first wrong one, cleared once corrected),
// no preselected template (unless the route names one or only one exists); plus the team tab note (UX review 5) and the setup tour over an unselected template.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { findAll, textOf, byText } = require('./helpers/fakeDom.js');
const H = require('./helpers/uiHarness.js');
const W = require('./helpers/permWorld.js');

const { bootAs, flush, click, typeInto, selects, inputs, rowByLabel, chooseTemplate, hasClass, ofClass } = H;
const LEAD = 'usr_lead0001';
const QA = 'usr_qa000001';

const world = () => W.world({ extraUsers: { [QA]: { name: 'בודק', positions: ['qa'] } } });
async function openNew(params) {
  const app = await bootAs(LEAD, { world: world() });
  await app.VT.ui.app.ctx.nav('versionNew', params);
  await flush();
  return app;
}
const controlOf = (app, label) => { const row = rowByLabel(app.$('view'), label); return selects(row)[0] || inputs(row)[0]; };
const errorOf = (app, label) => ofClass(rowByLabel(app.$('view'), label), 'field-error')[0];
const submit = async (app) => { click(byText(app.$('view'), 'button', 'צור גירסה')); await flush(); };
const assertInvalid = (app, label, message) => {
  const control = controlOf(app, label);
  const error = errorOf(app, label);
  assert.strictEqual(error.hidden, false, label);
  assert.strictEqual(textOf(error), message);
  assert.strictEqual(control.getAttribute('aria-invalid'), 'true', label);
  assert.strictEqual(control.getAttribute('aria-describedby'), error.getAttribute('id'), label);
};
const assertValid = (app, label) => {
  assert.strictEqual(errorOf(app, label).hidden, true, label);
  assert.strictEqual(controlOf(app, label).getAttribute('aria-invalid'), null, label);
  assert.strictEqual(controlOf(app, label).getAttribute('aria-describedby'), null, label);
};
const versionFiles = (app) => Array.from(app.mem.files.keys()).filter((k) => k.startsWith('versions/')).length;

test('new version: exactly the validated fields are marked required up front, and each label points at its control', async () => {
  const app = await openNew();
  const rows = ofClass(app.$('view'), 'form-row');
  const required = rows.filter((r) => r.getAttribute('data-required') === 'true').map((r) => textOf(r.children[0]));
  assert.deepStrictEqual(required, ['מערכת', 'תבנית', 'שם הגירסה', 'מספר גירסה']);
  required.concat('תאריך שחרור מתוכנן').forEach((label) => {
    assert.strictEqual(rowByLabel(app.$('view'), label).children[0].getAttribute('for'), controlOf(app, label).getAttribute('id'), label);
  });
  required.forEach((label) => assert.strictEqual(controlOf(app, label).getAttribute('aria-required'), 'true', label));
  assert.strictEqual(controlOf(app, 'תאריך שחרור מתוכנן').getAttribute('aria-required'), null);
});

test('new version: no template is preselected and the team section appears after a choice (and goes with "בחרו תבנית")', async () => {
  const app = await openNew();
  const select = controlOf(app, 'תבנית');
  assert.strictEqual(select.value, '');
  assert.strictEqual(textOf(select.children[0]), 'בחרו תבנית');
  assert.strictEqual(ofClass(app.$('view'), 'team-create').length, 0);
  chooseTemplate(app.$('view'));
  assert.strictEqual(ofClass(app.$('view'), 'team-create').length, 1);
  H.setSelect(select, '');
  assert.strictEqual(ofClass(app.$('view'), 'team-create').length, 0);
});

test('new version: a template named by the route stays preselected; a single template is preselected', async () => {
  const named = await openNew({ templateId: 'tpl_default_hotfix' });
  assert.strictEqual(controlOf(named, 'תבנית').value, 'tpl_default_hotfix');
  assert.strictEqual(ofClass(named.$('view'), 'team-create').length, 1);

  const app = await bootAs(LEAD, { world: world() });
  Array.from(app.mem.files.keys()).filter((k) => k.startsWith('templates/') && app.mem.peek(k).id !== 'tpl_default_regular').forEach((k) => {
    const doc = app.mem.peek(k);
    doc.def.hidden = true;
    app.mem.put(k, JSON.stringify(doc));
  });
  await app.VT.ui.app.ctx.nav('versionNew');
  await flush();
  assert.strictEqual(controlOf(app, 'תבנית').value, 'tpl_default_regular');
  assert.strictEqual(ofClass(app.$('view'), 'team-create').length, 1);
});

test('new version: errors sit next to their fields, the first wrong field gets the focus, and each clears once corrected', async () => {
  const app = await openNew();
  const before = versionFiles(app);
  await submit(app);
  assertInvalid(app, 'תבנית', 'יש לבחור תבנית');
  assertInvalid(app, 'שם הגירסה', 'יש להזין שם');
  assertInvalid(app, 'מספר גירסה', 'יש להזין מספר גירסה');
  assertValid(app, 'מערכת');
  assert.strictEqual(app.doc.activeElement, controlOf(app, 'תבנית'), 'first wrong field in screen order');
  assert.strictEqual(versionFiles(app), before);

  chooseTemplate(app.$('view'));
  assertValid(app, 'תבנית');
  typeInto(controlOf(app, 'שם הגירסה'), '  ');
  assertInvalid(app, 'שם הגירסה', 'יש להזין שם');
  typeInto(controlOf(app, 'שם הגירסה'), 'א');
  assertValid(app, 'שם הגירסה');
  assertInvalid(app, 'מספר גירסה', 'יש להזין מספר גירסה');

  await submit(app);
  assert.strictEqual(app.doc.activeElement, controlOf(app, 'מספר גירסה'));
  typeInto(controlOf(app, 'מספר גירסה'), '1.0.0');
  assertValid(app, 'מספר גירסה');
  await submit(app);
  assert.strictEqual(versionFiles(app), before + 1, app.errorToasts().join('|'));
});

test('new version: a duplicate number is reported by the button, not on a field', async () => {
  const app = await openNew({ templateId: 'tpl_default_regular' });
  typeInto(controlOf(app, 'שם הגירסה'), 'א');
  typeInto(controlOf(app, 'מספר גירסה'), '7.7.7');
  await submit(app);
  await app.VT.ui.app.ctx.nav('versionNew', { templateId: 'tpl_default_regular' });
  await flush();
  typeInto(controlOf(app, 'שם הגירסה'), 'ב');
  typeInto(controlOf(app, 'מספר גירסה'), '7.7.7');
  await submit(app);
  const box = findAll(app.$('view'), (n) => hasClass(n, 'form-error') && !hasClass(n, 'field-error'))[0];
  assert.strictEqual(box.hidden, false);
  assert.ok(textOf(box).indexOf('כבר קיימת') !== -1);
  assertValid(app, 'מספר גירסה');
});

test('team tab: a staffed position with nobody left to add shows no note; an empty position nobody holds says so', async () => {
  const app = await openNew({ templateId: 'tpl_default_regular' });
  H.setChecked(H.checkboxOf(ofClass(app.$('view'), 'team-create-row').find((r) => r.dataset.position === 'qa'), 'בודק'), true);
  typeInto(controlOf(app, 'שם הגירסה'), 'צוות');
  typeInto(controlOf(app, 'מספר גירסה'), '8.0.0');
  await submit(app);
  const file = Array.from(app.mem.files.keys()).find((k) => k.startsWith('versions/') && app.mem.peek(k).meta.versionNumber.value === '8.0.0');
  await app.VT.ui.app.ctx.nav('version', { file: file.slice('versions/'.length), tab: 'team' });
  await flush();
  const row = (position) => ofClass(app.$('view'), 'team-row').find((r) => r.dataset.position === position);
  assert.ok(textOf(row('qa')).indexOf('בודק') !== -1);
  assert.ok(textOf(row('qa')).indexOf('אין משתמשים') === -1, textOf(row('qa')));
  const empty = ofClass(app.$('view'), 'team-row').filter((r) => textOf(r).indexOf('אין משתמשים בתפקיד זה') !== -1);
  assert.ok(empty.length > 0 && empty.every((r) => hasClass(r, 'is-unstaffed')));
});

test('tour: the version part asks for a template and waits for the team section', async () => {
  const app = await openNew();
  const steps = app.VT.ui.setupTours.stepsFor(app.VT.ui.app.ctx, 'version');
  const step = steps.find((s) => s.target === 'version-template');
  assert.ok(app.VT.ui.tour.findTarget('version-template'));
  assert.strictEqual(app.VT.ui.tour.findTarget('version-team'), null);
  assert.strictEqual(step.done(), false);
  chooseTemplate(app.$('view'));
  assert.ok(app.VT.ui.tour.findTarget('version-team'));
  assert.strictEqual(step.done(), true);
});
