// Permissions requirement mapping (pure): which catalog objects a dirty map or a whole-file operation needs, which writes are exempt (bootstrap, self-service, archive moves), and evaluate().
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const E = isNode ? require('../core/elements.js') : root.VT.elements;
  const P = isNode ? require('../core/paths.js') : root.VT.paths;
  const R = isNode ? require('./rules.js') : root.VT.rules;
  const D = isNode ? require('./defaults.js') : root.VT.defaults;
  const U = isNode ? require('./users.js') : root.VT.users;
  const PERM = isNode ? require('./permissions.js') : root.VT.permissions;

  /**
   * @typedef {{object:string, scope:Object|null}} Alternative one acceptable object in a scope (null = global; {ref:'version', file, productId} is resolved by the authorizer)
   * @typedef {{path:string, anyOf:Alternative[], position?:string, gate?:'blocked'}} Requirement all of a result's requirements must hold; inside one, any alternative will do
   * @typedef {{requirements:Requirement[], exempt:{path:string, reason:string}[], invalid:{path:string, reason:string}[]}} RequiredResult
   * invalid = a path or operation that no one may do through this route (always denied when enforcement is on)
   */

  const META_EDIT_FIELDS = ['name', 'versionNumber', 'versionType', 'plannedRelease', 'jiraLink', 'notes', 'releaseManager'];
  const has = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
  const alt = (object, scope) => ({ object, scope: scope === undefined ? null : scope });
  const isEmptyList = (v) => v === undefined || (Array.isArray(v) && v.length === 0);
  const isText = (v) => typeof v === 'string' && v !== '';
  const newResult = () => ({ requirements: [], exempt: [], invalid: [] });

  /** @param {string} path @returns {'version'|'archivedVersion'|'template'|'settings'|'users'|'permissions'|'unknown'} what kind of tool file a path is (exact shapes only) */
  function fileKind(path) {
    if (/^versions\/[^/]+\.json$/.test(path)) return 'version';
    if (/^archive\/\d{4}\/[^/]+\.json$/.test(path)) return 'archivedVersion';
    if (/^templates\/[^/]+\.json$/.test(path)) return 'template';
    if (path === 'config/settings.json') return 'settings';
    if (path === 'config/users.json') return 'users';
    if (path === 'config/permissions.json') return 'permissions';
    return 'unknown';
  }

  /** An element's content must not carry metadata or child entries: those would overwrite who/when/rev or smuggle rows (votes) past their own paths. */
  function hasForbiddenKeys(content) {
    if (!content || typeof content !== 'object' || Array.isArray(content)) return false;
    return E.META_KEYS.some((k) => has(content, k)) || has(content, 'entries');
  }

  /**
   * A whole stage/item add (what structure add/duplicate/pull produce) is accepted only as a real add (baseRev null, so the merge never overwrites an existing element)
   * with no metadata keys at its top level. A stage has no items (they arrive as their own item paths).
   */
  function isPlainAdd(p, entry) {
    const c = entry.newContent;
    if (entry.baseRev !== null || !c || typeof c !== 'object' || Array.isArray(c) || E.META_KEYS.some((k) => has(c, k))) return false;
    return p.kind === 'stage' ? isEmptyList(c.items) : true;
  }

  /**
   * What the value folded into a whole item add needs. An empty value (add, duplicate, pull) needs nothing extra; anything filled in (the session folds later fills of a pending add into it)
   * also needs version.fill, and a decision or a vote also needs the field's position, exactly as the value and entry paths do.
   * @returns {Requirement[]|null} extra requirements, or null when the content cannot be accepted (a vote of a role the field does not list, an approval without a role)
   */
  function foldedValueRequirements(path, item, V) {
    const v = item.value;
    if (v === undefined) return [];
    if (!v || typeof v !== 'object') return null;
    const entries = v.entries && typeof v.entries === 'object' ? v.entries : {};
    if (E.isEmptyValueContent(v) && Object.keys(entries).length === 0) return [];
    const fill = (position) => Object.assign({ path, anyOf: [alt('version.fill', V)] }, position ? { position } : {});
    const out = [fill()];
    const def = item.def && typeof item.def === 'object' ? item.def : {};
    const cfg = def.config || {};
    if (def.type === 'approval' && v.data && v.data.decision !== undefined) {
      if (!cfg.role) return null;
      out.push(fill(cfg.role));
    }
    if (def.type === 'gonogo') {
      const keys = Object.keys(entries).filter((k) => entries[k] && entries[k].data && entries[k].data.vote !== undefined);
      if (keys.some((k) => (cfg.roles || []).indexOf(k) === -1)) return null;
      keys.forEach((k) => out.push(fill(k)));
    }
    return out;
  }

  const rank = (path) => (/^(stage|user):[a-z0-9_]+$/.test(path) ? 0 : /^item:[a-z0-9_]+$/.test(path) ? 1 : 2);

  /** The document as it would look with the dirty edits applied on top of `fresh` (no conflict handling: only used to preview the release gate). */
  function previewApply(fresh, dirty, actor) {
    const doc = E.deepClone(fresh);
    Object.keys(dirty).sort((a, b) => rank(a) - rank(b)).forEach((path) => {
      try {
        const entry = dirty[path];
        const p = P.parsePath(path);
        if (p.kind === 'scalar') { doc[p.name] = entry.newContent; return; }
        if (p.whole && entry.baseRev === null) { P.addWhole(doc, path, E.deepClone(entry.newContent), entry.parent); return; }
        const existing = P.getAt(doc, path);
        if (!existing) { P.setAt(doc, path, E.newElement(entry.newContent, actor || { id: '', name: '' }, '')); return; }
        const next = Object.assign({}, existing);
        Object.keys(next).forEach((k) => { if (E.META_KEYS.indexOf(k) === -1 && k !== 'entries') delete next[k]; });
        P.setAt(doc, path, Object.assign(next, E.deepClone(entry.newContent)));
      } catch (e) { /* an unparsable path is reported separately */ }
    });
    return doc;
  }

  function changedKeys(oldContent, newContent) {
    const a = oldContent || {};
    const b = newContent || {};
    return Object.keys(Object.assign({}, a, b)).filter((k) => !E.contentEquals(a[k], b[k]));
  }

  // --- version files ---------------------------------------------------------------------------------------------------------

  const decisionOf = (content) => (content && content.data ? content.data.decision : undefined);
  const voteOf = (content) => (content && content.data ? content.data.vote : undefined);
  const withoutUrl = (def) => { const c = E.deepClone(def) || {}; if (c.config && typeof c.config === 'object') delete c.config.url; return c; };

  /** An embed field whose only change is config.url is a screens edit, not a structure edit. */
  function isUrlOnlyEmbedEdit(fresh, itemId, newDef) {
    const f = P.findItem(fresh, itemId);
    if (!f || f.item.def.type !== 'embed' || !newDef || newDef.type !== 'embed') return false;
    return E.contentEquals(withoutUrl(E.contentOf(f.item.def)), withoutUrl(newDef));
  }

  function statusRequirements(res, path, entry, V, fresh, dirty, actor) {
    const value = entry.newContent && entry.newContent.value;
    if (value !== 'released') { res.requirements.push({ path, anyOf: [alt('version.status.set', V)] }); return; }
    res.requirements.push({ path, anyOf: [alt('version.release', V)] });
    const gate = R.checkStatusChange(previewApply(fresh, dirty, actor), 'released');
    if (!gate.allowed) res.requirements.push({ path, anyOf: [], gate: 'blocked' });
    else if (gate.needsConfirm) res.requirements.push({ path, anyOf: [alt('version.gate.override', V)] });
  }

  /**
   * The definition that decides who may decide a field: the stored one when it is already an approval/go-no-go field (a def edit in the same save cannot loosen it),
   * otherwise the def the same save writes, so retyping a field and filling a decision in one save does not skip the position check.
   */
  function decisionDef(fresh, dirty, itemId) {
    const f = P.findItem(fresh, itemId);
    const stored = f ? f.item.def : null;
    if (isDecisionDef(stored)) return stored;
    const pending = dirty['item:' + itemId + '.def'];
    return pending && isDecisionDef(pending.newContent) ? pending.newContent : stored;
  }

  const isDecisionDef = (d) => !!d && (d.type === 'approval' || d.type === 'gonogo');

  function valueRequirement(res, path, p, entry, fresh, V, dirty) {
    const req = { path, anyOf: [alt('version.fill', V)] };
    const f = P.findItem(fresh, p.itemId);
    const retype = dirty['item:' + p.itemId + '.def'];
    if (f && retype && retype.newContent && retype.newContent.type !== f.item.def.type && (isDecisionDef(f.item.def) || isDecisionDef(retype.newContent))) {
      res.invalid.push({ path, reason: 'forbidden-content' }); // retyping a decision field and filling it in one save: whose position applies is ambiguous, so it takes two saves
      return;
    }
    const def = decisionDef(fresh, dirty, p.itemId) || {};
    if (f && p.kind === 'itemValue' && def.type === 'approval') {
      const before = f.item.value ? decisionOf(E.contentOf(f.item.value)) : undefined;
      if (decisionOf(entry.newContent) !== before) {
        const role = (def.config || {}).role;
        if (!role) { res.invalid.push({ path, reason: 'no-approval-role' }); return; }
        req.position = role;
      }
    }
    if (f && p.kind === 'entry' && def.type === 'gonogo') {
      const old = f.item.value && f.item.value.entries && has(f.item.value.entries, p.key) ? E.contentOf(f.item.value.entries[p.key]) : undefined;
      if (voteOf(entry.newContent) !== voteOf(old)) {
        if (((def.config || {}).roles || []).indexOf(p.key) === -1) { res.invalid.push({ path, reason: 'role-not-configured' }); return; }
        req.position = p.key;
      }
    }
    res.requirements.push(req);
  }

  function memberRequirement(res, path, p, entry, fresh, dirty, V) {
    const rmDirty = dirty['meta.releaseManager'];
    const manager = rmDirty && rmDirty.newContent ? rmDirty.newContent.value : fresh.meta && fresh.meta.releaseManager ? fresh.meta.releaseManager.value : undefined;
    const c = entry.newContent || {};
    if (!P.getAt(fresh, path) && entry.baseRev === null && c.via === 'releaseManager' && !c.hidden && p.key === manager) {
      res.exempt.push({ path, reason: 'release-manager-member' });
      return;
    }
    res.requirements.push({ path, anyOf: [alt('members.manage', V), alt('permissions.manage', null)] });
  }

  function versionPath(res, path, p, entry, fresh, dirty, ctx, V) {
    const need = (object) => res.requirements.push({ path, anyOf: [alt(object, V)] });
    switch (p.kind) {
      case 'meta':
        if (p.field === 'productId') {
          need('version.meta.edit');
          res.requirements.push({ path, anyOf: [alt('version.create', { productId: entry.newContent && entry.newContent.value })] });
        } else if (p.field === 'status') statusRequirements(res, path, entry, V, fresh, dirty, ctx.actor);
        else if (META_EDIT_FIELDS.indexOf(p.field) !== -1) need('version.meta.edit');
        else res.invalid.push({ path, reason: 'unknown-path' });
        return;
      case 'rules': need('version.rules.edit'); return;
      case 'stage': case 'item':
        if (!isPlainAdd(p, entry)) { res.invalid.push({ path, reason: 'forbidden-content' }); return; }
        need('version.structure.edit');
        if (p.kind === 'item') {
          const extra = foldedValueRequirements(path, entry.newContent, V);
          if (extra === null) res.invalid.push({ path, reason: 'forbidden-content' });
          else extra.forEach((r) => res.requirements.push(r));
        }
        return;
      case 'stageDef': need('version.structure.edit'); return;
      case 'itemDef': need(isUrlOnlyEmbedEdit(fresh, p.itemId, entry.newContent) ? 'version.screens.edit' : 'version.structure.edit'); return;
      case 'itemValue': case 'entry': valueRequirement(res, path, p, entry, fresh, V, dirty); return;
      case 'screen': need('version.screens.edit'); return;
      case 'member': memberRequirement(res, path, p, entry, fresh, dirty, V); return;
      default: res.invalid.push({ path, reason: 'unknown-path' });
    }
  }

  // --- templates, settings --------------------------------------------------------------------------------------------------

  function templatePath(res, path, p) {
    if (['templateDef', 'rules', 'stage', 'stageDef', 'item', 'itemDef'].indexOf(p.kind) !== -1) res.requirements.push({ path, anyOf: [alt('template.edit', null)] });
    else res.invalid.push({ path, reason: 'unknown-path' });
  }

  function settingsPath(res, path, p) {
    const need = (object) => res.requirements.push({ path, anyOf: [alt(object, null)] });
    if (p.kind === 'list' && p.name === 'products') need('products.manage');
    else if ((p.kind === 'list' && (p.name === 'positions' || p.name === 'roles')) || (p.kind === 'scalar' && (p.name === 'archiveAfterDays' || p.name === 'refreshSeconds'))) need('settings.manage');
    else res.invalid.push({ path, reason: 'unknown-path' });
  }

  // --- users ----------------------------------------------------------------------------------------------------------------

  function userPath(res, path, p, entry, fresh, ctx) {
    if (p.kind !== 'user') { res.invalid.push({ path, reason: 'unknown-path' }); return; }
    const uid = p.userId;
    const actorId = ctx.actor && ctx.actor.id;
    const existing = has(fresh.users, uid) ? fresh.users[uid] : null;
    const c = entry.newContent || {};
    const exempt = (reason) => res.exempt.push({ path, reason });
    if (!existing) {
      if (uid === actorId && c.status === 'pending' && isEmptyList(c.positions) && isEmptyList(c.roles) && isEmptyList(c.directRoles) && !c.hidden) exempt('self-registration');
      else res.requirements.push({ path, anyOf: [alt('permissions.manage', null)] });
      return;
    }
    const changed = changedKeys(E.contentOf(existing), c);
    if (uid === actorId && existing.status === 'provisioned' && changed.length === 1 && changed[0] === 'status' && c.status === 'active') exempt('claim');
    else if (uid === actorId && U.statusOf(existing) === 'active' && !existing.hidden && changed.every((k) => k === 'name')) exempt('own-name');
    else res.requirements.push({ path, anyOf: [alt('permissions.manage', null)] });
  }

  // --- permissions file -----------------------------------------------------------------------------------------------------

  function isOwnJoinRequest(c, actorId) {
    if (!actorId || c.userId !== actorId || c.status !== 'pending' || !isText(c.scopeId)) return false;
    if (c.scopeType === 'product') return true;
    return c.scopeType === 'version' && isText(c.file) && isText(c.productId);
  }

  function requestPath(res, path, p, entry, fresh, ctx) {
    const admin = () => res.requirements.push({ path, anyOf: [alt('permissions.manage', null)] });
    const c = entry.newContent || {};
    const existing = P.getAt(fresh, path);
    if (!existing) {
      if (isOwnJoinRequest(c, ctx.actor && ctx.actor.id)) res.exempt.push({ path, reason: 'own-join-request' });
      else admin();
      return;
    }
    const decided = changedKeys(E.contentOf(existing), c).every((k) => k === 'status') && (c.status === 'approved' || c.status === 'rejected') && (existing.status === 'pending' || existing.status === c.status);
    let scope = null;
    if (existing.scopeType === 'product') scope = { productId: existing.scopeId };
    else if (existing.scopeType === 'version') scope = { ref: 'version', file: existing.file, productId: existing.productId };
    if (decided && scope) res.requirements.push({ path, anyOf: [alt('members.manage', scope), alt('permissions.manage', null)] });
    else admin();
  }

  function permissionsPath(res, path, p, entry, fresh, ctx) {
    const admin = () => res.requirements.push({ path, anyOf: [alt('permissions.manage', null)] });
    if ((p.kind === 'scalar' && p.name === 'enforcement') || (p.kind === 'list' && p.name === 'roles') || p.kind === 'positionRole') admin();
    else if (p.kind === 'membership') res.requirements.push({ path, anyOf: [alt('members.manage', { productId: p.key.split(':')[0] }), alt('permissions.manage', null)] });
    else if (p.kind === 'request') requestPath(res, path, p, entry, fresh, ctx);
    else res.invalid.push({ path, reason: 'unknown-path' });
  }

  /**
   * What a save (a dirty map against the freshly read document) needs. Requirements are ANDed, alternatives inside one are ORed; exempt entries need nothing
   * (bootstrap and self-service writes recognised purely by path/content shape against `fresh` and the actor); invalid entries are never allowed.
   * @param {Object<string,{baseRev:number|null, newContent:*, parent?:string}>} dirty @param {Object} fresh the document as read now
   * @param {{file:string, actor?:{id:string,name:string}}} ctx
   * @returns {RequiredResult}
   */
  function requiredObjects(dirty, fresh, ctx) {
    const res = newResult();
    const kind = fileKind(ctx.file);
    const V = kind === 'version' ? PERM.scopeOfVersion(fresh) : null;
    Object.keys(dirty).forEach((path) => {
      let p;
      try { p = P.parsePath(path); } catch (e) { res.invalid.push({ path, reason: 'unknown-path' }); return; }
      const entry = dirty[path];
      if (!p.whole && p.kind !== 'scalar' && hasForbiddenKeys(entry.newContent)) { res.invalid.push({ path, reason: 'forbidden-content' }); return; }
      if (kind === 'version') versionPath(res, path, p, entry, fresh, dirty, ctx, V);
      else if (kind === 'template') templatePath(res, path, p);
      else if (kind === 'settings') settingsPath(res, path, p);
      else if (kind === 'users') userPath(res, path, p, entry, fresh, ctx);
      else if (kind === 'permissions') permissionsPath(res, path, p, entry, fresh, ctx);
      else res.invalid.push({ path, reason: 'unknown-path' });
    });
    return res;
  }

  // --- whole-file operations ------------------------------------------------------------------------------------------------

  function createVersion(res, file, doc, actor) {
    const by = doc.origin && doc.origin.createdBy ? doc.origin.createdBy.id : undefined;
    const manager = doc.meta && doc.meta.releaseManager ? doc.meta.releaseManager.value : undefined;
    const allowed = Object.keys(doc.members || {}).every((id) => id === by || id === manager);
    if (!actor || by !== actor.id || !allowed) { res.invalid.push({ path: file, reason: 'forbidden-document' }); return; }
    res.requirements.push({ path: file, anyOf: [alt('version.create', { productId: doc.meta.productId.value })] });
  }

  /** @returns {boolean} the document is exactly one of the shipped default templates (rebuilt from the code with the document's own timestamp) at its own path: nothing the caller says is trusted */
  function isGenuineDefault(file, doc) {
    try {
      const built = D.buildDefaultTemplates(doc.def.at).find((t) => t.doc.id === doc.id);
      return !!built && built.path === file && E.contentEquals(built.doc, doc);
    } catch (e) { return false; }
  }

  function createTemplate(res, file, doc) {
    if (isGenuineDefault(file, doc)) res.exempt.push({ path: file, reason: 'default-template' });
    else res.requirements.push({ path: file, anyOf: [alt('template.create', null)] });
  }

  /**
   * What a whole-file operation needs (create/write/remove of a complete document). Moves between versions/ and archive/ are exempt only when `ctx.facts`
   * (computed by the authorizer from the other copy on disk) shows the matching copy exists; nothing is ever decided by a caller-supplied flag.
   * @param {'create'|'write'|'remove'} op @param {string} file path @param {Object} doc the document being written, or about to be removed
   * @param {{actor?:{id:string,name:string}, facts?:{archiveCopyEqual?:boolean, archiveCopySameId?:boolean, archiveScope?:Object, liveCopyEqual?:boolean, liveCopySameId?:boolean}}} ctx
   *   facts: archiveCopyEqual (remove live: an identical archive copy exists), liveCopyEqual (write archive: the live file equals the document), archiveCopySameId + archiveScope +
   *   archiveContentMatches (write live = restore: an archived original with this id exists, its trusted scope, and the document equals it except meta.status) + liveExists (no live file may be overwritten),
   *   archiveStatus (the archived copy's status value), archiveNameTaken (create live: an archive copy has this file name), liveCopyMatchesArchive (remove archive: the live file equals the document except meta.status)
   * @returns {RequiredResult}
   */
  function requiredForDocument(op, file, doc, ctx) {
    const res = newResult();
    const kind = fileKind(file);
    const facts = ctx.facts || {};
    const bad = () => res.invalid.push({ path: file, reason: 'unknown-path' });
    if (op === 'create') {
      if (kind === 'version') { if (facts.archiveNameTaken === true) res.invalid.push({ path: file, reason: 'forbidden-document' }); else createVersion(res, file, doc, ctx.actor); }
      else if (kind === 'template') createTemplate(res, file, doc);
      else if (kind === 'settings' || kind === 'users' || kind === 'permissions') res.requirements.push({ path: file, anyOf: [alt('permissions.manage', null)] }); // only reached while permissions are enforced
      else bad();
    } else if (op === 'write') {
      const finished = !!doc.meta && !!doc.meta.status && ['released', 'cancelled'].indexOf(doc.meta.status.value) !== -1;
      if (kind === 'archivedVersion' && finished && facts.liveCopyEqual === true) res.exempt.push({ path: file, reason: 'archive-move' });
      else if (kind === 'version' && facts.archiveCopySameId === true && facts.archiveContentMatches === true && facts.liveExists === false) {
        const scope = facts.archiveScope || PERM.scopeOfVersion(doc);
        res.requirements.push({ path: file, anyOf: [alt('version.archive', scope)] });
        const status = doc.meta && doc.meta.status ? doc.meta.status.value : undefined;
        // a restore that changes the status is a status change: it needs what one needs (version.status.set, or version.release and the gate for released)
        if (status !== facts.archiveStatus) statusRequirements(res, file, { newContent: { value: status } }, scope, doc, {}, ctx.actor);
      }
      else if (kind === 'archivedVersion' || kind === 'version') res.invalid.push({ path: file, reason: 'forbidden-document' });
      else bad();
    } else if (op === 'remove') {
      if (kind === 'version' && facts.archiveCopyEqual === true) res.exempt.push({ path: file, reason: 'archive-move' });
      else if (kind === 'archivedVersion' && facts.liveCopyMatchesArchive === true) res.exempt.push({ path: file, reason: 'restore-move' });
      else if (kind === 'archivedVersion' || kind === 'version') res.invalid.push({ path: file, reason: 'forbidden-document' });
      else bad();
    } else bad();
    return res;
  }

  /**
   * @param {RequiredResult} required
   * @param {Object|null} user a user record (see PERM.userRecord); null/unknown holds nothing
   * @param {{perms:Object|null, enforcement?:string}} ctx
   * @returns {{ok:boolean, denied:{path:string, objects:string[], reason:'forbidden'|'position'|'gate-blocked'|string}[]}} one denial per unmet requirement, listing the acceptable object ids
   */
  function evaluate(required, user, ctx) {
    const denied = [];
    required.invalid.forEach((i) => denied.push({ path: i.path, objects: [], reason: i.reason }));
    required.requirements.forEach((r) => {
      const objects = r.anyOf.map((a) => a.object);
      if (r.gate === 'blocked') { denied.push({ path: r.path, objects, reason: 'gate-blocked' }); return; }
      if (!r.anyOf.some((a) => PERM.can(user, a.object, a.scope, ctx))) { denied.push({ path: r.path, objects, reason: 'forbidden' }); return; }
      if (r.position && !(user && U.positionsOf(user).indexOf(r.position) !== -1)) denied.push({ path: r.path, objects: [], reason: 'position' });
    });
    return { ok: denied.length === 0, denied };
  }

  const api = { fileKind, requiredObjects, requiredForDocument, evaluate };
  const VT = (root.VT = root.VT || {});
  VT.permissionsRequired = api;
  if (isNode) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
