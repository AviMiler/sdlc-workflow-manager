// Minimal fake DOM (document + nodes + SVG namespace + focus tracking + document listeners + event firing + tree search helpers) for testing the js/ui files in node without a browser.
'use strict';

/** @returns {Object} a fake document: createElement(NS)/createTextNode/getElementById/register, nodes record attributes, listeners and children; doc.focused (also doc.activeElement) is the last node focus() was called on */
function createFakeDocument() {
  function node(kind, extra) {
    const n = Object.assign({
      nodeType: kind, children: [], attrs: {}, listeners: {}, dataset: {}, style: {}, className: '', rawValue: '',
      appendChild(c) { if (c.parent) c.parent.removeChild(c); n.children.push(c); c.parent = n; return c; },
      removeChild(c) { const i = n.children.indexOf(c); if (i !== -1) n.children.splice(i, 1); c.parent = null; return c; },
      get firstChild() { return n.children[0] || null; },
      // a browser ignores select.value set before its <option> children exist; record how many children there were when value was set
      set value(v) { n.valueSetWithChildren = n.children.length; n.rawValue = v; },
      get value() { return n.rawValue; },
      focus() { doc.focused = n; },
      blur() { if (doc.focused === n) doc.focused = null; },
      click() { fire(n, 'click'); },
      contains(x) { for (let c = x; c; c = c.parent) if (c === n) return true; return false; },
      remove() { if (n.parent) n.parent.removeChild(n); },
      replaceWith(x) { const p = n.parent; if (!p) return; if (x.parent) x.parent.removeChild(x); p.children.splice(p.children.indexOf(n), 1, x); x.parent = p; n.parent = null; if (byId[n.attrs.id] === n) byId[n.attrs.id] = x; },
      setAttribute(k, v) { n.attrs[k] = String(v); },
      getAttribute(k) { return Object.prototype.hasOwnProperty.call(n.attrs, k) ? n.attrs[k] : null; },
      removeAttribute(k) { delete n.attrs[k]; },
      addEventListener(type, fn) { (n.listeners[type] = n.listeners[type] || []).push(fn); },
      querySelector(sel) {
        const tags = sel.split(',').map((s) => s.trim());
        return findAll(n, (x) => x.nodeType === 1 && tags.indexOf(x.tag) !== -1)[0] || null;
      }
    }, extra);
    return n;
  }
  const byId = {};
  let body = null;
  const doc = {
    focused: null,
    get activeElement() { return doc.focused; },
    listeners: {},
    createElement: (tag) => node(1, { tag, tagName: tag.toUpperCase() }),
    createElementNS: (ns, tag) => node(1, { tag, tagName: tag, namespaceURI: ns }),
    createTextNode: (text) => node(3, { text: String(text) }),
    getElementById: (id) => byId[id] || null,
    /** Test helper: registers a container element under an id (like an element present in tracker.html). */
    register: (id, tag) => {
      const el = doc.createElement(tag || 'div');
      el.setAttribute('id', id);
      (body || (body = doc.createElement('body'))).appendChild(el);
      byId[id] = el;
      return el;
    },
    addEventListener(type, fn) { (doc.listeners[type] = doc.listeners[type] || []).push(fn); },
    removeEventListener(type, fn) { doc.listeners[type] = (doc.listeners[type] || []).filter((x) => x !== fn); }
  };
  doc.documentElement = doc.createElement('html');
  // the root element's style takes custom properties (like CSSStyleDeclaration): the side pane docks the page through `--sidedrawer-w`
  doc.documentElement.style = { props: {}, setProperty(k, v) { this.props[k] = String(v); }, removeProperty(k) { delete this.props[k]; }, getPropertyValue(k) { return Object.prototype.hasOwnProperty.call(this.props, k) ? this.props[k] : ''; } };
  return doc;
}

/** @param {Object} root @param {(n:Object)=>boolean} pred @returns {Object[]} every node under (and including) root matching pred, depth first */
function findAll(root, pred) {
  const out = [];
  (function walk(n) {
    if (pred(n)) out.push(n);
    n.children.forEach(walk);
  })(root);
  return out;
}

/** @param {Object} n @returns {string} all text under the node (text nodes plus textContent assigned directly) */
function textOf(n) {
  if (n.nodeType === 3) return n.text;
  return (n.textContent ? String(n.textContent) : '') + n.children.map(textOf).join('');
}

/**
 * Fires every listener of `type` on the node with a minimal event whose target is the node. input/change bubble up through the ancestors like in a browser;
 * a click bubbles only up to the enclosing builder inspector form (which listens to it for auto-apply), not further (cards and rows have their own click handlers that real code guards).
 */
function fire(n, type, extra) {
  const ev = Object.assign({ target: n, key: undefined, preventDefault() {}, stopPropagation() { ev.stopped = true; } }, extra);
  const chain = [n];
  if (type === 'input' || type === 'change') for (let c = n.parent; c; c = c.parent) chain.push(c);
  else if (type === 'click') {
    const up = [];
    for (let c = n.parent; c; c = c.parent) { up.push(c); if (String(c.className || '').split(' ').indexOf('b-inspector-form') !== -1) { chain.push(...up); break; } }
  }
  for (let i = 0; i < chain.length && !ev.stopped; i++) (chain[i].listeners && chain[i].listeners[type] || []).slice().forEach((fn) => fn(ev));
}

/** @param {Object} root @param {string} tag @param {string} text @returns {Object|undefined} first element with the tag whose own text equals `text` */
function byText(root, tag, text) {
  return findAll(root, (n) => n.nodeType === 1 && n.tag === tag && textOf(n).trim() === text)[0];
}

module.exports = { createFakeDocument, findAll, textOf, fire, byText };
