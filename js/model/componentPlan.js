// Deployment plan data of a version (SPEC 5.13, pure): the records of a "plan" component (`componentData.<cmp>.records.<rec>`: section, cells, responsible user, status per environment, order, hidden), numbering per section, the order written by a move (only the moved record), filters, "done X of Y" per environment, the single CSV (with a "חלק" column) and the print tables.
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const IDS = isNode ? require('../core/ids.js') : root.VT.ids;
  const L = isNode ? require('./listTypes.js') : root.VT.listTypes;
  const CL = isNode ? require('./componentLibrary.js') : root.VT.componentLibrary;
  const CSV = isNode ? require('./csv.js') : root.VT.csv;

  const isPlain = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const num = (v) => (typeof v === 'number' && isFinite(v) ? v : 0);

  /** @param {string} cmpId @param {string} recId @returns {string} the dirty path of a record */
  const PATH = (cmpId, recId) => 'cmp:' + cmpId + '.rec:' + recId;

  /**
   * @typedef {{sectionId:string, cells:Object<string,*>, responsible:string|null, status:Object<string,string>, order:number, hidden:boolean}} RecordContent
   * @typedef {RecordContent & {id:string, el:Object}} Record
   * @typedef {{responsible?:string, env?:string, status?:string}} Filter responsible '' | 'me' | a user id; env '' (any environment) | an env id; status '' | a status id
   */

  /** @param {Object} doc @param {string} cmpId @returns {Object<string,*>} the stored records map (empty when absent) */
  function mapOf(doc, cmpId) {
    const d = doc && isPlain(doc.componentData) ? doc.componentData[cmpId] : null;
    return isPlain(d) && isPlain(d.records) ? d.records : {};
  }

  /** @param {Object} el a record element @returns {RecordContent} its content, normalized */
  function contentOf(el) {
    return {
      sectionId: String(el.sectionId || ''), cells: isPlain(el.cells) ? Object.assign({}, el.cells) : {},
      responsible: typeof el.responsible === 'string' && el.responsible ? el.responsible : null,
      status: isPlain(el.status) ? Object.assign({}, el.status) : {}, order: num(el.order), hidden: el.hidden === true
    };
  }

  const sound = (m, id) => IDS.isId(id, 'rec') && isPlain(m[id]) && IDS.isId(m[id].sectionId, 'sec');
  const byOrder = (a, b) => a.order - b.order || String(a.el.at || '').localeCompare(String(b.el.at || '')) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

  /** @param {Object} doc @param {string} cmpId @param {{includeHidden?:boolean, sectionId?:string}} [o] @returns {Record[]} the records in execution order (order, creation time, id); damaged entries skipped */
  function records(doc, cmpId, o) {
    const m = mapOf(doc, cmpId);
    return Object.keys(m).filter((id) => sound(m, id)).map((id) => Object.assign({ id, el: m[id] }, contentOf(m[id])))
      .filter((r) => (o && o.includeHidden) || !r.hidden).filter((r) => !(o && o.sectionId) || r.sectionId === o.sectionId).sort(byOrder);
  }

  /** @param {Object} doc @param {string} cmpId @returns {number} records skipped as damaged (not an object, bad key, no section) */
  function skippedCount(doc, cmpId) {
    const m = mapOf(doc, cmpId);
    return Object.keys(m).filter((id) => !sound(m, id)).length;
  }

  /**
   * The execution number of every visible record of a section: 1, 2, 3... (owner decision מ24: numbering restarts in each section). Hidden records have none.
   * @param {Record[]} sectionRecords records of one section, in order (hidden ones may be included) @returns {Object<string,number>} record id -> number
   */
  function numbers(sectionRecords) {
    const out = {};
    let n = 0;
    sectionRecords.forEach((r) => { if (!r.hidden) out[r.id] = ++n; });
    return out;
  }

  /**
   * @param {Object} doc @param {string} cmpId @param {string} sectionId @param {()=>number} [rng]
   * @returns {{id:string, content:RecordContent}} a new, empty record at the end of the section (not stored)
   */
  function newRecord(doc, cmpId, sectionId, rng) {
    const all = records(doc, cmpId, { includeHidden: true, sectionId });
    const order = all.reduce((m, r) => Math.max(m, r.order), 0) + 10;
    return { id: IDS.newId('rec', rng), content: { sectionId, cells: {}, responsible: null, status: {}, order, hidden: false } };
  }

  /**
   * The new order of a record moved to `index` among the visible records of its section: a value between its new neighbours, so only the moved record is written.
   * @param {Record[]} visible the section's visible records in order (the moved one included) @param {string} id @param {number} index target position (0-based, clamped)
   * @returns {number|null} the new order; null when the record would not move
   */
  function moveOrder(visible, id, index) {
    const from = visible.findIndex((r) => r.id === id);
    if (from === -1) return null;
    const rest = visible.filter((r) => r.id !== id);
    const to = Math.max(0, Math.min(rest.length, index));
    if (to === from) return null;
    const prev = rest[to - 1];
    const next = rest[to];
    if (prev && next) return (prev.order + next.order) / 2;
    if (prev) return prev.order + 10;
    if (next) return next.order - 10;
    return null;
  }

  /**
   * @param {Object} def plan definition @param {{status:Object<string,string>}} rec @param {string} envId
   * @returns {string|null} the record's status in that environment: the stored one when the plan still defines it (hidden statuses too), else the default (the first visible status)
   */
  function statusOf(def, rec, envId) {
    const s = rec.status && rec.status[envId];
    if (s && def.statuses.some((x) => x.id === s)) return s;
    return CL.defaultStatus(def);
  }

  /** @param {Object} def @param {string|null} statusId @returns {boolean} the status is marked "done" */
  const isDone = (def, statusId) => def.statuses.some((x) => x.id === statusId && x.done);

  /** @param {Object} def @param {string|null} statusId @returns {string} its label ('' for none) */
  const statusLabel = (def, statusId) => { const s = def.statuses.find((x) => x.id === statusId); return s ? s.label : ''; };

  /** @param {Filter} f @returns {boolean} any filter is set */
  const isFiltering = (f) => !!(f && (f.responsible || f.env || f.status));

  /**
   * @param {Object} def @param {Record} rec @param {Filter} f @param {Object[]} envs the visible environments @param {string} [viewerId] for "שלי"
   * @returns {boolean} the record passes: responsible ('me' = the viewer), and the status in the chosen environment (any visible environment when none is chosen)
   */
  function matches(def, rec, f, envs, viewerId) {
    if (!f) return true;
    if (f.responsible === 'me' ? rec.responsible !== (viewerId || null) || !viewerId : f.responsible && rec.responsible !== f.responsible) return false;
    if (!f.status) return true;
    const envIds = f.env ? [f.env] : (envs || []).map((e) => e.id);
    return envIds.some((e) => statusOf(def, rec, e) === f.status);
  }

  /**
   * "בוצע X מתוך Y" per visible environment, over the visible records of the visible sections.
   * @param {Object} doc @param {string} cmpId @param {Object} def @param {Object[]} envs every environment (hidden ones are left out)
   * @returns {{id:string, label:string, done:number, total:number}[]}
   */
  function progress(doc, cmpId, def, envs) {
    const live = {};
    CL.visibleSections(def).forEach((s) => { live[s.id] = true; });
    const recs = records(doc, cmpId).filter((r) => live[r.sectionId]);
    return CL.visibleEnvironments(envs).map((e) => ({ id: e.id, label: e.label, total: recs.length, done: recs.filter((r) => isDone(def, statusOf(def, r, e.id))).length }));
  }

  /** @param {{done:number, total:number}} p one row of progress() @returns {string} "בוצע X מתוך Y" (the plan tab's header line and the summary tab) */
  const progressText = (p) => 'בוצע ' + p.done + ' מתוך ' + p.total;

  /**
   * How many visible records each visible section holds.
   * @param {Object} doc @param {string} cmpId @param {Object} def @returns {{id:string, label:string, count:number}[]}
   */
  function sectionCounts(doc, cmpId, def) {
    return CL.visibleSections(def).map((s) => ({ id: s.id, label: s.label, count: records(doc, cmpId, { sectionId: s.id }).length }));
  }

  /** @param {Object} section @returns {Object[]} listTypes columns (get / label / kind / options) of the section's visible columns */
  const columnsOf = (section) => L.columnsFor('list_table', { columns: section.columns });

  /**
   * The plan as one table, for the CSV (owner decision מ7): חלק, מספר, the union of the visible columns of the visible sections (columns with the same name merge into one; empty where a section has none), אחראי, one column per visible environment, עודכן על ידי, מתי.
   * Visible records only; filters never apply.
   * @param {Object} doc @param {string} cmpId @param {Object} def @param {Object[]} envs @param {{userName:(id:string)=>string}} ctx
   * @returns {string[][]} header row first
   */
  function tableRows(doc, cmpId, def, envs, ctx) {
    const sections = CL.visibleSections(def);
    const labels = [];
    sections.forEach((s) => columnsOf(s).forEach((c) => { const l = String(c.label || '').trim(); if (labels.indexOf(l) === -1) labels.push(l); }));
    const shownEnvs = CL.visibleEnvironments(envs);
    const out = [['חלק', 'מספר'].concat(labels, ['אחראי'], shownEnvs.map((e) => e.label), ['עודכן על ידי', 'מתי'])];
    sections.forEach((s) => {
      const cols = columnsOf(s);
      const recs = records(doc, cmpId, { sectionId: s.id });
      const nums = numbers(recs);
      recs.forEach((r) => {
        const cells = labels.map((l) => {
          const c = cols.find((x) => String(x.label || '').trim() === l);
          return c ? L.cellText(c, c.get({ cells: r.cells }), ctx) : '';
        });
        out.push([s.label, String(nums[r.id])].concat(cells, [r.responsible ? ctx.userName(r.responsible) : ''],
          shownEnvs.map((e) => statusLabel(def, statusOf(def, r, e.id))), [r.el.by && r.el.by.name ? r.el.by.name : '', r.el.at || '']));
      });
    });
    return out;
  }

  /** @param {Object} doc @param {string} cmpId @param {Object} def @param {Object[]} envs @param {{userName:(id:string)=>string}} ctx @returns {string} the CSV text (UTF-8 with BOM) */
  const csvText = (doc, cmpId, def, envs, ctx) => CSV.toCsv(tableRows(doc, cmpId, def, envs, ctx));

  /**
   * The printout of the plan tab (owner decision מ7: only from the tab, never in the version printout): one table per visible section of its visible records (filters never apply).
   * @returns {{id:string, label:string, headers:string[], rows:string[][]}[]}
   */
  function printSections(doc, cmpId, def, envs, ctx) {
    const shownEnvs = CL.visibleEnvironments(envs);
    return CL.visibleSections(def).map((s) => {
      const cols = columnsOf(s);
      const recs = records(doc, cmpId, { sectionId: s.id });
      const nums = numbers(recs);
      return {
        id: s.id, label: s.label, headers: ['#'].concat(cols.map((c) => c.label), ['אחראי'], shownEnvs.map((e) => e.label)),
        rows: recs.map((r) => [String(nums[r.id])].concat(cols.map((c) => L.cellText(c, c.get({ cells: r.cells }), ctx)), [r.responsible ? ctx.userName(r.responsible) : ''],
          shownEnvs.map((e) => statusLabel(def, statusOf(def, r, e.id)))))
      };
    });
  }

  /** @param {string} componentName @param {string} versionName @returns {string} a file name for the plan CSV (characters illegal in file names become "_") */
  function csvFileName(componentName, versionName) {
    const clean = (s) => String(s).replace(/[\\/:*?"<>|\s\x00-\x1f]/g, '_');
    return clean(componentName) + '_' + clean(versionName || 'גירסה') + '.csv';
  }

  const api = { PATH, contentOf, records, skippedCount, numbers, newRecord, moveOrder, statusOf, isDone, statusLabel, isFiltering, matches, progress, progressText, sectionCounts, columnsOf, tableRows, csvText, printSections, csvFileName };
  const VT = (root.VT = root.VT || {});
  VT.componentPlan = api;
  if (isNode) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
