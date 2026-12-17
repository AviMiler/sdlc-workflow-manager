// Authorizer (IO side of permissions): the check/finalize hooks storage calls before writing, reading config/permissions.json and config/users.json fresh each time (and the released/cancelled lock of the component paths, applied even with enforcement off); loadPermissions and initialize.
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const E = isNode ? require('../core/elements.js') : root.VT.elements;
  const SCH = isNode ? require('../core/schema.js') : root.VT.schema;
  const PERM = isNode ? require('./permissions.js') : root.VT.permissions;
  const RQ = isNode ? require('./permissionsRequired.js') : root.VT.permissionsRequired;
  const ARC = isNode ? require('./archive.js') : root.VT.archive;
  const TEAM = isNode ? require('../core/team.js') : root.VT.team;
  const PRC = isNode ? require('./permissionsRequiredComponents.js') : root.VT.permissionsRequiredComponents;
  const VC = isNode ? require('./versionComponents.js') : root.VT.versionComponents;
  const CL = isNode ? require('./componentLibrary.js') : root.VT.componentLibrary;

  const PERMS_PATH = 'config/permissions.json';
  const USERS_PATH = 'config/users.json';
  const SETTINGS_PATH = 'config/settings.json';
  const OK = { ok: true };
  const isPlainFile = (name) => typeof name === 'string' && /^[^/\\]+\.json$/.test(name) && name.indexOf('..') === -1;

  /** @param {Object} doc a parsed permissions document @returns {{state:'ok'|'corrupt', doc:Object|null}} a wrong shape counts as corrupt */
  function shapeChecked(doc) {
    return SCH.validateShape('permissions', doc).ok ? { state: 'ok', doc } : { state: 'corrupt', doc: null };
  }

  /** @param {{readJson:Function}} io @returns {Promise<{state:'ok'|'missing'|'corrupt'|'unreadable'|'newer', doc:Object|null}>} the permissions file, classified */
  async function readPermissions(io) {
    const r = await io.readJson(PERMS_PATH);
    return r.state === 'ok' ? shapeChecked(r.doc) : { state: r.state, doc: null };
  }

  /**
   * @param {{readJson:Function}} store storage API (or its io) @returns {Promise<{state:'ok'|'missing'|'corrupt'|'unreadable'|'newer', doc:Object|null}>}
   * state feeds PERM.enforcementOf: missing = no permissions, anything unreadable or wrongly shaped locks.
   */
  function loadPermissions(store) {
    return readPermissions(store);
  }

  /** @returns {string} a short English description of what was refused (the UI builds the Hebrew message from `denied`) */
  function describe(denied) {
    return 'Permission denied: ' + denied.map((d) => d.path + ' (' + (d.objects.length ? 'needs ' + d.objects.join(' or ') : d.reason) + ')').join('; ');
  }

  /** Replaces {ref:'version'} scopes by the real scope of the version file they name (every other field of the alternative is kept); an unreadable or oddly named file drops that alternative. */
  async function resolveRefs(required, io) {
    const cache = {};
    const scopeFor = async (file) => {
      if (!isPlainFile(file)) return null;
      if (!(file in cache)) {
        const r = await io.readJson('versions/' + file);
        cache[file] = r.state === 'ok' ? PERM.scopeOfVersion(r.doc) : null;
      }
      return cache[file];
    };
    for (const req of required.requirements) {
      const kept = [];
      for (const a of req.anyOf) {
        if (!(a.scope && a.scope.ref === 'version')) { kept.push(a); continue; }
        const scope = await scopeFor(a.scope.file);
        if (scope) kept.push(Object.assign({}, a, { scope }));
      }
      req.anyOf = kept;
    }
  }

  /** @returns {boolean} the two version documents are identical, an archive copy's component snapshot aside (it is added at archiving and dropped at restore) */
  const sameVersion = (a, b) => E.contentEquals(CL.withoutSnapshot(a), CL.withoutSnapshot(b));

  /** @returns {boolean} the two version documents are identical except for meta.status (the only thing a restore may change) and the archive copy's component snapshot */
  function equalExceptStatus(archived, doc) {
    const strip = (d) => { const c = E.deepClone(CL.withoutSnapshot(d)); if (c && c.meta) delete c.meta.status; return c; };
    return E.contentEquals(strip(archived), strip(doc));
  }

  /** @param {{readJson:Function}} io @returns {Promise<Object|null>} config/settings.json when it reads fine (it holds the system owners), else null: no owners, fail closed */
  async function readSettings(io) {
    const r = await io.readJson(SETTINGS_PATH);
    return r.state === 'ok' ? r.doc : null;
  }

  /**
   * @param {Object} tpl a (read) template document
   * @returns {{stages:Object, items:Object, stageDefs:Object, itemDefs:Object, components:Object}} components: the content of its visible component list entries (a new version carries exactly them); stages: id -> true; items: id -> {performers} (the template's performers as "all" or a position list), null for a display-only field,
   *   {damaged:true} for a field whose performers are unreadable (a version cannot be created from it); stageDefs / itemDefs: id -> the content of the template's def (a new version must carry exactly it)
   */
  function templatePerformers(tpl) {
    const out = { stages: {}, items: {}, stageDefs: {}, itemDefs: {}, components: VC.visibleContent(tpl) };
    const plain = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
    (Array.isArray(tpl.stages) ? tpl.stages : []).filter(plain).forEach((s) => {
      out.stages[s.id] = true;
      out.stageDefs[s.id] = plain(s.def) ? E.contentOf(s.def) : null;
      (Array.isArray(s.items) ? s.items : []).filter(plain).forEach((i) => {
        out.itemDefs[i.id] = plain(i.def) ? E.contentOf(i.def) : null;
        const spec = TEAM.performersSpec(i);
        out.items[i.id] = spec.damaged ? { damaged: true } : spec.mode === 'none' ? null : { performers: spec.mode === 'all' ? 'all' : spec.positions };
      });
    });
    return out;
  }

  /** What the other copy of a version on disk says, for the archive/restore moves (the document an actor hands in is never trusted for scope). @returns {Promise<Object>} see permissionsRequired.requiredForDocument facts */
  async function gatherFacts(op, path, doc, io) {
    const kind = RQ.fileKind(path);
    const file = path.split('/').pop();
    const facts = {};
    try {
      if (op === 'remove' && kind === 'version' && doc && doc.meta && doc.meta.status) {
        const copy = await io.readJson(ARC.archivePathFor(file, doc));
        facts.archiveCopyEqual = copy.state === 'ok' && sameVersion(copy.doc, doc);
      } else if (op === 'remove' && kind === 'archivedVersion') {
        const live = await io.readJson('versions/' + file);
        facts.liveCopyMatchesArchive = live.state === 'ok' && !!doc && equalExceptStatus(doc, live.doc);
      } else if (op === 'create' && kind === 'version') {
        facts.templateExists = false; // fail closed: only a readable, matching, visible template clears it
        const origin = doc && doc.origin && typeof doc.origin.templateId === 'string' ? doc.origin.templateId : '';
        if (/^[A-Za-z0-9_-]+$/.test(origin)) {
          const tpl = await io.readJson('templates/' + origin + '.json');
          facts.templateExists = tpl.state === 'ok' && tpl.doc.id === origin && !!tpl.doc.def && !tpl.doc.def.hidden;
          if (facts.templateExists) facts.templatePerformers = templatePerformers(tpl.doc);
        }
        facts.archiveNameTaken = true; // fail closed: only a complete scan clears it (a listing error leaves it true)
        let dirs = [];
        try { dirs = await io.list('archive'); } catch (e) { if (!e || e.name !== 'NotFoundError') throw e; }
        let taken = false;
        for (const d of dirs.filter((x) => x.kind === 'directory')) {
          if ((await io.readJson('archive/' + d.name + '/' + file)).state !== 'missing') { taken = true; break; }
        }
        facts.archiveNameTaken = taken;
      } else if (op === 'write' && kind === 'archivedVersion') {
        const live = await io.readJson('versions/' + file);
        facts.liveCopyEqual = live.state === 'ok' && sameVersion(live.doc, doc);
      } else if (op === 'write' && kind === 'version') {
        facts.archiveCopySameId = false;
        facts.archiveContentMatches = false;
        facts.liveExists = (await io.readJson(path)).state !== 'missing';
        const dirs = (await io.list('archive')).filter((d) => d.kind === 'directory');
        for (const d of dirs) {
          const copy = await io.readJson('archive/' + d.name + '/' + file);
          if (copy.state === 'ok' && doc && copy.doc.id === doc.id) { facts.archiveCopySameId = true; facts.archiveScope = PERM.scopeOfVersion(copy.doc); facts.archiveContentMatches = equalExceptStatus(copy.doc, doc); facts.archiveStatus = copy.doc.meta && copy.doc.meta.status ? copy.doc.meta.status.value : undefined; break; }
        }
      }
    } catch (e) { /* a listing/read failure leaves the fact false: the operation is refused */ }
    return facts;
  }

  /**
   * The authorizer storage installs (SPEC 5.2א): decides each write from the document on disk, the actor and the permissions files; the UI only mirrors it.
   * Hooks follow storage.Authorizer. check: no permissions file or enforcement off -> allowed; a locked state (corrupt/newer/misshapen file) or unmet requirements -> refused,
   * except writes that are exempt by shape (self-registration, claim, own name, archive moves, bootstrap). The version managers come from the version file, the
   * system owners from config/settings.json (read fresh each time), the performers of fields and the team from the stored (fresh) version.
   * finalize: the lockout guard on the merged permissions/users document.
   * @returns {{check:Function, finalize:Function}}
   */
  function createAuthorizer() {
    async function check(req) {
      const io = req.io;
      // מ12: a released or cancelled version keeps its components read-only for everyone, also with enforcement off or no permissions file (like the approvals, which are always checked)
      const locked = req.op === 'save' && RQ.fileKind(req.path) === 'version' ? PRC.lockedPaths(req.dirty, req.fresh) : [];
      if (locked.length) {
        const denied = locked.map((path) => ({ path, objects: [], reason: 'locked-version' }));
        return { ok: false, reason: 'locked-version', denied, error: 'Refused: the version is released or cancelled, its components are read-only (' + locked.join(', ') + ')' };
      }
      const perms = req.op === 'save' && req.path === PERMS_PATH ? shapeChecked(req.fresh) : await readPermissions(io);
      const mode = PERM.enforcementOf(perms.doc, perms.state);
      if (mode === 'off') return OK;
      const required = req.op === 'save'
        ? RQ.requiredObjects(req.dirty, req.fresh, { file: req.path, actor: req.actor })
        : RQ.requiredForDocument(req.op, req.path, req.doc, { actor: req.actor, facts: await gatherFacts(req.op, req.path, req.doc, io) });
      if (!required.requirements.length && !required.invalid.length) return OK;
      if (mode === 'locked') return { ok: false, reason: 'locked', denied: [], error: 'Permissions are locked: config/permissions.json is ' + (perms.state === 'ok' ? 'invalid' : perms.state) };
      const usersDoc = req.path === USERS_PATH && req.op === 'save' ? req.fresh : (await io.readJson(USERS_PATH)).doc || null;
      const user = PERM.userRecord(usersDoc, req.actor && req.actor.id);
      const settings = req.path === SETTINGS_PATH && req.op === 'save' ? req.fresh : await readSettings(io);
      await resolveRefs(required, io);
      const verdict = RQ.evaluate(required, user, { perms: perms.doc, enforcement: mode, settings, usersDoc });
      if (verdict.ok) return OK;
      // say WHY when the cause is not the user: the owners could not be read, so no manager/owner tier can be confirmed
      if (settings === null) verdict.denied.forEach((d) => { if (d.objects.some((o) => o === '@manager' || o === '@owner')) d.cause = 'settings-unreadable'; });
      const reason = verdict.denied.some((d) => d.reason === 'unknown-path') ? 'unknown-path' : 'forbidden';
      return { ok: false, reason, denied: verdict.denied, error: describe(verdict.denied) };
    }

    async function finalize(req) {
      if (req.path !== PERMS_PATH && req.path !== USERS_PATH) return OK;
      const isPerms = req.path === PERMS_PATH;
      const other = isPerms ? await req.io.readJson(USERS_PATH) : await readPermissions(req.io);
      const permsBefore = isPerms ? req.fresh : other.doc;
      const usersOther = other.doc || null;
      const r = PERM.checkInvariants({
        permsBefore, permsAfter: isPerms ? req.merged : other.doc,
        usersBefore: isPerms ? usersOther : req.fresh, usersAfter: isPerms ? usersOther : req.merged
      });
      if (r.ok) return OK;
      const denied = [{ path: req.path, objects: ['permissions.manage'], reason: r.reason }];
      return { ok: false, reason: 'lockout', denied, error: 'Refused: ' + (r.reason === 'last-holder' ? 'this would remove the last active holder of permissions.manage' : 'enforcement cannot be on without an active holder of permissions.manage') };
    }

    return { check, finalize };
  }

  /**
   * The explicit "set up permissions" action: creates config/permissions.json (seeded, enforcement off) and upgrades settings.json and users.json to schemaVersion 2.
   * Safe to run again. Nothing is upgraded when the permissions file could not be created.
   * @param {{createDocument:Function, migrate:Function}} store @param {{id:string,name:string}} actor @param {string} now ISO timestamp
   * @returns {Promise<{permissions:'created'|'exists'|'failed'|'forbidden', settings:string, users:string}>} settings/users: migrated | current | missing | corrupt | failed | skipped
   */
  async function initialize(store, actor, now) {
    const created = await store.createDocument(PERMS_PATH, PERM.seedPermissions(actor, now), { actor });
    if (created.status === 'failed' || created.status === 'forbidden') return { permissions: created.status, settings: 'skipped', users: 'skipped' };
    const settings = await store.migrate('config/settings.json');
    const users = await store.migrate(USERS_PATH);
    return { permissions: created.status, settings: settings.status, users: users.status };
  }

  const api = { createAuthorizer, loadPermissions, initialize };
  const VT = (root.VT = root.VT || {});
  VT.authorize = api;
  if (isNode) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
