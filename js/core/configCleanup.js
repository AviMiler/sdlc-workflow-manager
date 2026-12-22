// When a saved edit of a field definition or side list permanently drops options, checklist entries or columns, the values, rows and cells of the same file that pointed at them are cleaned (ConfigCleanup.cs mirrors this).
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const E = isNode ? require('./elements.js') : root.VT.elements;
  const P = isNode ? require('./paths.js') : root.VT.paths;

  const isPlain = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const listOf = (v) => (Array.isArray(v) ? v.filter(isPlain) : []);

  /** @param {Object} config a field or side-list config @returns {string[]} the ids of its options, entries, columns and column options */
  function idsOf(config) {
    const c = isPlain(config) ? config : {};
    const columns = listOf(c.columns);
    return [].concat(listOf(c.entries), listOf(c.options), columns, ...columns.map((x) => listOf(x.options))).map((x) => x.id);
  }

  /** @returns {Object|null} a copy of value data without the gone ids (a selection, cells of a gone column, cells holding a gone option), or null when nothing pointed at them */
  function purged(data, gone) {
    if (!isPlain(data)) return null;
    const out = E.deepClone(data);
    let changed = false;
    if (Array.isArray(out.selected) && out.selected.some((x) => gone.has(x))) { out.selected = out.selected.filter((x) => !gone.has(x)); changed = true; }
    else if (gone.has(out.selected)) { delete out.selected; changed = true; }
    ['cells', 'kinds'].forEach((map) => {
      if (!isPlain(out[map])) return;
      Object.keys(out[map]).forEach((k) => {
        if (!gone.has(k) && !(map === 'cells' && gone.has(out.cells[k]))) return;
        delete out[map][k];
        if (map === 'cells' && isPlain(out.kinds)) delete out.kinds[k];
        changed = true;
      });
    });
    return changed ? out : null;
  }

  /** Cleans the rows of one entries map: a row keyed by a gone id (a checklist mark) is removed, the others lose the gone ids from their data. */
  function cleanEntries(entries, gone, actor, now) {
    if (!isPlain(entries)) return;
    Object.keys(entries).forEach((key) => {
      if (gone.has(key)) { delete entries[key]; return; }
      const data = entries[key] && purged(entries[key].data, gone);
      if (data) entries[key] = E.applyChange(entries[key], Object.assign(E.contentOf(entries[key]), { data }), actor, now, '');
    });
  }

  /**
   * Called by the merge after it replaced the element at `path`.
   * @param {Object} doc mutated in place @param {string} path an item def or side list; anything else is left alone
   * @param {Object} before the element as it was @param {Object} after the element as written @param {{id:string,name:string}} actor @param {string} now
   * @returns {void}
   */
  function afterChange(doc, path, before, after, actor, now) {
    const p = P.parsePath(path);
    if ((p.kind !== 'itemDef' && p.kind !== 'sideList') || before.type !== after.type) return; // a type change keeps the old values, frozen
    const kept = new Set(idsOf(after.config));
    const gone = new Set(idsOf(before.config).filter((id) => !kept.has(id)));
    if (!gone.size) return;
    if (p.kind === 'sideList') { cleanEntries(after.entries, gone, actor, now); return; }
    const found = P.findItem(doc, p.itemId);
    const value = found && found.item.value;
    if (!value) return;
    const data = purged(value.data, gone);
    if (data) found.item.value = E.applyChange(value, Object.assign(E.contentOf(value), { data }), actor, now, '');
    cleanEntries(found.item.value.entries, gone, actor, now);
  }

  const api = { afterChange };
  const VT = (root.VT = root.VT || {});
  VT.configCleanup = api;
  if (isNode) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
