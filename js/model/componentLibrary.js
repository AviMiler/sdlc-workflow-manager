// Component library model (SPEC 5.13, pure): component files (components/<cmp_id>.json: def, sections with table columns and statuses marked "done" for a plan, extra fields for a general-info form), the system-wide environments file (components/environments.json), their normalized read form, new components / sections / statuses / environments, the library index built from a folder listing, and the snapshot an archived version keeps.
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const E = isNode ? require('../core/elements.js') : root.VT.elements;
  const IDS = isNode ? require('../core/ids.js') : root.VT.ids;
  const K = isNode ? require('./componentKinds.js') : root.VT.componentKinds;

  const DIR = 'components';
  const ENV_FILE = 'environments.json';
  const ENV_PATH = DIR + '/' + ENV_FILE;
  const SCHEMA = 1;
  const FILE_RE = /^cmp_[a-z0-9]{8}\.json$/;
  /** The statuses a new plan component starts with (the first visible one is the default of every record). */
  const DEFAULT_STATUSES = [{ label: 'לא בוצע', done: false }, { label: 'בוצע', done: true }];

  const isPlain = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const has = (o, k) => isPlain(o) && Object.prototype.hasOwnProperty.call(o, k);
  const num = (v) => (typeof v === 'number' && isFinite(v) ? v : 0);
  const byOrder = (a, b) => a.order - b.order || String(a.at || '').localeCompare(String(b.at || '')) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

  /**
   * @typedef {{id:string, label:string, kind:string, hidden:boolean, options?:{id:string,label:string,hidden?:boolean}[]}} Column a list_table column (listTypes TABLE_KINDS)
   * @typedef {{id:string, label:string, order:number, hidden:boolean, columns:Column[], at?:string}} Section
   * @typedef {{id:string, label:string, done:boolean, hidden:boolean}} Status
   * @typedef {{id:string, label:string, type:string, config:Object, order:number, hidden:boolean}} FormField an extra field of a "form" component (type: componentForm.EXTRA_TYPES; the fixed base fields are not stored)
   * @typedef {{id:string, kind:string, name:string, description:string, hidden:boolean, sections:Section[], statuses:Status[], fields:FormField[]}} Definition the read form of a component file (sections and fields sorted, hidden ones included; sections / statuses stay empty for a form and fields for a plan)
   * @typedef {{id:string, label:string, order:number, hidden:boolean}} Environment
   * @typedef {{state:'ok', def:Definition}|{state:'damaged'|'newer'|'unknown-kind', name?:string}} LibraryEntry
   * @typedef {{components:Object<string,LibraryEntry>, environments:Environment[], snapshot?:boolean}} Library environments: every environment (hidden ones too), sorted
   */

  /** @param {string} id a cmp_ id @returns {string} the component's file path */
  const pathOf = (id) => DIR + '/' + id + '.json';

  /** @param {string} file a file name inside components/ @returns {boolean} the name of a component file (not the environments file, not junk) */
  const isComponentFile = (file) => FILE_RE.test(String(file || ''));

  /** @param {Object} el a section element @returns {Section} its content, normalized (columns copied as stored) */
  function sectionOf(id, el) {
    return { id, label: String(el.label || ''), order: num(el.order), hidden: el.hidden === true, columns: Array.isArray(el.columns) ? E.deepClone(el.columns.filter(isPlain)) : [], at: el.at };
  }

  /** @param {*} list @returns {Status[]} the stored status list, keeping only sound entries */
  function statusesOf(list) {
    return (Array.isArray(list) ? list : []).filter((s) => isPlain(s) && IDS.isId(s.id, 'sts'))
      .map((s) => ({ id: s.id, label: String(s.label || ''), done: s.done === true, hidden: s.hidden === true }));
  }

  /** @param {string} id @param {Object} el a field element @returns {FormField} its content, normalized (config copied as stored) */
  function fieldOf(id, el) {
    return { id, label: String(el.label || ''), type: String(el.type || ''), config: isPlain(el.config) ? E.deepClone(el.config) : {}, order: num(el.order), hidden: el.hidden === true, at: el.at };
  }

  /**
   * @param {Object} doc a component file @returns {Definition|null} its read form; null when it is not a usable component document (no def element or no id)
   */
  function normalize(doc) {
    if (!isPlain(doc) || !isPlain(doc.def) || typeof doc.id !== 'string') return null;
    const sections = isPlain(doc.sections) ? doc.sections : {};
    const fields = isPlain(doc.fields) ? doc.fields : {};
    return {
      id: doc.id, kind: String(doc.def.kind || ''), name: String(doc.def.name || ''), description: String(doc.def.description || ''), hidden: doc.def.hidden === true,
      sections: Object.keys(sections).filter((k) => IDS.isId(k, 'sec') && isPlain(sections[k])).map((k) => sectionOf(k, sections[k])).sort(byOrder),
      statuses: statusesOf(doc.statuses && doc.statuses.list),
      fields: Object.keys(fields).filter((k) => IDS.isId(k, 'fld') && isPlain(fields[k])).map((k) => fieldOf(k, fields[k])).sort(byOrder).map((f) => { delete f.at; return f; })
    };
  }

  /** @param {Object} doc components/environments.json @returns {Environment[]} every environment (hidden ones too), sorted by order, then creation time, then id; damaged entries skipped */
  function environmentsOf(doc) {
    const m = isPlain(doc) && isPlain(doc.environments) ? doc.environments : {};
    return Object.keys(m).filter((k) => IDS.isId(k, 'env') && isPlain(m[k]))
      .map((k) => ({ id: k, label: String(m[k].label || ''), order: num(m[k].order), hidden: m[k].hidden === true, at: m[k].at }))
      .sort(byOrder).map((e) => ({ id: e.id, label: e.label, order: e.order, hidden: e.hidden }));
  }

  /**
   * The library index from a listing of components/ (storage.loadDir).
   * @param {{file:string, state:string, doc?:Object}[]} entries
   * @returns {Library} a component file that does not parse, has the wrong shape, an id that does not match its name or a kind this code does not know is listed (never dropped silently: versions show a notice)
   */
  function fromEntries(entries) {
    const out = { components: {}, environments: [] };
    (entries || []).forEach((e) => {
      if (!e) return;
      if (e.file === ENV_FILE) { if (e.state === 'ok') out.environments = environmentsOf(e.doc); return; }
      if (!isComponentFile(e.file)) return;
      const id = e.file.slice(0, -5);
      if (e.state === 'newer') { out.components[id] = { state: 'newer', name: e.doc && e.doc.def ? String(e.doc.def.name || '') : '' }; return; }
      const def = e.state === 'ok' && e.doc.id === id ? normalize(e.doc) : null;
      if (!def) { out.components[id] = { state: 'damaged' }; return; }
      out.components[id] = K.isKnown(def.kind) ? { state: 'ok', def } : { state: 'unknown-kind', name: def.name };
    });
    return out;
  }

  /** @param {Library} lib @param {{includeHidden?:boolean}} [o] @returns {Definition[]} the readable components, by name (hidden ones only on request) */
  function definitions(lib, o) {
    const all = Object.keys((lib && lib.components) || {}).map((id) => lib.components[id]).filter((x) => x.state === 'ok').map((x) => x.def);
    return all.filter((d) => (o && o.includeHidden) || !d.hidden).sort((a, b) => a.name.localeCompare(b.name, 'he') || (a.id < b.id ? -1 : 1));
  }

  /** @param {Library} lib @param {string} id @returns {LibraryEntry|null} */
  const entryOf = (lib, id) => (lib && has(lib.components, id) ? lib.components[id] : null);

  /** @param {Definition} def @returns {Section[]} visible sections in order */
  const visibleSections = (def) => def.sections.filter((s) => !s.hidden);
  /** @param {Definition} def @returns {Status[]} visible statuses in order */
  const visibleStatuses = (def) => def.statuses.filter((s) => !s.hidden);
  /** @param {Definition} def @returns {string|null} the default status of a record (the first visible status), null when there is none */
  const defaultStatus = (def) => { const v = visibleStatuses(def); return v.length ? v[0].id : null; };
  /** @param {Environment[]} envs @returns {Environment[]} the visible environments in order */
  const visibleEnvironments = (envs) => (envs || []).filter((e) => !e.hidden);
  /** @param {Section} s @returns {Column[]} the visible columns of a section */
  const visibleColumns = (s) => s.columns.filter((c) => !c.hidden);

  // ---------- new documents and parts ----------

  /** @param {Object<string,{order?:number}>|Object[]} items @returns {number} highest order + 10 (10 when empty) */
  function nextOrder(items) {
    const list = Array.isArray(items) ? items : Object.keys(items || {}).map((k) => items[k]);
    return list.reduce((m, x) => Math.max(m, isPlain(x) ? num(x.order) : 0), 0) + 10;
  }

  /**
   * @param {{kind:string, name:string, description?:string}} props @param {{id:string,name:string}} actor @param {string} now @param {()=>number} [rng]
   * @returns {Object} a new component file (schemaVersion 1, rev 1): a plan starts with no sections and the default statuses ("לא בוצע", "בוצע" = done); a form starts with no extra fields
   * @throws {Error} for a kind this code does not know
   */
  function newComponent(props, actor, now, rng) {
    if (!K.isKnown(props.kind)) throw new Error('Unknown component kind: ' + props.kind);
    const doc = {
      schemaVersion: SCHEMA, id: IDS.newId('cmp', rng), rev: 1,
      def: E.newElement({ kind: props.kind, name: String(props.name || '').trim(), description: String(props.description || ''), hidden: false }, actor, now),
      sections: {}
    };
    if (props.kind === 'form') doc.fields = {};
    if (props.kind === 'plan') doc.statuses = E.newElement({ list: DEFAULT_STATUSES.map((s) => ({ id: IDS.newId('sts', rng), label: s.label, done: s.done, hidden: false })) }, actor, now);
    return doc;
  }

  /**
   * A copy of a component under a new id: same sections (new section ids, same column ids: they are per section) and statuses (same ids), name + " (עותק)", every element at rev 1.
   * @param {Object} src component file @param {{id:string,name:string}} actor @param {string} now @param {()=>number} [rng] @returns {Object}
   */
  function cloneComponent(src, actor, now, rng) {
    const def = normalize(src);
    const doc = newComponent({ kind: def.kind, name: def.name + ' (עותק)', description: def.description }, actor, now, rng);
    def.sections.forEach((s) => { doc.sections[IDS.newId('sec', rng)] = E.newElement({ label: s.label, order: s.order, hidden: s.hidden, columns: E.deepClone(s.columns) }, actor, now); });
    def.fields.forEach((f) => { doc.fields[IDS.newId('fld', rng)] = E.newElement({ label: f.label, type: f.type, config: E.deepClone(f.config), order: f.order, hidden: f.hidden }, actor, now); });
    if (src.statuses) doc.statuses = E.newElement({ list: def.statuses.map((s) => Object.assign({}, s)) }, actor, now);
    return doc;
  }

  /** @param {Object} doc component file @param {string} label @param {()=>number} [rng] @returns {{id:string, content:{label:string, order:number, hidden:boolean, columns:Column[]}}} a new section (not stored) */
  function newSection(doc, label, rng) {
    return { id: IDS.newId('sec', rng), content: { label: String(label || '').trim(), order: nextOrder(doc.sections), hidden: false, columns: [] } };
  }

  /** @param {Object} doc component file @param {string} label @param {string} type one of componentForm.EXTRA_TYPES @param {Object} config the type's config ({} but for a select: {options}) @param {()=>number} [rng] @returns {{id:string, content:{label:string, type:string, config:Object, order:number, hidden:boolean}}} a new extra field (not stored) */
  const newField = (doc, label, type, config, rng) => ({ id: IDS.newId('fld', rng), content: { label: String(label || '').trim(), type, config: config || {}, order: nextOrder(doc.fields), hidden: false } });

  /** @param {string} label @param {boolean} done @param {()=>number} [rng] @returns {Status} */
  const newStatus = (label, done, rng) => ({ id: IDS.newId('sts', rng), label: String(label || '').trim(), done: !!done, hidden: false });

  /** @param {Object|null} envDoc the environments file (null when it does not exist yet) @param {string} label @param {()=>number} [rng] @returns {{id:string, content:{label:string, order:number, hidden:boolean}}} */
  function newEnvironment(envDoc, label, rng) {
    return { id: IDS.newId('env', rng), content: { label: String(label || '').trim(), order: nextOrder(envDoc && envDoc.environments), hidden: false } };
  }

  /** @returns {Object} a new, empty environments file */
  const newEnvironmentsDoc = () => ({ schemaVersion: SCHEMA, id: 'environments', rev: 1, environments: {} });

  // ---------- snapshot (archived versions, owner decision 2026-12-17) ----------

  /**
   * What an archived version keeps of the library: the definitions of the components on its (visible) list and the environments, as they read when it was archived.
   * @param {string[]} componentIds the version's visible component ids @param {Library} lib the live library @param {string} at ISO time
   * @returns {{at:string, environments:Environment[], components:Object<string,Definition>}|null} null when there is nothing to keep (no component on the list)
   *   A component that could not be read is left out: the archived version then reads it live (and shows "not available" if it still cannot be read).
   */
  function snapshotOf(componentIds, lib, at) {
    if (!componentIds.length) return null;
    const components = {};
    componentIds.forEach((id) => { const x = entryOf(lib, id); if (x && x.state === 'ok') components[id] = E.deepClone(x.def); });
    return { at, environments: E.deepClone(lib.environments || []), components };
  }

  /**
   * The library an archived version is shown with: its snapshot first, the live library for anything the snapshot lacks.
   * @param {Object} snap doc.componentSnapshot @param {Library} live @returns {Library} (snapshot:true when a snapshot was used)
   */
  function withSnapshot(snap, live) {
    if (!isPlain(snap)) return live;
    const components = Object.assign({}, (live && live.components) || {});
    const own = isPlain(snap.components) ? snap.components : {};
    Object.keys(own).forEach((id) => {
      const d = own[id];
      if (IDS.isId(id, 'cmp') && isPlain(d) && Array.isArray(d.sections) && Array.isArray(d.statuses) && (d.fields === undefined || Array.isArray(d.fields))) components[id] = K.isKnown(d.kind) ? { state: 'ok', def: d } : { state: 'unknown-kind', name: String(d.name || '') };
    });
    return { components, environments: Array.isArray(snap.environments) ? snap.environments.filter(isPlain) : (live && live.environments) || [], snapshot: true };
  }

  /** @param {Object} doc a version document @returns {Object} the same document without `componentSnapshot` (what the archive moves compare; a restored version drops it) */
  function withoutSnapshot(doc) {
    if (!isPlain(doc) || !has(doc, 'componentSnapshot')) return doc;
    const out = Object.assign({}, doc);
    delete out.componentSnapshot;
    return out;
  }

  /**
   * @param {{state:string, doc?:Object}[]} templateEntries a templates/ listing @param {string} componentId
   * @returns {number} how many visible templates carry the component on their list (not hidden on it)
   */
  function templateUseCount(templateEntries, componentId) {
    return (templateEntries || []).filter((e) => e && e.state === 'ok' && e.doc && !(e.doc.def && e.doc.def.hidden)
      && isPlain(e.doc.components) && isPlain(e.doc.components[componentId]) && e.doc.components[componentId].hidden !== true).length;
  }

  const api = {
    DIR, ENV_FILE, ENV_PATH, SCHEMA, DEFAULT_STATUSES, pathOf, isComponentFile, normalize, environmentsOf, fromEntries, definitions, entryOf,
    visibleSections, visibleStatuses, defaultStatus, visibleEnvironments, visibleColumns, nextOrder, newComponent, cloneComponent, newSection, newStatus, newField,
    newEnvironment, newEnvironmentsDoc, snapshotOf, withSnapshot, withoutSnapshot, templateUseCount
  };
  const VT = (root.VT = root.VT || {});
  VT.componentLibrary = api;
  if (isNode) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
