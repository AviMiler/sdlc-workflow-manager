// UI tests for join requests and the approvers' queue (Layer B): viewing is open, a request is saved through accessRequest.submitRequest, the version manager / system owner / permissions.manage holder decides it from the top-bar queue.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { findAll, textOf, byText } = require('./helpers/fakeDom.js');
const H = require('./helpers/uiHarness.js');
const W = require('./helpers/permWorld.js');

const { bootAs, flush, click, typeInto } = H;
const NONE = 'usr_none0001';
const LEAD = 'usr_lead0001';
const BOSS = 'usr_boss0001';
const SYS = 'usr_sys00001';
const hashFor = (file) => '#/version?file=' + encodeURIComponent(file);
const perms = (app) => app.mem.peek('config/permissions.json');
const requests = (app) => Object.keys(perms(app).requests).map((id) => Object.assign({ id }, perms(app).requests[id]));
const viewTextOf = (app) => textOf(app.$('view'));
const badge = (app, n) => byText(app.$('topbar'), 'button', 'בקשות (' + n + ')');

/** Same folder, another browser: nothing is reseeded. */
const again = (app, userId, opts) => bootAs(userId, Object.assign({ fakeFs: app.mem }, opts || {}));

/** Boots as `userId` and saves a join request through the same path the join banner will use. */
async function requestAs(userId, w, file, scope, message) {
  const app = await bootAs(userId, { world: w });
  const doc = w.versions[file];
  const input = scope === 'product' ? { scopeType: 'product', scopeId: W.PRD_A, productId: W.PRD_A, message } : { scopeType: 'version', scopeId: doc.id, productId: doc.meta.productId.value, file, message };
  assert.strictEqual(await app.VT.ui.accessRequest.submitRequest(app.VT.ui.app.ctx, input), true);
  return app;
}

test('a non-member opening a version link just sees the version: viewing is open, there is no no-access screen', async () => {
  const w = W.world();
  const app = await bootAs(NONE, { world: w, hash: hashFor(w.files.a1) });
  const text = viewTextOf(app);
  assert.ok(text.indexOf('אין לך גישה') === -1);
  assert.ok(text.indexOf('4.0.0') !== -1 && text.indexOf('שם 4.0.0') !== -1, 'the version content is shown');
  assert.deepStrictEqual(app.errorToasts(), []);
});

test('a join request is saved as pending with the message, system and file', async () => {
  const w = W.world();
  const app = await requestAs(NONE, w, w.files.a1, 'version', 'אני צריך לבדוק');
  const list = requests(app);
  assert.strictEqual(list.length, 1);
  assert.deepStrictEqual({ userId: list[0].userId, scopeType: list[0].scopeType, scopeId: list[0].scopeId, productId: list[0].productId, file: list[0].file, message: list[0].message, status: list[0].status },
    { userId: NONE, scopeType: 'version', scopeId: w.docs.a1.id, productId: W.PRD_A, file: w.files.a1, message: 'אני צריך לבדוק', status: 'pending' });
  assert.deepStrictEqual(app.errorToasts(), []);
});

test('the version manager (and system owner) sees the count in the top bar and approves: the requester becomes a member of the version', async () => {
  const w = W.world();
  const req = await requestAs(NONE, w, w.files.a1, 'version', 'בבקשה');
  const lead = await again(req, LEAD);
  assert.ok(badge(lead, 1), 'the manager of the version is an approver');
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
  assert.strictEqual(back.VT.ui.app.ctx.access.isMember(back.mem.peek('versions/' + w.files.a1)), true, 'the requester is now a member');
});

test('a plain member (even holding members.manage elsewhere) and a lead of another system are not approvers of this version', async () => {
  const w = W.world();
  const req = await requestAs(NONE, w, w.files.b1, 'version', '');
  const lead = await again(req, LEAD);
  assert.strictEqual(byText(lead.$('topbar'), 'button', 'בקשות (1)'), undefined, 'LEAD owns system A, not B');
  const sys = await again(lead, SYS);
  assert.strictEqual(byText(sys.$('topbar'), 'button', 'בקשות (1)'), undefined);
});

test('approving a system request adds the membership of the system', async () => {
  const w = W.world();
  const req = await requestAs(NONE, w, w.files.a1, 'product', '');
  const lead = await again(req, LEAD);
  assert.ok(badge(lead, 1), 'the owner of system A decides a system request');
  click(badge(lead, 1));
  await flush();
  click(byText(lead.$('view'), 'button', 'אישור'));
  await flush();
  assert.strictEqual(perms(lead).memberships[W.PRD_A + ':' + NONE].hidden, false);
  assert.strictEqual(requests(lead)[0].status, 'approved');
});

test('rejecting records the decision and adds nobody', async () => {
  const w = W.world();
  const req = await requestAs(NONE, w, w.files.a1, 'version', '');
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

test('with nobody managing the version the request goes to the permissions.manage holders, and not to a lead of another system', async () => {
  const w = W.world();
  w.perms.roles.list.find((r) => r.id === 'boss').objects = ['permissions.manage', 'template.view'];
  const req = await requestAs(SYS, w, w.files.b1, 'version', '');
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
  const req = await requestAs(NONE, w, w.files.a1, 'version', '');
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

test('a version request whose file is gone cannot be approved', async () => {
  const w = W.world();
  const req = await requestAs(NONE, w, w.files.a1, 'version', '');
  const lead = await again(req, LEAD);
  await lead.mem.remove('versions/' + w.files.a1);
  const boss = await again(lead, BOSS);
  click(badge(boss, 1));
  await flush();
  click(byText(boss.$('view'), 'button', 'אישור'));
  await flush();
  assert.strictEqual(requests(boss)[0].status, 'pending');
  assert.ok(boss.errorToasts().length >= 1);
});

test('enforcement off: the version opens for everyone as before', async () => {
  const w = W.world({ enforcement: 'off' });
  const app = await bootAs(NONE, { world: w, hash: hashFor(w.files.a1) });
  assert.ok(viewTextOf(app).indexOf('אין לך גישה') === -1);
  assert.ok(viewTextOf(app).indexOf('4.0.0') !== -1);
});

test('an archived version opens read-only for anyone, member or not', async () => {
  const w = W.world();
  const old = W.makeVersion(W.PRD_A, '3.0.0', {}, { status: 'released' });
  w.archive = { ['2026/' + old.file]: old.doc };
  const hash = '#/version?file=' + encodeURIComponent('archive/2026/' + old.file) + '&archived=1';
  const app = await bootAs(NONE, { world: w, hash });
  assert.ok(viewTextOf(app).indexOf('3.0.0') !== -1);
  assert.ok(viewTextOf(app).indexOf('אין לך גישה') === -1);
});

test('a non-member sees the join banner on the version, requests to join, and then sees that the request waits; a member and a scope.all holder see no banner', async () => {
  const w = W.world();
  const app = await bootAs(NONE, { world: w, hash: hashFor(w.files.a1) });
  assert.ok(viewTextOf(app).indexOf('אינך חבר בגירסה הזו. אפשר לצפות ולייצא, אבל לא לערוך.') !== -1);
  click(byText(app.$('view'), 'button', 'בקשת הצטרפות'));
  await flush();
  const list = requests(app);
  assert.strictEqual(list.length, 1);
  assert.deepStrictEqual([list[0].userId, list[0].scopeType, list[0].file, list[0].status], [NONE, 'version', w.files.a1, 'pending']);
  assert.ok(viewTextOf(app).indexOf('בקשת ההצטרפות שלך ממתינה לאישור.') !== -1);
  assert.strictEqual(byText(app.$('view'), 'button', 'בקשת הצטרפות'), undefined, 'no second request while one waits');
  for (const id of [SYS, BOSS]) {
    const other = await bootAs(id, { world: W.world(), hash: hashFor(w.files.a1) });
    assert.ok(viewTextOf(other).indexOf('אינך חבר בגירסה הזו') === -1, id);
  }
});
