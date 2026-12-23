// UI tests of the version "צוות" tab and the team-related parts of the version form (docs/VERSION_TEAM_DESIGN.md sections 4.2, 6, criteria 4, 5, 6, 9, 17): the team rows, assign / remove by a manager,
// lost positions, unused positions, damaged data warnings, the header badge, and the read-only line for a user who is neither on the team nor a manager.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { findAll, textOf, byText } = require('./helpers/fakeDom.js');
const H = require('./helpers/uiHarness.js');
const W = require('./helpers/permWorld.js');
const TEAM = require('../js/core/team.js');
const { el } = require('./helpers/permFixtures.js');

const { bootAs, flush, click, setSelect, selects, modalBtn, hasClass: has, ofClass } = H;
const LEAD = 'usr_lead0001'; // manager of A1 and owner of system A
const SYS = 'usr_sys00001'; // on the A1 team (position dev)
const NONE = 'usr_none0001'; // not on any team
const QA1 = 'usr_qa000001';
const hashFor = (file, tab) => '#/version?file=' + encodeURIComponent(file) + (tab ? '&tab=' + tab : '');

const world = (over) => {
  const w = W.world(Object.assign({ extraUsers: { [QA1]: { name: 'בודק', positions: ['qa'] }, usr_qa000002: { name: 'בודקת', positions: ['qa'] } } }, over || {}));
  Object.keys(w.versions).forEach((f) => { w.versions[f].rules.requireNoteOnOverride = false; });
  return w;
};
async function openTeam(userId, w, opts) {
  const app = await bootAs(userId, { world: w, hash: hashFor(w.files.a1, 'team') });
  app.w = w;
  void opts;
  return app;
}
const teamRow = (app, pos) => findAll(app.$('view'), (n) => has(n, 'team-row') && n.dataset.position === pos)[0];
const disk = (app, w) => app.mem.peek('versions/' + w.files.a1);
const save = async (app) => { click(byText(app.$('view'), 'button', 'שמירה')); await flush(); };

test('the tab opens from params.tab and shows a row per position of the version with its users; a position nobody is assigned to says how many fields are locked', async () => {
  const w = world();
  const app = await openTeam(LEAD, w);
  assert.ok(has(findAll(app.$('view'), (n) => n.tag === 'button' && /tab-btn/.test(n.className) && textOf(n) === 'צוות')[0], 'is-active'), 'the team tab is the selected one');
  const positions = TEAM.positionsOfDoc(w.docs.a1);
  assert.deepStrictEqual(findAll(app.$('view'), (n) => has(n, 'team-row')).map((r) => r.dataset.position).sort(), positions.slice().sort());
  assert.match(textOf(teamRow(app, 'dev')), /משתמש מערכת/, 'the team member of dev');
  const qa = textOf(teamRow(app, 'qa'));
  assert.ok(qa.indexOf('לא משובץ') !== -1 && /\d+ שדות נעולים|שדה אחד נעול/.test(qa), qa);
  assert.strictEqual(ofClass(app.$('view'), 'team-unused').length, 0);
});

test('a manager assigns a holder through "+" (only active holders of the position are offered); saving writes team:<position>:<user> {hidden:false} with the history of who and when', async () => {
  const w = world();
  const app = await openTeam(LEAD, w);
  const options = H.openCombo(teamRow(app, 'qa')).map(textOf);
  assert.strictEqual(options.length, 2, 'holders of qa only: ' + options);
  click(H.openCombo(teamRow(app, 'qa')).find((o) => /בודק/.test(textOf(o))));
  await flush();
  assert.match(textOf(teamRow(app, 'qa')), /בודק/);
  assert.strictEqual(textOf(teamRow(app, 'qa')).indexOf('לא משובץ'), -1, 'staffed now');
  await save(app);
  assert.deepStrictEqual(app.errorToasts(), []);
  const entry = disk(app, w).team['qa:' + QA1];
  assert.strictEqual(entry.hidden, false);
  assert.strictEqual(entry.by.id, LEAD);
  assert.ok(entry.at && entry.rev === 1);
});

test('"הסרה" hides the element (never deletes it); the user is gone from the row and the position is unstaffed again', async () => {
  const w = world();
  w.docs.a1.team['qa:' + QA1] = el({ hidden: false });
  const app = await openTeam(LEAD, w);
  assert.match(textOf(teamRow(app, 'qa')), /בודק/);
  click(findAll(teamRow(app, 'qa'), (n) => n.tag === 'button' && has(n, 'team-remove'))[0]);
  await flush();
  assert.strictEqual(textOf(teamRow(app, 'qa')).indexOf('בודק'), -1);
  assert.ok(textOf(teamRow(app, 'qa')).indexOf('לא משובץ') !== -1);
  await save(app);
  assert.strictEqual(disk(app, w).team['qa:' + QA1].hidden, true);
  assert.deepStrictEqual(app.errorToasts(), []);
});

test('a user who lost the position after being assigned stays on it with the visible warning "אינו מחזיק עוד בתפקיד"; a user assigned to a position no field uses is marked "לא בשימוש"', async () => {
  const w = world();
  w.docs.a1.team['qa:' + SYS] = el({ hidden: false }); // usr_sys holds only "tester"
  w.docs.a1.team['architect:' + QA1] = el({ hidden: false }); // no field of the version names this position
  const app = await openTeam(LEAD, w);
  assert.match(textOf(teamRow(app, 'qa')), /אינו מחזיק עוד בתפקיד/);
  assert.ok(teamRow(app, 'architect'), 'the assigned-but-unused position keeps a row');
  assert.match(textOf(teamRow(app, 'architect')), /לא בשימוש/);
  assert.strictEqual(findAll(teamRow(app, 'architect'), (n) => n.tag === 'button' && /team-add/.test(n.className)).length, 0, 'nobody is added to a position no field uses');
});

test('the team card opens with a summary line and the unstaffed positions come first; positions no field uses sit in their own group, removable but never assignable', async () => {
  const w = world();
  w.docs.a1.team['architect:' + QA1] = el({ hidden: false });
  const app = await openTeam(LEAD, w);
  const used = TEAM.positionsOfDoc(w.docs.a1);
  const idx = TEAM.teamIndex(w.docs.a1);
  const empty = used.filter((p) => !TEAM.usersAt(idx, p).length);
  assert.doesNotMatch(textOf(app.$('view')), /מתוך \d+ משובצים/, 'QA 47: no X-of-Y staffed counter');
  assert.strictEqual(ofClass(app.$('view'), 'team-summary-warn').length, 1, 'QA 47: one unstaffed message');
  assert.match(textOf(ofClass(app.$('view'), 'team-summary-warn')[0]), new RegExp(empty.length + ' תפקידים לא משובצים'));
  const rows = findAll(app.$('view'), (n) => has(n, 'team-row') && !has(n, 'is-unused')).map((r) => r.dataset.position);
  assert.deepStrictEqual(rows.slice(0, empty.length).sort(), empty.slice().sort());
  const group = ofClass(app.$('view'), 'team-unused-group')[0];
  assert.match(textOf(group), /תפקידים שאינם בשימוש/);
  assert.strictEqual(findAll(group, (n) => has(n, 'team-add')).length, 0);
  assert.strictEqual(findAll(group, (n) => has(n, 'team-remove')).length > 0, true);
});

test('only a manager of the version edits the team: another user sees it without "+", "הסרה" or the manager controls', async () => {
  const w = world();
  const app = await openTeam(SYS, w);
  assert.ok(teamRow(app, 'dev'));
  assert.strictEqual(findAll(app.$('view'), (n) => n.tag === 'button' && (/team-add/.test(n.className) || has(n, 'team-remove'))).length, 0);
  assert.strictEqual(byText(app.$('view'), 'button', 'הוספת מנהל'), undefined);
  assert.match(textOf(ofClass(app.$('view'), 'team-readonly-hint')[0]), /רק מנהלי הגירסה/);
});

test('managers: the section lists the owner of the system (read-only tag) and the managers; a manager adds and removes one through the same session', async () => {
  const w = world();
  const app = await openTeam(LEAD, w);
  assert.ok(textOf(app.$('view')).indexOf('אחראי מערכת') !== -1);
  click(byText(app.$('view'), 'button', 'הוספת מנהל'));
  await flush();
  H.pickUser(app.$('modal-root'), QA1);
  click(modalBtn(app, 'הוספה'));
  await flush();
  await save(app);
  assert.strictEqual(disk(app, w).managers[QA1].hidden, false);
  assert.deepStrictEqual(app.errorToasts(), []);
});

test('damaged data is shown first: a team that is not an object, malformed keys, and fields without performers', async () => {
  const w = world();
  w.docs.a1.team = 'oops';
  const app = await openTeam(LEAD, w);
  assert.ok(findAll(app.$('view'), (n) => has(n, 'team-damaged') && /פגומה/.test(textOf(n))).length === 1);
  const w2 = world();
  w2.docs.a1.team['not a key'] = el({ hidden: false });
  delete w2.docs.a1.stages[1].items.find((i) => i.def.label === 'Branch').access;
  const app2 = await openTeam(LEAD, w2);
  assert.match(textOf(ofClass(app2.$('view'), 'team-damaged')[0]), /not a key/);
  assert.match(textOf(ofClass(app2.$('view'), 'team-no-performers')[0]), /Branch/);
});

test('the team tab shows how many positions are unstaffed (badge and accessible name); no badge when every position has someone', async () => {
  const w = world();
  const app = await bootAs(LEAD, { world: w, hash: hashFor(w.files.a1) });
  const n = TEAM.unstaffedPositions(w.docs.a1).length;
  assert.ok(n > 1);
  const badge = (a) => ofClass(a.$('view'), 'tab-badge')[0];
  assert.strictEqual(badge(app).attrs['data-count'], String(n));
  assert.ok(!badge(app).hidden);
  assert.strictEqual(badge(app).parent.attrs['aria-label'], 'צוות, ' + n + ' תפקידים לא משובצים');
  const w2 = world();
  TEAM.positionsOfDoc(w2.docs.a1).forEach((p) => { w2.docs.a1.team[p + ':' + SYS] = el({ hidden: false }); });
  const full = await bootAs(LEAD, { world: w2, hash: hashFor(w2.files.a1) });
  assert.strictEqual(ofClass(full.$('view'), 'tab-badge')[0].hidden, true);
  assert.strictEqual(ofClass(full.$('view'), 'tab-badge')[0].parent.attrs['aria-label'], undefined);
});

test('criterion 17: a user who is neither on the team nor a manager sees a read-only line with the managers instead of a join request; fields are closed; viewing stays open', async () => {
  const w = world();
  const app = await bootAs(NONE, { world: w, hash: hashFor(w.files.a1) });
  const line = ofClass(app.$('view'), 'team-not-member')[0];
  assert.ok(line);
  assert.match(textOf(line), /אינך משובץ בגירסה זו\. המנהלים:/);
  assert.match(textOf(line), /ראש צוות/, 'the managers are named');
  assert.strictEqual(byText(app.$('view'), 'button', 'בקשת הצטרפות'), undefined, 'no join request any more');
  assert.strictEqual(findAll(app.$('view'), (n) => n.tag === 'fieldset' && n.className === 'field-editor').length, 0, 'a non-member sees the fields as data');
  const member = await bootAs(SYS, { world: w, fakeFs: H.createDataFolder(), hash: hashFor(w.files.a1) });
  assert.strictEqual(ofClass(member.$('view'), 'team-not-member').length, 0, 'a team member sees no such line');
  const manager = await bootAs(LEAD, { world: w, fakeFs: H.createDataFolder(), hash: hashFor(w.files.a1) });
  assert.strictEqual(ofClass(manager.$('view'), 'team-not-member').length, 0, 'a manager sees no such line');
});

test('a manager who assigns themself to a position unlocks its fields only after the assignment is saved (the UI judges the saved team, as the store does)', async () => {
  const w = world({ extraUsers: { [LEAD]: { name: 'ראש צוות', positions: ['release_manager', 'qa'] } } });
  w.docs.a1.stages[1].items.find((i) => i.def.label === 'Branch').access = el({ performers: ['qa'] });
  const app = await bootAs(LEAD, { world: w, hash: hashFor(w.files.a1, 'team') });
  const branch = () => findAll(app.$('view'), (n) => /(^| )field-row( |$)/.test(n.className) && textOf(n).indexOf('Branch') !== -1)[0];
  const editor = () => findAll(branch(), (n) => n.tag === 'fieldset' && n.className === 'field-editor')[0];
  assert.ok(!editor(), 'qa is unstaffed: locked for everyone, a manager included');
  assert.match(textOf(ofClass(branch(), 'field-waiting')[0]), /ממתין לשיבוץ: QA/);
  click(byText(teamRow(app, 'qa'), 'button', 'שבצו אותי'));
  await flush();
  assert.ok(!editor(), 'still locked: the assignment is not saved yet');
  await save(app);
  assert.deepStrictEqual(app.errorToasts(), []);
  assert.ok(editor(), 'saved: the field opens for the new team member');
});

test('viewing stays open: a user outside the team still sees the version content (no no-access screen), with enforcement off everyone does, and an archived version opens read-only for anyone', async () => {
  const w = world();
  const app = await bootAs(NONE, { world: w, hash: hashFor(w.files.a1) });
  const text = textOf(app.$('view'));
  assert.ok(text.indexOf('אין לך גישה') === -1);
  assert.ok(text.indexOf('4.0.0') !== -1 && text.indexOf('שם 4.0.0') !== -1, 'the version content is shown');
  assert.deepStrictEqual(app.errorToasts(), []);
  const off = world({ enforcement: 'off' });
  const open = await bootAs(NONE, { world: off, hash: hashFor(off.files.a1) });
  assert.ok(textOf(open.$('view')).indexOf('4.0.0') !== -1);
  assert.strictEqual(ofClass(open.$('view'), 'team-not-member').length, 0, 'nothing is enforced');
  const arch = world();
  const old = W.makeVersion(W.PRD_A, '3.0.0', {}, { status: 'released' });
  arch.archive = { ['2026/' + old.file]: old.doc };
  const archived = await bootAs(NONE, { world: arch, hash: '#/version?file=' + encodeURIComponent('archive/2026/' + old.file) + '&archived=1' });
  assert.ok(textOf(archived.$('view')).indexOf('3.0.0') !== -1);
  assert.strictEqual(ofClass(archived.$('view'), 'team-not-member').length, 0, 'an archived version shows no team notice');
});

test('QA 36: the role row has a searchable multi-select; several holders can be added in a row (the combo is refocused), already-assigned ones are not offered, and nothing is auto-assigned', async () => {
  const w = world();
  const app = await openTeam(LEAD, w);
  assert.strictEqual(textOf(teamRow(app, 'qa')).indexOf('בודק'), -1, 'no auto-assignment of a single holder');
  const pick = (re) => click(H.openCombo(teamRow(app, 'qa')).find((o) => re.test(textOf(o))));
  const first = H.openCombo(teamRow(app, 'qa')).map(textOf);
  pick(new RegExp(first[0]));
  await flush();
  assert.strictEqual(app.doc.focused, H.comboOf(teamRow(app, 'qa')) || null, 'the redrawn combo has the focus, ready for the next pick');
  assert.deepStrictEqual(H.openCombo(teamRow(app, 'qa')).map(textOf), first.slice(1), 'the assigned user is no longer offered');
  pick(new RegExp(first[1]));
  await flush();
  assert.ok(first.every((name) => textOf(teamRow(app, 'qa')).indexOf(name) !== -1), 'both are on the position');
  await save(app);
  assert.deepStrictEqual(app.errorToasts(), []);
  assert.strictEqual(Object.keys(disk(app, w).team).filter((k) => /^qa:/.test(k) && !disk(app, w).team[k].hidden).length, 2);
});

test('QA 36: "שבצו אותי" shows only for a holder of the position who is not on it', async () => {
  const w = world({ extraUsers: { [LEAD]: { name: 'ראש צוות', positions: ['release_manager', 'qa'] } } });
  const app = await openTeam(LEAD, w);
  assert.ok(byText(teamRow(app, 'qa'), 'button', 'שבצו אותי'));
  assert.strictEqual(findAll(teamRow(app, 'dev'), (n) => n.tag === 'button' && textOf(n) === 'שבצו אותי').length, 0, 'not a holder of dev');
  click(byText(teamRow(app, 'qa'), 'button', 'שבצו אותי'));
  await flush();
  assert.strictEqual(findAll(teamRow(app, 'qa'), (n) => n.tag === 'button' && textOf(n) === 'שבצו אותי').length, 0, 'already on it');
});

test('removed assignments and managers are listed under "הוסרו": "שחזור" brings one back, "מחיקה" deletes the record; only a manager of the version sees them', async () => {
  const w = world();
  w.docs.a1.team['qa:' + QA1] = el({ hidden: true });
  w.docs.a1.team['qa:' + SYS] = el({ hidden: true }); // does not hold qa: only deletion is offered
  w.docs.a1.managers = Object.assign({}, w.docs.a1.managers, { [QA1]: el({ hidden: true }) });
  const outsider = await openTeam(SYS, w);
  assert.strictEqual(ofClass(outsider.$('view'), 'removed-list').length, 0);
  const app = await openTeam(LEAD, w);
  const items = (inClass) => ofClass(ofClass(app.$('view'), inClass)[0], 'removed-item');
  const button = (item, label) => findAll(item, (n) => n.tag === 'button' && textOf(n) === label)[0];
  const stale = items('team-roles').find((i) => textOf(i).indexOf('בודק') === -1);
  assert.strictEqual(button(stale, 'שחזור'), undefined);
  click(button(stale, 'מחיקה'));
  await flush();
  click(modalBtn(app, 'מחיקה'));
  await flush();
  click(button(items('team-roles')[0], 'שחזור'));
  await flush();
  assert.match(textOf(teamRow(app, 'qa')), /בודק/);
  click(button(items('team-managers')[0], 'שחזור'));
  await flush();
  await save(app);
  assert.deepStrictEqual(app.errorToasts(), []);
  assert.strictEqual(disk(app, w).team['qa:' + QA1].hidden, false);
  assert.strictEqual(disk(app, w).team['qa:' + SYS], undefined);
  assert.strictEqual(disk(app, w).managers[QA1].hidden, false);
});

test('a removed manager can be deleted for good from the "הוסרו" list', async () => {
  const w = world();
  w.docs.a1.managers = Object.assign({}, w.docs.a1.managers, { [QA1]: el({ hidden: true }) });
  const app = await openTeam(LEAD, w);
  click(findAll(ofClass(app.$('view'), 'team-managers')[0], (n) => n.tag === 'button' && n.attrs['aria-label'] === 'מחיקה לצמיתות: בודק')[0]);
  await flush();
  click(modalBtn(app, 'מחיקה'));
  await flush();
  await save(app);
  assert.deepStrictEqual(app.errorToasts(), []);
  assert.strictEqual(disk(app, w).managers[QA1], undefined);
});

test('active chips and manager rows carry only "×"; a removed one (also one never saved) is listed under "הוסרו" with "מחיקה"', async () => {
  const w = world();
  w.docs.a1.team['qa:' + QA1] = el({ hidden: false });
  w.docs.a1.managers = Object.assign({}, w.docs.a1.managers, { [QA1]: el({ hidden: false }) });
  const app = await openTeam(LEAD, w);
  const deletes = (cls) => ofClass(ofClass(app.$('view'), cls)[0], 'removed-item').length;
  const eraseIn = (n) => findAll(n, (x) => x.tag === 'button' && textOf(x) === 'מחיקה');
  assert.strictEqual(eraseIn(app.$('view')).length, 0, 'nothing is removed yet, so no "מחיקה" anywhere on the tab');
  click(findAll(teamRow(app, 'qa'), (n) => n.tag === 'button' && has(n, 'team-remove'))[0]);
  click(findAll(ofClass(app.$('view'), 'team-managers')[0], (n) => n.tag === 'button' && n.attrs['aria-label'] === 'הסרת בודק מהמנהלים')[0]);
  click(H.openCombo(teamRow(app, 'qa')).find((o) => textOf(o).indexOf('בודקת') !== -1));
  await flush();
  click(findAll(teamRow(app, 'qa'), (n) => n.tag === 'button' && has(n, 'team-remove'))[0]);
  await flush();
  assert.strictEqual(deletes('team-roles'), 2, 'the saved and the never saved assignment');
  assert.strictEqual(deletes('team-managers'), 1);
  for (const cls of ['team-roles', 'team-roles', 'team-managers']) {
    click(eraseIn(ofClass(app.$('view'), cls)[0])[0]);
    await flush();
    click(modalBtn(app, 'מחיקה'));
    await flush();
  }
  await save(app);
  assert.deepStrictEqual(app.errorToasts(), []);
  assert.strictEqual(Object.keys(disk(app, w).team).filter((k) => k.indexOf('qa:') === 0).length, 0);
  assert.strictEqual(disk(app, w).managers[QA1], undefined);
});
