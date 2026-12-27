// Permanent deletion of one element: which path kinds can be deleted, the rev and subtree stamp a deletion entry is checked against (Deletion.cs mirrors this).
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;

  const KINDS = ['stage', 'item', 'entry', 'sideEntry', 'sideList', 'screen', 'team', 'manager', 'owner', 'lead', 'component', 'block', 'cmpRecord', 'user'];

  /** @param {string} kind parsed path kind @returns {boolean} true when an element of this kind can be permanently deleted */
  const deletable = (kind) => KINDS.indexOf(kind) !== -1;

  /** @param {{kind:string}} p parsed path @param {Object} node the element @returns {number} the rev a deletion's baseRev names: the def rev of a stage or field, else the element's own rev */
  const headRev = (p, node) => (p.kind === 'stage' || p.kind === 'item' ? node.def.rev : node.rev);

  /**
   * Every rev inside the element being deleted, so an edit made to any part of it by someone else makes the deletion a conflict.
   * A stage's fields are excluded (each has its own deletion entry); a version component includes its data.
   * @param {Object} doc @param {{kind:string, key?:string}} p parsed path @param {Object} node the element
   * @returns {string} sorted "place=rev" list; equal content of revs gives an equal string
   */
  function stampOf(doc, p, node) {
    const found = [];
    const walk = (value, place) => {
      if (!value || typeof value !== 'object') return;
      if (typeof value.rev === 'number') found.push(place + '=' + value.rev);
      Object.keys(value).forEach((k) => { if (k !== 'by' && k !== 'history' && !(p.kind === 'stage' && place === '' && k === 'items')) walk(value[k], place + '/' + k); });
    };
    walk(node, '');
    if (p.kind === 'component' && doc.componentData && Object.prototype.hasOwnProperty.call(doc.componentData, p.key)) walk(doc.componentData[p.key], '/data');
    return found.sort().join(',');
  }

  /** @param {Object} doc a whole file @returns {string} every rev in it: what a deletion of the file is checked against (versions have no file rev) */
  const docStamp = (doc) => stampOf(doc, { kind: 'doc' }, doc);

  const api = { deletable, headRev, stampOf, docStamp };
  const VT = (root.VT = root.VT || {});
  VT.deletion = api;
  if (isNode) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
