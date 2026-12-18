// Permission parity recorder (docs/SERVER_PLAN.md §6, §11, §12): wraps the JS permission rules (users, team, managerGrants, permissions, versionAccess, permissionsRequired* incl. the side-list and component content checks, the component list and lock, the archive path, the release gate, the risk rule, the authorizer hooks), runs the permission test files, and returns every distinct call with its JSON input, its result re-computed from that JSON input, and whether it reached phase-B2 logic (side lists, component library, archive facts).
'use strict';
const path = require('node:path');
const { AsyncLocalStorage } = require('node:async_hooks');

const ROOT = path.join(__dirname, '..', '..');
const load = (p) => require(path.join(ROOT, p));

/** The test files whose calls become fixtures: the B1 suites, the B2 suites (side lists, components, archive moves, version creation) and the acceptance suites. */
const TEST_FILES = [
  'permissions', 'requiredObjects', 'requiredObjectsTeam', 'versionAccess', 'team', 'managerGrants', 'managerGrantsAuthorizer', 'users', 'authorize', 'authorizeBypass',
  'authorizeOwners', 'storageAuthorizer', 'pathsAccess', 'acceptancePermissions', 'acceptanceVersionTeam',
  'componentAuthorize', 'componentFormAuthorize', 'sideListsPermissions', 'riskRuleTemplate', 'templateDelete',
  'archive', 'componentModel', 'componentFormModel', 'componentPlanCopy', 'sideListsScope', 'sideListsCore', 'acceptance'
];

/** module key -> [file, recorded function names, fixture group] */
const RECORDED = {
  users: ['js/model/users.js', ['statusOf', 'positionsOf'], 'model'],
  team: ['js/core/team.js', ['usersAt', 'performersSpec', 'validatePerformers', 'teamKey', 'parseTeamKey', 'teamIndex', 'positionsOfDoc', 'stagePositions', 'unstaffedPositions', 'performersOf',
    'waitingFor', 'lockedCount', 'fieldCount', 'itemsWithoutPerformers', 'specAllows', 'slotAllows', 'canPerform', 'approvalModeOf', 'isSlotted', 'slotKeys', 'canActForSlot', 'isApproved', 'isRejected'], 'model'],
  managerGrants: ['js/model/managerGrants.js', ['grantsOf', 'isGranted', 'validate', 'content'], 'model'],
  permissions: ['js/model/permissions.js', ['seedPermissions', 'enforcementOf', 'userRecord', 'effectiveObjects', 'withImplied', 'impliedBy', 'isProductMember', 'scopeOfVersion', 'can', 'activeHolders', 'checkInvariants'], 'model'],
  versionAccess: ['js/model/versionAccess.js', ['ownersOf', 'managersOf', 'malformedOwners', 'malformedManagers', 'isMine', 'tierAllows', 'ownsAny', 'isManager', 'canManageTeam', 'isOwner', 'canPerform', 'canActForSlot'], 'model'],
  access: ['js/model/permissionsRequiredAccess.js', ['legacyKeyViolation', 'modeOfDef', 'itemNode', 'effectiveDef', 'effectivePerformers', 'comboViolation', 'addAccessOk'], 'model'],
  rules: ['js/model/rules.js', ['checkStatusChange'], 'model'],
  compute: ['js/model/compute.js', ['isRiskRule'], 'model'],
  components: ['js/model/permissionsRequiredComponents.js', ['libraryFileKind', 'entryOk', 'recordOk', 'fieldValueOk', 'fieldRowOk', 'defOk', 'fieldOk', 'sectionOk', 'statusesOk', 'envOk',
    'lockedPaths', 'templateDocOk', 'newVersionOk', 'snapshotOk'], 'model'],
  sideLists: ['js/model/permissionsRequiredSideLists.js', ['startsEmpty', 'configOk', 'columnOk', 'optionsOk'], 'model'],
  versionComponents: ['js/model/versionComponents.js', ['isListed', 'isLocked', 'visibleContent'], 'model'],
  componentLibrary: ['js/model/componentLibrary.js', ['withoutSnapshot'], 'model'],
  archive: ['js/model/archive.js', ['archivePathFor'], 'model'],
  required: ['js/model/permissionsRequired.js', ['fileKind', 'requiredObjects', 'requiredForDocument', 'evaluate'], 'required']
};

const CONFIG_READS = ['config/permissions.json', 'config/users.json', 'config/settings.json'];
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const has = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);

/** Arguments as JSON: a top-level undefined is kept as {$undef:true} (JSON would turn it into null). */
const encodeArgs = (args) => args.map((a) => (a === undefined ? { $undef: true } : clone(a)));
const decodeArgs = (args) => args.map((a) => (a && typeof a === 'object' && !Array.isArray(a) && a.$undef === true ? undefined : clone(a)));

/** @returns {{value?:*}|{throws:{name:string,message:string}}} */
function capture(fn) {
  try { return { value: clone(fn()) }; } catch (e) { return { throws: { name: e.name, message: e.message } }; }
}

/** A deterministic Math.random for the recording run, so fixture files do not change between runs. */
function seededRandom(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/**
 * Runs the test files with every recorded function wrapped.
 * @returns {Promise<{model:Object[], required:Object[], authorizer:Object[], tests:{passed:number, failed:number}}>}
 */
async function permissionCases() {
  const als = new AsyncLocalStorage();
  const groups = { model: [], required: [], authorizer: [] };
  const seen = new Set();
  const restore = [];
  const RQ = load('js/model/permissionsRequired.js');

  /** Marks the current top-level call (and its parents) as having reached B2 logic. */
  const touchB2 = () => { for (let c = als.getStore(); c; c = c.parent) c.b2 = true; };
  const frame = () => als.getStore() || null;
  const replaying = () => { for (let c = frame(); c; c = c.parent) if (c.replay) return true; return false; };

  const patch = (obj, name, wrapped) => { const orig = obj[name]; restore.push(() => { obj[name] = orig; }); obj[name] = wrapped; return orig; };

  // ----- B2 detectors: the side-list and component rule functions, when their answer can matter -----
  const PRC = load('js/model/permissionsRequiredComponents.js');
  const SLR = load('js/model/permissionsRequiredSideLists.js');
  const touching = (obj, name, when) => {
    const orig = obj[name];
    patch(obj, name, function (...args) { const r = orig.apply(this, args); if (!when || when(args, r)) touchB2(); return r; });
  };
  ['sideListRequirement', 'startsEmpty'].forEach((n) => touching(SLR, n));
  ['versionRequirement', 'templateRequirement', 'libraryRequirement', 'createRequirement', 'newVersionOk'].forEach((n) => touching(PRC, n));
  touching(PRC, 'lockedPaths', (args, r) => r.length > 0);
  touching(PRC, 'templateDocOk', (args) => has(args[0], 'components'));
  touching(PRC, 'snapshotOk', () => { const f = frame(); return !!f && f.kind === 'archivedVersion'; });

  // ----- recorded pure functions -----
  for (const [mod, [file, names, group]] of Object.entries(RECORDED)) {
    const m = load(file);
    for (const name of names) {
      const orig = m[name];
      if (typeof orig !== 'function') throw new Error('not a function: ' + mod + '.' + name);
      patch(m, name, function (...args) {
        if (replaying()) return orig.apply(this, args);
        const args0 = encodeArgs(args);
        const kind = (name === 'requiredObjects' && args[2] && typeof args[2].file === 'string') ? RQ.fileKind(args[2].file) : (name === 'requiredForDocument' && typeof args[1] === 'string' ? RQ.fileKind(args[1]) : undefined);
        const ctx = { parent: frame(), b2: false, kind };
        const result = als.run(ctx, () => orig.apply(this, args));
        const key = mod + '.' + name + JSON.stringify(args0);
        if (!seen.has(key)) {
          seen.add(key);
          const rctx = { parent: null, replay: true, b2: false, kind };
          const out = als.run(rctx, () => capture(() => orig.apply(null, decodeArgs(args0))));
          groups[group].push(Object.assign({ fn: mod + '.' + name, args: args0 }, out, ctx.b2 ? { b2: true } : {}));
        }
        return result;
      });
    }
  }

  // ----- the authorizer hooks, with the files they read -----
  const AUTH = load('js/model/authorize.js');
  const origCreate = AUTH.createAuthorizer;
  const wrapHook = (hook, fn) => async (req) => {
    if (replaying()) return fn(req);
    const reads = {};
    const lists = {};
    const io = {
      readJson: async (p) => { const r = await req.io.readJson(p); reads[p] = clone(r); return r; },
      list: async (d) => {
        try { const r = await req.io.list(d); lists[d] = { value: clone(r) }; return r; } catch (e) { lists[d] = { throws: { name: e.name, message: e.message } }; throw e; }
      }
    };
    const shown = clone({ op: req.op, path: req.path, actor: req.actor, dirty: req.dirty, fresh: req.fresh, doc: req.doc, merged: req.merged });
    const ctx = { parent: null, b2: false, kind: typeof req.path === 'string' ? RQ.fileKind(req.path) : undefined };
    const result = await als.run(ctx, () => fn(Object.assign({}, req, { io })));
    const b2 = ctx.b2 || Object.keys(lists).length > 0 || Object.keys(reads).some((p) => CONFIG_READS.indexOf(p) === -1);
    const key = hook + JSON.stringify([shown, reads, lists]);
    if (!seen.has(key)) {
      seen.add(key);
      const replayIo = {
        readJson: async (p) => clone(has(reads, p) ? reads[p] : { state: 'missing' }),
        list: async (d) => {
          const l = lists[d];
          if (!l || l.throws) { const e = new Error(l ? l.throws.message : 'Not found: ' + d); e.name = l ? l.throws.name : 'NotFoundError'; throw e; }
          return clone(l.value);
        }
      };
      let out;
      try {
        out = { value: clone(await als.run({ parent: null, replay: true, b2: false, kind: ctx.kind }, () => fn(Object.assign(clone(shown), { io: replayIo })))) };
      } catch (e) {
        out = { throws: { name: e.name, message: e.message } };
      }
      groups.authorizer.push(Object.assign({ fn: 'authorize.' + hook, req: shown, reads, lists }, out, b2 ? { b2: true } : {}));
    }
    return result;
  };
  patch(AUTH, 'createAuthorizer', function () {
    const a = origCreate();
    return { check: wrapHook('check', a.check), finalize: wrapHook('finalize', a.finalize) };
  });

  // ----- run the tests -----
  const random = Math.random;
  Math.random = seededRandom(20261218);
  let res;
  try {
    const harness = load('tests/helpers/harness.js');
    for (const f of TEST_FILES) {
      harness.setCurrentFile(f);
      load('tests/' + f + '.test.js');
    }
    res = await harness.runAll();
  } finally {
    Math.random = random;
    restore.reverse().forEach((r) => r());
  }
  if (res.failed) {
    res.failures.forEach((f) => console.error('FAIL ' + f.name + ': ' + (f.error && f.error.message)));
    throw new Error(res.failed + ' instrumented test(s) failed: fixtures not written');
  }
  return Object.assign(groups, { tests: { passed: res.passed, failed: res.failed } });
}

module.exports = { permissionCases, TEST_FILES };
