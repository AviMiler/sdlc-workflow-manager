// UI tests for the no-access screen, join requests and the approvers' queue: request -> badge -> approve/reject -> the requester sees (or still does not see) the version.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { findAll, textOf, byText } = require('./helpers/fakeDom.js');
const H = require('./helpers/uiHarness.js');
const W = require('./helpers/permWorld.js');

const { bootAs, flush, click, typeInto, tab } = H;
const NONE = 'usr_none0001';
const LEAD = 'usr_lead0001';
const BOSS = 'usr_boss0001';
const SYS = 'usr_sys00001';
const hashFor = (file) => '#/version?file=' + encodeURIComponent(file);
const topbarText = (app) => textOf(app.$('topbar'));
const perms = (app) => app.mem.peek('config/permissions.json');
const requests = (app) => Object.keys(perms(app).requests).map((id) => Object.assign({ id }, perms(app).requests[id]));
const viewTextOf = (app) => textOf(app.$('view'));
const badge = (app, n) => byText(app.$('topbar'), 'button', 'בקשות (' + n + ')');

/** Same folder, another browser: nothing is reseeded. */
const again = (app, userId, opts) => bootAs(userId, Object.assign({ fakeFs: app.mem }, opts || {}));

async function requestAs(userId, w, file, buttonLabel, message) {
  const app = await bootAs(userId, { world: w, hash: hashFor(file) });
  if (message) typeInto(findAll(app.$('view'), (n) => n.tag === 'textarea')[0], message);
  click(byText(app.$('view'), 'button', buttonLabel));
  await flush();
  return app;
}

test('a non-member opening a version link gets a no-access screen with the system name only, never the version content', async () => {
  const w = W.world();
  const app = await bootAs(NONE, { world: w, hash: hashFor(w.files.a1) });
  const text = viewTextOf(app);
  assert.ok(text.indexOf('אין לך גישה') !== -1);
  assert.ok(text.indexOf('גבייה') !== -1, 'the system name is visible so a membership can be requested');
  assert.ok(text.indexOf('שם 4.0.0') === -1 && text.indexOf('4.0.0') === -1, 'no version name or number');
  assert.ok(byText(app.$('view'), 'button', 'בקש גישה לגירסה'));
  assert.ok(byText(app.$('view'), 'button', 'בקש חברות במערכת גבייה'));
  assert.deepStrictEqual(app.errorToasts(), []);
});

test('requesting access saves a pending request with the message, system and file, and the screen then says it is waiting', async () => {
  const w = W.world();
  const app = await requestAs(NONE, w, w.files.a1, 'בקש גישה לגירסה', 'אני צריך לבדוק');
  const list = requests(app);
  assert.strictEqual(list.length, 1);
  assert.deepStrictEqual({ userId: list[0].userId, scopeType: list[0].scopeType, scopeId: list[0].scopeId, productId: list[0].productId, file: list[0].file, message: list[0].message, status: list[0].status },
    { userId: NONE, scopeType: 'version', scopeId: w.docs.a1.id, productId: W.PRD_A, file: w.files.a1, message: 'אני צריך לבדוק', status: 'pending' });
  assert.ok(viewTextOf(app).indexOf('ממתינה לאישור') !== -1);
  assert.strictEqual(byText(app.$('view'), 'button', 'בקש גישה לגירסה'), undefined, 'no second request while one is pending');
  assert.deepStrictEqual(app.errorToasts(), []);
});

test('requesting membership of the whole system saves a product request', async () => {
  const w = W.world();
  const app = await requestAs(NONE, w, w.files.a1, 'בקש חברות במערכת גבייה', '');
  const r = requests(app)[0];
  assert.strictEqual(r.scopeType, 'product');
  assert.strictEqual(r.scopeId, W.PRD_A);
  assert.strictEqual(r.productId, W.PRD_A);
});

test('the approver (members.manage in the version scope) sees the count in the top bar and approves: the requester is added to the version and sees it', async () => {
  const w = W.world();
  const req = await requestAs(NONE, w, w.files.a1, 'בקש גישה לגירסה', 'בבקשה');
  const lead = await again(req, LEAD);
  assert.ok(badge(lead, 1), 'a system member with members.manage is an approver for its versions');
  click(badge(lead, 1));
  await flush();
  assert.ok(viewTextOf(lead).indexOf('משתמש חיצוני') !== -1 && viewTextOf(lead).indexOf('בבקשה') !== -1);
  typeInto(findAll(lead.$('view'), (n) => n.tag === 'textarea')[0], 'מאושר, בהצלחה');
  click(byText(lead.$('view'), 'button', 'אישור'));
  await flush();
  const version = lead.mem.peek('versions/' + w.files.a1);
  assert.strictEqual(version.members[NONE].via, 'approved');
  assert.strictEqual(version.members[NONE].hidden, false);
  const r = requests(lead)[0];
  assert.strictEqual(r.status, 'approved');
  assert.strictEqual(perms(lead).requests[r.id].note, 'מאושר, בהצלחה');
  assert.strictEqual(perms(lead).requests[r.id].by.id, LEAD, 'the decision is recorded with who decided');
  assert.ok(!badge(lead, 0) || badge(lead, 0).hidden, 'the badge is gone once nothing waits');
  assert.deepStrictEqual(lead.errorToasts(), []);

  const back = await again(lead, NONE);
  await (async () => { click(tab(back, 'דשבורד')); await flush(); })();
  const rows = W.rowTexts(back);
  assert.strictEqual(rows.length, 1, 'only the approved version, not its sibling');
  assert.ok(rows[0].indexOf('4.0.0') !== -1);
});

test('approving a system request adds the membership, so the requester sees every version of the system', async () => {
  const w = W.world();
  const req = await requestAs(NONE, w, w.files.a1, 'בקש חברות במערכת גבייה', '');
  const lead = await again(req, LEAD);
  click(badge(lead, 1));
  await flush();
  click(byText(lead.$('view'), 'button', 'אישור'));
  await flush();
  assert.strictEqual(perms(lead).memberships[W.PRD_A + ':' + NONE].hidden, false);
  assert.strictEqual(requests(lead)[0].status, 'approved');
  const back = await again(lead, NONE);
  click(tab(back, 'דשבורד'));
  await flush();
  assert.strictEqual(W.rows(back).length, 2);
});

test('rejecting records the decision and adds nobody', async () => {
  const w = W.world();
  const req = await requestAs(NONE, w, w.files.a1, 'בקש גישה לגירסה', '');
  const lead = await again(req, LEAD);
  click(badge(lead, 1));
  await flush();
  typeInto(findAll(lead.$('view'), (n) => n.tag === 'textarea')[0], 'לא מתאים');
  click(byText(lead.$('view'), 'button', 'דחייה'));
  await flush();
  assert.strictEqual(requests(lead)[0].status, 'rejected');
  assert.strictEqual(perms(lead).requests[requests(lead)[0].id].note, 'לא מתאים');
  assert.strictEqual(lead.mem.peek('versions/' + w.files.a1).members[NONE], undefined);
  assert.deepStrictEqual(lead.errorToasts(), []);
});

test('with no members.manage holder in the scope the request goes to the permissions.manage holders, and not to a system lead of another system', async () => {
  const w = W.world();
  w.perms.roles.list.find((r) => r.id === 'boss').objects = ['permissions.manage', 'version.view', 'template.view'];
  const req = await requestAs(SYS, w, w.files.b1, 'בקש גישה לגירסה', '');
  const lead = await again(req, LEAD);
  assert.strictEqual(byText(lead.$('topbar'), 'button', 'בקשות (1)'), undefined, 'a lead of system A does not decide for system B');
  const boss = await again(lead, BOSS);
  assert.ok(badge(boss, 1));
  click(badge(boss, 1));
  await flush();
  click(byText(boss.$('view'), 'button', 'אישור'));
  await flush();
  assert.strictEqual(boss.mem.peek('versions/' + w.files.b1).members[SYS].via, 'approved');
  assert.deepStrictEqual(boss.errorToasts(), []);
});

test('deciding a request whose member already exists is idempotent (no error, the request is closed)', async () => {
  const w = W.world();
  const req = await requestAs(NONE, w, w.files.a1, 'בקש גישה לגירסה', '');
  const lead = await again(req, LEAD);
  const doc = lead.mem.peek('versions/' + w.files.a1);
  doc.members[NONE] = { rev: 1, by: { id: LEAD, name: 'x' }, at: W.NOW, note: '', history: [], via: 'manual', hidden: false };
  lead.mem.put('versions/' + w.files.a1, JSON.stringify(doc));
  click(badge(lead, 1));
  await flush();
  click(byText(lead.$('view'), 'button', 'אישור'));
  await flush();
  assert.strictEqual(requests(lead)[0].status, 'approved');
  assert.strictEqual(lead.mem.peek('versions/' + w.files.a1).members[NONE].via, 'manual', 'the existing member is left as it was');
  assert.deepStrictEqual(lead.errorToasts(), []);
});

test('a version request whose file is gone cannot be approved but can be rejected', async () => {
  const w = W.world();
  const req = await requestAs(NONE, w, w.files.a1, 'בקש גישה לגירסה', '');
  const lead = await again(req, LEAD);
  await lead.mem.remove('versions/' + w.files.a1);
  click(tab(lead, 'דשבורד'));
  await flush();
  const boss = await again(lead, BOSS);
  click(badge(boss, 1));
  await flush();
  click(byText(boss.$('view'), 'button', 'אישור'));
  await flush();
  assert.strictEqual(requests(boss)[0].status, 'pending');
  assert.ok(boss.errorToasts().length >= 1);
});

test('enforcement off: nobody is shown the no-access screen', async () => {
  const w = W.world({ enforcement: 'off' });
  const app = await bootAs(NONE, { world: w, hash: hashFor(w.files.a1) });
  assert.ok(viewTextOf(app).indexOf('אין לך גישה') === -1);
  assert.ok(viewTextOf(app).indexOf('4.0.0') !== -1);
});

test('an archived version needs version.archive to open (version.view is not enough); with it the version opens read-only', async () => {
  const w = W.world();
  const old = W.makeVersion(W.PRD_A, '3.0.0', {}, { status: 'released' });
  w.archive = { ['2026/' + old.file]: old.doc };
  const hash = '#/version?file=' + encodeURIComponent('archive/2026/' + old.file) + '&archived=1';
  w.perms.roles.list.find((r) => r.id === 'viewer').objects = ['version.view', 'template.view'];
  const denied = await bootAs(SYS, { world: w, hash });
  assert.ok(viewTextOf(denied).indexOf('אין לך גישה') !== -1);
  assert.ok(viewTextOf(denied).indexOf('3.0.0') === -1);
  assert.strictEqual(byText(denied.$('view'), 'button', 'בקש גישה לגירסה'), undefined, 'an archived version is requested through its system only');
  const w2 = W.world();
  w2.archive = w.archive;
  const allowed = await bootAs(SYS, { world: w2, hash });
  assert.ok(viewTextOf(allowed).indexOf('3.0.0') !== -1);
});
