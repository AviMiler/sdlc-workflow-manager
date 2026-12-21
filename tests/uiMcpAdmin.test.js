// UI tests for the two AI screens (SPEC 5.16) against the real API: "MCP" (tools by category with Hebrew names, search, write-only filter, on/off, needs approval + explanation, the audit log with filters) and "אישורי AI" (the user's own requests: approve, reject with a reason, cancel; the rail number).
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { findAll, textOf, byText } = require('./helpers/fakeDom.js');
const H = require('./helpers/uiHarness.js');
const W = require('./helpers/permWorld.js');

const { bootAs, flush, click, typeInto, setChecked, tab, modalBtn } = H;
const BOSS = 'usr_boss0001'; // permissions.manage, so mcp.manage comes with it
const SYS = 'usr_sys00001';
const ADMIN = 'config/mcp-admin.json';
const reqPath = (u) => 'config/mcp-requests/' + u + '.json';
const view = (app) => textOf(app.$('view'));
const toolRow = (app, name) => findAll(app.$('view'), (n) => n.tag === 'tr' && n.dataset && n.dataset.tool === name)[0];
const switchOf = (row) => findAll(row, (n) => n.tag === 'input' && n.attrs.role === 'switch')[0];
const approvalOf = (row) => findAll(row, (n) => n.tag === 'input' && n.attrs.type === 'checkbox' && n.attrs.role !== 'switch')[0];
const saveBtn = (app) => byText(H.savebarOf(app), 'button', 'שמירה');
const card = (app, id) => findAll(app.$('view'), (n) => n.dataset && n.dataset.request === id && n.tag === 'div')[0];
const railCount = (app) => tab(app, 'אישורי AI').getAttribute('data-count');

const iso = (msAgo) => new Date(Date.now() - msAgo).toISOString();
const HOUR = 3600000;
const stamp = (rev, by) => ({ rev: rev || 1, by: by || { id: 'mcp', name: 'MCP' }, at: iso(0), note: '', history: [] });
/** A request element as the MCP server writes it. */
function request(status, createdAgo, extra) {
  return Object.assign(stamp(), {
    tool: 'add_tag', label: 'הוספת תגית', explanation: 'מוסיף תגית לרשימת התגיות. אפשר להסיר אותה אחר כך.',
    args: { name: 'urgent' }, argsKey: '{"name":"urgent"}', createdAt: iso(createdAgo || 0), status
  }, extra || {});
}
const requestsDoc = (map) => JSON.stringify({ schemaVersion: 1, requests: map });

async function openMcp(app) { click(tab(app, 'MCP')); await flush(); }

test('MCP screen: tools by category with Hebrew names and the English code name, text search and "write tools only"', async () => {
  const app = await bootAs(BOSS, { world: W.world() });
  await openMcp(app);
  const t = view(app);
  assert.ok(t.indexOf('כללי') !== -1 && t.indexOf('ספריית רכיבים') !== -1, 'category headings');
  assert.ok(toolRow(app, 'whoami') && toolRow(app, 'add_tag'), 'tools listed');
  assert.match(textOf(toolRow(app, 'add_tag')), /add_tag/);
  assert.strictEqual(findAll(app.$('view'), (n) => n.tag === 'tr' && n.dataset && n.dataset.tool).length, 115);
  typeInto(findAll(app.$('view'), (n) => n.tag === 'input' && n.attrs.type === 'text')[0], 'whoami');
  await flush();
  assert.deepStrictEqual(findAll(app.$('view'), (n) => n.tag === 'tr' && n.dataset && n.dataset.tool).map((n) => n.dataset.tool), ['whoami']);
  typeInto(findAll(app.$('view'), (n) => n.tag === 'input' && n.attrs.type === 'text')[0], '');
  setChecked(H.checkboxOf(app.$('view'), 'כלי כתיבה בלבד'), true);
  await flush();
  assert.ok(!toolRow(app, 'whoami') && toolRow(app, 'add_tag'), 'read tools hidden');
  assert.deepStrictEqual(app.errorToasts(), []);
});

test('MCP screen: turning a tool off and marking one for approval creates config/mcp-admin.json; approval without an explanation is refused', async () => {
  const app = await bootAs(BOSS, { world: W.world() });
  await openMcp(app);
  assert.strictEqual(app.mem.files.has(ADMIN), false);
  setChecked(switchOf(toolRow(app, 'delete_tag')), false);
  setChecked(approvalOf(toolRow(app, 'add_tag')), true);
  await flush();
  click(saveBtn(app));
  await flush();
  assert.match(app.errorToasts().join(' '), /צריך הסבר/);
  assert.strictEqual(app.mem.files.has(ADMIN), false, 'nothing saved');
  typeInto(findAll(toolRow(app, 'add_tag'), (n) => n.tag === 'textarea')[0], 'מוסיף תגית לרשימת התגיות');
  click(saveBtn(app));
  await flush();
  const tools = app.mem.peek(ADMIN).tools;
  assert.deepStrictEqual({ enabled: tools.delete_tag.enabled, approval: tools.delete_tag.approval }, { enabled: false, approval: false });
  assert.deepStrictEqual({ enabled: tools.add_tag.enabled, approval: tools.add_tag.approval, explanation: tools.add_tag.explanation }, { enabled: true, approval: true, explanation: 'מוסיף תגית לרשימת התגיות' });
  assert.strictEqual(tools.add_tag.by.id, BOSS);
  assert.strictEqual(H.savebarOf(app).hidden, true, 'the bar hides once saved');
});

test('MCP screen: a broken mcp-admin.json is reported and left alone', async () => {
  const mem = H.createDataFolder();
  mem.put(ADMIN, '{ not json');
  const app = await bootAs(BOSS, { world: W.world(), fakeFs: mem });
  await openMcp(app);
  assert.match(view(app), /פגום או לא קריא/);
  assert.strictEqual(mem.files.get(ADMIN).text, '{ not json');
});

test('MCP screen audit log (opened from the address #/mcp?tab=log): every user\'s requests, newest first, filtered by user and state', async () => {
  const mem = H.createDataFolder();
  mem.put(reqPath(SYS), requestsDoc({ apr_aaaaaaaa: request('pending', HOUR), apr_bbbbbbbb: request('rejected', 2 * HOUR, { reason: 'לא עכשיו' }) }));
  mem.put(reqPath('usr_lead0001'), requestsDoc({ apr_cccccccc: request('used', 3 * HOUR), apr_dddddddd: request('pending', 30 * HOUR) }));
  const app = await bootAs(BOSS, { world: W.world(), fakeFs: mem, hash: '#/mcp?tab=log' });
  await flush();
  const rows = () => findAll(app.$('view'), (n) => n.tag === 'tr' && n.dataset && n.dataset.request).map((n) => n.dataset.request);
  assert.deepStrictEqual(rows(), ['apr_aaaaaaaa', 'apr_bbbbbbbb', 'apr_cccccccc', 'apr_dddddddd']);
  assert.match(view(app), /לא עכשיו/);
  assert.match(view(app), /פג תוקף/, 'a pending request older than 24 hours shows as expired');
  H.setSelect(H.selects(app.$('view'))[0], SYS);
  await flush();
  assert.deepStrictEqual(rows(), ['apr_aaaaaaaa', 'apr_bbbbbbbb']);
  H.setSelect(H.selects(app.$('view'))[1], 'rejected');
  await flush();
  assert.deepStrictEqual(rows(), ['apr_bbbbbbbb']);
});

test('אישורי AI: the user sees only their open requests with the explanation and the exact arguments; the rail shows the pending count', async () => {
  const mem = H.createDataFolder();
  mem.put(reqPath(SYS), requestsDoc({ apr_aaaaaaaa: request('pending', HOUR), apr_bbbbbbbb: request('approved', 2 * HOUR), apr_cccccccc: request('pending', 25 * HOUR), apr_dddddddd: request('used', HOUR) }));
  mem.put(reqPath('usr_lead0001'), requestsDoc({ apr_eeeeeeee: request('pending', HOUR) }));
  const app = await bootAs(SYS, { world: W.world(), fakeFs: mem });
  assert.strictEqual(railCount(app), '1', 'one pending, unexpired request');
  click(tab(app, 'אישורי AI'));
  await flush();
  assert.ok(card(app, 'apr_aaaaaaaa') && card(app, 'apr_bbbbbbbb'), 'pending and approved-unused are open');
  assert.ok(!card(app, 'apr_cccccccc') && !card(app, 'apr_eeeeeeee'), 'expired and other users\' requests are not offered');
  const c = textOf(card(app, 'apr_aaaaaaaa'));
  assert.match(c, /הוספת תגית/);
  assert.match(c, /מוסיף תגית לרשימת התגיות. אפשר להסיר/);
  assert.match(c, /"name": "urgent"/);
  assert.match(view(app), /בקשות קודמות/);
});

test('אישורי AI: approve, reject with a reason and cancel are saved on the user\'s own file; the server refuses another user', async () => {
  const mem = H.createDataFolder();
  mem.put(reqPath(SYS), requestsDoc({ apr_aaaaaaaa: request('pending', HOUR), apr_bbbbbbbb: request('pending', 2 * HOUR), apr_cccccccc: request('approved', 3 * HOUR) }));
  const app = await bootAs(SYS, { world: W.world(), fakeFs: mem, hash: '#/aiApprovals' });
  await flush();
  const stored = (id) => app.mem.peek(reqPath(SYS)).requests[id];
  click(byText(card(app, 'apr_aaaaaaaa'), 'button', 'אישור'));
  await flush();
  assert.strictEqual(stored('apr_aaaaaaaa').status, 'approved');
  assert.strictEqual(stored('apr_aaaaaaaa').by.id, SYS);
  click(byText(card(app, 'apr_bbbbbbbb'), 'button', 'דחייה'));
  await flush();
  typeInto(findAll(app.$('modal-root'), (n) => n.tag === 'textarea')[0], 'לא בשבוע של שחרור');
  click(modalBtn(app, 'דחייה'));
  await flush();
  assert.deepStrictEqual([stored('apr_bbbbbbbb').status, stored('apr_bbbbbbbb').reason], ['rejected', 'לא בשבוע של שחרור']);
  click(byText(card(app, 'apr_cccccccc'), 'button', 'ביטול האישור'));
  await flush();
  assert.strictEqual(stored('apr_cccccccc').status, 'cancelled');
  assert.strictEqual(railCount(app), null, 'nothing pending any more');
  assert.deepStrictEqual(app.errorToasts(), []);

  const other = await bootAs('usr_lead0001', { world: W.world(), fakeFs: app.mem });
  const r = await other.VT.ui.app.ctx.store.save(reqPath(SYS), { base: null, dirty: { 'mcpRequest:apr_cccccccc': { baseRev: stored('apr_cccccccc').rev, newContent: Object.assign({}, stored('apr_cccccccc'), { status: 'approved' }) } }, actor: { id: 'usr_lead0001', name: 'ראש צוות' } });
  assert.strictEqual(r.status, 'forbidden');
});

test('the MCP tab is offered only with mcp.manage; אישורי AI to everyone', async () => {
  const app = await bootAs('usr_none0001', { world: W.world() });
  assert.ok(!tab(app, 'MCP'));
  assert.ok(tab(app, 'אישורי AI'));
});
