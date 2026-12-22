// Tests of the version page redesign (F3): one stage at a time (all stages in the DOM, the others hidden), the stage hash parameter, pager, drafts across stage switches, pipeline badges for edits in other stages,
// the floating save bar (count, discard), the "עריכת פרטים" drawer, the "לשיבוץ" link, the team table and the tour revealer.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { findAll, textOf, byText } = require('./helpers/fakeDom.js');
const H = require('./helpers/uiHarness.js');
const W = require('./helpers/permWorld.js');
const E = require('../js/core/elements.js');
const { makeVersionDoc, DANA, T0, T1 } = require('./helpers/fixtures.js');

const { flush, click, typeInto, setSelect, hasClass: has, ofClass, rowByLabel, modalBtn } = H;
const VFILE = 'ver_stages.json';
const A = 'stg_aaaaaaaa';
const B = 'stg_bbbbbbbb';

/** Signs in, writes the fixture version (tweaked by `edit`) and opens it with `params`; timers are collected so a refresh can be fired by hand. */
async function openVersion(edit, params) {
  const app = await H.bootSignedIn();
  app.timers = [];
  app.win.setTimeout = (fn, ms) => { app.timers.push({ fn, ms }); return app.timers.length; };
  const ctx = app.VT.ui.app.ctx;
  const track = ctx.trackSession;
  ctx.trackSession = (s) => { app.session = s; return track(s); };
  const doc = makeVersionDoc();
  if (edit) edit(doc);
  app.mem.put('versions/' + VFILE, JSON.stringify(doc));
  await ctx.nav('version', Object.assign({ file: VFILE }, params || {}));
  await flush();
  return app;
}
const panels = (app) => findAll(app.$('view'), (n) => n.tag === 'section' && has(n, 'stage'));
const visiblePanel = (app) => panels(app).filter((p) => !p.hidden).map((p) => p.attrs['data-stage-id'] || p.dataset.stageId);
const steps = (app) => ofClass(app.$('view'), 'pipe-step');
const rowOf = (app, label) => ofClass(app.$('view'), 'field-row').find((n) => textOf(n).indexOf(label) !== -1);
const textIn = (row) => H.inputs(row).find((n) => n.attrs.type === 'text');
const savebar = (app) => ofClass(app.$('view'), 'savebar').pop(); // the page's bar is the last; the structure editor has its own (before it) once it has been drawn
const formRow = (root, label) => findAll(root, (n) => has(n, 'form-row') && n.children[0] && textOf(n.children[0]).trim() === label)[0];
const refresh = async (app) => { await app.timers.filter((t) => t.ms === 30000).pop().fn(); await flush(); };
const finishStageA = (doc) => {
  const set = (i, data) => { doc.stages[0].items[i].value = E.applyChange(doc.stages[0].items[i].value, { data }, DANA, T1); };
  set(0, { done: true });
  set(1, { text: 'main' });
  set(2, { decision: 'approved' });
};

test('the stage shown is the current one: the second stage once the first is complete', async () => {
  const app = await openVersion(finishStageA);
  assert.deepStrictEqual(visiblePanel(app), [B]);
  assert.strictEqual(steps(app)[1].attrs['aria-current'], 'step');
  assert.strictEqual(steps(app)[0].attrs['aria-current'], undefined);
});

test('every stage is in the page (print shows them all), only the current one is not hidden', async () => {
  const app = await openVersion();
  assert.strictEqual(panels(app).length, 2);
  assert.deepStrictEqual(panels(app).map((p) => !!p.hidden), [false, true]);
  assert.strictEqual(findAll(app.$('view'), (n) => n.tag === 'section' && (n.attrs['data-stage-id'] || (n.dataset && n.dataset.stageId))).filter((n) => !has(n, 'stage') && !has(n, 'b-stage')).length, 0, 'every data-stage-id panel (the structure editor\'s b-stage cards aside) carries the stage class (print.css un-hides .stage)');
  assert.ok(findAll(panels(app)[1], (n) => n.tag === 'input' || n.tag === 'textarea').length > 0, 'the hidden stage has its editors');
});

test('a valid stage parameter opens that stage; an unknown or hidden one falls back to the current stage', async () => {
  const app = await openVersion(null, { stage: B });
  assert.deepStrictEqual(visiblePanel(app), [B]);
  assert.match(app.win.location.hash, /stage=stg_bbbbbbbb/);
  const bad = await openVersion(null, { stage: 'stg_zzzzzzzz' });
  assert.deepStrictEqual(visiblePanel(bad), [A]);
  const hiddenStage = await openVersion((doc) => { doc.stages[1].def = E.applyChange(doc.stages[1].def, { hidden: true }, DANA, T1); }, { stage: B });
  assert.deepStrictEqual(visiblePanel(hiddenStage), [A]);
  assert.strictEqual(panels(hiddenStage).length, 1, 'a hidden stage is not built');
});

test('opening a version writes no stage to the hash; picking one does, and the tab is written too', async () => {
  const app = await openVersion();
  assert.strictEqual(app.win.location.hash, '#/version?file=' + VFILE);
  click(steps(app)[1]);
  assert.strictEqual(app.win.location.hash, '#/version?file=' + VFILE + '&stage=' + B);
  click(byText(app.$('view'), 'button', 'צוות'));
  assert.strictEqual(app.win.location.hash, '#/version?file=' + VFILE + '&tab=team&stage=' + B);
  click(byText(app.$('view'), 'button', 'טופס'));
  assert.strictEqual(app.win.location.hash, '#/version?file=' + VFILE + '&stage=' + B);
});

test('the pager links go to the neighbouring stages (previous and next), none past the ends', async () => {
  const app = await openVersion();
  const pager = (i) => ofClass(panels(app)[i], 'stage-pager')[0];
  assert.strictEqual(ofClass(pager(0), 'stage-prev').length, 0);
  assert.strictEqual(textOf(ofClass(pager(0), 'stage-next')[0]), 'שחרור ←');
  click(ofClass(pager(0), 'stage-next')[0]);
  assert.deepStrictEqual(visiblePanel(app), [B]);
  assert.strictEqual(ofClass(pager(1), 'stage-next').length, 0);
  assert.strictEqual(textOf(ofClass(pager(1), 'stage-prev')[0]), '→ פיתוח');
  click(ofClass(pager(1), 'stage-prev')[0]);
  assert.deepStrictEqual(visiblePanel(app), [A]);
});

test('a draft typed in one stage survives a switch to another stage and back, in the same input, and saves', async () => {
  const app = await openVersion();
  const input = textIn(rowOf(app, 'Branch'));
  typeInto(input, 'release/4.2');
  click(steps(app)[1]);
  click(steps(app)[0]);
  assert.strictEqual(textIn(rowOf(app, 'Branch')), input, 'the editor was not rebuilt');
  assert.strictEqual(input.value, 'release/4.2');
  click(byText(savebar(app), 'button', 'שמירה'));
  await flush();
  assert.strictEqual(app.mem.peek('versions/' + VFILE).stages[0].items[1].value.data.text, 'release/4.2');
  assert.deepStrictEqual(app.errorToasts(), []);
});

test('an edit in a stage that is not shown puts a dirty badge on its pipeline step; a background change puts a stale one, and the stage shown stays after the refresh', async () => {
  const app = await openVersion();
  typeInto(textIn(rowOf(app, 'Branch')), 'mine');
  click(steps(app)[1]);
  const badge = ofClass(steps(app)[0], 'pipe-badge')[0];
  assert.ok(!badge.hidden && has(badge, 'is-dirty'));
  assert.match(badge.attrs['aria-label'], /שדה אחד שונה ולא נשמר/);
  assert.ok(ofClass(steps(app)[1], 'pipe-badge')[0].hidden, 'nothing was edited in the stage shown');
  const disk = app.mem.peek('versions/' + VFILE);
  disk.stages[0].items[1].value = E.applyChange(disk.stages[0].items[1].value, { data: { text: 'theirs' } }, DANA, '2026-11-30T10:00:00.000Z');
  app.mem.put('versions/' + VFILE, JSON.stringify(disk));
  await refresh(app);
  assert.deepStrictEqual(visiblePanel(app), [B], 'the refresh redrew but kept the stage');
  const stale = ofClass(steps(app)[0], 'pipe-badge')[0];
  assert.ok(has(stale, 'is-stale'));
  assert.match(stale.attrs['aria-label'], /ברקע/);
  click(steps(app)[0]);
  assert.ok(!ofClass(rowOf(app, 'Branch'), 'stale-note')[0].hidden, 'the field row says it changed in the background');
  assert.strictEqual(textIn(rowOf(app, 'Branch')).value, 'mine', 'the draft is kept');
});

test('the save bar counts the changes (one per field and meta key) and "ביטול" asks first, then drops them all', async () => {
  const app = await openVersion();
  assert.ok(savebar(app).hidden);
  typeInto(textIn(rowOf(app, 'Branch')), 'x');
  assert.strictEqual(textOf(ofClass(savebar(app), 'savebar-text')[0]), 'שינוי אחד שלא נשמר');
  typeInto(H.inputs(formRow(app.$('view'), 'שם'))[0], 'שם חדש');
  assert.strictEqual(textOf(ofClass(savebar(app), 'savebar-text')[0]), '2 שינויים שלא נשמרו');
  assert.ok(!savebar(app).hidden);
  click(byText(savebar(app), 'button', 'ביטול'));
  await flush();
  click(modalBtn(app, 'חזרה'));
  await flush();
  assert.strictEqual(app.session.isDirty(), true, 'declined: nothing dropped');
  click(byText(savebar(app), 'button', 'ביטול'));
  await flush();
  click(modalBtn(app, 'ביטול השינויים'));
  await flush();
  assert.strictEqual(app.session.isDirty(), false);
  assert.strictEqual(textIn(rowOf(app, 'Branch')).value, '');
  assert.ok(savebar(app).hidden);
});

test('the save button of the bar is the Ctrl+S target (data-shortcut="save")', async () => {
  const app = await openVersion();
  assert.strictEqual(byText(savebar(app), 'button', 'שמירה').attrs['data-shortcut'], 'save');
});

test('the details drawer holds every meta field (the status is in the "⋯" menu); it opens from "עריכת פרטים", closes with its button, Esc and the scrim, and an edit there marks the page dirty', async () => {
  const app = await openVersion();
  const wrap = ofClass(app.$('view'), 'vh-drawer-wrap')[0];
  assert.ok(wrap.hidden);
  ['שם', 'מספר גירסה', 'מערכת', 'תאריך שחרור מתוכנן', 'קישור Jira / Epic', 'תגיות', 'הערות'].forEach((label) => assert.ok(formRow(wrap, label), label));
  click(byText(app.$('view'), 'button', 'עריכת פרטים'));
  assert.ok(!wrap.hidden);
  typeInto(H.inputs(formRow(wrap, 'שם'))[0], 'שם חדש');
  assert.ok(has(formRow(wrap, 'שם'), 'dirty'));
  assert.strictEqual(textOf(ofClass(savebar(app), 'savebar-text')[0]), 'שינוי אחד שלא נשמר');
  assert.ok(!ofClass(ofClass(app.$('view'), 'vh')[0], 'dirty-dot')[0].hidden, 'the button shows that the details have unsaved changes');
  click(byText(wrap, 'button', 'סגירה'));
  assert.ok(wrap.hidden);
  click(byText(app.$('view'), 'button', 'עריכת פרטים'));
  (app.doc.listeners.keydown || []).forEach((fn) => fn({ key: 'Escape' }));
  assert.ok(wrap.hidden, 'Esc closes it');
  click(byText(app.$('view'), 'button', 'עריכת פרטים'));
  click(ofClass(wrap, 'drawer-scrim')[0]);
  assert.ok(wrap.hidden, 'the scrim closes it');
});

test('the details drawer stays open across a redraw (a refresh), and the release gate still blocks "released" from the "⋯" menu', async () => {
  const app = await openVersion((doc) => { doc.rules = E.applyChange(doc.rules, { releaseGate: 'enforce', requireNoteOnOverride: false }, DANA, T1); });
  click(byText(app.$('view'), 'button', 'עריכת פרטים'));
  const disk = app.mem.peek('versions/' + VFILE);
  disk.meta.notes.value = 'שונה';
  disk.meta.notes.rev = 7;
  app.mem.put('versions/' + VFILE, JSON.stringify(disk));
  await refresh(app);
  assert.ok(!ofClass(app.$('view'), 'vh-drawer-wrap')[0].hidden, 'still open after the redraw');
  H.pickMenu(app.$('view'), 'פעולות נוספות', 'שחרור');
  await flush();
  assert.match(textOf(app.$('modal-root')), /Code Review/);
  click(modalBtn(app, 'סגירה'));
  await flush();
  assert.strictEqual(app.session.working.meta.status.value, 'development');
});

test('the header shows the key facts: how far the release is, status, tags and notes, and a breadcrumb back to the dashboard', async () => {
  const app = await openVersion((doc) => { doc.meta.notes.value = 'הערה חשובה'; doc.meta.jiraLink.value = 'https://jira.example/PAY-1'; });
  const facts = textOf(ofClass(app.$('view'), 'vh-meta')[0]);
  assert.match(facts, /20\/12\/2026 · /);
  assert.match(facts, /פיתוח/);
  assert.match(facts, /הערה חשובה/);
  const jira = findAll(app.$('view'), (n) => n.tag === 'a' && has(n, 'vh-link'))[0];
  assert.strictEqual(jira.attrs.href, 'https://jira.example/PAY-1');
  click(findAll(app.$('view'), (n) => has(n, 'crumb-link'))[0]);
  await flush();
  assert.strictEqual(app.win.location.hash, '#/dashboard');
});

test('lifecycle actions (QA 39): hold, resume and cancel are edits of meta.status from the "⋯" menu; the header shows the stage, not a manual status', async () => {
  const app = await openVersion();
  const facts = () => textOf(ofClass(app.$('view'), 'vh-meta')[0]);
  assert.doesNotMatch(facts(), /סטטוס/);
  assert.match(facts(), /שלב/);
  assert.strictEqual(app.VT.ui.router.hasUnsaved(), false);
  H.pickMenu(app.$('view'), 'פעולות נוספות', 'השהיה');
  await flush();
  assert.strictEqual(app.session.working.meta.status.value, 'on_hold');
  assert.match(facts(), /מושהה/);
  click(H.btnNamed(app.$('view'), 'פעולות נוספות'));
  assert.ok(H.menuItem(app.$('view'), 'חידוש'), 'a version on hold offers resume');
  assert.ok(!H.menuItem(app.$('view'), 'השהיה'));
  click(H.menuItem(app.$('view'), 'חידוש'));
  await flush();
  assert.strictEqual(app.session.working.meta.status.value, app.VT.compute.ACTIVE_VALUE);
  H.pickMenu(app.$('view'), 'פעולות נוספות', 'ביטול גירסה');
  await flush();
  click(modalBtn(app, 'ביטול גירסה'));
  await flush();
  assert.strictEqual(app.session.working.meta.status.value, 'cancelled');
});

test('the tour revealer shows a stage, a tab or the drawer that hides a target, and the target is found afterwards', async () => {
  const app = await openVersion();
  const tour = app.VT.ui.tour;
  const tag = (node, name) => node.setAttribute('data-tour', name);
  tag(findAll(panels(app)[1], (n) => n.tag === 'input' || n.tag === 'textarea')[0], 'second-stage-input');
  assert.deepStrictEqual(visiblePanel(app), [A]);
  const hit = tour.findTarget('second-stage-input');
  assert.ok(hit, 'found');
  assert.deepStrictEqual(visiblePanel(app), [B], 'the stage was shown');
  tag(H.inputs(formRow(ofClass(app.$('view'), 'vh-drawer-wrap')[0], 'שם'))[0], 'drawer-name');
  assert.ok(tour.findTarget('drawer-name'));
  assert.ok(!ofClass(app.$('view'), 'vh-drawer-wrap')[0].hidden, 'the drawer was opened');
  tag(ofClass(app.$('view'), 'team-roles')[0], 'team-card');
  tour.findTarget('team-card'); // the page is redrawn for the tab, so the anchor made by hand is gone; a real anchor is built again and found by the next poll
  assert.ok(has(byText(app.$('view'), 'button', 'צוות'), 'is-active'), 'the team tab was opened');
});

test('after the view is left the tour has no revealer any more (a hidden target is just not found)', async () => {
  const app = await openVersion();
  findAll(panels(app)[1], (n) => n.tag === 'input')[0].setAttribute('data-tour', 'gone');
  await app.VT.ui.app.ctx.nav('dashboard');
  await flush();
  assert.strictEqual(app.VT.ui.tour.findTarget('gone'), null);
});

// ---------- field rows, locked state and the team table (permissions on) ----------

const LEAD = 'usr_lead0001'; // manager of A1
const SYS = 'usr_sys00001'; // on the A1 team (position dev)
const hashFor = (file, tab) => '#/version?file=' + encodeURIComponent(file) + (tab ? '&tab=' + tab : '');
const permWorld = () => { const w = W.world({}); Object.keys(w.versions).forEach((f) => { w.versions[f].rules.requireNoteOnOverride = false; }); return w; };

test('a field that waits for staffing shows a lock mark and "לשיבוץ" to a team manager only; the link opens the team tab', async () => {
  const w = permWorld();
  const manager = await H.bootAs(LEAD, { world: w, hash: hashFor(w.files.a1) });
  const lockedRow = (app) => ofClass(app.$('view'), 'field-row').find((r) => has(r, 'is-locked'));
  assert.ok(lockedRow(manager), 'an unstaffed position locks its fields');
  assert.ok(has(ofClass(lockedRow(manager), 'field-mark')[0], 'mark-locked'));
  const link = ofClass(lockedRow(manager), 'field-staff')[0];
  assert.strictEqual(textOf(link), 'לשיבוץ');
  click(link);
  assert.ok(has(byText(manager.$('view'), 'button', 'צוות'), 'is-active'));
  const w2 = permWorld();
  const member = await H.bootAs(SYS, { world: w2, hash: hashFor(w2.files.a1) });
  assert.ok(lockedRow(member));
  assert.strictEqual(ofClass(member.$('view'), 'field-staff').length, 0, 'a member who may not manage the team gets no link');
  assert.match(textOf(ofClass(lockedRow(member), 'field-waiting')[0]), /ממתין לשיבוץ/);
});

test('the team table lists the positions with their field counts; an unstaffed one offers "+ שיבוץ (חובה)" and says how many fields are locked', async () => {
  const w = permWorld();
  const app = await H.bootAs(LEAD, { world: w, hash: hashFor(w.files.a1, 'team') });
  const rows = ofClass(app.$('view'), 'team-row');
  assert.ok(rows.length > 1);
  const unstaffed = rows.find((r) => has(r, 'is-unstaffed'));
  const combo = H.comboOf(unstaffed);
  assert.ok(combo ? combo.attrs.placeholder === '+ שיבוץ (חובה)' : /אין משתמשים בתפקיד זה/.test(textOf(unstaffed)), 'the add combo, or a note when nobody holds the position');
  assert.match(textOf(ofClass(unstaffed, 'team-fields')[0]), /^לא משובץ · (שדה אחד נעול|\d+ שדות נעולים)$/);
  const staffed = rows.find((r) => !has(r, 'is-unstaffed') && ofClass(r, 'team-remove').length);
  assert.match(textOf(ofClass(staffed, 'team-fields')[0]), /^(שדה אחד|\d+ שדות)$/);
  assert.strictEqual(ofClass(app.$('view'), 'team-managers').length, 1);
});

// QA 18: the drawer's dimmed backdrop covers the floating "שמור", so the drawer has its own footer buttons
// The fixture's meta was written by another user, so a save asks for an overwrite note first; the helper answers it.
const diskName = (app) => app.mem.peek('versions/' + VFILE).meta.name.value;
async function answerNote(app) {
  await flush();
  const area = findAll(app.$('modal-root'), (n) => n.tag === 'textarea')[0];
  assert.ok(area, 'the overwrite-note dialog is open');
  typeInto(area, 'עדכון');
  click(modalBtn(app, 'שמירה'));
  await flush();
}
// the document listener is installed once per process (first booted app), so the handler is called directly on this app's document
const keyS = (app) => app.VT.ui.shortcuts.onKeydown({ ctrlKey: true, key: 's', code: 'KeyS', preventDefault() {} }, app.doc, app.VT.ui.toast);
const shownTargets = (app) => findAll(app.$('view'), (n) => n.attrs && n.attrs['data-shortcut'] === 'save' && (() => { for (let x = n; x; x = x.parentNode || x.parent) if (x.hidden) return false; return true; })());

test('the details drawer footer has "שמור" and "סגירה", and the hint pointing at the outside button is gone', async () => {
  const app = await openVersion();
  const wrap = ofClass(app.$('view'), 'vh-drawer-wrap')[0];
  const foot = ofClass(wrap, 'vh-drawer-foot')[0];
  assert.ok(byText(foot, 'button', 'שמירה') && byText(foot, 'button', 'סגירה'));
  assert.strictEqual(ofClass(wrap, 'vh-drawer-hint').length, 0);
  assert.ok(textOf(wrap).indexOf('בתחתית המסך') === -1);
  assert.strictEqual(byText(foot, 'button', 'שמירה').disabled, true, 'nothing to save yet');
});

test('the drawer\'s "שמור" saves the pending edit through the same save as the floating bar', async () => {
  const app = await openVersion();
  const wrap = ofClass(app.$('view'), 'vh-drawer-wrap')[0];
  click(byText(app.$('view'), 'button', 'עריכת פרטים'));
  typeInto(H.inputs(formRow(wrap, 'שם'))[0], 'שם מהמגירה');
  const btn = byText(ofClass(wrap, 'vh-drawer-foot')[0], 'button', 'שמירה');
  assert.strictEqual(btn.disabled, false);
  click(btn);
  await answerNote(app);
  assert.strictEqual(diskName(app), 'שם מהמגירה');
  assert.strictEqual(byText(ofClass(app.$('view'), 'vh-drawer-foot')[0], 'button', 'שמירה').disabled, true, 'saved: nothing pending');
});

test('Ctrl+S saves exactly once with the drawer closed and with it open (one visible data-shortcut button, none in the drawer)', async () => {
  for (const withDrawer of [false, true]) {
    const app = await openVersion();
    const wrap = ofClass(app.$('view'), 'vh-drawer-wrap')[0];
    if (withDrawer) click(byText(app.$('view'), 'button', 'עריכת פרטים'));
    typeInto(H.inputs(formRow(wrap, 'שם'))[0], 'ctrl-s ' + withDrawer);
    assert.strictEqual(shownTargets(app).length, 1, 'one visible Ctrl+S target');
    assert.strictEqual(findAll(wrap, (n) => n.attrs && n.attrs['data-shortcut'] !== undefined).length, 0, 'none inside the drawer');
    const before = app.mem.writeCount;
    assert.strictEqual(keyS(app), 'saved');
    await answerNote(app);
    assert.strictEqual(diskName(app), 'ctrl-s ' + withDrawer);
    assert.strictEqual(app.mem.writeCount - before, 1, 'one write');
  }
});

test('long header notes are cut on screen and also rendered whole for print', async () => {
  const long = 'מילה '.repeat(60).trim();
  const app = await openVersion((doc) => { doc.meta.notes.value = long; });
  assert.strictEqual(textOf(ofClass(app.$('view'), 'vh-notes-short')[0]), long.slice(0, 90) + '…');
  assert.strictEqual(textOf(ofClass(app.$('view'), 'vh-notes-full')[0]), long);
});
