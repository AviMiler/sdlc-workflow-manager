// Permissions requirement mapping (pure): which catalog objects and access tiers (manager, owner, holders, perform, slot, member-or-manager) a dirty map or a whole-file operation needs (component library files and paths through permissionsRequiredComponents.js), which writes are exempt (bootstrap, self-service, archive moves), and evaluate().
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const E = isNode ? require('../core/elements.js') : root.VT.elements;
  const P = isNode ? require('../core/paths.js') : root.VT.paths;
  const TEAM = isNode ? require('../core/team.js') : root.VT.team;
  const R = isNode ? require('./rules.js') : root.VT.rules;
  const C = isNode ? require('./compute.js') : root.VT.compute;
  const U = isNode ? require('./users.js') : root.VT.users;
  const PERM = isNode ? require('./permissions.js') : root.VT.permissions;
  const VA = isNode ? require('./versionAccess.js') : root.VT.versionAccess;
  const ACC = isNode ? require('./permissionsRequiredAccess.js') : root.VT.permissionsRequiredAccess;
  const SLR = isNode ? require('./permissionsRequiredSideLists.js') : root.VT.permissionsRequiredSideLists;
  const MG = isNode ? require('./managerGrants.js') : root.VT.managerGrants;
  const PRC = isNode ? require('./permissionsRequiredComponents.js') : root.VT.permissionsRequiredComponents;
  const { legacyKeyViolation, modeOfDef, itemNode, effectivePerformers, comboViolation, performersRequirement, addAccessOk, managerRequirement, teamRequirement, createVersion } = ACC;

  /**
   * @typedef {{object:string, scope:Object|null}} ObjectAlternative one acceptable object in a scope (null = global; {ref:'version', file, productId} is resolved by the authorizer)
   * @typedef {{tier:'manager'|'owner'|'holders'|'perform'|'slot'|'member-or-manager', scope?:Object, productId?:string, spec?:Object, team?:Object, key?:string, userIds?:string[], positions?:string[]}} TierAlternative
   *   an access tier (versionAccess.tierAllows): manager/owner come from the version managers and the settings owners, perform/slot from the STORED performers of the field and the STORED team of the version, holders is about listed users
   * @typedef {ObjectAlternative|TierAlternative} Alternative
   * @typedef {{path:string, anyOf:Alternative[], gate?:'blocked'}} Requirement all of a result's requirements must hold; inside one, any alternative will do
   * @typedef {{requirements:Requirement[], exempt:{path:string, reason:string}[], invalid:{path:string, reason:string}[]}} RequiredResult
   * invalid = a path or operation that no one may do through this route (always denied when enforcement is on)
   */

  const META_EDIT_FIELDS = ['name', 'versionNumber', 'tags', 'plannedRelease', 'jiraLink', 'notes'];
  const DECISION_TYPES = ['approval', 'gonogo'];
  const has = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
  const isPlain = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const alt = (object, scope) => ({ object, scope: scope === undefined ? null : scope });
  const tier = (name, extra) => Object.assign({ tier: name }, extra);
  const onlyKeys = (c, keys) => isPlain(c) && Object.keys(c).every((k) => keys.indexOf(k) !== -1);
  const isEmptyList = (v) => v === undefined || (Array.isArray(v) && v.length === 0);
  const newResult = () => ({ requirements: [], exempt: [], invalid: [] });

  /** @param {string} path @returns {'version'|'archivedVersion'|'template'|'settings'|'users'|'permissions'|'component'|'environments'|'unknown'} what kind of tool file a path is (exact shapes only) */
  function fileKind(path) {
    const lib = PRC.libraryFileKind(path);
    if (lib) return lib;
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

  // --- performers, team and values -------------------------------------------------------------------------------------------------

  /** A go/no-go and an approval of kind "all" are counted per position: their decisions live in value.entries.<position>. */
  const isSlotted = (item) => !!item && isPlain(item.def) && (item.def.type === 'gonogo' || TEAM.approvalModeOf(item) === 'all');

  /** @param {Object} content a value element or its new content @returns {boolean} it carries a not-relevant or "no content" mark (meaningless, and dangerous, on a decision counted per position) */
  const carriesMark = (content) => !!content && typeof content === 'object' && (content.na !== null && content.na !== undefined || content.noContent !== null && content.noContent !== undefined && content.noContent !== false);

  /**
   * What the value folded into a whole item add needs. An empty value (add, duplicate, pull) needs nothing extra; anything filled in (the session folds later fills of a pending add into it)
   * also needs the perform tier on the add's own performers, and an entry of a slotted field the slot tier of its position, exactly as the value and entry paths do.
   * @returns {Requirement[]|null} extra requirements, or null when the content cannot be accepted (an entry of a position the field does not list)
   */
  function foldedValueRequirements(path, item, TI) {
    const v = item.value;
    if (v === undefined) return [];
    if (!v || typeof v !== 'object') return null;
    const entries = v.entries && typeof v.entries === 'object' ? v.entries : {};
    if (E.isEmptyValueContent(v) && Object.keys(entries).length === 0) return [];
    if (isSlotted(item) && carriesMark(v)) return null;
    const spec = TEAM.performersSpec(item);
    const need = (a) => ({ path, anyOf: [a] });
    const out = [need(tier('perform', { spec, team: TI }))];
    if (isSlotted(item)) {
      const keys = Object.keys(entries);
      const slots = TEAM.slotKeys(item);
      if (keys.some((k) => slots.indexOf(k) === -1)) return null;
      keys.forEach((k) => out.push(need(tier('slot', { spec, team: TI, key: k }))));
    }
    return out;
  }

  const rank = (path) => (/^(stage|user):[a-z0-9_]+$/.test(path) ? 0 : /^(item:[a-z0-9_]+|sidelist:lst_[a-z0-9]{8})$/.test(path) ? 1 : 2);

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

  function statusRequirements(res, path, entry, V, fresh, dirty, actor) {
    const value = entry.newContent && entry.newContent.value;
    if (value !== 'released') { res.requirements.push({ path, anyOf: [alt('version.status.set', V)] }); return; }
    res.requirements.push({ path, anyOf: [alt('version.release', V)] });
    const gate = R.checkStatusChange(previewApply(fresh, dirty, actor), 'released');
    if (!gate.allowed) res.requirements.push({ path, anyOf: [], gate: 'blocked' });
    else if (gate.needsConfirm) res.requirements.push({ path, anyOf: [alt('version.gate.override', V)] });
  }

  /**
   * A field value or entry (a go/no-go or "all" approval slot, a list row). Every write needs the perform tier on the field's STORED performers and the STORED team (judged on the fresh document, never on a
   * team change of the same save); an entry of a go/no-go or an approval of kind "all" needs the slot tier of its own position, and a position the field does not list cannot be written at all.
   * Two things in one save are refused: retyping a decision field and filling it (whose performers apply is ambiguous), and changing the approval kind and writing the field's value or entry (the kind says where the decision lives).
   */
  function valueRequirement(res, path, p, entry, fresh, V, dirty, TI) {
    const f = P.findItem(fresh, p.itemId);
    const pendingDef = dirty['item:' + p.itemId + '.def'];
    const decision = (d) => !!d && DECISION_TYPES.indexOf(d.type) !== -1;
    if (f && pendingDef && pendingDef.newContent && pendingDef.newContent.type !== f.item.def.type && (decision(f.item.def) || decision(pendingDef.newContent))) {
      res.invalid.push({ path, reason: 'forbidden-content' });
      return;
    }
    if (f && pendingDef && pendingDef.newContent && modeOfDef(pendingDef.newContent) !== modeOfDef(E.contentOf(f.item.def))) {
      res.invalid.push({ path, reason: 'forbidden-content' });
      return;
    }
    // the field is the stored one, or (when it is added in this very save) the one the add describes
    const node = itemNode(fresh, dirty, p.itemId);
    if (!node) { res.invalid.push({ path, reason: 'unknown-path' }); return; }
    const spec = TEAM.performersSpec(node);
    if (p.kind === 'itemValue' && isSlotted(node) && carriesMark(entry && entry.newContent)) { res.invalid.push({ path, reason: 'forbidden-content' }); return; }
    if (p.kind === 'entry' && isSlotted(node)) {
      if (TEAM.slotKeys(node).indexOf(p.key) === -1) { res.invalid.push({ path, reason: 'role-not-configured' }); return; }
      res.requirements.push({ path, anyOf: [tier('slot', { spec, team: TI, key: p.key })] });
      return;
    }
    const alts = [tier('perform', { spec, team: TI })];
    res.requirements.push({ path, anyOf: alts });
  }

  function versionPath(res, path, p, entry, fresh, dirty, ctx, V, TI) {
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
        if (!isPlainAdd(p, entry) || !addAccessOk(entry.newContent, p.kind)) { res.invalid.push({ path, reason: 'forbidden-content' }); return; }
        need('version.structure.edit');
        if (p.kind === 'item') {
          const extra = foldedValueRequirements(path, entry.newContent, TI);
          if (extra === null) res.invalid.push({ path, reason: 'forbidden-content' });
          else extra.forEach((r) => res.requirements.push(r));
        }
        return;
      }
      case 'stageDef': need('version.structure.edit'); return;
      case 'itemDef':
        if (itemDefViolation(entry.newContent, fresh, dirty, p.itemId)) { res.invalid.push({ path, reason: 'forbidden-content' }); return; }
        need('version.structure.edit'); return;
      case 'stageAccess': res.invalid.push({ path, reason: 'forbidden-content' }); return; // a stage derives its positions from its fields: there is no stage-level list
      case 'itemAccess': performersRequirement(res, path, p, entry, fresh, dirty, V, 'version'); return;
      case 'itemValue': case 'entry': valueRequirement(res, path, p, entry, fresh, V, dirty, TI); return;
      case 'screen': need('version.screens.edit'); return;
      case 'sideList': case 'sideEntry': SLR.sideListRequirement(res, path, p, entry, fresh, dirty, V, TI, ctx.actor); return; // the member-or-manager tier, no catalog object
      case 'component': case 'cmpRecord': case 'cmpField': case 'cmpFieldEntry': PRC.versionRequirement(res, path, p, entry, fresh, dirty, V, TI); return; // the component list, plan records and general-info values: the same tier as side lists
      case 'team': teamRequirement(res, path, p, entry, fresh, V, ctx.positionsNow); return;
      case 'manager': managerRequirement(res, path, entry, V); return;
      default: res.invalid.push({ path, reason: 'unknown-path' });
    }
  }

  /** @returns {boolean} a def write that must be refused: it brings back the old role keys, or it makes the field a go/no-go / approval of kind "all" while its performers are "all" */
  function itemDefViolation(newDef, fresh, dirty, itemId) {
    const stored = P.findItem(fresh, itemId);
    return legacyKeyViolation(newDef, stored ? stored.item.def : null) || comboViolation(newDef, effectivePerformers(fresh, dirty, itemId));
  }

  // --- templates, settings --------------------------------------------------------------------------------------------------

  function templatePath(res, path, p, entry, fresh, dirty) {
    const edit = () => res.requirements.push({ path, anyOf: [alt('template.edit', null)] });
    if (p.kind === 'stageAccess') res.invalid.push({ path, reason: 'forbidden-content' });
    else if (p.kind === 'itemAccess') performersRequirement(res, path, p, entry, fresh, dirty, null, 'template');
    else if (p.kind === 'component') PRC.templateRequirement(res, path, p, entry); // the template's component list (template.edit)
    else if (p.kind === 'riskRule') { // the template's risk rule (SPEC §6): exactly {blocked:boolean, soonRules:[{stage,days 0-60}]} (max 10, one per stage), under template.edit
      if (!C.isRiskRule(entry.newContent)) res.invalid.push({ path, reason: 'forbidden-content' });
      else edit();
    }
    else if (['templateDef', 'rules', 'stage', 'stageDef', 'item', 'itemDef'].indexOf(p.kind) !== -1) {
      const c = entry.newContent;
      if ((p.kind === 'stage' || p.kind === 'item') && !addAccessOk(c, p.kind)) { res.invalid.push({ path, reason: 'forbidden-content' }); return; }
      if (p.kind === 'itemDef' && itemDefViolation(c, fresh, dirty, p.itemId)) { res.invalid.push({ path, reason: 'forbidden-content' }); return; }
      edit();
    } else res.invalid.push({ path, reason: 'unknown-path' });
  }

  function settingsPath(res, path, p, entry) {
    const need = (object) => res.requirements.push({ path, anyOf: [alt(object, null)] });
    if (p.kind === 'list' && (p.name === 'products' || p.name === 'tags')) need('products.manage'); // an old per-system riskRule left in a products entry (dropped 2026-12-17) is ignored, never a reason to refuse
    else if ((p.kind === 'list' && (p.name === 'positions' || p.name === 'roles')) || (p.kind === 'scalar' && (p.name === 'archiveAfterDays' || p.name === 'refreshSeconds'))) need('settings.manage');
    else if (p.kind === 'list' && p.name === 'versionManagerGrants') {
      // what version managers may do is a permissions decision (permissions.manage, stricter than the settings objects); only an exact {list} of allowed, unique ids is accepted
      if (!onlyKeys(entry.newContent, ['list']) || !MG.validate(entry.newContent.list).ok) res.invalid.push({ path, reason: 'forbidden-content' });
      else need('permissions.manage');
    } else if (p.kind === 'owner') {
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
    else if (uid === actorId && existing.status === 'rejected' && !existing.hidden && c.status === 'pending' && c.rejectReason === undefined && changed.every((k) => k === 'status' || k === 'rejectReason')) exempt('resend-request');
    else res.requirements.push({ path, anyOf: [alt('permissions.manage', null)] });
  }

  // --- permissions file -----------------------------------------------------------------------------------------------------

  function permissionsPath(res, path, p, entry, fresh, ctx) {
    const admin = () => res.requirements.push({ path, anyOf: [alt('permissions.manage', null)] });
    if ((p.kind === 'scalar' && p.name === 'enforcement') || (p.kind === 'list' && p.name === 'roles') || p.kind === 'positionRole') admin();
    else if (p.kind === 'membership') res.requirements.push({ path, anyOf: [alt('members.manage', { productId: p.key.split(':')[0] }), alt('permissions.manage', null)] });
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
    const TI = kind === 'version' ? TEAM.teamIndex(fresh) : null; // always the stored team: a team change in the same save never grants anything
    let preview = null;
    const positionsNow = () => (preview || (preview = TEAM.positionsOfDoc(previewApply(fresh, dirty, ctx.actor))));
    const vctx = Object.assign({}, ctx, { positionsNow });
    Object.keys(dirty).forEach((path) => {
      let p;
      try { p = P.parsePath(path); } catch (e) { res.invalid.push({ path, reason: 'unknown-path' }); return; }
      const entry = dirty[path];
      if (has(entry, 'deleted')) {
        // a deletion exists for template stages/fields only (template.edit); in any other file, on any other path or without a base rev it is never allowed
        const ok = kind === 'template' && entry.deleted === true && (p.kind === 'stage' || p.kind === 'item') && typeof entry.baseRev === 'number';
        if (ok) res.requirements.push({ path, anyOf: [alt('template.edit', null)] });
        else res.invalid.push({ path, reason: 'forbidden-content' });
        return;
      }
      if (!p.whole && p.kind !== 'scalar' && hasForbiddenKeys(entry.newContent)) { res.invalid.push({ path, reason: 'forbidden-content' }); return; }
      if (kind === 'version') versionPath(res, path, p, entry, fresh, dirty, vctx, V, TI);
      else if (kind === 'template') templatePath(res, path, p, entry, fresh, dirty);
      else if (kind === 'settings') settingsPath(res, path, p, entry);
      else if (kind === 'users') userPath(res, path, p, entry, fresh, ctx);
      else if (kind === 'permissions') permissionsPath(res, path, p, entry, fresh, ctx);
      else if (kind === 'component' || kind === 'environments') PRC.libraryRequirement(res, path, p, entry, fresh, kind);
      else res.invalid.push({ path, reason: 'unknown-path' });
    });
    return res;
  }

  // --- whole-file operations ------------------------------------------------------------------------------------------------

  /** A new template file needs template.create; a risk rule it carries must be valid (forbidden-content otherwise), like a later riskRule write. */
  function createTemplate(res, file, doc) {
    const rule = isPlain(doc) && has(doc, 'riskRule') ? doc.riskRule : undefined;
    if (rule !== undefined && !(isPlain(rule) && C.isRiskRule(E.contentOf(rule)))) { res.invalid.push({ path: file, reason: 'forbidden-content' }); return; }
    if (!PRC.templateDocOk(doc)) { res.invalid.push({ path: file, reason: 'forbidden-content' }); return; }
    res.requirements.push({ path: file, anyOf: [alt('template.create', null)] });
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
      else if (kind === 'component' || kind === 'environments') PRC.createRequirement(res, file, doc);
      else if (kind === 'settings' || kind === 'users' || kind === 'permissions') res.requirements.push({ path: file, anyOf: [alt('permissions.manage', null)] }); // only reached while permissions are enforced
      else bad();
    } else if (op === 'write') {
      const finished = !!doc.meta && !!doc.meta.status && ['released', 'cancelled'].indexOf(doc.meta.status.value) !== -1;
      const snapOk = !has(doc, 'componentSnapshot') || PRC.snapshotOk(doc.componentSnapshot); // the archive copy may carry the library snapshot (it is not compared), never a malformed one
      if (kind === 'archivedVersion' && finished && facts.liveCopyEqual === true && snapOk) res.exempt.push({ path: file, reason: 'archive-move' });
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

  const LIST_TIERS = ['perform', 'slot'];

  /**
   * @param {RequiredResult} required
   * @param {Object|null} user a user record (see PERM.userRecord); null/unknown holds nothing
   * @param {{perms:Object|null, enforcement?:string, settings?:Object|null, usersDoc?:Object|null}} ctx settings (system owners) and usersDoc (position holders) feed the access tiers
   * @returns {{ok:boolean, denied:{path:string, objects:string[], reason:'forbidden'|'not-listed'|'gate-blocked'|string}[]}} one denial per unmet requirement, listing the acceptable objects (an access tier shows as "@<tier>");
   *   not-listed = the perform/slot tier refused (the user is not assigned to a position that performs the field, or the position is unstaffed)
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
