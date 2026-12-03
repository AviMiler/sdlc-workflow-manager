// Versions: template -> version copy, file naming/duplicates, status change through the release gate, approval role checks, pull-from-template (the details group matched by kind), dashboard summary.
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const E = isNode ? require('../core/elements.js') : root.VT.elements;
  const IDS = isNode ? require('../core/ids.js') : root.VT.ids;
  const P = isNode ? require('../core/paths.js') : root.VT.paths;
  const F = isNode ? require('./fieldTypes.js') : root.VT.fieldTypes;
  const C = isNode ? require('./compute.js') : root.VT.compute;
  const R = isNode ? require('./rules.js') : root.VT.rules;
  const AL = isNode ? require('../core/accessLists.js') : root.VT.accessLists;

  const META_FIELDS = ['name', 'versionNumber', 'productId', 'versionType', 'plannedRelease', 'jiraLink', 'notes', 'status'];

  /** @param {{id:string,name:string}} a @returns {{id:string,name:string}} only id and name (never other user fields) */
  const ref = (a) => ({ id: a.id, name: a.name });

  /** @param {Object} def item def @param {string} planned "YYYY-MM-DD" or "" @returns {string|null} planned release + dueOffsetDays */
  function dueDateFor(def, planned) {
    if (typeof def.dueOffsetDays !== 'number' || !/^\d{4}-\d{2}-\d{2}$/.test(planned || '')) return null;
    return C.addDays(planned, def.dueOffsetDays);
  }

  /**
   * The content of the access element a version copy starts with: the template's position rows plus, for each of those positions, the users picked for it at creation (user rows, once each).
   * A field's list that the template restricted to positions records them in `restrict` (set here, never changed afterwards); a stage has none.
   * @param {Object} node a template stage or field @param {Object<string,string[]>} [picks] position id -> user ids
   * @returns {{responsible:Object[], approvers?:Object[], restrict?:Object}}
   */
  function templateAccessContent(node, picks) {
    const a = AL.accessOf(node);
    const isStage = Array.isArray(node.items);
    const build = (rows) => {
      const out = rows.map((e) => ({ kind: e.kind, id: e.id }));
      const seen = {};
      out.forEach((e) => { seen[e.kind + ':' + e.id] = true; });
      rows.filter((e) => e.kind === 'position').forEach((e) => ((picks && picks[e.id]) || []).forEach((uid) => {
        if (!seen['user:' + uid]) { seen['user:' + uid] = true; out.push({ kind: 'user', id: uid }); }
      }));
      return out;
    };
    const out = { responsible: build(a.responsible) };
    if (!isStage && (node.def.type === 'approval' || node.def.type === 'gonogo' || a.approvers.length)) out.approvers = build(a.approvers);
    if (!isStage) {
      const restrict = {};
      [['responsible', a.responsible], ['approvers', a.approvers]].forEach(([list, rows]) => {
        const ids = rows.filter((e) => e.kind === 'position').map((e) => e.id);
        if (ids.length && (list === 'responsible' || out.approvers)) restrict[list] = ids;
      });
      if (Object.keys(restrict).length) out.restrict = restrict;
    }
    return out;
  }

  /** @param {Object} content access content @returns {string[]} the user ids named in its lists */
  function usersIn(content) {
    const ids = [];
    ['responsible', 'approvers'].forEach((k) => (content[k] || []).forEach((e) => { if (e.kind === 'user' && ids.indexOf(e.id) === -1) ids.push(e.id); }));
    return ids;
  }

  /**
   * Copies a template item into version form: fresh def element, origin link, empty value element (except display-only), and the access element when `access` is given.
   * @param {Object} tplItem @param {string} planned @param {{id:string,name:string}} actor @param {string} now @param {{responsible:Object[], approvers?:Object[]}} [access] its content (ignored for display-only fields)
   */
  function itemFromTemplate(tplItem, planned, actor, now, access) {
    const item = { id: tplItem.id, origin: { templateItemId: tplItem.id }, def: E.newElement(E.contentOf(tplItem.def), actor, now) };
    if (access && AL.carriesAccess(tplItem)) item.access = E.newElement(access, actor, now);
    if (!F.isDisplayOnly(tplItem.def.type)) {
      item.value = E.newElement({ data: {}, na: null, dueDate: dueDateFor(tplItem.def, planned), assignee: null }, actor, now);
    }
    return item;
  }

  /** Copies a template stage (def and, when `access` is given, its access element; no items) into version form. The details group never gets a stage-level list. */
  function stageFromTemplate(tplStage, actor, now, access) {
    const stage = { id: tplStage.id, origin: { templateStageId: tplStage.id }, def: E.newElement(E.contentOf(tplStage.def), actor, now), items: [] };
    if (access && !IDS.isDetailsStage(tplStage)) stage.access = E.newElement(access, actor, now);
    return stage;
  }

  /**
   * Builds a new version document from a template: full copy of structure, rules and the template's responsible/approvers lists (once, from then on independent), all elements at rev 1
   * by the creator, dueDate computed from dueOffsetDays + planned release. The template is not modified. schemaVersion 2.
   * @param {Object} tpl template document
   * @param {{name:string,versionNumber:string,productId:string,versionType?:string,plannedRelease?:string,jiraLink?:string,notes?:string,status?:string}} meta
   * @param {{id:string,name:string}} actor creator (only id and name are stored)
   * @param {string} now ISO timestamp
   * @param {{rng?:()=>number, picks?:Object<string,string[]>}} [opts] picks: position id -> user ids chosen at creation; they join every list that names the position and become members (via 'field').
   *   The creator is always a member (via 'creator') and the version's only manager.
   * @returns {Object} version document (not yet written; see storage.createDocument and versionFileName)
   */
  function createVersionFromTemplate(tpl, meta, actor, now, opts) {
    const by = ref(actor);
    const values = Object.assign({ versionType: tpl.def.versionType, plannedRelease: '', jiraLink: '', notes: '', status: 'planning' }, meta);
    const metaEls = {};
    META_FIELDS.forEach((k) => { metaEls[k] = E.newElement({ value: values[k] === undefined ? '' : values[k] }, by, now); });
    const planned = values.plannedRelease;
    const picks = (opts && opts.picks) || {};
    const doc = {
      schemaVersion: 2,
      id: IDS.newId('ver', opts && opts.rng),
      origin: { templateId: tpl.id, templateRev: tpl.rev, createdAt: now, createdBy: by },
      meta: metaEls,
      rules: E.newElement(E.contentOf(tpl.rules), by, now),
      stages: tpl.stages.map((s) => {
        const stage = stageFromTemplate(s, by, now, templateAccessContent(s, picks));
        stage.items = s.items.map((i) => itemFromTemplate(i, planned, by, now, templateAccessContent(i, picks)));
        return stage;
      }),
      linkedScreens: {},
      members: { [by.id]: E.newElement({ via: 'creator', hidden: false }, by, now) },
      managers: { [by.id]: E.newElement({ hidden: false }, by, now) }
    };
    const picked = [];
    doc.stages.forEach((s) => [s].concat(s.items).forEach((n) => { if (n.access) usersIn(n.access).forEach((id) => { if (picked.indexOf(id) === -1) picked.push(id); }); }));
    picked.filter((id) => id !== by.id).forEach((id) => { doc.members[id] = E.newElement({ via: 'field', hidden: false }, by, now); });
    return doc;
  }

  /** @param {string} productId @param {string} versionNumber @param {() => number} [rng] @returns {string} "<productId>__<versionNumber>__<rand4>.json" with illegal characters as "_" */
  function versionFileName(productId, versionNumber, rng) {
    const clean = (s) => String(s).replace(/[\\/:*?"<>|\s\x00-\x1f]/g, '_');
    return clean(productId) + '__' + clean(versionNumber) + '__' + IDS.rand4(rng) + '.json';
  }

  /** @param {{file:string,state:string,doc?:Object}[]} entries loaded version entries @param {string} productId @param {string} versionNumber @returns {string|null} file of an existing version with that product + number */
  function findDuplicate(entries, productId, versionNumber) {
    const hit = entries.find((e) => e.state === 'ok' && e.doc.meta && e.doc.meta.productId.value === productId && e.doc.meta.versionNumber.value === versionNumber);
    return hit ? hit.file : null;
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
   * Records an approval decision or a go/no-go vote, enforcing the approvers list of the field (design 3.2). Nothing is changed on refusal.
   * @param {Object} session
   * @param {string} itemId
   * @param {{id:string,name:string,positions?:string[],roles?:string[]}} user
   * @param {{decision?:'approved'|'rejected'|'pending', entryKey?:string, vote?:'go'|'no_go'|'pending', comment?:string}} input
   * @returns {{ok:true} | {ok:false, reason:'unknown'|'not-decision'|'role'|'invalid'|'comment'}}
   */
  function applyDecision(session, itemId, user, input) {
    const found = P.findItem(session.working, itemId);
    if (!found) return { ok: false, reason: 'unknown' };
    const item = found.item;
    const comment = input.comment || '';
    if (item.def.type === 'approval') {
      if (!F.canDecide(item, user)) return { ok: false, reason: 'role' };
      if (['approved', 'rejected', 'pending'].indexOf(input.decision) === -1) return { ok: false, reason: 'invalid' };
      if (input.decision === 'rejected' && item.def.config.requireCommentOnReject && !comment.trim()) return { ok: false, reason: 'comment' };
      session.patch('item:' + itemId + '.value', { data: { decision: input.decision, comment } });
      return { ok: true };
    }
    if (item.def.type === 'gonogo') {
      if (!F.canDecide(item, user, input.entryKey)) return { ok: false, reason: 'role' };
      if (['go', 'no_go', 'pending'].indexOf(input.vote) === -1) return { ok: false, reason: 'invalid' };
      session.set('item:' + itemId + '.value.entries.' + input.entryKey, { data: { vote: input.vote, comment } });
      return { ok: true };
    }
    return { ok: false, reason: 'not-decision' };
  }

  /**
   * What the template has that the version lacks (DATA_MODEL §6): stages whose id is in no version stage origin, and
   * fields whose id is in no version field origin. Template-hidden stages/fields are left out unless includeHidden.
   * The details group is matched by kind (a version's lazily created group has no origin): its new template fields are offered inside the version's group, never as a second group.
   * @param {Object} versionDoc @param {Object} tplDoc @param {{includeHidden?:boolean}} [opts]
   * @returns {{stages:{stage:Object, items:Object[]}[], items:{versionStageId:string, stage:Object, item:Object}[], isEmpty:boolean}}
   */
  function pullDiff(versionDoc, tplDoc, opts) {
    const includeHidden = !!(opts && opts.includeHidden);
    const knownStages = {};
    const knownItems = {};
    const versionDetails = versionDoc.stages.find(IDS.isDetailsStage) || null;
    versionDoc.stages.forEach((s) => {
      if (s.origin && s.origin.templateStageId) knownStages[s.origin.templateStageId] = s;
      s.items.forEach((i) => { if (i.origin && i.origin.templateItemId) knownItems[i.origin.templateItemId] = true; });
    });
    const out = { stages: [], items: [], isEmpty: true };
    tplDoc.stages.forEach((ts) => {
      if (ts.def.hidden && !includeHidden) return;
      const visible = ts.items.filter((i) => includeHidden || !i.def.hidden);
      const vs = IDS.isDetailsStage(ts) ? versionDetails : knownStages[ts.id];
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

    // pulled fields start with the suggestion of their version stage (design 4.1, owner decision D4), never with the template lists; a pulled stage starts with an empty list
    const suggestion = (stageNode) => { const s = AL.suggestResponsible(AL.accessOf(stageNode)); return { responsible: s.responsible }; };
    diff.stages.forEach(({ stage, items }) => {
      if (stageIds.indexOf(stage.id) === -1) {
        items.filter((i) => itemIds && itemIds.indexOf(i.id) !== -1).forEach((i) => res.skipped.push({ id: i.id, reason: 'stage-not-selected' }));
        return;
      }
      session.addStage(stageFromTemplate(stage, by, now, { responsible: [] }));
      res.addedStages.push(stage.id);
      items
        .filter((i) => (itemIds ? itemIds.indexOf(i.id) !== -1 : !i.def.hidden))
        .forEach((i) => {
          session.addItem(stage.id, itemFromTemplate(i, planned, by, now, { responsible: [] }));
          res.addedItems.push(i.id);
        });
    });
    diff.items.forEach(({ versionStageId, item }) => {
      if (!itemIds || itemIds.indexOf(item.id) === -1) return;
      session.addItem(versionStageId, itemFromTemplate(item, planned, by, now, suggestion(P.findStage(session.working, versionStageId))));
      res.addedItems.push(item.id);
    });
    return res;
  }

  /**
   * One dashboard row for a version.
   * @param {Object} doc @param {{productName:(id:string)=>string, userName:(id:string)=>string}} ctx @param {Date|string|number} now
   * @returns {{id:string, productName:string, name:string, versionNumber:string, versionType:string, status:string, plannedRelease:string,
   *   progressPercent:number, stageStates:{id:string,title:string,state:string}[], alerts:string[], blockedItems:Object[], overdueItems:Object[], pastDue:boolean}}
   */
  function summarize(doc, ctx, now) {
    const st = C.versionState(doc, now);
    const m = (k) => doc.meta[k].value;
    const alerts = [];
    if (st.blockedItems.length) alerts.push('שדה חסום');
    if (st.overdueItems.length) alerts.push('שדה באיחור');
    if (st.pastDue) alerts.push('תאריך יעד עבר');
    return {
      id: doc.id, productName: ctx.productName(m('productId')), name: m('name'), versionNumber: m('versionNumber'), versionType: m('versionType'),
      status: m('status'), plannedRelease: m('plannedRelease'),
      progressPercent: st.progress.percent, stageStates: st.stages, alerts, blockedItems: st.blockedItems, overdueItems: st.overdueItems, pastDue: st.pastDue
    };
  }

  const api = {
    META_FIELDS, dueDateFor, createVersionFromTemplate, versionFileName, findDuplicate, isActive,
    changeStatus, applyDecision, pullDiff, applyPull, summarize
  };
  const VT = (root.VT = root.VT || {});
  VT.versions = api;
  if (isNode) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
