// Permissions requirement mapping (pure): which catalog objects and access tiers (manager, owner, holders, fill, approve, vote) a dirty map or a whole-file operation needs, which writes are exempt (bootstrap, self-service, archive moves), and evaluate().
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const E = isNode ? require('../core/elements.js') : root.VT.elements;
  const P = isNode ? require('../core/paths.js') : root.VT.paths;
  const AL = isNode ? require('../core/accessLists.js') : root.VT.accessLists;
  const R = isNode ? require('./rules.js') : root.VT.rules;
  const D = isNode ? require('./defaults.js') : root.VT.defaults;
  const U = isNode ? require('./users.js') : root.VT.users;
  const PERM = isNode ? require('./permissions.js') : root.VT.permissions;
  const VA = isNode ? require('./versionAccess.js') : root.VT.versionAccess;
  const ACC = isNode ? require('./permissionsRequiredAccess.js') : root.VT.permissionsRequiredAccess;
  const { legacyKeyViolation, listsOfItem, addNeedsManager, memberRequirement, managerRequirement, accessRequirement, createVersion } = ACC;

  /**
   * @typedef {{object:string, scope:Object|null}} ObjectAlternative one acceptable object in a scope (null = global; {ref:'version', file, productId} is resolved by the authorizer)
   * @typedef {{tier:'manager'|'owner'|'holders'|'fill'|'approve'|'vote', scope?:Object, productId?:string, list?:Object[], key?:string, userIds?:string[], positions?:string[]}} TierAlternative
   *   an access tier (versionAccess.tierAllows): manager/owner come from the version managers and the settings owners, fill/approve/vote from the STORED lists of the field, holders is about listed users
   * @typedef {ObjectAlternative|TierAlternative} Alternative
   * @typedef {{path:string, anyOf:Alternative[], gate?:'blocked'}} Requirement all of a result's requirements must hold; inside one, any alternative will do
   * @typedef {{requirements:Requirement[], exempt:{path:string, reason:string}[], invalid:{path:string, reason:string}[]}} RequiredResult
   * invalid = a path or operation that no one may do through this route (always denied when enforcement is on)
   */

  const META_EDIT_FIELDS = ['name', 'versionNumber', 'versionType', 'plannedRelease', 'jiraLink', 'notes'];
  const DECISION_TYPES = ['approval', 'gonogo'];
  const has = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
  const isPlain = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const alt = (object, scope) => ({ object, scope: scope === undefined ? null : scope });
  const tier = (name, extra) => Object.assign({ tier: name }, extra);
  const onlyKeys = (c, keys) => isPlain(c) && Object.keys(c).every((k) => keys.indexOf(k) !== -1);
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

  // --- access lists of fields and stages -------------------------------------------------------------------------------------------

  /**
   * What the value folded into a whole item add needs. An empty value (add, duplicate, pull) needs nothing extra; anything filled in (the session folds later fills of a pending add into it)
   * also needs the fill tier on the add's own responsible list, and a decision or a vote also the approve / vote tier on its approvers list, exactly as the value and entry paths do.
   * @returns {Requirement[]|null} extra requirements, or null when the content cannot be accepted (a vote of a slot the field does not list)
   */
  function foldedValueRequirements(path, item, V) {
    const v = item.value;
    if (v === undefined) return [];
    if (!v || typeof v !== 'object') return null;
    const entries = v.entries && typeof v.entries === 'object' ? v.entries : {};
    if (E.isEmptyValueContent(v) && Object.keys(entries).length === 0) return [];
    const lists = AL.accessOf(item);
    const need = (a) => ({ path, anyOf: [a] });
    const out = [need(tier('fill', dmg({ scope: V, list: lists.responsible }, lists.damaged)))];
    const def = item.def && typeof item.def === 'object' ? item.def : {};
    if (def.type === 'approval' && v.data && v.data.decision !== undefined) out.push(need(tier('approve', dmg({ scope: V, list: lists.approvers }, lists.damaged))));
    if (def.type === 'gonogo') {
      const keys = Object.keys(entries).filter((k) => entries[k] && entries[k].data && entries[k].data.vote !== undefined);
      if (keys.some((k) => !AL.isVoteKeyFor(lists.approvers, k))) return null;
      keys.forEach((k) => out.push(need(tier('vote', dmg({ scope: V, list: lists.approvers, key: k }, lists.damaged)))));
    }
    return out;
  }

  /** Marks a list tier whose stored lists are damaged (versionAccess.tierAllows refuses those outright). */
  const dmg = (o, damaged) => (damaged ? Object.assign(o, { damaged: true }) : o);
  const rank = (path) => (/^(stage|user):[a-z0-9_]+$/.test(path) ? 0 : /^item:[a-z0-9_]+$/.test(path) ? 1 : 2);

  /** The document as it would look with the dirty edits applied on top of `fresh` (no conflict handling: only used to preview the release gate). */
  function previewApply(fresh, dirty, actor) {
    const doc = E.deepClone(fresh);
    Object.keys(dirty).sort((a, b) => rank(a) - rank(b)).forEach((path) => {
      try {
        const entry = dirty[path];
        const p = P.parsePath(path);
        if (entry.deleted) return; // deletions are template-only and never reach the version gate preview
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

  // --- version files -----------------------------------------------------------------------------------------------------------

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
   * otherwise the def the same save writes, so retyping a field and filling a decision in one save does not skip the approvers check.
   */
  function decisionDef(fresh, dirty, itemId) {
    const f = P.findItem(fresh, itemId);
    const stored = f ? f.item.def : null;
    if (isDecisionDef(stored)) return stored;
    const pending = dirty['item:' + itemId + '.def'];
    return pending && isDecisionDef(pending.newContent) ? pending.newContent : stored;
  }

  const isDecisionDef = (d) => !!d && DECISION_TYPES.indexOf(d.type) !== -1;

  /**
   * A field value or list row. Plain fills need the fill tier on the field's STORED responsible list; an approval decision change needs the approve tier on the stored approvers list;
   * a go/no-go vote change needs the vote tier for its slot (a slot that is not a row of the approvers list is invalid). An empty approvers list means nobody can decide (D3).
   */
  function valueRequirement(res, path, p, entry, fresh, V, dirty) {
    const f = P.findItem(fresh, p.itemId);
    const retype = dirty['item:' + p.itemId + '.def'];
    if (f && retype && retype.newContent && retype.newContent.type !== f.item.def.type && (isDecisionDef(f.item.def) || isDecisionDef(retype.newContent))) {
      res.invalid.push({ path, reason: 'forbidden-content' }); // retyping a decision field and filling it in one save: whose list applies is ambiguous, so it takes two saves
      return;
    }
    // the field is the stored one, or (when it is added in this very save) the one the add describes: a decision or a vote on a new field is judged by the add's own def and lists
    const add = dirty['item:' + p.itemId];
    const node = f ? f.item : add && add.baseRev === null && isPlain(add.newContent) ? add.newContent : null;
    const def = f ? decisionDef(fresh, dirty, p.itemId) || {} : (node && node.def) || {};
    const lists = listsOfItem(fresh, dirty, p.itemId);
    const damaged = lists.damaged;
    if (node && p.kind === 'itemValue' && def.type === 'approval') {
      const before = node.value ? decisionOf(E.contentOf(node.value)) : undefined;
      if (decisionOf(entry.newContent) !== before) { res.requirements.push({ path, anyOf: [tier('approve', dmg({ scope: V, list: lists.approvers }, damaged))] }); return; }
    }
    if (node && p.kind === 'entry' && def.type === 'gonogo') {
      // any change of a slot (the vote or just its comment) belongs to whoever may vote it; a slot that is not a row of the approvers list cannot be written at all
      if (!AL.isVoteKeyFor(lists.approvers, p.key)) { res.invalid.push({ path, reason: 'role-not-configured' }); return; }
      res.requirements.push({ path, anyOf: [tier('vote', dmg({ scope: V, list: lists.approvers, key: p.key }, damaged))] });
      return;
    }
    res.requirements.push({ path, anyOf: [tier('fill', dmg({ scope: V, list: lists.responsible }, damaged))] });
  }

  function versionPath(res, path, p, entry, fresh, dirty, ctx, V) {
    const need = (object) => res.requirements.push({ path, anyOf: [alt(object, V)] });
    switch (p.kind) {
      case 'meta':
        if (p.field === 'productId') {
          need('version.meta.edit');
          res.requirements.push({ path, anyOf: [tier('owner', { productId: entry.newContent && entry.newContent.value })] });
        } else if (p.field === 'status') statusRequirements(res, path, entry, V, fresh, dirty, ctx.actor);
        else if (META_EDIT_FIELDS.indexOf(p.field) !== -1) need('version.meta.edit');
        else res.invalid.push({ path, reason: 'unknown-path' });
        return;
      case 'rules': need('version.rules.edit'); return;
      case 'stage': case 'item': {
        if (!isPlainAdd(p, entry)) { res.invalid.push({ path, reason: 'forbidden-content' }); return; }
        need('version.structure.edit');
        const manager = addNeedsManager(entry.newContent, p.kind, fresh, dirty, entry);
        if (manager === null) { res.invalid.push({ path, reason: 'forbidden-content' }); return; }
        if (manager) res.requirements.push({ path, anyOf: [tier('manager', { scope: V })] });
        if (p.kind === 'item') {
          const extra = foldedValueRequirements(path, entry.newContent, V);
          if (extra === null) res.invalid.push({ path, reason: 'forbidden-content' });
          else extra.forEach((r) => res.requirements.push(r));
        }
        return;
      }
      case 'stageDef': need('version.structure.edit'); return;
      case 'itemDef':
        if (legacyKeyViolation(entry.newContent, (P.findItem(fresh, p.itemId) || { item: { def: null } }).item.def)) { res.invalid.push({ path, reason: 'forbidden-content' }); return; }
        need(isUrlOnlyEmbedEdit(fresh, p.itemId, entry.newContent) ? 'version.screens.edit' : 'version.structure.edit'); return;
      case 'stageAccess': case 'itemAccess': accessRequirement(res, path, p, entry, fresh, dirty, V); return;
      case 'itemValue': case 'entry': valueRequirement(res, path, p, entry, fresh, V, dirty); return;
      case 'screen': need('version.screens.edit'); return;
      case 'member': memberRequirement(res, path, p, entry, fresh, dirty, V); return;
      case 'manager': managerRequirement(res, path, entry, V); return;
      default: res.invalid.push({ path, reason: 'unknown-path' });
    }
  }

  // --- templates, settings --------------------------------------------------------------------------------------------------

  /** A template's access content (stage or field): position rows only, no suggested mark, no restrict. */
  function templateAccessOk(content, allowApprovers) {
    return AL.validateLists(content, { templateMode: true, allowApprovers }).length === 0;
  }

  function templatePath(res, path, p, entry, fresh, dirty) {
    const edit = () => res.requirements.push({ path, anyOf: [alt('template.edit', null)] });
    if (p.kind === 'stageAccess' || p.kind === 'itemAccess') {
      const isStage = p.kind === 'stageAccess';
      const found = isStage ? P.findStage(fresh, p.stageId) : (P.findItem(fresh, p.itemId) || {}).item;
      const add = dirty[(isStage ? 'stage:' + p.stageId : 'item:' + p.itemId)];
      const node = found || (add && add.baseRev === null ? add.newContent : null);
      const type = !isStage && node && node.def ? node.def.type : undefined;
      if (!isStage && node && !AL.carriesAccess(node)) { res.invalid.push({ path, reason: 'forbidden-content' }); return; }
      if (!templateAccessOk(entry.newContent, DECISION_TYPES.indexOf(type) !== -1)) { res.invalid.push({ path, reason: 'forbidden-content' }); return; }
      edit();
    } else if (['templateDef', 'rules', 'stage', 'stageDef', 'item', 'itemDef'].indexOf(p.kind) !== -1) {
      const c = entry.newContent;
      if (p.kind === 'item' && isPlain(c) && ((has(c, 'access') && !AL.carriesAccess(c)) || legacyKeyViolation(c.def, null))) { res.invalid.push({ path, reason: 'forbidden-content' }); return; }
      if (p.kind === 'itemDef' && legacyKeyViolation(c, (P.findItem(fresh, p.itemId) || { item: { def: null } }).item.def)) { res.invalid.push({ path, reason: 'forbidden-content' }); return; }
      if ((p.kind === 'stage' || p.kind === 'item') && isPlain(c) && has(c, 'access')) {
        const content = isPlain(c.access) ? E.contentOf(c.access) : null;
        if (!content || !templateAccessOk(content, p.kind === 'item' && !!c.def && DECISION_TYPES.indexOf(c.def.type) !== -1)) { res.invalid.push({ path, reason: 'forbidden-content' }); return; }
      }
      edit();
    } else res.invalid.push({ path, reason: 'unknown-path' });
  }

  function settingsPath(res, path, p, entry) {
    const need = (object) => res.requirements.push({ path, anyOf: [alt(object, null)] });
    if (p.kind === 'list' && p.name === 'products') need('products.manage');
    else if ((p.kind === 'list' && (p.name === 'positions' || p.name === 'roles')) || (p.kind === 'scalar' && (p.name === 'archiveAfterDays' || p.name === 'refreshSeconds'))) need('settings.manage');
    else if (p.kind === 'owner') {
      if (!onlyKeys(entry.newContent, ['hidden']) || typeof entry.newContent.hidden !== 'boolean') res.invalid.push({ path, reason: 'forbidden-content' });
      else need('products.manage');
    } else res.invalid.push({ path, reason: 'unknown-path' });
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
    if (decided && scope) {
      const anyOf = [alt('members.manage', scope), alt('permissions.manage', null)];
      if (existing.scopeType === 'version') anyOf.splice(1, 0, tier('manager', { scope }));
      res.requirements.push({ path, anyOf });
    } else admin();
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
      if (has(entry, 'deleted')) {
        // a deletion exists for template stages/fields only (template.edit); in any other file, on any other path or without a base rev it is never allowed
        const ok = kind === 'template' && entry.deleted === true && path !== 'stage:stg_vdetails' && (p.kind === 'stage' || p.kind === 'item') && typeof entry.baseRev === 'number';
        if (ok) res.requirements.push({ path, anyOf: [alt('template.edit', null)] });
        else res.invalid.push({ path, reason: 'forbidden-content' });
        return;
      }
      if (!p.whole && p.kind !== 'scalar' && hasForbiddenKeys(entry.newContent)) { res.invalid.push({ path, reason: 'forbidden-content' }); return; }
      if (kind === 'version') versionPath(res, path, p, entry, fresh, dirty, ctx, V);
      else if (kind === 'template') templatePath(res, path, p, entry, fresh, dirty);
      else if (kind === 'settings') settingsPath(res, path, p, entry);
      else if (kind === 'users') userPath(res, path, p, entry, fresh, ctx);
      else if (kind === 'permissions') permissionsPath(res, path, p, entry, fresh, ctx);
      else res.invalid.push({ path, reason: 'unknown-path' });
    });
    return res;
  }

  // --- whole-file operations ------------------------------------------------------------------------------------------------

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
   * @param {{actor?:{id:string,name:string}, facts?:{archiveCopyEqual?:boolean, archiveCopySameId?:boolean, archiveScope?:Object, liveCopyEqual?:boolean, liveCopySameId?:boolean, templateExists?:boolean}}} ctx
   *   facts: archiveCopyEqual (remove live: an identical archive copy exists), liveCopyEqual (write archive: the live file equals the document), archiveCopySameId + archiveScope +
   *   archiveContentMatches (write live = restore: an archived original with this id exists, its trusted scope, and the document equals it except meta.status) + liveExists (no live file may be overwritten),
   *   archiveStatus (the archived copy's status value), archiveNameTaken (create live: an archive copy has this file name), liveCopyMatchesArchive (remove archive: the live file equals the document except meta.status),
   *   templateExists (create live: the template the version names exists, matches its id and is not hidden)
   * @returns {RequiredResult}
   */
  function requiredForDocument(op, file, doc, ctx) {
    const res = newResult();
    const kind = fileKind(file);
    const facts = ctx.facts || {};
    const bad = () => res.invalid.push({ path: file, reason: 'unknown-path' });
    if (op === 'create') {
      if (kind === 'version') { if (facts.archiveNameTaken === true) res.invalid.push({ path: file, reason: 'forbidden-document' }); else createVersion(res, file, doc, ctx.actor, facts); }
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

  const LIST_TIERS = ['fill', 'approve', 'vote'];

  /**
   * @param {RequiredResult} required
   * @param {Object|null} user a user record (see PERM.userRecord); null/unknown holds nothing
   * @param {{perms:Object|null, enforcement?:string, settings?:Object|null, usersDoc?:Object|null}} ctx settings (system owners) and usersDoc (position holders) feed the access tiers
   * @returns {{ok:boolean, denied:{path:string, objects:string[], reason:'forbidden'|'not-listed'|'gate-blocked'|string}[]}} one denial per unmet requirement, listing the acceptable objects (an access tier shows as "@<tier>");
   *   not-listed = the fill/approve/vote tier refused (the user is not on the field's list)
   */
  function evaluate(required, user, ctx) {
    const denied = [];
    required.invalid.forEach((i) => denied.push(Object.assign({ path: i.path, objects: [], reason: i.reason }, i.cause ? { cause: i.cause } : {})));
    required.requirements.forEach((r) => {
      const objects = r.anyOf.map((a) => a.object || '@' + a.tier);
      if (r.gate === 'blocked') { denied.push({ path: r.path, objects, reason: 'gate-blocked' }); return; }
      const allowed = r.anyOf.some((a) => (a.tier ? VA.tierAllows(user, a, ctx) : PERM.can(user, a.object, a.scope, ctx)));
      if (!allowed) denied.push({ path: r.path, objects, reason: r.anyOf.some((a) => LIST_TIERS.indexOf(a.tier) !== -1) ? 'not-listed' : 'forbidden' });
    });
    return { ok: denied.length === 0, denied };
  }

  const api = { fileKind, requiredObjects, requiredForDocument, evaluate };
  const VT = (root.VT = root.VT || {});
  VT.permissionsRequired = api;
  if (isNode) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
