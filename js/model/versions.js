// Versions: template -> version copy (field performers, team picks, the component list), file naming/duplicates, status change through the release gate, approval / go-no-go decisions by team assignment, pull-from-template, dashboard summary.
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const E = isNode ? require('../core/elements.js') : root.VT.elements;
  const IDS = isNode ? require('../core/ids.js') : root.VT.ids;
  const P = isNode ? require('../core/paths.js') : root.VT.paths;
  const F = isNode ? require('./fieldTypes.js') : root.VT.fieldTypes;
  const C = isNode ? require('./compute.js') : root.VT.compute;
  const R = isNode ? require('./rules.js') : root.VT.rules;
  const TEAM = isNode ? require('../core/team.js') : root.VT.team;
  const VC = isNode ? require('./versionComponents.js') : root.VT.versionComponents;
  const DC = isNode ? require('./dependencyCycles.js') : root.VT.dependencyCycles;

  const META_FIELDS = ['name', 'versionNumber', 'productId', 'tags', 'plannedRelease', 'jiraLink', 'notes', 'status'];

  /** @param {{id:string,name:string}} a @returns {{id:string,name:string}} only id and name (never other user fields) */
  const ref = (a) => ({ id: a.id, name: a.name });

  /**
   * Copies a template item into version form: fresh def element, origin link, empty value element (except display-only), and the access element (its performers) when `access` is given.
   * @param {Object} tplItem @param {string} planned @param {{id:string,name:string}} actor @param {string} now @param {{performers:'all'|string[]}} [access] its content (ignored for display-only fields)
   */
  function itemFromTemplate(tplItem, planned, actor, now, access) {
    const item = { id: tplItem.id, origin: { templateItemId: tplItem.id }, def: E.newElement(E.contentOf(tplItem.def), actor, now) };
    if (access && !F.isDisplayOnly(tplItem.def.type)) item.access = E.newElement(access, actor, now);
    if (!F.isDisplayOnly(tplItem.def.type)) {
      item.value = E.newElement({ data: {}, na: null }, actor, now);
    }
    return item;
  }

  /** Copies a template stage (its def; no items, and never a list: a stage has none) into version form. */
  function stageFromTemplate(tplStage, actor, now) {
    return { id: tplStage.id, origin: { templateStageId: tplStage.id }, def: E.newElement(E.contentOf(tplStage.def), actor, now), items: [] };
  }

  /** @param {Object} tplItem @returns {{performers:'all'|string[]}|undefined} the content of the template field's performers element (copied as is, even if damaged), or undefined when it has none */
  const performersOf = (tplItem) => (tplItem.access && typeof tplItem.access === 'object' ? E.contentOf(tplItem.access) : undefined);

  /**
   * Builds a new version document from a template: full copy of structure, rules and the performers of every field (once, from then on independent), all elements at rev 1
   * by the creator. The template is not modified. schemaVersion 3. The creator is the version's only manager; the team holds exactly the picks. The template's visible components are copied
   * to the version's own list (`components`, only when there is one; SPEC 5.13): from then on independent.
   * @param {Object} tpl template document
   * @param {{name:string,versionNumber:string,productId:string,tags?:string[],plannedRelease?:string,jiraLink?:string,notes?:string,status?:string}} meta
   * @param {{id:string,name:string}} actor creator (only id and name are stored)
   * @param {string} now ISO timestamp
   * @param {{rng?:()=>number, picks?:Object<string,string[]>}} [opts] picks: position id -> user ids chosen at creation; each becomes a visible team element of that position (only for positions
   *   the template's fields use; malformed ids and repeats are ignored). The creator is the version's only manager and is on the team only if picked.
   * @returns {Object} version document (not yet written; see storage.createDocument and versionFileName)
   */
  function createVersionFromTemplate(tpl, meta, actor, now, opts) {
    const by = ref(actor);
    const values = Object.assign({ tags: [], plannedRelease: '', jiraLink: '', notes: '', status: 'planning' }, meta);
    const metaEls = {};
    META_FIELDS.forEach((k) => { metaEls[k] = E.newElement({ value: values[k] === undefined ? '' : values[k] }, by, now); });
    const planned = values.plannedRelease;
    const picks = (opts && opts.picks) || {};
    const doc = {
      schemaVersion: 3,
      id: IDS.newId('ver', opts && opts.rng),
      origin: { templateId: tpl.id, templateRev: tpl.rev, createdAt: now, createdBy: by },
      meta: metaEls,
      rules: E.newElement(E.contentOf(tpl.rules), by, now),
      stages: tpl.stages.map((s) => {
        const stage = stageFromTemplate(s, by, now);
        stage.items = s.items.map((i) => itemFromTemplate(i, planned, by, now, performersOf(i)));
        return stage;
      }),
      linkedScreens: {},
      team: {},
      managers: { [by.id]: E.newElement({ hidden: false }, by, now) }
    };
    const used = TEAM.positionsOfDoc(doc);
    Object.keys(picks).filter((pos) => used.indexOf(pos) !== -1 && Array.isArray(picks[pos])).forEach((pos) => picks[pos].forEach((uid) => {
      const key = typeof uid === 'string' ? TEAM.teamKey(pos, uid) : '';
      if (TEAM.parseTeamKey(key) && !doc.team[key]) doc.team[key] = E.newElement({ hidden: false }, by, now);
    }));
    const components = VC.copyList(tpl, by, now);
    if (Object.keys(components).length) doc.components = components;
    return doc;
  }

  /** @param {string} productId @param {string} versionNumber @param {() => number} [rng] @returns {string} "<productId>__<versionNumber>__<rand4>.json" with illegal characters as "_" */
  function versionFileName(productId, versionNumber, rng) {
    const clean = (s) => String(s).replace(/[\\/:*?"<>|\s\x00-\x1f]/g, '_');
    return clean(productId) + '__' + clean(versionNumber) + '__' + IDS.rand4(rng) + '.json';
  }

  const trimmed = (v) => (typeof v === 'string' ? v.trim() : v);

  /** @param {{file:string,state:string,doc?:Object}[]} entries loaded version entries @param {string} productId @param {string} versionNumber @returns {string|null} file of an existing version with that product + number (compared trimmed); files without those details are skipped */
  function findDuplicate(entries, productId, versionNumber) {
    const valueOf = (e, k) => (e.doc && e.doc.meta && e.doc.meta[k] ? trimmed(e.doc.meta[k].value) : undefined);
    const hit = entries.find((e) => e.state === 'ok' && valueOf(e, 'productId') !== undefined && valueOf(e, 'versionNumber') !== undefined &&
      valueOf(e, 'productId') === trimmed(productId) && valueOf(e, 'versionNumber') === trimmed(versionNumber));
    return hit ? hit.file : null;
  }

  /** The details a save of an existing version may not make invalid (the same rules as creating one). */
  const CHECKED_DETAILS = ['name', 'versionNumber', 'productId'];

  /**
   * Why the pending edits of the version details may not be saved. Only details changed in this session are checked (old bad data never blocks an unrelated edit).
   * @param {{working:Object, dirty:Object}} session version session @param {{file:string,state:string,doc?:Object}[]} entries loaded version entries @param {string} ownFile this version's file name (never its own duplicate)
   * @returns {{blank:('name'|'versionNumber')[], duplicate:string|null}} duplicate = the file of the other version with this system and number
   */
  function detailsProblems(session, entries, ownFile) {
    const changed = (k) => !!session.dirty['meta.' + k];
    const value = (k) => (session.working.meta[k] ? session.working.meta[k].value : undefined);
    const blank = ['name', 'versionNumber'].filter((k) => changed(k) && !String(value(k) || '').trim());
    const numberChanged = changed('versionNumber') || changed('productId');
    const duplicate = numberChanged && blank.indexOf('versionNumber') === -1 ? findDuplicate(entries.filter((e) => e.file !== ownFile), value('productId'), value('versionNumber')) : null;
    return { blank, duplicate };
  }

  /** @param {Object} doc @returns {boolean} true unless the status is released or cancelled */
  function isActive(doc) {
    return C.isActiveStatus(doc.meta.status.value);
  }

  /**
   * Changes meta.status in a session, going through the release gate for "released".
   * @param {Object} session @param {string} newStatus @param {{confirmed?:boolean, note?:string}} [opts]
   * @returns {{ok:true, gate:Object} | {ok:false, reason:'blocked'|'confirm', gate:Object}}
   */
  function changeStatus(session, newStatus, opts) {
    const o = opts || {};
    const gate = R.checkStatusChange(session.working, newStatus);
    if (!gate.allowed) return { ok: false, reason: 'blocked', gate };
    if (gate.needsConfirm && !o.confirmed) return { ok: false, reason: 'confirm', gate };
    session.set('meta.status', { value: newStatus }, o.note || '');
    return { ok: true, gate };
  }

  /**
   * Records an approval decision or a go/no-go vote, judged by the version team (design 4.3, 4.4). Nothing is changed on refusal; the check is the model's own and applies with enforcement off too.
   * Approval of kind "any": any performer decides (value.data). Approval of kind "all" and go/no-go: one entry per position of the field, written by someone assigned to that position (input.entryKey).
   * @param {Object} session
   * @param {string} itemId
   * @param {{id:string,name:string}} user
   * @param {{decision?:'approved'|'rejected'|'pending', entryKey?:string, vote?:'go'|'no_go'|'pending', comment?:string}} input
   * @returns {{ok:true} | {ok:false, reason:'unknown'|'not-decision'|'unstaffed'|'not-slot'|'role'|'invalid'|'comment'}}
   *   unstaffed = the position that would decide has nobody assigned; not-slot = the entry key is not a position of the field; role = the user is not assigned to the position(s)
   */
  function applyDecision(session, itemId, user, input) {
    const found = P.findItem(session.working, itemId);
    if (!found) return { ok: false, reason: 'unknown' };
    const item = found.item;
    const type = item.def.type;
    if (type !== 'approval' && type !== 'gonogo') return { ok: false, reason: 'not-decision' };
    const comment = input.comment || '';
    const idx = TEAM.teamIndex(session.working);
    const slotted = TEAM.slotKeys(item).length > 0 || type === 'gonogo' || TEAM.approvalModeOf(item) === 'all';
    if (!slotted) {
      if (!TEAM.canPerform(user.id, item, idx)) return { ok: false, reason: TEAM.performersSpec(item).mode === 'positions' && TEAM.waitingFor(item, idx).length ? 'unstaffed' : 'role' };
    } else {
      if (TEAM.slotKeys(item).indexOf(input.entryKey) === -1) return { ok: false, reason: 'not-slot' };
      if (!TEAM.canActForSlot(user.id, item, input.entryKey, idx)) return { ok: false, reason: TEAM.usersAt(idx, input.entryKey).length ? 'role' : 'unstaffed' };
    }
    if (type === 'approval') {
      if (['approved', 'rejected', 'pending'].indexOf(input.decision) === -1) return { ok: false, reason: 'invalid' };
      if (input.decision === 'rejected' && item.def.config.requireCommentOnReject && !comment.trim()) return { ok: false, reason: 'comment' };
      if (slotted) session.set('item:' + itemId + '.value.entries.' + input.entryKey, { data: { decision: input.decision, comment } });
      else session.patch('item:' + itemId + '.value', { data: { decision: input.decision, comment } });
      return { ok: true };
    }
    if (['go', 'no_go', 'pending'].indexOf(input.vote) === -1) return { ok: false, reason: 'invalid' };
    session.set('item:' + itemId + '.value.entries.' + input.entryKey, { data: { vote: input.vote, comment } });
    return { ok: true };
  }

  /**
   * What the template has that the version lacks (DATA_MODEL §6): stages whose id is in no version stage origin, and
   * fields whose id is in no version field origin. Template-hidden stages/fields are left out unless includeHidden.
   * @param {Object} versionDoc @param {Object} tplDoc @param {{includeHidden?:boolean}} [opts]
   * @returns {{stages:{stage:Object, items:Object[]}[], items:{versionStageId:string, stage:Object, item:Object}[], isEmpty:boolean}}
   */
  function pullDiff(versionDoc, tplDoc, opts) {
    const includeHidden = !!(opts && opts.includeHidden);
    const knownStages = {};
    const knownItems = {};
    versionDoc.stages.forEach((s) => {
      if (s.origin && s.origin.templateStageId) knownStages[s.origin.templateStageId] = s;
      s.items.forEach((i) => { if (i.origin && i.origin.templateItemId) knownItems[i.origin.templateItemId] = true; });
    });
    const out = { stages: [], items: [], isEmpty: true };
    tplDoc.stages.forEach((ts) => {
      if (ts.def.hidden && !includeHidden) return;
      const visible = ts.items.filter((i) => includeHidden || !i.def.hidden);
      const vs = knownStages[ts.id];
      if (!vs) {
        out.stages.push({ stage: ts, items: visible });
        return;
      }
      visible.filter((i) => !knownItems[i.id]).forEach((i) => out.items.push({ versionStageId: vs.id, stage: ts, item: i }));
    });
    out.isEmpty = out.stages.length === 0 && out.items.length === 0;
    return out;
  }

  /**
   * Adds the selected template stages/fields to a version session as whole new elements (ids and origin links preserved);
   * nothing existing is touched. Fields of a selected new stage are all added unless selection.itemIds is given.
   * A template field whose performers are missing or invalid is not copied (it would be a locked, unsaveable field): it is listed in `skipped` with reason 'no-performers'.
   * A field whose addition would close a dependency cycle with what the version holds (dependencyCycles.newDeadlock) is not copied either: 'dependency-cycle'. Fields are judged one by one as they are added, so what remains is cycle free.
   * @param {Object} session version session
   * @param {Object} tplDoc @param {{stageIds?:string[], itemIds?:string[]}} selection template stage/field ids
   * @param {{id:string,name:string}} actor @param {string} now
   * @returns {{addedStages:string[], addedItems:string[], skipped:{id:string, reason:string}[]}}
   */
  function applyPull(session, tplDoc, selection, actor, now) {
    const by = ref(actor);
    const stageIds = selection.stageIds || [];
    const itemIds = selection.itemIds;
    const planned = session.working.meta.plannedRelease.value;
    const diff = pullDiff(session.working, tplDoc, { includeHidden: true });
    const res = { addedStages: [], addedItems: [], skipped: [] };
    const before = E.deepClone(session.working);
    /** Adds one chosen template field to a stage of the version, unless it cannot be taken. */
    const add = (stageId, source) => {
      if (TEAM.performersSpec(source).damaged) { res.skipped.push({ id: source.id, reason: 'no-performers' }); return; }
      const item = itemFromTemplate(source, planned, by, now, performersOf(source));
      const withIt = { stages: session.working.stages.map((s) => (s.id === stageId ? Object.assign({}, s, { items: s.items.concat([item]) }) : s)) };
      if (DC.newDeadlock(before, withIt).length) { res.skipped.push({ id: source.id, reason: 'dependency-cycle' }); return; }
      session.addItem(stageId, item);
      res.addedItems.push(source.id);
    };

    diff.stages.forEach(({ stage, items }) => {
      if (stageIds.indexOf(stage.id) === -1) {
        items.filter((i) => itemIds && itemIds.indexOf(i.id) !== -1).forEach((i) => res.skipped.push({ id: i.id, reason: 'stage-not-selected' }));
        return;
      }
      session.addStage(stageFromTemplate(stage, by, now));
      res.addedStages.push(stage.id);
      items.filter((i) => (itemIds ? itemIds.indexOf(i.id) !== -1 : !i.def.hidden)).forEach((i) => add(stage.id, i));
    });
    diff.items.forEach(({ versionStageId, item }) => {
      if (itemIds && itemIds.indexOf(item.id) !== -1) add(versionStageId, item);
    });
    return res;
  }

  /**
   * One dashboard row for a version.
   * @param {Object} doc @param {{productName:(id:string)=>string, userName:(id:string)=>string, tagName?:(id:string)=>string, riskRule?:(templateId:string)=>Object|undefined, isActiveUser?:((userId:string)=>boolean)|null}} ctx isActiveUser: who can act (users.activeCheck; absent = everyone on the team counts as staffing); tagName: '' for a deleted tag; riskRule: the risk rule of the template the version was made from, looked up live by origin.templateId (templates.riskRuleIndex), absent/invalid = the default @param {Date|string|number} now
   * @returns {{id:string, productName:string, name:string, versionNumber:string, tags:string[], tagIds:string[], status:string, plannedRelease:string,
   *   progressPercent:number, riskRule:{blocked:boolean, soonRules:{stage:string,days:number}[]}, stageStates:{id:string,title:string,state:string}[], alerts:string[], blockedItems:Object[], overdueStages:Object[], pastDue:boolean, unstaffed:number, unstaffedPositions:string[], health:string, currentStage:Object|null, teamUserIds:string[], teamDamaged:boolean, teamMapDamaged:boolean}}
   *   health = compute.versionHealth under the template's risk rule (riskRule = the rule it was judged by); currentStage = compute.stageForNow (null without visible stages); teamUserIds = the distinct visible members of the version team
   *   unstaffed = how many positions of the version nobody is assigned to (unstaffedPositions = their ids);
   *   teamDamaged = the team list in the file is damaged (the whole `team` is not an object, or a key/element in it is malformed);
   *   teamMapDamaged = the whole `team` is not an object (then unstaffed is meaningless); implies teamDamaged
   */
  function summarize(doc, ctx, now) {
    const st = C.versionState(doc, now);
    const templateId = doc.origin && typeof doc.origin.templateId === 'string' ? doc.origin.templateId : '';
    const riskRule = C.riskRuleOrDefault(ctx.riskRule && templateId ? ctx.riskRule(templateId) : undefined);
    const teamIdx = TEAM.teamIndex(doc);
    const m = (k) => doc.meta[k].value;
    const tagIds = doc.meta.tags && Array.isArray(doc.meta.tags.value) ? doc.meta.tags.value.filter((x) => typeof x === 'string') : [];
    const unstaffedIds = TEAM.unstaffedPositions(doc, TEAM.activeIndex(teamIdx, ctx.isActiveUser));
    const alerts = [];
    if (st.blockedItems.length) alerts.push('שדה חסום');
    if (st.overdueStages.length) alerts.push('שלב באיחור');
    if (st.pastDue) alerts.push('תאריך יעד עבר');
    return {
      id: doc.id, productName: ctx.productName(m('productId')), name: m('name'), versionNumber: m('versionNumber'),
      tagIds, tags: tagIds.map((id) => (ctx.tagName ? ctx.tagName(id) : id)).filter(Boolean),
      status: m('status'), plannedRelease: m('plannedRelease'),
      progressPercent: st.progress.percent, stageStates: st.stages, alerts, blockedItems: st.blockedItems, overdueStages: st.overdueStages, pastDue: st.pastDue,
      unstaffed: unstaffedIds.length, unstaffedPositions: unstaffedIds,
      health: C.versionHealth({ status: m('status'), plannedRelease: m('plannedRelease'), pastDue: st.pastDue, blockedCount: st.blockedItems.length, overdueCount: st.overdueStages.length, stageDone: C.stageDoneMap(doc) }, now, riskRule),
      riskRule,
      currentStage: C.stageForNow(doc), teamUserIds: teamIdx.members.slice(),
      teamDamaged: teamIdx.damagedMap || teamIdx.damagedKeys.length > 0, teamMapDamaged: teamIdx.damagedMap
    };
  }

  const api = {
    META_FIELDS, CHECKED_DETAILS, createVersionFromTemplate, versionFileName, findDuplicate, detailsProblems, isActive,
    changeStatus, applyDecision, pullDiff, applyPull, summarize
  };
  const VT = (root.VT = root.VT || {});
  VT.versions = api;
  if (isNode) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
