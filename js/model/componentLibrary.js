// Component library model (SPEC 5.13, pure): component files (components/<cmp_id>.json: def {name, description, hidden} and blocks: field groups and tables, js/model/componentBlocks.js), the system-wide environments file (components/environments.json), their normalized read form, new components / blocks / environments, the library index built from a folder listing, and the snapshot an archived version keeps.
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const E = isNode ? require('../core/elements.js') : root.VT.elements;
  const IDS = isNode ? require('../core/ids.js') : root.VT.ids;
  const B = isNode ? require('./componentBlocks.js') : root.VT.componentBlocks;

  const DIR = 'components';
  const ENV_FILE = 'environments.json';
  const ENV_PATH = DIR + '/' + ENV_FILE;
  const SCHEMA = 1;
  const FILE_RE = /^cmp_[a-z0-9]{8}\.json$/;

  const isPlain = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const has = (o, k) => isPlain(o) && Object.prototype.hasOwnProperty.call(o, k);
  const num = (v) => (typeof v === 'number' && isFinite(v) ? v : 0);
  const byOrder = (a, b) => a.order - b.order || String(a.at || '').localeCompare(String(b.at || '')) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

  /**
   * @typedef {{id:string, type:string, title:string, order:number, hidden:boolean, config:Object}} Block a block of a component (componentBlocks): a field group {layout, fields} or a table {columns, numbered, statuses}
   * @typedef {{id:string, name:string, description:string, hidden:boolean, blocks:Block[]}} Definition the read form of a component file (blocks sorted, hidden ones included)
   * @typedef {{id:string, label:string, order:number, hidden:boolean}} Environment
   * @typedef {{state:'ok', def:Definition}|{state:'damaged'|'newer', name?:string}} LibraryEntry
   * @typedef {{components:Object<string,LibraryEntry>, environments:Environment[], snapshot?:boolean}} Library environments: every environment (hidden ones too), sorted
   */

  /** @param {string} id a cmp_ id @returns {string} the component's file path */
  const pathOf = (id) => DIR + '/' + id + '.json';

  /** @param {string} file a file name inside components/ @returns {boolean} the name of a component file (not the environments file, not junk) */
  const isComponentFile = (file) => FILE_RE.test(String(file || ''));

  /** @param {string} id @param {Object} el a block element @returns {Block & {at?:string}} its content, normalized (config copied as stored) */
  function blockOf(id, el) {
    return { id, type: String(el.type || ''), title: String(el.title || ''), order: num(el.order), hidden: el.hidden === true, config: isPlain(el.config) ? E.deepClone(el.config) : {}, at: el.at };
  }

  /**
   * @param {Object} doc a component file @returns {Definition|null} its read form; null when it is not a usable component document (no def element or no id). A block of an unknown type is left out.
   */
  function normalize(doc) {
    if (!isPlain(doc) || !isPlain(doc.def) || typeof doc.id !== 'string') return null;
    const blocks = isPlain(doc.blocks) ? doc.blocks : {};
    return {
      id: doc.id, name: String(doc.def.name || ''), description: String(doc.def.description || ''), hidden: doc.def.hidden === true,
      blocks: Object.keys(blocks).filter((k) => IDS.isId(k, 'blk') && isPlain(blocks[k]) && B.isBlockType(blocks[k].type)).map((k) => blockOf(k, blocks[k])).sort(byOrder).map((b) => { delete b.at; return b; })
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
   * @returns {Library} a component file that does not parse, has the wrong shape or an id that does not match its name is listed as damaged (never dropped silently: versions show a notice)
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
      out.components[id] = def ? { state: 'ok', def } : { state: 'damaged' };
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

  /** @param {Definition} def @returns {Block[]} visible blocks in order */
  const visibleBlocks = (def) => def.blocks.filter((b) => !b.hidden);
  /** @param {Environment[]} envs @returns {Environment[]} the visible environments in order */
  const visibleEnvironments = (envs) => (envs || []).filter((e) => !e.hidden);

  // ---------- new documents and parts ----------

  /** @param {Object<string,{order?:number}>|Object[]} items @returns {number} highest order + 10 (10 when empty) */
  function nextOrder(items) {
    const list = Array.isArray(items) ? items : Object.keys(items || {}).map((k) => items[k]);
    return list.reduce((m, x) => Math.max(m, isPlain(x) ? num(x.order) : 0), 0) + 10;
  }

  /**
   * @param {{name:string, description?:string}} props @param {{id:string,name:string}} actor @param {string} now @param {()=>number} [rng]
   * @returns {Object} a new, empty component file (schemaVersion 1, rev 1, no blocks: owner answer C8)
   */
  function newComponent(props, actor, now, rng) {
    return {
      schemaVersion: SCHEMA, id: IDS.newId('cmp', rng), rev: 1,
      def: E.newElement({ name: String(props.name || '').trim(), description: String(props.description || ''), hidden: false }, actor, now),
      blocks: {}
    };
  }

  /**
   * A copy of a component under a new id: the same blocks (new block ids; field, column and status ids are kept: they are per component and per table), name + " (עותק)", every element at rev 1.
   * @param {Object} src component file @param {{id:string,name:string}} actor @param {string} now @param {()=>number} [rng] @returns {Object}
   */
  function cloneComponent(src, actor, now, rng) {
    const def = normalize(src);
    const doc = newComponent({ name: def.name + ' (עותק)', description: def.description }, actor, now, rng);
    def.blocks.forEach((b) => { doc.blocks[IDS.newId('blk', rng)] = E.newElement({ type: b.type, title: b.title, order: b.order, hidden: b.hidden, config: E.deepClone(b.config) }, actor, now); });
    return doc;
  }

  /** @param {Object} doc component file @param {string} type 'fields' | 'table' @param {()=>number} [rng] @returns {{id:string, content:Object}} a new, empty block at the end (not stored) */
  const newBlock = (doc, type, rng) => ({ id: IDS.newId('blk', rng), content: B.newBlockContent(type, nextOrder(doc.blocks)) });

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
      if (IDS.isId(id, 'cmp') && isPlain(d) && Array.isArray(d.blocks)) components[id] = { state: 'ok', def: d };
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
    DIR, ENV_FILE, ENV_PATH, SCHEMA, pathOf, isComponentFile, normalize, environmentsOf, fromEntries, definitions, entryOf, visibleBlocks, visibleEnvironments,
    nextOrder, newComponent, cloneComponent, newBlock, newEnvironment, newEnvironmentsDoc, snapshotOf, withSnapshot, withoutSnapshot, templateUseCount
  };
  const VT = (root.VT = root.VT || {});
  VT.componentLibrary = api;
  if (isNode) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
