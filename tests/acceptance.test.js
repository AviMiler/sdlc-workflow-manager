// Acceptance criteria 1-6, 8-15 (SPEC §9) as end-to-end scenarios over the in-memory fs with two simulated clients.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { createFakeFs } = require('./helpers/fakeFs.js');
const { createStorage } = require('../js/core/storage.js');
const S = require('../js/core/session.js');
const P = require('../js/core/paths.js');
const E = require('../js/core/elements.js');
const D = require('../js/model/defaults.js');
const V = require('../js/model/versions.js');
const T = require('../js/model/templates.js');
const R = require('../js/model/rules.js');
const C = require('../js/model/compute.js');
const CSV = require('../js/model/csv.js');
const U = require('../js/model/users.js');

const DANA = { id: 'usr_dana0001', name: 'דנה כהן', roles: ['release_manager'] };
const YOSI = { id: 'usr_yosi0001', name: 'יוסי לוי', roles: ['dev'] };
const RINA = { id: 'usr_rina0001', name: 'רינה אבן', roles: ['qa'] };
const T0 = '2026-11-30T09:00:00.000Z';
const NOW = '2026-12-01T12:00:00.000Z';
const META = { name: 'גבייה 4.2', versionNumber: '4.2.0', productId: 'prd_a1b2c3d4', plannedRelease: '2026-12-20', releaseManager: DANA.id, jiraLink: '', notes: '' };

/** Fresh world: default templates installed, one version created from the regular template with a team (dev: YOSI, qa: RINA, dba: DANA). */
async function world(file) {
  const fs = createFakeFs();
  let tick = 0;
  const store = createStorage(fs, { now: () => new Date(Date.parse(T0) + ++tick * 60000).toISOString() });
  await D.installDefaults(store, T0);
  const tpl = fs.peek('templates/tpl_default_regular.json');
  const doc = V.createVersionFromTemplate(tpl, META, DANA, T0, { picks: { dev: [YOSI.id], qa: [RINA.id], dba: [DANA.id] } });
  const path = 'versions/' + (file || 'p__4.2.0__aaaa.json');
  assert.strictEqual((await store.createDocument(path, doc)).status, 'created');
  return { fs, store, path, doc, tpl };
}

/** A client = a user with a session over the version as currently on disk. */
async function client(w, user, path) {
  const r = await w.store.readJson(path || w.path);
  assert.strictEqual(r.state, 'ok');
  const session = S.createSession(r.doc, { actor: user, now: () => NOW });
  return {
    user, session,
    save: (extra) => w.store.save(path || w.path, Object.assign({ base: session.base, dirty: session.dirty, actor: { id: user.id, name: user.name } }, extra || {}))
  };
}
const item = (doc, label) => { for (const s of doc.stages) for (const i of s.items) if (i.def.label === label) return i; throw new Error(label); };

test('criterion 1: two users edit different fields of one version and both changes are saved, no dialog', async () => {
  const w = await world();
  const a = await client(w, YOSI);
  const b = await client(w, RINA);
  a.session.patch('item:' + item(a.session.working, 'Code Review הושלם').id + '.value', { data: { done: true } });
  b.session.patch('item:' + item(b.session.working, 'Branch').id + '.value', { data: { text: 'release/4.2' } });
  const ra = await a.save();
  const rb = await b.save();
  assert.strictEqual(ra.status, 'saved');
  assert.strictEqual(rb.status, 'saved');
  const disk = w.fs.peek(w.path);
  assert.strictEqual(item(disk, 'Code Review הושלם').value.data.done, true);
  assert.strictEqual(item(disk, 'Branch').value.data.text, 'release/4.2');
  assert.strictEqual(item(disk, 'Code Review הושלם').value.by.id, YOSI.id);
  assert.strictEqual(item(disk, 'Branch').value.by.id, RINA.id);
  b.session.accept(rb.doc);
  assert.strictEqual(item(b.session.working, 'Code Review הושלם').value.data.done, true);
});

test('criterion 1 (variant): checklist entries and go/no-go votes by different people never collide', async () => {
  const w = await world();
  const a = await client(w, RINA);
  const b = await client(w, DANA);
  const gng = item(a.session.working, 'החלטת Go/No-Go');
  const qa = { id: RINA.id, name: RINA.name, roles: ['qa'] };
  const rm = { id: DANA.id, name: DANA.name, roles: ['dba'] };
  assert.strictEqual(V.applyDecision(a.session, gng.id, qa, { entryKey: 'qa', vote: 'go' }).ok, true);
  assert.strictEqual(V.applyDecision(b.session, gng.id, rm, { entryKey: 'dba', vote: 'go' }).ok, true);
  assert.strictEqual((await a.save()).status, 'saved');
  assert.strictEqual((await b.save()).status, 'saved');
  const votes = item(w.fs.peek(w.path), 'החלטת Go/No-Go').value.entries;
  assert.strictEqual(votes.qa.data.vote, 'go');
  assert.strictEqual(votes.dba.data.vote, 'go');
});

test('criterion 2: the same field edited by two users shows the second saver who/when/why and lets them choose; nothing disappears', async () => {
  const w = await world();
  const a = await client(w, YOSI);
  const b = await client(w, RINA);
  const branch = item(a.session.working, 'Branch').id;
  a.session.patch('item:' + branch + '.value', { data: { text: 'main' } }, 'ענף ראשי');
  b.session.patch('item:' + branch + '.value', { data: { text: 'release/4.2' } }, '');
  assert.strictEqual((await a.save()).status, 'saved');

  const first = await b.save();
  assert.strictEqual(first.status, 'conflicts');
  const c = first.conflicts[0];
  assert.strictEqual(c.path, 'item:' + branch + '.value');
  assert.strictEqual(c.by.name, YOSI.name);
  assert.ok(c.at);
  assert.strictEqual(c.note, 'ענף ראשי');
  assert.strictEqual(c.theirs.data.text, 'main');
  assert.strictEqual(c.mine.data.text, 'release/4.2');
  assert.strictEqual(w.fs.peek(w.path).stages[1].items.find((i) => i.id === branch).value.data.text, 'main');

  const res = { [c.path]: { choice: 'mine', rev: c.theirRev } };
  const needNote = await b.save({ resolutions: res });
  assert.strictEqual(needNote.status, 'needs-note');
  res[c.path].note = 'ענף השחרור הוא הנכון';
  const done = await b.save({ resolutions: res });
  assert.strictEqual(done.status, 'saved');
  const el = item(w.fs.peek(w.path), 'Branch').value;
  assert.strictEqual(el.data.text, 'release/4.2');
  assert.strictEqual(el.note, 'ענף השחרור הוא הנכון');
  assert.strictEqual(el.history[0].value.data.text, 'main');
  assert.strictEqual(el.history[0].by.id, YOSI.id);
});

test('criterion 2 (variant): choosing theirs keeps their value and drops mine explicitly', async () => {
  const w = await world();
  const a = await client(w, YOSI);
  const b = await client(w, RINA);
  const path = 'item:' + item(a.session.working, 'Branch').id + '.value';
  a.session.patch(path, { data: { text: 'main' } }, 'x');
  b.session.patch(path, { data: { text: 'other' } }, '');
  await a.save();
  const first = await b.save();
  const r = await b.save({ resolutions: { [path]: { choice: 'theirs', rev: first.conflicts[0].theirRev } } });
  assert.strictEqual(r.status, 'saved');
  assert.deepStrictEqual(r.dropped, [path]);
  assert.strictEqual(item(r.doc, 'Branch').value.data.text, 'main');
});

test('criterion 3: hide/add stages and fields in a version; template and other versions untouched, hidden data kept and restorable', async () => {
  const w = await world();
  const other = V.createVersionFromTemplate(w.tpl, Object.assign({}, META, { versionNumber: '9.9.9' }), DANA, T0);
  await w.store.createDocument('versions/other.json', other);
  const tplBefore = w.fs.files.get('templates/tpl_default_regular.json').text;
  const otherBefore = w.fs.files.get('versions/other.json').text;

  const a = await client(w, YOSI);
  const dev = a.session.working.stages[1];
  const branch = item(a.session.working, 'Branch');
  a.session.patch('item:' + branch.id + '.value', { data: { text: 'main' } });
  assert.strictEqual((await a.save()).status, 'saved');
  a.session.accept(w.fs.peek(w.path));

  a.session.patch('stage:' + dev.id + '.def', { hidden: true }, 'לא רלוונטי');
  a.session.patch('item:' + item(a.session.working, 'Code Freeze').id + '.def', { hidden: true }, 'לא רלוונטי');
  const newStage = T.newStage({ title: 'שלב מקומי', order: 5 }, YOSI, NOW);
  a.session.addStage(newStage);
  a.session.addItem(newStage.id, T.newItem('text', { label: 'שדה מקומי', order: 10 }, YOSI, NOW, { withValue: true }));
  const r = await a.save();
  assert.strictEqual(r.status, 'saved');

  const disk = w.fs.peek(w.path);
  const diskDev = P.findStage(disk, dev.id);
  assert.strictEqual(diskDev.def.hidden, true);
  assert.strictEqual(diskDev.items.length, dev.items.length);
  assert.strictEqual(item(disk, 'Branch').value.data.text, 'main');
  assert.strictEqual(item(disk, 'Code Freeze').def.hidden, true);
  assert.strictEqual(item(disk, 'שדה מקומי').def.label, 'שדה מקומי');
  assert.strictEqual(w.fs.files.get('templates/tpl_default_regular.json').text, tplBefore);
  assert.strictEqual(w.fs.files.get('versions/other.json').text, otherBefore);

  a.session.accept(disk);
  a.session.patch('stage:' + dev.id + '.def', { hidden: false }, 'חזרה');
  assert.strictEqual((await a.save()).status, 'saved');
  assert.strictEqual(P.findStage(w.fs.peek(w.path), dev.id).def.hidden, false);
  assert.strictEqual(item(w.fs.peek(w.path), 'Branch').value.data.text, 'main');
});

test('criterion 4: changing a field requirement in a version changes the release gate and the progress', async () => {
  const w = await world();
  const a = await client(w, DANA);
  a.session.patch('rules', { releaseGate: 'enforce' });
  assert.strictEqual((await a.save()).status, 'saved');
  a.session.accept(w.fs.peek(w.path));

  const crId = item(a.session.working, 'Code Review הושלם').id;
  const before = { gate: R.releaseGate(a.session.working), progress: C.versionProgress(a.session.working) };
  assert.strictEqual(before.gate.allowed, false);
  assert.ok(before.gate.blockers.some((b) => b.itemId === crId));

  a.session.patch('item:' + crId + '.def', { requirement: 'warn' }, 'פחות קפדני');
  assert.strictEqual((await a.save()).status, 'saved');
  const reloaded = w.fs.peek(w.path);
  const mid = { gate: R.releaseGate(reloaded), progress: C.versionProgress(reloaded) };
  assert.ok(!mid.gate.blockers.some((b) => b.itemId === crId));
  assert.ok(mid.gate.warnings.some((b) => b.itemId === crId));
  assert.strictEqual(mid.progress.total, before.progress.total);

  a.session.accept(reloaded);
  a.session.patch('item:' + crId + '.def', { requirement: 'optional' }, '');
  await a.save();
  const last = w.fs.peek(w.path);
  assert.ok(!R.releaseGate(last).warnings.some((b) => b.itemId === crId));
  assert.strictEqual(C.versionProgress(last).total, before.progress.total - 1);

  a.session.accept(last);
  a.session.patch('item:' + item(last, 'באגים פתוחים (סה"כ)').id + '.def', { requirement: 'block' }, '');
  await a.save();
  assert.ok(R.releaseGate(w.fs.peek(w.path)).blockers.some((b) => b.label === 'באגים פתוחים (סה"כ)'));
});

test('criterion 5: a user without the matching role cannot approve; one with the role can, and is recorded', async () => {
  const w = await world();
  const dev = await client(w, YOSI);
  const qaItem = item(dev.session.working, 'אישור QA');
  const denied = V.applyDecision(dev.session, qaItem.id, YOSI, { decision: 'approved' });
  assert.deepStrictEqual(denied, { ok: false, reason: 'role' });
  assert.strictEqual(dev.session.isDirty(), false);
  assert.strictEqual((await dev.save()).status, 'saved');
  assert.deepStrictEqual(item(w.fs.peek(w.path), 'אישור QA').value.data, {});

  const qa = await client(w, RINA);
  assert.strictEqual(V.applyDecision(qa.session, qaItem.id, RINA, { decision: 'approved', comment: 'עבר' }).ok, true);
  assert.strictEqual((await qa.save()).status, 'saved');
  const el = item(w.fs.peek(w.path), 'אישור QA').value;
  assert.strictEqual(el.data.decision, 'approved');
  assert.strictEqual(el.by.id, RINA.id);
  assert.ok(U.hasRole(RINA, 'qa') && !U.hasRole(YOSI, 'qa'));
});

test('criterion 6: pull-from-template adds only the chosen new stage/field and leaves existing data alone', async () => {
  const w = await world();
  const a = await client(w, YOSI);
  a.session.patch('item:' + item(a.session.working, 'Branch').id + '.value', { data: { text: 'main' } });
  a.session.patch('item:' + item(a.session.working, 'Code Review הושלם').id + '.value', { data: { done: true } });
  assert.strictEqual((await a.save()).status, 'saved');
  const before = w.fs.peek(w.path);

  // Someone adds a stage and a field to the template and saves it.
  const tplPath = 'templates/tpl_default_regular.json';
  const t = await client(w, RINA, tplPath);
  const newStage = T.newStage({ title: 'שלב חדש', order: 110 }, RINA, NOW);
  newStage.items.push(T.newItem('task', { label: 'משימה בשלב חדש', order: 10, access: { performers: ['dev'] } }, RINA, NOW));
  const newField = T.newItem('link', { label: 'שדה חדש בפיתוח', order: 70, access: { performers: ['dev'] } }, RINA, NOW);
  t.session.addStage(newStage);
  t.session.addItem(before.stages[1].id, newField);
  const ts = await t.save();
  assert.strictEqual(ts.status, 'saved');
  assert.strictEqual(ts.doc.rev, 2);

  const fresh = await client(w, YOSI);
  const tplNow = w.fs.peek(tplPath);
  const diff = V.pullDiff(fresh.session.working, tplNow);
  assert.deepStrictEqual(diff.stages.map((s) => s.stage.id), [newStage.id]);
  assert.deepStrictEqual(diff.items.map((i) => i.item.id), [newField.id]);

  V.applyPull(fresh.session, tplNow, { stageIds: [], itemIds: [newField.id] }, YOSI, NOW);
  assert.strictEqual((await fresh.save()).status, 'saved');
  const after = w.fs.peek(w.path);
  assert.strictEqual(P.findItem(after, newField.id).stage.id, before.stages[1].id);
  assert.strictEqual(P.findStage(after, newStage.id), null);
  const stripped = E.deepClone(after);
  P.findItem(stripped, newField.id).stage.items.pop();
  assert.deepStrictEqual(stripped, before);
});

test('criterion 8: a corrupt file is skipped by the dashboard load, reported, and never overwritten', async () => {
  const w = await world();
  w.fs.put('versions/broken.json', '{"schemaVersion":1,"id":"ver_x"');
  const { entries } = await w.store.loadVersions();
  const ok = entries.filter((e) => e.state === 'ok');
  const bad = entries.filter((e) => e.state === 'corrupt');
  assert.strictEqual(ok.length, 1);
  assert.strictEqual(bad.length, 1);
  assert.strictEqual(bad[0].file, 'broken.json');
  assert.ok(bad[0].error);
  const rows = ok.map((e) => V.summarize(e.doc, { productName: (id) => id, userName: (id) => id }, NOW));
  assert.strictEqual(rows.length, 1);
  const r = await w.store.save('versions/broken.json', { base: w.doc, dirty: { 'meta.status': { baseRev: 1, newContent: { value: 'testing' }, note: '' } }, actor: DANA });
  assert.strictEqual(r.status, 'corrupt');
  assert.strictEqual(w.fs.files.get('versions/broken.json').text, '{"schemaVersion":1,"id":"ver_x"');
});

test('criterion 8 (variant): a file written by a newer app version is shown but opened read-only', async () => {
  const w = await world();
  const newer = Object.assign(E.deepClone(w.doc), { schemaVersion: 4 });
  w.fs.put('versions/newer.json', JSON.stringify(newer));
  const { entries } = await w.store.loadVersions();
  assert.strictEqual(entries.find((e) => e.file === 'newer.json').state, 'newer');
  const r = await w.store.save('versions/newer.json', { base: newer, dirty: { 'meta.status': { baseRev: 1, newContent: { value: 'testing' }, note: '' } }, actor: DANA });
  assert.strictEqual(r.status, 'readonly');
});

test('criterion 9: the CSV bytes start with a UTF-8 BOM and Hebrew survives a round trip', async () => {
  const w = await world();
  const a = await client(w, YOSI);
  a.session.patch('item:' + item(a.session.working, 'Branch').id + '.value', { data: { text: 'ענף ראשי' } }, 'הערה, עם פסיק');
  await a.save();
  const doc = w.fs.peek(w.path);
  const csv = CSV.versionCsv(doc, { userName: (id) => id, roleName: (id) => id });
  const bytes = Buffer.from(csv, 'utf8');
  assert.deepStrictEqual(Array.from(bytes.slice(0, 3)), [0xef, 0xbb, 0xbf]);
  const text = bytes.slice(3).toString('utf8');
  assert.ok(text.startsWith('שלב,שדה,סוג,ערך,סטטוס השלמה,עודכן על ידי,מתי,הערה'));
  assert.ok(text.includes('ענף ראשי'));
  assert.ok(text.includes('"הערה, עם פסיק"'));
  assert.ok(text.includes(YOSI.name));
});

test('criterion 7 (logic part): 50 versions load and summarise, re-load is served from the cache without reading files', async () => {
  const w = await world();
  for (let i = 0; i < 49; i++) {
    const d = V.createVersionFromTemplate(w.tpl, Object.assign({}, META, { versionNumber: '5.' + i }), DANA, T0);
    w.fs.put('versions/v' + i + '.json', JSON.stringify(d));
  }
  const first = await w.store.loadVersions();
  assert.strictEqual(first.entries.length, 50);
  const rows = first.entries.map((e) => V.summarize(e.doc, { productName: (id) => id, userName: (id) => id }, NOW));
  assert.strictEqual(rows.length, 50);
  let reads = 0;
  w.fs.hooks.beforeRead = async () => { reads++; };
  await w.store.loadVersions(first.cache);
  assert.strictEqual(reads, 0);
});

test('process builder (DATA_MODEL §6): one user moves a field to another stage while another fills its value; both changes survive, in both save orders', async () => {
  for (const moverFirst of [true, false]) {
    const w = await world();
    const ST = require('../js/model/structure.js');
    const mover = await client(w, DANA);
    const filler = await client(w, YOSI);
    const branch = item(mover.session.working, 'Branch');
    const from = P.findItem(mover.session.working, branch.id).stage.id;
    const to = ST.stagesOf(mover.session.working).map((s) => s.id).filter((id) => id !== from).pop();
    assert.strictEqual(ST.moveFieldToStage(mover.session, branch.id, to, 0), true);
    filler.session.patch('item:' + branch.id + '.value', { data: { text: 'release/4.2' } });
    const order = moverFirst ? [mover, filler] : [filler, mover];
    for (const c of order) assert.strictEqual((await c.save()).status, 'saved');
    const disk = w.fs.peek(w.path);
    const found = P.findItem(disk, branch.id);
    assert.strictEqual(found.stage.id, to, 'moved');
    assert.strictEqual(found.item.def.stageId, to);
    assert.strictEqual(found.item.value.data.text, 'release/4.2', 'value kept');
    assert.strictEqual(found.item.value.by.id, YOSI.id);
    assert.strictEqual(disk.stages.reduce((n, s) => n + s.items.filter((i) => i.id === branch.id).length, 0), 1, 'exactly one copy');
  }
});

// ---------- criteria 10-13: dynamic list fields (SPEC 5.3א) ----------
const L = require('../js/model/listTypes.js');
const FT = require('../js/model/fieldTypes.js');
const DASH = require('../js/model/dashboard.js');
const FIXT = require('./helpers/fixtures.js');

/** world() plus four list fields (text with allowNoContent, checklist, risks, tasks) in the first stage. */
async function listWorld() {
  const fs = createFakeFs();
  let tick = 0;
  const store = createStorage(fs, { now: () => new Date(Date.parse(T0) + ++tick * 60000).toISOString() });
  await D.installDefaults(store, T0);
  const tpl = fs.peek('templates/tpl_default_regular.json');
  const doc = V.createVersionFromTemplate(tpl, META, DANA, T0);
  const mk = (id, type, label, cfg, over) => {
    const it = FIXT.item(id, type, label, Object.assign({ requirement: 'block', ownerRole: 'nobody', config: Object.assign(L.defaultConfig(type), cfg || {}) }, over || {}));
    doc.stages[0].items.push(it);
  };
  mk('itm_ltext001', 'list_text', 'תלויות', { allowNoContent: true }, { allowNA: true });
  mk('itm_lchk0001', 'list_checklist', 'צ׳קליסט פריסה');
  mk('itm_lrisk001', 'list_risks', 'סיכונים');
  mk('itm_ltask001', 'list_tasks', 'משימות');
  const path = 'versions/lists__4.2.0__aaaa.json';
  assert.strictEqual((await store.createDocument(path, doc)).status, 'created');
  return { fs, store, path };
}
const rowKey = (itemId, rowId) => 'item:' + itemId + '.value.entries.' + rowId;
const addRow = (c, itemId, type, data, order) => {
  const nr = L.newRow(type, {}, (P.getAt(c.session.working, 'item:' + itemId + '.value') || {}).entries || {});
  c.session.set(rowKey(itemId, nr.id), { hidden: false, order: order || nr.content.order, data: Object.assign(nr.content.data, data) }, '');
  return nr.id;
};
const itemOf = (doc, id) => P.findItem(doc, id).item;

test('criterion 10: two users add rows to the same list and both save with no dialog; editing the same row conflicts on that row only', async () => {
  const w = await listWorld();
  const a = await client(w, YOSI);
  const b = await client(w, RINA);
  const revBefore = itemOf(w.fs.peek(w.path), 'itm_ltext001').value.rev;
  const rowA = addRow(a, 'itm_ltext001', 'list_text', { text: 'תלות של יוסי' });
  const rowB = addRow(b, 'itm_ltext001', 'list_text', { text: 'תלות של רינה' });
  assert.strictEqual((await a.save()).status, 'saved');
  assert.strictEqual((await b.save()).status, 'saved');
  const value = itemOf(w.fs.peek(w.path), 'itm_ltext001').value;
  assert.strictEqual(value.entries[rowA].data.text, 'תלות של יוסי');
  assert.strictEqual(value.entries[rowB].data.text, 'תלות של רינה');
  assert.strictEqual(value.entries[rowA].by.id, YOSI.id);
  assert.strictEqual(value.entries[rowB].by.id, RINA.id);
  assert.strictEqual(value.rev, revBefore, 'adding rows never touches the field value');

  const c = await client(w, YOSI);
  const d = await client(w, RINA);
  c.session.set(rowKey('itm_ltext001', rowA), { hidden: false, order: 10, data: { text: 'יוסי שינה' } }, '');
  d.session.set(rowKey('itm_ltext001', rowA), { hidden: false, order: 10, data: { text: 'רינה שינתה' } }, '');
  d.session.set(rowKey('itm_ltext001', rowB), { hidden: false, order: 20, data: { text: 'רק רינה' } }, '');
  assert.strictEqual((await c.save()).status, 'saved');
  const clash = await d.save();
  assert.strictEqual(clash.status, 'conflicts');
  assert.deepStrictEqual(clash.conflicts.map((x) => x.path), [rowKey('itm_ltext001', rowA)]);
  assert.strictEqual(clash.conflicts[0].by.name, YOSI.name);
});

test('criterion 11: removing a row sets hidden (restorable); a hidden row is not counted as complete, in the CSV or in the print table', async () => {
  const w = await listWorld();
  const a = await client(w, YOSI);
  const keep = addRow(a, 'itm_ltext001', 'list_text', { text: 'נשארת' }, 10);
  const gone = addRow(a, 'itm_ltext001', 'list_text', { text: 'תוסתר' }, 20);
  assert.strictEqual((await a.save()).status, 'saved');

  const b = await client(w, DANA);
  b.session.set(rowKey('itm_ltext001', gone), { hidden: true, order: 20, data: { text: 'תוסתר' } }, 'כפילות');
  assert.strictEqual((await b.save()).status, 'saved');
  let doc = w.fs.peek(w.path);
  assert.strictEqual(itemOf(doc, 'itm_ltext001').value.entries[gone].hidden, true, 'kept on disk, only marked');
  assert.deepStrictEqual(L.countedRows(itemOf(doc, 'itm_ltext001')).map((r) => r.id), [keep]);
  const csvRow = CSV.versionRows(doc, { userName: (i) => i, roleName: (i) => i }).find((r) => r[1] === 'תלויות');
  assert.strictEqual(csvRow[3], 'נשארת');
  assert.deepStrictEqual(L.printTable(itemOf(doc, 'itm_ltext001'), { userName: (i) => i }).rows, [['נשארת']]);

  const minTwo = itemOf(doc, 'itm_ltext001');
  minTwo.def.config.minRows = 2;
  assert.strictEqual(FT.isComplete(minTwo), false, 'the hidden row does not count towards minRows');
  const c = await client(w, DANA);
  c.session.set(rowKey('itm_ltext001', gone), { hidden: false, order: 20, data: { text: 'תוסתר' } }, 'חזרה');
  assert.strictEqual((await c.save()).status, 'saved');
  doc = w.fs.peek(w.path);
  assert.strictEqual(L.countedRows(itemOf(doc, 'itm_ltext001')).length, 2, 'restored');
});

test('criterion 12: an open row keeps a status list incomplete; an open high risk blocks the field; "no content" completes only when the builder allowed it', async () => {
  const w = await listWorld();
  const a = await client(w, YOSI);
  const open = addRow(a, 'itm_lchk0001', 'list_checklist', { label: 'גיבוי', checked: false });
  addRow(a, 'itm_lchk0001', 'list_checklist', { label: 'לוגים', checked: true }, 20);
  const risk = addRow(a, 'itm_lrisk001', 'list_risks', { description: 'עומס', severity: 'high', status: 'open' });
  assert.strictEqual((await a.save()).status, 'saved');
  let doc = w.fs.peek(w.path);
  assert.strictEqual(C.isItemComplete(itemOf(doc, 'itm_lchk0001')), false);
  assert.strictEqual(C.isItemBlocked(itemOf(doc, 'itm_lrisk001')), true);
  assert.strictEqual(C.versionState(doc, NOW).blockedItems.some((x) => x.itemId === 'itm_lrisk001'), true);

  const b = await client(w, YOSI);
  b.session.set(rowKey('itm_lrisk001', risk), { hidden: false, order: 10, data: { description: 'עומס', severity: 'high', owner: null, status: 'closed' } }, '');
  b.session.set(rowKey('itm_lchk0001', open), { hidden: false, order: 10, data: { label: 'גיבוי', checked: true } }, '');
  b.session.patch('item:itm_ltext001.value', { noContent: { reason: 'אין תלויות' } });
  b.session.patch('item:itm_ltask001.value', { noContent: { reason: 'לא מותר כאן' } });
  assert.strictEqual((await b.save()).status, 'saved');
  doc = w.fs.peek(w.path);
  assert.strictEqual(C.isItemBlocked(itemOf(doc, 'itm_lrisk001')), false, 'closing the risk clears the block');
  assert.strictEqual(C.isItemComplete(itemOf(doc, 'itm_lchk0001')), true, 'all rows closed');
  assert.strictEqual(C.isItemComplete(itemOf(doc, 'itm_ltext001')), true, 'noContent + reason, allowed by the builder');
  assert.strictEqual(C.isItemComplete(itemOf(doc, 'itm_ltask001')), false, 'noContent is ignored when the builder did not allow it');
});

test('criterion 13: an open list_tasks row appears in the assignee My Tasks and disappears when closed', async () => {
  const w = await listWorld();
  const a = await client(w, DANA);
  const mine = addRow(a, 'itm_ltask001', 'list_tasks', { title: 'לעדכן DNS', assignee: YOSI.id, dueDate: '2026-12-05' });
  addRow(a, 'itm_ltask001', 'list_tasks', { title: 'של רינה', assignee: RINA.id }, 20);
  assert.strictEqual((await a.save()).status, 'saved');
  const myTasks = (user) => DASH.myTasks([w.fs.peek(w.path)], user, NOW).filter((t) => t.kind === 'row');
  const yosi = myTasks({ id: YOSI.id, roles: [] });
  assert.deepStrictEqual(yosi.map((t) => [t.rowId, t.rowTitle, t.dueDate, t.overdue]), [[mine, 'לעדכן DNS', '2026-12-05', false]]);
  assert.strictEqual(myTasks({ id: RINA.id, roles: [] }).length, 1);

  const b = await client(w, YOSI);
  b.session.set(rowKey('itm_ltask001', mine), { hidden: false, order: 10, data: { title: 'לעדכן DNS', assignee: YOSI.id, dueDate: '2026-12-05', status: 'done' } }, 'בוצע');
  assert.strictEqual((await b.save()).status, 'saved');
  assert.deepStrictEqual(myTasks({ id: YOSI.id, roles: [] }), []);
});

test('criterion 14 (logic part): an embed field carries its url in the field definition, has no value, and never affects progress or the CSV', async () => {
  const w = await world();
  const stageId = w.doc.stages[0].id;
  const before = C.versionProgress(w.doc);
  const emb = T.newItem('embed', { label: 'מסך הבדיקות', config: { url: 'https://qa.example/run', height: 600 } }, DANA, T0, { id: 'itm_emb00001' });
  const a = await client(w, DANA);
  a.session.addItem(stageId, emb);
  assert.strictEqual((await a.save()).status, 'saved');
  const disk = w.fs.peek(w.path);
  const saved = item(disk, 'מסך הבדיקות');
  assert.strictEqual(saved.def.config.url, 'https://qa.example/run');
  assert.strictEqual(saved.value, undefined);
  assert.deepStrictEqual(C.versionProgress(disk), before);
  assert.strictEqual(CSV.versionCsv(disk, { userName: (i) => i, roleName: (i) => i }).indexOf('qa.example'), -1);

  const b = await client(w, YOSI);
  const def = E.contentOf(b.session.get('item:itm_emb00001.def'));
  b.session.set('item:itm_emb00001.def', Object.assign(def, { config: Object.assign({}, def.config, { url: 'https://qa.example/v2' }) }), 'המערכת עברה כתובת');
  assert.strictEqual((await b.save()).status, 'saved');
  assert.strictEqual(item(w.fs.peek(w.path), 'מסך הבדיקות').def.config.url, 'https://qa.example/v2');
});

test('criterion 15: two users add linked screens at the same time without a conflict; edit and hide work; javascript: and file: addresses are refused', async () => {
  const LS = require('../js/model/linkedScreens.js');
  const FC = require('../js/model/fieldConfig.js');
  const w = await world();
  const a = await client(w, YOSI);
  const b = await client(w, RINA);
  const sa = LS.newScreen(a.session.working, { name: 'קופה', url: 'https://pos.example/app' });
  const sb = LS.newScreen(b.session.working, { name: 'מחסן', url: 'https://wms.example/app' });
  a.session.set(LS.PATH(sa.id), sa.content, '');
  b.session.set(LS.PATH(sb.id), sb.content, '');
  assert.strictEqual((await a.save()).status, 'saved');
  assert.strictEqual((await b.save()).status, 'saved');
  let screens = w.fs.peek(w.path).linkedScreens;
  assert.strictEqual(screens[sa.id].by.id, YOSI.id);
  assert.strictEqual(screens[sb.id].by.id, RINA.id);
  assert.deepStrictEqual(LS.list(w.fs.peek(w.path)).map((s) => s.name).sort(), ['מחסן', 'קופה']);

  const c = await client(w, YOSI);
  c.session.set(LS.PATH(sa.id), Object.assign(LS.contentOf(c.session.get(LS.PATH(sa.id))), { name: 'קופה ראשית' }), '');
  assert.strictEqual((await c.save()).status, 'saved');
  const d = await client(w, RINA);
  d.session.set(LS.PATH(sa.id), Object.assign(LS.contentOf(d.session.get(LS.PATH(sa.id))), { hidden: true }), 'לא רלוונטי');
  assert.strictEqual((await d.save()).status, 'saved');
  screens = w.fs.peek(w.path).linkedScreens;
  assert.strictEqual(screens[sa.id].hidden, true, 'hidden, never deleted');
  assert.strictEqual(screens[sa.id].name, 'קופה ראשית');
  assert.deepStrictEqual(LS.list(w.fs.peek(w.path)).map((s) => s.id), [sb.id]);

  ['javascript:alert(1)', 'file:///C:/x', 'M:\screens'].forEach((bad) => {
    assert.strictEqual(LS.validate({ name: 'x', url: bad }).length, 1, bad);
    assert.strictEqual(FC.validate('embed', { url: bad, height: 480 }).length, 1, bad);
  });
});
