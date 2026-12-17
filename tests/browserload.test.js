// Loads every js/ module as a classic script in a bare "window" context (no require/module) to prove the no-ES-modules browser path works.
'use strict';
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('./helpers/harness.js');

const ORDER = [
  'core/ids', 'core/team', 'core/urls', 'core/elements', 'core/paths', 'core/merge', 'core/session', 'core/schema', 'core/storage',
  'model/listTypes', 'model/fieldTypes', 'model/compute', 'model/sideLists', 'model/componentKinds', 'model/componentLibrary', 'model/versionComponents', 'model/rules', 'model/templates', 'model/fieldConfig', 'model/structure',
  'model/defaults', 'model/users', 'model/settings', 'model/config', 'model/identity', 'model/csv', 'model/componentPlan', 'model/componentForm', 'model/componentSummary', 'model/versions', 'model/linkedScreens', 'model/archive',
  'model/managerGrants', 'model/permissions', 'model/versionAccess', 'model/permissionsRequiredSideLists', 'model/permissionsRequiredComponents', 'model/permissionsRequiredAccess', 'model/permissionsRequired', 'model/permissionsAdmin', 'model/authorize',
  'ui/dom', 'ui/format', 'ui/router', 'ui/saveFlow'
];

function loadAll() {
  const win = {};
  const ctx = vm.createContext({ window: win, console });
  ORDER.forEach((f) => {
    const file = path.join(__dirname, '..', 'js', f + '.js');
    vm.runInContext(fs.readFileSync(file, 'utf8'), ctx, { filename: file });
  });
  return win.VT;
}

test('all modules load in the documented order and register on window.VT', () => {
  const VT = loadAll();
  ['ids', 'team', 'urls', 'elements', 'paths', 'merge', 'session', 'schema', 'storage', 'listTypes', 'fieldTypes', 'compute', 'rules', 'templates', 'defaults',
    'users', 'settings', 'csv', 'versions', 'linkedScreens', 'archive', 'managerGrants', 'permissions', 'versionAccess', 'sideLists', 'permissionsRequiredSideLists', 'permissionsRequiredComponents', 'componentKinds', 'componentLibrary', 'versionComponents', 'componentPlan', 'componentForm', 'componentSummary', 'permissionsRequiredAccess', 'permissionsRequired', 'permissionsAdmin', 'authorize', 'fieldConfig', 'structure', 'config', 'identity', 'dom', 'format', 'saveFlow'].forEach((n) => assert.ok(VT[n], 'VT.' + n));
});

test('the browser build works end to end: default template -> version -> session edit -> summary', () => {
  const VT = loadAll();
  const actor = { id: 'usr_dana0001', name: 'דנה' };
  const now = '2026-11-30T09:00:00.000Z';
  const tpl = VT.defaults.buildDefaultTemplates(now)[0].doc;
  const doc = VT.versions.createVersionFromTemplate(tpl, { name: 'x', versionNumber: '1.0', productId: 'prd_a1b2c3d4', plannedRelease: '2026-12-20' }, actor, now);
  const s = VT.session.createSession(doc, { actor, now: () => now });
  s.patch('meta.notes', { value: 'hello' });
  assert.strictEqual(s.dirtyPaths().length, 1);
  const row = VT.versions.summarize(s.working, { productName: (i) => i, userName: (i) => i }, now);
  assert.strictEqual(row.progressPercent, 0);
  assert.strictEqual(VT.csv.versionCsv(s.working, { userName: (i) => i, roleName: (i) => i }).charCodeAt(0), 0xfeff);
});
