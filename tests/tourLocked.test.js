// Tests of the tour's "locked target" bubble (SPEC 5.11): a target inside a locked stage or field is not shown; the tour explains why and offers a button to the next step instead of staying stuck.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { findAll, textOf, byText } = require('./helpers/fakeDom.js');
const H = require('./helpers/uiHarness.js');
const W = require('./helpers/permWorld.js');

const { flush, click, hasClass: has, ofClass } = H;
const LEAD = 'usr_lead0001'; // manager of A1: A1 has an unstaffed position, so some fields are locked
const permWorld = () => { const w = W.world({}); Object.keys(w.versions).forEach((f) => { w.versions[f].rules.requireNoteOnOverride = false; }); return w; };
const openA1 = async () => { const w = permWorld(); return H.bootAs(LEAD, { world: w, hash: '#/version?file=' + encodeURIComponent(w.files.a1) }); };
const sections = (app) => findAll(app.$('view'), (n) => n.tag === 'section' && has(n, 'stage'));
const popText = (app) => textOf(app.$('tour-root'));
const lockedStep = (target) => ({ view: 'version', target, title: 'שלב בהדרכה', text: 'הסבר' });
const next = { title: 'הצעד הבא', text: 'ממשיכים' };

test('a target in a locked, hidden field: a bubble says the field is locked and why, with a skip button; the skip goes to the next step', async () => {
  const app = await openA1();
  const row = ofClass(app.$('view'), 'field-row').find((r) => has(r, 'is-locked'));
  assert.ok(row, 'the fixture has a locked field');
  row.setAttribute('data-tour', 'locked-row');
  const panel = sections(app).find((p) => findAll(p, (n) => n === row).length);
  panel.hidden = true; // the revealer would normally show this stage
  await app.VT.ui.tour.start(app.VT.ui.app.ctx, [lockedStep('locked-row'), next]);
  await flush();
  assert.match(popText(app), /השדה נעול/);
  assert.match(popText(app), /ממתין לשיבוץ/, 'the reason is given');
  assert.strictEqual(panel.hidden, true, 'nothing was revealed');
  assert.strictEqual(app.VT.ui.tour.current().index, 0);
  await app.VT.ui.tour.tick(); // a poll does not skip it by itself
  assert.strictEqual(app.VT.ui.tour.current().index, 0, 'not skipped silently');
  click(byText(app.$('tour-root'), 'button', 'דלג לצעד הבא'));
  await flush();
  assert.strictEqual(app.VT.ui.tour.current().index, 1);
  assert.match(popText(app), /הצעד הבא/);
});

test('a target in a locked, hidden stage: a bubble says the stage is locked with the dependency text', async () => {
  const app = await openA1();
  const panel = sections(app)[1];
  panel.setAttribute('data-tour', 'locked-stage');
  panel.hidden = true;
  panel.className = 'stage is-locked';
  const note = ofClass(panel, 'stage-note')[0];
  note.textContent = 'נעול עד להשלמת השלב "פיתוח"';
  note.hidden = false;
  await app.VT.ui.tour.start(app.VT.ui.app.ctx, [lockedStep('locked-stage'), next]);
  await flush();
  assert.match(popText(app), /השלב נעול/);
  assert.match(popText(app), /נעול עד להשלמת השלב "פיתוח"/);
  click(byText(app.$('tour-root'), 'button', 'דלג לצעד הבא'));
  await flush();
  assert.strictEqual(app.VT.ui.tour.current().index, 1);
});

test('on the last step the skip button ends the tour; an unlocked hidden target is still revealed, not explained as locked', async () => {
  const app = await openA1();
  const panel = sections(app)[1];
  panel.setAttribute('data-tour', 'plain-stage');
  panel.hidden = true;
  const ended = [];
  await app.VT.ui.tour.start(app.VT.ui.app.ctx, [lockedStep('plain-stage')], { onEnd: (how) => ended.push(how) });
  await flush();
  assert.ok(!/נעול/.test(popText(app)), 'no locked bubble');
  assert.strictEqual(panel.hidden, false, 'revealed');
  panel.hidden = true;
  panel.className = 'stage is-locked';
  app.VT.ui.tour.stop('closed');
  await app.VT.ui.tour.start(app.VT.ui.app.ctx, [lockedStep('plain-stage')], { onEnd: (how) => ended.push(how) });
  await flush();
  click(byText(app.$('tour-root'), 'button', 'סיום ההדרכה'));
  await flush();
  assert.strictEqual(app.VT.ui.tour.isActive(), false);
  assert.deepStrictEqual(ended, ['closed', 'finished']);
});
