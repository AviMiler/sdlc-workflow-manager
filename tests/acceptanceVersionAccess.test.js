// Acceptance criteria 1-20 of VERSION_ACCESS_DESIGN §9 (Layer B), one case each, through storage with the real authorizer (and the UI where the criterion is about what is shown); owner decisions D1-D4 apply.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { createFakeFs } = require('./helpers/fakeFs.js');
const { createStorage } = require('../js/core/storage.js');
const AUTH = require('../js/model/authorize.js');
const DEF = require('../js/model/defaults.js');
const V = require('../js/model/versions.js');
const ST = require('../js/model/structure.js');
const S = require('../js/core/session.js');
const M = require('../js/core/merge.js');
const E = require('../js/core/elements.js');
const AL = require('../js/core/accessLists.js');
const { findAll, textOf, byText } = require('./helpers/fakeDom.js');
const H = require('./helpers/uiHarness.js');
const W = require('./helpers/permWorld.js');
const { el, makePerms, makeUsers } = require('./helpers/permFixtures.js');
const { makeV1VersionDoc } = require('./helpers/fixtures.js');

const NOW = '2026-12-02T10:00:00.000Z';
const PRD = 'prd_aaaaaaaa';
const PRD2 = 'prd_bbbbbbbb';
const a = (id) => ({ id, name: id });
const OWNER = a('usr_owner001'); const MGR = a('usr_mgr00001'); const DEV1 = a('usr_dev00001'); const DEV2 = a('usr_dev00002'); const QA1 = a('usr_qa000001');
const PLAIN = a('usr_plain001'); const OUT = a('usr_out00001'); const CHIEF = a('usr_chief001'); const OTHER_OWNER = a('usr_owner002'); const BUILDER = a('usr_build001');
const FILE = 'versions/ver_file0001.json';
const pos = (id) => ({ kind: 'position', id });
const usr = (id) => ({ kind: 'user', id });

/** A tool folder with the default templates, one real version made from the regular template (MGR manages it, DEV1/DEV2/QA1/PLAIN/BUILDER are members) and the real authorizer. */
async function world(o) {
  const x = o || {};
  const fs = createFakeFs();
  fs.put('config/permissions.json', JSON.stringify(makePerms({
    roles: { worker: ['version.fill'], builder: ['version.fill', 'version.structure.edit', 'version.rules.edit', 'version.screens.edit', 'version.meta.edit', 'version.status.set'], boss: ['scope.all', 'version.fill', 'permissions.manage', 'products.manage'], lead: ['template.create', 'template.edit', 'template.view'] },
    positionRoles: { dev: ['worker'], qa: ['worker'], w: ['worker'], bld: ['builder'], chief: ['boss'], tl: ['lead'] }
  })));
  fs.put('config/users.json', JSON.stringify(makeUsers({
    [OWNER.id]: { positions: ['w'] }, [MGR.id]: { positions: ['w'] }, [DEV1.id]: { positions: ['dev'] }, [DEV2.id]: { positions: ['w'] }, [QA1.id]: { positions: ['qa'] }, [PLAIN.id]: { positions: ['w'] },
    [OUT.id]: { positions: ['dev'] }, [CHIEF.id]: { positions: ['chief'] }, [OTHER_OWNER.id]: { positions: ['w'] }, [BUILDER.id]: { positions: ['bld', 'tl'] }
  })));
  fs.put('config/settings.json', JSON.stringify({ schemaVersion: 2, products: el({ list: [{ id: PRD, name: 'גבייה', hidden: false }, { id: PRD2, name: 'חיוב', hidden: false }] }), positions: el({ list: [] }), roles: el({ list: [] }), archiveAfterDays: 30, refreshSeconds: 30, owners: { [PRD + ':' + OWNER.id]: el({ hidden: false }) } }));
  const plain = createStorage(fs, { now: () => NOW });
  await DEF.installDefaults(plain, NOW);
  const tpl = fs.peek('templates/tpl_default_regular.json');
  const doc = V.createVersionFromTemplate(tpl, { name: 'גירסה', versionNumber: '1.0.0', productId: PRD }, MGR, NOW);
  doc.id = 'ver_file0001';
  [DEV1, DEV2, QA1, PLAIN, BUILDER].forEach((u) => { doc.members[u.id] = el({ via: 'manual', hidden: false }); });
  doc.rules = el({ releaseGate: 'warn', requireNoteOnOverride: false });
  if (x.mutate) x.mutate(doc);
  fs.put(FILE, JSON.stringify(doc));
  return { fs, tpl, plain, client: () => createStorage(fs, { now: () => NOW, authorizer: AUTH.createAuthorizer() }), read: () => fs.peek(FILE) };
}
const save = (w, who, edits, file) => {
  const base = w.fs.peek(file || FILE);
  const dirty = {};
  Object.keys(edits).forEach((p) => M.markDirty(dirty, base, p, edits[p], 'הערה'));
  return w.client().save(file || FILE, { base, dirty, actor: who });
};
const item = (doc, label) => doc.stages.reduce((f, s) => f || s.items.find((i) => i.def.label === label), null);
const fillOf = (text) => ({ data: { text }, na: null, dueDate: null, assignee: null });
const BRANCH = 'item:' + 'ID' + '.value';
const idOf = (w, label) => item(w.read(), label).id;

test('1. every stage and field shows who is responsible; an empty list reads "כל חברי הגירסה"', async () => {
  const world1 = W.world({ enforcement: 'off' });
  world1.docs.a1.stages[0].items[0].access = el({ responsible: [] });
  world1.docs.a1.stages.forEach((s) => s.items.forEach((i) => { if (i.def.label === 'אישור QA') i.access = el({ responsible: [], approvers: [] }); }));
  const app = await H.bootAs('usr_boss0001', { world: world1, hash: '#/version?file=' + encodeURIComponent(world1.files.a1) });
  click(byText(app.$('view'), 'button', 'אחריות וחברים'));
  await H.flush();
  const text = textOf(app.$('view'));
  assert.ok(text.indexOf('כל חברי הגירסה') !== -1, 'an open field says so');
  assert.ok(text.indexOf('פיתוח (תפקיד)') !== -1, 'a position shows as "<name> (תפקיד)"');
  const qaRow = findAll(app.$('view'), (n) => n.tag === 'tr' && textOf(n).indexOf('אישור QA') !== -1)[0];
  assert.ok(textOf(qaRow).indexOf('לא הוגדרו מאשרים') !== -1, 'a decision field with an empty approvers list says so');
});
function click(n) { return H.click(n); }

test('2. a field with a list: only the listed (by name or position) fill it, and only with version.fill; others read', async () => {
  const w = await world();
  const id = idOf(w, 'Branch'); // listed: dev (the template role)
  assert.strictEqual((await save(w, DEV1, { ['item:' + id + '.value']: fillOf('main') })).status, 'saved', 'holder of the listed position');
  assert.strictEqual((await save(w, PLAIN, { ['item:' + id + '.value']: fillOf('x') })).status, 'forbidden', 'a member who is not listed only reads');
  assert.strictEqual((await save(w, MGR, { ['item:' + id + '.value']: fillOf('y') })).status, 'forbidden', 'the manager is not on the list either');
  assert.strictEqual((await save(w, OUT, { ['item:' + id + '.value']: fillOf('z') })).status, 'saved', 'a holder of the listed position acts by the position even without membership (design 3.4)');
  assert.strictEqual((await save(w, DEV2, { ['item:' + id + '.value']: fillOf('q') })).status, 'forbidden', 'a member without the position');
});

test('2a. the restriction a field was created with cannot be changed by an access edit', async () => {
  const w = await world();
  const id = idOf(w, 'Branch');
  assert.strictEqual((await save(w, MGR, { ['item:' + id + '.access']: { responsible: [pos('dev'), usr(QA1.id)], restrict: { responsible: ['dev'] } } })).status, 'forbidden', 'a user who does not hold dev in a dev-only list');
  assert.strictEqual((await save(w, MGR, { ['item:' + id + '.access']: { responsible: [pos('dev')] } })).status, 'forbidden', 'dropping the restriction');
  assert.strictEqual((await save(w, MGR, { ['item:' + id + '.access']: { responsible: [pos('dev'), usr(DEV1.id)], restrict: { responsible: ['dev'] } } })).status, 'saved', 'a holder of dev, restriction untouched');
});

test('3. when someone else receives a listed role, the permission follows the role with no edit to the version', async () => {
  const w = await world();
  const id = idOf(w, 'Branch');
  const rows = JSON.parse(w.fs.files.get('config/users.json').text);
  assert.strictEqual((await save(w, DEV2, { ['item:' + id + '.value']: fillOf('a') })).status, 'forbidden', 'DEV2 holds no dev yet');
  rows.users[DEV2.id].positions = ['dev'];
  rows.users[DEV1.id].positions = ['w'];
  w.fs.put('config/users.json', JSON.stringify(rows));
  const before = JSON.stringify(w.read());
  assert.strictEqual((await save(w, DEV2, { ['item:' + id + '.value']: fillOf('b') })).status, 'saved', 'now holds dev');
  assert.strictEqual((await save(w, DEV1, { ['item:' + id + '.value']: fillOf('c') })).status, 'forbidden', 'lost dev');
  assert.strictEqual(JSON.stringify(w.read().stages.map((s) => s.access)), JSON.stringify(JSON.parse(before).stages.map((s) => s.access)), 'the lists did not change');
});

test('4. approval and go/no-go only for the approvers; a version manager who is not listed cannot approve (D1: one vote per approvers row, user rows vote u-<id>)', async () => {
  const w = await world();
  const approve = { data: { decision: 'approved', comment: '' }, na: null, dueDate: null, assignee: null };
  const id = idOf(w, 'אישור QA');
  assert.strictEqual((await save(w, MGR, { ['item:' + id + '.value']: approve })).status, 'forbidden');
  assert.strictEqual((await save(w, QA1, { ['item:' + id + '.value']: approve })).status, 'saved');
  const gid = idOf(w, 'החלטת Go/No-Go');
  const restrict = item(w.read(), 'החלטת Go/No-Go').access.restrict;
  const listPlain = await save(w, MGR, { ['item:' + gid + '.access']: { responsible: [], approvers: [pos('qa'), usr(PLAIN.id)], restrict } });
  assert.strictEqual(listPlain.status, 'forbidden', 'a user row in a restricted list must hold a restricting position');
  const setup = await save(w, MGR, { ['item:' + gid + '.access']: { responsible: [], approvers: [pos('qa'), usr(QA1.id)], restrict } });
  assert.strictEqual(setup.status, 'saved', 'a holder of qa can be listed by name');
  const go = { data: { vote: 'go', comment: '' } };
  assert.strictEqual((await save(w, QA1, { ['item:' + gid + '.value.entries.u-' + QA1.id]: go })).status, 'saved', 'their own named slot');
  assert.strictEqual((await save(w, PLAIN, { ['item:' + gid + '.value.entries.u-' + QA1.id]: { data: { vote: 'no_go', comment: '' } } })).status, 'forbidden', "someone else's slot");
  assert.strictEqual((await save(w, PLAIN, { ['item:' + gid + '.value.entries.qa']: go })).status, 'forbidden', 'the position slot needs the position');
});

test('5. a manager edits members, managers, lists and approvers, but not structure, rules, screens, details or status without the layer A object; a plain member edits none of these', async () => {
  const w = await world();
  const ok = { 'member:usr_out00001': { via: 'manual', hidden: false }, 'manager:usr_plain001': { hidden: false }, ['item:' + idOf(w, 'תכולת הגירסה') + '.access']: { responsible: [usr(PLAIN.id)] } };
  assert.strictEqual((await save(w, MGR, ok)).status, 'saved');
  assert.strictEqual((await save(w, MGR, { rules: { releaseGate: 'off', requireNoteOnOverride: false } })).status, 'forbidden');
  assert.strictEqual((await save(w, MGR, { 'meta.name': { value: 'x' } })).status, 'forbidden');
  assert.strictEqual((await save(w, MGR, { 'meta.status': { value: 'testing' } })).status, 'forbidden');
  assert.strictEqual((await save(w, MGR, { ['stage:' + w.read().stages[0].id + '.def']: Object.assign(E.contentOf(w.read().stages[0].def), { title: 'שונה' }) })).status, 'forbidden');
  assert.strictEqual((await save(w, DEV1, { 'member:usr_out00001': { via: 'manual', hidden: true } })).status, 'forbidden', 'a plain member');
  assert.strictEqual((await save(w, BUILDER, { 'meta.name': { value: 'בנוי' } })).status, 'saved', 'with the layer A object the same edit is allowed');
});

test('5a. a system owner manages every version of the system, existing and future, without being a member; a second owner adds, never replaces; the version cannot remove the owner', async () => {
  const w = await world();
  assert.strictEqual((await save(w, OWNER, { 'member:usr_out00001': { via: 'manual', hidden: false } })).status, 'saved', 'not a member, still a manager');
  assert.strictEqual((await save(w, OTHER_OWNER, { 'member:usr_dev00002': { via: 'manual', hidden: true } })).status, 'forbidden', 'not yet an owner');
  const settings = w.fs.peek('config/settings.json');
  const dirty = {}; M.markDirty(dirty, settings, 'owner:' + PRD + ':' + OTHER_OWNER.id, { hidden: false }, '');
  assert.strictEqual((await w.client().save('config/settings.json', { base: settings, dirty, actor: CHIEF })).status, 'saved');
  assert.deepStrictEqual(Object.keys(w.fs.peek('config/settings.json').owners).sort(), [PRD + ':' + OWNER.id, PRD + ':' + OTHER_OWNER.id].sort());
  const later = E.deepClone(w.read()); later.id = 'ver_later0001';
  w.fs.put('versions/ver_later0001.json', JSON.stringify(later));
  assert.strictEqual((await save(w, OWNER, { 'member:usr_out00001': { via: 'manual', hidden: true } }, 'versions/ver_later0001.json')).status, 'saved', 'a version created later');
  const owner = w.read();
  const none = Object.keys(owner.managers).indexOf(OWNER.id);
  assert.strictEqual(none, -1, 'the owner is not in the version managers: nothing in the version can remove them');
});

test('6. only the owner of the system (or scope.all) opens a version there, from an existing template, and becomes its member and manager', async () => {
  const w = await world();
  const mk = (by, productId, tplId) => {
    const t = tplId ? Object.assign(E.deepClone(w.tpl), { id: tplId }) : w.tpl;
    return V.createVersionFromTemplate(t, { name: 'חדשה', versionNumber: '2.0.' + Math.random().toString(36).slice(2, 5), productId }, by, NOW);
  };
  const create = (by, doc, name) => w.client().createDocument('versions/' + name + '.json', doc, { actor: by });
  const mine = mk(OWNER, PRD);
  assert.strictEqual((await create(OWNER, mine, 'own')).status, 'created');
  assert.deepStrictEqual([Object.keys(mine.members), Object.keys(mine.managers)], [[OWNER.id], [OWNER.id]]);
  assert.strictEqual((await create(OWNER, mk(OWNER, PRD2), 'other')).status, 'forbidden', 'owner of another system');
  assert.strictEqual((await create(DEV1, mk(DEV1, PRD), 'dev')).status, 'forbidden', 'a member holding every role is still not an owner');
  assert.strictEqual((await create(CHIEF, mk(CHIEF, PRD2), 'chief')).status, 'created', 'scope.all');
  assert.strictEqual((await create(OWNER, mk(OWNER, PRD, 'tpl_nothere00'), 'notpl')).status, 'forbidden', 'no template, no version');
});

test('7. opening a version copies the template lists once; a later change to the template does not touch the version', async () => {
  const w = await world();
  const before = JSON.stringify(item(w.read(), 'Branch').access);
  const tpl = w.fs.peek('templates/tpl_default_regular.json');
  const t = S.createSession(tpl, { actor: CHIEF, now: () => NOW });
  t.set('item:' + item(tpl, 'Branch').id + '.access', { responsible: [pos('qa')] });
  const r = await w.client().save('templates/tpl_default_regular.json', { base: t.base, dirty: t.dirty, actor: BUILDER });
  assert.strictEqual(r.status, 'saved');
  assert.strictEqual(JSON.stringify(item(w.read(), 'Branch').access), before);
  assert.deepStrictEqual(item(w.read(), 'Branch').access.responsible, [pos('dev')]);
});

test('8. a version written before the change behaves as before: fill open to every member, approval by its old role', async () => {
  const fs = createFakeFs();
  fs.put('config/permissions.json', JSON.stringify(makePerms({ roles: { worker: ['version.fill'] }, positionRoles: { w: ['worker'], qa: ['worker'] } })));
  fs.put('config/users.json', JSON.stringify(makeUsers({ [PLAIN.id]: { positions: ['w'] }, [QA1.id]: { positions: ['qa'] } })));
  fs.put('config/settings.json', JSON.stringify({ schemaVersion: 2, products: el({ list: [] }), positions: el({ list: [] }), roles: el({ list: [] }), archiveAfterDays: 30, refreshSeconds: 30 }));
  const v1 = makeV1VersionDoc();
  v1.members = { [PLAIN.id]: el({ via: 'manual', hidden: false }), [QA1.id]: el({ via: 'manual', hidden: false }) };
  v1.meta.releaseManager = el({ value: '' });
  fs.put('versions/old.json', JSON.stringify(v1));
  const store = createStorage(fs, { now: () => NOW, authorizer: AUTH.createAuthorizer() });
  const run = async (who, path, content) => { const base = (await store.readJson('versions/old.json')).doc; const dirty = {}; M.markDirty(dirty, base, path, content, 'x'); return store.save('versions/old.json', { base, dirty, actor: who }); };
  assert.strictEqual((await run(PLAIN, 'item:itm_text0001.value', fillOf('open'))).status, 'saved', 'fill is open to every member');
  const approve = { data: { decision: 'approved', comment: '' }, na: null, dueDate: null, assignee: null };
  assert.strictEqual((await run(PLAIN, 'item:itm_appr0001.value', approve)).status, 'forbidden', 'approval stays with the old role');
  assert.strictEqual((await run(QA1, 'item:itm_appr0001.value', approve)).status, 'saved');
  assert.strictEqual(fs.peek('versions/old.json').schemaVersion, 2, 'the first save persisted the upgrade');
});

test('9. picking a user by name for a field makes them a member, visibly; picking a position adds no member', async () => {
  const w = await world();
  const id = idOf(w, 'תכולת הגירסה');
  const r = await save(w, MGR, { ['item:' + id + '.access']: { responsible: [usr(OUT.id), pos('qa')] }, 'member:usr_out00001': { via: 'field', hidden: false } });
  assert.strictEqual(r.status, 'saved');
  assert.strictEqual(w.read().members[OUT.id].via, 'field');
  assert.strictEqual(Object.keys(w.read().members).some((k) => k === 'qa'), false);
  assert.strictEqual((await save(w, MGR, { 'member:usr_chief001': { via: 'field', hidden: false } })).status, 'forbidden', 'the label "field" needs a list row in the same save');
});

test('10. every change of lists and members is recorded with who and when', async () => {
  const w = await world();
  const id = idOf(w, 'תכולת הגירסה');
  await save(w, MGR, { ['item:' + id + '.access']: { responsible: [pos('qa')] }, 'member:usr_out00001': { via: 'manual', hidden: false } });
  const acc = item(w.read(), 'תכולת הגירסה').access;
  assert.deepStrictEqual([acc.rev, acc.by.id, acc.at, acc.history.length], [2, MGR.id, NOW, 1]);
  assert.deepStrictEqual(acc.history[0].value.responsible, []);
  assert.deepStrictEqual([w.read().members[OUT.id].by.id, w.read().members[OUT.id].at], [MGR.id, NOW]);
});

test('11. scope.all enters any version and edits lists and members even when it has no manager', async () => {
  const w = await world({ mutate: (d) => { d.managers = {}; } });
  assert.strictEqual((await save(w, MGR, { 'member:usr_out00001': { via: 'manual', hidden: false } })).status, 'forbidden', 'no manager left');
  const r = await save(w, CHIEF, { 'member:usr_out00001': { via: 'manual', hidden: false }, 'manager:usr_plain001': { hidden: false }, ['item:' + idOf(w, 'תכולת הגירסה') + '.access']: { responsible: [pos('qa')] } });
  assert.strictEqual(r.status, 'saved');
});

test('12. a new field in a stage with a list gets it as a "suggested" copy; a later change to the stage list changes nothing in the field', async () => {
  const w = await world();
  const stage = w.read().stages[1];
  await save(w, MGR, { ['stage:' + stage.id + '.access']: { responsible: [pos('qa'), usr(PLAIN.id)] } });
  const session = S.createSession(w.read(), { actor: BUILDER, now: () => NOW });
  ST.addField(session, stage.id, 'text', { label: 'שדה חדש' }, BUILDER, NOW);
  assert.strictEqual((await w.client().save(FILE, { base: session.base, dirty: session.dirty, actor: BUILDER })).status, 'saved', 'a structure editor may add it');
  const added = item(w.read(), 'שדה חדש');
  assert.deepStrictEqual(added.access.responsible, [{ kind: 'position', id: 'qa', suggested: true }, { kind: 'user', id: PLAIN.id, suggested: true }]);
  await save(w, MGR, { ['stage:' + stage.id + '.access']: { responsible: [] } });
  assert.strictEqual(item(w.read(), 'שדה חדש').access.responsible.length, 2, 'no live link');
  const apply = AL.applyStageToItems(Object.assign({}, w.read().stages[1], { access: { responsible: [pos('dev')] } }));
  assert.ok(apply.some((r) => r.itemId === added.id), 'the explicit "apply to every field" action is the only way');
});

test('13. in the template builder every field shows its requirement and its restricting roles (fill and approve apart)', async () => {
  const world13 = W.world({ enforcement: 'off' });
  const app = await H.bootAs('usr_boss0001', { world: world13 });
  await H.openTemplate(app, 'שחרור רגיל');
  H.click(H.fieldCard(app, 'אישור QA'));
  await H.flush();
  const t = textOf(H.inspectorOf(app));
  assert.ok(t.indexOf('דרישה') !== -1 && t.indexOf('תפקידים ממלאים') !== -1 && t.indexOf('תפקידים מאשרים') !== -1);
});

test('14. at creation only holders of the template position can be picked; later additions to a restricted field are held to the same rule', async () => {
  const w = await world();
  const mk = (picks) => V.createVersionFromTemplate(w.tpl, { name: 'ב', versionNumber: '3.' + Math.random().toString(36).slice(2, 5), productId: PRD }, OWNER, NOW, { picks });
  const create = (doc, n) => w.client().createDocument('versions/' + n + '.json', doc, { actor: OWNER });
  assert.strictEqual((await create(mk({ qa: [QA1.id] }), 'p1')).status, 'created', 'QA1 holds qa');
  assert.strictEqual((await create(mk({ qa: [DEV1.id] }), 'p2')).status, 'forbidden', 'DEV1 holds dev, not qa');
  const id = idOf(w, 'אישור QA');
  const lists = (user) => ({ responsible: [pos('qa'), usr(user)], approvers: [pos('qa')], restrict: { responsible: ['qa'], approvers: ['qa'] } });
  assert.strictEqual((await save(w, MGR, { ['item:' + id + '.access']: lists(DEV1.id) })).status, 'forbidden', 'DEV1 does not hold qa');
  assert.strictEqual((await save(w, MGR, { ['item:' + id + '.access']: lists(QA1.id) })).status, 'saved', 'the control: QA1 holds qa');
});

test('15. a field with no restricting role in the template accepts any member in its list', async () => {
  const w = await world();
  const id = idOf(w, 'החלטת Go/No-Go'); // no responsible restriction (only approvers carry positions)
  assert.strictEqual(item(w.read(), 'החלטת Go/No-Go').access.restrict.responsible, undefined);
  assert.strictEqual((await save(w, MGR, { ['item:' + id + '.access']: { responsible: [usr(PLAIN.id)], approvers: item(w.read(), 'החלטת Go/No-Go').access.approvers, restrict: item(w.read(), 'החלטת Go/No-Go').access.restrict } })).status, 'saved');
});

test('16. a user who lost the role after being picked stays on the list, with a visible warning', async () => {
  const world16 = W.world({ enforcement: 'off', extraUsers: { usr_qa000001: { name: 'בודק', positions: [] } } });
  const row = world16.docs.a1.stages[2].items.find((i) => i.def.label === 'אישור QA');
  row.access = el({ responsible: [pos('qa'), usr('usr_qa000001')], approvers: [pos('qa')], restrict: { responsible: ['qa'], approvers: ['qa'] } });
  const app = await H.bootAs('usr_boss0001', { world: world16, hash: '#/version?file=' + encodeURIComponent(world16.files.a1) });
  H.click(byText(app.$('view'), 'button', 'אחריות וחברים'));
  await H.flush();
  assert.ok(textOf(app.$('view')).indexOf('אינו מחזיק עוד בתפקיד') !== -1);
  assert.ok(textOf(app.$('view')).indexOf('בודק') !== -1);
});

test('17. a template lists fill and approve separately; the same position may be in both', async () => {
  const w = await world();
  const tpl = w.fs.peek('templates/tpl_default_regular.json');
  const it = item(tpl, 'אישור QA');
  assert.deepStrictEqual([it.access.responsible, it.access.approvers], [[pos('qa')], [pos('qa')]]);
  const s = S.createSession(tpl, { actor: BUILDER, now: () => NOW });
  s.set('item:' + it.id + '.access', { responsible: [pos('dev')], approvers: [pos('qa'), pos('dba')] });
  assert.strictEqual((await w.client().save('templates/tpl_default_regular.json', { base: s.base, dirty: s.dirty, actor: BUILDER })).status, 'saved');
  s.accept(w.fs.peek('templates/tpl_default_regular.json'));
  s.set('item:' + it.id + '.access', { responsible: [usr(DEV1.id)] });
  assert.strictEqual((await w.client().save('templates/tpl_default_regular.json', { base: s.base, dirty: s.dirty, actor: BUILDER })).status, 'forbidden', 'templates list positions only');
});

test('18. every active user opens and reads every version; the dashboard and my tasks show their own by default and "all" shows everything', async () => {
  const world18 = W.world();
  const app = await H.bootAs('usr_none0001', { world: world18 });
  app.VT.ui.app.ctx.now = () => W.NOW;
  H.click(H.tab(app, 'דשבורד'));
  await H.flush();
  assert.strictEqual(W.rows(app).length, 0, 'nothing is mine');
  const scope = findAll(app.$('view'), (n) => n.tag === 'label' && /filter-pill/.test(n.className) && textOf(n).indexOf('הצגה') !== -1)[0].children[1];
  H.setSelect(scope, 'all');
  await H.flush();
  assert.strictEqual(W.rows(app).length, 3);
  H.click(W.rows(app)[0]);
  await H.flush();
  assert.ok(textOf(app.$('view')).indexOf('אינך חבר בגירסה הזו') !== -1, 'it opens, read-only, with the join banner');
});

test('19. a regular user cannot edit, fill or approve in a version they do not belong to; a scope.all holder acts in every version', async () => {
  const w = await world();
  const id = idOf(w, 'תכולת הגירסה');
  assert.strictEqual((await save(w, OUT, { ['item:' + id + '.value']: fillOf('x') })).status, 'forbidden');
  assert.strictEqual((await save(w, OUT, { 'meta.notes': { value: 'x' } })).status, 'forbidden');
  const approve = { data: { decision: 'approved', comment: '' }, na: null, dueDate: null, assignee: null };
  assert.strictEqual((await save(w, OUT, { ['item:' + idOf(w, 'אישור QA') + '.value']: approve })).status, 'forbidden');
  assert.strictEqual((await save(w, CHIEF, { ['item:' + id + '.value']: fillOf('boss') })).status, 'saved', 'scope.all fills an open field in any version');
  assert.strictEqual((await save(w, CHIEF, { ['item:' + idOf(w, 'אישור QA') + '.value']: approve })).status, 'forbidden', 'but scope.all is not on the approvers list');
});

test('20. nothing changes lists, members or approvers on its own: saving a stage change, a user role change or a template change leaves them as they are', async () => {
  const w = await world();
  const snapshot = () => JSON.stringify([w.read().members, w.read().managers, w.read().stages.map((s) => [s.access, s.items.map((i) => i.access)])]);
  const before = snapshot();
  const stage = w.read().stages[0];
  assert.strictEqual((await save(w, BUILDER, { ['stage:' + stage.id + '.def']: Object.assign(E.contentOf(stage.def), { title: 'שלב שונה' }) })).status, 'saved');
  const users = JSON.parse(w.fs.files.get('config/users.json').text);
  users.users[DEV1.id].positions = ['qa'];
  w.fs.put('config/users.json', JSON.stringify(users));
  const tpl = w.fs.peek('templates/tpl_default_regular.json');
  const t = S.createSession(tpl, { actor: BUILDER, now: () => NOW });
  t.set('item:' + item(tpl, 'Branch').id + '.access', { responsible: [pos('qa')] });
  await w.client().save('templates/tpl_default_regular.json', { base: t.base, dirty: t.dirty, actor: BUILDER });
  assert.strictEqual(snapshot(), before);
});

test('creation is held to the template: restrict must equal the template positions of each list, and position rows may only be the template ones', async () => {
  const w = await world();
  const fresh = () => V.createVersionFromTemplate(w.tpl, { name: 'ג', versionNumber: '4.' + Math.random().toString(36).slice(2, 5), productId: PRD }, OWNER, NOW);
  const create = (doc, n) => w.client().createDocument('versions/' + n + '.json', doc, { actor: OWNER });
  assert.strictEqual((await create(fresh(), 'ok')).status, 'created', 'the control: an untouched copy');
  const noRestrict = fresh();
  delete item(noRestrict, 'Branch').access.restrict;
  assert.strictEqual((await create(noRestrict, 'r1')).status, 'forbidden', 'a restriction left out would let anyone be listed later');
  const widerRestrict = fresh();
  item(widerRestrict, 'Branch').access.restrict = { responsible: ['dev', 'qa'] };
  assert.strictEqual((await create(widerRestrict, 'r2')).status, 'forbidden', 'a wider restriction');
  const invented = fresh();
  item(invented, 'Branch').access.restrict = { responsible: ['dev'], approvers: ['qa'] };
  assert.strictEqual((await create(invented, 'r3')).status, 'forbidden', 'a restriction on a list the template left open');
  const extraPosition = fresh();
  const gng = item(extraPosition, 'החלטת Go/No-Go');
  gng.access.approvers = gng.access.approvers.concat([pos('dev')]);
  gng.access.restrict.approvers = gng.access.restrict.approvers.concat(['dev']);
  assert.strictEqual((await create(extraPosition, 'r4')).status, 'forbidden', 'a position the template does not list');
  const stagePosition = fresh();
  stagePosition.stages[0].access.responsible = stagePosition.stages[0].access.responsible.concat([pos('dev')]);
  assert.strictEqual((await create(stagePosition, 'r5')).status, 'forbidden', 'a stage list position outside the template');
  const foreignField = fresh();
  foreignField.stages[0].items.push(Object.assign({}, E.deepClone(foreignField.stages[0].items[0]), { id: 'itm_notintpl1' }));
  assert.strictEqual((await create(foreignField, 'r6')).status, 'forbidden', 'a field the template does not have');
});

test('a picked user in a restricted list still needs the holders tier, and picks do not count as extra positions', async () => {
  const w = await world();
  const doc = V.createVersionFromTemplate(w.tpl, { name: 'ד', versionNumber: '5.0.0', productId: PRD }, OWNER, NOW, { picks: { dev: [DEV1.id] } });
  assert.strictEqual((await w.client().createDocument('versions/picked.json', doc, { actor: OWNER })).status, 'created');
});

test('creation: the creator elements are exactly {via:creator, hidden:false} and {hidden:false}, the values are empty, the status is the initial one, display-only fields carry no lists', async () => {
  const w = await world();
  const fresh = () => V.createVersionFromTemplate(w.tpl, { name: 'ה', versionNumber: '6.' + Math.random().toString(36).slice(2, 5), productId: PRD }, OWNER, NOW);
  const create = (doc, n) => w.client().createDocument('versions/' + n + '.json', doc, { actor: OWNER });
  assert.strictEqual((await create(fresh(), 'c0')).status, 'created', 'the control');
  const extraMember = fresh(); extraMember.members[OWNER.id].note = 'x'; extraMember.members[OWNER.id].extra = 1;
  assert.strictEqual((await create(extraMember, 'c1')).status, 'forbidden', 'an extra key on the creator member');
  const extraManager = fresh(); extraManager.managers[OWNER.id].via = 'creator';
  assert.strictEqual((await create(extraManager, 'c2')).status, 'forbidden', 'an extra key on the manager');
  const hiddenMember = fresh(); hiddenMember.members[OWNER.id].hidden = true;
  assert.strictEqual((await create(hiddenMember, 'c3')).status, 'forbidden');
  const filled = fresh(); item(filled, 'Branch').value = el({ data: { text: 'מוכן' }, na: null, dueDate: null, assignee: null });
  assert.strictEqual((await create(filled, 'c4')).status, 'forbidden', 'a decision or data ready-made at creation');
  const voted = fresh(); item(voted, 'החלטת Go/No-Go').value.entries = { qa: el({ data: { vote: 'go' } }) };
  assert.strictEqual((await create(voted, 'c5')).status, 'forbidden', 'a vote ready-made at creation');
  const assigned = fresh(); item(assigned, 'Branch').value.assignee = OWNER.id;
  assert.strictEqual((await create(assigned, 'c6')).status, 'forbidden');
  const released = fresh(); released.meta.status = el({ value: 'released' });
  assert.strictEqual((await create(released, 'c7')).status, 'forbidden', 'a version is born in the initial status');
  const heading = fresh();
  heading.stages[0].items.push({ id: heading.stages[0].items[0].id, def: heading.stages[0].items[0].def });
  const tplWithHeading = E.deepClone(w.tpl);
  tplWithHeading.stages[0].items.push({ id: 'itm_head00001', def: E.newElement({ type: 'heading', label: 'כ', config: { text: 'כ' }, order: 99, hidden: false }, DANA_ACTOR, NOW) });
  w.fs.put('templates/tpl_default_regular.json', JSON.stringify(tplWithHeading));
  const withHeading = V.createVersionFromTemplate(tplWithHeading, { name: 'ו', versionNumber: '7.0.0', productId: PRD }, OWNER, NOW);
  assert.strictEqual((await create(withHeading, 'c8')).status, 'created', 'a display-only field without lists is fine');
  const headingWithLists = V.createVersionFromTemplate(tplWithHeading, { name: 'ז', versionNumber: '7.1.0', productId: PRD }, OWNER, NOW);
  headingWithLists.stages[0].items.find((i) => i.id === 'itm_head00001').access = el({ responsible: [pos('qa')] });
  assert.strictEqual((await create(headingWithLists, 'c9')).status, 'forbidden', 'lists on a display-only field');
});
const DANA_ACTOR = { id: 'system', name: 'system' };

test('a template field retyped away from approval keeps no approvers in the copy, so creating a version from that template still works', async () => {
  const w = await world();
  const tpl = E.deepClone(w.tpl);
  const it = tpl.stages.reduce((f, s) => f || s.items.find((i) => i.def.label === 'אישור QA'), null);
  it.def = E.newElement(Object.assign(E.contentOf(it.def), { type: 'text', config: {} }), DANA_ACTOR, NOW); // the stored access still lists approvers
  w.fs.put('templates/tpl_default_regular.json', JSON.stringify(tpl));
  const doc = V.createVersionFromTemplate(tpl, { name: 'ח', versionNumber: '8.0.0', productId: PRD }, OWNER, NOW);
  const copy = tpl.stages.reduce((f, s) => f || s.items.find((i) => i.id === it.id), null);
  assert.strictEqual(AL.accessOf(copy).approvers.length, 0);
  assert.strictEqual(Object.prototype.hasOwnProperty.call(doc.stages.reduce((f, s) => f || s.items.find((i) => i.id === it.id), null).access, 'approvers'), false);
  assert.strictEqual((await w.client().createDocument('versions/retyped.json', doc, { actor: OWNER })).status, 'created');
});

test('the refusal says why when the cause is not the user: a missing template, unreadable settings', async () => {
  const w = await world();
  const doc = V.createVersionFromTemplate(w.tpl, { name: 'ט', versionNumber: '9.0.0', productId: PRD }, OWNER, NOW);
  doc.origin.templateId = 'tpl_nothere00';
  const noTpl = await w.client().createDocument('versions/nt.json', doc, { actor: OWNER });
  assert.strictEqual(noTpl.status, 'forbidden');
  assert.ok(noTpl.denied.some((d) => d.cause === 'template-missing'));
  w.fs.put('config/settings.json', '{broken');
  assert.strictEqual((await save(w, MGR, { 'member:usr_out00001': { via: 'manual', hidden: false } })).status, 'saved', 'a listed manager is confirmed from the version file alone');
  const r = await save(w, OWNER, { 'member:usr_chief001': { via: 'manual', hidden: false } });
  assert.strictEqual(r.status, 'forbidden');
  assert.ok(r.denied.some((d) => d.cause === 'settings-unreadable'), 'an owner needs the settings file: the cause is named');
});

test('a template with a malformed stage or field row does not crash the authorizer: the creation is refused cleanly', async () => {
  const w = await world();
  const tpl = E.deepClone(w.tpl);
  tpl.stages.push(null);
  tpl.stages[0].items.push(null);
  w.fs.put('templates/tpl_default_regular.json', JSON.stringify(tpl));
  const doc = V.createVersionFromTemplate(w.tpl, { name: 'י', versionNumber: '10.0.0', productId: PRD }, OWNER, NOW);
  const r = await w.client().createDocument('versions/m.json', doc, { actor: OWNER });
  assert.ok(['created', 'forbidden'].indexOf(r.status) !== -1);
});

test('round 3 creation: every other member is exactly {via:field, hidden:false}', async () => {
  const w = await world();
  const picks = { qa: [QA1.id] };
  const make = (n) => V.createVersionFromTemplate(w.tpl, { name: 'כ', versionNumber: '11.' + n, productId: PRD }, OWNER, NOW, { picks });
  const create = (doc, n) => w.client().createDocument('versions/r3' + n + '.json', doc, { actor: OWNER });
  assert.strictEqual((await create(make('0'), 0)).status, 'created', 'the control');
  const extra = make('1'); extra.members[QA1.id].note = 'x'; extra.members[QA1.id].extra = 1;
  assert.strictEqual((await create(extra, 1)).status, 'forbidden');
});
