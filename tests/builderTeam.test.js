// Template builder and the version team (docs/VERSION_TEAM_DESIGN.md 4.1, criteria 1 and 8a): performer chips, the performers controls of the field inspector, the approval kind,
// the read-only "תפקידים בשלב", invalid marks, and the template save that is blocked while a field has no valid performers.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { findAll, textOf } = require('./helpers/fakeDom.js');
const H = require('./helpers/uiHarness.js');
const { bootSignedIn, flush, click, typeInto, setChecked, inputs, rowByLabel, tplPathByName, openTemplate, hasClass: has, ofClass, btnNamed: btn, stageCard, fieldCard, inspectorOf: inspector, savebarOf: savebar, switchNamed, pickType } = H;

const TPL = 'חירום';
const errors = (root) => findAll(root, (n) => has(n, 'form-error') && !n.hidden).map(textOf).join(' ');
const diskDoc = (app) => app.mem.peek(tplPathByName(app, TPL));
const diskItem = (app, label) => {
  for (const s of diskDoc(app).stages) for (const i of s.items) if (i.def.label === label) return { stage: s, item: i };
  return null;
};
const checkOf = (root, name) => findAll(root, (n) => n.tag === 'label' && has(n, 'check') && textOf(n).trim() === name).map((l) => findAll(l, (x) => x.tag === 'input')[0])[0];
const toasts = (app) => app.errorToasts();

async function openBuilder(mutate) {
  const app = await bootSignedIn();
  if (mutate) {
    const path = tplPathByName(app, TPL);
    const doc = app.mem.peek(path);
    mutate(doc);
    app.mem.put(path, JSON.stringify(doc));
  }
  await openTemplate(app, TPL);
  return app;
}
const firstItemOf = (doc, label) => { for (const s of doc.stages) for (const i of s.items) if (i.def.label === label) return i; return null; };

test('field cards show their performers as chips (positions or "כל חברי הגירסה"), the stage head shows the positions of its fields', async () => {
  const app = await openBuilder((doc) => { firstItemOf(doc, 'NOC עודכן').access.performers = ['qa', 'dba']; firstItemOf(doc, 'Smoke').access.performers = 'all'; });
  const chips = (label) => ofClass(fieldCard(app, label), 'chip').map(textOf);
  assert.ok(chips('NOC עודכן').indexOf('QA') !== -1 && chips('NOC עודכן').indexOf('DBA') !== -1, chips('NOC עודכן').join('|'));
  assert.ok(chips('Smoke').indexOf('כל חברי הגירסה') !== -1, chips('Smoke').join('|'));
  assert.strictEqual(chips('Smoke').indexOf('ללא מבצעים'), -1);
  const head = ofClass(stageCard(app, 'התקנה'), 'b-stage-head')[0];
  const headChips = ofClass(head, 'chip').map(textOf);
  assert.ok(headChips.indexOf('QA') !== -1 && headChips.indexOf('DBA') !== -1, headChips.join('|'));
  assert.strictEqual(ofClass(app.$('view'), 'is-invalid').length, 0, 'a default template has no invalid field');
});

test('a field with no performers is drawn invalid: danger chip "ללא מבצעים", is-invalid card and an invalid count in the stage head and the outline', async () => {
  const app = await openBuilder((doc) => { delete firstItemOf(doc, 'NOC עודכן').access; });
  const card = fieldCard(app, 'NOC עודכן');
  assert.ok(has(card, 'is-invalid'));
  assert.ok(ofClass(card, 'chip-danger').some((c) => textOf(c) === 'ללא מבצעים'));
  assert.ok(ofClass(stageCard(app, 'התקנה'), 'chip-danger').some((c) => /שדה אחד ללא מבצעים/.test(textOf(c))));
  assert.ok(ofClass(app.$('view'), 'b-outline-item').some((n) => has(n, 'is-invalid') && /1 ללא מבצעים/.test(textOf(n))));
});

test('blocked save (criterion 1): a template with a field without performers is not written; an error toast names it and the card is flagged', async () => {
  const app = await openBuilder((doc) => { delete firstItemOf(doc, 'NOC עודכן').access; });
  const before = app.mem.files.get(tplPathByName(app, TPL)).text;
  click(btn(fieldCard(app, 'Smoke'), 'הסתרה')); // any edit so the save bar appears
  await flush();
  click(btn(savebar(app), 'שמירה'));
  await flush();
  assert.strictEqual(app.mem.files.get(tplPathByName(app, TPL)).text, before, 'nothing written');
  assert.ok(toasts(app).some((t) => /אין מבצעים/.test(t) && /NOC עודכן/.test(t)), toasts(app).join('|'));
  assert.ok(has(fieldCard(app, 'NOC עודכן'), 'is-flagged'));
});

test('fixing the field in the inspector (positions) unblocks the save and writes access.performers', async () => {
  const app = await openBuilder((doc) => { delete firstItemOf(doc, 'NOC עודכן').access; });
  click(fieldCard(app, 'NOC עודכן'));
  let insp = inspector(app);
  assert.ok(!checkOf(insp, 'QA').checked);
  setChecked(checkOf(insp, 'QA'), true);
  await flush();
  assert.strictEqual(ofClass(app.$('view'), 'is-invalid').length, 0);
  click(btn(savebar(app), 'שמירה'));
  await flush();
  assert.deepStrictEqual(diskItem(app, 'NOC עודכן').item.access.performers, ['qa']);
  assert.deepStrictEqual(toasts(app), []);
});

const hideInstall = (doc) => { doc.stages.forEach((s) => { if (s.def.title === 'התקנה') s.items.forEach((i) => { i.def.hidden = true; }); }); };

test('a new field needs performers: "הוספה" shows a Hebrew error until positions or "כל חברי הגירסה" are chosen (first field of a stage: nothing copied)', async () => {
  const app = await openBuilder(hideInstall);
  click(btn(stageCard(app, 'התקנה'), '+ הוספת שדה'));
  await flush();
  pickType(app, 'טקסט');
  await flush();
  let insp = inspector(app);
  typeInto(inputs(rowByLabel(insp, 'שם השדה'))[0], 'הערת התקנה');
  click(btn(insp, 'הוספה'));
  assert.match(errors(insp), /יש לבחור מי מבצע את השדה/);
  setChecked(switchNamed(insp, 'כל חברי הגירסה'), true);
  click(btn(inspector(app), 'הוספה'));
  await flush();
  click(btn(savebar(app), 'שמירה'));
  await flush();
  assert.strictEqual(diskItem(app, 'הערת התקנה').item.access.performers, 'all');
});

test('approval: the kind seg ("אישור רגיל" / "אישור של כולם") is stored in config.approvalMode; "all" clears and disables "כל חברי הגירסה" (criterion 8a)', async () => {
  const app = await openBuilder();
  click(btn(stageCard(app, 'התקנה'), '+ הוספת שדה'));
  await flush();
  pickType(app, 'אישור');
  await flush();
  let insp = inspector(app);
  typeInto(inputs(rowByLabel(insp, 'שם השדה'))[0], 'אישור NOC');
  setChecked(switchNamed(insp, 'כל חברי הגירסה'), true);
  assert.ok(!switchNamed(inspector(app), 'כל חברי הגירסה').disabled, 'allowed for the ordinary approval');
  click(btn(rowByLabel(inspector(app), 'סוג האישור'), 'אישור של כולם'));
  insp = inspector(app);
  assert.strictEqual(switchNamed(insp, 'כל חברי הגירסה').disabled, true);
  assert.ok(!switchNamed(insp, 'כל חברי הגירסה').checked, 'switching to "all" dropped "כל חברי הגירסה"');
  click(btn(insp, 'הוספה'));
  assert.match(errors(insp), /יש לבחור מי מבצע/);
  setChecked(checkOf(insp, 'QA'), true);
  setChecked(checkOf(insp, 'DBA'), true);
  click(btn(insp, 'הוספה'));
  await flush();
  click(btn(savebar(app), 'שמירה'));
  await flush();
  const saved = diskItem(app, 'אישור NOC').item;
  assert.strictEqual(saved.def.config.approvalMode, 'all');
  assert.deepStrictEqual(saved.access.performers, ['qa', 'dba']);
  assert.ok(ofClass(fieldCard(app, 'אישור NOC'), 'chip').some((c) => textOf(c) === 'אישור של כולם'));
});

test('go/no-go cannot be given to "כל חברי הגירסה": the switch is disabled and positions are required', async () => {
  const app = await openBuilder(hideInstall);
  click(btn(stageCard(app, 'התקנה'), '+ הוספת שדה'));
  await flush();
  pickType(app, 'Go / No-Go');
  await flush();
  const insp = inspector(app);
  assert.strictEqual(switchNamed(insp, 'כל חברי הגירסה').disabled, true);
  typeInto(inputs(rowByLabel(insp, 'שם השדה'))[0], 'החלטת שחרור');
  click(btn(insp, 'הוספה'));
  assert.match(errors(insp), /יש לבחור מי מבצע/);
});

test('"not relevant" is off and disabled for a field counted per position (go/no-go, "all" approval) and never saved there', async () => {
  const NA = 'מותר לסמן "לא רלוונטי" (עם סיבה)';
  const app = await openBuilder();
  click(btn(stageCard(app, 'התקנה'), '+ הוספת שדה'));
  await flush();
  pickType(app, 'אישור');
  await flush();
  let insp = inspector(app);
  typeInto(inputs(rowByLabel(insp, 'שם השדה'))[0], 'אישור NA');
  assert.ok(!switchNamed(insp, NA).disabled, 'allowed for the ordinary approval');
  setChecked(switchNamed(insp, NA), true);
  click(btn(rowByLabel(inspector(app), 'סוג האישור'), 'אישור של כולם'));
  insp = inspector(app);
  assert.strictEqual(switchNamed(insp, NA).disabled, true);
  assert.ok(!switchNamed(insp, NA).checked);
  setChecked(checkOf(insp, 'QA'), true);
  click(btn(insp, 'הוספה'));
  await flush();
  click(btn(savebar(app), 'שמירה'));
  await flush();
  assert.strictEqual(diskItem(app, 'אישור NA').item.def.allowNA, false);
});

test('an invalid combination in stored data (go/no-go performed by "all") is shown invalid and blocks the save (8a)', async () => {
  const app = await openBuilder((doc) => {
    const g = doc.stages.reduce((found, s) => found || s.items.find((i) => i.def.type === 'gonogo'), null);
    if (g) g.access.performers = 'all';
    else { const it = firstItemOf(doc, 'NOC עודכן'); it.def.type = 'gonogo'; it.access.performers = 'all'; }
  });
  assert.ok(ofClass(app.$('view'), 'b-field').some((c) => has(c, 'is-invalid')));
  click(btn(fieldCard(app, 'Smoke'), 'הסתרה')); // any edit so the save bar appears
  await flush();
  click(btn(savebar(app), 'שמירה'));
  await flush();
  assert.ok(toasts(app).some((t) => /אין מבצעים/.test(t)));
});

test('stage inspector: no list of its own, only the read-only positions of its fields', async () => {
  const app = await openBuilder();
  click(btn(stageCard(app, 'התקנה'), 'עריכת שלב'));
  const head = ofClass(stageCard(app, 'התקנה'), 'b-stage-head')[0];
  click(head);
  await flush();
  const insp = inspector(app);
  assert.match(textOf(insp), /תפקידים בשלב/);
  assert.doesNotMatch(textOf(insp), /תפקידים אחראים/);
  assert.strictEqual(checkOf(insp, 'פיתוח'), undefined, 'no position checkboxes on a stage');
});

// QA 42: a new field starts with the performers of the previous visible value field of the same stage, with a blue note; still editable.
test('a new field copies the previous field\'s performers with a note, and they can be changed', async () => {
  const app = await openBuilder((doc) => { firstItemOf(doc, 'Smoke').access.performers = ['qa', 'dba']; });
  click(btn(stageCard(app, 'התקנה'), '+ הוספת שדה'));
  await flush();
  pickType(app, 'טקסט');
  await flush();
  let insp = inspector(app);
  assert.match(textOf(insp), /הועתק מהשדה הקודם "Smoke"/);
  assert.ok(checkOf(insp, 'QA').checked && checkOf(insp, 'DBA').checked);
  setChecked(checkOf(insp, 'DBA'), false);
  typeInto(inputs(rowByLabel(inspector(app), 'שם השדה'))[0], 'שדה חדש א');
  click(btn(inspector(app), 'הוספה'));
  await flush();
  click(btn(savebar(app), 'שמירה'));
  await flush();
  assert.deepStrictEqual(diskItem(app, 'שדה חדש א').item.access.performers, ['qa']);
  assert.ok(!('copiedFrom' in diskItem(app, 'שדה חדש א').item.def), 'the note marker is never saved');
});

test('a go/no-go after an "all" field copies nothing; a display-only new field copies nothing', async () => {
  const app = await openBuilder((doc) => { firstItemOf(doc, 'Smoke').access.performers = 'all'; });
  click(btn(stageCard(app, 'התקנה'), '+ הוספת שדה'));
  await flush();
  pickType(app, 'Go / No-Go');
  await flush();
  assert.doesNotMatch(textOf(inspector(app)), /הועתק מהשדה הקודם/);
});

test('a failed add without performers shows the message inline in the "מי מבצע" block, marks it, focuses its first control, keeps the entered values and clears the mark once fixed', async () => {
  const app = await openBuilder(hideInstall);
  click(btn(stageCard(app, 'התקנה'), '+ הוספת שדה'));
  await flush();
  pickType(app, 'טקסט');
  await flush();
  const insp = inspector(app);
  typeInto(inputs(rowByLabel(insp, 'שם השדה'))[0], 'הערת התקנה');
  click(btn(insp, 'הוספה'));
  const block = findAll(insp, (n) => has(n, 'b-performers'))[0];
  assert.ok(has(block, 'is-invalid'), 'the performers block is marked invalid');
  assert.match(textOf(findAll(block, (n) => has(n, 'b-performers-error'))[0]), /יש לבחור מי מבצע את השדה/);
  assert.ok(app.doc.focused && findAll(block, (n) => n === app.doc.focused).length === 1, 'focus moved into the performers block');
  assert.strictEqual(inputs(rowByLabel(inspector(app), 'שם השדה'))[0].value, 'הערת התקנה', 'the typed name is kept');
  assert.strictEqual(diskItem(app, 'הערת התקנה'), null);
  setChecked(switchNamed(insp, 'כל חברי הגירסה'), true);
  const after = findAll(inspector(app), (n) => has(n, 'b-performers'))[0];
  assert.ok(!has(after, 'is-invalid'), 'the mark clears once performers are chosen');
  assert.strictEqual(findAll(after, (n) => has(n, 'b-performers-error')).length, 0);
});
