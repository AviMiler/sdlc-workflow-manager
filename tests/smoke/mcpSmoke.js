// Smoke test agent<->MCP<->API (needs dotnet; not part of tests/run.js): builds the server, starts the API on a free port over a fresh temp data folder (an active user, positions qa/dev), runs VersionTracker.Mcp as a child process and talks MCP over its stdio: initialize, tools/list, whoami, create_template from a sample description, get_template, then checks the file in the folder and that the page's schema check reads it; a version the page model creates from that template reads the same (health, progress, current stage, my tasks) through list_versions / get_version / get_my_tasks; stage 2: create_version with a team (equal to the page model's own), the team and manager tools and pull_from_template after a field is added to the template; stage 3: get_field, set_field_value (dry_run, saved, stale rev), the dependency lock, set_approval, set_vote and add_list_row, read back by the page model. stage 4b: the structure tools (add a stage and fields, edit, hide, move, duplicate; a removed saved option stays hidden), checked on the file with the page's schema and team rules; stage 5: the notebook tools (shared and personal side lists with rows, a table whose left-out column stays hidden, linked screens), read back by the page's side-list and screen functions. Usage: node tests/smoke/mcpSmoke.js
'use strict';
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const readline = require('node:readline');
const { spawn, execFileSync } = require('node:child_process');
const SCHEMA = require('../../js/core/schema.js');
const TEAM = require('../../js/core/team.js');
const VERSIONS = require('../../js/model/versions.js');
const DASH = require('../../js/model/dashboard.js');
const TEMPLATES = require('../../js/model/templates.js');
const VA = require('../../js/model/versionAccess.js');
const COMPUTE = require('../../js/model/compute.js');
const LISTS = require('../../js/model/listTypes.js');
const RULES = require('../../js/model/rules.js');
const CL = require('../../js/model/componentLibrary.js');
const VC = require('../../js/model/versionComponents.js');
const PL = require('../../js/model/componentPlan.js');
const CF = require('../../js/model/componentForm.js');

const ROOT = path.join(__dirname, '..', '..');
const SERVER = path.join(ROOT, 'server');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const T0 = '2026-11-30T09:00:00.000Z';
const el = (content) => Object.assign({ rev: 1, by: { id: 'usr_smoke001', name: 'בדיקה' }, at: T0, note: '', history: [] }, content);

const freePort = () => new Promise((resolve, reject) => {
  const s = net.createServer();
  s.once('error', reject);
  s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); });
});

/** A line-based JSON-RPC client over a child's stdio. */
function rpcClient(child) {
  const pending = new Map();
  let next = 0;
  readline.createInterface({ input: child.stdout }).on('line', (line) => {
    const msg = JSON.parse(line);
    const p = pending.get(msg.id);
    if (p) { pending.delete(msg.id); p(msg); }
  });
  return {
    request(method, params) {
      const id = ++next;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('timeout waiting for ' + method)), 30000);
        pending.set(id, (m) => { clearTimeout(timer); resolve(m); });
        child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
      });
    },
    notify(method) { child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method }) + '\n'); },
    async tool(name, args) {
      const res = await this.request('tools/call', { name, arguments: args || {} });
      assert.ok(res.result, 'no result for ' + name + ': ' + JSON.stringify(res));
      return res.result;
    }
  };
}

async function main() {
  console.log('building the server (Release)...');
  execFileSync('dotnet', ['build', path.join(SERVER, 'VersionTracker.sln'), '-c', 'Release', '-nologo', '-v', 'q'], { stdio: 'inherit' });
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'vt-mcp-smoke-'));
  fs.mkdirSync(path.join(data, 'config'));
  fs.writeFileSync(path.join(data, 'config', 'users.json'), JSON.stringify({ schemaVersion: 1, users: { usr_smoke001: el({ name: 'בדיקה', nationalId: '123456782', roles: ['qa'], hidden: false }) } }, null, 2));
  fs.writeFileSync(path.join(data, 'config', 'settings.json'), JSON.stringify({ schemaVersion: 1, products: el({ list: [{ id: 'prd_smoke001', name: 'עשן' }] }), tags: el({ list: [] }), roles: el({ list: [{ id: 'qa', name: 'QA' }, { id: 'dev', name: 'פיתוח' }] }), archiveAfterDays: 30, refreshSeconds: 30 }, null, 2));
  const port = await freePort();
  const apiUrl = 'http://127.0.0.1:' + port;
  let apiLog = '';
  let mcpLog = '';
  const api = spawn('dotnet', [path.join(SERVER, 'src', 'VersionTracker.Api', 'bin', 'Release', 'net6.0', 'VersionTracker.Api.dll'), '--DataFolder=' + data, '--Port=' + port], { cwd: SERVER });
  api.stdout.on('data', (d) => { apiLog += d; });
  api.stderr.on('data', (d) => { apiLog += d; });
  let mcp = null;
  const results = [];
  const check = async (name, fn) => { await fn(); results.push('ok   ' + name); };
  try {
    const end = Date.now() + 60000;
    for (;;) {
      try { if ((await fetch(apiUrl + '/api/health')).ok) break; } catch (e) { /* not up yet */ }
      if (api.exitCode !== null) throw new Error('API exited:\n' + apiLog);
      if (Date.now() > end) throw new Error('API did not start:\n' + apiLog);
      await sleep(200);
    }
    mcp = spawn('dotnet', [path.join(SERVER, 'src', 'VersionTracker.Mcp', 'bin', 'Release', 'net6.0', 'VersionTracker.Mcp.dll'), '--ApiUrl=' + apiUrl, '--User=usr_smoke001'], { cwd: SERVER });
    mcp.stderr.on('data', (d) => { mcpLog += d; });
    const rpc = rpcClient(mcp);

    await check('initialize + tools/list over stdio', async () => {
      const init = await rpc.request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'smoke', version: '1' } });
      assert.strictEqual(init.result.protocolVersion, '2025-06-18');
      rpc.notify('notifications/initialized');
      const list = await rpc.request('tools/list', {});
      assert.strictEqual(list.result.tools.length, 130);
    });

    await check('whoami acts for the configured active user', async () => {
      const r = await rpc.tool('whoami');
      assert.strictEqual(r.isError, false);
      assert.strictEqual(r.structuredContent.user.id, 'usr_smoke001');
      assert.strictEqual(r.structuredContent.enforcement, 'off');
    });

    let templateId;
    await check('create_template from a description writes a template the page can read', async () => {
      const r = await rpc.tool('create_template', {
        name: 'שחרור שבועי', description: 'נבנתה בבדיקת עשן',
        stages: [
          { key: 'prep', title: 'הכנה', fields: [{ key: 'scope', type: 'textarea', label: 'היקף', performers: ['dev'] }, { key: 'qa', type: 'approval', label: 'אישור QA', performers: ['qa'], dependsOn: [{ field: 'scope', mode: 'block' }] }] },
          { key: 'go', title: 'עלייה', dependsOn: [{ stage: 'prep', mode: 'warn' }], fields: [{ key: 'note', type: 'info', config: { text: 'לעדכן את הצוות' } }, { key: 'done', type: 'gonogo', label: 'החלטה', performers: ['qa', 'dev'] }] }
        ]
      });
      assert.strictEqual(r.structuredContent.status, 'created', JSON.stringify(r.structuredContent));
      templateId = r.structuredContent.templateId;
      const text = fs.readFileSync(path.join(data, 'templates', templateId + '.json'), 'utf8');
      const res = SCHEMA.classify(text, SCHEMA.maxVersionFor('templates/x.json'));
      assert.strictEqual(res.state, 'ok');
      assert.deepStrictEqual(TEAM.itemsWithoutPerformers(res.doc), []);
    });

    await check('get_template and a dry-run edit leave the file unchanged', async () => {
      const t = (await rpc.tool('get_template', { templateId })).structuredContent.template;
      assert.strictEqual(t.stages.length, 2);
      const before = fs.readFileSync(path.join(data, 'templates', templateId + '.json'), 'utf8');
      const dry = await rpc.tool('update_template', { templateId, rev: t.def.rev, name: 'אחר', dry_run: true });
      assert.strictEqual(dry.structuredContent.status, 'dry-run');
      assert.strictEqual(fs.readFileSync(path.join(data, 'templates', templateId + '.json'), 'utf8'), before);
    });

    await check('a version made by the page reads the same through list_versions, get_version and get_my_tasks', async () => {
      const tpl = JSON.parse(fs.readFileSync(path.join(data, 'templates', templateId + '.json'), 'utf8'));
      const now = new Date().toISOString();
      const doc = VERSIONS.createVersionFromTemplate(tpl, { name: 'עשן', versionNumber: '1.0', productId: 'prd_smoke001', plannedRelease: now.slice(0, 10) }, { id: 'usr_smoke001', name: 'בדיקה' }, now, { picks: { qa: ['usr_smoke001'] } });
      const file = 'prd_smoke001__1.0__smk1.json';
      fs.mkdirSync(path.join(data, 'versions'), { recursive: true });
      fs.writeFileSync(path.join(data, 'versions', file), JSON.stringify(doc, null, 2));
      const rule = TEMPLATES.riskRuleOf(tpl);
      const js = DASH.buildDashboard([{ file, state: 'ok', doc }], { productName: (id) => id, userName: (id) => id, tagName: () => '', riskRule: () => rule }, now).rows[0];
      const list = (await rpc.tool('list_versions')).structuredContent;
      assert.strictEqual(list.count, 1, JSON.stringify(list));
      const row = list.versions[0];
      assert.deepStrictEqual([row.health, row.progressPercent, row.currentStage, row.unstaffedPositions], [js.health, js.progressPercent, js.currentStage, js.unstaffedPositions]);
      const v = (await rpc.tool('get_version', { file })).structuredContent.version;
      assert.strictEqual(v.stages.length, 2);
      const tasks = (await rpc.tool('get_my_tasks', { scope: 'all' })).structuredContent;
      const expected = DASH.myTasks([doc], { id: 'usr_smoke001' }, now, { scope: 'all' });
      assert.strictEqual(tasks.count, expected.length, JSON.stringify(tasks));
    });

    let newFile;
    await check('create_version with a team writes a version the page model reads and builds the same', async () => {
      const opts = (await rpc.tool('get_version_create_options', { templateId })).structuredContent;
      assert.deepStrictEqual(opts.systems.map((x) => x.id), ['prd_smoke001']);
      assert.deepStrictEqual(opts.template.positions.map((x) => x.id).sort(), ['dev', 'qa']);
      const dry = await rpc.tool('create_version', { productId: 'prd_smoke001', templateId, name: 'מ-MCP', versionNumber: '2.0', plannedRelease: '2026-12-30', team: { qa: ['usr_smoke001'] }, dry_run: true });
      assert.strictEqual(dry.structuredContent.status, 'dry-run', JSON.stringify(dry.structuredContent));
      assert.ok(!fs.existsSync(path.join(data, 'versions', dry.structuredContent.file)));
      const r = await rpc.tool('create_version', { productId: 'prd_smoke001', templateId, name: 'מ-MCP', versionNumber: '2.0', plannedRelease: '2026-12-30', team: { qa: ['usr_smoke001'] } });
      assert.strictEqual(r.structuredContent.status, 'created', JSON.stringify(r.structuredContent));
      newFile = r.structuredContent.file;
      const doc = JSON.parse(fs.readFileSync(path.join(data, 'versions', newFile), 'utf8'));
      assert.strictEqual(SCHEMA.classify(JSON.stringify(doc), SCHEMA.maxVersionFor('versions/x.json')).state, 'ok');
      assert.deepStrictEqual(TEAM.unstaffedPositions(doc), ['dev']);
      const tpl = JSON.parse(fs.readFileSync(path.join(data, 'templates', templateId + '.json'), 'utf8'));
      const page = VERSIONS.createVersionFromTemplate(tpl, { name: 'מ-MCP', versionNumber: '2.0', productId: 'prd_smoke001', tags: [], plannedRelease: '2026-12-30', jiraLink: '', notes: '' }, { id: 'usr_smoke001', name: 'בדיקה' }, doc.origin.createdAt, { picks: { qa: ['usr_smoke001'] } });
      page.id = doc.id;
      assert.deepStrictEqual(doc, page);
      const dup = await rpc.tool('create_version', { productId: 'prd_smoke001', templateId, name: 'שוב', versionNumber: '2.0' });
      assert.strictEqual(dup.structuredContent.status, 'duplicate');
      assert.strictEqual(dup.structuredContent.file, newFile);
    });

    await check('team tools: unassign, assign (own id) and a manager, as the page reads them', async () => {
      const call = async (name, args, status) => { const x = (await rpc.tool(name, Object.assign({ file: newFile }, args))).structuredContent; assert.strictEqual(x.status, status, name + ' ' + JSON.stringify(x)); return x; };
      await call('unassign_team', { positionId: 'qa', userId: 'usr_smoke001' }, 'saved');
      assert.deepStrictEqual(TEAM.unstaffedPositions(JSON.parse(fs.readFileSync(path.join(data, 'versions', newFile), 'utf8'))).sort(), ['dev', 'qa']);
      await call('assign_team', { positionId: 'qa', userIds: ['usr_smoke001'] }, 'saved');
      await call('assign_team', { positionId: 'qa', userIds: ['usr_smoke001'] }, 'unchanged');
      await call('assign_team', { positionId: 'dev', userIds: ['usr_smoke001'] }, 'invalid');
      await call('remove_version_manager', { userId: 'usr_smoke001' }, 'saved');
      await call('add_version_manager', { userId: 'usr_smoke001' }, 'saved');
      const doc = JSON.parse(fs.readFileSync(path.join(data, 'versions', newFile), 'utf8'));
      assert.deepStrictEqual(TEAM.teamIndex(doc).byPosition, { qa: ['usr_smoke001'] });
      assert.deepStrictEqual(VA.managersOf(doc), ['usr_smoke001']);
    });

    await check('pull_from_template after a field is added to the template', async () => {
      const t = (await rpc.tool('get_template', { templateId })).structuredContent.template;
      const added = await rpc.tool('add_field', { templateId, stageId: t.stages[0].id, type: 'text', label: 'שדה חדש', performers: ['dev'] });
      assert.strictEqual(added.structuredContent.status, 'saved', JSON.stringify(added.structuredContent));
      const diff = (await rpc.tool('get_pull_diff', { file: newFile })).structuredContent;
      assert.deepStrictEqual(diff.newFields.map((f) => f.id), [added.structuredContent.fieldId]);
      assert.strictEqual((await rpc.tool('pull_from_template', { file: newFile })).structuredContent.status, 'invalid');
      const dry = await rpc.tool('pull_from_template', { file: newFile, itemIds: [added.structuredContent.fieldId], dry_run: true });
      assert.strictEqual(dry.structuredContent.status, 'dry-run');
      const before = fs.readFileSync(path.join(data, 'versions', newFile), 'utf8');
      assert.strictEqual((await rpc.tool('pull_from_template', { file: newFile, itemIds: [added.structuredContent.fieldId] })).structuredContent.status, 'saved');
      assert.notStrictEqual(fs.readFileSync(path.join(data, 'versions', newFile), 'utf8'), before);
      const doc = JSON.parse(fs.readFileSync(path.join(data, 'versions', newFile), 'utf8'));
      const tpl = JSON.parse(fs.readFileSync(path.join(data, 'templates', templateId + '.json'), 'utf8'));
      assert.strictEqual(VERSIONS.pullDiff(doc, tpl).isEmpty, true);
      assert.deepStrictEqual(TEAM.itemsWithoutPerformers(doc), []);
      assert.strictEqual(SCHEMA.classify(JSON.stringify(doc), SCHEMA.maxVersionFor('versions/x.json')).state, 'ok');
    });

    await check('stage-3 tools fill the version and the page computes the same state', async () => {
      const read = () => JSON.parse(fs.readFileSync(path.join(data, 'versions', newFile), 'utf8'));
      const idOf = (label) => read().stages.reduce((a, st) => a.concat(st.items), []).find((i) => i.def.label === label).id;
      const field = async (label) => (await rpc.tool('get_field', { file: newFile, fieldId: idOf(label) })).structuredContent.field;
      const scope = await field('היקף');
      const approval = await field('אישור QA');
      assert.strictEqual(approval.state.locked, true); // blocked until the scope is filled
      const locked = await rpc.tool('set_approval', { file: newFile, fieldId: approval.id, decision: 'approved', rev: approval.value.rev });
      assert.strictEqual(locked.structuredContent.status, 'locked', JSON.stringify(locked.structuredContent));
      const dry = await rpc.tool('set_field_value', { file: newFile, fieldId: scope.id, rev: scope.value.rev, value: { text: 'היקף מלא' }, dry_run: true });
      assert.strictEqual(dry.structuredContent.status, 'dry-run', JSON.stringify(dry.structuredContent));
      const saved = await rpc.tool('set_field_value', { file: newFile, fieldId: scope.id, rev: scope.value.rev, value: { text: 'היקף מלא' } });
      assert.strictEqual(saved.structuredContent.status, 'saved', JSON.stringify(saved.structuredContent));
      const stale = await rpc.tool('set_field_value', { file: newFile, fieldId: scope.id, rev: scope.value.rev, value: { text: 'אחר' } });
      assert.strictEqual(stale.structuredContent.status, 'conflict');
      const ok = await rpc.tool('set_approval', { file: newFile, fieldId: approval.id, decision: 'approved', comment: 'תקין', rev: (await field('אישור QA')).value.rev });
      assert.strictEqual(ok.structuredContent.status, 'saved', JSON.stringify(ok.structuredContent));
      const vote = await rpc.tool('set_vote', { file: newFile, fieldId: idOf('החלטה'), positionId: 'qa', vote: 'go', rev: null });
      assert.strictEqual(vote.structuredContent.status, 'saved', JSON.stringify(vote.structuredContent));
      const doc = read();
      assert.strictEqual(SCHEMA.classify(JSON.stringify(doc), SCHEMA.maxVersionFor('versions/x.json')).state, 'ok');
      const item = (label) => doc.stages.reduce((a, st) => a.concat(st.items), []).find((i) => i.def.label === label);
      assert.strictEqual(COMPUTE.isItemComplete(item('היקף')), true);
      assert.strictEqual(COMPUTE.isItemComplete(item('אישור QA')), true);
      assert.strictEqual(COMPUTE.isItemComplete(item('החלטה')), false); // dev has not voted
      assert.strictEqual((await field('היקף')).state.complete, true);
    });

    await check('a list row added through the tools is read by the page', async () => {
      const t = (await rpc.tool('get_template', { templateId })).structuredContent.template;
      const added = await rpc.tool('add_field', { templateId, stageId: t.stages[0].id, type: 'list_tasks', label: 'משימות', performers: ['dev'] });
      assert.strictEqual(added.structuredContent.status, 'saved', JSON.stringify(added.structuredContent));
      assert.strictEqual((await rpc.tool('pull_from_template', { file: newFile, itemIds: [added.structuredContent.fieldId] })).structuredContent.status, 'saved');
      const row = await rpc.tool('add_list_row', { file: newFile, fieldId: added.structuredContent.fieldId, data: { title: 'לבדוק', status: 'open' } });
      assert.strictEqual(row.structuredContent.status, 'saved', JSON.stringify(row.structuredContent));
      const doc = JSON.parse(fs.readFileSync(path.join(data, 'versions', newFile), 'utf8'));
      const item = doc.stages.reduce((a, st) => a.concat(st.items), []).find((i) => i.id === added.structuredContent.fieldId);
      const rows = LISTS.countedRows(item);
      assert.strictEqual(rows.length, 1);
      assert.strictEqual(rows[0].data.title, 'לבדוק');
    });

    await check('lifecycle tools: hold, resume, the release gate, release over warnings and cancel, as the page reads them', async () => {
      const read = () => JSON.parse(fs.readFileSync(path.join(data, 'versions', newFile), 'utf8'));
      const call = async (name, args, status) => { const x = (await rpc.tool(name, Object.assign({ file: newFile }, args))).structuredContent; assert.strictEqual(x.status, status, name + ' ' + JSON.stringify(x)); return x; };
      const gate = await call('get_release_gate', {}, 'ok');
      const pageGate = RULES.releaseGate(read());
      assert.deepStrictEqual([gate.gate.mode, gate.gate.allowed, gate.gate.needsConfirm, gate.gate.warnings.length], [pageGate.mode, pageGate.allowed, pageGate.needsConfirm, pageGate.warnings.length]);
      assert.deepStrictEqual(gate.moves.map((m) => m.id), COMPUTE.lifecycleMoves(read().meta.status.value).map((m) => m.id));
      await call('hold_version', {}, 'saved');
      assert.strictEqual(COMPUTE.lifecycleOf(read().meta.status.value), 'on_hold');
      await call('release_version', { confirm: true }, 'invalid'); // the menu offers no release on hold
      await call('reactivate_version', {}, 'saved');
      await call('release_version', {}, 'invalid'); // warnings: needs confirm
      const before = fs.readFileSync(path.join(data, 'versions', newFile), 'utf8');
      await call('release_version', { confirm: true, dry_run: true }, 'dry-run');
      assert.strictEqual(fs.readFileSync(path.join(data, 'versions', newFile), 'utf8'), before);
      await call('release_version', { confirm: true }, 'saved');
      assert.strictEqual(read().meta.status.value, 'released');
      await call('cancel_version', { confirm: true }, 'invalid'); // not offered from released
      await call('reactivate_version', {}, 'saved');
      await call('cancel_version', {}, 'invalid');
      await call('cancel_version', { confirm: true }, 'saved');
      assert.strictEqual(COMPUTE.lifecycleOf(read().meta.status.value), 'cancelled');
      await call('reactivate_version', {}, 'saved');
      const doc = read();
      assert.strictEqual(SCHEMA.classify(JSON.stringify(doc), SCHEMA.maxVersionFor('versions/x.json')).state, 'ok');
      assert.strictEqual(doc.meta.status.value, COMPUTE.ACTIVE_VALUE);
    });

    await check('details tools: details with revs, a stage target date and the version rules', async () => {
      const read = () => JSON.parse(fs.readFileSync(path.join(data, 'versions', newFile), 'utf8'));
      const v = (await rpc.tool('get_version', { file: newFile })).structuredContent.version;
      const r = await rpc.tool('update_version_details', { file: newFile, revs: { name: v.details.name.rev, notes: v.details.notes.rev }, name: 'שם חדש', notes: 'הערה' });
      assert.strictEqual(r.structuredContent.status, 'saved', JSON.stringify(r.structuredContent));
      const stale = await rpc.tool('update_version_details', { file: newFile, revs: { name: v.details.name.rev }, name: 'אחר' });
      assert.strictEqual(stale.structuredContent.status, 'conflict');
      const day = await rpc.tool('set_stage_target_date', { file: newFile, stageId: v.stages[0].id, rev: v.stages[0].rev, targetDate: '2027-01-10' });
      assert.strictEqual(day.structuredContent.status, 'saved', JSON.stringify(day.structuredContent));
      const rules = await rpc.tool('set_version_rules', { file: newFile, rev: v.rules.rev, releaseGate: 'enforce' });
      assert.strictEqual(rules.structuredContent.status, 'saved', JSON.stringify(rules.structuredContent));
      const doc = read();
      assert.strictEqual(SCHEMA.classify(JSON.stringify(doc), SCHEMA.maxVersionFor('versions/x.json')).state, 'ok');
      assert.deepStrictEqual([doc.meta.name.value, doc.meta.notes.value, COMPUTE.stageTarget(doc.stages[0]), doc.rules.releaseGate], ['שם חדש', 'הערה', '2027-01-10', 'enforce']);
      const blocked = await rpc.tool('release_version', { file: newFile, confirm: true });
      assert.strictEqual(blocked.structuredContent.status, RULES.releaseGate(doc).allowed ? 'saved' : 'gate-blocked', JSON.stringify(blocked.structuredContent)); // the page's own gate says which
    });

    await check('structure tools: add a stage and fields, edit, hide, move and duplicate, as the page reads them', async () => {
      const read = () => JSON.parse(fs.readFileSync(path.join(data, 'versions', newFile), 'utf8'));
      const call = async (name, args, status) => { const x = (await rpc.tool(name, Object.assign({ file: newFile }, args))).structuredContent; assert.strictEqual(x.status, status, name + ' ' + JSON.stringify(x)); return x; };
      const first = (await call('get_version_structure', {}, 'ok')).stages[0];
      const dry = await call('add_version_stage', { title: 'שלב חדש', dry_run: true }, 'dry-run');
      assert.ok(!read().stages.some((s) => s.def.title === 'שלב חדש') && dry);
      const stage = await call('add_version_stage', { title: 'שלב חדש', dependsOn: [{ stageId: first.id, mode: 'warn' }] }, 'saved');
      const field = await call('add_version_field', { stageId: stage.stageId, type: 'select', label: 'סביבה', performers: ['qa'], config: { options: [{ label: 'א' }, { label: 'ב' }] } }, 'saved');
      await call('add_version_field', { stageId: stage.stageId, type: 'text', label: 'ללא מבצעים' }, 'invalid'); // performers are mandatory
      const seen = (await call('get_version_structure', {}, 'ok')).stages.find((s) => s.id === stage.stageId).fields[0];
      const opts = seen.config.options;
      await call('update_version_field', { fieldId: field.fieldId, defRev: seen.defRev, config: { options: [opts[0]] } }, 'saved'); // a saved option is kept hidden, never removed
      const copy = await call('duplicate_version_field', { fieldId: field.fieldId }, 'saved');
      await call('set_version_field_hidden', { fieldId: copy.fieldId, rev: 1, hidden: true }, 'saved');
      await call('move_version_field', { fieldId: field.fieldId, rev: seen.defRev + 1, toStageId: first.id, toIndex: 0 }, 'saved');
      await call('duplicate_version_stage', { stageId: stage.stageId }, 'saved');
      const doc = read();
      assert.strictEqual(SCHEMA.classify(JSON.stringify(doc), SCHEMA.maxVersionFor('versions/x.json')).state, 'ok');
      assert.deepStrictEqual(TEAM.itemsWithoutPerformers(doc), []);
      const moved = doc.stages.find((s) => s.id === first.id).items.find((i) => i.id === field.fieldId);
      assert.ok(moved && moved.value, 'the moved field keeps its value element in the first stage');
      assert.deepStrictEqual(moved.def.config.options.map((o) => !!o.hidden), [false, true]);
      assert.ok(doc.stages.find((s) => s.id === stage.stageId).items.find((i) => i.id === copy.fieldId).def.hidden);
      assert.ok(doc.stages.some((s) => s.def.title === 'שלב חדש (עותק)'));
    });


    await check('notebook tools: a shared and a personal side list with rows, a table, linked screens, as the page reads them', async () => {
      const read = () => JSON.parse(fs.readFileSync(path.join(data, 'versions', newFile), 'utf8'));
      const call = async (name, args, status) => { const x = (await rpc.tool(name, Object.assign({ file: newFile }, args))).structuredContent; assert.strictEqual(x.status, status, name + ' ' + JSON.stringify(x)); return x; };
      const dry = await call('add_side_list', { name: 'משימות', type: 'list_tasks', dry_run: true }, 'dry-run');
      assert.ok(dry && Object.keys(read().sideLists || {}).length === 0, 'a dry run writes nothing');
      const shared = await call('add_side_list', { name: 'משימות', type: 'list_tasks' }, 'saved');
      const personal = await call('add_side_list', { name: 'שלי', type: 'list_text', scope: 'personal' }, 'saved');
      const table = await call('add_side_list', { name: 'טבלה', type: 'list_table', columns: [{ label: 'שם', kind: 'text' }, { label: 'שלב', kind: 'select', options: [{ label: 'א' }] }] }, 'saved');
      const row = await call('add_side_list_row', { listId: shared.listId, data: { title: 'לבדוק', assignee: 'usr_smoke001' } }, 'saved');
      await call('add_side_list_row', { listId: personal.listId, data: { text: 'פרטי' } }, 'saved');
      await call('update_side_list_row', { listId: shared.listId, rowId: row.rowId, rev: row.rev, data: { status: 'in_progress' } }, 'saved');
      const columns = (await call('get_side_lists', { listId: table.listId }, 'ok')).lists[0].config.columns;
      await call('update_side_list', { listId: table.listId, rev: 1, columns: [{ id: columns[0].id, label: 'שם מלא', kind: 'text' }] }, 'saved'); // the select column is kept, hidden
      const screen = await call('add_linked_screen', { name: 'ג\'ירה', url: 'https://jira.example/VT-1' }, 'saved');
      await call('add_linked_screen', { name: 'רע', url: 'javascript:alert(1)' }, 'invalid');
      await call('update_linked_screen', { screenId: screen.screenId, rev: screen.rev, url: 'https://jira.example/VT-2' }, 'saved');
      const doc = read();
      assert.strictEqual(SCHEMA.classify(JSON.stringify(doc), SCHEMA.maxVersionFor('versions/x.json')).state, 'ok');
      const SL = require('../../js/model/sideLists.js');
      const LSC = require('../../js/model/linkedScreens.js');
      assert.deepStrictEqual(SL.list(doc, { viewer: 'usr_smoke001' }).map((s) => s.name), ['משימות', 'שלי', 'טבלה']);
      assert.strictEqual(SL.list(doc, { viewer: 'usr_other001' }).length, 2, 'another user never sees the personal list');
      assert.strictEqual(SL.list(doc, { viewer: 'usr_smoke001' }).find((s) => s.name === 'שלי').owner, 'usr_smoke001');
      assert.deepStrictEqual(SL.openTasksFor(doc, 'usr_smoke001').map((t) => t.title), ['לבדוק']);
      assert.deepStrictEqual(SL.list(doc, { viewer: 'usr_smoke001' }).find((s) => s.name === 'טבלה').config.columns.map((c) => !!c.hidden), [false, true]);
      assert.deepStrictEqual(LSC.list(doc).map((s) => s.url), ['https://jira.example/VT-2']);
    });

    await check('archive restore: an old cancelled version needs a status, then comes back active as the page restores it', async () => {
      const ARCHIVE = require('../../js/model/archive.js');
      const live = path.join(data, 'versions', newFile);
      const doc = JSON.parse(fs.readFileSync(live, 'utf8'));
      doc.meta.status = el({ value: 'cancelled', at: '2026-01-05T08:00:00.000Z' });
      doc.componentSnapshot = { at: '2026-01-05T08:00:00.000Z', environments: [], components: {} };
      fs.mkdirSync(path.join(data, 'archive', '2026'), { recursive: true });
      const archivePath = 'archive/2026/' + newFile;
      fs.writeFileSync(path.join(data, archivePath), JSON.stringify(doc, null, 2));
      fs.rmSync(live);
      const listed = (await rpc.tool('list_archive')).structuredContent;
      assert.ok(listed.versions.some((v) => v.path === archivePath), 'list_archive shows it');
      const refused = (await rpc.tool('restore_archived_version', { path: archivePath })).structuredContent;
      assert.strictEqual(refused.status, 'invalid');
      assert.strictEqual(refused.requiresStatus, true);
      const dry = (await rpc.tool('restore_archived_version', { path: archivePath, status: 'active', dry_run: true })).structuredContent;
      assert.strictEqual(dry.status, 'dry-run');
      assert.ok(!fs.existsSync(live) && fs.existsSync(path.join(data, archivePath)), 'a dry run changes nothing');
      const done = (await rpc.tool('restore_archived_version', { path: archivePath, status: 'active' })).structuredContent;
      assert.strictEqual(done.status, 'saved', JSON.stringify(done));
      assert.ok(fs.existsSync(live) && !fs.existsSync(path.join(data, archivePath)));
      const restored = JSON.parse(fs.readFileSync(live, 'utf8'));
      assert.strictEqual(SCHEMA.classify(JSON.stringify(restored), SCHEMA.maxVersionFor('versions/x.json')).state, 'ok');
      assert.strictEqual(COMPUTE.lifecycleOf(restored.meta.status.value), 'active');
      assert.strictEqual(restored.componentSnapshot, undefined);
      assert.strictEqual(restored.meta.status.note, 'שוחזר מהארכיון');
      assert.strictEqual(ARCHIVE.isArchiveEligible(restored, new Date().toISOString(), 30), false);
    });

    await check('settings tools: a system with an owner, a tag, team positions (a used one stays) and the parameters, as the page model reads them', async () => {
      const file = path.join(data, 'config', 'settings.json');
      const SET = require('../../js/model/settings.js');
      const call = async (name, args, status) => { const x = (await rpc.tool(name, args)).structuredContent; assert.strictEqual(x.status, status, name + ' ' + JSON.stringify(x)); return x; };
      const before = fs.readFileSync(file, 'utf8');
      await call('add_system', { name: 'חדשה', dry_run: true }, 'dry-run');
      assert.strictEqual(fs.readFileSync(file, 'utf8'), before, 'a dry run writes nothing');
      const sys = await call('add_system', { name: 'חיוב' }, 'saved');
      await call('add_system', { name: 'חיוב' }, 'invalid');
      await call('add_system_owner', { systemId: sys.systemId, userId: 'usr_smoke001' }, 'saved');
      assert.deepStrictEqual((await rpc.tool('whoami')).structuredContent.ownedSystems.map((s) => s.id), [sys.systemId]);
      await call('add_tag', { name: 'דחוף' }, 'saved');
      await call('add_tag', { name: 'דחוף' }, 'invalid');
      const pos = await call('add_position', { positionId: 'team_lead', name: 'ראש צוות' }, 'saved');
      const used = await call('delete_position', { positionId: 'dev', rev: pos.rev, confirm: true }, 'invalid');
      assert.strictEqual(used.code, 'in_use'); // the template built above names dev
      await call('delete_position', { positionId: 'team_lead', rev: pos.rev }, 'invalid'); // no confirm
      await call('delete_position', { positionId: 'team_lead', rev: pos.rev, confirm: true }, 'saved');
      await call('set_settings_parameters', { archiveAfterDays: 45, refreshSeconds: 20 }, 'saved');
      await call('set_settings_parameters', { refreshSeconds: 3 }, 'invalid');
      const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
      assert.strictEqual(SCHEMA.classify(JSON.stringify(doc), SCHEMA.maxVersionFor('config/settings.json')).state, 'ok');
      assert.deepStrictEqual(SET.activeProducts(doc).map((p) => p.name), ['עשן', 'חיוב']);
      assert.deepStrictEqual(VA.ownersOf(doc, sys.systemId), ['usr_smoke001']);
      assert.deepStrictEqual(SET.tagsOf(doc).map((t) => t.name), ['דחוף']);
      assert.deepStrictEqual(SET.positionsOf(doc).list.map((r) => r.id), ['qa', 'dev']);
      assert.strictEqual(SET.getArchiveAfterDays(doc), 45);
      assert.strictEqual(SET.getRefreshSeconds(doc), 20);
      assert.deepStrictEqual(SET.validateParams({ archiveAfterDays: doc.archiveAfterDays, refreshSeconds: doc.refreshSeconds }), []);
      assert.ok(!fs.existsSync(path.join(data, 'config', 'permissions.json')), 'no tool ever creates the permissions file');
    });

    await check('library tools: a plan, a form and environments are written and read by the page model', async () => {
      const call = async (name, args, status) => { const x = (await rpc.tool(name, args)).structuredContent; assert.strictEqual(x.status, status, name + ' ' + JSON.stringify(x)); return x; };
      const CL = require('../../js/model/componentLibrary.js');
      const dry = await call('create_component', { kind: 'plan', name: 'תוכנית', dry_run: true }, 'dry-run');
      assert.ok(dry.document);
      const plan = await call('create_component', { kind: 'plan', name: 'תוכנית' }, 'created');
      const sec = await call('add_component_section', { componentId: plan.componentId, label: 'הכנות', columns: [{ label: 'שם', kind: 'text' }] }, 'saved');
      const form = await call('create_component', { kind: 'form', name: 'מידע כללי' }, 'created');
      await call('add_component_field', { componentId: form.componentId, label: 'שלב', type: 'select', options: [{ label: 'א' }, { label: 'ב' }] }, 'saved');
      const env = await call('add_environment', { label: 'פיתוח' }, 'created');
      await call('update_environment', { environmentId: env.environmentId, rev: 1, label: 'QA' }, 'saved');
      const file = (id) => JSON.parse(fs.readFileSync(path.join(data, 'components', id + '.json'), 'utf8'));
      const d = CL.normalize(file(plan.componentId));
      assert.deepStrictEqual(d.sections.map((s) => s.label), ['הכנות']);
      assert.strictEqual(d.sections[0].id, sec.sectionId);
      assert.deepStrictEqual(CL.normalize(file(form.componentId)).fields.map((f) => f.type), ['select']);
      assert.deepStrictEqual(CL.environmentsOf(file('environments')).map((e) => e.label), ['QA']);
    });

    await check('version component tools: a plan with records, general-info values and a copied plan, as the page model reads them', async () => {
      const call = async (name, args, status) => { const x = (await rpc.tool(name, args)).structuredContent; assert.strictEqual(x.status, status, name + ' ' + JSON.stringify(x)); return x; };
      const read = (rel) => JSON.parse(fs.readFileSync(path.join(data, rel), 'utf8'));
      const plan = (await call('create_component', { kind: 'plan', name: 'עלייה' }, 'created')).componentId;
      const sec = (await call('add_component_section', { componentId: plan, label: 'פריסה', columns: [{ label: 'שם', kind: 'text' }, { label: 'כמות', kind: 'number' }] }, 'saved')).sectionId;
      const form = (await call('create_component', { kind: 'form', name: 'מידע' }, 'created')).componentId;
      const def = (await call('get_component_definition', { componentId: plan }, 'ok')).component;
      const [nameCol, qtyCol] = def.sections.find((x) => x.id === sec).columns.map((c) => c.id);
      const envs = CL.visibleEnvironments(CL.environmentsOf(read('components/environments.json')));
      assert.ok(envs.length >= 1, 'the library check left an environment');
      const V = (args) => Object.assign({ file: newFile }, args);
      const dry = await call('add_version_component', V({ componentId: plan, rev: null, dry_run: true }), 'dry-run');
      assert.ok(dry.path && !read('versions/' + newFile).components, 'a dry run writes nothing');
      await call('add_version_component', V({ componentId: plan, rev: null }), 'saved');
      await call('add_version_component', V({ componentId: form, rev: null }), 'saved');
      const rec = await call('add_plan_record', V({ componentId: plan, sectionId: sec, cells: { [nameCol]: 'התקנה', [qtyCol]: 2 }, responsible: 'usr_smoke001' }), 'saved');
      await call('update_plan_record', V({ componentId: plan, recordId: rec.recordId, rev: rec.rev, cells: { [qtyCol]: 4 }, status: { [envs[0].id]: def.statuses[1].id } }), 'saved');
      await call('update_plan_record', V({ componentId: plan, recordId: rec.recordId, rev: rec.rev, cells: { [qtyCol]: 5 } }), 'conflict');
      await call('add_plan_record', V({ componentId: plan, sectionId: sec, cells: { [qtyCol]: 'x' } }), 'invalid');
      await call('set_form_field_value', V({ componentId: form, fieldId: 'fld_basepurp', rev: null, value: { text: 'מטרה' } }), 'saved');
      const link = await call('add_form_row', V({ componentId: form, fieldId: 'fld_baselnks', data: { url: 'https://wiki.example', label: 'ויקי' } }), 'saved');
      const doc = read('versions/' + newFile);
      assert.strictEqual(SCHEMA.classify(JSON.stringify(doc), SCHEMA.maxVersionFor('versions/x.json')).state, 'ok');
      const lib = CL.fromEntries([plan, form].map((id) => ({ file: id + '.json', state: 'ok', doc: read('components/' + id + '.json') })).concat([{ file: 'environments.json', state: 'ok', doc: read('components/environments.json') }]));
      assert.deepStrictEqual(VC.tabs(doc, lib).map((t) => t.id), [plan, form]);
      const saved = PL.records(doc, plan);
      assert.deepStrictEqual(saved.map((r) => [r.id, r.cells[nameCol], r.cells[qtyCol], r.responsible]), [[rec.recordId, 'התקנה', 4, 'usr_smoke001']]);
      assert.strictEqual(PL.statusOf(lib.components[plan].def, saved[0], envs[0].id), def.statuses[1].id);
      assert.deepStrictEqual(PL.progress(doc, plan, lib.components[plan].def, lib.environments).map((p) => [p.done, p.total]), [[1, 1]]);
      const view = (await call('get_version_plan', V({ componentId: plan }), 'ok')).plan;
      assert.strictEqual(view.progress[0].text, PL.progressText(PL.progress(doc, plan, lib.components[plan].def, lib.environments)[0]));
      assert.strictEqual(CF.itemOf(doc, form, CF.BASE_FIELDS[0]).value.data.text, 'מטרה');
      assert.deepStrictEqual(Object.keys(CF.itemOf(doc, form, CF.BASE_FIELDS[1]).value.entries), [link.rowId]);
      // copy the plan into another version of the same template (the page copies the same records with new ids and no statuses)
      const other = (await call('create_version', { productId: 'prd_smoke001', templateId, name: 'עותק', versionNumber: '3.0' }, 'created')).file;
      await call('add_version_component', { file: other, componentId: plan, rev: null }, 'saved');
      const copy = await call('copy_version_plan', { file: other, componentId: plan, sourceFile: newFile }, 'saved');
      assert.strictEqual(copy.added, 1);
      const copied = PL.records(read('versions/' + other), plan);
      assert.deepStrictEqual(copied.map((r) => [r.cells[nameCol], r.cells[qtyCol], r.responsible, Object.keys(r.status).length]), [['התקנה', 4, 'usr_smoke001', 0]]);
      assert.notStrictEqual(copied[0].id, rec.recordId);
      await call('copy_version_plan', { file: other, componentId: plan, sourceFile: newFile, mode: 'replace' }, 'invalid'); // replace needs recordRevs
      const seen = (await call('get_version_plan', { file: other, componentId: plan }, 'ok')).plan.recordRevs;
      await call('copy_version_plan', { file: other, componentId: plan, sourceFile: newFile, mode: 'replace', recordRevs: seen }, 'saved');
      assert.strictEqual(PL.records(read('versions/' + other), plan).length, 1);
      assert.strictEqual(PL.records(read('versions/' + other), plan, { includeHidden: true }).length, 2);
      await call('copy_version_plan', { file: newFile, componentId: plan, sourceFile: newFile }, 'invalid'); // itself
      // cancelled versions refuse every component write (the lock holds with enforcement off)
      await call('cancel_version', { file: other, confirm: true }, 'saved');
      await call('add_plan_record', { file: other, componentId: plan, sectionId: sec }, 'forbidden');
      await call('reactivate_version', { file: other }, 'saved');
    });

    await check('the API logged the MCP write', async () => {
      await sleep(300);
      assert.match(apiLog, /mcp write: user=usr_smoke001 method=createDocument path=templates\/tpl_[a-z0-9]{8}\.json outcome=created/);
      assert.match(apiLog, /mcp write: user=usr_smoke001 method=createDocument path=versions\/prd_smoke001__2\.0__[a-z0-9]{4}\.json outcome=created/);
    });
  } finally {
    if (mcp) { mcp.stdin.end(); mcp.kill(); }
    api.kill();
    await sleep(300);
    fs.rmSync(data, { recursive: true, force: true });
  }
  results.forEach((r) => console.log(r));
  console.log('\nMCP smoke test passed (' + results.length + ' checks)');
}

main().catch((e) => { console.error('MCP smoke test FAILED: ' + (e && e.stack || e)); process.exit(1); });
